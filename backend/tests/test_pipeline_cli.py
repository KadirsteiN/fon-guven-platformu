"""
14 Adımlı TEFAS Veri Hattı CLI, QUEUED Run Devralma ve PostgreSQL Diyalekt Güvenlik Testleri
Dosya: backend/tests/test_pipeline_cli.py
"""

from __future__ import annotations

from contextlib import closing, redirect_stdout
from datetime import date
from decimal import Decimal
import gc
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import database
from ingestion import cli
from ingestion.gates import STEP_DEFINITIONS, StagingCandidate
import ingestion.pipeline as pipeline_mod
import ingestion.store as store
from ingestion.tefas_bulk_client import BulkFetchBatch, SecondaryCheckOutcome


class _FakeBulkClient:
    def __init__(self, batch: BulkFetchBatch):
        self.batch = batch

    def fetch_bulk(self, **_kwargs) -> BulkFetchBatch:
        return self.batch

    def fetch_secondary_channel(self, _fund_code: str, _target_date=None) -> SecondaryCheckOutcome:
        return SecondaryCheckOutcome(status="UNAVAILABLE", reason="MOCK")

    def close(self) -> None:
        pass


def _make_row(code: str, p_date: str, price_str: str) -> dict:
    p_dec = Decimal(price_str)
    units = Decimal("1000000")
    tv = (p_dec * units).quantize(Decimal("0.01"))
    return {
        "fonKodu": code,
        "fonUnvan": f"{code} TEST FONU",
        "tarih": p_date,
        "fiyat": p_dec,
        "tedPaySayisi": units,
        "portfoyBuyukluk": tv,
        "kisiSayisi": Decimal("250"),
        "_api_fund_type": "YAT",
        "_source": "TEFAS_BULK_API",
    }


class _FakePostgresCursor:
    def __init__(self, conn: "FakePostgresConnection"):
        self._conn = conn
        self._rows = []

    def execute(self, sql: str, params=()):
        self._conn.executed.append((sql, params))
        sql_upper = sql.upper()
        if "RETURNING ID" in sql_upper:
            self._rows = [{"id": 77}]
        elif "FROM FUND_PRICES FP" in sql_upper:
            self._rows = [{"fund_code": "TI3", "date": "2026-12-23", "p": "0.085306"}]
        elif "FROM FUND_PRICES" in sql_upper and "DATE IN" in sql_upper:
            self._rows = [{"fund_code": "TRL", "date": "2026-12-23", "p": "1.423250"}]
        elif "FROM FUND_PRICES" in sql_upper and "ORDER BY DATE DESC" in sql_upper:
            self._rows = [
                {
                    "fund_code": "TI3",
                    "date": "2026-12-24",
                    "p": "0.085306",
                    "source": "TEFAS_BULK_API",
                    "verification_status": "VERIFIED",
                }
            ]
        elif "INFORMATION_SCHEMA.TABLES" in sql_upper:
            self._rows = [{"?column?": 1}]
        elif "SELECT RUN_ID FROM PIPELINE_RUNS" in sql_upper:
            self._rows = [{"run_id": "vercel_queued_1"}]
        else:
            self._rows = []
        return self

    def executemany(self, sql: str, seq_of_params):
        self._conn.executed.append((sql, list(seq_of_params)))
        self._rows = []
        return self

    def fetchone(self):
        return self._rows[0] if self._rows else None

    def fetchall(self):
        return list(self._rows)

    def close(self):
        pass


class FakePostgresConnection:
    """is_postgres_connection() tarafından PostgreSQL bağlantısı olarak tanınan sahte bağlantı."""

    def __init__(self):
        self.executed = []
        self.committed = 0
        self.rolled_back = 0
        self.closed = False

    def cursor(self):
        return _FakePostgresCursor(self)

    def commit(self):
        self.committed += 1

    def rollback(self):
        self.rolled_back += 1

    def close(self):
        self.closed = True


