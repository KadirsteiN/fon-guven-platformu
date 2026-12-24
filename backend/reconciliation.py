"""
Fon Güven — Veri Doğruluğu, Decimal Normalizasyonu ve Çoklu Kaynak Mutabakat Katmanı
Dosya: backend/reconciliation.py

Kurallar:
- Tüm fon fiyatı, pay sayısı, toplam değer ve karşılaştırma mantığında float kullanılmaz;
  yalnızca Decimal ve ROUND_HALF_UP kullanılır.
- Türkçe/noktalı sayı biçimleri (ör. "1.234,567890" ve "1234.567890") 6 ondalık
  basamağa (0.000001) normalize edilir.
- Negatif, sıfır, NaN/Inf ve boş değerler REJECTED olarak işaretlenir.
- Kaynak önceliği TEFAS'tır; tarih uyuşmazlığı, >0.01 TL / >%0.01 sapma,
  fon tipine bağlı sıçrama veya (total_value / unit_count) uyumsuzluğu
  durumlarında kayıt QUARANTINED olarak ayrılır.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import re
from typing import Any, Dict, List, Optional

PRICE_QUANT = Decimal("0.000001")
UNIT_QUANT = Decimal("0.000001")
VALUE_QUANT = Decimal("0.01")
PCT_QUANT = Decimal("0.000001")

DEFAULT_MAX_ABS_DIFF = Decimal("0.01")    # 1 kuruş
DEFAULT_MAX_PCT_DIFF = Decimal("0.0001")  # %0.01 (0.0001 oran)

# Kaynak öncelik sırası (küçük değer = yüksek öncelik)
SOURCE_PRIORITY: Dict[str, int] = {
    "TEFAS": 1,
    "TEFAS_SYNC": 1,
    "TEFAS_API": 1,
    "KAP": 2,
    "TAKASBANK": 3,
    "CSV_IMPORT": 4,
    "MANUAL": 5,
}

# Fon tipine göre önceki VERIFIED fiyata kıyasla yapılandırılabilir sıçrama eşikleri
DEFAULT_JUMP_THRESHOLDS: Dict[str, Decimal] = {
    "PARA_PIYASASI": Decimal("0.02"),        # %2
    "KISA_VADELI": Decimal("0.05"),          # %5
    "BORCLANMA": Decimal("0.06"),            # %6
    "KATILIM_SUKUK": Decimal("0.06"),        # %6
    "ALTIN_KIYMETLI_MADEN": Decimal("0.12"), # %12
    "HISSE_SENEDI": Decimal("0.15"),         # %15
    "YABANCI_HISSE": Decimal("0.18"),        # %18
    "DEGISKEN": Decimal("0.12"),             # %12
    "DEFAULT": Decimal("0.12"),              # %12
}

DECISION_VERIFIED = "VERIFIED"
DECISION_QUARANTINED = "QUARANTINED"
DECISION_REJECTED = "REJECTED"


class DecimalValidationError(ValueError):
    """Geçersiz, boş, negatif, sıfır veya NaN/Inf sayısal değer hatası."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def parse_tr_decimal(
    value: Any,
    quant: Decimal = PRICE_QUANT,
    *,
    allow_zero: bool = False,
    field_name: str = "price",
) -> Decimal:
    """
    Türkçe ve uluslararası sayısal biçimleri ("1.234,567890", "1234.567890",
    "0,648291 TL" vb.) Decimal'e çevirip ROUND_HALF_UP ile 6 ondalık basamağa
    (0.000001) normalize eder.
    Negatif, sıfır (allow_zero=False ise), NaN, Inf ve boş değerleri reddeder.
    """
    if value is None:
        raise DecimalValidationError(
            f"EMPTY_{field_name.upper()}",
            f"{field_name} alanı boş (None).",
        )

    if isinstance(value, bool):
        raise DecimalValidationError(
            f"INVALID_{field_name.upper()}",
            f"{field_name} alanı boolean olamaz.",
        )

    if isinstance(value, Decimal):
        dec = value
    elif isinstance(value, int):
        dec = Decimal(value)
    elif isinstance(value, float):
        try:
            dec = Decimal(str(value))
        except InvalidOperation as exc:
            raise DecimalValidationError(
                f"INVALID_{field_name.upper()}",
                f"{field_name} değeri ayrıştırılamadı: {value!r}",
            ) from exc
    else:
        s = str(value).strip()
        if not s or s.lower() in {"-", "na", "n/a", "null", "none"}:
            raise DecimalValidationError(
                f"EMPTY_{field_name.upper()}",
                f"{field_name} alanı boş veya geçersiz: {value!r}",
            )

        lowered = s.lower().replace("+", "").replace("-", "")
        if lowered in {"nan", "inf", "infinity"}:
            raise DecimalValidationError(
                f"NON_FINITE_{field_name.upper()}",
                f"{field_name} alanı NaN veya Inf olamaz: {value!r}",
            )

        s = re.sub(r"(?i)\b(tl|try)\b", "", s)
        s = s.replace("₺", "").replace("\u00a0", "").replace(" ", "").strip()

        if not s:
            raise DecimalValidationError(
                f"EMPTY_{field_name.upper()}",
                f"{field_name} alanı temizlendikten sonra boş kaldı.",
            )

        if "," in s and "." in s:
            # Son görülen ayırıcı ondalık ayırıcıdır
            if s.rfind(",") > s.rfind("."):
                s = s.replace(".", "").replace(",", ".")
            else:
                s = s.replace(",", "")
        elif "," in s:
            if s.count(",") > 1:
                parts = s.split(",")
                if len(parts[-1]) == 3 and all(len(p) == 3 for p in parts[1:]):
                    s = "".join(parts)
                else:
                    s = "".join(parts[:-1]) + "." + parts[-1]
            else:
                s = s.replace(",", ".")
        elif s.count(".") > 1:
            parts = s.split(".")
            if all(len(p) == 3 for p in parts[1:]):
                s = "".join(parts)
            else:
                raise DecimalValidationError(
                    f"INVALID_{field_name.upper()}",
                    f"{field_name} alanında geçersiz çoklu nokta biçimi: {value!r}",
                )

        try:
            dec = Decimal(s)
        except InvalidOperation as exc:
            raise DecimalValidationError(
                f"INVALID_{field_name.upper()}",
                f"{field_name} değeri Decimal'e çevrilemedi: {value!r}",
            ) from exc

    if not dec.is_finite():
        raise DecimalValidationError(
            f"NON_FINITE_{field_name.upper()}",
            f"{field_name} değeri sonlu değil (NaN/Inf): {value!r}",
        )

    if dec < Decimal("0"):
        raise DecimalValidationError(
            f"NEGATIVE_{field_name.upper()}",
            f"{field_name} değeri negatif olamaz: {dec}",
        )

    if not allow_zero and dec == Decimal("0"):
        raise DecimalValidationError(
            f"ZERO_{field_name.upper()}",
            f"{field_name} değeri sıfır olamaz.",
        )

    return dec.quantize(quant, rounding=ROUND_HALF_UP)


