"""
Hafta İçi Otomatik 14 Adımlı Veri Hattı Zamanlayıcısı (STDLIB threading + zoneinfo)
Dosya: backend/ingestion/scheduler.py
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import logging
import os
from pathlib import Path
import sys
import threading
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

DEFAULT_TIMEZONE_NAME = "Europe/Istanbul"

try:
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
except Exception:  # pragma: no cover
    ZoneInfo = None  # type: ignore[assignment]
    ZoneInfoNotFoundError = Exception  # type: ignore[assignment,misc]


def _load_istanbul_tz() -> Any:
    """Europe/Istanbul saat dilimini yükler; tzdata eksikse güvenli biçimde UTC+03:00'a döner."""
    if ZoneInfo is None:
        return timezone(timedelta(hours=3))
    try:
        return ZoneInfo(DEFAULT_TIMEZONE_NAME)
    except (ZoneInfoNotFoundError, ImportError, Exception):
        return timezone(timedelta(hours=3))


_ISTANBUL_TZ = _load_istanbul_tz()

from database import get_settings, update_settings

from .pipeline import PipelineConflictError, start_pipeline_background
from .store import find_active_write_run

logger = logging.getLogger(__name__)

DEFAULT_WEEKDAY_WINDOWS: Tuple[str, ...] = ("11:15", "14:15", "16:45")
AUTO_PIPELINE_SETTING_KEY = "auto_pipeline_enabled"
AUTO_PIPELINE_ENV_VAR = "ENABLE_AUTO_PIPELINE"

_FALSY_VALUES = {"0", "false", "off", "no"}
_TRUTHY_VALUES = {"1", "true", "on", "yes"}


def _is_test_environment() -> bool:
    """Test ortamlarında arka plan thread'inin otomatik başlamasını engeller."""
    return (
        "unittest" in sys.modules
        or bool(os.environ.get("PYTEST_CURRENT_TEST"))
        or os.environ.get("TESTING") == "1"
    )


def _parse_window_hhmm(value: str) -> Tuple[int, int]:
    parts = str(value).strip().split(":")
    if len(parts) != 2:
        raise ValueError(f"Geçersiz zaman penceresi: {value!r}")
    hour = int(parts[0])
    minute = int(parts[1])
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        raise ValueError(f"Geçersiz saat/dakika penceresi: {value!r}")
    return hour, minute


def _parse_bool_flag(raw: Any, default: bool = True) -> bool:
    if isinstance(raw, bool):
        return raw
    text = str(raw if raw is not None else "").strip().lower()
    if text in _FALSY_VALUES:
        return False
    if text in _TRUTHY_VALUES:
        return True
    return default


