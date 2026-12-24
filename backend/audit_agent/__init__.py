"""
Fon Güven — Bağımsız TEFAS Audit Agent Paketi
Dosya: backend/audit_agent/__init__.py

İzolasyon Kuralı:
Bu paket `tefas_fetcher.py` modülünden HİÇBİR fonksiyon, sabit veya yardımcı
import ETMEZ. Bağımsız HTTP oturumu, bağımsız Decimal(6) parser ve 3 noktalı
doğrulama motoru ile salt-okunur denetim ve kanıtlı raporlama yapar.
"""

from .decimal_parser import (
    PCT_QUANT,
    PRICE_QUANT,
    UNIT_QUANT,
    VALUE_QUANT,
    AuditDecimalError,
    normalize_audit_date,
    parse_audit_decimal,
)
from .tefas_client import (
    DEFAULT_CANARY_FUNDS,
    FUND_TYPE_FALLBACK_ORDER,
    TEFAS_FUND_ANALYSIS_URL,
    TEFAS_HOME_URL,
    TEFAS_JSON_API_URL,
    TEFAS_WARMUP_URL,
    VALID_TEFAS_SOURCES,
    IndependentTefasClient,
    TefasFetchOutcome,
    detect_tefas_block,
    parse_fon_analiz_html,
    parse_tefas_json_response,
)
from .verifier import (
    CLASSIFICATION_API_CACHE_DRIFT,
    CLASSIFICATION_FALLBACK_SOURCE,
    CLASSIFICATION_MATH_BROKEN,
    CLASSIFICATION_NOT_PUBLISHED_YET,
    CLASSIFICATION_OK,
    CLASSIFICATION_PRECISION_LOSS,
    CLASSIFICATION_PRICE_MISMATCH,
    CLASSIFICATION_SOURCE_BLOCKED,
    CLASSIFICATION_STALE_DATE,
    SEVERITY_CRITICAL,
    SEVERITY_HIGH,
    SEVERITY_INFO,
    SEVERITY_LOW,
    SEVERITY_MEDIUM,
    SEVERITY_RANK,
    FundAuditFinding,
    sort_findings,
    verify_fund_three_points,
)

__all__ = [
    "AuditDecimalError",
    "PRICE_QUANT",
    "VALUE_QUANT",
    "UNIT_QUANT",
    "PCT_QUANT",
    "parse_audit_decimal",
    "normalize_audit_date",
    "TEFAS_HOME_URL",
    "TEFAS_WARMUP_URL",
    "TEFAS_JSON_API_URL",
    "TEFAS_FUND_ANALYSIS_URL",
    "FUND_TYPE_FALLBACK_ORDER",
    "VALID_TEFAS_SOURCES",
    "DEFAULT_CANARY_FUNDS",
    "TefasFetchOutcome",
    "detect_tefas_block",
    "parse_tefas_json_response",
    "parse_fon_analiz_html",
    "IndependentTefasClient",
    "CLASSIFICATION_OK",
    "CLASSIFICATION_STALE_DATE",
    "CLASSIFICATION_API_CACHE_DRIFT",
    "CLASSIFICATION_PRECISION_LOSS",
    "CLASSIFICATION_PRICE_MISMATCH",
    "CLASSIFICATION_MATH_BROKEN",
    "CLASSIFICATION_NOT_PUBLISHED_YET",
    "CLASSIFICATION_SOURCE_BLOCKED",
    "CLASSIFICATION_FALLBACK_SOURCE",
    "SEVERITY_CRITICAL",
    "SEVERITY_HIGH",
    "SEVERITY_MEDIUM",
    "SEVERITY_LOW",
    "SEVERITY_INFO",
    "SEVERITY_RANK",
    "FundAuditFinding",
    "verify_fund_three_points",
    "sort_findings",
]
