"""
Bağımsız Bulk-First TEFAS İstemcisi (Zero-Float Decimal + 2. Kanal Doğrulama)
Dosya: backend/ingestion/tefas_bulk_client.py

`tefas_fetcher.py` veya `audit_agent/` modüllerinden hiçbir şey import ETMEZ.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal
import html as html_lib
import json
import random
import re
import time
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

import requests

from .decimal_utils import (
    PRICE_QUANT,
    UNIT_QUANT,
    VALUE_QUANT,
    DecimalParseError,
    normalize_iso_date,
    parse_decimal_strict,
)

TEFAS_WARMUP_URL = "https://www.tefas.gov.tr/TarihselVeriler.aspx"
TEFAS_JSON_API_URL = "https://www.tefas.gov.tr/api/funds/fonGnlBlgSiraliGetirDosya"
TEFAS_SECONDARY_HTML_URL = "https://www.tefas.gov.tr/FonAnaliz.aspx"
BULK_FUND_TYPES: Tuple[str, ...] = ("YAT", "EMK", "BYF")
CIRCUIT_BREAKER_THRESHOLD = 3

_BASE_HEADERS = {
    "User-Agent": "python-requests/tefas-client",
    "Accept-Language": "tr-TR,tr;q=0.9",
}
_JSON_HEADERS = {
    "Accept": "application/json, text/plain, */*",
    "Content-Type": "application/json",
    "Referer": TEFAS_WARMUP_URL,
    "Origin": "https://www.tefas.gov.tr",
    "X-Requested-With": "XMLHttpRequest",
}
_REAL_HTML_MARKERS = ("__NEXT_DATA__", "TarihselVeriler", "MainContent_", '<div id="__next"')
_TAG_STRIP_RE = re.compile(r"<[^>]+>", re.DOTALL)
_WS_RE = re.compile(r"\s+")
_NUM_RE = re.compile(r"([0-9][0-9.,\s]{0,30})")
_DATE_RE = re.compile(r"(\d{2}[./]\d{2}[./]\d{4}|\d{4}-\d{2}-\d{2})")


@dataclass
class BulkFetchBatch:
    status: str  # OK | SOURCE_BLOCKED | PARTIAL
    rows: List[Dict[str, Any]] = field(default_factory=list)
    http_status: Optional[int] = None
    content_type: str = ""
    error_code: Optional[str] = None
    error_message: Optional[str] = None
    block_reason: Optional[str] = None
    fund_types_queried: List[str] = field(default_factory=list)
    session_refreshed: bool = False
    date_from: Optional[str] = None
    date_to: Optional[str] = None
    missing_retried: List[str] = field(default_factory=list)
    completed_chunks: List[str] = field(default_factory=list)
    failed_chunks: List[str] = field(default_factory=list)


@dataclass
class SecondaryCheckOutcome:
    status: str  # OK | UNAVAILABLE | SOURCE_BLOCKED
    price: Optional[Decimal] = None
    date: Optional[str] = None
    channel: str = "FonAnaliz.aspx"
    reason: Optional[str] = None


def _has_bobcmn(body: str) -> bool:
    return 'window["bobcmn"]' in body or "window['bobcmn']" in body


def _detect_block(http_status: int, body: str, *, content_type: str = "", expect_json: bool = False) -> Optional[str]:
    if http_status in (401, 403, 429) or http_status >= 500:
        return f"HTTP {http_status}"
    if not body or not body.strip():
        return "EMPTY_BODY"
    stripped = body.lstrip()
    ct_lower = (content_type or "").lower()
    if expect_json and ("text/html" in ct_lower or stripped.startswith("<")):
        return "JS_CHALLENGE_BOBCMN" if _has_bobcmn(body) else "HTML_RESPONSE_FOR_JSON"
    if not expect_json and _has_bobcmn(body) and not any(m in body for m in _REAL_HTML_MARKERS):
        return "JS_CHALLENGE_BOBCMN"
    return None


def _split_chunks(start_dt: date, end_dt: date, max_days: int = 26) -> List[Tuple[date, date]]:
    chunks: List[Tuple[date, date]] = []
    cur = start_dt
    while cur <= end_dt:
        chunk_end = min(cur + timedelta(days=max_days), end_dt)
        chunks.append((cur, chunk_end))
        cur = chunk_end + timedelta(days=1)
    return chunks


class TefasBulkClient:
    """Toplu (fonKod=None) + eksik fon tekil retry destekli bağımsız TEFAS istemcisi."""

    def __init__(
        self,
        *,
        min_delay: float = 0.6,
        max_delay: float = 1.4,
        timeout: int = 25,
        max_retries: int = 3,
        circuit_breaker_limit: int = CIRCUIT_BREAKER_THRESHOLD,
        session: Optional[requests.Session] = None,
        sleep_fn: Callable[[float], None] = time.sleep,
        rng: Optional[random.Random] = None,
        today_fn: Callable[[], date] = date.today,
    ) -> None:
        self.min_delay = min_delay
        self.max_delay = max_delay
        self.timeout = timeout
        self.max_retries = max_retries
        self.circuit_breaker_limit = max(1, int(circuit_breaker_limit))
        self.session = session or requests.Session()
        self.session.headers.update(_BASE_HEADERS)
        self._sleep = sleep_fn
        self._rng = rng or random.Random()
        self._today_fn = today_fn
        self._warmed_up = False
        self._has_requested = False

    def warm_up(self, *, force: bool = False) -> bool:
        if self._warmed_up and not force:
            return True
        try:
            resp = self.session.get(TEFAS_WARMUP_URL, headers=dict(_BASE_HEADERS), timeout=self.timeout)
            ct = resp.headers.get("Content-Type", "") if getattr(resp, "headers", None) else ""
            blk = _detect_block(resp.status_code, resp.text or "", content_type=ct, expect_json=False)
            self._warmed_up = resp.status_code == 200 and blk is None
            return self._warmed_up
        except requests.RequestException:
            self._warmed_up = False
            return False

    def _pace(self) -> None:
        if self._has_requested and self.max_delay > 0:
            self._sleep(self._rng.uniform(self.min_delay, self.max_delay))
        self._has_requested = True

    def _post_bulk(
        self,
        fon_tipi: str,
        bas_str: str,
        bit_str: str,
        *,
        fund_code: Optional[str] = None,
    ) -> Tuple[str, List[Dict[str, Any]], Optional[int], str, Optional[str], Optional[str], Optional[str], bool]:
        payload: Dict[str, Any] = {
            "dil": "TR",
            "fonTipi": fon_tipi,
            "fonKod": fund_code,
            "fonGrup": None,
            "basTarih": bas_str,
            "bitTarih": bit_str,
            "fonTurKod": None,
            "fonUnvanTip": None,
            "kurucuKod": None,
            "fonTurAciklama": None,
            "sfonTurKod": None,
        }
        headers = {**_BASE_HEADERS, **_JSON_HEADERS}
        refreshed = False
        last_status: Optional[int] = None
        last_ct = ""
        attempt = 0

        while True:
            try:
                self._pace()
                resp = self.session.post(TEFAS_JSON_API_URL, json=payload, headers=headers, timeout=self.timeout)
                last_status = resp.status_code
                last_ct = resp.headers.get("Content-Type", "") if getattr(resp, "headers", None) else ""
                body = resp.text or ""

                if (resp.status_code == 429 or resp.status_code >= 500) and attempt < self.max_retries:
                    self._sleep((2 ** attempt) * 1.5 + self._rng.uniform(0.1, 0.6))
                    attempt += 1
                    continue

                blk = _detect_block(resp.status_code, body, content_type=last_ct, expect_json=True)
                if (resp.status_code in (401, 403) or blk in ("HTML_RESPONSE_FOR_JSON", "JS_CHALLENGE_BOBCMN")) and not refreshed:
                    refreshed = True
                    self.warm_up(force=True)
                    continue

                if blk:
                    return "SOURCE_BLOCKED", [], last_status, last_ct, None, None, blk, refreshed

                try:
                    parsed = json.loads(body, parse_float=Decimal, parse_int=Decimal)
                except (json.JSONDecodeError, ValueError, TypeError) as exc:
                    return "SOURCE_BLOCKED", [], last_status, last_ct, None, None, f"INVALID_JSON_RESPONSE:{exc}", refreshed

                if not isinstance(parsed, dict):
                    return "SOURCE_BLOCKED", [], last_status, last_ct, None, None, "INVALID_JSON_ROOT", refreshed

                err_code = parsed.get("errorCode")
                err_msg = parsed.get("errorMessage")
                err_code_str = str(err_code).strip() if err_code not in (None, "", 0, Decimal(0), "0") else None
                err_msg_str = str(err_msg).strip() if err_msg not in (None, "", "ok", "OK", "success") else None
                if err_code_str or err_msg_str:
                    is_err224 = (err_code_str is not None and err_code_str.upper() == "ERR-224") or (
                        err_msg_str is not None and "ERR-224" in err_msg_str.upper()
                    )
                    if is_err224 and attempt < self.max_retries:
                        self._sleep((2 ** attempt) * 2.0 + self._rng.uniform(0.1, 0.6))
                        attempt += 1
                        continue
                    return (
                        "SOURCE_BLOCKED",
                        [],
                        last_status,
                        last_ct,
                        err_code_str,
                        err_msg_str,
                        f"TEFAS_API_ERROR:{err_code_str or ''}:{err_msg_str or ''}",
                        refreshed,
                    )

                result_list = parsed.get("resultList")
                rows = result_list if isinstance(result_list, list) else []
                tagged_rows = []
                for r in rows:
                    if isinstance(r, dict):
                        item = dict(r)
                        item.setdefault("_api_fund_type", fon_tipi)
                        item.setdefault("_source", "TEFAS_BULK_API" if fund_code is None else "TEFAS_API")
                        tagged_rows.append(item)
                return "OK", tagged_rows, last_status, last_ct, None, None, None, refreshed
            except requests.RequestException as exc:
                if attempt < self.max_retries:
                    self._sleep((2 ** attempt) * 1.2 + self._rng.uniform(0.1, 0.6))
                    attempt += 1
                    continue
                return "SOURCE_BLOCKED", [], last_status, last_ct, None, None, f"{type(exc).__name__}:{exc}", refreshed

    def fetch_bulk(
        self,
        *,
        mode: str = "daily",
        days: Optional[int] = None,
        target_date: Optional[str] = None,
        expected_funds: Optional[Sequence[str]] = None,
        fund_types: Sequence[str] = BULK_FUND_TYPES,
        completed_chunks: Optional[Sequence[str]] = None,
    ) -> BulkFetchBatch:
        end_dt = datetime.strptime(normalize_iso_date(target_date), "%Y-%m-%d").date() if target_date else self._today_fn()
        span_days = days if (days and days > 0) else (7 if mode == "daily" else 60)
        start_dt = end_dt - timedelta(days=span_days)
        chunks = [(start_dt, end_dt)] if mode == "daily" else _split_chunks(start_dt, end_dt, max_days=26)

        done_chunks_list: List[str] = list(
            dict.fromkeys(str(x).strip() for x in (completed_chunks or []) if str(x).strip())
        )
        done_chunks_set: set[str] = set(done_chunks_list)
        failed_chunks_list: List[str] = []

        pending_pairs: List[Tuple[str, str, str, str]] = []
        for c_start, c_end in chunks:
            bas_str = c_start.strftime("%Y%m%d")
            bit_str = c_end.strftime("%Y%m%d")
            for ft in fund_types:
                chunk_key = f"{bas_str}_{bit_str}:{ft}"
                if chunk_key not in done_chunks_set:
                    pending_pairs.append((chunk_key, ft, bas_str, bit_str))

        if pending_pairs and not self._warmed_up:
            ok = self.warm_up()
            if not ok:
                return BulkFetchBatch(
                    status="SOURCE_BLOCKED",
                    block_reason="WARMUP_FAILED",
                    date_from=start_dt.isoformat(),
                    date_to=end_dt.isoformat(),
                    completed_chunks=done_chunks_list,
                )

        all_rows: List[Dict[str, Any]] = []
        queried_types: List[str] = []
        any_refreshed = False
        last_http: Optional[int] = None
        last_ct = ""
        consecutive_errors = 0
        last_error_info: Tuple[Optional[int], str, Optional[str], Optional[str], Optional[str]] = (
            None,
            "",
            None,
            None,
            None,
        )
        newly_completed_count = 0

        for chunk_key, ft, bas_str, bit_str in pending_pairs:
            if ft not in queried_types:
                queried_types.append(ft)
            status, rows, http_s, ct, err_c, err_m, blk, refreshed = self._post_bulk(
                ft, bas_str, bit_str, fund_code=None
            )
            last_http = http_s
            last_ct = ct
            any_refreshed = any_refreshed or refreshed
            if status == "SOURCE_BLOCKED":
                consecutive_errors += 1
                failed_chunks_list.append(chunk_key)
                last_error_info = (http_s, ct, err_c, err_m, blk)
                if consecutive_errors >= self.circuit_breaker_limit:
                    return BulkFetchBatch(
                        status="SOURCE_BLOCKED",
                        rows=all_rows,
                        http_status=http_s,
                        content_type=ct,
                        error_code=err_c,
                        error_message=err_m,
                        block_reason="CIRCUIT_BREAKER_TRIGGERED",
                        fund_types_queried=queried_types,
                        session_refreshed=any_refreshed,
                        date_from=start_dt.isoformat(),
                        date_to=end_dt.isoformat(),
                        completed_chunks=done_chunks_list,
                        failed_chunks=failed_chunks_list,
                    )
                continue

            consecutive_errors = 0
            newly_completed_count += 1
            done_chunks_set.add(chunk_key)
            done_chunks_list.append(chunk_key)
            all_rows.extend(rows)

        if failed_chunks_list and newly_completed_count == 0:
            http_s, ct, err_c, err_m, blk = last_error_info
            return BulkFetchBatch(
                status="SOURCE_BLOCKED",
                rows=all_rows,
                http_status=http_s,
                content_type=ct,
                error_code=err_c,
                error_message=err_m,
                block_reason=blk,
                fund_types_queried=queried_types,
                session_refreshed=any_refreshed,
                date_from=start_dt.isoformat(),
                date_to=end_dt.isoformat(),
                completed_chunks=done_chunks_list,
                failed_chunks=failed_chunks_list,
            )

        # Günlük modda toplu pakette gelmeyen aktif fonlar için nazik tekil retry
        retried: List[str] = []
        if mode == "daily" and expected_funds:
            seen_codes = {
                str(r.get("fonKodu") or r.get("FONKODU") or "").strip().upper()
                for r in all_rows
            }
            missing = [str(c).strip().upper() for c in expected_funds if str(c).strip().upper() not in seen_codes]
            bas_str = start_dt.strftime("%Y%m%d")
            bit_str = end_dt.strftime("%Y%m%d")
            for m_code in missing[:30]:
                retried.append(m_code)
                for ft in fund_types:
                    st, rows, *_ = self._post_bulk(ft, bas_str, bit_str, fund_code=m_code)
                    if st == "OK" and rows:
                        all_rows.extend(rows)
                        break

        final_status = "PARTIAL" if failed_chunks_list else "OK"
        return BulkFetchBatch(
            status=final_status,
            rows=all_rows,
            http_status=last_http or 200,
            content_type=last_ct or "application/json",
            block_reason=last_error_info[4] if failed_chunks_list else None,
            fund_types_queried=queried_types,
            session_refreshed=any_refreshed,
            date_from=start_dt.isoformat(),
            date_to=end_dt.isoformat(),
            missing_retried=retried,
            completed_chunks=done_chunks_list,
            failed_chunks=failed_chunks_list,
        )

    def fetch_secondary_channel(self, fund_code: str, target_date: Optional[str] = None) -> SecondaryCheckOutcome:
        """Tur 2 bağımsız 2. kanal (FonAnaliz.aspx HTML) doğrulaması."""
        code = str(fund_code or "").strip().upper()
        try:
            self._pace()
            resp = self.session.get(
                TEFAS_SECONDARY_HTML_URL,
                params={"FonKod": code},
                headers={**_BASE_HEADERS, "Referer": TEFAS_WARMUP_URL},
                timeout=self.timeout,
            )
            ct = resp.headers.get("Content-Type", "") if getattr(resp, "headers", None) else ""
            blk = _detect_block(resp.status_code, resp.text or "", content_type=ct, expect_json=False)
            if blk:
                return SecondaryCheckOutcome(status="SOURCE_BLOCKED", reason=blk)

            plain = _WS_RE.sub(
                " ",
                html_lib.unescape(_TAG_STRIP_RE.sub(" ", re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", resp.text or "", flags=re.I | re.S))),
            ).strip()
            p_match = re.search(r"(?:Son Fiyat \(TL\)|Son Fiyat|Birim Pay Fiyatı)\s*[:\-]?\s*([0-9][0-9.,]{0,24})", plain, re.I)
            if not p_match:
                return SecondaryCheckOutcome(status="UNAVAILABLE", reason="PRICE_NOT_FOUND_IN_HTML")
            price = parse_decimal_strict(p_match.group(1), quant=PRICE_QUANT, allow_zero=False, field_name="secondary_price")
            d_match = _DATE_RE.search(plain)
            p_date = normalize_iso_date(d_match.group(1)) if d_match else target_date
            return SecondaryCheckOutcome(status="OK", price=price, date=p_date)
        except (requests.RequestException, DecimalParseError) as exc:
            return SecondaryCheckOutcome(status="UNAVAILABLE", reason=f"{type(exc).__name__}:{exc}")

    def close(self) -> None:
        try:
            self.session.close()
        except Exception:
            pass
