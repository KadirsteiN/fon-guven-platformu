"""
TEFAS Audit Agent — Orkestratör (Kanarya, Devre Kesici, Checkpoint/Resume)
Dosya: backend/audit_agent/runner.py

Özellikler:
- Salt-okunur denetim: `fund_prices` güncellenmez, cache temizlenmez.
- Kanarya kontrolü: çoğunluk bloklu/boş -> `ABORTED_SOURCE_UNAVAILABLE`.
- Devre kesici: üst üste 3 blok/boş/403 -> `PAUSED_CIRCUIT_BREAKER`.
- Checkpoint/Resume: `--resume <report_id>` kaldığı fondan devam eder.
- İki pencere etiketi: `morning` (~11:30), `afternoon` (~16:30), `manual`.
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import json
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence
import uuid

import requests

from .decimal_parser import normalize_audit_date
from .reporter import DEFAULT_REPORT_DIR, write_audit_reports
from .storage import (
    list_active_fund_codes,
    load_checkpoint,
    read_db_fund_state,
    save_audit_finding,
    save_audit_run,
)
from .tefas_client import DEFAULT_CANARY_FUNDS, IndependentTefasClient, TefasFetchOutcome
from .verifier import (
    CLASSIFICATION_NOT_PUBLISHED_YET,
    CLASSIFICATION_OK,
    CLASSIFICATION_SOURCE_BLOCKED,
    DEFAULT_MAX_ABS_DIFF,
    DEFAULT_MAX_PCT_DIFF,
    SEVERITY_CRITICAL,
    SEVERITY_HIGH,
    SEVERITY_INFO,
    SEVERITY_LOW,
    SEVERITY_MEDIUM,
    FundAuditFinding,
    sort_findings,
    verify_fund_three_points,
)

STATUS_RUNNING = "RUNNING"
STATUS_COMPLETED = "COMPLETED"
STATUS_ABORTED_SOURCE_UNAVAILABLE = "ABORTED_SOURCE_UNAVAILABLE"
STATUS_PAUSED_CIRCUIT_BREAKER = "PAUSED_CIRCUIT_BREAKER"

VALID_WINDOWS = ("morning", "afternoon", "manual")
CIRCUIT_BREAKER_THRESHOLD = 3


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _generate_report_id(window: str) -> str:
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    return f"{window}_{ts}_{uuid.uuid4().hex[:6]}"


def _compute_counts(findings: Sequence[FundAuditFinding]) -> Dict[str, Any]:
    ok_count = 0
    issue_count = 0
    sev_counts = {
        SEVERITY_CRITICAL: 0,
        SEVERITY_HIGH: 0,
        SEVERITY_MEDIUM: 0,
        SEVERITY_LOW: 0,
        SEVERITY_INFO: 0,
    }
    cls_counts: Dict[str, int] = {}

    for f in findings:
        tags = f.classifications or [CLASSIFICATION_OK]
        if tags == [CLASSIFICATION_OK]:
            ok_count += 1
        elif tags != [CLASSIFICATION_NOT_PUBLISHED_YET]:
            issue_count += 1

        sev_counts[f.severity] = sev_counts.get(f.severity, 0) + 1
        for tag in tags:
            cls_counts[tag] = cls_counts.get(tag, 0) + 1

    return {
        "ok_count": ok_count,
        "issue_count": issue_count,
        "critical_count": sev_counts[SEVERITY_CRITICAL],
        "high_count": sev_counts[SEVERITY_HIGH],
        "medium_count": sev_counts[SEVERITY_MEDIUM],
        "low_count": sev_counts[SEVERITY_LOW],
        "info_count": sev_counts[SEVERITY_INFO],
        "classifications": cls_counts,
    }


def _compute_counts_from_dicts(findings: Sequence[Dict[str, Any]]) -> Dict[str, Any]:
    ok_count = 0
    issue_count = 0
    sev_counts = {
        SEVERITY_CRITICAL: 0,
        SEVERITY_HIGH: 0,
        SEVERITY_MEDIUM: 0,
        SEVERITY_LOW: 0,
        SEVERITY_INFO: 0,
    }
    cls_counts: Dict[str, int] = {}

    for f in findings:
        tags = f.get("classifications") or [CLASSIFICATION_OK]
        if tags == [CLASSIFICATION_OK]:
            ok_count += 1
        elif tags != [CLASSIFICATION_NOT_PUBLISHED_YET]:
            issue_count += 1

        sev = str(f.get("severity") or SEVERITY_INFO).upper()
        sev_counts[sev] = sev_counts.get(sev, 0) + 1
        for tag in tags:
            cls_counts[tag] = cls_counts.get(tag, 0) + 1

    return {
        "ok_count": ok_count,
        "issue_count": issue_count,
        "critical_count": sev_counts[SEVERITY_CRITICAL],
        "high_count": sev_counts[SEVERITY_HIGH],
        "medium_count": sev_counts[SEVERITY_MEDIUM],
        "low_count": sev_counts[SEVERITY_LOW],
        "info_count": sev_counts[SEVERITY_INFO],
        "classifications": cls_counts,
    }


def _make_http_api_fetcher(base_url: str, timeout: int = 15) -> Callable[[str], Optional[Dict[str, Any]]]:
    cleaned = base_url.rstrip("/")

    def _fetch(fund_code: str) -> Optional[Dict[str, Any]]:
        url = f"{cleaned}/api/funds/{fund_code}"
        try:
            resp = requests.get(url, timeout=timeout)
            if resp.status_code != 200:
                return {"_error": f"HTTP {resp.status_code}", "_url": url}
            data = json.loads(resp.text, parse_float=Decimal, parse_int=Decimal)
            if isinstance(data, dict):
                return data
            return {"_error": "NON_DICT_API_RESPONSE", "_url": url}
        except Exception as exc:
            return {"_error": f"{type(exc).__name__}: {exc}", "_url": url}

    return _fetch


def _make_local_testclient_api_fetcher() -> Callable[[str], Optional[Dict[str, Any]]]:
    """Yerel FastAPI uygulaması üzerinden lifespan başlatmadan GET /api/funds/{code} okur."""
    client_holder: Dict[str, Any] = {}

    def _fetch(fund_code: str) -> Optional[Dict[str, Any]]:
        url = f"local://api/funds/{fund_code}"
        try:
            if "client" not in client_holder:
                from fastapi.testclient import TestClient
                import main as api_main

                client_holder["client"] = TestClient(api_main.app)
            resp = client_holder["client"].get(f"/api/funds/{fund_code}")
            if resp.status_code != 200:
                return {"_error": f"HTTP {resp.status_code}", "_url": url}
            data = json.loads(resp.text, parse_float=Decimal, parse_int=Decimal)
            if isinstance(data, dict):
                return data
            return {"_error": "NON_DICT_API_RESPONSE", "_url": url}
        except Exception as exc:
            return {"_error": f"{type(exc).__name__}: {exc}", "_url": url}

    return _fetch


def _save_checkpoint_file(report_dir: Path, report_id: str, checkpoint: Dict[str, Any]) -> Path:
    report_dir.mkdir(parents=True, exist_ok=True)
    cp_path = report_dir / f"checkpoint_{report_id}.json"
    cp_path.write_text(json.dumps(checkpoint, ensure_ascii=False, indent=2), encoding="utf-8")
    return cp_path


def _call_fetch_fund(client: Any, code: str, target_date: Optional[str]) -> TefasFetchOutcome:
    """`target_date` parametresini destekleyen istemciye geçirir; 1 argümanlı mock'larla uyumlu kalır."""
    try:
        return client.fetch_fund(code, target_date=target_date)
    except TypeError:
        return client.fetch_fund(code)


