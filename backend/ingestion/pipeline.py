"""
14 Adımlı, 3 Turlu Bulk-First Veri Hattı Orkestratörü
Dosya: backend/ingestion/pipeline.py
"""

from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
import json
import os
from pathlib import Path
import threading
import time
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple
from urllib.request import Request, urlopen
import uuid

from database import is_postgres_primary

from .decimal_utils import format_decimal_6
from .external_sanity_client import ExternalSanityClient
from .gates import (
    DEFAULT_CANARY_FUNDS,
    STEP_DEFINITIONS,
    StagingCandidate,
    build_candidates_and_check_schema,
    check_calendar_and_date,
    check_decimal_parse,
    check_internal_math,
    check_jump_and_scale,
    check_precision_audit,
    check_source_allowlist,
    check_uniqueness_and_type,
    last_n_business_days,
)
from .store import (
    adopt_or_create_pipeline_run,
    atomic_publish_clean_rows,
    create_pipeline_run,
    find_active_write_run,
    get_pipeline_run_detail,
    insert_quarantine_row,
    insert_revision_log,
    insert_staging_rows,
    load_existing_price_map,
    load_latest_fund_price,
    load_prev_verified_map,
    update_pipeline_run,
    update_quarantine_secondary_price,
    update_staging_gate_statuses,
    update_step_log,
)
from .tefas_bulk_client import BulkFetchBatch, SecondaryCheckOutcome, TefasBulkClient

_LAUNCH_LOCK = threading.Lock()


class PipelineConflictError(RuntimeError):
    """Aynı anda ikinci bir yazma koşusu başlatılmak istendiğinde fırlatılır."""

    def __init__(self, active_run_id: str) -> None:
        super().__init__(f"Halihazırda aktif bir veri hattı koşusu var: {active_run_id}")
        self.active_run_id = active_run_id


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _make_run_id(mode: str) -> str:
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    return f"pipe_{mode}_{ts}_{uuid.uuid4().hex[:6]}"


def _default_local_api_readback(fund_code: str) -> Optional[Dict[str, Any]]:
    from fastapi.testclient import TestClient
    import main as api_main

    client = TestClient(api_main.app)
    resp = client.get(f"/api/funds/{fund_code}")
    if resp.status_code != 200:
        return {"_error": f"HTTP {resp.status_code}"}
    return json.loads(resp.text, parse_float=Decimal, parse_int=Decimal)


def _http_api_readback(base_url: str, fund_code: str) -> Optional[Dict[str, Any]]:
    cleaned = base_url.strip()
    if "{fund_code}" in cleaned:
        url = cleaned.format(fund_code=fund_code)
    else:
        trimmed = cleaned.rstrip("/")
        if trimmed.endswith("/api/funds"):
            url = f"{trimmed}/{fund_code}"
        else:
            url = f"{trimmed}/api/funds/{fund_code}"
    try:
        req = Request(url, headers={"Accept": "application/json"})
        with urlopen(req, timeout=15) as resp:
            status = getattr(resp, "status", 200)
            if status != 200:
                return {"_error": f"HTTP {status}"}
            body = resp.read().decode("utf-8")
        return json.loads(body, parse_float=Decimal, parse_int=Decimal)
    except Exception as exc:
        return {"_error": f"{type(exc).__name__}: {exc}"}


def _postgres_store_readback(fund_code: str, *, db_path: Optional[Path] = None) -> Optional[Dict[str, Any]]:
    row = load_latest_fund_price(fund_code, db_path=db_path)
    if not row or not row.get("date") or not row.get("price_decimal"):
        return {"_error": "NOT_FOUND_IN_PG"}
    return {
        "prices": [
            {
                "date": row["date"],
                "price_decimal": row["price_decimal"],
            }
        ]
    }


