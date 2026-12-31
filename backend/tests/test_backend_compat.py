"""
Backend Uyumluluk Testleri: tzdata fallback, PostgreSQL/SQLite diyalekt koruması,
/api/admin/system/health metadata alanları ve CORS OPTIONS preflight doğrulaması.
Dosya: backend/tests/test_backend_compat.py
"""

from __future__ import annotations

from contextlib import closing, redirect_stderr, redirect_stdout
from datetime import datetime, timedelta, timezone
import gc
import io
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfoNotFoundError

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient

import database
import main
from audit_agent.storage import get_audit_reports_health, list_audit_runs
from ingestion import scheduler as sched_mod


class _FakePsycopgCursor:
    def __init__(self, conn: "_FakePsycopgConn") -> None:
        self._conn = conn

    def execute(self, sql: str, params=()):
        self._conn.executed.append((sql, tuple(params)))
        return self

    def executemany(self, sql: str, seq):
        rows = list(seq)
        self._conn.executed.append((sql, tuple(rows)))
        return self

    def fetchone(self):
        return (1,)

    def fetchall(self):
        return []


class _FakePsycopgConn:
    __module__ = "psycopg2.extensions"

    def __init__(self) -> None:
        self.executed = []

    def cursor(self):
        return _FakePsycopgCursor(self)

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        pass


class TestTimezoneFallback(unittest.TestCase):
    def test_load_istanbul_tz_fallback_on_zoneinfo_not_found(self):
        with patch.object(sched_mod, "ZoneInfo", side_effect=ZoneInfoNotFoundError("Europe/Istanbul")):
            tz = sched_mod._load_istanbul_tz()
        self.assertIsInstance(tz, timezone)
        self.assertEqual(tz.utcoffset(datetime(2026, 12, 31, 12, 0, tzinfo=tz)), timedelta(hours=3))

    def test_load_istanbul_tz_fallback_when_zoneinfo_none(self):
        with patch.object(sched_mod, "ZoneInfo", None):
            tz = sched_mod._load_istanbul_tz()
        self.assertEqual(tz, timezone(timedelta(hours=3)))


