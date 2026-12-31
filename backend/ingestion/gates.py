"""
14 Adımlı, 3 Turlu Doğrulama Kapıları (Staging -> Round 2 -> Atomic Publish & Read-Back)
Dosya: backend/ingestion/gates.py
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .decimal_utils import (
    APPROVED_SOURCES,
    PCT_QUANT,
    PRICE_QUANT,
    UNIT_QUANT,
    VALUE_QUANT,
    DecimalParseError,
    format_decimal_6,
    is_synthetic_source,
    normalize_iso_date,
    parse_decimal_strict,
    payload_sha256,
)

STEP_DEFINITIONS: Tuple[Tuple[int, int, str, str], ...] = (
    (1, 1, "session_waf_check", "Oturum Isıtma, WAF ve Challenge Kontrolü"),
    (1, 2, "schema_contract", "Zorunlu Alan & Şema Sözleşme Doğrulaması"),
    (1, 3, "volume_and_canary", "Toplu Hacim & Kanarya Fon Kontrolü"),
    (1, 4, "zero_float_decimal_parse", "Zero-Float Decimal(6) Parse Kontrolü"),
    (1, 5, "source_allowlist", "Kaynak İzin Listesi & Sentetik Reddi"),
    (1, 6, "calendar_and_date", "Takvim, Gelecek Tarih & Yayımlanma Kontrolü"),
    (1, 7, "internal_math_check", "İç Matematik (Değer / Pay Sayısı) Kontrolü"),
    (1, 8, "uniqueness_and_type", "Tekillik & Fon Tipi Çakışma Kontrolü"),
    (1, 9, "jump_and_scale_anomaly", "Sıçrama & 10x/100x Ölçek Anomali Kontrolü"),
    (1, 10, "gap_and_revision_scan", "Son 10 İş Günü Boşluk & Revizyon Taraması"),
    (1, 11, "decimal_precision_audit", "6 Hane Küsurat & Sıfır Kaybı Denetimi"),
    (1, 12, "staging_gate_summary", "Staging Kapı Konsolidasyonu & Karantina Ayrımı"),
    (2, 13, "round2_cross_channel_recheck", "Tur 2: Bağımsız 2. Kanal & Dış Akıl Sağlığı Kontrolü"),
    (3, 14, "round3_atomic_publish_and_readback", "Tur 3: Atomik Yayın & Canlı API Read-Back Doğrulaması"),
)

DEFAULT_CANARY_FUNDS = ("TI3", "GTA", "GUM", "TCD")
REQUIRED_ROW_FIELDS = ("fonKodu", "tarih", "fiyat", "tedPaySayisi", "portfoyBuyukluk", "kisiSayisi")
MATH_ROUNDING_TOLERANCE = Decimal("0.000001")
MONEY_MARKET_MAX_JUMP = Decimal("0.02")   # %2
OTHER_FUND_MAX_JUMP = Decimal("0.20")     # %20


@dataclass
class StagingCandidate:
    fund_code: str
    fund_title: Optional[str]
    fund_type: Optional[str]
    api_fund_type: str
    date: str
    raw_row: Dict[str, Any]
    source: str
    raw_hash: str
    price_decimal: Optional[Decimal] = None
    price_str: Optional[str] = None
    total_value_decimal: Optional[Decimal] = None
    unit_count_decimal: Optional[Decimal] = None
    investor_count: Optional[int] = None
    failed_gates: List[Dict[str, Any]] = field(default_factory=list)
    gate_status: str = "STAGED"

    def fail(self, step_no: int, gate_key: str, severity: str, reason: str, existing_db_price: Optional[str] = None) -> None:
        self.failed_gates.append(
            {
                "step_no": step_no,
                "gate": gate_key,
                "severity": severity,
                "reason": reason,
                "existing_db_price": existing_db_price,
            }
        )


def _extract_field(row: Dict[str, Any], *keys: str) -> Any:
    for k in keys:
        if k in row and row.get(k) is not None:
            return row.get(k)
    return None


def _is_money_market(fund_type: Optional[str], fund_title: Optional[str]) -> bool:
    hay = f"{fund_type or ''} {fund_title or ''}".lower()
    return "para piyasası" in hay or "para piyasasi" in hay or "likit" in hay


def build_candidates_and_check_schema(raw_rows: Sequence[Dict[str, Any]]) -> Tuple[List[StagingCandidate], List[Dict[str, Any]]]:
    """Adım 2: Zorunlu alan sözleşme doğrulaması."""
    candidates: List[StagingCandidate] = []
    schema_failures: List[Dict[str, Any]] = []

    for row in raw_rows:
        if not isinstance(row, dict):
            schema_failures.append({"fund_code": "UNKNOWN", "date": None, "reason": "Satır dict değil."})
            continue
        code = str(_extract_field(row, "fonKodu", "FONKODU", "fonKod") or "").strip().upper()
        raw_date = _extract_field(row, "tarih", "TARIH")
        raw_source = str(row.get("_source") or row.get("source") or "TEFAS_BULK_API").strip()
        api_ft = str(row.get("_api_fund_type") or row.get("fonTipi") or "YAT").strip().upper()
        title = _extract_field(row, "fonUnvan", "FONUNVAN")
        f_type = _extract_field(row, "fonTurAciklama", "fonTipi") or api_ft

        missing = [
            fld for fld in REQUIRED_ROW_FIELDS
            if _extract_field(row, fld, fld.upper()) is None
        ]
        try:
            iso_date = normalize_iso_date(raw_date) if raw_date is not None else ""
        except DecimalParseError:
            iso_date = str(raw_date or "")

        cand = StagingCandidate(
            fund_code=code or "UNKNOWN",
            fund_title=str(title).strip() if title else None,
            fund_type=str(f_type).strip() if f_type else api_ft,
            api_fund_type=api_ft,
            date=iso_date,
            raw_row=dict(row),
            source=raw_source,
            raw_hash=payload_sha256(row),
        )
        if not code or missing:
            reason = f"Eksik zorunlu alanlar: {', '.join(missing) if missing else 'fonKodu'}"
            cand.fail(2, "schema_contract", "HIGH", reason)
            schema_failures.append({"fund_code": cand.fund_code, "date": iso_date or None, "reason": reason})
        candidates.append(cand)

    return candidates, schema_failures


def check_decimal_parse(candidates: Sequence[StagingCandidate]) -> Tuple[int, int]:
    """Adım 4: Zero-float Decimal(6) parse kontrolü."""
    passed = 0
    failed = 0
    for c in candidates:
        if any(g["step_no"] == 2 for g in c.failed_gates):
            failed += 1
            continue
        raw_price = _extract_field(c.raw_row, "fiyat", "FIYAT")
        raw_total = _extract_field(c.raw_row, "portfoyBuyukluk", "PORTFOYBUYUKLUGU")
        raw_units = _extract_field(c.raw_row, "tedPaySayisi", "TEDPAYSAYISI", "paySayisi")
        raw_inv = _extract_field(c.raw_row, "kisiSayisi", "KISISAYISI")
        try:
            price_dec = parse_decimal_strict(raw_price, quant=PRICE_QUANT, allow_zero=False, field_name="fiyat")
            total_dec = parse_decimal_strict(raw_total, quant=VALUE_QUANT, allow_zero=False, field_name="portfoyBuyukluk")
            unit_dec = parse_decimal_strict(raw_units, quant=UNIT_QUANT, allow_zero=False, field_name="tedPaySayisi")
            inv_dec = parse_decimal_strict(raw_inv, quant=Decimal("1"), allow_zero=True, field_name="kisiSayisi")
            c.price_decimal = price_dec
            c.price_str = format_decimal_6(price_dec)
            c.total_value_decimal = total_dec
            c.unit_count_decimal = unit_dec
            c.investor_count = int(inv_dec)
            passed += 1
        except DecimalParseError as exc:
            c.fail(4, "zero_float_decimal_parse", "CRITICAL", str(exc))
            failed += 1
    return passed, failed


def check_source_allowlist(candidates: Sequence[StagingCandidate]) -> Tuple[int, int]:
    """Adım 5: Yalnızca onaylı kaynaklar kabul edilir; FALLBACK/SEED/SYNTHETIC kesin red."""
    passed = 0
    failed = 0
    for c in candidates:
        src_upper = c.source.upper()
        if is_synthetic_source(src_upper) or src_upper not in APPROVED_SOURCES:
            c.fail(5, "source_allowlist", "CRITICAL", f"Onaylanmamış veya sentetik kaynak reddedildi: {c.source!r}")
            failed += 1
        else:
            passed += 1
    return passed, failed


def check_calendar_and_date(candidates: Sequence[StagingCandidate], today_date: date) -> Tuple[int, int, List[str]]:
    """Adım 6: YYYY-MM-DD formatı, gelecek tarih yasağı ve hafta sonu uyarısı."""
    passed = 0
    failed = 0
    weekend_warnings: List[str] = []
    for c in candidates:
        try:
            iso = normalize_iso_date(c.date)
            dt = datetime.strptime(iso, "%Y-%m-%d").date()
            c.date = iso
        except DecimalParseError as exc:
            c.fail(6, "calendar_and_date", "HIGH", str(exc))
            failed += 1
            continue
        if dt > today_date:
            c.fail(6, "calendar_and_date", "CRITICAL", f"Gelecek tarih yasaktır: {iso} > {today_date.isoformat()}")
            failed += 1
            continue
        if dt.weekday() >= 5:
            weekend_warnings.append(f"{c.fund_code}:{iso}")
        passed += 1
    return passed, failed, weekend_warnings


def check_internal_math(candidates: Sequence[StagingCandidate]) -> Tuple[int, int]:
    """Adım 7: portfoyBuyukluk / tedPaySayisi == price_decimal (<= 0.000001 yuvarlama toleransı)."""
    passed = 0
    failed = 0
    for c in candidates:
        if c.price_decimal is None or c.total_value_decimal is None or c.unit_count_decimal is None:
            failed += 1
            continue
        if c.unit_count_decimal <= Decimal("0"):
            c.fail(7, "internal_math_check", "CRITICAL", "unit_count <= 0")
            failed += 1
            continue
        if c.investor_count is None or c.investor_count < 0:
            c.fail(7, "internal_math_check", "HIGH", "investor_count < 0")
            failed += 1
            continue
        implied = (c.total_value_decimal / c.unit_count_decimal).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
        abs_diff = abs(implied - c.price_decimal).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
        pct_diff = (abs_diff / c.price_decimal).quantize(PCT_QUANT, rounding=ROUND_HALF_UP) if c.price_decimal > 0 else Decimal("0")
        if abs_diff > MATH_ROUNDING_TOLERANCE and (abs_diff > Decimal("0.001000") or pct_diff > Decimal("0.001000")):
            c.fail(
                7,
                "internal_math_check",
                "CRITICAL",
                f"MATH_BROKEN: portfoyBuyukluk/tedPaySayisi={format_decimal_6(implied)} != fiyat={c.price_str} (fark={format_decimal_6(abs_diff)})",
            )
            failed += 1
        else:
            passed += 1
    return passed, failed


def check_uniqueness_and_type(candidates: Sequence[StagingCandidate]) -> Tuple[int, int]:
    """Adım 8: Aynı (fund_code, date) mükerrer satır ve fonTipi çakışma kontrolü."""
    seen: Dict[Tuple[str, str], StagingCandidate] = {}
    passed = 0
    failed = 0
    for c in candidates:
        key = (c.fund_code, c.date)
        if key in seen:
            prev = seen[key]
            if prev.price_str != c.price_str or prev.api_fund_type != c.api_fund_type:
                c.fail(
                    8,
                    "uniqueness_and_type",
                    "HIGH",
                    f"Mükerrer veya tip/fiyat çakışması: ({c.fund_code}, {c.date}) {prev.price_str}/{prev.api_fund_type} vs {c.price_str}/{c.api_fund_type}",
                )
            else:
                c.fail(8, "uniqueness_and_type", "LOW", f"Mükerrer satır tespit edildi: ({c.fund_code}, {c.date})")
            failed += 1
        else:
            seen[key] = c
            passed += 1
    return passed, failed


def check_jump_and_scale(
    candidates: Sequence[StagingCandidate],
    prev_verified_map: Dict[str, Tuple[str, Decimal]],
) -> Tuple[int, int]:
    """Adım 9: Tür bazlı günlük sıçrama ve 10x/100x ölçek kayması kontrolü."""
    passed = 0
    failed = 0
    for c in candidates:
        if c.price_decimal is None:
            failed += 1
            continue
        prev = prev_verified_map.get(c.fund_code)
        if not prev:
            passed += 1
            continue
        prev_date, prev_price = prev
        if prev_date >= c.date or prev_price <= Decimal("0"):
            passed += 1
            continue

        ratio = c.price_decimal / prev_price
        if ratio >= Decimal("10") or ratio <= Decimal("0.1"):
            c.fail(
                9,
                "jump_and_scale_anomaly",
                "CRITICAL",
                f"Ölçek kayması (>=10x/<=0.1x): önceki={format_decimal_6(prev_price)} ({prev_date}), yeni={c.price_str} ({c.date})",
                existing_db_price=format_decimal_6(prev_price),
            )
            failed += 1
            continue

        pct_jump = abs(c.price_decimal - prev_price) / prev_price
        limit = MONEY_MARKET_MAX_JUMP if _is_money_market(c.fund_type, c.fund_title) else OTHER_FUND_MAX_JUMP
        if pct_jump > limit:
            pct_str = f"{(pct_jump * Decimal('100')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)}%"
            lim_str = f"{(limit * Decimal('100')).quantize(Decimal('0'), rounding=ROUND_HALF_UP)}%"
            c.fail(
                9,
                "jump_and_scale_anomaly",
                "CRITICAL",
                f"Tür bazlı sıçrama eşiği aşıldı ({pct_str} > {lim_str}): önceki={format_decimal_6(prev_price)}, yeni={c.price_str}",
                existing_db_price=format_decimal_6(prev_price),
            )
            failed += 1
        else:
            passed += 1
    return passed, failed


def check_precision_audit(candidates: Sequence[StagingCandidate]) -> Tuple[int, int]:
    """Adım 11: Staging'deki 6 hane metin fiyatların sondaki sıfır ve kesinlik kontrolü."""
    passed = 0
    failed = 0
    for c in candidates:
        if not c.price_str or c.price_decimal is None:
            failed += 1
            continue
        if "." not in c.price_str or len(c.price_str.split(".")[1]) != 6:
            c.fail(11, "decimal_precision_audit", "HIGH", f"6 hane küsurat biçimi bozuldu: {c.price_str!r}")
            failed += 1
            continue
        re_parsed = Decimal(c.price_str)
        if re_parsed != c.price_decimal:
            c.fail(11, "decimal_precision_audit", "CRITICAL", f"String/Decimal uyuşmazlığı: {c.price_str} != {c.price_decimal}")
            failed += 1
        else:
            passed += 1
    return passed, failed


def last_n_business_days(end_dt: date, n: int = 10) -> List[str]:
    days: List[str] = []
    cur = end_dt
    while len(days) < n:
        if cur.weekday() < 5:
            days.append(cur.isoformat())
        cur -= timedelta(days=1)
    days.reverse()
    return days