def run_tefas_audit(
    *,
    funds: Optional[Sequence[str]] = None,
    target_date: Optional[str] = None,
    window: str = "manual",
    source: str = "json_api",
    api_base_url: Optional[str] = None,
    api_fetcher: Optional[Callable[[str], Optional[Dict[str, Any]]]] = None,
    tefas_client: Optional[Any] = None,
    canary_funds: Optional[Sequence[str]] = None,
    min_delay: float = 0.8,
    max_delay: float = 2.0,
    circuit_breaker_limit: int = CIRCUIT_BREAKER_THRESHOLD,
    resume_report_id: Optional[str] = None,
    report_out_dir: Optional[Path] = None,
    max_abs_diff: Decimal = DEFAULT_MAX_ABS_DIFF,
    max_pct_diff: Decimal = DEFAULT_MAX_PCT_DIFF,
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    """
    Bağımsız 3 noktalı TEFAS denetimini çalıştırır.
    """
    win = str(window or "manual").strip().lower()
    if win not in VALID_WINDOWS:
        raise ValueError(f"Geçersiz window değeri: {window!r}. Beklenen: {VALID_WINDOWS}")

    norm_target_date = normalize_audit_date(target_date) if target_date else None
    out_dir = Path(report_out_dir) if report_out_dir else DEFAULT_REPORT_DIR

    own_client = False
    client = tefas_client
    if client is None:
        client = IndependentTefasClient(source=source, min_delay=min_delay, max_delay=max_delay)
        own_client = True

    active_api_fetcher = api_fetcher
    if active_api_fetcher is None and api_base_url:
        if api_base_url.strip().lower() in ("local", "testclient"):
            active_api_fetcher = _make_local_testclient_api_fetcher()
        else:
            active_api_fetcher = _make_http_api_fetcher(api_base_url)

    completed_codes: set[str] = set()
    existing_finding_dicts: List[Dict[str, Any]] = []
    canary_summary: Dict[str, Any] = {}
    started_at = _utc_now_iso()

    if resume_report_id:
        cp_data = load_checkpoint(resume_report_id, db_path=db_path)
        if not cp_data:
            if own_client and hasattr(client, "close"):
                client.close()
            raise LookupError(f"Devam edilecek denetim raporu/checkpoint bulunamadı: {resume_report_id}")
        report_id = resume_report_id
        prev_run = cp_data["run"]
        win = prev_run.get("window_label", win)
        norm_target_date = prev_run.get("target_date") or norm_target_date
        started_at = prev_run.get("started_at", started_at)
        canary_summary = prev_run.get("canary_summary") or {}
        prev_cp = prev_run.get("checkpoint") or {}
        planned_funds = [str(c).strip().upper() for c in (prev_cp.get("planned_funds") or []) if str(c).strip()]
        if not planned_funds:
            planned_funds = (
                [str(c).strip().upper() for c in funds if str(c).strip()]
                if funds
                else list_active_fund_codes(db_path=db_path)
            )
        existing_finding_dicts = cp_data["findings"]
        completed_codes = {str(f["fund_code"]).upper() for f in existing_finding_dicts}
    else:
        report_id = _generate_report_id(win)
        if funds:
            # Sırayı koruyarak tekilleştir
            seen = set()
            planned_funds = []
            for c in funds:
                up = str(c).strip().upper()
                if up and up not in seen:
                    seen.add(up)
                    planned_funds.append(up)
        else:
            planned_funds = list_active_fund_codes(db_path=db_path)

    new_findings: List[FundAuditFinding] = []
    final_status = STATUS_COMPLETED
    consecutive_blocks = 0

    try:
        # Kanarya Kontrolü (sadece yeni çalıştırmada veya önceki kanarya başarısızsa)
        run_canary = not resume_report_id or canary_summary.get("status") != "PASSED"
        if run_canary and planned_funds:
            canary_list = (
                [str(c).strip().upper() for c in canary_funds if str(c).strip()]
                if canary_funds
                else list(DEFAULT_CANARY_FUNDS)
            )
            canary_results: List[Dict[str, Any]] = []
            canary_blocked = 0
            canary_ok = 0

            for c_code in canary_list:
                outcome: TefasFetchOutcome = _call_fetch_fund(client, c_code, norm_target_date)
                is_blocked = outcome.status == "SOURCE_BLOCKED"
                if is_blocked:
                    canary_blocked += 1
                elif outcome.status == "OK":
                    canary_ok += 1
                canary_results.append(
                    {
                        "fund_code": c_code,
                        "status": outcome.status,
                        "http_status": outcome.http_status,
                        "block_reason": outcome.block_reason,
                    }
                )

            majority_blocked = canary_list and (canary_blocked > len(canary_list) / 2 or canary_ok == 0 and canary_blocked > 0)
            canary_summary = {
                "status": "FAILED" if majority_blocked else "PASSED",
                "total": len(canary_list),
                "ok_count": canary_ok,
                "blocked_count": canary_blocked,
                "results": canary_results,
            }

            if majority_blocked:
                final_status = STATUS_ABORTED_SOURCE_UNAVAILABLE

        # Ana tarama döngüsü
        if final_status != STATUS_ABORTED_SOURCE_UNAVAILABLE:
            # Parent audit_runs satırını bulgular (FOREIGN KEY) yazılmadan önce oluştur.
            initial_checkpoint = {
                "report_id": report_id,
                "planned_funds": planned_funds,
                "completed_funds": sorted(completed_codes),
                "remaining_funds": [c for c in planned_funds if c not in completed_codes],
                "consecutive_blocks": consecutive_blocks,
                "updated_at": _utc_now_iso(),
            }
            initial_counts = _compute_counts_from_dicts(existing_finding_dicts)
            save_audit_run(
                report_id=report_id,
                window_label=win,
                target_date=norm_target_date,
                status=STATUS_RUNNING,
                total_funds=len(planned_funds),
                processed_funds=len(completed_codes),
                counts=initial_counts,
                canary_summary=canary_summary,
                summary={
                    "classifications": initial_counts["classifications"],
                    "consecutive_blocks": consecutive_blocks,
                },
                checkpoint=initial_checkpoint,
                started_at=started_at,
                db_path=db_path,
            )

            for code in planned_funds:
                if code in completed_codes:
                    continue

                tefas_outcome = _call_fetch_fund(client, code, norm_target_date)
                db_row = read_db_fund_state(code, target_date=norm_target_date, db_path=db_path)
                api_payload = active_api_fetcher(code) if active_api_fetcher else None

                finding = verify_fund_three_points(
                    code,
                    norm_target_date,
                    tefas_outcome,
                    db_row,
                    api_payload,
                    max_abs_diff=max_abs_diff,
                    max_pct_diff=max_pct_diff,
                )
                save_audit_finding(report_id, finding, db_path=db_path)
                new_findings.append(finding)
                completed_codes.add(code)

                # Devre kesici (circuit breaker)
                is_block_hit = tefas_outcome.status == "SOURCE_BLOCKED"
                if is_block_hit:
                    consecutive_blocks += 1
                else:
                    consecutive_blocks = 0

                checkpoint_payload = {
                    "report_id": report_id,
                    "planned_funds": planned_funds,
                    "completed_funds": sorted(completed_codes),
                    "remaining_funds": [c for c in planned_funds if c not in completed_codes],
                    "consecutive_blocks": consecutive_blocks,
                    "updated_at": _utc_now_iso(),
                }
                _save_checkpoint_file(out_dir, report_id, checkpoint_payload)

                if consecutive_blocks >= circuit_breaker_limit:
                    final_status = STATUS_PAUSED_CIRCUIT_BREAKER
                    break

                # Ara ilerleme kaydı
                all_so_far_dicts = existing_finding_dicts + [f.to_dict() for f in new_findings]
                running_counts = _compute_counts_from_dicts(all_so_far_dicts)
                save_audit_run(
                    report_id=report_id,
                    window_label=win,
                    target_date=norm_target_date,
                    status=STATUS_RUNNING,
                    total_funds=len(planned_funds),
                    processed_funds=len(completed_codes),
                    counts=running_counts,
                    canary_summary=canary_summary,
                    summary={
                        "classifications": running_counts["classifications"],
                        "consecutive_blocks": consecutive_blocks,
                    },
                    checkpoint=checkpoint_payload,
                    started_at=started_at,
                    db_path=db_path,
                )
    finally:
        if own_client and hasattr(client, "close"):
            client.close()

    # Tüm bulguları (resume dahil) birleştir ve önem sırasına göre diz
    merged_by_code: Dict[str, Dict[str, Any]] = {}
    for fd in existing_finding_dicts:
        merged_by_code[fd["fund_code"]] = fd
    for f in sort_findings(new_findings):
        merged_by_code[f.fund_code] = f.to_dict()

    from .verifier import SEVERITY_RANK

    def _dict_sort_key(d: Dict[str, Any]):
        sev = SEVERITY_RANK.get(str(d.get("severity") or SEVERITY_INFO).upper(), 99)
        try:
            pct = Decimal(str(d.get("pct_diff") or "0"))
        except Exception:
            pct = Decimal("0")
        try:
            ab = Decimal(str(d.get("abs_diff") or "0"))
        except Exception:
            ab = Decimal("0")
        return (sev, -pct, -ab, str(d.get("fund_code") or ""))

    all_findings_dicts = sorted(merged_by_code.values(), key=_dict_sort_key)
    final_counts = _compute_counts_from_dicts(all_findings_dicts)
    finished_at = _utc_now_iso()

    final_checkpoint = {
        "report_id": report_id,
        "planned_funds": planned_funds,
        "completed_funds": sorted(completed_codes),
        "remaining_funds": [c for c in planned_funds if c not in completed_codes],
        "consecutive_blocks": consecutive_blocks,
        "updated_at": finished_at,
    }
    _save_checkpoint_file(out_dir, report_id, final_checkpoint)

    summary_payload = {
        "classifications": final_counts["classifications"],
        "api_source": api_base_url or ("callable" if api_fetcher else "disabled"),
        "consecutive_blocks": consecutive_blocks,
        "circuit_breaker_limit": circuit_breaker_limit,
    }

    report_data = {
        "run": {
            "report_id": report_id,
            "window_label": win,
            "target_date": norm_target_date,
            "status": final_status,
            "total_funds": len(planned_funds),
            "processed_funds": len(completed_codes),
            "ok_count": final_counts["ok_count"],
            "issue_count": final_counts["issue_count"],
            "critical_count": final_counts["critical_count"],
            "high_count": final_counts["high_count"],
            "medium_count": final_counts["medium_count"],
            "low_count": final_counts["low_count"],
            "info_count": final_counts["info_count"],
            "canary_summary": canary_summary,
            "summary": summary_payload,
            "checkpoint": final_checkpoint,
            "started_at": started_at,
            "finished_at": finished_at,
        },
        "findings": all_findings_dicts,
    }

    json_path, md_path = write_audit_reports(report_data, output_dir=out_dir)
    report_data["run"]["json_report_path"] = str(json_path)
    report_data["run"]["md_report_path"] = str(md_path)

    save_audit_run(
        report_id=report_id,
        window_label=win,
        target_date=norm_target_date,
        status=final_status,
        total_funds=len(planned_funds),
        processed_funds=len(completed_codes),
        counts=final_counts,
        canary_summary=canary_summary,
        summary=summary_payload,
        checkpoint=final_checkpoint,
        started_at=started_at,
        finished_at=finished_at,
        json_report_path=str(json_path),
        md_report_path=str(md_path),
        db_path=db_path,
    )

    return report_data
