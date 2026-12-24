"""
TEFAS Audit Agent — Bağımsız Oturumlu JSON API İstemcisi (Zero-Float Decimal)
Dosya: backend/audit_agent/tefas_client.py

Bağımsızlık Stratejisi:
- `tefas_fetcher.py` modülünden HİÇBİR fonksiyon, sınıf veya sabit import EDİLMEZ.
- Kendi bağımsız `requests.Session()` oturumu, `TarihselVeriler.aspx` çerez ısıtması
  (`warmup`), `json.loads(..., parse_float=Decimal, parse_int=Decimal)` ayrıştırıcısı,
  `YAT -> EMK -> BYF` yedek tip denemesi ve `window["bobcmn"]` challenge tespiti içerir.
- Eski `FonAnaliz.aspx` HTML regex ayrıştırıcısı varsayılan akıştan çıkarılmıştır;
  yalnızca açıkça `source="fon_analiz_html"` seçilirse devreye girer.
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
from typing import Any, Callable, Dict, List, Optional, Tuple

import requests

from .decimal_parser import (
    PRICE_QUANT,
    UNIT_QUANT,
    VALUE_QUANT,
    AuditDecimalError,
    decimal_str,
    normalize_audit_date,
    parse_audit_decimal,
)

TEFAS_HOME_URL = "https://www.tefas.gov.tr/"
TEFAS_WARMUP_URL = "https://www.tefas.gov.tr/TarihselVeriler.aspx"
TEFAS_JSON_API_URL = "https://www.tefas.gov.tr/api/funds/fonGnlBlgSiraliGetirDosya"
TEFAS_FUND_ANALYSIS_URL = "https://www.tefas.gov.tr/FonAnaliz.aspx"

FUND_TYPE_FALLBACK_ORDER: Tuple[str, ...] = ("YAT", "EMK", "BYF")
VALID_TEFAS_SOURCES: Tuple[str, ...] = ("json_api", "fon_analiz_html")
DEFAULT_CANARY_FUNDS: Tuple[str, ...] = ("TI3", "TCD", "GTA", "IPJ", "KZL")

# Pasif `TSPD` scripti gerçek Next.js TEFAS sayfalarında da bulunabildiği için
# bilinçli olarak bu listede YOKTUR.
_BLOCK_SIGNATURES: Tuple[str, ...] = (
    "captcha",
    "cloudflare",
    "cf-browser-verification",
    "access denied",
    "erişim engellendi",
    "erisim engellendi",
    "request rejected",
    "too many requests",
    "err-224",
    "web application firewall",
    "güvenlik doğrulaması",
    "robot değilim",
    "attention required",
    "incapsula",
    "akamai",
    "ddos-guard",
)

_REAL_TEFAS_HTML_MARKERS: Tuple[str, ...] = (
    "__NEXT_DATA__",
    "TarihselVeriler",
    "MainContent_",
    '<div id="__next"',
)

_BASE_SESSION_HEADERS: Dict[str, str] = {
    "User-Agent": "python-requests/tefas-client",
    "Accept-Language": "tr-TR,tr;q=0.9",
}

_JSON_POST_HEADERS: Dict[str, str] = {
    "Accept": "application/json, text/plain, */*",
    "Content-Type": "application/json",
    "Referer": TEFAS_WARMUP_URL,
    "Origin": "https://www.tefas.gov.tr",
    "X-Requested-With": "XMLHttpRequest",
}

_TAG_STRIP_RE = re.compile(r"<[^>]+>", re.DOTALL)
_WS_COLLAPSE_RE = re.compile(r"\s+")
_NUM_TOKEN_RE = re.compile(r"([0-9][0-9.,\s]{0,30})")
_DATE_TOKEN_RE = re.compile(r"(\d{2}[./]\d{2}[./]\d{4}|\d{4}-\d{2}-\d{2})")


@dataclass
class TefasFetchOutcome:
    """Bağımsız TEFAS kaynağından tek bir fon için elde edilen sonuç."""

    fund_code: str
    status: str  # OK | NOT_PUBLISHED | SOURCE_BLOCKED | NOT_FOUND | PARSE_ERROR
    price: Optional[Decimal] = None
    date: Optional[str] = None
    total_value: Optional[Decimal] = None
    unit_count: Optional[Decimal] = None
    fund_type: Optional[str] = None
    fund_title: Optional[str] = None
    investor_count: Optional[int] = None
    exchange_bulletin_price: Optional[Decimal] = None
    api_fund_type: Optional[str] = None
    http_status: Optional[int] = None
    block_reason: Optional[str] = None
    source_url: Optional[str] = None
    raw_evidence: Dict[str, Any] = field(default_factory=dict)

    def to_evidence_dict(self) -> Dict[str, Any]:
        return {
            "status": self.status,
            "fund_code": self.fund_code,
            "source_url": self.source_url,
            "http_status": self.http_status,
            "price": decimal_str(self.price, PRICE_QUANT),
            "date": self.date,
            "total_value": decimal_str(self.total_value, VALUE_QUANT),
            "unit_count": decimal_str(self.unit_count, UNIT_QUANT),
            "investor_count": self.investor_count,
            "exchange_bulletin_price": decimal_str(self.exchange_bulletin_price, PRICE_QUANT),
            "api_fund_type": self.api_fund_type,
            "fund_type": self.fund_type,
            "fund_title": self.fund_title,
            "block_reason": self.block_reason,
            "errorCode": self.raw_evidence.get("errorCode"),
            "errorMessage": self.raw_evidence.get("errorMessage"),
            "snippet": self.raw_evidence.get("snippet"),
        }


def _strip_html(raw: str) -> str:
    text = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", raw, flags=re.DOTALL | re.IGNORECASE)
    text = _TAG_STRIP_RE.sub(" ", text)
    text = html_lib.unescape(text)
    return _WS_COLLAPSE_RE.sub(" ", text).strip()


def _has_bobcmn_challenge(body: str) -> bool:
    return 'window["bobcmn"]' in body or "window['bobcmn']" in body


def _has_real_tefas_html(body: str) -> bool:
    return any(marker in body for marker in _REAL_TEFAS_HTML_MARKERS)


def detect_tefas_block(
    http_status: int,
    body: str,
    *,
    content_type: str = "",
    expect_json: bool = False,
) -> Optional[str]:
    """
    Gerçek WAF / JS challenge / HTTP blok yanıtlarını tespit eder.
    NOT: Gerçek Next.js TEFAS sayfaları pasif `TSPD` scripti içerebildiğinden
    yalnızca `"TSPD"` geçmesi engel olarak İŞARETLENMEZ.
    """
    if http_status in (401, 403, 429) or http_status >= 500:
        return f"HTTP {http_status}"

    if not body or not body.strip():
        return "EMPTY_BODY"

    stripped = body.lstrip()
    ct_lower = (content_type or "").lower()
    has_bobcmn = _has_bobcmn_challenge(body)

    if expect_json:
        if "text/html" in ct_lower or stripped.startswith("<"):
            return "JS_CHALLENGE_BOBCMN" if has_bobcmn else "HTML_RESPONSE_FOR_JSON"
    elif has_bobcmn and not _has_real_tefas_html(body):
        return "JS_CHALLENGE_BOBCMN"

    if expect_json and stripped.startswith("{"):
        return None

    lowered = body.lower()
    for sig in _BLOCK_SIGNATURES:
        if sig in lowered:
            return f"BLOCK_SIGNATURE:{sig}"

    return None


def _is_non_empty_error_code(value: Any) -> bool:
    if value is None:
        return False
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, Decimal)):
        return value != 0
    text = str(value).strip()
    return bool(text) and text not in {"0", "null", "None"}


def _is_non_empty_error_message(value: Any) -> bool:
    if value is None:
        return False
    text = str(value).strip()
    return bool(text) and text.lower() not in {"null", "none", "ok", "success"}


def _safe_optional_decimal(
    value: Any,
    *,
    quant: Decimal,
    allow_zero: bool,
    field_name: str,
) -> Optional[Decimal]:
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    try:
        return parse_audit_decimal(
            value,
            quant=quant,
            allow_zero=allow_zero,
            field_name=field_name,
        )
    except AuditDecimalError:
        return None


def _select_json_row(
    rows: List[Dict[str, Any]],
    fund_code: str,
    norm_target_date: Optional[str],
) -> Optional[Tuple[str, Dict[str, Any]]]:
    dated: List[Tuple[str, Dict[str, Any]]] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        raw_code = row.get("fonKodu")
        if raw_code is not None and str(raw_code).strip().upper() != fund_code:
            continue
        raw_date = row.get("tarih")
        if raw_date is None:
            continue
        try:
            iso_date = normalize_audit_date(raw_date)
        except AuditDecimalError:
            continue
        dated.append((iso_date, row))

    if not dated:
        # Eğer fonKodu filtresi yüzünden boş kaldıysa kod kontrolü olmadan tekrar dene
        for row in rows:
            if not isinstance(row, dict) or row.get("tarih") is None:
                continue
            try:
                dated.append((normalize_audit_date(row.get("tarih")), row))
            except AuditDecimalError:
                continue

    if not dated:
        return None

    dated.sort(key=lambda pair: pair[0])

    if norm_target_date:
        for iso_date, row in dated:
            if iso_date == norm_target_date:
                return iso_date, row
        earlier = [pair for pair in dated if pair[0] <= norm_target_date]
        if earlier:
            return earlier[-1]

    return dated[-1]


def parse_tefas_json_response(
    body: str,
    fund_code: str,
    *,
    target_date: Optional[str] = None,
    http_status: int = 200,
    content_type: str = "application/json",
    api_fund_type: str = "YAT",
    source_url: Optional[str] = None,
) -> TefasFetchOutcome:
    """
    TEFAS `POST /api/funds/fonGnlBlgSiraliGetirDosya` yanıtını
    STRICT zero-float `json.loads(..., parse_float=Decimal, parse_int=Decimal)`
    ile ayrıştırır.
    """
    code = str(fund_code or "").strip().upper()
    url = source_url or TEFAS_JSON_API_URL

    block_reason = detect_tefas_block(
        http_status,
        body,
        content_type=content_type,
        expect_json=True,
    )
    if block_reason:
        return TefasFetchOutcome(
            fund_code=code,
            status="SOURCE_BLOCKED",
            api_fund_type=api_fund_type,
            http_status=http_status,
            block_reason=block_reason,
            source_url=url,
            raw_evidence={"snippet": (body or "")[:400]},
        )

    try:
        payload = json.loads(body, parse_float=Decimal, parse_int=Decimal)
    except (json.JSONDecodeError, ValueError, TypeError) as exc:
        return TefasFetchOutcome(
            fund_code=code,
            status="SOURCE_BLOCKED",
            api_fund_type=api_fund_type,
            http_status=http_status,
            block_reason=f"INVALID_JSON_RESPONSE: {exc}",
            source_url=url,
            raw_evidence={"snippet": (body or "")[:400]},
        )

    if not isinstance(payload, dict):
        return TefasFetchOutcome(
            fund_code=code,
            status="SOURCE_BLOCKED",
            api_fund_type=api_fund_type,
            http_status=http_status,
            block_reason="INVALID_JSON_ROOT",
            source_url=url,
            raw_evidence={"snippet": (body or "")[:400]},
        )

    err_code = payload.get("errorCode")
    err_msg = payload.get("errorMessage")
    if _is_non_empty_error_code(err_code) or _is_non_empty_error_message(err_msg):
        return TefasFetchOutcome(
            fund_code=code,
            status="SOURCE_BLOCKED",
            api_fund_type=api_fund_type,
            http_status=http_status,
            block_reason=f"TEFAS_API_ERROR:{err_code or ''}:{err_msg or ''}",
            source_url=url,
            raw_evidence={
                "errorCode": str(err_code) if err_code is not None else None,
                "errorMessage": str(err_msg) if err_msg is not None else None,
                "snippet": (body or "")[:400],
            },
        )

    result_list = payload.get("resultList")
    if not isinstance(result_list, list) or not result_list:
        return TefasFetchOutcome(
            fund_code=code,
            status="NOT_PUBLISHED",
            api_fund_type=api_fund_type,
            http_status=http_status,
            block_reason="EMPTY_RESULT_LIST",
            source_url=url,
            raw_evidence={"api_fund_type": api_fund_type, "snippet": (body or "")[:300]},
        )

    norm_target: Optional[str] = None
    if target_date:
        try:
            norm_target = normalize_audit_date(target_date)
        except AuditDecimalError:
            norm_target = None

    selected = _select_json_row(result_list, code, norm_target)
    if selected is None:
        return TefasFetchOutcome(
            fund_code=code,
            status="NOT_PUBLISHED",
            api_fund_type=api_fund_type,
            http_status=http_status,
            block_reason="NO_VALID_DATE_ROW",
            source_url=url,
            raw_evidence={"api_fund_type": api_fund_type, "row_count": len(result_list)},
        )

    row_date, row = selected
    price = _safe_optional_decimal(
        row.get("fiyat"),
        quant=PRICE_QUANT,
        allow_zero=False,
        field_name="fiyat",
    )
    total_value = _safe_optional_decimal(
        row.get("portfoyBuyukluk"),
        quant=VALUE_QUANT,
        allow_zero=False,
        field_name="portfoyBuyukluk",
    )
    unit_count = _safe_optional_decimal(
        row.get("tedPaySayisi"),
        quant=UNIT_QUANT,
        allow_zero=False,
        field_name="tedPaySayisi",
    )
    inv_dec = _safe_optional_decimal(
        row.get("kisiSayisi"),
        quant=Decimal("1"),
        allow_zero=True,
        field_name="kisiSayisi",
    )
    investor_count = int(inv_dec) if inv_dec is not None else None
    exchange_bulletin_price = _safe_optional_decimal(
        row.get("borsaBultenFiyat"),
        quant=PRICE_QUANT,
        allow_zero=True,
        field_name="borsaBultenFiyat",
    )
    fund_title_raw = row.get("fonUnvan")
    fund_title = str(fund_title_raw).strip() if fund_title_raw is not None and str(fund_title_raw).strip() else None
    fund_type_raw = row.get("fonTurAciklama")
    fund_type = str(fund_type_raw).strip() if fund_type_raw is not None and str(fund_type_raw).strip() else api_fund_type

    row_evidence = {
        k: (str(v) if isinstance(v, Decimal) else v)
        for k, v in row.items()
    }

    if price is None:
        return TefasFetchOutcome(
            fund_code=code,
            status="PARSE_ERROR",
            date=row_date,
            total_value=total_value,
            unit_count=unit_count,
            investor_count=investor_count,
            exchange_bulletin_price=exchange_bulletin_price,
            api_fund_type=api_fund_type,
            fund_type=fund_type,
            fund_title=fund_title,
            http_status=http_status,
            block_reason="INVALID_OR_MISSING_FIYAT",
            source_url=url,
            raw_evidence={"row": row_evidence, "snippet": json.dumps(row_evidence, ensure_ascii=False)[:400]},
        )

    return TefasFetchOutcome(
        fund_code=code,
        status="OK",
        price=price,
        date=row_date,
        total_value=total_value,
        unit_count=unit_count,
        investor_count=investor_count,
        exchange_bulletin_price=exchange_bulletin_price,
        api_fund_type=api_fund_type,
        fund_type=fund_type,
        fund_title=fund_title,
        http_status=http_status,
        source_url=url,
        raw_evidence={"row": row_evidence, "snippet": json.dumps(row_evidence, ensure_ascii=False)[:400]},
    )


def _extract_after_label(html: str, plain_text: str, labels: Tuple[str, ...]) -> Optional[str]:
    for label in labels:
        escaped = re.escape(label)
        html_pattern = re.compile(
            rf"{escaped}\s*(?:</(?:span|th|td|dt|strong|label|div)>\s*)*(?:<(?:span|td|dd|strong|div)[^>]*>\s*)+([^<]{{1,120}})",
            re.IGNORECASE | re.DOTALL,
        )
        m = html_pattern.search(html)
        if m:
            candidate = html_lib.unescape(_WS_COLLAPSE_RE.sub(" ", m.group(1))).strip()
            if candidate and candidate not in {"-", "--", "N/A"}:
                return candidate

        text_pattern = re.compile(rf"{escaped}\s*[:\-]?\s*([^\n|]{{1,80}})", re.IGNORECASE)
        m2 = text_pattern.search(plain_text)
        if m2:
            candidate = m2.group(1).strip()
            if candidate and candidate not in {"-", "--", "N/A"}:
                return candidate
    return None


def _extract_number_after_label(
    html: str,
    plain_text: str,
    labels: Tuple[str, ...],
    *,
    quant: Decimal,
    field_name: str,
    allow_zero: bool = False,
) -> Optional[Decimal]:
    raw_val = _extract_after_label(html, plain_text, labels)
    if not raw_val:
        return None
    m = _NUM_TOKEN_RE.search(raw_val)
    if not m:
        return None
    try:
        return parse_audit_decimal(
            m.group(1).strip(),
            quant=quant,
            allow_zero=allow_zero,
            field_name=field_name,
        )
    except AuditDecimalError:
        return None


def _extract_date_from_html(html: str, plain_text: str) -> Optional[str]:
    labelled = _extract_after_label(
        html,
        plain_text,
        ("Fiyat Tarihi", "Son İşlem Tarihi", "Veri Tarihi", "Son Veri Tarihi", "Tarih"),
    )
    if labelled:
        m = _DATE_TOKEN_RE.search(labelled)
        if m:
            try:
                return normalize_audit_date(m.group(1))
            except AuditDecimalError:
                pass

    ctx_match = re.search(
        r"Son\s+Fiyat.{0,220}?(\d{2}[./]\d{2}[./]\d{4}|\d{4}-\d{2}-\d{2})",
        plain_text,
        re.IGNORECASE,
    )
    if ctx_match:
        try:
            return normalize_audit_date(ctx_match.group(1))
        except AuditDecimalError:
            pass

    return None


def parse_fon_analiz_html(
    html: str,
    fund_code: str,
    *,
    http_status: int = 200,
    source_url: Optional[str] = None,
) -> TefasFetchOutcome:
    """
    Opsiyonel/yedek HTML ayrıştırıcı (`source="fon_analiz_html"`).
    Varsayılan akış `parse_tefas_json_response` kullanır.
    """
    code = str(fund_code or "").strip().upper()
    url = source_url or f"{TEFAS_FUND_ANALYSIS_URL}?FonKod={code}"

    block_reason = detect_tefas_block(http_status, html, content_type="text/html", expect_json=False)
    if block_reason:
        return TefasFetchOutcome(
            fund_code=code,
            status="SOURCE_BLOCKED",
            http_status=http_status,
            block_reason=block_reason,
            source_url=url,
            raw_evidence={"snippet": (html or "")[:400]},
        )

    plain = _strip_html(html)
    if not plain:
        return TefasFetchOutcome(
            fund_code=code,
            status="SOURCE_BLOCKED",
            http_status=http_status,
            block_reason="EMPTY_PARSED_TEXT",
            source_url=url,
            raw_evidence={"snippet": ""},
        )

    fund_title: Optional[str] = None
    title_match = re.search(
        r'id="[^"]*LabelFund[^"]*"[^>]*>(.*?)</',
        html,
        re.IGNORECASE | re.DOTALL,
    )
    if title_match:
        fund_title = _strip_html(title_match.group(1)) or None

    price = _extract_number_after_label(
        html,
        plain,
        ("Son Fiyat (TL)", "Son Fiyat", "Birim Pay Fiyatı"),
        quant=PRICE_QUANT,
        field_name="price",
        allow_zero=False,
    )
    total_value = _extract_number_after_label(
        html,
        plain,
        ("Fon Toplam Değer (TL)", "Fon Toplam Değer", "Fon Toplam Değeri (TL)", "Fon Toplam Değeri"),
        quant=VALUE_QUANT,
        field_name="total_value",
        allow_zero=False,
    )
    unit_count = _extract_number_after_label(
        html,
        plain,
        ("Tedavüldeki Pay Sayısı", "Pay Sayısı", "Tedavüldeki Pay"),
        quant=UNIT_QUANT,
        field_name="unit_count",
        allow_zero=False,
    )
    fund_type = _extract_after_label(
        html,
        plain,
        ("Kategorisi", "Kategori", "Fon Tipi", "Şemsiye Fon Türü"),
    )
    if fund_type and len(fund_type) > 80:
        fund_type = fund_type[:80].strip()

    price_date = _extract_date_from_html(html, plain)

    snippet = plain[:500]
    if price is None:
        return TefasFetchOutcome(
            fund_code=code,
            status="SOURCE_BLOCKED" if "fon bulunamad" not in plain.lower() else "NOT_FOUND",
            http_status=http_status,
            block_reason="PRICE_NOT_FOUND_IN_HTML" if "fon bulunamad" not in plain.lower() else "FUND_NOT_FOUND",
            source_url=url,
            fund_title=fund_title,
            fund_type=fund_type,
            date=price_date,
            total_value=total_value,
            unit_count=unit_count,
            raw_evidence={"snippet": snippet},
        )

    return TefasFetchOutcome(
        fund_code=code,
        status="OK",
        price=price,
        date=price_date,
        total_value=total_value,
        unit_count=unit_count,
        fund_type=fund_type,
        fund_title=fund_title,
        http_status=http_status,
        source_url=url,
        raw_evidence={"snippet": snippet},
    )


class IndependentTefasClient:
    """
    Canlı TEFAS `TarihselVeriler.aspx` warmup + `fonGnlBlgSiraliGetirDosya` JSON API
    sözleşmesine uyumlu, tamamen bağımsız denetim istemcisi.
    """

    def __init__(
        self,
        *,
        source: str = "json_api",
        min_delay: float = 0.8,
        max_delay: float = 2.0,
        timeout: int = 20,
        max_retries: int = 3,
        lookback_days: int = 10,
        today_fn: Callable[[], date] = date.today,
        session: Optional[requests.Session] = None,
        sleep_fn: Callable[[float], None] = time.sleep,
        rng: Optional[random.Random] = None,
    ) -> None:
        src = str(source or "json_api").strip().lower()
        if src not in VALID_TEFAS_SOURCES:
            raise ValueError(f"Geçersiz source: {source!r}. Beklenen: {VALID_TEFAS_SOURCES}")
        if min_delay < 0 or max_delay < min_delay:
            raise ValueError("min_delay >= 0 ve max_delay >= min_delay olmalıdır.")
        if lookback_days < 1:
            raise ValueError("lookback_days >= 1 olmalıdır.")

        self.source = src
        self.min_delay = min_delay
        self.max_delay = max_delay
        self.timeout = timeout
        self.max_retries = max_retries
        self.lookback_days = lookback_days
        self._today_fn = today_fn
        self.session = session or requests.Session()
        self.session.headers.update(_BASE_SESSION_HEADERS)
        self._sleep = sleep_fn
        self._rng = rng or random.Random()
        self._warmed_up = False
        self._has_requested = False

    def warm_up(self, *, force: bool = False) -> bool:
        """
        `GET https://www.tefas.gov.tr/TarihselVeriler.aspx` ile oturum çerezlerini
        (`tefas.clientDeviceId`, `xidaaaaaaaaaaaaaaaa_session_`, `wid*`, `NEXT_LOCALE`)
        oturumda saklar. Pasif `TSPD` scripti engel sayılmaz.
        """
        if self._warmed_up and not force:
            return True
        try:
            resp = self.session.get(
                TEFAS_WARMUP_URL,
                headers=dict(_BASE_SESSION_HEADERS),
                timeout=self.timeout,
            )
            ct = resp.headers.get("Content-Type", "") if getattr(resp, "headers", None) else ""
            block_reason = detect_tefas_block(
                resp.status_code,
                resp.text or "",
                content_type=ct,
                expect_json=False,
            )
            self._warmed_up = resp.status_code == 200 and block_reason is None
            return self._warmed_up
        except requests.RequestException:
            self._warmed_up = False
            return False

    def _apply_jitter(self) -> None:
        if self._has_requested and self.max_delay > 0:
            delay = self._rng.uniform(self.min_delay, self.max_delay)
            if delay > 0:
                self._sleep(delay)
        self._has_requested = True

    def _resolve_date_window(self, target_date: Optional[str]) -> Tuple[str, str, Optional[str]]:
        norm_target: Optional[str] = None
        if target_date:
            norm_target = normalize_audit_date(target_date)
            end_dt = datetime.strptime(norm_target, "%Y-%m-%d").date()
        else:
            end_dt = self._today_fn()

        start_dt = end_dt - timedelta(days=self.lookback_days)
        return start_dt.strftime("%Y%m%d"), end_dt.strftime("%Y%m%d"), norm_target

    def _post_json_once(
        self,
        fund_code: str,
        fon_tipi: str,
        bas_tarih: str,
        bit_tarih: str,
        norm_target: Optional[str],
    ) -> TefasFetchOutcome:
        payload: Dict[str, Any] = {
            "dil": "TR",
            "fonTipi": fon_tipi,
            "fonKod": fund_code,
            "fonGrup": None,
            "basTarih": bas_tarih,
            "bitTarih": bit_tarih,
            "fonTurKod": None,
            "fonUnvanTip": None,
            "kurucuKod": None,
            "fonTurAciklama": None,
            "sfonTurKod": None,
        }
        headers = {**_BASE_SESSION_HEADERS, **_JSON_POST_HEADERS}

        last_error: Optional[str] = None
        last_status: Optional[int] = None
        refreshed_once = False

        for attempt in range(self.max_retries + 1):
            try:
                resp = self.session.post(
                    TEFAS_JSON_API_URL,
                    json=payload,
                    headers=headers,
                    timeout=self.timeout,
                )
                last_status = resp.status_code
                body = resp.text or ""
                ct = resp.headers.get("Content-Type", "") if getattr(resp, "headers", None) else ""

                # 429 veya geçici 5xx -> exponential backoff
                if resp.status_code in (429, 502, 503, 504) and attempt < self.max_retries:
                    backoff = (2 ** attempt) * 1.5 + self._rng.uniform(0.1, 0.7)
                    self._sleep(backoff)
                    continue

                # Beklenmedik 401/403 veya HTML challenge -> warmup'ı BİR KEZ yenile ve tekrar dene
                block_reason = detect_tefas_block(
                    resp.status_code,
                    body,
                    content_type=ct,
                    expect_json=True,
                )
                is_refreshable = resp.status_code in (401, 403) or block_reason in (
                    "HTML_RESPONSE_FOR_JSON",
                    "JS_CHALLENGE_BOBCMN",
                )
                if is_refreshable and not refreshed_once:
                    refreshed_once = True
                    self.warm_up(force=True)
                    continue

                return parse_tefas_json_response(
                    body,
                    fund_code,
                    target_date=norm_target,
                    http_status=resp.status_code,
                    content_type=ct,
                    api_fund_type=fon_tipi,
                    source_url=TEFAS_JSON_API_URL,
                )
            except requests.RequestException as exc:
                last_error = f"{type(exc).__name__}: {exc}"
                if attempt < self.max_retries:
                    backoff = (2 ** attempt) * 1.2 + self._rng.uniform(0.1, 0.5)
                    self._sleep(backoff)
                    continue

        return TefasFetchOutcome(
            fund_code=fund_code,
            status="SOURCE_BLOCKED",
            api_fund_type=fon_tipi,
            http_status=last_status,
            block_reason=last_error or "REQUEST_FAILED",
            source_url=TEFAS_JSON_API_URL,
            raw_evidence={"snippet": last_error or ""},
        )

    def _fetch_fund_json_api(self, code: str, target_date: Optional[str]) -> TefasFetchOutcome:
        if not self._warmed_up:
            self.warm_up()

        bas_tarih, bit_tarih, norm_target = self._resolve_date_window(target_date)
        last_status: Optional[int] = 200

        for fon_tipi in FUND_TYPE_FALLBACK_ORDER:
            self._apply_jitter()
            outcome = self._post_json_once(code, fon_tipi, bas_tarih, bit_tarih, norm_target)
            last_status = outcome.http_status
            if outcome.status == "NOT_PUBLISHED":
                continue
            return outcome

        return TefasFetchOutcome(
            fund_code=code,
            status="NOT_PUBLISHED",
            date=None,
            http_status=last_status,
            block_reason="EMPTY_RESULT_LIST_ALL_TYPES",
            source_url=TEFAS_JSON_API_URL,
            raw_evidence={
                "tried_types": list(FUND_TYPE_FALLBACK_ORDER),
                "basTarih": bas_tarih,
                "bitTarih": bit_tarih,
            },
        )

    def _fetch_fund_html_legacy(self, code: str) -> TefasFetchOutcome:
        url = f"{TEFAS_FUND_ANALYSIS_URL}?FonKod={code}"
        if not self._warmed_up:
            self.warm_up()

        self._apply_jitter()

        last_error: Optional[str] = None
        last_status: Optional[int] = None

        for attempt in range(self.max_retries + 1):
            try:
                resp = self.session.get(
                    TEFAS_FUND_ANALYSIS_URL,
                    params={"FonKod": code},
                    headers={**_BASE_SESSION_HEADERS, "Referer": TEFAS_HOME_URL, "Connection": "close"},
                    timeout=self.timeout,
                )
                last_status = resp.status_code
                body = resp.text or ""

                if resp.status_code in (429, 502, 503, 504) and attempt < self.max_retries:
                    backoff = (2 ** attempt) * 1.5 + self._rng.uniform(0.1, 0.7)
                    self._sleep(backoff)
                    continue

                return parse_fon_analiz_html(
                    body,
                    code,
                    http_status=resp.status_code,
                    source_url=url,
                )
            except requests.RequestException as exc:
                last_error = f"{type(exc).__name__}: {exc}"
                if attempt < self.max_retries:
                    backoff = (2 ** attempt) * 1.2 + self._rng.uniform(0.1, 0.5)
                    self._sleep(backoff)
                    continue

        return TefasFetchOutcome(
            fund_code=code,
            status="SOURCE_BLOCKED",
            http_status=last_status,
            block_reason=last_error or "REQUEST_FAILED",
            source_url=url,
            raw_evidence={"snippet": last_error or ""},
        )

    def fetch_fund(self, fund_code: str, *, target_date: Optional[str] = None) -> TefasFetchOutcome:
        code = str(fund_code or "").strip().upper()
        if self.source == "fon_analiz_html":
            return self._fetch_fund_html_legacy(code)
        return self._fetch_fund_json_api(code, target_date)

    def close(self) -> None:
        try:
            self.session.close()
        except Exception:
            pass