class WeekdayPipelineScheduler:
    """
    Pazartesi–Cuma günleri Europe/Istanbul saat diliminde belirlenen pencerelerde
    (11:15, 14:15, 16:45) 14 adımlı 'daily' veri hattını çakışma korumalı olarak tetikler.
    """

    def __init__(
        self,
        *,
        windows: Sequence[str] = DEFAULT_WEEKDAY_WINDOWS,
        tz: Optional[Any] = None,
        timezone_name: str = DEFAULT_TIMEZONE_NAME,
        poll_interval_sec: float = 20.0,
        db_path: Optional[Path] = None,
        pipeline_starter: Optional[Callable[..., Tuple[str, str]]] = None,
        active_run_finder: Optional[Callable[..., Optional[str]]] = None,
    ) -> None:
        parsed_pairs = sorted({_parse_window_hhmm(w) for w in windows})
        if not parsed_pairs:
            raise ValueError("En az bir geçerli zaman penceresi gereklidir.")
        self._window_pairs: List[Tuple[int, int]] = parsed_pairs
        self._windows: List[str] = [f"{h:02d}:{m:02d}" for h, m in parsed_pairs]
        self._tz = tz if tz is not None else _ISTANBUL_TZ
        self.timezone_name = timezone_name
        self._poll_interval_sec = max(1.0, float(poll_interval_sec))
        self._db_path = db_path
        self._pipeline_starter = pipeline_starter or start_pipeline_background
        self._active_run_finder = active_run_finder or find_active_write_run

        self._lock = threading.RLock()
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None

        self._last_run_at: Optional[str] = None
        self._last_run_id: Optional[str] = None
        self._last_status: Optional[str] = None
        self._last_skip_reason: Optional[str] = None
        self._last_triggered_window: Optional[str] = None

    def _to_local_dt(self, dt: Optional[datetime] = None) -> datetime:
        if dt is None:
            return datetime.now(self._tz)
        if dt.tzinfo is None:
            return dt.replace(tzinfo=self._tz)
        return dt.astimezone(self._tz)

    def _env_default_enabled(self) -> bool:
        env_val = os.environ.get(AUTO_PIPELINE_ENV_VAR)
        if env_val is None or not str(env_val).strip():
            return True
        return _parse_bool_flag(env_val, default=True)

    def is_enabled(self) -> bool:
        """
        Önce system_settings tablosundaki kalıcı 'auto_pipeline_enabled' ayarına bakar;
        kayıt yoksa ENABLE_AUTO_PIPELINE ortam değişkenini (varsayılan: True) kullanır.
        """
        try:
            settings = get_settings(self._db_path)
            if AUTO_PIPELINE_SETTING_KEY in settings:
                return _parse_bool_flag(
                    settings.get(AUTO_PIPELINE_SETTING_KEY),
                    default=self._env_default_enabled(),
                )
        except Exception as exc:
            logger.warning("Zamanlayıcı ayarı okunamadı (%s); env varsayılanı kullanılıyor.", exc)
        return self._env_default_enabled()

    def set_enabled(self, enabled: bool) -> Dict[str, Any]:
        """Otomatik zamanlayıcıyı açıp kapatır ve system_settings tablosuna kalıcı kaydeder."""
        flag = bool(enabled)
        update_settings(
            {AUTO_PIPELINE_SETTING_KEY: "true" if flag else "false"},
            db_path=self._db_path,
        )
        logger.info("Hafta içi otomatik veri hattı zamanlayıcısı %s.", "açıldı" if flag else "kapatıldı")
        return self.get_status()

    def is_running(self) -> bool:
        with self._lock:
            return self._thread is not None and self._thread.is_alive()

    def compute_next_run_at(self, now_dt: Optional[datetime] = None) -> datetime:
        """Europe/Istanbul saat diliminde bir sonraki hafta içi çalışma zamanını hesaplar."""
        local_now = self._to_local_dt(now_dt)
        for day_offset in range(0, 8):
            cand_date = local_now.date() + timedelta(days=day_offset)
            if cand_date.weekday() >= 5:
                continue
            for hour, minute in self._window_pairs:
                candidate = datetime(
                    cand_date.year,
                    cand_date.month,
                    cand_date.day,
                    hour,
                    minute,
                    0,
                    tzinfo=self._tz,
                )
                if candidate > local_now:
                    return candidate
        # Teorik olarak ulaşılamaz (8 gün içinde mutlaka bir hafta içi günü vardır)
        fallback_date = local_now.date() + timedelta(days=1)
        h0, m0 = self._window_pairs[0]
        return datetime(fallback_date.year, fallback_date.month, fallback_date.day, h0, m0, 0, tzinfo=self._tz)

    def get_status(self, now_dt: Optional[datetime] = None) -> Dict[str, Any]:
        """Zamanlayıcının anlık durum özetini sözlük olarak döndürür."""
        with self._lock:
            running = self._thread is not None and self._thread.is_alive()
            last_run_at = self._last_run_at
            last_run_id = self._last_run_id
            last_status = self._last_status
            last_skip_reason = self._last_skip_reason
            last_triggered_window = self._last_triggered_window
        return {
            "enabled": self.is_enabled(),
            "running": running,
            "timezone": self.timezone_name,
            "windows": list(self._windows),
            "next_run_at": self.compute_next_run_at(now_dt).isoformat(),
            "last_run_at": last_run_at,
            "last_run_id": last_run_id,
            "last_status": last_status,
            "last_skip_reason": last_skip_reason,
            "last_triggered_window": last_triggered_window,
        }

    def trigger_if_due(self, now_dt: Optional[datetime] = None) -> Dict[str, Any]:
        """
        Verilen (veya şimdiki) zaman bir hafta içi penceresiyle eşleşiyorsa ve daha önce
        tetiklenmemişse 14 adımlı 'daily' veri hattını çakışma korumalı olarak başlatır.
        """
        local_now = self._to_local_dt(now_dt)

        if not self.is_enabled():
            return {
                "triggered": False,
                "status": "DISABLED",
                "reason": "Otomatik zamanlayıcı devre dışı.",
            }

        if local_now.weekday() >= 5:
            return {
                "triggered": False,
                "status": "WEEKEND",
                "reason": "Hafta sonu otomatik çalışma penceresi bulunmuyor.",
            }

        current_hhmm = local_now.strftime("%H:%M")
        if current_hhmm not in self._windows:
            return {
                "triggered": False,
                "status": "NOT_DUE",
                "reason": f"{current_hhmm} aktif bir pencere değil.",
            }

        window_key = f"{local_now.date().isoformat()} {current_hhmm}"
        with self._lock:
            if self._last_triggered_window == window_key:
                return {
                    "triggered": False,
                    "status": "ALREADY_TRIGGERED",
                    "window": window_key,
                }
            # Aktif kontrol ve başlatma öncesi pencereyi kilitle
            self._last_triggered_window = window_key
            self._last_run_at = local_now.isoformat()

        # Önce aktif QUEUED/RUNNING yazma koşusu kontrolü
        try:
            active_id = self._active_run_finder(db_path=self._db_path)
        except Exception as exc:
            logger.warning("Aktif veri hattı kontrolü sırasında uyarı: %s", exc)
            active_id = None

        if active_id:
            reason = f"Aktif veri hattı koşusu mevcut olduğu için atlandı: {active_id}"
            with self._lock:
                self._last_status = "SKIPPED_OVERLAP"
                self._last_skip_reason = reason
            logger.info("[SCHEDULER] %s (%s)", reason, window_key)
            return {
                "triggered": False,
                "status": "SKIPPED_OVERLAP",
                "active_run_id": active_id,
                "reason": reason,
                "window": window_key,
            }

        try:
            run_id, status = self._pipeline_starter(mode="daily", db_path=self._db_path)
            with self._lock:
                self._last_run_id = run_id
                self._last_status = status
                self._last_skip_reason = None
            logger.info("[SCHEDULER] 14 adımlı daily veri hattı tetiklendi: %s (%s)", run_id, window_key)
            return {
                "triggered": True,
                "run_id": run_id,
                "status": status,
                "window": window_key,
            }
        except PipelineConflictError as exc:
            reason = f"Çakışma koruması nedeniyle atlandı (aktif koşu: {exc.active_run_id})"
            with self._lock:
                self._last_status = "SKIPPED_OVERLAP"
                self._last_skip_reason = reason
            logger.warning("[SCHEDULER] %s (%s)", reason, window_key)
            return {
                "triggered": False,
                "status": "SKIPPED_OVERLAP",
                "active_run_id": exc.active_run_id,
                "reason": reason,
                "window": window_key,
            }
        except Exception as exc:
            reason = f"{type(exc).__name__}: {exc}"
            with self._lock:
                self._last_status = "ERROR"
                self._last_skip_reason = reason
            logger.exception("[SCHEDULER] Tetikleme hatası (%s): %s", window_key, reason)
            return {
                "triggered": False,
                "status": "ERROR",
                "reason": reason,
                "window": window_key,
            }

    def _run_loop(self) -> None:
        logger.info(
            "[SCHEDULER] Hafta içi zamanlayıcı döngüsü başladı (%s, pencereler=%s).",
            self.timezone_name,
            ",".join(self._windows),
        )
        while not self._stop_event.is_set():
            try:
                self.trigger_if_due()
            except Exception as exc:
                logger.exception("[SCHEDULER] Döngü hatası: %s", exc)
            self._stop_event.wait(self._poll_interval_sec)
        logger.info("[SCHEDULER] Hafta içi zamanlayıcı döngüsü durduruldu.")

    def start(self) -> bool:
        """Arka plan zamanlayıcı thread'ini başlatır (test ortamlarında otomatik başlatmaz)."""
        if _is_test_environment():
            logger.info("[SCHEDULER] Test ortamı algılandı; arka plan thread başlatılmadı.")
            return False
        with self._lock:
            if self._thread is not None and self._thread.is_alive():
                return False
            self._stop_event.clear()
            self._thread = threading.Thread(
                target=self._run_loop,
                name="weekday-pipeline-scheduler",
                daemon=True,
            )
            self._thread.start()
            return True

    def stop(self, timeout: float = 2.0) -> None:
        """Arka plan zamanlayıcı thread'ini temiz şekilde durdurur."""
        with self._lock:
            thread = self._thread
            self._stop_event.set()
            self._thread = None
        if thread is not None and thread.is_alive():
            thread.join(timeout=timeout)


weekday_scheduler = WeekdayPipelineScheduler()
