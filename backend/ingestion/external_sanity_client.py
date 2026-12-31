"""
Opsiyonel 3. Dış Finans Kaynağı Akıl Sağlığı Kontrolü (Modüler)
Dosya: backend/ingestion/external_sanity_client.py

Kural: Asla 6 hane TEFAS fiyatının üzerine yazmaz; yalnızca %1+ büyük/ölçek/tarih
sapması uyarısı üretir. Dış kaynak erişilemezse pipeline'ı bozmaz (UNAVAILABLE).
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
from typing import Callable, Optional

from .decimal_utils import PCT_QUANT, PRICE_QUANT, DecimalParseError, parse_decimal_strict


@dataclass
class ExternalSanityResult:
    status: str  # OK | WARNING | UNAVAILABLE
    external_price: Optional[Decimal] = None
    external_date: Optional[str] = None
    pct_diff: Optional[Decimal] = None
    source_name: str = "external_sanity"
    message: str = ""


class ExternalSanityClient:
    """
    Opsiyonel 3. kaynak kontrol istemcisi.
    Varsayılan olarak devre dışıdır (ağ çağrısı yapmadan UNAVAILABLE döner);
    `lookup_fn` enjekte edilerek test veya canlı adaptör bağlanabilir.
    """

    def __init__(
        self,
        *,
        source_name: str = "external_sanity",
        max_pct_diff: Decimal = Decimal("0.01"),
        lookup_fn: Optional[Callable[[str, str], Optional[dict]]] = None,
    ) -> None:
        self.source_name = source_name
        self.max_pct_diff = max_pct_diff
        self._lookup_fn = lookup_fn

    def check(self, fund_code: str, price_date: str, tefas_price: Decimal) -> ExternalSanityResult:
        if self._lookup_fn is None:
            return ExternalSanityResult(
                status="UNAVAILABLE",
                source_name=self.source_name,
                message="Opsiyonel dış akıl sağlığı kaynağı yapılandırılmadı.",
            )
        try:
            res = self._lookup_fn(fund_code, price_date)
        except Exception as exc:
            return ExternalSanityResult(
                status="UNAVAILABLE",
                source_name=self.source_name,
                message=f"Dış kaynak erişilemedi: {type(exc).__name__}",
            )
        if not res or res.get("price") is None:
            return ExternalSanityResult(
                status="UNAVAILABLE",
                source_name=self.source_name,
                message="Dış kaynakta eşleşen fiyat bulunamadı.",
            )
        try:
            ext_price = parse_decimal_strict(res["price"], quant=PRICE_QUANT, allow_zero=False, field_name="external_price")
        except DecimalParseError as exc:
            return ExternalSanityResult(
                status="UNAVAILABLE",
                source_name=self.source_name,
                message=f"Dış kaynak fiyatı ayrıştırılamadı: {exc}",
            )
        ext_date = str(res.get("date")) if res.get("date") else None
        pct_diff = (
            (abs(ext_price - tefas_price) / tefas_price).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
            if tefas_price > Decimal("0")
            else Decimal("0")
        )
        if (ext_date and ext_date != price_date) or pct_diff >= self.max_pct_diff:
            return ExternalSanityResult(
                status="WARNING",
                external_price=ext_price,
                external_date=ext_date,
                pct_diff=pct_diff,
                source_name=self.source_name,
                message=(
                    f"Dış kaynak sapma uyarısı ({self.source_name}): TEFAS={tefas_price} ({price_date}), "
                    f"Dış={ext_price} ({ext_date}), pct_diff={pct_diff}"
                ),
            )
        return ExternalSanityResult(
            status="OK",
            external_price=ext_price,
            external_date=ext_date,
            pct_diff=pct_diff,
            source_name=self.source_name,
            message="Dış kaynak akıl sağlığı kontrolü uyumlu.",
        )
