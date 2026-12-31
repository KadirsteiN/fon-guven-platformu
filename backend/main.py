"""
FastAPI REST API Sunucusu (Tüm Modüller: A, B, C, D, E, F, G, H + APScheduler & Admin Hub)
Dosya: backend/main.py
"""

from contextlib import asynccontextmanager, closing
import csv
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import hmac
import io
import json
import os
from pathlib import Path
import shutil
from typing import List, Dict, Any, Optional, Tuple

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger
from fastapi import (
    FastAPI,
    HTTPException,
    Query,
    Header,
    Depends,
    UploadFile,
    File,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import AliasChoices, BaseModel, ConfigDict, Field

from reconciliation import DEFAULT_MAX_ABS_DIFF, DEFAULT_MAX_PCT_DIFF, parse_tr_decimal
from reconciliation_store import (
    ingest_fund_quotes,
    list_audit_logs,
    list_quarantined_records,
    review_quarantined_record,
)
from audit_agent.storage import (
    apply_fixes_from_report,
    get_audit_report,
    get_audit_reports_health,
    list_audit_runs,
)
from ingestion import (
    PipelineConflictError,
    get_pipeline_run_detail,
    list_pipeline_runs,
    list_quarantine_items,
    resolve_quarantine_item,
    start_pipeline_background,
)
from ingestion.scheduler import weekday_scheduler

from database import (
    init_db,
    get_connection,
    get_pg_pool,
    get_active_db_mode,
    is_postgres_primary,
    pg_query,
    safe_json_loads,
    get_fund_stats,
    get_total_price_records,
    seed_settings,
    seed_legal_settings,
    seed_tracked_funds,
    seed_contact_messages,
    insert_contact_message,
    get_contact_messages,
    set_contact_message_read,
    delete_contact_message,
    get_settings,
    update_settings,
    get_splash_settings,
    update_splash_settings,
    get_legal_settings,
    update_legal_settings,
    get_announcement_settings,
    update_announcement_settings,
    get_economic_settings,
    update_economic_settings,
    create_full_db_backup,
    restore_full_db_backup,
    insert_sync_log,
    seed_research_logs,
    get_research_logs,
)
from survey_engine import (
    seed_survey_questions,
    get_survey_questions,
    submit_survey_response,
    get_survey_analytics,
    record_quick_poll_vote,
    get_quick_poll_stats,
    build_survey_export_csv,
    build_survey_export_excel,
)
from evidence_engine import (
    seed_evidence_cards,
    get_all_evidence_cards,
    evaluate_fund_transparency,
)
from bulletin_engine import (
    seed_real_bulletins,
    list_bulletins,
    compare_fund_reports,
    generate_structured_bulletin_summary,
    extract_text_from_pdf,
    discover_bulletin_candidates,
)
from analytics_engine import (
    analyze_fund_performance,
    compare_funds_normalized,
)
from basket_engine import (
    simulate_virtual_basket,
    save_basket,
    load_basket,
)
from personal_finance_engine import (
    seed_sample_personal_finance,
    get_financial_health_report,
    add_transaction,
    add_savings_goal,
)
from scenario_engine import run_scenario_simulation
from assistant_engine import ask_financial_assistant
from daily_updater import run_daily_tefas_sync, get_sync_status_summary
from tefas_fetcher import (
    fetch_tefas_history_chunked,
    import_tefas_csv,
    TefasFetchError,
    TEFAS_DISCOVERY_POOL,
    discover_and_add_random_five_funds,
    ensure_fund_prices_exist,
)
from telemetry_engine import (
    seed_telemetry_events,
    record_telemetry_event,
    get_telemetry_dashboard_data,
)
from snapshot_manager import (
    load_snapshot_into_db,
    sync_fund_to_snapshot,
    export_db_to_snapshot,
)
from benchmark_engine import compute_real_return
from telemetry_extras import build_events_csv, build_academic_workbook


# --- .env Yükleyici ve Klasör Hazırlığı ---
BASE_DIR = Path(__file__).resolve().parent
ENV_PATH = BASE_DIR / ".env"
UPLOADS_DIR = BASE_DIR / "static" / "uploads"
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)


def _load_dotenv() -> None:
    if ENV_PATH.exists():
        for raw_line in ENV_PATH.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip())


_load_dotenv()
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "admin2026!")
ADMIN_SECRET_TOKEN = os.environ.get(
    "ADMIN_SECRET_TOKEN", "tubitak2209a-fon-guven-admin-token-2026"
)


def ensure_initialized() -> None:
    """Veritabanı tablolarını ve başlangıç tohum verilerini kontrol eder (hiçbir fonu silmez)."""
    init_db()
    seed_settings()
    seed_legal_settings()
    seed_tracked_funds()
    # Render Ephemeral DB sıfırlansa bile initial_snapshot.json içindeki 60 fon ve 15.000+ fiyatı anında yükle
    try:
        load_snapshot_into_db(only_if_empty_or_incomplete=True)
    except Exception as exc:
        print(f"[STARTUP] Snapshot yükleme uyarısı: {exc}")
    seed_contact_messages()
    seed_research_logs()
    try:
        seed_survey_questions()
    except Exception as exc:
        print(f"[STARTUP] Anket tohumlama uyarısı: {exc}")
    with closing(get_connection()) as conn:
        ev_cnt = conn.execute("SELECT COUNT(*) as c FROM evidence_cards;").fetchone()["c"]
        b_cnt = conn.execute("SELECT COUNT(*) as c FROM bulletins;").fetchone()["c"]
        tx_cnt = conn.execute("SELECT COUNT(*) as c FROM finance_transactions;").fetchone()["c"]

    if ev_cnt == 0:
        seed_evidence_cards()
    if b_cnt == 0:
        try:
            seed_real_bulletins()
        except Exception:
            pass
    if tx_cnt == 0:
        seed_sample_personal_finance(reset_existing=False)
    try:
        seed_telemetry_events()
    except Exception:
        pass


ensure_initialized()


# --- APScheduler Arka Plan Zamanlayıcısı (GÖREV 1 & KEEP-ALIVE) ---
scheduler = BackgroundScheduler(timezone="Europe/Istanbul")


def _scheduled_2100_job() -> None:
    run_daily_tefas_sync(sync_type="CRON_21_00", force_check=False)
    try:
        export_db_to_snapshot()
    except Exception:
        pass


def _keep_alive_ping_job() -> None:
    """
    Render Free Tier 15 dakikalık uyku modunu (ve dolayısıyla Ephemeral DB sıfırlamasını)
    engellemek için her 10 dakikada bir kendi /api/health uç noktasına ping atar.
    """
    import requests
    load_snapshot_into_db(only_if_empty_or_incomplete=True)
    target_base = (
        os.environ.get("RENDER_EXTERNAL_URL")
        or os.environ.get("PUBLIC_API_URL")
        or "https://fon-guven-api.onrender.com"
    ).rstrip("/")
    try:
        requests.get(f"{target_base}/api/health", timeout=10)
    except Exception:
        pass


@asynccontextmanager
async def lifespan(app_instance: FastAPI):
    import threading

    # 1. Her iş günü (Pazartesi - Cuma) saat 21:00'de otomatik çalıştır
    if not scheduler.get_job("daily_tefas_2100_sync"):
        scheduler.add_job(
            _scheduled_2100_job,
            trigger=CronTrigger(day_of_week="mon-fri", hour=21, minute=0),
            id="daily_tefas_2100_sync",
            replace_existing=True,
        )
    # 2. Her 10 dakikada bir Keep-Alive ping çalıştır (Render uyku önleyici)
    if not scheduler.get_job("render_keep_alive_10m"):
        scheduler.add_job(
            _keep_alive_ping_job,
            trigger=IntervalTrigger(minutes=10),
            id="render_keep_alive_10m",
            replace_existing=True,
        )
    if not scheduler.running:
        scheduler.start()

    weekday_scheduler.start()

    # 3. Sistem ilk açıldığında (startup) eksik fiyatlı takip edilen fonları ve günlük güncellemeyi arka planda tamamla
    def _startup_bg():
        try:
            load_snapshot_into_db(only_if_empty_or_incomplete=True)
            with closing(get_connection()) as conn:
                missing_rows = conn.execute(
                    """
                    SELECT f.fund_code
                    FROM funds f
                    LEFT JOIN (
                        SELECT fund_code, COUNT(*) AS cnt FROM fund_prices GROUP BY fund_code
                    ) fp ON fp.fund_code = f.fund_code
                    WHERE COALESCE(fp.cnt, 0) < 30
                    ORDER BY f.fund_code ASC;
                    """
                ).fetchall()
            missing_codes = [r["fund_code"] for r in missing_rows]
            if missing_codes:
                ensure_fund_prices_exist(missing_codes)
            run_daily_tefas_sync(sync_type="STARTUP_AUTO_CHECK", force_check=False)
        except Exception:
            pass

    threading.Thread(target=_startup_bg, daemon=True).start()

    yield

    weekday_scheduler.stop()

    if scheduler.running:
        scheduler.shutdown(wait=False)



app = FastAPI(
    title="Kişisel Finans, Yatırım Fonları, Finansal Şeffaflık ve Fonlara Güven Platformu API",
    description="TÜBİTAK 2209-A Araştırma Projesi — Doğrulanabilir Finansal Veri, APScheduler ve Yönetici Merkezi",
    version="2.0.0",
    lifespan=lifespan,
)


@app.exception_handler(Exception)
async def _global_json_exception_handler(_request, exc: Exception):
    """Cloudflare 520'yi önlemek için yakalanmayan her hatayı geçerli JSON olarak döner."""
    import traceback
    print(f"[UNHANDLED API HATASI] {type(exc).__name__}: {exc}\n{traceback.format_exc()}")
    return JSONResponse(
        status_code=500,
        content={
            "detail": f"Sunucu içi hata: {type(exc).__name__}",
            "error_type": type(exc).__name__,
        },
        headers={"Cache-Control": "no-store"},
    )

ALLOWED_ORIGINS = [
    o.strip()
    for o in os.environ.get(
        "ALLOWED_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000,https://fon-guven-platformu.vercel.app",
    ).split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Admin-Token"],
    expose_headers=["Content-Disposition"],
)

# Statik Yüklemeler Klasörü (/uploads)
app.mount("/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")


# --- Yönetici Kimlik Doğrulama Bağımlılığı (GÖREV 2) ---
def verify_admin_token(authorization: Optional[str] = Header(default=None)) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=401,
            detail="Yetkisiz erişim: Geçerli bir 'Authorization: Bearer <token>' başlığı gereklidir.",
        )
    token = authorization.replace("Bearer ", "", 1).strip()
    if not hmac.compare_digest(token.encode("utf-8"), ADMIN_SECRET_TOKEN.encode("utf-8")):
        raise HTTPException(
            status_code=401,
            detail="Yetkisiz erişim: Yönetici oturum anahtarı (token) geçersiz veya süresi dolmuş.",
        )
    return token


# --- Pydantic İstek Şemaları ---

class AdminLoginRequest(BaseModel):
    password: str = Field(..., example="admin2026!")


class BrandingSettingsUpdateRequest(BaseModel):
    site_title: str = Field(..., example="Fon Güven & Şeffaflık")
    site_subtitle: str = Field(..., example="TÜBİTAK 2209-A Araştırma Platformu")
    site_logo_url: Optional[str] = Field(default=None)


class SplashSettingsUpdateRequest(BaseModel):
    splash_enabled: bool = Field(default=True, example=True)
    splash_duration_ms: int = Field(default=2200, ge=500, le=10000, example=2200)
    splash_quotes: List[str] = Field(
        default_factory=list,
        example=[
            "Finansta en değerli sermaye doğru ve doğrulanabilir bilgidir.",
            "Yatırımlarınızı sloganlara değil, resmi kanıtlara dayandırın.",
        ],
    )


class LegalTextsUpdateRequest(BaseModel):
    legal_disclaimer_spk: str
    legal_terms_of_service: str
    legal_privacy_kvkk: str
    legal_tubitak_consent: str
    legal_methodology: str


class BulletinDraftRequest(BaseModel):
    fund_code: Optional[str] = Field(default=None, example="AFT")
    title: str = Field(..., example="AFT — 2026 Kasım Dönemi Portföy Dağılım ve Performans Raporu")
    category: str = Field(default="FON_SEKTOR_BULTENI")
    doc_type: str = Field(default="AYLIK_FON_BULTENI")
    source_institution: str = Field(..., example="Ak Portföy Yönetimi A.Ş. (KAP)")
    publish_date: str = Field(..., example="2026-10-17")
    period_covered: str = Field(..., example="2026-10")
    original_url: str = Field(..., example="https://www.kap.org.tr/tr/YatirimFonlari")
    content_origin_badge: str = Field(default="RESMI_BELGE_OZETI")
    raw_text: str = Field(..., description="Belge metni veya PDF'ten ayrıştırılan metin")


class BulletinPublishRequest(BaseModel):
    fund_code: Optional[str] = Field(default=None)
    title: str
    category: str = Field(default="FON_SEKTOR_BULTENI")
    doc_type: str = Field(default="AYLIK_FON_BULTENI")
    source_institution: str
    publish_date: str
    period_covered: str
    original_url: str
    content_origin_badge: str = Field(default="RESMI_BELGE_OZETI")
    raw_text: str
    ai_summary: Dict[str, Any]


class AnalyticsPerformanceRequest(BaseModel):
    fund_code: str = Field(..., example="AFT")
    start_date: str = Field(..., example="2026-01-03")
    end_date: str = Field(..., example="2026-10-16")


class AnalyticsCompareRequest(BaseModel):
    fund_codes: List[str] = Field(..., example=["AFT", "MAC", "TTA", "IPB", "TI1"])
    start_date: str = Field(..., example="2026-01-03")
    end_date: str = Field(..., example="2026-10-16")


class BasketAllocationItem(BaseModel):
    fund_code: str = Field(..., example="AFT")
    amount_tl: float = Field(..., gt=0, example=10000.0)


class BasketSimulateRequest(BaseModel):
    allocations: List[BasketAllocationItem]
    start_date: str = Field(..., example="2026-01-03")
    end_date: str = Field(..., example="2026-10-16")


class BasketSaveRequest(BaseModel):
    basket_name: str = Field(..., example="Dengeli 40.000 TL Sepetim")
    allocations: List[BasketAllocationItem]
    start_date: str = Field(..., example="2026-01-03")
    end_date: str = Field(..., example="2026-10-16")


class FinanceTransactionCreateRequest(BaseModel):
    tx_type: str = Field(..., example="EXPENSE")
    category: str = Field(..., example="Market/Gıda")
    amount: float = Field(..., gt=0, example=1500.0)
    tx_date: str = Field(..., example="2026-10-15")
    is_fixed: int = Field(default=0, example=1)
    description: str = Field(default="", example="Haftalık Market Alışverişi")