def normalize_iso_date(raw_date: Any) -> str:
    """Tarihi YYYY-MM-DD biçimine normalize eder; geçersizse DecimalValidationError fırlatır."""
    if raw_date is None:
        raise DecimalValidationError("EMPTY_DATE", "Tarih alanı boş.")
    s = str(raw_date).strip()
    if not s:
        raise DecimalValidationError("EMPTY_DATE", "Tarih alanı boş.")

    for fmt in ("%Y-%m-%d", "%d.%m.%Y", "%Y/%m/%d", "%d/%m/%Y", "%Y%m%d"):
        try:
            return datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue

    raise DecimalValidationError("INVALID_DATE", f"Geçersiz tarih biçimi: {raw_date!r}")


def resolve_jump_threshold(
    fund_type: Optional[str],
    custom_thresholds: Optional[Dict[str, Decimal]] = None,
) -> Decimal:
    """Fon tipine göre izin verilen maksimum günlük fiyat sıçrama oranını döndürür."""
    thresholds = dict(DEFAULT_JUMP_THRESHOLDS)
    if custom_thresholds:
        for k, v in custom_thresholds.items():
            thresholds[k.strip().upper()] = (
                v if isinstance(v, Decimal) else Decimal(str(v))
            )

    ft = (fund_type or "").strip().upper()
    if not ft:
        return thresholds["DEFAULT"]

    if ft in thresholds:
        return thresholds[ft]
    if "PARA PİYASASI" in ft or "PARA PIYASASI" in ft or "LİKİT" in ft or "LIKIT" in ft:
        return thresholds["PARA_PIYASASI"]
    if "KISA VADELİ" in ft or "KISA VADELI" in ft:
        return thresholds["KISA_VADELI"]
    if "SUKUK" in ft or "KİRA SERTİFİKASI" in ft or "KIRA SERTIFIKASI" in ft:
        return thresholds["KATILIM_SUKUK"]
    if "BORÇLANMA" in ft or "BORCLANMA" in ft or "EUROBOND" in ft:
        return thresholds["BORCLANMA"]
    if "ALTIN" in ft or "GÜMÜŞ" in ft or "GUMUS" in ft or "KIYMETLİ MADEN" in ft or "EMTİA" in ft:
        return thresholds["ALTIN_KIYMETLI_MADEN"]
    if "YABANCI" in ft or "TEKNOLOJİ" in ft or "TEKNOLOJI" in ft:
        return thresholds["YABANCI_HISSE"]
    if "HİSSE" in ft or "HISSE" in ft:
        return thresholds["HISSE_SENEDI"]
    if "DEĞİŞKEN" in ft or "DEGISKEN" in ft or "KARMA" in ft:
        return thresholds["DEGISKEN"]

    return thresholds["DEFAULT"]


