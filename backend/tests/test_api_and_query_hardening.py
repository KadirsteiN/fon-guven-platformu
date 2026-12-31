"""
API, Veritabanı, WAL, Bileşik İndeks & Sorgu Sertleştirme Test Paketi
Dosya: backend/tests/test_api_and_query_hardening.py
"""

from __future__ import annotations

from contextlib import closing
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
import gc
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import audit_agent.storage as audit_storage
import database
import ingestion.store as ingestion_store
import main as api_main

REQUIRED_INDEXES = (
    "idx_fund_prices_code_date_desc",
    "idx_fund_prices_date_desc",
    "idx_pipeline_steps_run_round_step",
    "idx_quarantine_res_run",
    "idx_audit_findings_rep_sev",
)


class TestApiAndQueryHardening(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "api_hardening.db"
        database.init_db(self.db_path)
        self.db_redirect = lambda db_path=None: database.get_connection(db_path or self.db_path)
        self.headers = {"Authorization": f"Bearer {api_main.ADMIN_SECRET_TOKEN}"}
        self.client = TestClient(api_main.app)

    def tearDown(self):
        database.invalidate_cache()
        gc.collect()
        self.tmp.cleanup()

    def _seed_fund(self, code: str, title: str, ftype: str) -> None:
        with closing(database.get_connection(self.db_path)) as conn:
            conn.execute(
                "INSERT OR REPLACE INTO funds (fund_code, fund_title, fund_type) VALUES (?, ?, ?);",
                (code, title, ftype),
            )
            conn.commit()

    def _seed_price(
        self,
        code: str,
        p_date: str,
        price_str: str,
        *,
        source: str = "TEFAS_BULK_API",
        verification_status: str = "VERIFIED",
        total_value: float = 1000000.0,
        unit_count: str = "1000000.000000",
        investor_count: int = 123,
    ) -> None:
        with closing(database.get_connection(self.db_path)) as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO fund_prices (
                    fund_code, date, price, price_decimal,
                    total_value, unit_count, investor_count,
                    source, verification_status, last_run_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'seed-test');
                """,
                (
                    code,
                    p_date,
                    float(price_str),
                    price_str,
                    total_value,
                    unit_count,
                    investor_count,
                    source,
                    verification_status,
                ),
            )
            conn.commit()

    def _patch_env(self):
        return (
            patch.object(database, "DB_PATH", self.db_path),
            patch.object(audit_storage, "get_connection", self.db_redirect),
            patch.object(ingestion_store, "get_connection", self.db_redirect),
            patch.object(api_main, "load_snapshot_into_db", lambda **_kw: None),
        )

    def test_sqlite_wal_pragmas_and_memory_graceful(self):
        with closing(database.get_connection(self.db_path)) as conn:
            jm = conn.execute("PRAGMA journal_mode;").fetchone()[0]
            bt = conn.execute("PRAGMA busy_timeout;").fetchone()[0]
            fk = conn.execute("PRAGMA foreign_keys;").fetchone()[0]
            sync = conn.execute("PRAGMA synchronous;").fetchone()[0]

        self.assertEqual(str(jm).lower(), "wal")
        self.assertGreaterEqual(int(bt), 5000)
        self.assertEqual(int(fk), 1)
        # synchronous NORMAL == 1
        self.assertEqual(int(sync), 1)

        # :memory: bağlantı gracefully çalışmalı
        with closing(database.get_connection(Path(":memory:"))) as mem_conn:
            self.assertEqual(int(mem_conn.execute("PRAGMA foreign_keys;").fetchone()[0]), 1)
            self.assertGreaterEqual(int(mem_conn.execute("PRAGMA busy_timeout;").fetchone()[0]), 5000)

    def test_composite_indexes_exist_and_explain_query_plan_uses_idx(self):
        self._seed_fund("TI3", "Is Portfoy Para Piyasasi", "Para Piyasası")
        for i in range(10):
            d = (date(2026, 12, 1) + timedelta(days=i)).isoformat()
            self._seed_price("TI3", d, f"0.0853{i:02d}")

        with closing(database.get_connection(self.db_path)) as conn:
            existing = {
                r[0]
                for r in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='index';"
                ).fetchall()
            }
            for idx_name in REQUIRED_INDEXES:
                self.assertIn(idx_name, existing, f"Eksik indeks: {idx_name}")

            plan_rows = conn.execute(
                """
                EXPLAIN QUERY PLAN
                SELECT fund_code, date, price_decimal
                FROM fund_prices
                WHERE fund_code = ?
                ORDER BY date DESC
                LIMIT 30;
                """,
                ("TI3",),
            ).fetchall()
            plan_text = " ".join(str(r[-1]) for r in plan_rows)
            self.assertIn(
                "idx_fund_prices_code_date_desc",
                plan_text,
                f"Beklenen indeks kullanılmadı! Plan: {plan_text}",
            )

    def test_end_to_end_6_decimal_precision_trailing_zeros(self):
        today = date.today()
        d_prev = (today - timedelta(days=1)).isoformat()
        d_now = today.isoformat()

        cases = [
            ("TRL", "Trailing Zero Fonu", "1.423250", "1.400000"),
            ("TI3", "Para Piyasasi Fonu", "0.085306", "0.085200"),
            ("MIN", "Mini Fiyat Fonu", "0.000100", "0.000090"),
        ]
        for code, title, p_now, p_prev in cases:
            self._seed_fund(code, title, "YAT")
            self._seed_price(code, d_prev, p_prev)
            self._seed_price(code, d_now, p_now)

        p1, p2, p3, p4 = self._patch_env()
        with p1, p2, p3, p4, patch.object(api_main, "ensure_fund_prices_exist", lambda _codes: None):
            # 1) GET /api/funds
            r_list = self.client.get("/api/funds")
            self.assertEqual(r_list.status_code, 200)
            by_code = {item["fund_code"]: item for item in r_list.json()["funds"]}
            for code, _title, p_now, _p_prev in cases:
                self.assertEqual(by_code[code]["latest_price_decimal"], p_now)
                self.assertEqual(by_code[code]["newest"]["price_decimal"], p_now)

            # 2) GET /api/funds/{code}
            for code, _title, p_now, p_prev in cases:
                r_det = self.client.get(f"/api/funds/{code}")
                self.assertEqual(r_det.status_code, 200)
                det = r_det.json()
                self.assertEqual(det["newest"]["price_decimal"], p_now)
                self.assertEqual(det["oldest"]["price_decimal"], p_prev)
                self.assertEqual(det["prices"][-1]["price_decimal"], p_now)
                self.assertEqual(det["prices"][0]["price_decimal"], p_prev)

            # 3) GET /api/funds/{code}/chart
            for code, _title, p_now, p_prev in cases:
                r_chart = self.client.get(f"/api/funds/{code}/chart?range=1m")
                self.assertEqual(r_chart.status_code, 200)
                ch = r_chart.json()
                self.assertEqual(ch["summary"]["latest_price_decimal"], p_now)
                self.assertEqual(ch["summary"]["previous_price_decimal"], p_prev)
                self.assertEqual(ch["points"][-1]["price_decimal"], p_now)
                self.assertEqual(ch["points"][0]["price_decimal"], p_prev)

    def test_funds_list_filter_sort_pagination_stale_and_synthetic_exclusion(self):
        today = date.today()
        d_now = today.isoformat()
        d_prev = (today - timedelta(days=1)).isoformat()
        d_stale = (today - timedelta(days=10)).isoformat()
        d_stale_prev = (today - timedelta(days=11)).isoformat()

        # AAA: yüksek fiyat, düşük günlük getiri (+%1)
        self._seed_fund("AAA", "Alfa Hisse Senedi Fonu", "Hisse Senedi")
        self._seed_price("AAA", (today - timedelta(days=2)).isoformat(), "9.900000")
        self._seed_price("AAA", d_prev, "10.000000")
        self._seed_price("AAA", d_now, "10.100000")

        # BBB: orta fiyat, yüksek günlük getiri (+%10), daha az gün
        self._seed_fund("BBB", "Beta Değişken Fonu", "Değişken")
        self._seed_price("BBB", d_prev, "5.000000")
        self._seed_price("BBB", d_now, "5.500000")

        # CCC: bayat veri (10 gün önce -> is_stale=True) + sentetik daha yeni satır gizlenmeli
        self._seed_fund("CCC", "Ceyhan Şeffaf Fonu", "Hisse Senedi")
        self._seed_price("CCC", d_stale_prev, "2.000000")
        self._seed_price("CCC", d_stale, "1.900000")
        self._seed_price("CCC", d_now, "99.000000", source="TEFAS_FALLBACK_SEED")

        # SYN: yalnızca sentetik satırı olan fon listeden tamamen dışlanmalı
        self._seed_fund("SYN", "Sentetik Fon", "YAT")
        self._seed_price("SYN", d_now, "1.000000", source="TEFAS_FALLBACK_SEED")
        self._seed_price("SYN", d_prev, "1.000000", source="MANUAL_SYNTHETIC_FIX")

        # EMP: hiç fiyat satırı olmayan fon dışlanmalı
        self._seed_fund("EMP", "Boş Fon", "YAT")

        p1, p2, p3, p4 = self._patch_env()
        with p1, p2, p3, p4:
            r_all = self.client.get("/api/funds")
            self.assertEqual(r_all.status_code, 200)
            body = r_all.json()
            self.assertEqual(body["total_count"], 3)
            self.assertEqual(body["count"], 3)
            codes = [f["fund_code"] for f in body["funds"]]
            self.assertEqual(codes, ["AAA", "BBB", "CCC"])
            self.assertNotIn("SYN", codes)
            self.assertNotIn("EMP", codes)

            by_code = {f["fund_code"]: f for f in body["funds"]}
            self.assertEqual(by_code["AAA"]["daily_change_pct"], "1.0000")
            self.assertFalse(by_code["AAA"]["is_stale"])
            self.assertEqual(by_code["BBB"]["daily_change_pct"], "10.0000")
            self.assertEqual(by_code["CCC"]["latest_price_decimal"], "1.900000")
            self.assertEqual(by_code["CCC"]["latest_date"], d_stale)
            self.assertTrue(by_code["CCC"]["is_stale"])

            # Search q (Turkish case-insensitive)
            r_q = self.client.get("/api/funds", params={"q": "şeffaf"})
            self.assertEqual(r_q.status_code, 200)
            self.assertEqual([f["fund_code"] for f in r_q.json()["funds"]], ["CCC"])

            # fund_type filter
            r_ft = self.client.get("/api/funds", params={"fund_type": "Hisse"})
            self.assertEqual(r_ft.status_code, 200)
            self.assertEqual([f["fund_code"] for f in r_ft.json()["funds"]], ["AAA", "CCC"])

            # Sort modes
            self.assertEqual(
                [f["fund_code"] for f in self.client.get("/api/funds?sort=price").json()["funds"]],
                ["AAA", "BBB", "CCC"],
            )
            self.assertEqual(
                [f["fund_code"] for f in self.client.get("/api/funds?sort=return").json()["funds"]],
                ["BBB", "AAA", "CCC"],
            )
            self.assertEqual(
                [f["fund_code"] for f in self.client.get("/api/funds?sort=days").json()["funds"]],
                ["AAA", "BBB", "CCC"],
            )
            self.assertEqual(
                [f["fund_code"] for f in self.client.get("/api/funds?sort=date").json()["funds"]],
                ["AAA", "BBB", "CCC"],
            )

            # Pagination
            r_page = self.client.get("/api/funds?sort=code&limit=1&offset=1")
            self.assertEqual(r_page.status_code, 200)
            self.assertEqual(r_page.json()["total_count"], 3)
            self.assertEqual(r_page.json()["count"], 1)
            self.assertEqual(r_page.json()["funds"][0]["fund_code"], "BBB")

    def test_chart_ranges_math_drawdown_validation_and_no_live_tefas(self):
        self._seed_fund("TST", "Grafik Test Fonu", "Hisse Senedi")
        latest = date(2026, 12, 20)
        # 500 günlük geçmiş + bilinen tepe/dip (max drawdown hesabı için)
        series = [
            (latest - timedelta(days=450), "1.000000"),
            (latest - timedelta(days=400), "1.200000"),
            (latest - timedelta(days=200), "1.500000"),
            (latest - timedelta(days=120), "1.600000"),
            (latest - timedelta(days=60), "2.000000"),   # high & peak
            (latest - timedelta(days=20), "1.500000"),   # drawdown = (1.5-2.0)/2.0 = -25.0000%
            (latest - timedelta(days=5), "1.800000"),
            (latest - timedelta(days=1), "1.750000"),
            (latest, "1.820000"),
        ]
        for dt, p_str in series:
            self._seed_price("TST", dt.isoformat(), p_str)

        # Synthetic-only fund -> 404 DATA_UNAVAILABLE
        self._seed_fund("SYN", "Sentetik Grafik Fonu", "YAT")
        self._seed_price("SYN", latest.isoformat(), "5.000000", source="TEFAS_FALLBACK_SEED")

        def _forbid_tefas(*_a, **_kw):
            raise AssertionError("Chart endpoint MUST NOT trigger live TEFAS fetch!")

        p1, p2, p3, p4 = self._patch_env()
        with p1, p2, p3, p4, \
             patch.object(api_main, "ensure_fund_prices_exist", _forbid_tefas), \
             patch("requests.get", _forbid_tefas), \
             patch("requests.post", _forbid_tefas):
            # All 7 ranges
            expected_counts = {
                "1w": 3,
                "1m": 4,
                "3m": 5,
                "6m": 6,
                "ytd": 7,
                "1y": 7,
                "all": 9,
            }
            for rng, exp_cnt in expected_counts.items():
                r = self.client.get(f"/api/funds/TST/chart?range={rng}")
                self.assertEqual(r.status_code, 200, f"range={rng} failed: {r.text}")
                data = r.json()
                self.assertEqual(data["range"], rng)
                self.assertEqual(data["summary"]["trading_days_count"], exp_cnt, f"range={rng}")
                self.assertEqual(data["summary"]["available_ranges"], ["1w", "1m", "3m", "6m", "ytd", "1y", "all"])

            # Exact drawdown & high/low on 6m
            r_6m = self.client.get("/api/funds/TST/chart?range=6m").json()
            self.assertEqual(r_6m["summary"]["period_high_price"], "2.000000")
            self.assertEqual(r_6m["summary"]["period_high_date"], (latest - timedelta(days=60)).isoformat())
            self.assertEqual(r_6m["summary"]["period_low_price"], "1.500000")
            self.assertEqual(r_6m["summary"]["period_low_date"], (latest - timedelta(days=20)).isoformat())
            self.assertEqual(r_6m["summary"]["max_drawdown_pct"], "-25.0000")

            # Custom start_date / end_date
            s_dt = (latest - timedelta(days=120)).isoformat()
            e_dt = (latest - timedelta(days=20)).isoformat()
            r_custom = self.client.get(f"/api/funds/TST/chart?start_date={s_dt}&end_date={e_dt}")
            self.assertEqual(r_custom.status_code, 200)
            c_body = r_custom.json()
            self.assertEqual(c_body["range"], "custom")
            self.assertEqual(len(c_body["points"]), 3)
            self.assertEqual(c_body["summary"]["period_start_price"], "1.600000")
            self.assertEqual(c_body["summary"]["period_end_price"], "1.500000")
            expected_ret = ((Decimal("1.500000") - Decimal("1.600000")) / Decimal("1.600000") * Decimal("100")).quantize(
                Decimal("0.0001"), rounding=ROUND_HALF_UP
            )
            self.assertEqual(c_body["summary"]["period_return_pct"], f"{expected_ret:.4f}")

            # Invalid range / dates -> 400
            self.assertEqual(self.client.get("/api/funds/TST/chart?range=2y").status_code, 400)
            self.assertEqual(self.client.get("/api/funds/TST/chart?start_date=2026-99-99").status_code, 400)
            self.assertEqual(self.client.get("/api/funds/TST/chart?end_date=bad-date").status_code, 400)
            self.assertEqual(
                self.client.get("/api/funds/TST/chart?start_date=2026-12-20&end_date=2026-12-01").status_code,
                400,
            )

            # Missing & synthetic-only fund -> 404 DATA_UNAVAILABLE
            for bad_code in ("MISSING99", "SYN"):
                r_404 = self.client.get(f"/api/funds/{bad_code}/chart")
                self.assertEqual(r_404.status_code, 404)
                self.assertEqual(r_404.json()["detail"]["code"], "DATA_UNAVAILABLE")

            # Stale flag check
            self._seed_fund("OLD", "Eski Fon", "YAT")
            self._seed_price("OLD", (date.today() - timedelta(days=9)).isoformat(), "1.234567")
            r_old = self.client.get("/api/funds/OLD/chart?range=all").json()
            self.assertTrue(r_old["summary"]["is_stale"])
            self.assertGreater(r_old["summary"]["data_age_days"], 4)

    def test_public_and_admin_system_health(self):
        self._seed_fund("TI3", "Is Portfoy", "Para Piyasası")
        self._seed_price("TI3", "2026-12-24", "0.085306", source="TEFAS_BULK_API", verification_status="VERIFIED")
        self._seed_fund("SYN", "Sentetik", "YAT")
        self._seed_price("SYN", "2026-12-24", "1.000000", source="TEFAS_FALLBACK_SEED", verification_status="VERIFIED")

        # Seed a completed pipeline run & 2 open quarantine items
        with closing(database.get_connection(self.db_path)) as conn:
            conn.execute(
                """
                INSERT INTO pipeline_runs (run_id, mode, status, started_at, finished_at)
                VALUES ('run_ok_1', 'daily', 'COMPLETED', '2026-12-24T10:00:00Z', '2026-12-24T10:02:00Z');
                """
            )
            conn.execute(
                """
                INSERT INTO fund_prices_quarantine (
                    run_id, fund_code, date, failed_step_no, failed_gate, severity, reason,
                    tefas_price_decimal, resolution_status, created_at
                ) VALUES
                    ('run_ok_1', 'Q1', '2026-12-24', 7, 'internal_math_check', 'CRITICAL', 'MATH_BROKEN', '1.000000', 'OPEN', '2026-12-24T10:01:00Z'),
                    ('run_ok_1', 'Q2', '2026-12-24', 9, 'jump_and_scale_anomaly', 'CRITICAL', '10x jump', '10.000000', 'OPEN', '2026-12-24T10:01:00Z'),
                    ('run_ok_1', 'Q3', '2026-12-24', 7, 'internal_math_check', 'CRITICAL', 'resolved', '1.000000', 'REJECTED', '2026-12-24T10:01:00Z');
                """
            )
            conn.commit()

        p1, p2, p3, p4 = self._patch_env()
        with p1, p2, p3, p4:
            r_pub = self.client.get("/api/health")
            self.assertEqual(r_pub.status_code, 200)
            self.assertEqual(r_pub.json()["status"], "OK")

            # Admin unauth / wrong token -> 401
            self.assertEqual(self.client.get("/api/admin/system/health").status_code, 401)
            self.assertEqual(
                self.client.get("/api/admin/system/health", headers={"Authorization": "Bearer wrong"}).status_code,
                401,
            )

            # Admin authed -> 200
            r_adm = self.client.get("/api/admin/system/health", headers=self.headers)
            self.assertEqual(r_adm.status_code, 200)
            data = r_adm.json()
            self.assertEqual(data["status"], "HEALTHY")
            self.assertEqual(data["wal_mode"], "wal")
            self.assertEqual(data["last_successful_pipeline_at"], "2026-12-24T10:02:00Z")
            self.assertEqual(data["open_quarantine_count"], 2)
            self.assertEqual(data["verified_funds_count"], 1)  # SYN excluded
            self.assertIn("tables", data)
            self.assertIn("indexes", data)
            for idx_name in REQUIRED_INDEXES:
                self.assertTrue(data["indexes"][idx_name], f"index missing in health: {idx_name}")
            self.assertTrue(data["tables"]["fund_prices"]["exists"])
            self.assertEqual(data["tables"]["fund_prices"]["row_count"], 2)

    def test_concurrent_wal_read_write_and_pipeline_202_409_conflict(self):
        self._seed_fund("TI3", "Is Portfoy", "Para Piyasası")
        self._seed_price("TI3", "2026-12-20", "0.085000")

        errors = []
        stop_flag = threading.Event()

        def writer():
            for i in range(1, 16):
                try:
                    d = (date(2026, 11, 1) + timedelta(days=i)).isoformat()
                    self._seed_price("TI3", d, f"0.085{i:03d}")
                except Exception as exc:
                    errors.append(f"writer:{type(exc).__name__}:{exc}")
            stop_flag.set()

        def reader():
            while not stop_flag.is_set():
                try:
                    with closing(database.get_connection(self.db_path)) as conn:
                        conn.execute("SELECT COUNT(*) FROM fund_prices WHERE fund_code = ?;", ("TI3",)).fetchone()
                except Exception as exc:
                    errors.append(f"reader:{type(exc).__name__}:{exc}")

        t_w = threading.Thread(target=writer)
        t_r = threading.Thread(target=reader)
        t_r.start()
        t_w.start()
        t_w.join(timeout=10)
        stop_flag.set()
        t_r.join(timeout=10)
        self.assertEqual(errors, [], f"Concurrent WAL read/write errors: {errors}")

        # Pipeline 202 + overlapping 409 Conflict
        p1, p2, p3, p4 = self._patch_env()
        release_evt = threading.Event()
        with p1, p2, p3, p4, patch("ingestion.pipeline.run_ingestion_pipeline") as mock_run:
            mock_run.side_effect = lambda **_kw: release_evt.wait(timeout=2.0)
            r1 = self.client.post("/api/admin/pipeline/start", json={"mode": "daily"}, headers=self.headers)
            self.assertEqual(r1.status_code, 202)
            active_id = r1.json()["run_id"]
            self.assertEqual(r1.json()["status"], "QUEUED")

            r2 = self.client.post("/api/admin/pipeline/start", json={"mode": "backfill"}, headers=self.headers)
            self.assertEqual(r2.status_code, 409)
            self.assertEqual(r2.json()["active_run_id"], active_id)

            release_evt.set()
            time.sleep(0.05)

    def test_corrupt_json_empty_tables_and_invalid_query_params(self):
        # safe_json_loads resilience
        self.assertEqual(database.safe_json_loads("{corrupt json", {"ok": False}), {"ok": False})
        self.assertEqual(database.safe_json_loads("", []), [])
        self.assertEqual(database.safe_json_loads(None, {"a": 1}), {"a": 1})
        # mutable default isolation
        d1 = database.safe_json_loads("not-json", {})
        d1["mutated"] = True
        self.assertEqual(database.safe_json_loads("not-json", {}), {})

        # Corrupt JSON in DB columns (site_settings splash_quotes + bulletins ai_summary_json)
        with closing(database.get_connection(self.db_path)) as conn:
            conn.execute(
                "INSERT OR REPLACE INTO system_settings (key, value) VALUES ('splash_quotes', '{broken-json');"
            )
            conn.execute(
                """
                INSERT INTO bulletins (
                    fund_code, title, category, doc_type, source_institution,
                    publish_date, period_covered, original_url, content_origin_badge,
                    raw_text, ai_summary_json
                ) VALUES (
                    'TI3', 'Bozuk JSON Test', 'FON_SEKTOR_BULTENI', 'AYLIK_FON_BULTENI',
                    'Test Kurum', '2026-12-24', '2026-12', 'https://example.com',
                    'RESMI_BELGE_OZETI', 'raw text', '{broken-summary-json'
                );
                """
            )
            bul_id = conn.execute("SELECT last_insert_rowid();").fetchone()[0]
            conn.commit()

        splash = database.get_splash_settings(self.db_path)
        self.assertIsInstance(splash["splash_quotes"], list)
        self.assertGreater(len(splash["splash_quotes"]), 0)

        p1, p2, p3, p4 = self._patch_env()
        with p1, p2, p3, p4:
            # Corrupt bulletin JSON returns clean 200 with empty ai_summary dict
            r_bul = self.client.get(f"/api/bulletins/{bul_id}")
            self.assertEqual(r_bul.status_code, 200)
            self.assertEqual(r_bul.json()["ai_summary"], {})

            # Empty funds / pipeline / quarantine / health return clean JSON (no 500)
            r_funds = self.client.get("/api/funds")
            self.assertEqual(r_funds.status_code, 200)
            self.assertEqual(r_funds.json(), {"count": 0, "total_count": 0, "funds": []})

            r_runs = self.client.get("/api/admin/pipeline/runs", headers=self.headers)
            self.assertEqual(r_runs.status_code, 200)

            r_q = self.client.get("/api/admin/pipeline/quarantine", headers=self.headers)
            self.assertEqual(r_q.status_code, 200)

            r_sh = self.client.get("/api/admin/system/health", headers=self.headers)
            self.assertEqual(r_sh.status_code, 200)
            self.assertEqual(r_sh.json()["verified_funds_count"], 0)
            self.assertEqual(r_sh.json()["open_quarantine_count"], 0)

            # Invalid query params -> clean 400/422 JSON (no 500)
            self.assertEqual(self.client.get("/api/funds?sort=invalid").status_code, 400)
            self.assertEqual(self.client.get("/api/funds?limit=0").status_code, 422)
            self.assertEqual(self.client.get("/api/funds?limit=501").status_code, 422)
            self.assertEqual(self.client.get("/api/funds?offset=-1").status_code, 422)
            self.assertEqual(self.client.get("/api/funds/TI3/chart?range=bogus").status_code, 400)
            self.assertEqual(self.client.get("/api/funds/TI3/chart?start_date=invalid").status_code, 400)


if __name__ == "__main__":
    unittest.main()