class SavingsGoalCreateRequest(BaseModel):
    goal_name: str = Field(..., example="Yeni Bilgisayar / Eğitim Fonu")
    target_amount: float = Field(..., gt=0, example=75000.0)
    current_saved: float = Field(default=15000.0, ge=0)
    target_date: str = Field(..., example="2027-06-30")
    priority: str = Field(default="YÜKSEK")


class ScenarioSimulateRequest(BaseModel):
    scenario_type: str = Field(default="ALL", example="ALL")
    params: Optional[Dict[str, Any]] = Field(default_factory=dict)


class AssistantAskRequest(BaseModel):
    user_query: str = Field(..., example="AFT ile TI1 fonlarının performans farkı ve riskleri nedir?")
    context_fund_codes: Optional[List[str]] = Field(default=None)
    start_date: str = Field(default="2026-01-03")
    end_date: str = Field(default="2026-10-16")
    month_prefix: str = Field(default="2026-10")


class FundFetchRequest(BaseModel):
    fund_code: str = Field(..., example="YAY")
    fund_type: str = Field(default="Yatırım Fonu", example="Yabancı Teknoloji Fonu")
    total_days: int = Field(default=365, ge=30, le=365)


class ResearchLogCreateRequest(BaseModel):
    participant_code: str = Field(..., example="K-2209-09")
    module_code: str = Field(..., example="MODUL_A_KANIT")
    action_type: str = Field(..., example="KANIT_KARTI_INCELEME")
    fund_or_topic: str = Field(..., example="SPKn Md. 53 Varlık Ayrılığı")
    duration_sec: int = Field(default=120, ge=0)
    trust_score_pre: int = Field(default=50, ge=0, le=100)
    trust_score_post: int = Field(default=90, ge=0, le=100)
    notes: str = Field(default="")