class TestPipelineCli(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "cli_test.db"
        database.init_db(self.db_path)

    def tearDown(self):
        database.invalidate_cache()
        gc.collect()
        self.tmp.cleanup()

    def test_cli_arg_parsing_and_invalid_mode_rejection(self):
        parser = cli.build_parser()
        args = parser.parse_args(
            ["--mode", "backfill", "--days", "30", "--run-id", "pipe_123", "--funds", "aft, tte"]
        )
        self.assertEqual(args.mode, "backfill")
        self.assertEqual(args.days, 30)
        self.assertEqual(args.run_id, "pipe_123")
        self.assertEqual(cli._parse_funds(args.funds), ["AFT", "TTE"])

        with redirect_stdout(io.StringIO()), self.assertRaises(SystemExit) as ctx:
            with patch("sys.stderr", new_callable=io.StringIO):
                parser.parse_args(["--mode", "invalid_mode"])
        self.assertNotEqual(ctx.exception.code, 0)

    def test_auto_enables_postgresql_when_db_path_omitted(self):
        with patch.dict(
            os.environ,
            {"DATABASE_URL": "postgresql://user:pass@host/db?sslmode=require"},
            clear=False,
        ):
            os.environ.pop("DB_ENGINE", None)
            cli._maybe_enable_postgres(None)
            self.assertEqual(os.environ.get("DB_ENGINE"), "postgresql")

        with patch.dict(
            os.environ,
            {"DATABASE_URL": "postgresql://user:pass@host/db?sslmode=require"},
            clear=False,
        ):
            os.environ.pop("DB_ENGINE", None)
            cli._maybe_enable_postgres(self.db_path)
            self.assertIsNone(os.environ.get("DB_ENGINE"))

    def test_adopt_queued_run_transitions_to_running_and_completed_exit_0(self):
        queued_id = "vercel_queued_adopt_1"
        # Simulate Vercel creating a QUEUED row without pre-creating pipeline_step_logs
        with closing(database.get_connection(self.db_path)) as conn:
            conn.execute(
                """
                INSERT INTO pipeline_runs (
                    run_id, mode, status, started_at
                ) VALUES (?, 'daily', 'QUEUED', '2026-12-24T08:00:00+00:00');
                """,
                (queued_id,),
            )
            conn.commit()

        observed_statuses = []
        orig_update_step = pipeline_mod.update_step_log

        def _spy_step(run_id, step_no, **kwargs):
            if step_no == 1 and kwargs.get("status") == "RUNNING":
                cur_detail = store.get_pipeline_run_detail(run_id, db_path=self.db_path)
                observed_statuses.append(cur_detail["run"]["status"])
            return orig_update_step(run_id, step_no, **kwargs)

        batch = BulkFetchBatch(
            status="OK",
            rows=[
                _make_row("TI3", "2026-12-24", "0.085306"),
                _make_row("TRL", "2026-12-24", "1.423250"),
            ],
            fund_types_queried=["YAT"],
            date_from="2026-12-24",
            date_to="2026-12-24",
        )
        readback = lambda code: {
            "prices": [
                {
                    "date": "2026-12-24",
                    "price_decimal": "0.085306" if code == "TI3" else "1.423250",
                }
            ]
        }

        buf = io.StringIO()
        with patch.object(pipeline_mod, "update_step_log", side_effect=_spy_step), redirect_stdout(buf):
            rc = cli.main(
                ["--mode", "daily", "--run-id", queued_id, "--db-path", str(self.db_path)],
                pipeline_kwargs={
                    "bulk_client": _FakeBulkClient(batch),
                    "canary_funds": ("TI3",),
                    "api_readback_fetcher": readback,
                    "today_date": date(2026, 12, 24),
                },
            )

        self.assertEqual(rc, 0)
        self.assertEqual(observed_statuses, ["RUNNING"])

        out = json.loads(buf.getvalue())
        self.assertEqual(out["run_id"], queued_id)
        self.assertEqual(out["status"], "COMPLETED")
        self.assertEqual(out["published_count"], 2)
        self.assertEqual(len(out["steps"]), len(STEP_DEFINITIONS))

        samples = {s["fund_code"]: s["api_price_decimal"] for s in out["readback_samples"]}
        self.assertEqual(samples["TI3"], "0.085306")
        self.assertEqual(samples["TRL"], "1.423250")

        with closing(database.get_connection(self.db_path)) as conn:
            rows = conn.execute(
                "SELECT fund_code, price_decimal FROM fund_prices ORDER BY fund_code;"
            ).fetchall()
        self.assertEqual([(r["fund_code"], r["price_decimal"]) for r in rows], [("TI3", "0.085306"), ("TRL", "1.423250")])

    def test_verify_only_cli_preserves_6_decimals_and_does_not_publish(self):
        batch = BulkFetchBatch(
            status="OK",
            rows=[
                _make_row("TI3", "2026-12-24", "0.085306"),
                _make_row("TRL", "2026-12-24", "1.423250"),
            ],
            fund_types_queried=["YAT"],
        )
        buf = io.StringIO()
        with redirect_stdout(buf):
            rc = cli.main(
                ["--mode", "verify_only", "--funds", "TI3,TRL", "--db-path", str(self.db_path)],
                pipeline_kwargs={
                    "bulk_client": _FakeBulkClient(batch),
                    "canary_funds": ("TI3",),
                    "today_date": date(2026, 12, 24),
                },
            )

        self.assertEqual(rc, 0)
        out = json.loads(buf.getvalue())
        self.assertEqual(out["status"], "COMPLETED")
        self.assertEqual(out["published_count"], 0)
        self.assertEqual(out["passed_count"], 2)

        with closing(database.get_connection(self.db_path)) as conn:
            cnt = conn.execute("SELECT COUNT(*) FROM fund_prices;").fetchone()[0]
            staged = conn.execute(
                "SELECT fund_code, price_decimal FROM fund_prices_staging ORDER BY fund_code;"
            ).fetchall()
        self.assertEqual(cnt, 0)
        self.assertEqual(
            [(r["fund_code"], r["price_decimal"]) for r in staged],
            [("TI3", "0.085306"), ("TRL", "1.423250")],
        )

    def test_aborted_source_blocked_returns_exit_1(self):
        blocked_batch = BulkFetchBatch(
            status="SOURCE_BLOCKED",
            rows=[],
            http_status=403,
            content_type="text/html",
            block_reason="WAF_BLOCK",
        )
        buf = io.StringIO()
        with redirect_stdout(buf):
            rc = cli.main(
                ["--mode", "daily", "--db-path", str(self.db_path)],
                pipeline_kwargs={
                    "bulk_client": _FakeBulkClient(blocked_batch),
                    "today_date": date(2026, 12, 24),
                },
            )
        self.assertEqual(rc, 1)
        out = json.loads(buf.getvalue())
        self.assertEqual(out["status"], "ABORTED_SOURCE_BLOCKED")

    def test_failed_exception_returns_exit_1(self):
        class _BoomClient:
            def fetch_bulk(self, **_kwargs):
                raise RuntimeError("boom")

            def close(self):
                pass

        buf = io.StringIO()
        with redirect_stdout(buf):
            rc = cli.main(
                ["--mode", "daily", "--db-path", str(self.db_path)],
                pipeline_kwargs={
                    "bulk_client": _BoomClient(),
                    "today_date": date(2026, 12, 24),
                },
            )
        self.assertEqual(rc, 1)
        out = json.loads(buf.getvalue())
        self.assertEqual(out["status"], "FAILED")
        self.assertIn("boom", out["error"])

    def test_postgres_dialect_safety_and_schema_bootstrap(self):
        fake_pg = FakePostgresConnection()
        fake_psycopg2 = MagicMock()
        fake_psycopg2.connect.return_value = fake_pg
        fake_cursor_cls = object()
        dsn = "postgresql://u:p@ep-test.neon.tech/neondb?sslmode=require&channel_binding=require"

        store._INITIALIZED_PG_DSNS.clear()
        with patch.dict(os.environ, {"DATABASE_URL": dsn, "DB_ENGINE": "postgresql"}, clear=False), \
             patch.object(store, "psycopg2", fake_psycopg2), \
             patch.object(store, "RealDictCursor", fake_cursor_cls):
            cand = StagingCandidate(
                fund_code="TI3",
                fund_title="IS PORTFOY PARA PIYASASI FONU",
                fund_type="YAT",
                api_fund_type="YAT",
                date="2026-12-24",
                raw_row={},
                source="TEFAS_BULK_API",
                raw_hash="abc",
                price_decimal=Decimal("0.085306"),
                price_str="0.085306",
                total_value_decimal=Decimal("85306.00"),
                unit_count_decimal=Decimal("1000000.000000"),
                investor_count=100,
            )

            qid = store.insert_quarantine_row(
                "run_pg_1",
                cand,
                {"step_no": 7, "gate": "internal_math_check", "severity": "HIGH", "reason": "MATH_BROKEN"},
            )
            self.assertEqual(qid, 77)

            published = store.atomic_publish_clean_rows("run_pg_1", [cand])
            self.assertEqual(published, 1)

            prev_map = store.load_prev_verified_map()
            self.assertEqual(prev_map["TI3"], ("2026-12-23", Decimal("0.085306")))

            existing_map = store.load_existing_price_map(["2026-12-23"])
            self.assertEqual(existing_map[("TRL", "2026-12-23")], Decimal("1.423250"))

            active_id = store.find_active_write_run()
            self.assertEqual(active_id, "vercel_queued_1")

            latest = store.load_latest_fund_price("TI3")
            self.assertEqual(latest["price_decimal"], "0.085306")

        # Assert DSN stripped channel_binding=require
        called_dsn = fake_psycopg2.connect.call_args_list[0].args[0]
        self.assertNotIn("channel_binding", called_dsn)
        self.assertIn("sslmode=require", called_dsn)

        all_sqls = [sql for (sql, _p) in fake_pg.executed]
        joined_upper = "\n".join(all_sqls).upper()

        # Zero SQLite-only syntax
        self.assertNotIn("BEGIN IMMEDIATE", joined_upper)
        self.assertNotIn("SQLITE_MASTER", joined_upper)
        for sql in all_sqls:
            # Strip single-quoted literals before checking for '?'
            self.assertNotIn("?", sql)

        # RETURNING id used on quarantine insert
        self.assertTrue(
            any("INSERT INTO FUND_PRICES_QUARANTINE" in s.upper() and "RETURNING ID" in s.upper() for s in all_sqls)
        )

        # Live Neon fund_prices ALTER TABLE statements ran once
        for col in ("PRICE_DECIMAL", "UNIT_COUNT", "VERIFICATION_STATUS", "LAST_RUN_ID"):
            self.assertIn(f"ALTER TABLE FUND_PRICES ADD COLUMN IF NOT EXISTS {col}", joined_upper)

        # All 8 operational tables created
        for tbl in (
            "FUND_PRICE_AUDIT_LOGS",
            "AUDIT_RUNS",
            "AUDIT_FINDINGS",
            "PIPELINE_RUNS",
            "PIPELINE_STEP_LOGS",
            "FUND_PRICES_STAGING",
            "FUND_PRICES_QUARANTINE",
            "PRICE_REVISION_LOGS",
        ):
            self.assertIn(f"CREATE TABLE IF NOT EXISTS {tbl}", joined_upper)

        # atomic_publish_clean_rows passed Decimal (not float) for price and str for price_decimal
        fp_inserts = [
            params for (sql, params) in fake_pg.executed
            if "INSERT INTO FUND_PRICES (" in sql.upper()
        ]
        self.assertEqual(len(fp_inserts), 1)
        fp_params = fp_inserts[0]
        self.assertIsInstance(fp_params[2], Decimal)
        self.assertEqual(fp_params[2], Decimal("0.085306"))
        self.assertEqual(fp_params[3], "0.085306")
        self.assertIsInstance(fp_params[5], Decimal)

        # Schema initialized only once across multiple connections to same DSN
        alter_count = sum(1 for s in all_sqls if "ALTER TABLE FUND_PRICES ADD COLUMN IF NOT EXISTS PRICE_DECIMAL" in s.upper())
        self.assertEqual(alter_count, 1)

    def test_step14_postgres_readback_http_and_store_fallback(self):
        # 1) API_READBACK_URL HTTP mode preserves exact 6 decimals via parse_float=Decimal
        fake_body = json.dumps({"prices": [{"date": "2026-12-24", "price": 0.085306, "price_decimal": "0.085306"}]}).encode("utf-8")

        class _FakeResp:
            status = 200

            def read(self):
                return fake_body

            def __enter__(self):
                return self

            def __exit__(self, *_a):
                return False

        with patch.object(pipeline_mod, "urlopen", return_value=_FakeResp()) as mock_open:
            payload = pipeline_mod._http_api_readback("https://example.vercel.app", "TI3")
        self.assertEqual(mock_open.call_args.args[0].full_url, "https://example.vercel.app/api/funds/TI3")
        self.assertEqual(payload["prices"][0]["price"], Decimal("0.085306"))
        self.assertEqual(payload["prices"][0]["price_decimal"], "0.085306")

        # 2) Store fallback when API_READBACK_URL is unset
        with patch.object(
            pipeline_mod,
            "load_latest_fund_price",
            return_value={"fund_code": "TRL", "date": "2026-12-24", "price_decimal": "1.423250"},
        ):
            rb = pipeline_mod._postgres_store_readback("TRL")
        self.assertEqual(pipeline_mod._extract_latest_api_price(rb), ("2026-12-24", "1.423250"))


if __name__ == "__main__":
    unittest.main()