def _source_rank(source_name: str) -> int:
    key = (source_name or "").strip().upper()
    if key in SOURCE_PRIORITY:
        return SOURCE_PRIORITY[key]
    if key.startswith("TEFAS"):
        return 1
    if key.startswith("KAP"):
        return 2
    if key.startswith("TAKASBANK"):
        return 3
    return 99


@dataclass
class SourceQuote:
    source: str
    fund_code: str
    date: Any
    price: Any
    total_value: Any = None
    unit_count: Any = None
    investor_count: Optional[int] = None
    fund_title: Optional[str] = None
    fund_type: Optional[str] = None
    raw_payload: Dict[str, Any] = field(default_factory=dict)


@dataclass
class ReconciliationResult:
    decision: str  # VERIFIED | QUARANTINED | REJECTED
    fund_code: str
    price_date: Optional[str]
    primary_source: str
    normalized_price: Optional[Decimal]
    normalized_total_value: Optional[Decimal]
    normalized_unit_count: Optional[Decimal]
    investor_count: Optional[int]
    max_abs_diff: Optional[Decimal]
    max_pct_diff: Optional[Decimal]
    jump_pct: Optional[Decimal]
    implied_price: Optional[Decimal]
    reasons: List[str] = field(default_factory=list)
    peer_comparisons: List[Dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "decision": self.decision,
            "fund_code": self.fund_code,
            "price_date": self.price_date,
            "primary_source": self.primary_source,
            "normalized_price": (
                str(self.normalized_price) if self.normalized_price is not None else None
            ),
            "normalized_total_value": (
                str(self.normalized_total_value)
                if self.normalized_total_value is not None
                else None
            ),
            "normalized_unit_count": (
                str(self.normalized_unit_count)
                if self.normalized_unit_count is not None
                else None
            ),
            "investor_count": self.investor_count,
            "max_abs_diff": (
                str(self.max_abs_diff) if self.max_abs_diff is not None else None
            ),
            "max_pct_diff": (
                str(self.max_pct_diff) if self.max_pct_diff is not None else None
            ),
            "jump_pct": str(self.jump_pct) if self.jump_pct is not None else None,
            "implied_price": (
                str(self.implied_price) if self.implied_price is not None else None
            ),
            "reasons": list(self.reasons),
            "peer_comparisons": list(self.peer_comparisons),
        }


