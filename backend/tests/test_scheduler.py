"""
Hafta İçi Otomatik 14 Adımlı Veri Hattı Zamanlayıcı Testleri
Dosya: backend/tests/test_scheduler.py
"""

from __future__ import annotations

from contextlib import closing
from datetime import datetime, timedelta, timezone
import gc
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import database
from ingestion.pipeline import PipelineConflictError
from ingestion.scheduler import (
    AUTO_PIPELINE_ENV_VAR,
    AUTO_PIPELINE_SETTING_KEY,
    WeekdayPipelineScheduler,
    weekday_scheduler,
)
import main as api_main

try:
    from zoneinfo import ZoneInfo

    IST_TZ = ZoneInfo("Europe/Istanbul")
except Exception:
    IST_TZ = timezone(timedelta(hours=3))


def _ist(year: int, month: int, day: int, hour: int, minute: int, second: int = 0) -> datetime:
    return datetime(year, month, day, hour, minute, second, tzinfo=IST_TZ)


class TestWeekdayPipelineSchedulerLogic(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "scheduler_test.db"
        database.init_db(self.db_path)

    def tearDown(self):
        gc.collect()
        self.tmp.cleanup()

    def _make_scheduler(self, starter=None, active_finder=None) -> WeekdayPipelineScheduler:
        return WeekdayPipelineScheduler(
            db_path=self.db_path,
            pipeline_starter=starter or (lambda mode="daily", db_path=None: ("pipe_daily_test", "QUEUED")),
            active_run_finder=active_finder or (lambda db_path=None: None),
        )

    def test_weekday_next_window_calculation(self):
        sched = self._make_scheduler()

        # 2027-01-04 Pazartesi
        self.assertEqual(
            sched.compute_next_run_at(_ist(2027, 1, 4, 8, 30)),
            _ist(2027, 1, 4, 11, 15),
        )
        # Tam 11:15:00 anında bir sonraki pencere 14:15 olmalı
        self.assertEqual(
            sched.compute_next_run_at(_ist(2027, 1, 4, 11, 15, 0)),
            _ist(2027, 1, 4, 14, 15),
        )
        # 11:15 - 14:15 arası (Salı)
        self.assertEqual(
            sched.compute_next_run_at(_ist(2027, 1, 5, 12, 40)),
            _ist(2027, 1, 5, 14, 15),
        )
        # 14:15 - 16:45 arası (Çarşamba)
        self.assertEqual(
            sched.compute_next_run_at(_ist(2027, 1, 6, 15, 5)),
            _ist(2027, 1, 6, 16, 45),
        )
        # 16:45 sonrası (Perşembe -> Cuma 11:15)
        next_fri = sched.compute_next_run_at(_ist(2027, 1, 7, 18, 0))
        self.assertEqual(next_fri, _ist(2027, 1, 8, 11, 15))
        self.assertTrue(next_fri.isoformat().endswith("+03:00"))

    def test_weekend_skipping_friday_sat_sun_to_monday(self):
        sched = self._make_scheduler()
        expected_monday = _ist(2027, 1, 11, 11, 15)

        # Cuma 17:00 -> Pazartesi 11:15
        self.assertEqual(sched.compute_next_run_at(_ist(2027, 1, 8, 17, 0)), expected_monday)
        # Cumartesi 10:00 -> Pazartesi 11:15
        self.assertEqual(sched.compute_next_run_at(_ist(2027, 1, 9, 10, 0)), expected_monday)
        # Pazar 23:30 -> Pazartesi 11:15
        self.assertEqual(sched.compute_next_run_at(_ist(2027, 1, 10, 23, 30)), expected_monday)

    def test_env_var_and_persistence_toggle(self):
        sched = self._make_scheduler()
        for falsy in ("0", "false", "off"):
            with patch.dict(os.environ, {AUTO_PIPELINE_ENV_VAR: falsy}, clear=False):
                self.assertFalse(sched.is_enabled())

        with patch.dict(os.environ, {AUTO_PIPELINE_ENV_VAR: ""}, clear=False):
            self.assertTrue(sched.is_enabled())

        status_off = sched.set_enabled(False)
        self.assertFalse(status_off["enabled"])
        with closing(database.get_connection(self.db_path)) as conn:
            row = conn.execute(
                "SELECT value FROM system_settings WHERE key = ?;",
                (AUTO_PIPELINE_SETTING_KEY,),
            ).fetchone()
        self.assertIsNotNone(row)
        self.assertEqual(row["value"], "false")

        status_on = sched.set_enabled(True)
        self.assertTrue(status_on["enabled"])

    def test_overlap_protection_active_run_and_conflict_error(self):
        calls = []

        def fake_starter(**kwargs):
            calls.append(kwargs)
            return ("pipe_daily_ok", "QUEUED")

        # Senaryo 1: Halihazırda aktif koşu mevcut
        sched_active = self._make_scheduler(
            starter=fake_starter,
            active_finder=lambda db_path=None: "pipe_daily_existing",
        )
        res_active = sched_active.trigger_if_due(_ist(2027, 1, 4, 11, 15))
        self.assertFalse(res_active["triggered"])
        self.assertEqual(res_active["status"], "SKIPPED_OVERLAP")
        self.assertEqual(len(calls), 0)
        st1 = sched_active.get_status(_ist(2027, 1, 4, 11, 16))
        self.assertEqual(st1["last_status"], "SKIPPED_OVERLAP")
        self.assertIn("pipe_daily_existing", st1["last_skip_reason"] or "")
        self.assertEqual(st1["last_triggered_window"], "2027-01-04 11:15")

        # Senaryo 2: Starter PipelineConflictError fırlatıyor
        def conflict_starter(**_kwargs):
            raise PipelineConflictError("pipe_daily_race")

        sched_conflict = self._make_scheduler(starter=conflict_starter)
        res_conflict = sched_conflict.trigger_if_due(_ist(2027, 1, 4, 14, 15))
        self.assertFalse(res_conflict["triggered"])
        self.assertEqual(res_conflict["status"], "SKIPPED_OVERLAP")
        st2 = sched_conflict.get_status(_ist(2027, 1, 4, 14, 16))
        self.assertEqual(st2["last_status"], "SKIPPED_OVERLAP")
        self.assertIn("pipe_daily_race", st2["last_skip_reason"] or "")

    def test_trigger_success_dedup_weekend_and_disabled(self):
        calls = []

        def fake_starter(**kwargs):
            calls.append(kwargs)
            return ("pipe_daily_20270104_1115", "QUEUED")

        sched = self._make_scheduler(starter=fake_starter)

        # Hafta sonu tetiklenmez
        res_wknd = sched.trigger_if_due(_ist(2027, 1, 9, 11, 15))
        self.assertFalse(res_wknd["triggered"])
        self.assertEqual(res_wknd["status"], "WEEKEND")

        # Normal tetikleme
        res_ok = sched.trigger_if_due(_ist(2027, 1, 4, 11, 15))
        self.assertTrue(res_ok["triggered"])
        self.assertEqual(res_ok["run_id"], "pipe_daily_20270104_1115")
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0]["mode"], "daily")

        # Aynı pencerede tekrar tetiklenmez
        res_dup = sched.trigger_if_due(_ist(2027, 1, 4, 11, 15))
        self.assertFalse(res_dup["triggered"])
        self.assertEqual(res_dup["status"], "ALREADY_TRIGGERED")
        self.assertEqual(len(calls), 1)

        # Devre dışıyken tetiklenmez
        sched.set_enabled(False)
        res_dis = sched.trigger_if_due(_ist(2027, 1, 4, 14, 15))
        self.assertFalse(res_dis["triggered"])
        self.assertEqual(res_dis["status"], "DISABLED")
        self.assertEqual(len(calls), 1)

    def test_background_thread_does_not_autostart_in_unittest(self):
        started = weekday_scheduler.start()
        self.assertFalse(started)
        self.assertFalse(weekday_scheduler.is_running())