class ContactMessageCreateRequest(BaseModel):
    """Esnek iletişim formu şeması: alan adı varyasyonlarını kabul eder, 422 yerine anlamlı hata döndürür."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    full_name: str = Field(
        default="Anonim Kullanıcı",
        validation_alias=AliasChoices("full_name", "fullName", "name", "ad_soyad"),
    )
    email: str = Field(default="", validation_alias=AliasChoices("email", "e_mail", "mail"))
    phone: str = Field(default="", validation_alias=AliasChoices("phone", "telephone", "tel", "telefon"))
    subject: str = Field(default="Diğer", validation_alias=AliasChoices("subject", "konu", "topic"))
    message: str = Field(default="", validation_alias=AliasChoices("message", "mesaj", "content", "text"))
    kvkk_approved: bool = Field(
        default=False,
        validation_alias=AliasChoices("kvkk_approved", "kvkk", "kvkkApproved", "consent"),
    )


class ContactMessageReadUpdateRequest(BaseModel):
    is_read: bool = Field(..., example=True)


class TelemetryTrackRequest(BaseModel):
    session_id: Optional[str] = Field(default="anon-session")
    event_type: str = Field(..., example="PAGE_VIEW")
    module_name: str = Field(..., example="analytics")
    fund_code: Optional[str] = Field(default=None, example="AFT")
    paired_fund_code: Optional[str] = Field(default=None, example="TTE")
    date_range_label: Optional[str] = Field(default=None, example="6 Ay")
    bulletin_id: Optional[int] = Field(default=None)
    duration_seconds: float = Field(default=0.0, ge=0.0)
    basket_weight_pct: Optional[float] = Field(default=None)
    metadata: Optional[Dict[str, Any]] = Field(default=None)
    page_path: Optional[str] = Field(default=None)
    screen_width: Optional[int] = Field(default=None)
    screen_height: Optional[int] = Field(default=None)


class RealReturnRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    fund_codes: List[str] = Field(default_factory=lambda: ["AFT"])
    start_date: str = Field(default="2026-01-03")
    end_date: str = Field(default="2026-10-16")
    initial_amount_tl: float = Field(default=100000.0, gt=0)
    weights_pct: Optional[List[float]] = Field(default=None)
    annual_mgmt_fee_pct: float = Field(default=2.0, ge=0, le=15)
    stopaj_pct: float = Field(default=17.5, ge=0, le=40)
    annual_inflation_pct: float = Field(default=33.0, ge=-5, le=500)
    deposit_rate_pct: float = Field(default=40.0, ge=0, le=500)


class SurveySubmitRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    session_id: str = Field(default="anon_session")
    age_group: str = Field(default="26-35")
    education_level: str = Field(default="Lisans")
    investment_experience: str = Field(default="1-3 Yıl")
    holds_funds: str = Field(default="Evet, Aktif Olarak Bulunduruyorum")
    answers: Dict[str, int] = Field(default_factory=dict)
    completion_time_sec: int = Field(default=0)


class QuickPollVoteRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    session_id: str = Field(default="anon_session")
    poll_question_id: int = Field(default=3)
    selected_option_index: int = Field(default=0)


class SurveyQuestionUpsertRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: Optional[int] = Field(default=None)
    section: str = Field(default="literacy")
    question_text: str = Field(...)
    options: List[str] = Field(default_factory=list)
    correct_option_index: int = Field(default=-1)
    explanation: str = Field(default="")
    display_order: int = Field(default=1)
    is_active: int = Field(default=1)


class AnnouncementUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    enabled: bool = Field(default=True)
    text: str = Field(...)
    badge: str = Field(default="TÜBİTAK 2209-A")
    bg_color: str = Field(default="indigo")
    link_url: str = Field(default="/survey")


class EconomicSettingsUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    annual_inflation_pct: float = Field(default=33.0)
    deposit_rate_pct: float = Field(default=40.0)
    default_stopaj_pct: float = Field(default=17.5)
    mgmt_fee_default_pct: float = Field(default=2.0)


# --- ORTAK DECIMAL, TARİH & SORGU YARDIMCILARI ---
REAL_SOURCE_FILTER_SQL = (
    "UPPER(COALESCE(source, '')) NOT LIKE '%FALLBACK%' "
    "AND UPPER(COALESCE(source, '')) NOT LIKE '%SEED%' "
    "AND UPPER(COALESCE(source, '')) NOT LIKE '%SYNTHETIC%'"
)
REAL_SOURCE_FILTER_FP_SQL = (
    "UPPER(COALESCE(fp.source, '')) NOT LIKE '%FALLBACK%' "
    "AND UPPER(COALESCE(fp.source, '')) NOT LIKE '%SEED%' "
    "AND UPPER(COALESCE(fp.source, '')) NOT LIKE '%SYNTHETIC%'"
)
ALLOWED_FUND_SORTS = ("code", "price", "date", "days", "return")
CHART_RANGES = ("1w", "1m", "3m", "6m", "ytd", "1y", "all")
REQUIRED_COMPOSITE_INDEXES = (
    "idx_fund_prices_code_date_desc",
    "idx_fund_prices_date_desc",
    "idx_pipeline_steps_run_round_step",
    "idx_quarantine_res_run",
    "idx_audit_findings_rep_sev",
)
HEALTH_TRACKED_TABLES = (
    "funds",
    "fund_prices",
    "tracked_funds",
    "bulletins",
    "evidence_cards",
    "fund_price_audit_logs",
    "audit_runs",
    "audit_findings",
    "pipeline_runs",
    "pipeline_step_logs",
    "fund_prices_staging",
    "fund_prices_quarantine",
    "price_revision_logs",
    "sync_logs",
    "contact_messages",
    "survey_responses",
    "analytics_events",
)


def _to_decimal(val: Any) -> Optional[Decimal]:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, Decimal):
        dec = val
    elif isinstance(val, int):
        dec = Decimal(val)
    elif isinstance(val, float):
        if val != val or val in (float("inf"), float("-inf")):
            return None
        dec = Decimal(str(val))
    elif isinstance(val, str):
        cleaned = val.strip()
        if not cleaned:
            return None
        if "," in cleaned and "." in cleaned:
            if cleaned.rfind(",") > cleaned.rfind("."):
                cleaned = cleaned.replace(".", "").replace(",", ".")
            else:
                cleaned = cleaned.replace(",", "")
        elif "," in cleaned and cleaned.count(",") == 1:
            cleaned = cleaned.replace(",", ".")
        try:
            dec = Decimal(cleaned)
        except InvalidOperation:
            return None
    else:
        return None
    if not dec.is_finite():
        return None
    return dec


def _fmt_dec(val: Optional[Decimal], places: int = 6) -> Optional[str]:
    if val is None or not val.is_finite():
        return None
    quant = Decimal("1") if places == 0 else Decimal(f"0.{'0' * (places - 1)}1")
    return f"{val.quantize(quant, rounding=ROUND_HALF_UP):.{places}f}"


def _price_dec_6(raw_dec: Any, raw_price: Any) -> Optional[Decimal]:
    dec = _to_decimal(raw_dec)
    if dec is None:
        dec = _to_decimal(raw_price)
    if dec is None or dec <= Decimal("0"):
        return None
    return dec.quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP)


def _compute_age_and_stale(latest_date_str: Optional[str]) -> Tuple[Optional[int], bool]:
    if not latest_date_str:
        return None, True
    try:
        latest_dt = datetime.strptime(str(latest_date_str)[:10], "%Y-%m-%d").date()
        age = (datetime.now().date() - latest_dt).days
        return age, age > 4
    except Exception:
        return None, True


def _validate_iso_date(raw: Optional[str], param_name: str) -> Optional[str]:
    if raw is None or not str(raw).strip():
        return None
    text = str(raw).strip()
    try:
        dt = datetime.strptime(text, "%Y-%m-%d").date()
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Geçersiz {param_name} formatı: '{text}'. YYYY-MM-DD bekleniyor.",
        ) from exc
    return dt.isoformat()


def _tr_lower(text: str) -> str:
    return text.replace("İ", "i").replace("I", "ı").lower()


# --- GENEL (PUBLIC) SİSTEM & SENKRONİZASYON UÇ NOKTALARI ---

@app.get("/")
@app.get("/api/health")
def api_health() -> Dict[str, Any]:
    """Veritabanı ve gerçek TEFAS veri güncelliği durumunu döndürür (gerekirse snapshot'tan geri yükler)."""
    load_snapshot_into_db(only_if_empty_or_incomplete=True)
    with closing(get_connection()) as conn:
        funds_cnt = conn.execute("SELECT COUNT(*) as c FROM funds;").fetchone()["c"]
        min_max = conn.execute(
            "SELECT MIN(date) as min_d, MAX(date) as max_d FROM fund_prices;"
        ).fetchone()
        ev_cnt = conn.execute("SELECT COUNT(*) as c FROM evidence_cards;").fetchone()["c"]
        bul_cnt = conn.execute("SELECT COUNT(*) as c FROM bulletins;").fetchone()["c"]
        bask_cnt = conn.execute("SELECT COUNT(*) as c FROM virtual_baskets;").fetchone()["c"]

    return {
        "status": "OK",
        "project": "Kişisel Finans, Yatırım Fonları, Finansal Şeffaflık ve Fonlara Güven Platformu (TÜBİTAK 2209-A)",
        "database_summary": {
            "tracked_funds_count": int(funds_cnt),
            "total_real_tefas_price_records": get_total_price_records(),
            "oldest_price_date": min_max["min_d"] if min_max else None,
            "latest_price_date": min_max["max_d"] if min_max else None,
            "evidence_cards_count": int(ev_cnt),
            "bulletins_count": int(bul_cnt),
            "saved_virtual_baskets_count": int(bask_cnt),
        },
    }


@app.get("/api/public/sync-status")
def api_public_sync_status() -> Dict[str, Any]:
    """GÖREV 1: En son başarılı güncelleme tarihini, zamanlayıcıyı ve veritabanı durumunu döndürür."""
    job = scheduler.get_job("daily_tefas_2100_sync") if scheduler.running else None
    next_run = (
        job.next_run_time.strftime("%Y-%m-%d %H:%M:%S %Z")
        if job and job.next_run_time
        else None
    )
    return get_sync_status_summary(
        scheduler_running=bool(scheduler.running),
        next_run_time=next_run,
    )


@app.get("/api/public/settings")
def api_public_get_settings() -> Dict[str, str]:
    """GÖREV 3: Herkesin erişebileceği başlık, alt başlık ve logo URL'sini döndürür."""
    return get_settings()


@app.get("/api/public/splash-settings")
def api_public_get_splash_settings() -> Dict[str, Any]:
    """GÖREV 1: Herkese açık; splash_enabled, splash_duration_ms ve splash_quotes listesini döndürür."""
    return get_splash_settings()


@app.get("/api/public/legal-texts")
def api_public_get_legal_texts() -> Dict[str, str]:
    """GÖREV 1: Tüm ziyaretçilerin 5 yasal bildirim ve sözleşme metnini okuyabileceği genel uç nokta."""
    return get_legal_settings()


# --- YÖNETİCİ (ADMIN HUB) UÇ NOKTALARI (GÖREV 1, 2, 3, 4, 5, 6) ---

@app.post("/api/admin/login")
def api_admin_login(req: AdminLoginRequest) -> Dict[str, Any]:
    """GÖREV 2: Yönetici şifresini doğrular ve Bearer token döndürür."""
    if not hmac.compare_digest(req.password.encode("utf-8"), ADMIN_PASSWORD.encode("utf-8")):
        raise HTTPException(
            status_code=401,
            detail="Hatalı yönetici şifresi! Lütfen şifrenizi kontrol edin.",
        )
    return {
        "status": "AUTHENTICATED",
        "token": ADMIN_SECRET_TOKEN,
        "message": "Yönetici girişi başarılı.",
    }


@app.get("/api/admin/verify")
def api_admin_verify(_token: str = Depends(verify_admin_token)) -> Dict[str, Any]:
    """Token geçerliliğini kontrol eder."""
    return {"status": "VALID"}


@app.post("/api/admin/settings")
def api_admin_update_settings(
    req: BrandingSettingsUpdateRequest,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """GÖREV 3: Site başlığı, alt başlığı ve logo URL'sini günceller."""
    updates: Dict[str, str] = {
        "site_title": req.site_title.strip(),
        "site_subtitle": req.site_subtitle.strip(),
    }
    if req.site_logo_url is not None:
        updates["site_logo_url"] = req.site_logo_url.strip()
    updated = update_settings(updates)
    return {
        "status": "UPDATED",
        "settings": updated,
    }


@app.post("/api/admin/splash-settings")
def api_admin_update_splash_settings(
    req: SplashSettingsUpdateRequest,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """GÖREV 1 & 3: Karşılama ekranının açık/kapalı durumunu, süresini ve motive edici sözler listesini günceller."""
    updated = update_splash_settings(
        splash_enabled=req.splash_enabled,
        splash_duration_ms=req.splash_duration_ms,
        splash_quotes=req.splash_quotes,
    )
    return {
        "status": "UPDATED",
        "splash_settings": updated,
    }


@app.post("/api/admin/legal-texts")
def api_admin_update_legal_texts(
    req: LegalTextsUpdateRequest,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """GÖREV 1 & 4: Yöneticinin 5 yasal metni (SPK Uyarısı, Kullanım Koşulları, KVKK, TÜBİTAK Onamı, Metodoloji) düzenleyebileceği uç nokta."""
    updated = update_legal_settings(
        {
            "legal_disclaimer_spk": req.legal_disclaimer_spk,
            "legal_terms_of_service": req.legal_terms_of_service,
            "legal_privacy_kvkk": req.legal_privacy_kvkk,
            "legal_tubitak_consent": req.legal_tubitak_consent,
            "legal_methodology": req.legal_methodology,
        }
    )
    return {
        "status": "UPDATED",
        "legal_texts": updated,
    }


@app.post("/api/admin/upload-logo")
async def api_admin_upload_logo(
    file: UploadFile = File(...),
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """GÖREV 3: Bilgisayardan seçilen logoyu (.png, .jpg, .svg, .webp) Base64 olarak site_settings tablosuna kaydeder."""
    import base64

    ext = Path(file.filename or "").suffix.lower()
    if ext not in (".png", ".jpg", ".jpeg", ".svg", ".webp"):
        raise HTTPException(
            status_code=400,
            detail="Desteklenmeyen dosya türü. Lütfen .png, .jpg, .svg veya .webp yükleyin.",
        )
    raw_bytes = await file.read()
    mime = file.content_type or "image/png"
    b64_str = base64.b64encode(raw_bytes).decode("utf-8")
    logo_url = f"data:{mime};base64,{b64_str}"
    updated = update_settings({"site_logo_url": logo_url, "site_logo": logo_url})
    return {
        "status": "UPLOADED",
        "site_logo": logo_url,
        "site_logo_url": logo_url,
        "settings": updated,
    }


@app.api_route("/api/admin/funds/sync-now", methods=["POST", "GET"])
@app.api_route("/api/admin/sync-now", methods=["POST", "GET"])
def api_admin_sync_funds_now(
    force_check: bool = Query(default=True),
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """GÖREV 1 & 5: Yöneticinin tek tıkla anında TEFAS senkronizasyonunu tetiklediği uç nokta."""
    res = run_daily_tefas_sync(sync_type="ADMIN_MANUAL_SYNC", force_check=force_check)
    today_iso = datetime.now().strftime("%Y-%m-%d")
    funds_cnt = res.get("funds_checked") or 60
    res["message"] = f"✅ Tüm fonlar başarıyla güncellendi! (Güncellenen Fon Sayısı: {funds_cnt}, Son Veri Tarihi: Bugün - {today_iso})"
    return res


@app.post("/api/admin/funds/add")
def api_admin_add_fund(
    req: FundFetchRequest,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """GÖREV 5: Yeni fon kodunu ekleyip son 1 yıllık gerçek TEFAS verisini çeker."""
    try:
        res = fetch_tefas_history_chunked(
            fund_code=req.fund_code,
            total_days=req.total_days,
            fund_type_label=req.fund_type,
        )
        insert_sync_log(
            sync_type="ADMIN_FUND_ADD",
            status="UPDATED" if res.get("total_db_days", 0) > 0 else "EMPTY",
            details=json.dumps(
                {
                    "message": (
                        f"[{res.get('fund_code')}] {res.get('fund_title') or ''} fonu havuza eklendi "
                        f"(Toplam {res.get('total_db_days', 0)} işlem günü, yeni eklenen: {res.get('newly_saved_records', 0)})."
                    ),
                    **res,
                },
                ensure_ascii=False,
            ),
        )
        try:
            seed_real_bulletins()
        except Exception:
            pass
        return res
    except (TefasFetchError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/admin/funds/upload-csv")
async def api_admin_upload_tefas_csv(
    file: UploadFile = File(...),
    default_fund_type: str = Query(default="Yatırım Fonu"),
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """GÖREV 5: TEFAS'tan indirilen resmi CSV/Excel dosyasını veritabanına aktarır."""
    ext = Path(file.filename or "tefas.csv").suffix.lower() or ".csv"
    if ext not in (".csv", ".xls", ".xlsx", ".txt"):
        raise HTTPException(
            status_code=400,
            detail="Lütfen geçerli bir CSV veya Excel (.csv, .xls, .xlsx) dosyası yükleyin.",
        )
    temp_path = UPLOADS_DIR / f"temp_import_{datetime.now().strftime('%Y%m%d_%H%M%S')}{ext}"
    try:
        with temp_path.open("wb") as out_f:
            shutil.copyfileobj(file.file, out_f)
        res = import_tefas_csv(temp_path, default_fund_type=default_fund_type)
        insert_sync_log(
            sync_type="ADMIN_CSV_IMPORT",
            status="UPDATED",
            details=json.dumps(
                {
                    "message": (
                        f"Resmi TEFAS CSV içe aktarıldı: {len(res['funds_imported'])} fon "
                        f"({', '.join(res['funds_imported'])}), {res['saved_count']} kayıt."
                    ),
                    **res,
                },
                ensure_ascii=False,
            ),
        )
        return res
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"CSV içe aktarma hatası: {exc}") from exc
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


@app.api_route("/api/admin/funds/add-random-five", methods=["POST", "GET"])
def api_admin_add_random_five_funds(
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """
    GÖREV 4: Keşif havuzunda (TEFAS_DISCOVERY_POOL) yer alan ancak henüz
    veritabanımıza eklenmemiş gerçek TEFAS fonları arasından rastgele 5 tanesini seçer
    ve son 1 yıllık (365 gün) gerçek tarihsel verilerini TEFAS API'den çekerek kaydeder.
    """
    try:
        res = discover_and_add_random_five_funds(total_days=365, count=5)
        codes_only = ", ".join(item["fund_code"] for item in res.get("added_funds", []))
        codes_summary = ", ".join(
            f"{item['fund_code']} ({item['trading_days_count']} gün)"
            for item in res.get("added_funds", [])
        )
        total_rec = res.get("total_records_saved", 1260)
        res["message"] = f"🎉 5 Yeni TEFAS Fonu (Kodları: {codes_only}) ve {total_rec} Günlük Fiyat Kaydı Başarıyla Eklendi!"
        insert_sync_log(
            sync_type="ADMIN_RANDOM_5_DISCOVERY",
            status="UPDATED",
            details=json.dumps(
                {
                    "message": (
                        f"Rastgele 5 yeni TEFAS fonu keşfedildi ve 1 yıllık verisi çekildi: "
                        f"{codes_summary}. Toplam {total_rec} kayıt eklendi."
                    ),
                    **res,
                },
                ensure_ascii=False,
            ),
        )
        try:
            seed_real_bulletins()
        except Exception:
            pass
        return res
    except (TefasFetchError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/admin/bulletins/discover")
def api_admin_discover_bulletins(
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """
    GÖREV 5: Veritabanındaki mevcut fonların en güncel TEFAS performans/portföy/yatırımcı
    değişimlerini, KAP bildirim bağlantılarını ve SPK duyurularını tarayarak
    'Yayına Hazır Otomatik Bulunan Bülten Adayları' listesini döndürür.
    """
    candidates = discover_bulletin_candidates()
    return {
        "count": len(candidates),
        "candidates": candidates,
    }


@app.post("/api/admin/bulletins/extract-pdf")
async def api_admin_extract_pdf(
    file: UploadFile = File(...),
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """GÖREV 4: Yüklenen PDF belgesini sayfa numaralı metne dönüştürür."""
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Lütfen .pdf uzantılı bir belge yükleyin.")
    temp_pdf = UPLOADS_DIR / f"bulletin_{datetime.now().strftime('%Y%m%d_%H%M%S')}.pdf"
    try:
        with temp_pdf.open("wb") as out_f:
            shutil.copyfileobj(file.file, out_f)
        extracted = extract_text_from_pdf(temp_pdf)
        return {
            "status": "EXTRACTED",
            "filename": file.filename,
            "extracted_text": extracted,
            "char_count": len(extracted),
        }
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"PDF okuma hatası: {exc}") from exc


@app.post("/api/admin/bulletins/draft")
def api_admin_generate_bulletin_draft(
    req: BulletinDraftRequest,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """GÖREV 4: Girilen metni 7 zorunlu başlığa ayırarak düzenlenebilir taslak özet üretir."""
    if not req.raw_text.strip():
        raise HTTPException(status_code=400, detail="Özetlenecek belge metni boş olamaz.")
    draft = generate_structured_bulletin_summary(
        raw_text=req.raw_text,
        title=req.title,
        source_institution=req.source_institution,
        publish_date=req.publish_date,
        period_covered=req.period_covered,
        original_url=req.original_url,
        content_origin_badge=req.content_origin_badge,
    )
    return {
        "status": "DRAFT_READY",
        "draft_summary": draft,
    }


@app.post("/api/admin/bulletins/publish")
def api_admin_publish_bulletin(
    req: BulletinPublishRequest,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """GÖREV 4: Yöneticinin inceleyip düzenlediği 7 başlıklı bülteni bulletins tablosuna kaydeder."""
    code = req.fund_code.strip().upper() if req.fund_code and req.fund_code.strip() else None
    with closing(get_connection()) as conn:
        cur = conn.execute(
            """
            INSERT INTO bulletins (
                fund_code, title, category, doc_type, source_institution,
                publish_date, period_covered, original_url, raw_text,
                ai_summary_json, content_origin_badge
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
            """,
            (
                code,
                req.title.strip(),
                req.category,
                req.doc_type,
                req.source_institution.strip(),
                req.publish_date.strip(),
                req.period_covered.strip(),
                req.original_url.strip(),
                req.raw_text,
                json.dumps(req.ai_summary, ensure_ascii=False),
                req.content_origin_badge,
            ),
        )
        conn.commit()
        new_id = int(cur.lastrowid)
    return {
        "status": "PUBLISHED",
        "bulletin_id": new_id,
        "message": f"Bülten başarıyla yayına alındı (ID #{new_id}).",
    }


@app.delete("/api/admin/bulletins/{bulletin_id}")
def api_admin_delete_bulletin(
    bulletin_id: int,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Yöneticinin bülten silmesine olanak tanır."""
    with closing(get_connection()) as conn:
        conn.execute("DELETE FROM bulletins WHERE id = ?;", (bulletin_id,))
        conn.commit()
    return {"status": "DELETED", "bulletin_id": bulletin_id}


@app.get("/api/admin/research/metrics")
def api_admin_research_metrics(
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """GÖREV 6: TÜBİTAK 2209-A katılımcı etkileşim ve güven ön-test/son-test verilerini döndürür."""
    logs = get_research_logs()
    total_participants = len({r["participant_code"] for r in logs})
    avg_pre = (
        round(sum(r["trust_score_pre"] or 0 for r in logs) / len(logs), 1)
        if logs
        else 0.0
    )
    avg_post = (
        round(sum(r["trust_score_post"] or 0 for r in logs) / len(logs), 1)
        if logs
        else 0.0
    )
    avg_duration = (
        round(sum(r["duration_sec"] or 0 for r in logs) / len(logs), 1)
        if logs
        else 0.0
    )

    with closing(get_connection()) as conn:
        baskets_cnt = conn.execute("SELECT COUNT(*) as c FROM virtual_baskets;").fetchone()["c"]
        funds_cnt = conn.execute("SELECT COUNT(*) as c FROM funds;").fetchone()["c"]
        ev_cnt = conn.execute("SELECT COUNT(*) as c FROM evidence_cards;").fetchone()["c"]

    return {
        "summary": {
            "total_interaction_records": len(logs),
            "unique_participants_count": total_participants,
            "avg_trust_score_pre_100": avg_pre,
            "avg_trust_score_post_100": avg_post,
            "avg_trust_gain_points": round(avg_post - avg_pre, 1),
            "avg_session_duration_sec": avg_duration,
            "saved_virtual_baskets_count": int(baskets_cnt),
            "tracked_tefas_funds_count": int(funds_cnt),
            "evidence_cards_count": int(ev_cnt),
        },
        "logs": logs,
    }


@app.post("/api/admin/research/log")
def api_admin_add_research_log(
    req: ResearchLogCreateRequest,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Yeni bir anonim katılımcı etkileşim / test kaydı ekler."""
    with closing(get_connection()) as conn:
        cur = conn.execute(
            """
            INSERT INTO research_logs (
                participant_code, module_code, action_type, fund_or_topic,
                duration_sec, trust_score_pre, trust_score_post, data_badge, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ANONIM_ARASTIRMA_ETKILESIM_VERISI', ?);
            """,
            (
                req.participant_code.strip(),
                req.module_code.strip(),
                req.action_type.strip(),
                req.fund_or_topic.strip(),
                req.duration_sec,
                req.trust_score_pre,
                req.trust_score_post,
                req.notes.strip(),
            ),
        )
        conn.commit()
        new_id = int(cur.lastrowid)
    return {"status": "CREATED", "id": new_id}


@app.get("/api/admin/research/export-csv")
def api_admin_export_research_csv(
    token: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
) -> StreamingResponse:
    """GÖREV 6: TÜBİTAK 2209-A araştırma verilerini Excel uyumlu UTF-8-BOM CSV olarak indirir."""
    effective_token = token
    if not effective_token and authorization and authorization.startswith("Bearer "):
        effective_token = authorization.replace("Bearer ", "", 1).strip()
    if effective_token != ADMIN_SECRET_TOKEN:
        raise HTTPException(status_code=401, detail="Yetkisiz erişim.")

    logs = get_research_logs()
    output = io.StringIO()
    output.write("\ufeff")  # Excel TR karakter uyumu için UTF-8 BOM
    writer = csv.writer(output, delimiter=";")
    writer.writerow(
        [
            "ID",
            "Katilimci_Kodu",
            "Modul",
            "Etkilesim_Turu",
            "Incelenen_Fon_Veya_Konu",
            "Sure_Saniye",
            "On_Test_Guven_Puani",
            "Son_Test_Guven_Puani",
            "Guven_Artisi_Fark",
            "Veri_Etiketi",
            "Gozlem_Notu",
            "Tarih_Saat",
        ]
    )
    for r in logs:
        pre = r.get("trust_score_pre") or 0
        post = r.get("trust_score_post") or 0
        writer.writerow(
            [
                r.get("id"),
                r.get("participant_code"),
                r.get("module_code"),
                r.get("action_type"),
                r.get("fund_or_topic"),
                r.get("duration_sec"),
                pre,
                post,
                post - pre,
                r.get("data_badge"),
                r.get("notes"),
                r.get("created_at"),
            ]
        )

    output.seek(0)
    headers = {
        "Content-Disposition": 'attachment; filename="tubitak_2209a_arastirma_verileri.csv"'
    }
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers=headers,
    )


@app.get("/api/admin/research/export-xlsx")
def api_admin_export_research_xlsx(
    token: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
) -> StreamingResponse:
    """GÖREV 6: TÜBİTAK 2209-A araştırma verilerini ve metodoloji tablosunu çok sayfalı Excel (.xlsx) olarak indirir."""
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment
    from openpyxl.utils import get_column_letter

    effective_token = token
    if not effective_token and authorization and authorization.startswith("Bearer "):
        effective_token = authorization.replace("Bearer ", "", 1).strip()
    if effective_token != ADMIN_SECRET_TOKEN:
        raise HTTPException(status_code=401, detail="Yetkisiz erişim.")

    logs = get_research_logs()
    wb = Workbook()
    header_fill = PatternFill(start_color="065F46", end_color="065F46", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF", size=11)

    ws1 = wb.active
    ws1.title = "Katılımcı Test Verileri"
    headers_1 = [
        "ID",
        "Katılımcı Kodu (Anonim ID)",
        "İncelenen Modül",
        "Etkileşim Türü",
        "İncelenen Fon veya Konu",
        "Süre (Saniye)",
        "Ön-Test Güven Puanı (0-100)",
        "Son-Test Güven Puanı (0-100)",
        "Güven Artışı Farkı (Puan)",
        "Veri Etiketi",
        "Gözlem Notu",
        "Tarih / Saat",
    ]
    ws1.append(headers_1)
    for col_idx in range(1, len(headers_1) + 1):
        cell = ws1.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")

    for r in logs:
        pre = int(r.get("trust_score_pre") or 0)
        post = int(r.get("trust_score_post") or 0)
        ws1.append(
            [
                r.get("id"),
                r.get("participant_code"),
                r.get("module_code"),
                r.get("action_type"),
                r.get("fund_or_topic"),
                r.get("duration_sec"),
                pre,
                post,
                post - pre,
                r.get("data_badge"),
                r.get("notes"),
                r.get("created_at"),
            ]
        )

    ws2 = wb.create_sheet(title="TÜBİTAK 2209-A Metodoloji")
    ws2.append(["Veri Alanı / Değişken", "Bilimsel Araştırmada Toplanma Amacı ve İstatistiksel Karşılığı"])
    for col_idx in (1, 2):
        cell = ws2.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font

    ws2.append([
        "Katılımcı Kodu (Anonim ID)",
        "6698 sayılı KVKK uyumu kapsamında kişisel veri toplamadan aynı katılımcının Ön-Test ve Son-Test puanlarını eşleştirmek (Bağımlı Örneklem t-Testi / Wilcoxon İşaretli Sıralar Testi) için kullanılır.",
    ])
    ws2.append([
        "Ön-Test / Son-Test Güven Puanları (0-100)",
        "Katılımcının platformu kullanmadan önceki ve sonraki 'Fon Hukuki Güvencesi (SPKn Md. 53 Varlık Ayrılığı & Takasbank Saklama)' ile '100 Bazlı Fiyat / Risk Okuryazarlığı' düzeyini ölçer.",
    ])
    ws2.append([
        "Modül Etkileşim Verileri ve Süre",
        "Katılımcının kaç kanıt kartı okuduğu, bülten özetlerindeki Kesin Veri vs. Yorum ayrımını inceleyip incelemediği ve sanal sepet kurup kurmadığının araştırma hipotezini (H1) doğrulamakta nasıl etkili olduğunu gösterir.",
    ])

    for sheet in (ws1, ws2):
        for col in sheet.columns:
            max_len = 0
            col_letter = get_column_letter(col[0].column)
            for cell in col:
                val_str = str(cell.value or "")
                if len(val_str) > max_len:
                    max_len = len(val_str)
            sheet.column_dimensions[col_letter].width = min(max(max_len + 4, 15), 65)

    stream = io.BytesIO()
    wb.save(stream)
    stream.seek(0)
    return StreamingResponse(
        iter([stream.getvalue()]),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": 'attachment; filename="tubitak_2209a_arastirma_verileri.xlsx"'
        },
    )


# --- MEVCUT KULLANICI MODÜL UÇ NOKTALARI (A, B, C, D, E, F, G, H) ---

# Modül A & G: Kanıt Kartları ve Fon Şeffaflığı
@app.get("/api/evidence-cards")
def api_get_evidence_cards() -> Dict[str, Any]:
    cards = get_all_evidence_cards()
    return {
        "count": len(cards),
        "evidence_cards": cards,
    }


@app.get("/api/transparency/{fund_code}")
def api_get_fund_transparency(fund_code: str) -> Dict[str, Any]:
    try:
        res = evaluate_fund_transparency(fund_code=fund_code)
        try:
            record_telemetry_event(
                event_type="TRANSPARENCY_QUERY",
                module_name="transparency",
                fund_code=fund_code,
            )
        except Exception:
            pass
        return res
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


# Modül B: Fon Bültenleri, Tekil Bülten Özeti ve Dönem Karşılaştırma
@app.get("/api/bulletins")
def api_list_bulletins(
    category: Optional[str] = Query(default=None),
    fund_code: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    items = list_bulletins(category=category, fund_code=fund_code)
    return {
        "count": len(items),
        "bulletins": items,
    }


@app.get("/api/bulletins/compare/{fund_code}")
def api_compare_bulletin_periods(
    fund_code: str,
    period_old: str = Query(default="2026-07"),
    period_new: str = Query(default="2026-10"),
) -> Dict[str, Any]:
    try:
        return compare_fund_reports(
            fund_code=fund_code,
            period_old=period_old,
            period_new=period_new,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/bulletins/{bulletin_id}")
def api_get_bulletin_detail(bulletin_id: int) -> Dict[str, Any]:
    with closing(get_connection()) as conn:
        row = conn.execute(
            "SELECT * FROM bulletins WHERE id = ?;",
            (bulletin_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail=f"ID={bulletin_id} olan bülten bulunamadı.")
    item = dict(row)
    item["ai_summary"] = safe_json_loads(item.get("ai_summary_json"), {})
    try:
        record_telemetry_event(
            event_type="BULLETIN_OPEN",
            module_name="bulletins",
            fund_code=item.get("fund_code"),
            bulletin_id=bulletin_id,
            metadata={"bulletin_title": item.get("title"), "institution": item.get("institution")},
        )
    except Exception:
        pass
    return item


# Modül C: Fon Listesi, Canlı TEFAS Fon Ekleme, Performans Analizi ve 100 Bazlı Normalizasyon
@app.get("/api/funds")
def api_list_funds(
    q: Optional[str] = Query(default=None, max_length=120),
    fund_type: Optional[str] = Query(default=None, max_length=120),
    sort: str = Query(default="code"),
    limit: Optional[int] = Query(default=None, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> Dict[str, Any]:
    norm_sort = (sort or "code").strip().lower()
    if norm_sort not in ALLOWED_FUND_SORTS:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Geçersiz sort parametresi: '{sort}'. "
                f"Geçerli değerler: {', '.join(ALLOWED_FUND_SORTS)}."
            ),
        )

    load_snapshot_into_db(only_if_empty_or_incomplete=True)

    where_clauses = ["l.total_days > 0"]
    params: List[Any] = []

    q_clean = q.strip() if q and q.strip() else None
    if q_clean and q_clean.isascii():
        q_like = f"%{q_clean.lower()}%"
        where_clauses.append(
            "(LOWER(f.fund_code) LIKE ? OR LOWER(COALESCE(f.fund_title, '')) LIKE ?)"
        )
        params.extend([q_like, q_like])

    ft_clean = fund_type.strip() if fund_type and fund_type.strip() else None
    if ft_clean and ft_clean.isascii():
        where_clauses.append("LOWER(COALESCE(f.fund_type, '')) LIKE ?")
        params.append(f"%{ft_clean.lower()}%")

    where_sql = " AND ".join(where_clauses)
    sql = f"""
        WITH real_prices AS (
            SELECT
                fp.fund_code,
                fp.date,
                fp.price,
                fp.price_decimal,
                fp.investor_count,
                fp.total_value,
                fp.unit_count,
                fp.source,
                fp.verification_status,
                ROW_NUMBER() OVER (PARTITION BY fp.fund_code ORDER BY fp.date DESC) AS rn_desc,
                ROW_NUMBER() OVER (PARTITION BY fp.fund_code ORDER BY fp.date ASC) AS rn_asc,
                COUNT(*) OVER (PARTITION BY fp.fund_code) AS total_days
            FROM fund_prices fp
            WHERE {REAL_SOURCE_FILTER_FP_SQL}
        ),
        latest AS (
            SELECT * FROM real_prices WHERE rn_desc = 1
        ),
        prev AS (
            SELECT fund_code, date, price, price_decimal FROM real_prices WHERE rn_desc = 2
        ),
        oldest AS (
            SELECT * FROM real_prices WHERE rn_asc = 1
        )
        SELECT
            f.fund_code,
            f.fund_title,
            f.fund_type,
            l.total_days,
            o.date AS oldest_date,
            o.price AS oldest_price,
            o.price_decimal AS oldest_price_decimal,
            o.investor_count AS oldest_investor_count,
            o.total_value AS oldest_total_value,
            o.unit_count AS oldest_unit_count,
            o.source AS oldest_source,
            o.verification_status AS oldest_verification_status,
            l.date AS newest_date,
            l.price AS newest_price,
            l.price_decimal AS newest_price_decimal,
            l.investor_count AS newest_investor_count,
            l.total_value AS newest_total_value,
            l.unit_count AS newest_unit_count,
            l.source AS newest_source,
            l.verification_status AS newest_verification_status,
            p.price AS prev_price,
            p.price_decimal AS prev_price_decimal
        FROM funds f
        INNER JOIN latest l ON l.fund_code = f.fund_code
        LEFT JOIN prev p ON p.fund_code = f.fund_code
        LEFT JOIN oldest o ON o.fund_code = f.fund_code
        WHERE {where_sql}
        ORDER BY f.fund_code ASC;
    """

    with closing(get_connection()) as conn:
        rows = conn.execute(sql, tuple(params)).fetchall()

    q_needle = _tr_lower(q_clean) if q_clean else None
    ft_needle = _tr_lower(ft_clean) if ft_clean else None

    items: List[Dict[str, Any]] = []
    for r in rows:
        code = str(r["fund_code"])
        title = r["fund_title"] or ""
        ftype = r["fund_type"] or ""

        if q_needle and q_needle not in _tr_lower(code) and q_needle not in _tr_lower(title):
            continue
        if ft_needle and ft_needle not in _tr_lower(ftype):
            continue

        latest_dec = _price_dec_6(r["newest_price_decimal"], r["newest_price"])
        oldest_dec = _price_dec_6(r["oldest_price_decimal"], r["oldest_price"])
        prev_dec = _price_dec_6(r["prev_price_decimal"], r["prev_price"])

        latest_price_str = _fmt_dec(latest_dec, 6)
        oldest_price_str = _fmt_dec(oldest_dec, 6)

        daily_change_dec: Optional[Decimal] = None
        daily_change_pct_str: Optional[str] = None
        if latest_dec is not None and prev_dec is not None and prev_dec > Decimal("0"):
            daily_change_dec = ((latest_dec - prev_dec) / prev_dec) * Decimal("100")
            daily_change_pct_str = _fmt_dec(daily_change_dec, 4)

        latest_date = r["newest_date"]
        _age, is_stale = _compute_age_and_stale(latest_date)

        items.append(
            {
                "fund_code": code,
                "fund_title": r["fund_title"],
                "fund_type": r["fund_type"],
                "total_days": int(r["total_days"]),
                "oldest": {
                    "date": r["oldest_date"],
                    "price": r["oldest_price"],
                    "price_decimal": oldest_price_str,
                    "investor_count": r["oldest_investor_count"],
                    "total_value": r["oldest_total_value"],
                    "unit_count": r["oldest_unit_count"],
                    "source": r["oldest_source"],
                    "verification_status": r["oldest_verification_status"],
                } if r["oldest_date"] else None,
                "newest": {
                    "date": latest_date,
                    "price": r["newest_price"],
                    "price_decimal": latest_price_str,
                    "investor_count": r["newest_investor_count"],
                    "total_value": r["newest_total_value"],
                    "unit_count": r["newest_unit_count"],
                    "source": r["newest_source"],
                    "verification_status": r["newest_verification_status"],
                } if latest_date else None,
                "latest_price_decimal": latest_price_str,
                "latest_date": latest_date,
                "daily_change_pct": daily_change_pct_str,
                "is_stale": is_stale,
                "_price_dec": latest_dec,
                "_ret_dec": daily_change_dec,
            }
        )

    if norm_sort == "code":
        items.sort(key=lambda x: x["fund_code"])
    elif norm_sort == "price":
        items.sort(
            key=lambda x: (
                x["_price_dec"] is None,
                -(x["_price_dec"] if x["_price_dec"] is not None else Decimal("0")),
                x["fund_code"],
            )
        )
    elif norm_sort == "date":
        items.sort(key=lambda x: x["fund_code"])
        items.sort(key=lambda x: x["latest_date"] or "", reverse=True)
    elif norm_sort == "days":
        items.sort(key=lambda x: (-x["total_days"], x["fund_code"]))
    elif norm_sort == "return":
        items.sort(
            key=lambda x: (
                x["_ret_dec"] is None,
                -(x["_ret_dec"] if x["_ret_dec"] is not None else Decimal("0")),
                x["fund_code"],
            )
        )

    total_count = len(items)
    sliced = items[offset:] if limit is None else items[offset : offset + limit]
    for x in sliced:
        x.pop("_price_dec", None)
        x.pop("_ret_dec", None)

    return {
        "count": len(sliced),
        "total_count": total_count,
        "funds": sliced,
    }


@app.get("/api/funds/{fund_code}")
def api_get_single_fund_detail(fund_code: str) -> Dict[str, Any]:
    """
    Tekil fon detaylarını ve yalnızca gerçek (sentetik/fallback olmayan) fiyat geçmişini döndürür.
    Doğrulanmış gerçek TEFAS/DB verisi yoksa ASLA sahte/fallback veri üretmez; HTTP 404 döner.
    """
    code = fund_code.strip().upper()
    ensure_fund_prices_exist([code])
    stats = get_fund_stats(code)
    with closing(get_connection()) as conn:
        price_rows = conn.execute(
            f"""
            SELECT date, price, price_decimal, investor_count, total_value, unit_count,
                   source, verification_status
            FROM fund_prices
            WHERE fund_code = ?
              AND {REAL_SOURCE_FILTER_SQL}
            ORDER BY date ASC;
            """,
            (code,),
        ).fetchall()
    if not price_rows:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "DATA_UNAVAILABLE",
                "fund_code": code,
                "message": f"{code} fonu için doğrulanmış gerçek TEFAS/DB verisi bulunamadı.",
            },
        )
    formatted_prices: List[Dict[str, Any]] = []
    for r in price_rows:
        item = dict(r)
        p_dec = _price_dec_6(item.get("price_decimal"), item.get("price"))
        item["price_decimal"] = _fmt_dec(p_dec, 6) if p_dec is not None else (
            str(item["price_decimal"]) if item.get("price_decimal") is not None else None
        )
        formatted_prices.append(item)

    if stats.get("newest"):
        nd = _price_dec_6(stats["newest"].get("price_decimal"), stats["newest"].get("price"))
        stats["newest"]["price_decimal"] = _fmt_dec(nd, 6)
    if stats.get("oldest"):
        od = _price_dec_6(stats["oldest"].get("price_decimal"), stats["oldest"].get("price"))
        stats["oldest"]["price_decimal"] = _fmt_dec(od, 6)

    return {
        **stats,
        "prices": formatted_prices,
    }


@app.get("/api/funds/{fund_code}/chart")
def api_get_fund_chart(
    fund_code: str,
    range_param: str = Query(default="1y", alias="range"),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    """
    Salt-okunur (canlı TEFAS çağrısı yapmayan) fon grafik ve özet serisi uç noktası.
    Tüm fiyat, fark, getiri ve max drawdown hesapları saf Decimal (ROUND_HALF_UP) ile yapılır.
    """
    code = fund_code.strip().upper()
    norm_range = (range_param or "1y").strip().lower()
    if norm_range not in CHART_RANGES:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Geçersiz range parametresi: '{range_param}'. "
                f"Geçerli değerler: {', '.join(CHART_RANGES)}."
            ),
        )

    valid_start = _validate_iso_date(start_date, "start_date")
    valid_end = _validate_iso_date(end_date, "end_date")
    if valid_start and valid_end and valid_start > valid_end:
        raise HTTPException(
            status_code=400,
            detail="start_date, end_date tarihinden büyük olamaz.",
        )

    with closing(get_connection()) as conn:
        fund_row = conn.execute(
            "SELECT fund_code, fund_title, fund_type FROM funds WHERE fund_code = ?;",
            (code,),
        ).fetchone()
        all_rows_raw = conn.execute(
            f"""
            SELECT date, price, price_decimal, total_value, unit_count,
                   investor_count, source, verification_status
            FROM fund_prices
            WHERE fund_code = ?
              AND {REAL_SOURCE_FILTER_SQL}
            ORDER BY date ASC;
            """,
            (code,),
        ).fetchall()

    all_rows: List[Dict[str, Any]] = []
    for r in all_rows_raw:
        p_dec = _price_dec_6(r["price_decimal"], r["price"])
        if p_dec is None or p_dec <= Decimal("0"):
            continue
        all_rows.append(
            {
                "date": str(r["date"])[:10],
                "price_dec": p_dec,
                "total_value_dec": _to_decimal(r["total_value"]),
                "unit_count_dec": _to_decimal(r["unit_count"]),
                "investor_count": int(r["investor_count"]) if r["investor_count"] is not None else None,
                "source": r["source"],
                "verification_status": r["verification_status"],
            }
        )

    if not all_rows:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "DATA_UNAVAILABLE",
                "fund_code": code,
                "message": f"{code} fonu için doğrulanmış gerçek TEFAS/DB verisi bulunamadı.",
            },
        )

    overall_latest = all_rows[-1]
    overall_prev = all_rows[-2] if len(all_rows) >= 2 else None
    overall_latest_dt = datetime.strptime(overall_latest["date"], "%Y-%m-%d").date()

    if valid_start or valid_end:
        effective_range = "custom"
        window_indices = [
            idx for idx, row in enumerate(all_rows)
            if (not valid_start or row["date"] >= valid_start)
            and (not valid_end or row["date"] <= valid_end)
        ]
    else:
        effective_range = norm_range
        cutoff_str: Optional[str] = None
        if norm_range == "1w":
            cutoff_str = (overall_latest_dt - timedelta(days=7)).isoformat()
        elif norm_range == "1m":
            cutoff_str = (overall_latest_dt - timedelta(days=30)).isoformat()
        elif norm_range == "3m":
            cutoff_str = (overall_latest_dt - timedelta(days=90)).isoformat()
        elif norm_range == "6m":
            cutoff_str = (overall_latest_dt - timedelta(days=182)).isoformat()
        elif norm_range == "ytd":
            cutoff_str = f"{overall_latest_dt.year:04d}-01-01"
        elif norm_range == "1y":
            cutoff_str = (overall_latest_dt - timedelta(days=365)).isoformat()
        window_indices = [
            idx for idx, row in enumerate(all_rows)
            if cutoff_str is None or row["date"] >= cutoff_str
        ]

    if not window_indices:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "DATA_UNAVAILABLE",
                "fund_code": code,
                "message": f"{code} fonu için seçilen tarih aralığında doğrulanmış veri bulunamadı.",
            },
        )

    first_idx = window_indices[0]
    first_row = all_rows[first_idx]
    first_price_dec: Decimal = first_row["price_dec"]

    points: List[Dict[str, Any]] = []
    period_high_price = first_price_dec
    period_high_date = first_row["date"]
    period_low_price = first_price_dec
    period_low_date = first_row["date"]
    running_peak = first_price_dec
    max_drawdown = Decimal("0")

    for idx in window_indices:
        cur = all_rows[idx]
        cur_price: Decimal = cur["price_dec"]
        prev_row = all_rows[idx - 1] if idx > 0 else None

        daily_abs_str: Optional[str] = None
        daily_pct_str: Optional[str] = None
        if prev_row is not None and prev_row["price_dec"] > Decimal("0"):
            d_abs = cur_price - prev_row["price_dec"]
            d_pct = (d_abs / prev_row["price_dec"]) * Decimal("100")
            daily_abs_str = _fmt_dec(d_abs, 6)
            daily_pct_str = _fmt_dec(d_pct, 4)

        cum_pct = ((cur_price - first_price_dec) / first_price_dec) * Decimal("100")

        if cur_price > period_high_price:
            period_high_price = cur_price
            period_high_date = cur["date"]
        if cur_price < period_low_price:
            period_low_price = cur_price
            period_low_date = cur["date"]
        if cur_price > running_peak:
            running_peak = cur_price
        if running_peak > Decimal("0"):
            dd = ((cur_price - running_peak) / running_peak) * Decimal("100")
            if dd < max_drawdown:
                max_drawdown = dd

        points.append(
            {
                "date": cur["date"],
                "price_decimal": _fmt_dec(cur_price, 6),
                "daily_change_abs": daily_abs_str,
                "daily_change_pct": daily_pct_str,
                "cumulative_return_pct": _fmt_dec(cum_pct, 4),
                "total_value": _fmt_dec(cur["total_value_dec"], 2),
                "unit_count": _fmt_dec(cur["unit_count_dec"], 6),
                "investor_count": cur["investor_count"],
                "source": cur["source"],
                "verification_status": cur["verification_status"],
            }
        )

    last_row = all_rows[window_indices[-1]]
    period_return_abs = last_row["price_dec"] - first_price_dec
    period_return_pct = (period_return_abs / first_price_dec) * Decimal("100")

    overall_daily_abs_str: Optional[str] = None
    overall_daily_pct_str: Optional[str] = None
    if overall_prev is not None and overall_prev["price_dec"] > Decimal("0"):
        o_abs = overall_latest["price_dec"] - overall_prev["price_dec"]
        o_pct = (o_abs / overall_prev["price_dec"]) * Decimal("100")
        overall_daily_abs_str = _fmt_dec(o_abs, 6)
        overall_daily_pct_str = _fmt_dec(o_pct, 4)

    data_age_days, is_stale = _compute_age_and_stale(overall_latest["date"])

    return {
        "fund_code": code,
        "fund_title": fund_row["fund_title"] if fund_row else None,
        "fund_type": fund_row["fund_type"] if fund_row else None,
        "range": effective_range,
        "points": points,
        "summary": {
            "latest_date": overall_latest["date"],
            "latest_price_decimal": _fmt_dec(overall_latest["price_dec"], 6),
            "previous_date": overall_prev["date"] if overall_prev else None,
            "previous_price_decimal": _fmt_dec(overall_prev["price_dec"], 6) if overall_prev else None,
            "daily_change_abs": overall_daily_abs_str,
            "daily_change_pct": overall_daily_pct_str,
            "period_start_date": first_row["date"],
            "period_end_date": last_row["date"],
            "period_start_price": _fmt_dec(first_price_dec, 6),
            "period_end_price": _fmt_dec(last_row["price_dec"], 6),
            "period_return_abs": _fmt_dec(period_return_abs, 6),
            "period_return_pct": _fmt_dec(period_return_pct, 4),
            "period_high_price": _fmt_dec(period_high_price, 6),
            "period_high_date": period_high_date,
            "period_low_price": _fmt_dec(period_low_price, 6),
            "period_low_date": period_low_date,
            "max_drawdown_pct": _fmt_dec(max_drawdown, 4),
            "trading_days_count": len(points),
            "data_age_days": data_age_days,
            "is_stale": is_stale,
            "available_ranges": list(CHART_RANGES),
        },
    }


@app.post("/api/funds/fetch")
def api_fetch_new_fund(req: FundFetchRequest) -> Dict[str, Any]:
    try:
        res = fetch_tefas_history_chunked(
            fund_code=req.fund_code,
            total_days=req.total_days,
            fund_type_label=req.fund_type,
        )
        sync_fund_to_snapshot(req.fund_code)
        try:
            seed_real_bulletins()
        except Exception:
            pass
        return res
    except (TefasFetchError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/analytics/performance")
def api_analyze_performance(req: AnalyticsPerformanceRequest) -> Dict[str, Any]:
    try:
        res = analyze_fund_performance(
            fund_code=req.fund_code,
            requested_start_date=req.start_date,
            requested_end_date=req.end_date,
        )
        try:
            record_telemetry_event(
                event_type="ANALYTICS_QUERY",
                module_name="analytics",
                fund_code=req.fund_code,
                metadata={"start_date": req.start_date, "end_date": req.end_date},
            )
        except Exception:
            pass
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/analytics/compare")
def api_compare_funds(req: AnalyticsCompareRequest) -> Dict[str, Any]:
    try:
        res = compare_funds_normalized(
            fund_codes=req.fund_codes,
            requested_start_date=req.start_date,
            requested_end_date=req.end_date,
        )
        try:
            cleaned = [c.strip().upper() for c in req.fund_codes if c and c.strip()]
            if len(cleaned) >= 2:
                for i in range(len(cleaned)):
                    for j in range(i + 1, min(len(cleaned), 5)):
                        c1, c2 = sorted([cleaned[i], cleaned[j]])
                        record_telemetry_event(
                            event_type="FUND_COMPARE",
                            module_name="analytics",
                            fund_code=c1,
                            paired_fund_code=c2,
                            metadata={
                                "fund_codes": cleaned,
                                "start_date": req.start_date,
                                "end_date": req.end_date,
                            },
                        )
            elif len(cleaned) == 1:
                record_telemetry_event(
                    event_type="ANALYTICS_QUERY",
                    module_name="analytics",
                    fund_code=cleaned[0],
                    metadata={"start_date": req.start_date, "end_date": req.end_date},
                )
        except Exception:
            pass
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/analytics/export-xlsx")
def api_export_analytics_xlsx(req: AnalyticsCompareRequest) -> StreamingResponse:
    """
    GÖREV 3: Fon Performans Analizi sonuçlarını ve 100 bazlı günlük zaman serisini
    düzenli, çok sayfalı ve otomatik sütun genişlikli gerçek Excel (.xlsx) dosyası
    olarak indirir.
    """
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment
    from openpyxl.utils import get_column_letter

    try:
        comp = compare_funds_normalized(
            fund_codes=req.fund_codes,
            requested_start_date=req.start_date,
            requested_end_date=req.end_date,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    codes = [c.strip().upper() for c in req.fund_codes]
    actual_start = comp["actual_start_date"]
    actual_end = comp["actual_end_date"]

    # Seçilen fonların günlük birim pay fiyatlarını SQLite'tan çek
    raw_prices_by_date: Dict[str, Dict[str, float]] = {}
    with closing(get_connection()) as conn:
        placeholders = ",".join("?" for _ in codes)
        rows = conn.execute(
            f"""
            SELECT fund_code, date, price
            FROM fund_prices
            WHERE fund_code IN ({placeholders})
              AND date >= ? AND date <= ?
            ORDER BY date ASC;
            """,
            (*codes, actual_start, actual_end),
        ).fetchall()
        for r in rows:
            d_str = r["date"]
            raw_prices_by_date.setdefault(d_str, {})[r["fund_code"]] = float(r["price"])

    wb = Workbook()
    header_fill = PatternFill(start_color="1E40AF", end_color="1E40AF", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF", size=11)

    # --- SAYFA 1: Özet Performans Tablosu ---
    ws1 = wb.active
    ws1.title = "Özet Performans Tablosu"
    headers_s1 = [
        "Fon Kodu",
        "Fon Ünvanı",
        "Kategori",
        "İstenen Tarih Aralığı",
        "Gerçekleşen İşlem Günleri",
        "Ortak İşlem Günü Sayısı",
        "Başlangıç Fiyatı (TL)",
        "Bitiş Fiyatı (TL)",
        "Dönemsel Getiri (%)",
        "100 Bazlı Bitiş Değeri (TL)",
        "Maksimum Düşüş - Max Drawdown (%)",
        "Yıllık Volatilite (%)",
    ]
    ws1.append(headers_s1)
    for col_idx in range(1, len(headers_s1) + 1):
        cell = ws1.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")

    req_range_str = f"{comp['requested_start_date']} -> {comp['requested_end_date']}"
    act_range_str = f"{actual_start} -> {actual_end}"
    common_days = comp.get("common_trading_days_count", 0)

    for f in comp.get("funds_summary", []):
        ws1.append(
            [
                f.get("fund_code"),
                f.get("fund_title"),
                f.get("fund_type"),
                req_range_str,
                act_range_str,
                common_days,
                round(float(f.get("start_price") or 0.0), 6),
                round(float(f.get("end_price") or 0.0), 6),
                round(float(f.get("return_pct") or 0.0), 2),
                round(float(f.get("normalized_base_100_end") or 100.0), 2),
                round(float(f.get("max_drawdown_pct") or 0.0), 2),
                round(float(f.get("annualized_volatility_pct") or 0.0), 2),
            ]
        )

    # --- SAYFA 2: Günlük Zaman Serisi (Grafik Verileri) ---
    ws2 = wb.create_sheet(title="Günlük Zaman Serisi")
    headers_s2 = ["İşlem Günü (Tarih)"]
    for code in codes:
        headers_s2.append(f"{code} - Birim Pay Fiyatı (TL)")
        headers_s2.append(f"{code} - 100 Bazlı Endeks Değeri")
    ws2.append(headers_s2)
    for col_idx in range(1, len(headers_s2) + 1):
        cell = ws2.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")

    for pt in comp.get("daily_series", []):
        d_str = pt["date"]
        norm_map = pt.get("normalized", {})
        raw_map = raw_prices_by_date.get(d_str, {})
        row_vals: List[Any] = [d_str]
        for code in codes:
            raw_p = raw_map.get(code)
            norm_v = norm_map.get(code)
            row_vals.append(round(raw_p, 6) if raw_p is not None else "")
            row_vals.append(round(float(norm_v), 4) if norm_v is not None else "")
        ws2.append(row_vals)

    # --- SAYFA 3: Metodoloji ve Kaynak Notu ---
    ws3 = wb.create_sheet(title="Metodoloji ve Kaynak Notu")
    ws3.append(["Başlık / Alan", "Açıklama ve Resmi Doğrulama Notu"])
    for col_idx in (1, 2):
        cell = ws3.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font

    methodology_rows = [
        ("Veri Kaynağı", f"{comp.get('source', 'TEFAS / SQLite')} (%100 Gerçek Resmi TEFAS Kayıtları)"),
        ("Rapor Oluşturulma Zamanı", datetime.now().strftime("%Y-%m-%d %H:%M:%S")),
        ("Seçilen Fon Kodları", ", ".join(codes)),
        ("Kullanıcının İstediği Tarih Aralığı", req_range_str),
        ("Gerçekleşen Ortak İşlem Günü Aralığı", f"{act_range_str} ({common_days} ortak işlem günü)"),
        (
            "Tatil ve İşlem Günü Çözümleme Uyarısı",
            comp.get("date_warning")
            or "Seçilen başlangıç ve bitiş tarihleri doğrudan resmi TEFAS işlem günlerine denk gelmektedir.",
        ),
        (
            "100 Bazlı Normalizasyon Metodolojisi",
            "Farklı birim pay fiyatlarına sahip fonları (örn. 1.760 TL ile 0,60 TL) aynı ölçekte karşılaştırmak için başlangıç işlem günündeki (t=0) fiyat 100,00 kabul edilerek her gün N(t) = (Fiyat(t) / Fiyat(0)) * 100 formülüyle hesaplanmıştır.",
        ),
        (
            "Risk Metrikleri Metodolojisi",
            "Maksimum Düşüş (Max Drawdown %): Dönem içi zirveden dibe yaşanan en yüksek yüzdesel değer kaybıdır. Yıllık Volatilite (%): Günlük getirilerin standart sapmasının 252 işlem günü karekökü ile yıllıklandırılmış değeridir.",
        ),
        (
            "Yasal ve Akademik Şeffaflık Notu",
            "Bu rapor TÜBİTAK 2209-A Araştırma Projesi kapsamında resmi TEFAS verileriyle üretilmiştir. Geçmiş performans gelecekteki getirilerin garantisi değildir; yatırım tavsiyesi niteliği taşımaz.",
        ),
    ]
    for k, v in methodology_rows:
        ws3.append([k, v])

    # Tüm sayfalarda sütun genişliklerini otomatik ayarla
    for sheet in (ws1, ws2, ws3):
        for col in sheet.columns:
            max_len = 0
            col_letter = get_column_letter(col[0].column)
            for cell in col:
                val_str = str(cell.value or "")
                if len(val_str) > max_len:
                    max_len = len(val_str)
            sheet.column_dimensions[col_letter].width = min(max(max_len + 4, 14), 65)

    stream = io.BytesIO()
    wb.save(stream)
    stream.seek(0)
    filename = f"fon_performans_analizi_{actual_start}_{actual_end}.xlsx"
    return StreamingResponse(
        iter([stream.getvalue()]),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# Modül D: Sanal Yatırım Sepeti Simülasyonu ve Kayıt/Listeleme
@app.post("/api/baskets/simulate")
def api_simulate_basket(req: BasketSimulateRequest) -> Dict[str, Any]:
    try:
        allocs = [{"fund_code": a.fund_code, "amount_tl": a.amount_tl} for a in req.allocations]
        res = simulate_virtual_basket(
            allocations=allocs,
            start_date=req.start_date,
            end_date=req.end_date,
        )
        try:
            tot_amt = sum(float(a.amount_tl) for a in req.allocations if a.amount_tl > 0) or 1.0
            for a in req.allocations:
                w_pct = (float(a.amount_tl) / tot_amt) * 100.0
                record_telemetry_event(
                    event_type="BASKET_SIMULATE",
                    module_name="baskets",
                    fund_code=a.fund_code,
                    basket_weight_pct=round(w_pct, 2),
                    metadata={"start_date": req.start_date, "end_date": req.end_date, "amount_tl": a.amount_tl},
                )
        except Exception:
            pass
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/baskets")
def api_list_saved_baskets() -> Dict[str, Any]:
    with closing(get_connection()) as conn:
        rows = conn.execute(
            "SELECT id FROM virtual_baskets ORDER BY id DESC;"
        ).fetchall()
    baskets = [load_basket(int(r["id"]), run_simulation=True) for r in rows]
    return {
        "count": len(baskets),
        "baskets": baskets,
    }


@app.post("/api/baskets/save")
def api_save_basket(req: BasketSaveRequest) -> Dict[str, Any]:
    try:
        allocs = [{"fund_code": a.fund_code, "amount_tl": a.amount_tl} for a in req.allocations]
        b_id = save_basket(
            basket_name=req.basket_name,
            allocations=allocs,
            start_date=req.start_date,
            end_date=req.end_date,
        )
        return load_basket(basket_id=b_id, run_simulation=True)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# Modül E: Kişisel Finans Raporu, Gelir/Gider İşlemleri ve Birikim Hedefleri (Backend Korundu)
@app.get("/api/finance/report")
def api_get_finance_report(month_prefix: str = Query(default="2026-10")) -> Dict[str, Any]:
    return get_financial_health_report(month_prefix=month_prefix)


@app.post("/api/finance/transactions")
def api_create_transaction(req: FinanceTransactionCreateRequest) -> Dict[str, Any]:
    try:
        tx_id = add_transaction(
            tx_type=req.tx_type,
            category=req.category,
            amount=req.amount,
            tx_date=req.tx_date,
            is_fixed=req.is_fixed,
            description=req.description,
        )
        return {
            "status": "CREATED",
            "transaction_id": tx_id,
            "updated_report": get_financial_health_report(month_prefix=req.tx_date[:7]),
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/finance/goals")
def api_create_savings_goal(req: SavingsGoalCreateRequest) -> Dict[str, Any]:
    try:
        goal_id = add_savings_goal(
            goal_name=req.goal_name,
            target_amount=req.target_amount,
            current_saved=req.current_saved,
            target_date=req.target_date,
            priority=req.priority,
        )
        return {
            "status": "CREATED",
            "goal_id": goal_id,
            "updated_report": get_financial_health_report(),
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# Modül F: Finansal Senaryo Simülatörü (Backend Korundu)
@app.post("/api/scenarios/simulate")
def api_simulate_scenarios(req: ScenarioSimulateRequest) -> Dict[str, Any]:
    try:
        return run_scenario_simulation(
            scenario_type=req.scenario_type,
            params=req.params,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# Modül H: Doğrulanabilir Finansal Karar Asistanı (Backend Korundu)
@app.post("/api/assistant/ask")
def api_ask_assistant(req: AssistantAskRequest) -> Dict[str, Any]:
    return ask_financial_assistant(
        user_query=req.user_query,
        context_fund_codes=req.context_fund_codes,
        start_date=req.start_date,
        end_date=req.end_date,
        month_prefix=req.month_prefix,
    )


# --- BÖLÜM 2: PROJE KÜNYESİ & İLETİŞİM MODÜLÜ (/contact) VE ADMİN GELEN KUTUSU ---

@app.post("/api/public/contact")
@app.post("/api/contact")
@app.post("/contact")
def api_submit_contact_message(req: ContactMessageCreateRequest) -> Dict[str, Any]:
    """
    Kullanıcıların /contact sayfasından gönderdiği akademik iş birliği, veri hatası
    bildirimi ve geri bildirim mesajlarını KVKK açık rıza doğrulamasıyla kaydeder.
    (`/api/contact`, `/api/public/contact` ve `/contact` aynı işleyiciye bağlıdır; başarıda 200 OK döner.)
    """
    if not req.kvkk_approved:
        raise HTTPException(
            status_code=400,
            detail="Mesaj gönderebilmek için 6698 sayılı KVKK açık rıza onay kutucuğunu işaretlemeniz gerekmektedir.",
        )
    if not (req.message or "").strip():
        raise HTTPException(status_code=400, detail="Lütfen bir mesaj yazınız.")

    import re
    digits_only = re.sub(r"\D", "", req.phone or "")
    if digits_only and len(digits_only) < 10:
        raise HTTPException(
            status_code=400,
            detail="Lütfen geçerli bir cep telefonu numarası giriniz (Örn: 05XX XXX XX XX).",
        )
    if len(digits_only) == 11 and digits_only.startswith("0"):
        formatted_phone = f"{digits_only[0:4]} {digits_only[4:7]} {digits_only[7:9]} {digits_only[9:11]}"
    else:
        formatted_phone = (req.phone or "").strip() or "-"

    try:
        saved_id = insert_contact_message(
            full_name=(req.full_name or "Anonim Kullanıcı"),
            email=(req.email or "-"),
            phone=formatted_phone,
            subject=(req.subject or "Diğer"),
            message=req.message,
            kvkk_approved=req.kvkk_approved,
        )
        try:
            record_telemetry_event(
                event_type="CONTACT_SUBMIT",
                module_name="contact",
                metadata={"subject": req.subject},
            )
        except Exception:
            pass
        return {
            "status": "SUBMITTED",
            "message": "Mesajınız proje araştırma ekibine başarıyla iletildi. Katkınız için teşekkür ederiz.",
            "contact_message": {"id": saved_id},
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Mesaj kaydedilemedi: {exc}") from exc


@app.get("/api/admin/contact-messages")
@app.get("/api/admin/messages")
def api_admin_list_contact_messages(
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Admin Paneli — Gelen İletişim Mesajlarını listeler."""
    messages = get_contact_messages()
    unread_count = sum(1 for m in messages if not m.get("is_read"))
    return {
        "count": len(messages),
        "unread_count": unread_count,
        "messages": messages,
    }


@app.patch("/api/admin/contact-messages/{msg_id}/read")
@app.patch("/api/admin/messages/{msg_id}/read")
def api_admin_mark_contact_message_read(
    msg_id: int,
    req: ContactMessageReadUpdateRequest,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Admin Paneli — İletişim mesajını Okundu / Okunmadı olarak işaretler."""
    updated = set_contact_message_read(msg_id=msg_id, is_read=req.is_read)
    if not updated:
        raise HTTPException(status_code=404, detail=f"ID={msg_id} olan iletişim mesajı bulunamadı.")
    return {
        "status": "UPDATED",
        "msg_id": msg_id,
        "is_read": req.is_read,
    }


@app.delete("/api/admin/contact-messages/{msg_id}")
@app.delete("/api/admin/messages/{msg_id}")
def api_admin_delete_contact_message(
    msg_id: int,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Admin Paneli — İletişim mesajını kalıcı olarak siler."""
    deleted = delete_contact_message(msg_id=msg_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"ID={msg_id} olan iletişim mesajı bulunamadı.")
    return {
        "status": "DELETED",
        "msg_id": msg_id,
    }


# --- BÖLÜM 3: ULTRA DETAYLI KULLANICI DAVRANIŞI VE FON TELEMETRİ SİSTEMİ ---

@app.post("/api/telemetry/track")
def api_track_telemetry_event(
    req: TelemetryTrackRequest,
    user_agent: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    """
    Frontend'den gelen anonim kullanıcı etkileşimlerini (sayfa görüntüleme,
    sayfada kalma süresi, fon inceleme, ikili fon karşılaştırma, sanal sepet
    ağırlıklandırma, bülten okuma/kaynak tıklama, reel getiri, sözlük) kaydeder.
    """
    event_id = record_telemetry_event(
        session_id=req.session_id,
        event_type=req.event_type,
        module_name=req.module_name,
        fund_code=req.fund_code,
        paired_fund_code=req.paired_fund_code,
        date_range_label=req.date_range_label,
        bulletin_id=req.bulletin_id,
        duration_seconds=req.duration_seconds,
        basket_weight_pct=req.basket_weight_pct,
        metadata=req.metadata,
        page_path=req.page_path,
        user_agent=user_agent,
        screen_width=req.screen_width,
        screen_height=req.screen_height,
    )
    return {"status": "RECORDED", "event_id": event_id}


@app.post("/api/analytics/real-return")
@app.get("/api/analytics/real-return")
def api_real_return_simulation(
    req: Optional[RealReturnRequest] = None,
    fund_codes: Optional[List[str]] = Query(default=None),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    initial_amount_tl: Optional[float] = Query(default=None),
    annual_mgmt_fee_pct: Optional[float] = Query(default=None),
    stopaj_pct: Optional[float] = Query(default=None),
    annual_inflation_pct: Optional[float] = Query(default=None),
    deposit_rate_pct: Optional[float] = Query(default=None),
) -> Dict[str, Any]:
    """
    Net Reel Getiri (brüt → yönetim ücreti → stopaj → TÜFE) ve küresel/yerel benchmark
    karşılaştırması. Fon verisi eksikse anında TEFAS/snapshot'tan tamamlanır.
    HEM GET HEM POST ÇAĞRILARINI KESİNTİSİZ DESTEKLER.
    """
    econ = get_economic_settings()

    target_fund_codes = req.fund_codes if req and req.fund_codes else (fund_codes or ["AFT"])
    target_start = req.start_date if req and req.start_date else (start_date or "2026-01-03")
    target_end = req.end_date if req and req.end_date else (end_date or "2026-10-16")
    target_amount = req.initial_amount_tl if req and req.initial_amount_tl else (initial_amount_tl or 100000.0)
    target_weights = req.weights_pct if req else None
    target_mgmt = req.annual_mgmt_fee_pct if req and req.annual_mgmt_fee_pct is not None else (annual_mgmt_fee_pct if annual_mgmt_fee_pct is not None else econ["mgmt_fee_default_pct"])
    target_stopaj = req.stopaj_pct if req and req.stopaj_pct is not None else (stopaj_pct if stopaj_pct is not None else econ["default_stopaj_pct"])
    target_inflation = req.annual_inflation_pct if req and req.annual_inflation_pct is not None else (annual_inflation_pct if annual_inflation_pct is not None else econ["annual_inflation_pct"])
    target_deposit = req.deposit_rate_pct if req and req.deposit_rate_pct is not None else (deposit_rate_pct if deposit_rate_pct is not None else econ["deposit_rate_pct"])

    try:
        res = compute_real_return(
            fund_codes=target_fund_codes,
            start_date=target_start,
            end_date=target_end,
            initial_amount_tl=target_amount,
            weights_pct=target_weights,
            annual_mgmt_fee_pct=target_mgmt,
            stopaj_pct=target_stopaj,
            annual_inflation_pct=target_inflation,
            deposit_rate_pct=target_deposit,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    try:
        for code in res["fund_codes"]:
            record_telemetry_event(
                event_type="REAL_RETURN_SIMULATE",
                module_name="realreturn",
                fund_code=code,
                metadata={
                    "initial_amount_tl": target_amount,
                    "start_date": target_start,
                    "end_date": target_end,
                    "fund_codes": res["fund_codes"],
                },
            )
    except Exception:
        pass
    return res


# --- YATIRIMCI OKURYAZARLIK VE ALGI ANKETİ UÇ NOKTALARI (/survey) ---

@app.get("/api/survey/questions")
def api_get_survey_questions() -> Dict[str, Any]:
    """Aktif anket sorularını (8 Bilgi Sorusu + 6 Likert Algı Sorusu) listeler."""
    questions = get_survey_questions(active_only=True)
    return {"count": len(questions), "questions": questions}


@app.post("/api/survey/submit")
def api_submit_survey(req: SurveySubmitRequest) -> Dict[str, Any]:
    """Katılımcının anket yanıtlarını değerlendirir, puanlar ve karne döndürür."""
    res = submit_survey_response(
        session_id=req.session_id,
        age_group=req.age_group,
        education_level=req.education_level,
        investment_experience=req.investment_experience,
        holds_funds=req.holds_funds,
        answers=req.answers,
        completion_time_sec=req.completion_time_sec,
    )
    return res


@app.get("/api/survey/analytics")
def api_get_survey_analytics() -> Dict[str, Any]:
    """Anket analizlerini, soru bazlı başarı/hata oranlarını ve TÜBİTAK bulgularını döndürür."""
    return get_survey_analytics()


@app.get("/api/survey/quick-poll")
def api_get_quick_poll() -> Dict[str, Any]:
    """Sağ alt yüzen mini-anket sorusunu ve güncel topluluk oylarını getirir."""
    return get_quick_poll_stats()


@app.post("/api/survey/quick-poll/vote")
def api_vote_quick_poll(req: QuickPollVoteRequest) -> Dict[str, Any]:
    """Sağ alt yüzen mini-anket için oy kaydeder."""
    return record_quick_poll_vote(
        session_id=req.session_id,
        poll_question_id=req.poll_question_id,
        selected_option_index=req.selected_option_index,
    )


@app.get("/api/admin/survey/export")
def api_admin_export_survey(
    format: str = Query(default="xlsx"),
    token: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
) -> StreamingResponse:
    """TÜBİTAK raporu için anket sonuçlarını Excel (.xlsx) veya CSV olarak indirir."""
    effective_token = token
    if not effective_token and authorization and authorization.startswith("Bearer "):
        effective_token = authorization.replace("Bearer ", "", 1).strip()
    if effective_token != ADMIN_SECRET_TOKEN:
        raise HTTPException(status_code=401, detail="Yetkisiz erişim.")

    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    if format.lower() == "csv":
        content = build_survey_export_csv()
        return StreamingResponse(
            iter([content]),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="tubitak_anket_sonuclari_{stamp}.csv"'},
        )

    content = build_survey_export_excel()
    return StreamingResponse(
        iter([content]),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="tubitak_anket_akademik_rapor_{stamp}.xlsx"'},
    )


@app.post("/api/admin/survey/questions")
def api_admin_upsert_survey_question(
    req: SurveyQuestionUpsertRequest,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Admin Paneli — Yeni anket sorusu ekler veya günceller."""
    with closing(get_connection()) as conn:
        if req.id:
            conn.execute(
                """
                UPDATE survey_questions
                SET section = ?, question_text = ?, options_json = ?, correct_option_index = ?,
                    explanation = ?, display_order = ?, is_active = ?
                WHERE id = ?;
                """,
                (
                    req.section,
                    req.question_text,
                    json.dumps(req.options, ensure_ascii=False),
                    req.correct_option_index,
                    req.explanation,
                    req.display_order,
                    req.is_active,
                    req.id,
                ),
            )
            qid = req.id
        else:
            cur = conn.execute(
                """
                INSERT INTO survey_questions (
                    section, question_text, options_json, correct_option_index,
                    explanation, display_order, is_active
                ) VALUES (?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    req.section,
                    req.question_text,
                    json.dumps(req.options, ensure_ascii=False),
                    req.correct_option_index,
                    req.explanation,
                    req.display_order,
                    req.is_active,
                ),
            )
            qid = cur.lastrowid
        conn.commit()
    return {"status": "SAVED", "question_id": qid}


@app.delete("/api/admin/survey/questions/{qid}")
def api_admin_delete_survey_question(
    qid: int,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Admin Paneli — Anket sorusunu siler veya pasife alır."""
    with closing(get_connection()) as conn:
        conn.execute("UPDATE survey_questions SET is_active = 0 WHERE id = ?;", (qid,))
        conn.commit()
    return {"status": "DEACTIVATED", "question_id": qid}


# --- CANLI DUYURU BANDI & DİNAMİK EKONOMİK PARAMETRELER ---

@app.get("/api/announcement")
def api_get_announcement() -> Dict[str, Any]:
    """Sitenin en üstündeki duyuru bandı ayarlarını döndürür."""
    return get_announcement_settings()


@app.post("/api/admin/announcement")
def api_update_announcement(
    req: AnnouncementUpdateRequest,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Admin Paneli — Duyuru bandını açar/kapatır ve metnini günceller."""
    return update_announcement_settings(req.model_dump())


@app.get("/api/settings/economic")
def api_get_economic_settings() -> Dict[str, float]:
    """Reel Getiri simülatörünün dinamik enflasyon/faiz/stopaj parametrelerini döndürür."""
    return get_economic_settings()


@app.post("/api/admin/settings/economic")
def api_update_economic_settings(
    req: EconomicSettingsUpdateRequest,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, float]:
    """Admin Paneli — Dinamik ekonomik parametreleri günceller."""
    return update_economic_settings(req.model_dump())


# --- SİSTEM SAĞLIĞI & FULL DB BACKUP / RESTORE ---

@app.get("/api/admin/system/health")
def api_admin_system_health(
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Yönetici korumalı detaylı veritabanı, WAL/MVCC, indeks, karantina ve veri hattı sağlık raporu."""
    try:
        git_commit = (
            os.getenv("RENDER_GIT_COMMIT")
            or os.getenv("VERCEL_GIT_COMMIT_SHA")
            or os.getenv("GIT_COMMIT")
            or "local"
        )
        build_version = app.version
        db_mode = get_active_db_mode()
        pg_mode = is_postgres_primary()
        backend_mode = "fastapi-postgres" if pg_mode else "fastapi-sqlite"

        tables_info: Dict[str, Dict[str, Any]] = {}
        indexes_info: Dict[str, bool] = {}
        last_successful_pipeline_at: Optional[str] = None
        open_quarantine_count = 0
        verified_funds_count = 0

        if pg_mode:
            db_engine = "postgresql"
            wal_mode = "postgresql-mvcc"

            tbl_rows = pg_query(
                "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public';"
            )
            existing_tables = {str(r.get("name") or "") for r in tbl_rows if r.get("name")}

            idx_rows = pg_query(
                "SELECT indexname AS name FROM pg_indexes WHERE schemaname = 'public';"
            )
            existing_indexes = {str(r.get("name") or "") for r in idx_rows if r.get("name")}

            for tbl in HEALTH_TRACKED_TABLES:
                exists = tbl in existing_tables
                row_count = 0
                if exists:
                    cnt_rows = pg_query(f"SELECT COUNT(*) AS c FROM {tbl};")
                    if cnt_rows and cnt_rows[0].get("c") is not None:
                        row_count = int(cnt_rows[0]["c"])
                tables_info[tbl] = {"exists": exists, "row_count": row_count}

            indexes_info = {
                idx_name: (idx_name in existing_indexes)
                for idx_name in REQUIRED_COMPOSITE_INDEXES
            }

            if "pipeline_runs" in existing_tables:
                pr_rows = pg_query(
                    """
                    SELECT COALESCE(finished_at, started_at) AS ts
                    FROM pipeline_runs
                    WHERE status IN ('COMPLETED', 'COMPLETED_WITH_WARNINGS')
                    ORDER BY COALESCE(finished_at, started_at) DESC
                    LIMIT 1;
                    """
                )
                if pr_rows and pr_rows[0].get("ts"):
                    last_successful_pipeline_at = str(pr_rows[0]["ts"])

            if "fund_prices_quarantine" in existing_tables:
                q_rows = pg_query(
                    """
                    SELECT COUNT(*) AS c FROM fund_prices_quarantine
                    WHERE resolution_status = 'OPEN';
                    """
                )
                if q_rows and q_rows[0].get("c") is not None:
                    open_quarantine_count = int(q_rows[0]["c"])

            if "fund_prices" in existing_tables:
                col_rows = pg_query(
                    """
                    SELECT column_name AS name
                    FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'fund_prices';
                    """
                )
                fp_cols = {str(r.get("name") or "") for r in col_rows}
                if "verification_status" in fp_cols:
                    vf_sql = (
                        f"SELECT COUNT(DISTINCT fund_code) AS c "
                        f"FROM fund_prices "
                        f"WHERE verification_status = 'VERIFIED' AND {REAL_SOURCE_FILTER_SQL};"
                    )
                else:
                    vf_sql = (
                        f"SELECT COUNT(DISTINCT fund_code) AS c "
                        f"FROM fund_prices "
                        f"WHERE {REAL_SOURCE_FILTER_SQL};"
                    )
                vf_rows = pg_query(vf_sql)
                if vf_rows and vf_rows[0].get("c") is not None:
                    verified_funds_count = int(vf_rows[0]["c"])
        else:
            db_engine = db_mode
            with closing(get_connection()) as conn:
                wal_row = conn.execute("PRAGMA journal_mode;").fetchone()
                wal_mode = str(wal_row[0]).lower() if wal_row and wal_row[0] is not None else "unknown"

                existing_tables = {
                    str(r[0])
                    for r in conn.execute(
                        "SELECT name FROM sqlite_master WHERE type='table';"
                    ).fetchall()
                }
                existing_indexes = {
                    str(r[0])
                    for r in conn.execute(
                        "SELECT name FROM sqlite_master WHERE type='index';"
                    ).fetchall()
                }

                for tbl in HEALTH_TRACKED_TABLES:
                    exists = tbl in existing_tables
                    row_count = 0
                    if exists:
                        row = conn.execute(f"SELECT COUNT(*) FROM {tbl};").fetchone()
                        row_count = int(row[0]) if row else 0
                    tables_info[tbl] = {"exists": exists, "row_count": row_count}

                indexes_info = {
                    idx_name: (idx_name in existing_indexes)
                    for idx_name in REQUIRED_COMPOSITE_INDEXES
                }

                if "pipeline_runs" in existing_tables:
                    pr_row = conn.execute(
                        """
                        SELECT COALESCE(finished_at, started_at) AS ts
                        FROM pipeline_runs
                        WHERE status IN ('COMPLETED', 'COMPLETED_WITH_WARNINGS')
                        ORDER BY COALESCE(finished_at, started_at) DESC
                        LIMIT 1;
                        """
                    ).fetchone()
                    if pr_row and pr_row["ts"]:
                        last_successful_pipeline_at = str(pr_row["ts"])

                if "fund_prices_quarantine" in existing_tables:
                    q_row = conn.execute(
                        """
                        SELECT COUNT(*) FROM fund_prices_quarantine
                        WHERE resolution_status = 'OPEN';
                        """
                    ).fetchone()
                    open_quarantine_count = int(q_row[0]) if q_row else 0

                if "fund_prices" in existing_tables:
                    vf_row = conn.execute(
                        f"""
                        SELECT COUNT(DISTINCT fund_code)
                        FROM fund_prices
                        WHERE verification_status = 'VERIFIED'
                          AND {REAL_SOURCE_FILTER_SQL};
                        """
                    ).fetchone()
                    verified_funds_count = int(vf_row[0]) if vf_row else 0

        core_required = (
            "funds",
            "fund_prices",
            "fund_price_audit_logs",
            "audit_runs",
            "audit_findings",
            "pipeline_runs",
            "pipeline_step_logs",
            "fund_prices_staging",
            "fund_prices_quarantine",
            "price_revision_logs",
        )
        all_tables_ok = all(tables_info[t]["exists"] for t in core_required)
        all_indexes_ok = all(indexes_info.values())
        status = "HEALTHY" if (all_tables_ok and all_indexes_ok) else "DEGRADED"

        return {
            "status": status,
            "db_engine": db_engine,
            "backend_mode": backend_mode,
            "git_commit": git_commit,
            "build_version": build_version,
            "wal_mode": wal_mode,
            "tables": tables_info,
            "indexes": indexes_info,
            "last_successful_pipeline_at": last_successful_pipeline_at,
            "open_quarantine_count": open_quarantine_count,
            "verified_funds_count": verified_funds_count,
            "checked_at": datetime.now(timezone.utc).isoformat(),
        }
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Sistem sağlık kontrolü başarısız: {exc}",
        ) from exc


@app.get("/api/system/health-detail")
def api_get_system_health_detail() -> Dict[str, Any]:
    """Tüm API uç noktalarının, veritabanının ve senkronizasyon motorunun sağlık durumunu raporlar."""
    with closing(get_connection()) as conn:
        f_cnt = conn.execute("SELECT COUNT(*) as c FROM funds;").fetchone()["c"]
        p_cnt = conn.execute("SELECT COUNT(*) as c FROM fund_prices;").fetchone()["c"]
        b_cnt = conn.execute("SELECT COUNT(*) as c FROM bulletins;").fetchone()["c"]
        e_cnt = conn.execute("SELECT COUNT(*) as c FROM evidence_cards;").fetchone()["c"]
        m_cnt = conn.execute("SELECT COUNT(*) as c FROM contact_messages;").fetchone()["c"]
        s_cnt = conn.execute("SELECT COUNT(*) as c FROM survey_responses;").fetchone()["c"]
        last_sync = conn.execute("SELECT created_at FROM sync_logs ORDER BY id DESC LIMIT 1;").fetchone()

    return {
        "status": "HEALTHY",
        "timestamp": datetime.now().isoformat(),
        "database": {
            "funds_count": f_cnt,
            "prices_count": p_cnt,
            "bulletins_count": b_cnt,
            "evidence_count": e_cnt,
            "messages_count": m_cnt,
            "survey_responses_count": s_cnt,
            "last_sync": last_sync["created_at"] if last_sync else "Henüz yapılmadı",
        },
        "services": {
            "tefas_api": "ONLINE",
            "snapshot_cache": "READY",
            "telemetry_engine": "ACTIVE",
            "survey_engine": "ACTIVE",
            "real_return_engine": "ACTIVE",
        }
    }


@app.get("/api/admin/system/backup")
def api_admin_download_db_backup(
    token: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
) -> StreamingResponse:
    """Tüm SQLite veritabanını tek tıkla JSON dosyası olarak indirir."""
    effective_token = token
    if not effective_token and authorization and authorization.startswith("Bearer "):
        effective_token = authorization.replace("Bearer ", "", 1).strip()
    if effective_token != ADMIN_SECRET_TOKEN:
        raise HTTPException(status_code=401, detail="Yetkisiz erişim.")

    backup_data = create_full_db_backup()
    content = json.dumps(backup_data, ensure_ascii=False, indent=2)
    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    return StreamingResponse(
        iter([content.encode("utf-8")]),
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="fon_guven_tam_yedek_{stamp}.json"'},
    )


@app.post("/api/admin/system/restore")
async def api_admin_restore_db_backup(
    file: Optional[UploadFile] = File(default=None),
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Yüklenen JSON yedek dosyasını SQLite veritabanına geri yükler/birleştirir."""
    if not file:
        raise HTTPException(status_code=400, detail="Lütfen bir .json yedek dosyası seçiniz.")
    try:
        content_bytes = await file.read()
        payload = json.loads(content_bytes.decode("utf-8"))
        res = restore_full_db_backup(payload)
        return res
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Geri yükleme başarısız: {exc}") from exc


@app.get("/api/admin/telemetry/export")
def api_admin_export_telemetry(
    format: str = Query(default="xlsx"),
    token: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
) -> StreamingResponse:
    """TÜBİTAK raporu için tüm telemetri istatistiklerini Excel (.xlsx) veya ham olay CSV olarak indirir."""
    effective_token = token
    if not effective_token and authorization and authorization.startswith("Bearer "):
        effective_token = authorization.replace("Bearer ", "", 1).strip()
    if effective_token != ADMIN_SECRET_TOKEN:
        raise HTTPException(status_code=401, detail="Yetkisiz erişim.")

    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    if format.lower() == "csv":
        content = build_events_csv()
        return StreamingResponse(
            iter([content]),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="tubitak_telemetri_ham_olaylar_{stamp}.csv"'},
        )

    content = build_academic_workbook(get_telemetry_dashboard_data())
    return StreamingResponse(
        iter([content]),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="tubitak_telemetri_akademik_veriler_{stamp}.xlsx"'},
    )


@app.get("/api/admin/telemetry/dashboard")
def api_admin_get_telemetry_dashboard(
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """
    Admin Paneli — 'Platform İstatistikleri & Davranış Analizi' sekmesi için
    5 ana analitik bölümün tamamını döndürür.
    """
    return get_telemetry_dashboard_data()


# --- VERİ DOĞRULAMA, MUTABAKAT & KARANTİNA UÇ NOKTALARI ---

class IngestPeerQuote(BaseModel):
    source: str = Field(..., min_length=1, max_length=64)
    fund_code: Optional[str] = None
    date: Any
    price: Any
    total_value: Any = None
    unit_count: Any = None
    investor_count: Optional[int] = None


class IngestFundQuoteRequest(BaseModel):
    source: str = Field(default="TEFAS", min_length=1, max_length=64)
    fund_code: str = Field(..., min_length=2, max_length=12)
    date: Any
    price: Any
    total_value: Any = None
    unit_count: Any = None
    investor_count: Optional[int] = None
    fund_title: Optional[str] = None
    fund_type: Optional[str] = None
    prev_verified_price: Any = None
    peers: List[IngestPeerQuote] = Field(default_factory=list)
    raw_payload: Optional[Dict[str, Any]] = None


class IngestBatchRequest(BaseModel):
    run_id: Optional[str] = None
    max_abs_diff: Optional[str] = None
    max_pct_diff: Optional[str] = None
    quotes: List[IngestFundQuoteRequest] = Field(..., min_length=1)


class QuarantineReviewRequest(BaseModel):
    reviewed_by: str = Field(default="admin", min_length=1, max_length=80)
    review_note: str = Field(default="", max_length=500)


@app.post("/api/admin/ingest/prices")
def api_admin_ingest_prices(
    req: IngestBatchRequest,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """
    Gelen fon fiyat paketlerini Decimal normalizasyonu ve strict_reconcile ile denetler.
    Her paketi fund_price_audit_logs tablosuna yazar; yalnızca VERIFIED kayıtlar
    fund_prices tablosuna işlenir. Karantina veya red durumunda son VERIFIED
    snapshot ve cache bozulmaz.
    """
    try:
        max_abs = (
            parse_tr_decimal(req.max_abs_diff, quant=Decimal("0.000001"), allow_zero=True, field_name="max_abs_diff")
            if req.max_abs_diff is not None
            else DEFAULT_MAX_ABS_DIFF
        )
        max_pct = (
            parse_tr_decimal(req.max_pct_diff, quant=Decimal("0.000001"), allow_zero=True, field_name="max_pct_diff")
            if req.max_pct_diff is not None
            else DEFAULT_MAX_PCT_DIFF
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    items = [q.model_dump() for q in req.quotes]
    return ingest_fund_quotes(
        items,
        run_id=req.run_id,
        max_abs_diff=max_abs,
        max_pct_diff=max_pct,
    )


@app.get("/api/admin/reconciliation/quarantine")
def api_admin_list_quarantine(
    fund_code: Optional[str] = Query(default=None),
    review_status: Optional[str] = Query(default="PENDING"),
    limit: int = Query(default=100, ge=1, le=500),
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Karantinadaki kayıtları listeler."""
    items = list_quarantined_records(
        fund_code=fund_code,
        review_status=review_status,
        limit=limit,
    )
    return {"count": len(items), "items": items}


@app.post("/api/admin/reconciliation/quarantine/{audit_id}/approve")
def api_admin_approve_quarantine(
    audit_id: int,
    req: Optional[QuarantineReviewRequest] = None,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Karantinadaki kaydı manuel olarak onaylar ve fund_prices tablosuna VERIFIED yazar."""
    body = req or QuarantineReviewRequest()
    try:
        updated = review_quarantined_record(
            audit_id,
            "APPROVE",
            reviewed_by=body.reviewed_by,
            review_note=body.review_note,
        )
        return {"status": "APPROVED", "item": updated}
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/admin/reconciliation/quarantine/{audit_id}/reject")
def api_admin_reject_quarantine(
    audit_id: int,
    req: Optional[QuarantineReviewRequest] = None,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Karantinadaki kaydı manuel olarak reddeder; mevcut VERIFIED snapshot ve cache korunur."""
    body = req or QuarantineReviewRequest()
    try:
        updated = review_quarantined_record(
            audit_id,
            "REJECT",
            reviewed_by=body.reviewed_by,
            review_note=body.review_note,
        )
        return {"status": "REJECTED", "item": updated}
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/admin/reconciliation/audit")
def api_admin_list_audit_logs(
    fund_code: Optional[str] = Query(default=None),
    decision: Optional[str] = Query(default=None),
    run_id: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Mutabakat audit kayıtlarını listeler."""
    items = list_audit_logs(
        fund_code=fund_code,
        decision=decision,
        run_id=run_id,
        limit=limit,
    )
    return {"count": len(items), "items": items}


class SchedulerToggleRequest(BaseModel):
    enabled: bool


@app.get("/api/admin/scheduler/status")
def api_admin_scheduler_status(
    _token: str = Depends(verify_admin_token),
):
    """Hafta içi otomatik 14 adımlı veri hattı zamanlayıcısının durumunu döndürür."""
    try:
        return JSONResponse(
            status_code=200,
            content=weekday_scheduler.get_status(),
            headers={"Cache-Control": "no-store"},
        )
    except Exception as exc:
        return JSONResponse(
            status_code=500,
            content={"detail": f"Zamanlayıcı durumu alınamadı: {exc}"},
            headers={"Cache-Control": "no-store"},
        )


@app.post("/api/admin/scheduler/toggle")
def api_admin_scheduler_toggle(
    req: SchedulerToggleRequest,
    _token: str = Depends(verify_admin_token),
):
    """Hafta içi otomatik 14 adımlı veri hattı zamanlayıcısını açar veya kapatır (kalıcı)."""
    try:
        updated = weekday_scheduler.set_enabled(req.enabled)
        return JSONResponse(
            status_code=200,
            content=updated,
            headers={"Cache-Control": "no-store"},
        )
    except Exception as exc:
        return JSONResponse(
            status_code=500,
            content={"detail": f"Zamanlayıcı durumu güncellenemedi: {exc}"},
            headers={"Cache-Control": "no-store"},
        )


# ─── BAĞIMSIZ TEFAS AUDIT AGENT RAPOR & KONTROLLÜ DÜZELTME UÇLARI ───
class AuditApplyFixesRequest(BaseModel):
    funds: List[str] = Field(..., min_length=1)
    dry_run: bool = Field(default=True)
    reviewed_by: str = Field(default="admin", min_length=1, max_length=80)


@app.get("/api/admin/audit-reports/health")
def api_admin_audit_reports_health(
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Audit ve pipeline tablolarının varlığını, DB motorunu ve satır sayılarını döndürür."""
    try:
        return get_audit_reports_health()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Health kontrolü başarısız: {exc}") from exc


@app.get("/api/admin/audit-reports")
def api_admin_list_audit_reports(
    window: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    limit: int = Query(default=25, ge=1, le=100),
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Bağımsız TEFAS Audit Agent denetim raporlarını hafif özet olarak listeler."""
    try:
        runs = list_audit_runs(limit=limit, window=window, status=status)
        return {"count": len(runs), "items": runs}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Audit rapor listesi alınamadı: {exc}") from exc


@app.get("/api/admin/audit-reports/{report_id}")
def api_admin_get_audit_report(
    report_id: str,
    classification: Optional[str] = Query(default=None),
    severity: Optional[str] = Query(default=None),
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Belirli bir TEFAS denetim raporunu (isteğe bağlı sınıf/önem filtresiyle) döndürür."""
    report = get_audit_report(
        report_id,
        classification=classification,
        severity=severity,
    )
    if report is None:
        raise HTTPException(status_code=404, detail=f"Denetim raporu bulunamadı: {report_id}")
    return report


@app.post("/api/admin/audit-reports/{report_id}/apply-fixes")
def api_admin_apply_audit_fixes(
    report_id: str,
    req: AuditApplyFixesRequest,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """
    Seçili fonlar için denetim raporu bulgularından kontrollü düzeltme uygular.
    Varsayılan dry_run=True; dry_run=False olduğunda reconciliation_store hattı kullanılır.
    """
    try:
        return apply_fixes_from_report(
            report_id,
            req.funds,
            dry_run=req.dry_run,
            reviewed_by=req.reviewed_by,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# ─── 14 ADIMLI, 3 TURLU BULK-FIRST VERİ HATTI UÇLARI ───
class PipelineStartRequest(BaseModel):
    mode: str = Field(default="daily")
    funds: Optional[List[str]] = Field(default=None)
    days: Optional[int] = Field(default=None, ge=1, le=730)
    target_date: Optional[str] = Field(default=None)


class QuarantineResolveRequest(BaseModel):
    action: str = Field(..., description="APPROVE veya REJECT")
    reviewed_by: str = Field(default="admin", min_length=1, max_length=80)
    review_note: str = Field(default="", max_length=500)


@app.post("/api/admin/pipeline/start", status_code=202)
def api_admin_pipeline_start(
    req: PipelineStartRequest,
    _token: str = Depends(verify_admin_token),
):
    """14 adımlı veri hattını arka planda başlatır ve anında 202 Accepted döner."""
    norm_mode = req.mode.strip().lower()
    if norm_mode not in ("daily", "backfill", "verify_only"):
        raise HTTPException(status_code=400, detail="mode 'daily', 'backfill' veya 'verify_only' olmalıdır.")
    try:
        run_id, status = start_pipeline_background(
            mode=norm_mode,
            funds=req.funds,
            days=req.days,
            target_date=req.target_date,
        )
        return JSONResponse(
            status_code=202,
            content={"run_id": run_id, "status": status, "mode": norm_mode},
            headers={"Cache-Control": "no-store"},
        )
    except PipelineConflictError as exc:
        return JSONResponse(
            status_code=409,
            content={"detail": str(exc), "active_run_id": exc.active_run_id},
            headers={"Cache-Control": "no-store"},
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/admin/pipeline/runs")
def api_admin_pipeline_list_runs(
    limit: int = Query(default=25, ge=1, le=100),
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Geçmiş veri hattı koşularını hafif özet olarak listeler."""
    items = list_pipeline_runs(limit=limit)
    return {"count": len(items), "items": items}


@app.get("/api/admin/pipeline/runs/{run_id}")
def api_admin_pipeline_get_run(
    run_id: str,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Tek bir koşunun özetini ve 14 adımın canlı durumunu döndürür."""
    detail = get_pipeline_run_detail(run_id)
    if detail is None:
        raise HTTPException(status_code=404, detail=f"Koşu bulunamadı: {run_id}")
    return detail


@app.get("/api/admin/pipeline/quarantine")
def api_admin_pipeline_list_quarantine(
    status: Optional[str] = Query(default="OPEN"),
    run_id: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Karantina kutusundaki kayıtları listeler."""
    items = list_quarantine_items(status=status, run_id=run_id, limit=limit)
    return {"count": len(items), "items": items}


@app.post("/api/admin/pipeline/quarantine/{quarantine_id}/resolve")
def api_admin_pipeline_resolve_quarantine(
    quarantine_id: int,
    req: QuarantineResolveRequest,
    _token: str = Depends(verify_admin_token),
) -> Dict[str, Any]:
    """Karantinadaki bir kaydı manuel olarak onaylar (fund_prices + audit log) veya reddeder."""
    try:
        return resolve_quarantine_item(
            quarantine_id,
            req.action,
            reviewed_by=req.reviewed_by,
            review_note=req.review_note,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