def strict_reconcile(
    primary: SourceQuote,
    peers: Optional[List[SourceQuote]] = None,
    *,
    prev_verified_price: Optional[Any] = None,
    fund_type: Optional[str] = None,
    max_abs_diff: Decimal = DEFAULT_MAX_ABS_DIFF,
    max_pct_diff: Decimal = DEFAULT_MAX_PCT_DIFF,
    jump_thresholds: Optional[Dict[str, Decimal]] = None,
) -> ReconciliationResult:
    """
    Çoklu kaynak mutabakatı ve çapraz doğrulama:
    - Kaynak önceliği TEFAS'tır: gönderilen paketler içinde TEFAS varsa birincil seçilir.
    - Geçersiz fon kodu, geçersiz tarih veya negatif/sıfır/NaN/Inf birincil fiyat -> REJECTED.
    - Tarih uyuşmazlığı (peer_date != primary_date) -> QUARANTINED.
    - Eş kaynaklarda abs_diff > max_abs_diff (0.01 TL) veya pct_diff > max_pct_diff (%0.01) -> QUARANTINED.
    - Önceki VERIFIED fiyata göre fon tipi sıçrama eşiği aşımı -> QUARANTINED.
    - total_value ve unit_count mevcutsa (total_value / unit_count) ile birim pay fiyatı çapraz doğrulanır.
    """
    all_quotes = [primary] + list(peers or [])
    indexed = sorted(
        enumerate(all_quotes),
        key=lambda pair: (_source_rank(pair[1].source), pair[0]),
    )
    ordered_quotes = [q for _, q in indexed]

    chosen_primary = ordered_quotes[0]
    comparison_peers = ordered_quotes[1:]

    clean_code = str(chosen_primary.fund_code or "").strip().upper()
    primary_source = str(chosen_primary.source or "UNKNOWN").strip().upper()
    effective_fund_type = fund_type or chosen_primary.fund_type

    if not clean_code or not re.match(r"^[A-Z0-9]{2,6}$", clean_code):
        return ReconciliationResult(
            decision=DECISION_REJECTED,
            fund_code=clean_code,
            price_date=None,
            primary_source=primary_source,
            normalized_price=None,
            normalized_total_value=None,
            normalized_unit_count=None,
            investor_count=chosen_primary.investor_count,
            max_abs_diff=None,
            max_pct_diff=None,
            jump_pct=None,
            implied_price=None,
            reasons=[f"INVALID_FUND_CODE: Geçersiz fon kodu ({chosen_primary.fund_code!r})."],
        )

    try:
        primary_date = normalize_iso_date(chosen_primary.date)
    except DecimalValidationError as exc:
        return ReconciliationResult(
            decision=DECISION_REJECTED,
            fund_code=clean_code,
            price_date=None,
            primary_source=primary_source,
            normalized_price=None,
            normalized_total_value=None,
            normalized_unit_count=None,
            investor_count=chosen_primary.investor_count,
            max_abs_diff=None,
            max_pct_diff=None,
            jump_pct=None,
            implied_price=None,
            reasons=[f"{exc.code}: {exc.message}"],
        )

    try:
        primary_price = parse_tr_decimal(
            chosen_primary.price, quant=PRICE_QUANT, allow_zero=False, field_name="price"
        )
    except DecimalValidationError as exc:
        return ReconciliationResult(
            decision=DECISION_REJECTED,
            fund_code=clean_code,
            price_date=primary_date,
            primary_source=primary_source,
            normalized_price=None,
            normalized_total_value=None,
            normalized_unit_count=None,
            investor_count=chosen_primary.investor_count,
            max_abs_diff=None,
            max_pct_diff=None,
            jump_pct=None,
            implied_price=None,
            reasons=[f"{exc.code}: {exc.message}"],
        )

    quarantine_reasons: List[str] = []
    peer_comparisons: List[Dict[str, Any]] = []
    worst_abs_diff: Optional[Decimal] = None
    worst_pct_diff: Optional[Decimal] = None

    norm_total_value: Optional[Decimal] = None
    norm_unit_count: Optional[Decimal] = None
    implied_price: Optional[Decimal] = None

    if chosen_primary.total_value is not None and str(chosen_primary.total_value).strip() != "":
        try:
            norm_total_value = parse_tr_decimal(
                chosen_primary.total_value,
                quant=VALUE_QUANT,
                allow_zero=False,
                field_name="total_value",
            )
        except DecimalValidationError as exc:
            quarantine_reasons.append(f"INVALID_TOTAL_VALUE: {exc.message}")

    if chosen_primary.unit_count is not None and str(chosen_primary.unit_count).strip() != "":
        try:
            norm_unit_count = parse_tr_decimal(
                chosen_primary.unit_count,
                quant=UNIT_QUANT,
                allow_zero=False,
                field_name="unit_count",
            )
        except DecimalValidationError as exc:
            quarantine_reasons.append(f"INVALID_UNIT_COUNT: {exc.message}")

    # Eş kaynak (peer) çapraz doğrulaması
    for peer in comparison_peers:
        peer_src = str(peer.source or "PEER").strip().upper()
        try:
            peer_date = normalize_iso_date(peer.date)
        except DecimalValidationError as exc:
            quarantine_reasons.append(f"PEER_INVALID_DATE ({peer_src}): {exc.message}")
            peer_comparisons.append(
                {"source": peer_src, "status": "INVALID_DATE", "detail": exc.message}
            )
            continue

        if peer_date != primary_date:
            quarantine_reasons.append(
                f"DATE_MISMATCH ({peer_src}): peer_date={peer_date} "
                f"!= primary_date={primary_date}"
            )
            peer_comparisons.append(
                {
                    "source": peer_src,
                    "peer_date": peer_date,
                    "primary_date": primary_date,
                    "status": "DATE_MISMATCH",
                }
            )
            continue

        try:
            peer_price = parse_tr_decimal(
                peer.price, quant=PRICE_QUANT, allow_zero=False, field_name="peer_price"
            )
        except DecimalValidationError as exc:
            quarantine_reasons.append(f"PEER_INVALID_PRICE ({peer_src}): {exc.message}")
            peer_comparisons.append(
                {"source": peer_src, "peer_date": peer_date, "status": "INVALID_PRICE"}
            )
            continue

        abs_diff = abs(primary_price - peer_price).quantize(
            PRICE_QUANT, rounding=ROUND_HALF_UP
        )
        pct_diff = (abs_diff / primary_price).quantize(
            PCT_QUANT, rounding=ROUND_HALF_UP
        )

        if worst_abs_diff is None or abs_diff > worst_abs_diff:
            worst_abs_diff = abs_diff
        if worst_pct_diff is None or pct_diff > worst_pct_diff:
            worst_pct_diff = pct_diff

        comp_status = "MATCH"
        if abs_diff > max_abs_diff or pct_diff > max_pct_diff:
            comp_status = "DIFF_EXCEEDED"
            quarantine_reasons.append(
                f"PRICE_DIFF_EXCEEDED ({peer_src}): primary={primary_price}, "
                f"peer={peer_price}, abs_diff={abs_diff} (max={max_abs_diff}), "
                f"pct_diff={pct_diff} (max={max_pct_diff})"
            )

        peer_comparisons.append(
            {
                "source": peer_src,
                "peer_date": peer_date,
                "peer_price": str(peer_price),
                "abs_diff": str(abs_diff),
                "pct_diff": str(pct_diff),
                "status": comp_status,
            }
        )

    # Önceki VERIFIED fiyata göre sıçrama kontrolü
    jump_pct: Optional[Decimal] = None
    if prev_verified_price is not None:
        try:
            prev_dec = parse_tr_decimal(
                prev_verified_price,
                quant=PRICE_QUANT,
                allow_zero=False,
                field_name="prev_verified_price",
            )
            jump_pct = (abs(primary_price - prev_dec) / prev_dec).quantize(
                PCT_QUANT, rounding=ROUND_HALF_UP
            )
            limit = resolve_jump_threshold(effective_fund_type, jump_thresholds)
            if jump_pct > limit:
                quarantine_reasons.append(
                    f"PRICE_JUMP_EXCEEDED: prev={prev_dec}, current={primary_price}, "
                    f"jump_pct={jump_pct} > limit={limit} "
                    f"(fund_type={effective_fund_type or 'DEFAULT'})"
                )
        except DecimalValidationError:
            pass

    # total_value / unit_count çapraz doğrulaması
    if norm_total_value is not None and norm_unit_count is not None:
        implied_price = (norm_total_value / norm_unit_count).quantize(
            PRICE_QUANT, rounding=ROUND_HALF_UP
        )
        imp_abs = abs(primary_price - implied_price).quantize(
            PRICE_QUANT, rounding=ROUND_HALF_UP
        )
        imp_pct = (imp_abs / primary_price).quantize(
            PCT_QUANT, rounding=ROUND_HALF_UP
        )

        if worst_abs_diff is None or imp_abs > worst_abs_diff:
            worst_abs_diff = imp_abs
        if worst_pct_diff is None or imp_pct > worst_pct_diff:
            worst_pct_diff = imp_pct

        if imp_abs > max_abs_diff or imp_pct > max_pct_diff:
            quarantine_reasons.append(
                f"IMPLIED_PRICE_MISMATCH: primary={primary_price}, "
                f"implied(total_value/unit_count)={implied_price}, "
                f"abs_diff={imp_abs} (max={max_abs_diff}), "
                f"pct_diff={imp_pct} (max={max_pct_diff})"
            )

    decision = DECISION_QUARANTINED if quarantine_reasons else DECISION_VERIFIED
    return ReconciliationResult(
        decision=decision,
        fund_code=clean_code,
        price_date=primary_date,
        primary_source=primary_source,
        normalized_price=primary_price,
        normalized_total_value=norm_total_value,
        normalized_unit_count=norm_unit_count,
        investor_count=chosen_primary.investor_count,
        max_abs_diff=worst_abs_diff,
        max_pct_diff=worst_pct_diff,
        jump_pct=jump_pct,
        implied_price=implied_price,
        reasons=quarantine_reasons,
        peer_comparisons=peer_comparisons,
    )