class TestAdminSchedulerEndpoints(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "scheduler_api.db"
        database.init_db(self.db_path)
        self.prev_db_path = weekday_scheduler._db_path
        weekday_scheduler._db_path = self.db_path
        self.headers = {"Authorization": f"Bearer {api_main.ADMIN_SECRET_TOKEN}"}
        self.client = TestClient(api_main.app)

    def tearDown(self):
        try:
            weekday_scheduler._db_path = self.prev_db_path
        finally:
            gc.collect()
            self.tmp.cleanup()

    def test_scheduler_status_and_toggle_auth_and_persistence(self):
        # 401 without token
        r_no_auth = self.client.get("/api/admin/scheduler/status")
        self.assertEqual(r_no_auth.status_code, 401)
        r_toggle_no_auth = self.client.post("/api/admin/scheduler/toggle", json={"enabled": False})
        self.assertEqual(r_toggle_no_auth.status_code, 401)

        # 401 with invalid token
        r_bad_auth = self.client.get(
            "/api/admin/scheduler/status",
            headers={"Authorization": "Bearer wrong-token"},
        )
        self.assertEqual(r_bad_auth.status_code, 401)

        # 200 with valid admin token
        r_status = self.client.get("/api/admin/scheduler/status", headers=self.headers)
        self.assertEqual(r_status.status_code, 200)
        data = r_status.json()
        for key in (
            "enabled",
            "running",
            "timezone",
            "windows",
            "next_run_at",
            "last_run_at",
            "last_run_id",
            "last_status",
            "last_skip_reason",
            "last_triggered_window",
        ):
            self.assertIn(key, data)
        self.assertEqual(data["timezone"], "Europe/Istanbul")
        self.assertEqual(data["windows"], ["11:15", "14:15", "16:45"])
        self.assertFalse(data["running"])

        # Toggle OFF -> persists in system_settings
        r_off = self.client.post(
            "/api/admin/scheduler/toggle",
            headers=self.headers,
            json={"enabled": False},
        )
        self.assertEqual(r_off.status_code, 200)
        self.assertFalse(r_off.json()["enabled"])

        r_after_off = self.client.get("/api/admin/scheduler/status", headers=self.headers)
        self.assertEqual(r_after_off.status_code, 200)
        self.assertFalse(r_after_off.json()["enabled"])

        # Verify persisted row directly in DB
        with closing(database.get_connection(self.db_path)) as conn:
            row = conn.execute(
                "SELECT value FROM system_settings WHERE key = ?;",
                (AUTO_PIPELINE_SETTING_KEY,),
            ).fetchone()
        self.assertIsNotNone(row)
        self.assertEqual(row["value"], "false")

        # Toggle ON -> persists
        r_on = self.client.post(
            "/api/admin/scheduler/toggle",
            headers=self.headers,
            json={"enabled": True},
        )
        self.assertEqual(r_on.status_code, 200)
        self.assertTrue(r_on.json()["enabled"])


if __name__ == "__main__":
    unittest.main()
