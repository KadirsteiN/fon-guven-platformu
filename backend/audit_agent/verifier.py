"""
TEFAS Audit Agent — 3 Noktalı Doğrulama, Hata Sınıflandırma ve Önem Derecelendirme
Dosya: backend/audit_agent/verifier.py

Karşılaştırılan 3 Nokta:
1. Bağımsız TEFAS kaynağı (TefasFetchOutcome)
2. Veritabanı (fund_prices: price_decimal / price, date, unit_count, verification_status)
3. Canlı Site API çıktısı (GET /api/funds/{code})

Tüm hesaplamalar pure Decimal + ROUND_HALF_UP (0.000001) ile yapılır.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal, ROUND_DOWN, ROUND_HALF_UP
from typing import Any, Dict, Iterable, List, Optional, Tuple

from .decimal_parser import (
    PCT_QUANT,
    PRICE_QUANT,
    UNIT_QUANT,
    VALUE_QUANT,
    AuditDecimalError,
    decimal_str,
    normalize_audit_date,
    parse_audit_decimal,
)
from .tefas_client import TefasFetchOutcome

# Hata sınıflandırma etiketleri
CLASSIFICATION_OK = "OK"
CLASSIFICATION_STALE_DATE = "STALE_DATE"
CLASSIFICATION_API_CACHE_DRIFT = "API_CACHE_DRIFT"
CLASSIFICATION_PRECISION_LOSS = "PRECISION_LOSS"
CLASSIFICATION_PRICE_MISMATCH = "PRICE_MISMATCH"
CLASSIFICATION_MATH_BROKEN = "MATH_BROKEN"
CLASSIFICATION_NOT_PUBLISHED_YET = "NOT_PUBLISHED_YET"
CLASSIFICATION_SOURCE_BLOCKED = "SOURCE_BLOCKED"
CLASSIFICATION_FALLBACK_SOURCE = "FALLBACK_SOURCE"

# Önem dereceleri
SEVERITY_CRITICAL = "CRITICAL"
SEVERITY_HIGH = "HIGH"
SEVERITY_MEDIUM = "MEDIUM"
SEVERITY_LOW = "LOW"
SEVERITY_INFO = "INFO"

SEVERITY_RANK: Dict[str, int] = {
    SEVERITY_CRITICAL: 0,
    SEVERITY_HIGH: 1,
    SEVERITY_MEDIUM: 2,
    SEVERITY_LOW: 3,
    SEVERITY_INFO: 4,
}

# Eşikler (Decimal)
DEFAULT_MAX_ABS_DIFF = Decimal("0.01")       # 1 kuruş
DEFAULT_MAX_PCT_DIFF = Decimal("0.0001")     # %0.01 (oran olarak 0.0001)
MATH_ROUNDING_TOLERANCE = Decimal("0.000001")  # 6. ondalık yuvarlama farkı
MATH_REL_TOLERANCE = Decimal("0.001")        # %0.1
MATH_ABS_TOLERANCE = Decimal("0.001000")     # 0.001 TL


def _max_severity(current: str, candidate: str) -> str:
    return candidate if SEVERITY_RANK[candidate] < SEVERITY_RANK[current] else current


def _score_diff_severity(abs_diff: Decimal, pct_diff: Optional[Decimal]) -> str:
    """
    Hem mutlak TL farkını hem de yüzde etkiyi (abs_diff / tefas_price) birlikte
    değerlendirerek önem derecesi üretir.
    Örnek: 0.05 TL fonda 0.002 TL = %4 sapma -> CRITICAL.
    """
    pct = pct_diff if pct_diff is not None else Decimal("0")

    # CRITICAL: >= %1.0 (0.01) veya >= 1.00 TL
    if pct >= Decimal("0.01") or abs_diff >= Decimal("1.00"):
        return SEVERITY_CRITICAL
    # HIGH: >= %0.2 (0.002) veya >= 0.05 TL
    if pct >= Decimal("0.002") or abs_diff >= Decimal("0.05"):
        return SEVERITY_HIGH
    # MEDIUM: > %0.01 (0.0001) veya > 0.01 TL
    if pct > DEFAULT_MAX_PCT_DIFF or abs_diff > DEFAULT_MAX_ABS_DIFF:
        return SEVERITY_MEDIUM
    # LOW: sıfırdan büyük ama küçük sapma (hassasiyet/yuvarlama)
    if abs_diff > Decimal("0"):
        return SEVERITY_LOW
    return SEVERITY_INFO


def _extract_db_snapshot(
    db_row: Optional[Dict[str, Any]],
) -> Tuple[Optional[Decimal], Optional[str], Optional[Decimal], Optional[str]]:
    if not db_row:
        return None, None, None, None

    raw_price = db_row.get("price_decimal")
    if raw_price is None or str(raw_price).strip() == "":
        raw_price = db_row.get("price")

    db_price: Optional[Decimal] = None
    if raw_price is not None and str(raw_price).strip() != "":
        try:
            db_price = parse_audit_decimal(raw_price, quant=PRICE_QUANT, allow_zero=True, field_name="db_price")
        except AuditDecimalError:
            db_price = None

    db_date: Optional[str] = None
    if db_row.get("date") is not None:
        try:
            db_date = normalize_audit_date(db_row.get("date"))
        except AuditDecimalError:
            db_date = str(db_row.get("date"))

    db_unit_count: Optional[Decimal] = None
    if db_row.get("unit_count") is not None and str(db_row.get("unit_count")).strip() != "":
        try:
            db_unit_count = parse_audit_decimal(
                db_row.get("unit_count"),
                quant=UNIT_QUANT,
                allow_zero=True,
                field_name="db_unit_count",
            )
        except AuditDecimalError:
            db_unit_count = None

    db_status = str(db_row.get("verification_status") or "VERIFIED").upper()
    return db_price, db_date, db_unit_count, db_status


_FALLBACK_SOURCE_TOKENS = ("FALLBACK", "SEED", "SYNTHETIC")


def _is_fallback_source(source: Any) -> bool:
    upper = str(source or "").upper()
    return any(tok in upper for tok in _FALLBACK_SOURCE_TOKENS)


def _extract_api_snapshot(
    api_payload: Optional[Dict[str, Any]],
) -> Tuple[Optional[Decimal], Optional[str], Optional[str], Optional[str]]:
    """
    `GET /api/funds/{code}` yanıtından en güncel fiyat, tarih, kaynak (source)
    ve varsa hata bilgisini çıkarır.
    """
    if not api_payload or not isinstance(api_payload, dict):
        return None, None, None, "MISSING_API_PAYLOAD"

    if api_payload.get("_error"):
        return None, None, None, str(api_payload.get("_error"))

    latest_entry: Optional[Dict[str, Any]] = None
    prices = api_payload.get("prices")
    if isinstance(prices, list) and prices:
        dated_entries: List[Tuple[str, Dict[str, Any]]] = []
        for entry in prices:
            if not isinstance(entry, dict):
                continue
            d_raw = entry.get("date")
            try:
                d_norm = normalize_audit_date(d_raw) if d_raw else ""
            except AuditDecimalError:
                d_norm = str(d_raw or "")
            dated_entries.append((d_norm, entry))
        if dated_entries:
            dated_entries.sort(key=lambda pair: pair[0])
            latest_entry = dated_entries[-1][1]

    if latest_entry is None and isinstance(api_payload.get("newest"), dict):
        latest_entry = api_payload["newest"]

    if latest_entry is None:
        raw_p = api_payload.get("price_decimal") or api_payload.get("price") or api_payload.get("last_price")
        raw_d = api_payload.get("price_date") or api_payload.get("date") or api_payload.get("last_date")
        if raw_p is None and raw_d is None:
            return None, None, api_payload.get("source"), "EMPTY_API_PRICES"
        latest_entry = {"price": raw_p, "date": raw_d, "source": api_payload.get("source")}

    raw_price = latest_entry.get("price_decimal")
    if raw_price is None or str(raw_price).strip() == "":
        raw_price = latest_entry.get("price")

    api_price: Optional[Decimal] = None
    if raw_price is not None and str(raw_price).strip() != "":
        try:
            api_price = parse_audit_decimal(raw_price, quant=PRICE_QUANT, allow_zero=True, field_name="api_price")
        except AuditDecimalError:
            api_price = None

    api_date: Optional[str] = None
    if latest_entry.get("date") is not None:
        try:
            api_date = normalize_audit_date(latest_entry.get("date"))
        except AuditDecimalError:
            api_date = str(latest_entry.get("date"))

    api_source = latest_entry.get("source")
    if api_source is None:
        api_source = api_payload.get("source")
    api_source_str = str(api_source).strip() if api_source is not None and str(api_source).strip() else None

    return api_price, api_date, api_source_str, None


def _looks_rounded_loss(reference: Decimal, actual: Decimal) -> bool:
    """
    `actual` değerinin 2, 3 veya 4. ondalık hanede yuvarlanmış/kesilmiş olup
    olmadığını kontrol eder (Decimal aritmetiğiyle).
    """
    if reference == actual:
        return False
    for places in ("0.01", "0.001", "0.0001"):
        q = Decimal(places)
        if actual == actual.quantize(q, rounding=ROUND_HALF_UP):
            if reference.quantize(q, rounding=ROUND_HALF_UP) == actual:
                return True
            if reference.quantize(q, rounding=ROUND_DOWN) == actual:
                return True
    return False


@dataclass
class FundAuditFinding:
    """Tek bir fon için 3 noktalı doğrulama sonucu."""

    fund_code: str
    target_date: Optional[str]
    classifications: List[str]
    severity: str
    tefas_date: Optional[str] = None
    tefas_price: Optional[Decimal] = None
    tefas_total_value: Optional[Decimal] = None
    tefas_unit_count: Optional[Decimal] = None
    tefas_fund_type: Optional[str] = None
    tefas_fund_title: Optional[str] = None
    implied_price: Optional[Decimal] = None
    db_date: Optional[str] = None
    db_price: Optional[Decimal] = None
    db_unit_count: Optional[Decimal] = None
    db_status: Optional[str] = None
    api_date: Optional[str] = None
    api_price: Optional[Decimal] = None
    abs_diff: Optional[Decimal] = None
    pct_diff: Optional[Decimal] = None
    reasons: List[str] = field(default_factory=list)
    raw_evidence: Dict[str, Any] = field(default_factory=dict)

    @property
    def primary_classification(self) -> str:
        if not self.classifications:
            return CLASSIFICATION_OK
        priority = (
            CLASSIFICATION_FALLBACK_SOURCE,
            CLASSIFICATION_PRICE_MISMATCH,
            CLASSIFICATION_MATH_BROKEN,
            CLASSIFICATION_API_CACHE_DRIFT,
            CLASSIFICATION_STALE_DATE,
            CLASSIFICATION_PRECISION_LOSS,
            CLASSIFICATION_SOURCE_BLOCKED,
            CLASSIFICATION_NOT_PUBLISHED_YET,
            CLASSIFICATION_OK,
        )
        for tag in priority:
            if tag in self.classifications:
                return tag
        return self.classifications[0]

    def to_dict(self) -> Dict[str, Any]:
        pct_percent: Optional[str] = None
        if self.pct_diff is not None:
            pct_val = (self.pct_diff * Decimal("100")).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
            pct_percent = f"{pct_val}%"
        return {
            "fund_code": self.fund_code,
            "target_date": self.target_date,
            "primary_classification": self.primary_classification,
            "classifications": list(self.classifications),
            "severity": self.severity,
            "tefas_date": self.tefas_date,
            "tefas_price": decimal_str(self.tefas_price, PRICE_QUANT),
            "tefas_total_value": decimal_str(self.tefas_total_value, VALUE_QUANT),
            "tefas_unit_count": decimal_str(self.tefas_unit_count, UNIT_QUANT),
            "tefas_fund_type": self.tefas_fund_type,
            "tefas_fund_title": self.tefas_fund_title,
            "implied_price": decimal_str(self.implied_price, PRICE_QUANT),
            "db_date": self.db_date,
            "db_price": decimal_str(self.db_price, PRICE_QUANT),
            "db_unit_count": decimal_str(self.db_unit_count, UNIT_QUANT),
            "db_status": self.db_status,
            "api_date": self.api_date,
            "api_price": decimal_str(self.api_price, PRICE_QUANT),
            "abs_diff": decimal_str(self.abs_diff, PRICE_QUANT),
            "pct_diff": decimal_str(self.pct_diff, PCT_QUANT),
            "pct_diff_unit": "ratio",
            "pct_diff_percent": pct_percent,
            "reasons": list(self.reasons),
            "raw_evidence": self.raw_evidence,
        }


def verify_fund_three_points(
    fund_code: str,
    target_date: Optional[str],
    tefas_outcome: TefasFetchOutcome,
    db_row: Optional[Dict[str, Any]],
    api_payload: Optional[Dict[str, Any]],
    *,
    max_abs_diff: Decimal = DEFAULT_MAX_ABS_DIFF,
    max_pct_diff: Decimal = DEFAULT_MAX_PCT_DIFF,
) -> FundAuditFinding:
    """
    TEFAS (bağımsız), Veritabanı (`fund_prices`) ve Canlı Site API çıktısını
    `Decimal(0.000001)` hassasiyetiyle karşılaştırır.
    """
    code = str(fund_code or "").strip().upper()
    norm_target_date: Optional[str] = None
    if target_date:
        try:
            norm_target_date = normalize_audit_date(target_date)
        except AuditDecimalError:
            norm_target_date = str(target_date)

    db_price, db_date, db_unit_count, db_status = _extract_db_snapshot(db_row)
    db_source = str(db_row.get("source")).strip() if isinstance(db_row, dict) and db_row.get("source") else None
    api_price, api_date, api_source, api_err = _extract_api_snapshot(api_payload)

    tags: List[str] = []
    reasons: List[str] = []
    severity = SEVERITY_INFO
    abs_diff: Optional[Decimal] = None
    pct_diff: Optional[Decimal] = None
    implied_price: Optional[Decimal] = None

    def _add_tag(tag: str, sev: str, reason: str) -> None:
        nonlocal severity
        if tag not in tags:
            tags.append(tag)
        reasons.append(reason)
        severity = _max_severity(severity, sev)

    # 0) Sentetik / fallback veri kaynağı kontrolü (CRITICAL)
    if _is_fallback_source(db_source):
        _add_tag(
            CLASSIFICATION_FALLBACK_SOURCE,
            SEVERITY_CRITICAL,
            f"DB kaynağı sentetik/fallback veri içeriyor: source={db_source!r}.",
        )
    if _is_fallback_source(api_source):
        _add_tag(
            CLASSIFICATION_FALLBACK_SOURCE,
            SEVERITY_CRITICAL,
            f"Canlı API yanıtı sentetik/fallback veri döndürdü: source={api_source!r}.",
        )

    # 1) TEFAS erişim/blok veya henüz yayımlanmamış kontrolü
    if tefas_outcome.status == "NOT_PUBLISHED":
        _add_tag(
            CLASSIFICATION_NOT_PUBLISHED_YET,
            SEVERITY_INFO,
            f"TEFAS'ta hedef aralık için veri yayımlanmamış: {tefas_outcome.block_reason or 'EMPTY_RESULT_LIST'}",
        )
    elif tefas_outcome.status != "OK" or tefas_outcome.price is None:
        _add_tag(
            CLASSIFICATION_SOURCE_BLOCKED,
            SEVERITY_MEDIUM if tefas_outcome.status == "NOT_FOUND" else SEVERITY_HIGH,
            f"Bağımsız TEFAS verisi alınamadı: {tefas_outcome.block_reason or tefas_outcome.status}",
        )
    else:
        tefas_price = tefas_outcome.price
        tefas_date = tefas_outcome.date

        # 2) TEFAS içi matematiksel tutarlılık (portfoyBuyukluk / tedPaySayisi)
        if (
            tefas_outcome.total_value is not None
            and tefas_outcome.unit_count is not None
            and tefas_outcome.unit_count > Decimal("0")
        ):
            implied_price = (tefas_outcome.total_value / tefas_outcome.unit_count).quantize(
                PRICE_QUANT, rounding=ROUND_HALF_UP
            )
            math_abs_diff = abs(implied_price - tefas_price).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
            math_pct_diff = (
                (math_abs_diff / tefas_price).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
                if tefas_price > Decimal("0")
                else Decimal("0")
            )
            if math_abs_diff > MATH_ROUNDING_TOLERANCE and (
                math_abs_diff > MATH_ABS_TOLERANCE or math_pct_diff > MATH_REL_TOLERANCE
            ):
                math_sev = _max_severity(SEVERITY_MEDIUM, _score_diff_severity(math_abs_diff, math_pct_diff))
                _add_tag(
                    CLASSIFICATION_MATH_BROKEN,
                    math_sev,
                    f"TEFAS matematik uyumsuzluğu: total_value/unit_count={implied_price} != birim fiyat={tefas_price} (fark={math_abs_diff}, pct={math_pct_diff})",
                )

        # 3) Hedef tarih henüz TEFAS'ta yayınlanmamış mı? (Bilgilendirme, hata değil)
        if norm_target_date and tefas_date and tefas_date < norm_target_date:
            _add_tag(
                CLASSIFICATION_NOT_PUBLISHED_YET,
                SEVERITY_INFO,
                f"Hedef tarih ({norm_target_date}) TEFAS'ta henüz yayınlanmamış (TEFAS son tarih: {tefas_date}).",
            )

        # 4) TEFAS vs DB karşılaştırması
        tefas_db_match = False
        if db_row is None or db_price is None or db_date is None:
            _add_tag(
                CLASSIFICATION_STALE_DATE,
                SEVERITY_HIGH,
                "Veritabanında (fund_prices) bu fon için geçerli kayıt bulunamadı.",
            )
        elif tefas_date and db_date < tefas_date:
            _add_tag(
                CLASSIFICATION_STALE_DATE,
                SEVERITY_HIGH,
                f"DB eski tarihte kalmış: DB={db_date}, TEFAS={tefas_date}.",
            )
        elif tefas_date and db_date > tefas_date:
            diff_d = abs(db_price - tefas_price).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
            abs_diff = diff_d
            pct_diff = (
                (diff_d / tefas_price).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
                if tefas_price > Decimal("0")
                else None
            )
            _add_tag(
                CLASSIFICATION_STALE_DATE,
                SEVERITY_MEDIUM,
                f"DB tarihi ({db_date}) bağımsız TEFAS tarihinden ({tefas_date}) ileride.",
            )
        else:
            # Tarihler aynı (veya TEFAS tarih döndürmedi) -> Decimal(6) karşılaştırması
            diff_d = abs(db_price - tefas_price).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
            pct_d = (
                (diff_d / tefas_price).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
                if tefas_price > Decimal("0")
                else Decimal("0")
            )
            abs_diff = diff_d
            pct_diff = pct_d

            if diff_d == Decimal("0"):
                tefas_db_match = True
            elif diff_d > max_abs_diff or pct_d > max_pct_diff:
                mismatch_sev = _score_diff_severity(diff_d, pct_d)
                _add_tag(
                    CLASSIFICATION_PRICE_MISMATCH,
                    mismatch_sev,
                    f"Aynı tarih fiyat sapması: TEFAS={tefas_price}, DB={db_price}, abs_diff={diff_d}, pct_diff={pct_d}.",
                )
            else:
                prec_sev = _score_diff_severity(diff_d, pct_d)
                detail = (
                    "2–4. ondalık hanede yuvarlama/kesilme şüphesi"
                    if _looks_rounded_loss(tefas_price, db_price)
                    else "6 ondalık hassasiyet sapması"
                )
                _add_tag(
                    CLASSIFICATION_PRECISION_LOSS,
                    prec_sev if prec_sev != SEVERITY_INFO else SEVERITY_LOW,
                    f"{detail}: TEFAS={tefas_price}, DB={db_price}, abs_diff={diff_d}, pct_diff={pct_d}.",
                )

        # 5) Canlı API kontrolü (API_CACHE_DRIFT yalnızca API != DB ise veya DB boşken API doluysa atanır)
        db_has_data = db_row is not None and db_price is not None and db_date is not None
        if api_payload is not None:
            if not db_has_data:
                if api_price is not None:
                    api_tefas_diff = abs(api_price - tefas_price).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                    api_tefas_pct = (
                        (api_tefas_diff / tefas_price).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
                        if tefas_price > Decimal("0")
                        else Decimal("0")
                    )
                    drift_sev = _max_severity(SEVERITY_HIGH, _score_diff_severity(api_tefas_diff, api_tefas_pct))
                    _add_tag(
                        CLASSIFICATION_API_CACHE_DRIFT,
                        drift_sev,
                        f"DB boşken canlı API veri döndürdü: API={api_price} ({api_date}, source={api_source or '-'}), TEFAS={tefas_price} ({tefas_date}).",
                    )
                    if abs_diff is None or api_tefas_diff > abs_diff:
                        abs_diff = api_tefas_diff
                        pct_diff = api_tefas_pct
                # DB boş ve API de 404/boş dönüyorsa ikisi tutarlıdır -> API_CACHE_DRIFT üretilmez.
            elif api_err or api_price is None:
                _add_tag(
                    CLASSIFICATION_API_CACHE_DRIFT,
                    SEVERITY_HIGH if tefas_db_match else SEVERITY_MEDIUM,
                    f"DB dolu olduğu halde canlı API geçerli fiyat döndürmedi: {api_err or 'INVALID_API_PRICE'}.",
                )
            else:
                api_db_date_diff = bool(api_date and db_date and api_date != db_date)
                api_db_price_diff = abs(api_price - db_price).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)

                if api_db_date_diff or api_db_price_diff > Decimal("0"):
                    api_tefas_diff = abs(api_price - tefas_price).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                    api_tefas_pct = (
                        (api_tefas_diff / tefas_price).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
                        if tefas_price > Decimal("0")
                        else Decimal("0")
                    )
                    api_db_pct = (
                        (api_db_price_diff / db_price).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
                        if db_price > Decimal("0")
                        else Decimal("0")
                    )
                    drift_sev = _score_diff_severity(api_db_price_diff, api_db_pct)
                    if drift_sev == SEVERITY_INFO:
                        drift_sev = SEVERITY_MEDIUM
                    if tefas_db_match and api_db_date_diff:
                        drift_sev = _max_severity(drift_sev, SEVERITY_HIGH)
                    _add_tag(
                        CLASSIFICATION_API_CACHE_DRIFT,
                        drift_sev,
                        f"API/Cache kayması (API != DB): TEFAS={tefas_price} ({tefas_date}), DB={db_price} ({db_date}), API={api_price} ({api_date}).",
                    )
                    if abs_diff is None or api_tefas_diff > abs_diff:
                        abs_diff = api_tefas_diff
                        pct_diff = api_tefas_pct

    if not tags:
        tags = [CLASSIFICATION_OK]
        severity = SEVERITY_INFO
        reasons = ["3 nokta (TEFAS, DB, API) tarih ve Decimal(6) bazında tam uyumlu."]
    elif tags == [CLASSIFICATION_NOT_PUBLISHED_YET]:
        severity = SEVERITY_INFO

    # Sorunlu/uyarı veren her fon için ham kanıt göm
    is_clean_ok = tags == [CLASSIFICATION_OK]
    raw_evidence: Dict[str, Any] = {}
    if not is_clean_ok:
        api_ev: Any = None
        if isinstance(api_payload, dict):
            # Çok büyük fiyat dizisi varsa sadece son 3 kaydı kanıt olarak sakla
            trimmed = {k: v for k, v in api_payload.items() if k != "prices"}
            if isinstance(api_payload.get("prices"), list):
                trimmed["prices_tail"] = api_payload["prices"][-3:]
                trimmed["prices_count"] = len(api_payload["prices"])
            api_ev = trimmed
        raw_evidence = {
            "tefas": tefas_outcome.to_evidence_dict(),
            "db": dict(db_row) if isinstance(db_row, dict) else None,
            "api": api_ev,
        }

    return FundAuditFinding(
        fund_code=code,
        target_date=norm_target_date,
        classifications=tags,
        severity=severity,
        tefas_date=tefas_outcome.date,
        tefas_price=tefas_outcome.price,
        tefas_total_value=tefas_outcome.total_value,
        tefas_unit_count=tefas_outcome.unit_count,
        tefas_fund_type=tefas_outcome.fund_type,
        tefas_fund_title=tefas_outcome.fund_title,
        implied_price=implied_price,
        db_date=db_date,
        db_price=db_price,
        db_unit_count=db_unit_count,
        db_status=db_status,
        api_date=api_date,
        api_price=api_price,
        abs_diff=abs_diff,
        pct_diff=pct_diff,
        reasons=reasons,
        raw_evidence=raw_evidence,
    )


def sort_findings(findings: Iterable[FundAuditFinding]) -> List[FundAuditFinding]:
    """Önem sırasına göre en kritik bulgular en üste gelecek şekilde sıralar."""
    return sorted(
        findings,
        key=lambda f: (
            SEVERITY_RANK.get(f.severity, 99),
            -(f.pct_diff if f.pct_diff is not None else Decimal("0")),
            -(f.abs_diff if f.abs_diff is not None else Decimal("0")),
            f.fund_code,
        ),
    )