def _extract_latest_api_price(payload: Optional[Dict[str, Any]]) -> Tuple[Optional[str], Optional[str]]:
    if not payload or not isinstance(payload, dict) or payload.get("_error"):
        return None, None
    prices = payload.get("prices")
    if isinstance(prices, list) and prices:
        latest = sorted(prices, key=lambda x: str(x.get("date") or ""))[-1]
        return str(latest.get("date") or ""), str(latest.get("price_decimal") or latest.get("price") or "")
    return None, None


def run_ingestion_pipeline(
    *,
    mode: str = "daily",
    funds: Optional[Sequence[str]] = None,
    days: Optional[int] = None,
    target_date: Optional[str] = None,
    run_id: Optional[str] = None,
    bulk_client: Optional[Any] = None,
    secondary_fetcher: Optional[Callable[[str, Optional[str]], SecondaryCheckOutcome]] = None,
    external_sanity_client: Optional[ExternalSanityClient] = None,
    api_readback_fetcher: Optional[Callable[[str], Optional[Dict[str, Any]]]] = None,
    canary_funds: Sequence[str] = DEFAULT_CANARY_FUNDS,
    min_bulk_volume: int = 1,
    completed_chunks: Optional[Sequence[str]] = None,
    today_date: Optional[date] = None,
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    """14 adımlı, 3 turlu bulk-first veri hattını çalıştırır."""
    norm_mode = str(mode or "daily").strip().lower()
    if norm_mode not in ("daily", "backfill", "verify_only"):
        raise ValueError(f"Geçersiz pipeline mode: {mode!r}")

    active_run_id = run_id or _make_run_id(norm_mode)
    eff_today = today_date or date.today()
    eff_funds = [str(c).strip().upper() for c in (funds or []) if str(c).strip()]

    existing_detail = get_pipeline_run_detail(active_run_id, db_path=db_path)
    adopt_or_create_pipeline_run(
        active_run_id,
        norm_mode,
        target_date=target_date,
        status="RUNNING",
        db_path=db_path,
    )

    resume_completed: List[str] = []
    if completed_chunks is not None:
        resume_completed = list(dict.fromkeys(str(x).strip() for x in completed_chunks if str(x).strip()))
    elif existing_detail:
        prior_chunks = (existing_detail.get("run") or {}).get("summary", {}).get("completed_chunks")
        if isinstance(prior_chunks, list):
            resume_completed = list(dict.fromkeys(str(x).strip() for x in prior_chunks if str(x).strip()))

    own_client = False
    client = bulk_client
    if client is None:
        client = TefasBulkClient()
        own_client = True

    sec_fetch = secondary_fetcher or (lambda code, dt: client.fetch_secondary_channel(code, dt))
    ext_client = external_sanity_client or ExternalSanityClient()
    if api_readback_fetcher is not None:
        readback_fn = api_readback_fetcher
    elif db_path is None and is_postgres_primary(None):
        readback_url = os.environ.get("API_READBACK_URL", "").strip()
        if readback_url:
            readback_fn = lambda code, _u=readback_url: _http_api_readback(_u, code)
        else:
            readback_fn = lambda code: _postgres_store_readback(code, db_path=db_path)
    else:
        readback_fn = _default_local_api_readback

    has_warning = False
    published_count = 0
    quarantined_ids: List[Tuple[int, StagingCandidate]] = []

    def _begin_step(step_no: int) -> float:
        update_pipeline_run(active_run_id, current_step=step_no, db_path=db_path)
        update_step_log(active_run_id, step_no, status="RUNNING", started_at=_utc_now(), db_path=db_path)
        return time.monotonic()

    def _end_step(
        step_no: int,
        t0: float,
        status: str,
        *,
        checked: int = 0,
        passed: int = 0,
        failed: int = 0,
        message: str = "",
        evidence: Optional[Dict[str, Any]] = None,
    ) -> None:
        nonlocal has_warning
        if status == "WARNING":
            has_warning = True
        dur_ms = int((time.monotonic() - t0) * 1000)
        update_step_log(
            active_run_id,
            step_no,
            status=status,
            checked_count=checked,
            passed_count=passed,
            failed_count=failed,
            duration_ms=dur_ms,
            message=message,
            evidence=evidence or {},
            finished_at=_utc_now(),
            db_path=db_path,
        )

    def _skip_remaining(from_step: int, reason: str) -> None:
        for _, s_no, _, _ in STEP_DEFINITIONS:
            if s_no >= from_step:
                update_step_log(
                    active_run_id,
                    s_no,
                    status="SKIPPED",
                    message=reason,
                    finished_at=_utc_now(),
                    db_path=db_path,
                )

    try:
        # ─── ADIM 1: session_waf_check ───
        t0 = _begin_step(1)
        fetch_mode = "backfill" if norm_mode == "backfill" else "daily"
        fetch_kwargs: Dict[str, Any] = {
            "mode": fetch_mode,
            "days": days,
            "target_date": target_date,
            "expected_funds": eff_funds or None,
        }
        if resume_completed:
            fetch_kwargs["completed_chunks"] = resume_completed
        batch: BulkFetchBatch = client.fetch_bulk(**fetch_kwargs)
        batch_completed = list(getattr(batch, "completed_chunks", None) or resume_completed)
        batch_failed = list(getattr(batch, "failed_chunks", None) or [])
        if batch.status == "SOURCE_BLOCKED":
            _end_step(
                1,
                t0,
                "FAILED",
                checked=1,
                passed=0,
                failed=1,
                message=f"TEFAS kaynak engeli/hatası: {batch.block_reason}",
                evidence={
                    "http_status": batch.http_status,
                    "content_type": batch.content_type,
                    "error_code": batch.error_code,
                    "error_message": batch.error_message,
                    "block_reason": batch.block_reason,
                    "session_refreshed": batch.session_refreshed,
                    "completed_chunks": batch_completed,
                    "failed_chunks": batch_failed,
                },
            )
            _skip_remaining(2, "Adım 1 WAF/kaynak engeli nedeniyle atlandı.")
            update_pipeline_run(
                active_run_id,
                status="ABORTED_SOURCE_BLOCKED",
                date_from=batch.date_from,
                date_to=batch.date_to,
                finished_at=_utc_now(),
                summary_json={
                    "block_reason": batch.block_reason,
                    "completed_chunks": batch_completed,
                    "failed_chunks": batch_failed,
                },
                db_path=db_path,
            )
            return get_pipeline_run_detail(active_run_id, db_path=db_path) or {}

        raw_rows = batch.rows
        if eff_funds:
            allowed_set = set(eff_funds)
            raw_rows = [
                r for r in raw_rows
                if str(r.get("fonKodu") or r.get("FONKODU") or r.get("fonKod") or "").strip().upper() in allowed_set
            ]

        update_pipeline_run(
            active_run_id,
            date_from=batch.date_from,
            date_to=batch.date_to,
            summary_json={
                "completed_chunks": batch_completed,
                "failed_chunks": batch_failed,
            },
            db_path=db_path,
        )
        s1_is_partial = batch.status == "PARTIAL" or bool(batch_failed)
        _end_step(
            1,
            t0,
            "WARNING" if s1_is_partial else "PASSED",
            checked=len(batch.fund_types_queried) or 1,
            passed=max(0, (len(batch.fund_types_queried) or 1) - len(batch_failed)),
            failed=len(batch_failed),
            message=(
                f"Oturum ısıtıldı, {len(raw_rows)} toplu satır alındı "
                f"(tamamlanan chunk={len(batch_completed)}, başarısız={len(batch_failed)})."
            ),
            evidence={
                "http_status": batch.http_status,
                "fund_types_queried": batch.fund_types_queried,
                "session_refreshed": batch.session_refreshed,
                "raw_row_count": len(raw_rows),
                "missing_retried": batch.missing_retried,
                "completed_chunks": batch_completed,
                "failed_chunks": batch_failed,
            },
        )

        # ─── ADIM 2: schema_contract ───
        t0 = _begin_step(2)
        candidates, schema_failures = build_candidates_and_check_schema(raw_rows)
        s2_failed = len(schema_failures)
        s2_passed = max(0, len(candidates) - s2_failed)
        _end_step(
            2,
            t0,
            "WARNING" if s2_failed else "PASSED",
            checked=len(candidates),
            passed=s2_passed,
            failed=s2_failed,
            message=f"Şema kontrolü: {s2_passed} geçti, {s2_failed} eksik alanlı.",
            evidence={"sample_failures": schema_failures[:10]},
        )

        # ─── ADIM 3: volume_and_canary ───
        t0 = _begin_step(3)
        distinct_codes = {c.fund_code for c in candidates if c.fund_code != "UNKNOWN"}
        check_canaries = [c for c in canary_funds if not eff_funds or c in eff_funds]
        missing_canaries = [c for c in check_canaries if c not in distinct_codes]
        volume_ok = len(distinct_codes) >= min_bulk_volume
        s3_status = "PASSED" if (volume_ok and not missing_canaries) else "WARNING"
        _end_step(
            3,
            t0,
            s3_status,
            checked=len(check_canaries) + 1,
            passed=(1 if volume_ok else 0) + (len(check_canaries) - len(missing_canaries)),
            failed=(0 if volume_ok else 1) + len(missing_canaries),
            message=f"Benzersiz fon: {len(distinct_codes)}, eksik kanarya: {missing_canaries or 'yok'}.",
            evidence={
                "distinct_funds": len(distinct_codes),
                "min_bulk_volume": min_bulk_volume,
                "checked_canaries": check_canaries,
                "missing_canaries": missing_canaries,
            },
        )

        # ─── ADIM 4: zero_float_decimal_parse ───
        t0 = _begin_step(4)
        p4, f4 = check_decimal_parse(candidates)
        staged_cnt = insert_staging_rows(active_run_id, candidates, db_path=db_path)
        update_pipeline_run(
            active_run_id,
            total_funds=len(distinct_codes),
            staged_count=staged_cnt,
            db_path=db_path,
        )
        _end_step(
            4,
            t0,
            "WARNING" if f4 else "PASSED",
            checked=len(candidates),
            passed=p4,
            failed=f4,
            message=f"Decimal(6) parse: {p4} geçerli, {f4} reddedildi (staging={staged_cnt}).",
            evidence={
                "sample_prices": [
                    {"fund_code": c.fund_code, "date": c.date, "price_decimal": c.price_str}
                    for c in candidates[:8]
                    if c.price_str
                ]
            },
        )

        # ─── ADIM 5: source_allowlist ───
        t0 = _begin_step(5)
        p5, f5 = check_source_allowlist(candidates)
        _end_step(
            5,
            t0,
            "WARNING" if f5 else "PASSED",
            checked=len(candidates),
            passed=p5,
            failed=f5,
            message=f"Kaynak izin listesi: {p5} onaylı, {f5} sentetik/onaysız reddedildi.",
            evidence={
                "rejected_sources": [
                    {"fund_code": c.fund_code, "source": c.source}
                    for c in candidates
                    if any(g["step_no"] == 5 for g in c.failed_gates)
                ][:15]
            },
        )

        # ─── ADIM 6: calendar_and_date ───
        t0 = _begin_step(6)
        p6, f6, wknd = check_calendar_and_date(candidates, eff_today)
        _end_step(
            6,
            t0,
            "WARNING" if (f6 or wknd) else "PASSED",
            checked=len(candidates),
            passed=p6,
            failed=f6,
            message=f"Takvim kontrolü: {p6} geçerli, {f6} geçersiz/gelecek tarih.",
            evidence={"weekend_entries": wknd[:15]},
        )

        # ─── ADIM 7: internal_math_check ───
        t0 = _begin_step(7)
        p7, f7 = check_internal_math(candidates)
        _end_step(
            7,
            t0,
            "WARNING" if f7 else "PASSED",
            checked=len(candidates),
            passed=p7,
            failed=f7,
            message=f"İç matematik (Değer/Pay): {p7} uyumlu, {f7} MATH_BROKEN.",
            evidence={
                "math_broken": [
                    {"fund_code": c.fund_code, "date": c.date, "price_decimal": c.price_str}
                    for c in candidates
                    if any(g["step_no"] == 7 for g in c.failed_gates)
                ][:15]
            },
        )

        # ─── ADIM 8: uniqueness_and_type ───
        t0 = _begin_step(8)
        p8, f8 = check_uniqueness_and_type(candidates)
        _end_step(
            8,
            t0,
            "WARNING" if f8 else "PASSED",
            checked=len(candidates),
            passed=p8,
            failed=f8,
            message=f"Tekillik & fonTipi kontrolü: {p8} tekil, {f8} çakışma/mükerrer.",
        )

        # ─── ADIM 9: jump_and_scale_anomaly ───
        t0 = _begin_step(9)
        prev_map = load_prev_verified_map(db_path=db_path)
        p9, f9 = check_jump_and_scale(candidates, prev_map)
        _end_step(
            9,
            t0,
            "WARNING" if f9 else "PASSED",
            checked=len(candidates),
            passed=p9,
            failed=f9,
            message=f"Sıçrama & ölçek anomalisi: {p9} normal, {f9} anomali.",
            evidence={
                "anomalies": [
                    {"fund_code": c.fund_code, "date": c.date, "price_decimal": c.price_str, "reason": next((g["reason"] for g in c.failed_gates if g["step_no"] == 9), "")}
                    for c in candidates
                    if any(g["step_no"] == 9 for g in c.failed_gates)
                ][:15]
            },
        )

        # ─── ADIM 10: gap_and_revision_scan ───
        t0 = _begin_step(10)
        biz_days = last_n_business_days(eff_today, 10)
        cand_dates = sorted({c.date for c in candidates if c.date})
        existing_map = load_existing_price_map(sorted(set(biz_days + cand_dates)), db_path=db_path)
        revisions: List[Dict[str, str]] = []
        for c in candidates:
            if c.price_decimal is None or c.failed_gates:
                continue
            old_p = existing_map.get((c.fund_code, c.date))
            if old_p is not None and old_p != c.price_decimal:
                insert_revision_log(active_run_id, c.fund_code, c.date, old_p, c.price_decimal, db_path=db_path)
                revisions.append(
                    {
                        "fund_code": c.fund_code,
                        "date": c.date,
                        "old_price_decimal": format_decimal_6(old_p) or "",
                        "new_price_decimal": c.price_str or "",
                    }
                )
        present_dates = {c.date for c in candidates}
        missing_biz_days = [d for d in biz_days if d not in present_dates]
        _end_step(
            10,
            t0,
            "WARNING" if revisions else "PASSED",
            checked=len(candidates),
            passed=len(candidates) - len(revisions),
            failed=0,
            message=f"Revizyon: {len(revisions)}, eksik son 10 iş günü: {len(missing_biz_days)}.",
            evidence={"revisions": revisions[:15], "missing_business_days": missing_biz_days},
        )

        # ─── ADIM 11: decimal_precision_audit ───
        t0 = _begin_step(11)
        p11, f11 = check_precision_audit(candidates)
        _end_step(
            11,
            t0,
            "WARNING" if f11 else "PASSED",
            checked=len(candidates),
            passed=p11,
            failed=f11,
            message=f"6 hane küsurat kilidi: {p11} tam uyumlu, {f11} sapmalı.",
        )

        # ─── ADIM 12: staging_gate_summary ───
        t0 = _begin_step(12)
        clean_candidates: List[StagingCandidate] = []
        quarantined_candidates: List[StagingCandidate] = []
        for c in candidates:
            if c.failed_gates:
                c.gate_status = "QUARANTINED"
                quarantined_candidates.append(c)
                qid = insert_quarantine_row(active_run_id, c, c.failed_gates[0], db_path=db_path)
                quarantined_ids.append((qid, c))
            else:
                c.gate_status = "PASSED"
                clean_candidates.append(c)
        update_staging_gate_statuses(active_run_id, candidates, db_path=db_path)
        update_pipeline_run(
            active_run_id,
            passed_count=len(clean_candidates),
            quarantined_count=len(quarantined_candidates),
            db_path=db_path,
        )
        _end_step(
            12,
            t0,
            "WARNING" if quarantined_candidates else "PASSED",
            checked=len(candidates),
            passed=len(clean_candidates),
            failed=len(quarantined_candidates),
            message=f"Staging konsolidasyonu: {len(clean_candidates)} temiz, {len(quarantined_candidates)} karantinaya ayrıldı.",
            evidence={
                "passed_count": len(clean_candidates),
                "quarantined_count": len(quarantined_candidates),
            },
        )

        # ─── ADIM 13 (TUR 2): round2_cross_channel_recheck ───
        t0 = _begin_step(13)
        checked_r2 = 0
        matched_r2 = 0
        warned_r2 = 0
        r2_evidence: List[Dict[str, Any]] = []

        # Karantina adayları + temizlerden örneklem (en fazla 5)
        r2_targets: List[Tuple[Optional[int], StagingCandidate]] = list(quarantined_ids[:10])
        for cc in clean_candidates[:5]:
            r2_targets.append((None, cc))

        for qid, cand in r2_targets:
            checked_r2 += 1
            sec = sec_fetch(cand.fund_code, cand.date or None)
            sec_str = format_decimal_6(sec.price) if sec.price is not None else None
            ext_res = (
                ext_client.check(cand.fund_code, cand.date, cand.price_decimal)
                if cand.price_decimal is not None and cand.date
                else None
            )
            if qid is not None and sec_str:
                update_quarantine_secondary_price(qid, sec_str, ext_res.message if ext_res else None, db_path=db_path)

            if sec.status == "OK" and cand.price_str and sec_str == cand.price_str:
                matched_r2 += 1
            elif sec.status == "OK" and cand.price_str and sec_str != cand.price_str:
                warned_r2 += 1
            elif ext_res and ext_res.status == "WARNING":
                warned_r2 += 1
            else:
                matched_r2 += 1

            r2_evidence.append(
                {
                    "fund_code": cand.fund_code,
                    "primary_price_decimal": cand.price_str,
                    "secondary_status": sec.status,
                    "secondary_price_decimal": sec_str,
                    "external_status": ext_res.status if ext_res else "SKIPPED",
                    "external_message": ext_res.message if ext_res else "",
                }
            )

        _end_step(
            13,
            t0,
            "WARNING" if warned_r2 else "PASSED",
            checked=checked_r2,
            passed=matched_r2,
            failed=warned_r2,
            message=f"Tur 2 çapraz kontrol: {checked_r2} fon incelendi, {warned_r2} uyuşmazlık/uyarı.",
            evidence={"samples": r2_evidence[:15]},
        )

        # ─── ADIM 14 (TUR 3): round3_atomic_publish_and_readback ───
        t0 = _begin_step(14)
        readback_checked = 0
        readback_matched = 0
        readback_failed = 0
        readback_samples: List[Dict[str, Any]] = []

        if norm_mode == "verify_only":
            _end_step(
                14,
                t0,
                "PASSED",
                checked=len(clean_candidates),
                passed=len(clean_candidates),
                failed=0,
                message=f"Sadece Doğrula (verify_only): canlı fund_prices tablosuna yazılmadı ({len(clean_candidates)} temiz aday).",
                evidence={"dry_run": True, "would_publish": len(clean_candidates)},
            )
        else:
            published_count = atomic_publish_clean_rows(active_run_id, clean_candidates, db_path=db_path)
            # Yayınlanan temiz fonlardan her fonun en güncel tarihli satırı + kritik kanarya read-back doğrulaması
            latest_by_code: Dict[str, StagingCandidate] = {}
            for c in clean_candidates:
                prev_c = latest_by_code.get(c.fund_code)
                if prev_c is None or c.date > prev_c.date:
                    latest_by_code[c.fund_code] = c
            rb_targets: List[StagingCandidate] = []
            seen_rb: set[str] = set()
            for c in latest_by_code.values():
                if c.fund_code in seen_rb:
                    continue
                if c.fund_code in canary_funds or len(rb_targets) < 10:
                    seen_rb.add(c.fund_code)
                    rb_targets.append(c)

            for c in rb_targets:
                readback_checked += 1
                api_payload = readback_fn(c.fund_code)
                api_date, api_price = _extract_latest_api_price(api_payload)
                exact_ok = bool(c.price_str and api_price == c.price_str and api_date == c.date)
                if exact_ok:
                    readback_matched += 1
                else:
                    readback_failed += 1
                readback_samples.append(
                    {
                        "fund_code": c.fund_code,
                        "tefas_price_decimal": c.price_str,
                        "api_price_decimal": api_price,
                        "tefas_date": c.date,
                        "api_date": api_date,
                        "exact_match": exact_ok,
                    }
                )

            _end_step(
                14,
                t0,
                "WARNING" if readback_failed else "PASSED",
                checked=readback_checked,
                passed=readback_matched,
                failed=readback_failed,
                message=f"Atomik yayın: {published_count} satır yazıldı; API read-back {readback_matched}/{readback_checked} birebir eşleşti.",
                evidence={"published_count": published_count, "readback_samples": readback_samples},
            )

        final_status = "COMPLETED_WITH_WARNINGS" if has_warning else "COMPLETED"
        update_pipeline_run(
            active_run_id,
            status=final_status,
            published_count=published_count,
            current_step=14,
            finished_at=_utc_now(),
            summary_json={
                "staged_count": staged_cnt,
                "passed_count": len(clean_candidates),
                "quarantined_count": len(quarantined_candidates),
                "published_count": published_count,
                "revisions_count": len(revisions),
                "completed_chunks": batch_completed,
                "failed_chunks": batch_failed,
            },
            db_path=db_path,
        )
        return get_pipeline_run_detail(active_run_id, db_path=db_path) or {}
    except Exception as exc:
        update_pipeline_run(
            active_run_id,
            status="FAILED",
            finished_at=_utc_now(),
            summary_json={"error": f"{type(exc).__name__}: {exc}"},
            db_path=db_path,
        )
        raise
    finally:
        if own_client and hasattr(client, "close"):
            client.close()


def start_pipeline_background(
    *,
    mode: str = "daily",
    funds: Optional[Sequence[str]] = None,
    days: Optional[int] = None,
    target_date: Optional[str] = None,
    completed_chunks: Optional[Sequence[str]] = None,
    db_path: Optional[Path] = None,
    runner_kwargs: Optional[Dict[str, Any]] = None,
) -> Tuple[str, str]:
    """
    Pipeline koşusunu arka plan thread'inde başlatır ve anında (run_id, "QUEUED") döner.
    Aynı anda ikinci bir yazma koşusu (daily/backfill) aktifse PipelineConflictError fırlatır.
    """
    norm_mode = str(mode or "daily").strip().lower()
    if norm_mode not in ("daily", "backfill", "verify_only"):
        raise ValueError(f"Geçersiz pipeline mode: {mode!r}")

    with _LAUNCH_LOCK:
        if norm_mode in ("daily", "backfill"):
            active_id = find_active_write_run(db_path=db_path)
            if active_id:
                raise PipelineConflictError(active_id)
        run_id = _make_run_id(norm_mode)
        create_pipeline_run(run_id, norm_mode, target_date=target_date, status="QUEUED", db_path=db_path)

    extra = dict(runner_kwargs or {})

    def _worker() -> None:
        try:
            run_ingestion_pipeline(
                mode=norm_mode,
                funds=funds,
                days=days,
                target_date=target_date,
                completed_chunks=completed_chunks,
                run_id=run_id,
                db_path=db_path,
                **extra,
            )
        except Exception as exc:
            print(f"[PIPELINE WORKER HATASI] {run_id}: {exc}")

    t = threading.Thread(target=_worker, name=f"pipeline-{run_id}", daemon=True)
    t.start()
    return run_id, "QUEUED"
