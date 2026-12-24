"""
TEFAS Audit Agent — Bağımsız Decimal (ROUND_HALF_UP, 6 ondalık) ve Tarih Ayrıştırıcı
Dosya: backend/audit_agent/decimal_parser.py

`tefas_fetcher.py` veya başka bir veri çekme modülünden bağımsızdır.
Float aritmetiği kesinlikle kullanılmaz.
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import re
from typing import Any

PRICE_QUANT = Decimal("0.000001")
VALUE_QUANT = Decimal("0.01")
UNIT_QUANT = Decimal("0.000001")
PCT_QUANT = Decimal("0.000001")

_CURRENCY_CLEAN_RE = re.compile(r"[\s\u00a0\u202f]+|TL|TRY|₺|%", re.IGNORECASE)
_EPOCH_RE = re.compile(r"(-?\d{10,13})")


class AuditDecimalError(ValueError):
    """Bağımsız denetim Decimal veya tarih ayrıştırma hatası."""


def _normalize_numeric_token(raw: str, field_name: str) -> str:
    cleaned = _CURRENCY_CLEAN_RE.sub("", raw.strip())
    if not cleaned:
        raise AuditDecimalError(f"{field_name}: boş sayısal değer.")

    if cleaned.lower() in {"nan", "+nan", "-nan", "inf", "+inf", "-inf", "infinity", "+infinity", "-infinity"}:
        raise AuditDecimalError(f"{field_name}: geçersiz özel sayı ({cleaned}).")

    # Hem virgül hem nokta varsa, sağdaki son ayraç ondalık ayraçtır.
    if "," in cleaned and "." in cleaned:
        last_comma = cleaned.rfind(",")
        last_dot = cleaned.rfind(".")
        if last_comma > last_dot:
            # TR formatı: 1.234,567890
            cleaned = cleaned.replace(".", "").replace(",", ".")
        else:
            # US formatı: 1,234.567890
            cleaned = cleaned.replace(",", "")
    elif "," in cleaned:
        # Tek virgül: ondalık ayraç (1234,567890); birden fazla virgül: binlik ayraç
        if cleaned.count(",") == 1:
            cleaned = cleaned.replace(",", ".")
        else:
            cleaned = cleaned.replace(",", "")
    elif cleaned.count(".") > 1:
        # Birden fazla nokta: TR binlik ayraçları (1.234.567)
        cleaned = cleaned.replace(".", "")

    return cleaned


def parse_audit_decimal(
    value: Any,
    *,
    quant: Decimal = PRICE_QUANT,
    allow_zero: bool = False,
    allow_negative: bool = False,
    field_name: str = "price",
) -> Decimal:
    """
    Verilen değeri (str, int, Decimal, float-fallback str) katı şekilde
    Decimal + ROUND_HALF_UP formatına dönüştürür.
    """
    if value is None or isinstance(value, bool):
        raise AuditDecimalError(f"{field_name}: boş veya geçersiz tip ({type(value).__name__}).")

    if isinstance(value, Decimal):
        dec = value
    elif isinstance(value, int):
        dec = Decimal(value)
    elif isinstance(value, float):
        # Float yalnızca str(value) ile alınır; aritmetik yapılmaz.
        if value != value or value in (float("inf"), float("-inf")):
            raise AuditDecimalError(f"{field_name}: NaN/Inf değer kabul edilmez.")
        dec = Decimal(str(value))
    elif isinstance(value, str):
        token = _normalize_numeric_token(value, field_name)
        try:
            dec = Decimal(token)
        except InvalidOperation as exc:
            raise AuditDecimalError(f"{field_name}: sayıya çevrilemedi ({value!r}).") from exc
    else:
        raise AuditDecimalError(f"{field_name}: desteklenmeyen tip ({type(value).__name__}).")

    if not dec.is_finite():
        raise AuditDecimalError(f"{field_name}: sonlu olmayan değer ({dec}).")
    if dec < Decimal("0") and not allow_negative:
        raise AuditDecimalError(f"{field_name}: negatif değer reddedildi ({dec}).")
    if dec == Decimal("0") and not allow_zero:
        raise AuditDecimalError(f"{field_name}: sıfır değer reddedildi.")

    return dec.quantize(quant, rounding=ROUND_HALF_UP)


def normalize_audit_date(raw_date: Any) -> str:
    """
    'DD.MM.YYYY', 'YYYY-MM-DD', 'DD/MM/YYYY', epoch ms/s veya '/Date(...)/'
    değerlerini 'YYYY-MM-DD' ISO formatına dönüştürür.
    """
    if raw_date is None or isinstance(raw_date, bool):
        raise AuditDecimalError("date: boş veya geçersiz tarih.")

    if isinstance(raw_date, datetime):
        return raw_date.strftime("%Y-%m-%d")

    raw_str = str(raw_date).strip()
    if not raw_str:
        raise AuditDecimalError("date: boş tarih dizgesi.")

    # ISO timestamp önekleri: 2026-12-24T00:00:00Z
    if re.match(r"^\d{4}-\d{2}-\d{2}[T\s]", raw_str):
        raw_str = raw_str[:10]

    for fmt in ("%Y-%m-%d", "%d.%m.%Y", "%d/%m/%Y", "%Y/%m/%d", "%Y%m%d"):
        try:
            return datetime.strptime(raw_str, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue

    match = _EPOCH_RE.search(raw_str)
    if raw_str.isdigit() or (match and ("Date" in raw_str or len(raw_str) in (10, 13))):
        ts_val = int(match.group(1) if match else raw_str)
        # Tam sayı bölme ile Decimal kullanarak float'tan kaçın.
        ts_sec = Decimal(ts_val) / (Decimal("1000") if abs(ts_val) > 10**11 else Decimal("1"))
        dt = datetime.fromtimestamp(int(ts_sec), tz=timezone.utc)
        return dt.strftime("%Y-%m-%d")

    raise AuditDecimalError(f"date: tarih formatı tanınmadı ({raw_date!r}).")


def decimal_str(value: Decimal | None, quant: Decimal = PRICE_QUANT) -> str | None:
    if value is None:
        return None
    return str(value.quantize(quant, rounding=ROUND_HALF_UP))
