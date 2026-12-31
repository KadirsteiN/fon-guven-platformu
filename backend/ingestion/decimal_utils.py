"""
6 Hane Zero-Float Decimal Araçları
Dosya: backend/ingestion/decimal_utils.py
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import hashlib
import json
import re
from typing import Any

PRICE_QUANT = Decimal("0.000001")
VALUE_QUANT = Decimal("0.01")
UNIT_QUANT = Decimal("0.000001")
PCT_QUANT = Decimal("0.000001")

APPROVED_SOURCES = frozenset({"TEFAS_BULK_API", "TEFAS_API", "TEFAS_MANUAL_FIX"})
_SYNTHETIC_TOKENS = ("FALLBACK", "SEED", "SYNTHETIC")
_CURRENCY_RE = re.compile(r"[\s\u00a0\u202f]+|TL|TRY|₺|%", re.IGNORECASE)
_EPOCH_RE = re.compile(r"(-?\d{10,13})")


class DecimalParseError(ValueError):
    """Katı Decimal / tarih doğrulama hatası."""


def is_synthetic_source(source: Any) -> bool:
    upper = str(source or "").upper()
    return any(tok in upper for tok in _SYNTHETIC_TOKENS)


def _normalize_numeric_token(raw: str, field_name: str) -> str:
    cleaned = _CURRENCY_RE.sub("", raw.strip())
    if not cleaned:
        raise DecimalParseError(f"{field_name}: boş sayısal değer.")
    if cleaned.lower() in {"nan", "+nan", "-nan", "inf", "+inf", "-inf", "infinity", "+infinity", "-infinity"}:
        raise DecimalParseError(f"{field_name}: geçersiz özel sayı ({cleaned}).")

    if "," in cleaned and "." in cleaned:
        if cleaned.rfind(",") > cleaned.rfind("."):
            cleaned = cleaned.replace(".", "").replace(",", ".")
        else:
            cleaned = cleaned.replace(",", "")
    elif "," in cleaned:
        cleaned = cleaned.replace(",", ".") if cleaned.count(",") == 1 else cleaned.replace(",", "")
    elif cleaned.count(".") > 1:
        cleaned = cleaned.replace(".", "")

    return cleaned


def parse_decimal_strict(
    value: Any,
    *,
    quant: Decimal = PRICE_QUANT,
    allow_zero: bool = False,
    allow_negative: bool = False,
    field_name: str = "price",
) -> Decimal:
    """Float aritmetiği kullanmadan ROUND_HALF_UP Decimal dönüşümü yapar."""
    if value is None or isinstance(value, bool):
        raise DecimalParseError(f"{field_name}: boş veya geçersiz tip ({type(value).__name__}).")

    if isinstance(value, Decimal):
        dec = value
    elif isinstance(value, int):
        dec = Decimal(value)
    elif isinstance(value, float):
        if value != value or value in (float("inf"), float("-inf")):
            raise DecimalParseError(f"{field_name}: NaN/Inf değer reddedildi.")
        dec = Decimal(str(value))
    elif isinstance(value, str):
        token = _normalize_numeric_token(value, field_name)
        try:
            dec = Decimal(token)
        except InvalidOperation as exc:
            raise DecimalParseError(f"{field_name}: sayıya çevrilemedi ({value!r}).") from exc
    else:
        raise DecimalParseError(f"{field_name}: desteklenmeyen tip ({type(value).__name__}).")

    if not dec.is_finite():
        raise DecimalParseError(f"{field_name}: sonlu olmayan değer ({dec}).")
    if dec < Decimal("0") and not allow_negative:
        raise DecimalParseError(f"{field_name}: negatif değer reddedildi ({dec}).")
    if dec == Decimal("0") and not allow_zero:
        raise DecimalParseError(f"{field_name}: sıfır değer reddedildi.")

    return dec.quantize(quant, rounding=ROUND_HALF_UP)


def format_decimal_6(value: Decimal | None) -> str | None:
    if value is None:
        return None
    return f"{value.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP):.6f}"


def normalize_iso_date(raw_date: Any) -> str:
    if raw_date is None or isinstance(raw_date, bool):
        raise DecimalParseError("date: boş veya geçersiz tarih.")
    if isinstance(raw_date, datetime):
        return raw_date.strftime("%Y-%m-%d")

    raw_str = str(raw_date).strip()
    if not raw_str:
        raise DecimalParseError("date: boş tarih dizgesi.")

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
        ts_sec = Decimal(ts_val) / (Decimal("1000") if abs(ts_val) > 10**11 else Decimal("1"))
        return datetime.fromtimestamp(int(ts_sec), tz=timezone.utc).strftime("%Y-%m-%d")

    raise DecimalParseError(f"date: tarih formatı tanınmadı ({raw_date!r}).")


def payload_sha256(obj: Any) -> str:
    canonical = json.dumps(obj, ensure_ascii=False, sort_keys=True, default=str)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()