class TestDatabaseDialectHelpers(unittest.TestCase):
    def tearDown(self) -> None:
        gc.collect()

    def test_get_active_db_mode_and_is_postgres_primary(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("DB_ENGINE", None)
            os.environ.pop("DB_MODE", None)
            os.environ.pop("USE_POSTGRES_PRIMARY", None)
            self.assertEqual(database.get_active_db_mode(), "sqlite")
            self.assertFalse(database.is_postgres_primary())

        with patch.dict(os.environ, {"DB_ENGINE": "postgresql"}, clear=False):
            self.assertEqual(database.get_active_db_mode(), "postgresql")
            self.assertTrue(database.is_postgres_primary())
            # Explicit SQLite db_path always resolves to sqlite for safe tests/CLI
            self.assertEqual(database.get_active_db_mode(Path("local.db")), "sqlite")
            self.assertFalse(database.is_postgres_primary(Path("local.db")))

        with patch.dict(os.environ, {"USE_POSTGRES_PRIMARY": "true"}, clear=False):
            os.environ.pop("DB_ENGINE", None)
            os.environ.pop("DB_MODE", None)
            self.assertEqual(database.get_active_db_mode(), "postgresql")

    def test_pg_query_warning_prints_to_stderr_not_stdout(self):
        fake_conn = MagicMock()
        fake_cur = MagicMock()
        fake_cur.__enter__.return_value = fake_cur
        fake_cur.__exit__.return_value = False
        fake_cur.execute.side_effect = RuntimeError("simulated pg failure")
        fake_conn.cursor.return_value = fake_cur

        fake_pool = MagicMock()
        fake_pool.getconn.return_value = fake_conn

        out_buf = io.StringIO()
        err_buf = io.StringIO()
        with (
            patch.object(database, "get_pg_pool", return_value=fake_pool),
            redirect_stdout(out_buf),
            redirect_stderr(err_buf),
        ):
            rows = database.pg_query("SELECT 1;")

        self.assertEqual(rows, [])
        self.assertEqual(out_buf.getvalue(), "")
        self.assertIn("[NEON PG SORGU UYARISI]", err_buf.getvalue())
        fake_conn.rollback.assert_called_once()
        fake_pool.putconn.assert_called_once_with(fake_conn)

    def test_dialect_guards_never_emit_sqlite_syntax_on_postgres_conn(self):
        pg_conn = _FakePsycopgConn()
        self.assertTrue(database.is_postgres_connection(pg_conn))

        database.begin_write_transaction(pg_conn)
        self.assertEqual(pg_conn.executed, [])

        exists = database.db_table_exists(pg_conn, "pipeline_runs")
        self.assertTrue(exists)
        sql_text, params = pg_conn.executed[-1]
        self.assertIn("information_schema.tables", sql_text)
        self.assertNotIn("sqlite_master", sql_text)
        self.assertNotIn("PRAGMA", sql_text.upper())
        self.assertNotIn("?", sql_text)
        self.assertEqual(params, ("pipeline_runs",))

        adapted = database.adapt_sql_placeholders(
            "SELECT * FROM t WHERE a = ? AND note = 'why?' AND b = ?",
            is_pg=True,
        )
        self.assertEqual(adapted, "SELECT * FROM t WHERE a = %s AND note = 'why?' AND b = %s")


class TestSystemHealthAndCorsCompat(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "compat_test.db"
        database.init_db(self.db_path)
        self.client = TestClient(main.app)
        self.headers = {"Authorization": f"Bearer {main.ADMIN_SECRET_TOKEN}"}

    def tearDown(self) -> None:
        self.client.close()
        self.tmp.cleanup()
        gc.collect()

    def test_system_health_sqlite_includes_build_metadata(self):
        with (
            patch.object(database, "DB_PATH", self.db_path),
            patch.object(main, "load_snapshot_into_db", return_value=None),
            patch.dict(os.environ, {"RENDER_GIT_COMMIT": "abc123def456"}, clear=False),
        ):
            res = self.client.get("/api/admin/system/health", headers=self.headers)

        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["db_engine"], "sqlite")
        self.assertEqual(data["backend_mode"], "fastapi-sqlite")
        self.assertEqual(data["git_commit"], "abc123def456")
        self.assertEqual(data["build_version"], main.app.version)
        self.assertEqual(data["status"], "HEALTHY")

    def test_system_health_postgres_mode_zero_pragma_or_sqlite_master(self):
        executed_sql = []
        core_tables = list(main.HEALTH_TRACKED_TABLES)
        req_indexes = list(main.REQUIRED_COMPOSITE_INDEXES)

        def fake_pg_query(sql: str, params=(), fetch: bool = True):
            executed_sql.append(sql)
            low = sql.lower()
            self.assertNotIn("pragma", low)
            self.assertNotIn("sqlite_master", low)
            if "information_schema.tables" in low:
                return [{"name": t} for t in core_tables]
            if "pg_indexes" in low:
                return [{"name": i} for i in req_indexes]
            if "information_schema.columns" in low:
                # Simulate live Neon fund_prices schema (no verification_status column)
                return [{"name": "id"}, {"name": "fund_code"}, {"name": "date"}, {"name": "price"}, {"name": "source"}]
            if "from pipeline_runs" in low:
                return [{"ts": "2026-12-31T10:00:00Z"}]
            if "from fund_prices_quarantine" in low:
                return [{"c": 3}]
            if "count(distinct fund_code)" in low:
                return [{"c": 60}]
            if "count(*)" in low:
                return [{"c": 5}]
            return []

        with (
            patch.dict(os.environ, {"DB_ENGINE": "postgresql", "GIT_COMMIT": "pgcommit999"}, clear=False),
            patch.object(main, "pg_query", side_effect=fake_pg_query),
            patch.object(database, "pg_query", side_effect=fake_pg_query),
            patch("audit_agent.storage.pg_query", side_effect=fake_pg_query),
        ):
            res = self.client.get("/api/admin/system/health", headers=self.headers)
            audit_health = get_audit_reports_health()
            audit_runs = list_audit_runs(limit=10)

        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["status"], "HEALTHY")
        self.assertEqual(data["db_engine"], "postgresql")
        self.assertEqual(data["backend_mode"], "fastapi-postgres")
        self.assertEqual(data["wal_mode"], "postgresql-mvcc")
        self.assertEqual(data["git_commit"], "pgcommit999")
        self.assertEqual(data["build_version"], main.app.version)
        self.assertEqual(data["open_quarantine_count"], 3)
        self.assertEqual(data["verified_funds_count"], 60)
        self.assertEqual(data["last_successful_pipeline_at"], "2026-12-31T10:00:00Z")

        self.assertEqual(audit_health["db_engine"], "postgresql")
        self.assertEqual(audit_health["status"], "ok")
        self.assertEqual(audit_runs, [])
        self.assertTrue(len(executed_sql) > 0)
        for q in executed_sql:
            self.assertNotIn("pragma", q.lower())
            self.assertNotIn("sqlite_master", q.lower())
            self.assertNotIn("begin immediate", q.lower())

    def test_cors_preflight_options_for_admin_endpoints(self):
        origin = main.ALLOWED_ORIGINS[0]
        endpoints = [
            ("/api/admin/system/health", "GET"),
            ("/api/admin/scheduler/status", "GET"),
            ("/api/admin/scheduler/toggle", "POST"),
            ("/api/admin/audit-reports", "GET"),
            ("/api/admin/pipeline/runs", "GET"),
        ]
        for path, method in endpoints:
            with self.subTest(path=path, method=method):
                res = self.client.options(
                    path,
                    headers={
                        "Origin": origin,
                        "Access-Control-Request-Method": method,
                        "Access-Control-Request-Headers": "Authorization, X-Admin-Token, Content-Type",
                    },
                )
                self.assertEqual(res.status_code, 200, f"Preflight failed for {path}: {res.text}")
                self.assertEqual(res.headers.get("access-control-allow-origin"), origin)
                allow_methods = res.headers.get("access-control-allow-methods", "")
                self.assertIn("OPTIONS", allow_methods)
                self.assertIn(method, allow_methods)
                allow_headers = res.headers.get("access-control-allow-headers", "").lower()
                self.assertIn("authorization", allow_headers)
                self.assertIn("x-admin-token", allow_headers)
                self.assertIn("content-type", allow_headers)


if __name__ == "__main__":
    unittest.main()
