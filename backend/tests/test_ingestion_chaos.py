"""
TEFAS 14 Adımlı Veri Hattı Kaos & Dayanıklılık Test Paketi
Dosya: backend/tests/test_ingestion_chaos.py
"""

from __future__ import annotations

from contextlib import closing
from datetime import date
from decimal import Decimal
import gc
import json
from pathlib import Path
import random
import sys
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import database
from ingestion import (
    ExternalSanityClient,
    TefasBulkClient,
    list_quarantine_items,
    resolve_quarantine_item,
    run_ingestion_pipeline,
)
from ingestion.gates import (
    StagingCandidate,
    check_internal_math,
    check_uniqueness_and_type,
)
from ingestion.store import atomic_publish_clean_rows
from ingestion.tefas_bulk_client import BulkFetchBatch, SecondaryCheckOutcome


class _FakeResp:
    def __init__(self, status_code: int, text: str, content_type: str = "application/json"):
        self.status_code = status_code
        self.text = text
        self.headers = {"Content-Type": content_type}


class _FakeSession:
    def __init__(self, get_handler=None, post_handler=None):
        self.headers = {}
        self._get_handler = get_handler or (
            lambda url, **_kw: _FakeResp(
                200,
                '<html><div id="__next">TarihselVeriler</div></html>',
                "text/html",
            )
        )
        self._post_handler = post_handler
        self.get_calls = 0
        self.post_calls = 0
        self.post_payloads = []

    def get(self, url, **kwargs):
        self.get_calls += 1
        return self._get_handler(url, **kwargs)

    def post(self, url, json=None, **kwargs):
        self.post_calls += 1
        self.post_payloads.append(json)
        return self._post_handler(url, json=json, **kwargs)

    def close(self):
        pass


class _StaticBulkClient:
    def __init__(self, batch: BulkFetchBatch, secondary_map=None):
        self.batch = batch
        self.secondary_map = secondary_map or {}

    def fetch_bulk(self, **_kwargs) -> BulkFetchBatch:
        return self.batch

    def fetch_secondary_channel(self, fund_code: str, target_date=None) -> SecondaryCheckOutcome:
        return self.secondary_map.get(
            fund_code.upper(),
            SecondaryCheckOutcome(status="UNAVAILABLE", reason="MOCK_UNAVAILABLE"),
        )

    def close(self):
        pass


def _make_row(
    code: str,
    p_date: str,
    price: str | Decimal,
    *,
    units: str | Decimal = "1000000",
    total_val: str | Decimal | None = None,
    investors: str | Decimal = "100",
    title: str | None = None,
    api_type: str = "YAT",
    source: str = "TEFAS_BULK_API",
) -> dict:
    p_dec = Decimal(str(price))
    u_dec = Decimal(str(units))
    tv_dec = Decimal(str(total_val)) if total_val is not None else (p_dec * u_dec).quantize(Decimal("0.01"))
    return {
        "fonKodu": code,
        "fonUnvan": title or f"{code} TEST FONU",
        "tarih": p_date,
        "fiyat": p_dec,
        "tedPaySayisi": u_dec,
        "portfoyBuyukluk": tv_dec,
        "kisiSayisi": Decimal(str(investors)),
        "_api_fund_type": api_type,
        "_source": source,
    }


class TestIngestionChaos(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "chaos_test.db"
        database.init_db(self.db_path)

    def tearDown(self):
        database.invalidate_cache()
        gc.collect()
        self.tmp.cleanup()

    def _seed_verified(self, code: str, p_date: str, price_str: str, ftype: str = "YAT"):
        with closing(database.get_connection(self.db_path)) as conn:
            conn.execute(
                "INSERT OR IGNORE INTO funds (fund_code, fund_title, fund_type) VALUES (?, ?, ?);",
                (code, f"{code} FONU", ftype),
            )
            conn.execute(
                """
                INSERT OR REPLACE INTO fund_prices (
                    fund_code, date, price, price_decimal, source, verification_status, last_run_id
                ) VALUES (?, ?, ?, ?, 'TEFAS_API', 'VERIFIED', 'seed-1');
                """,
                (code, p_date, float(price_str), price_str),
            )
            conn.commit()

    def test_partial_truncated_response_canary_drop_step3_warning(self):
        batch = BulkFetchBatch(
            status="PARTIAL",
            rows=[_make_row("ABC", "2026-12-24", "1.234567")],
            http_status=200,
            content_type="application/json",
            fund_types_queried=["YAT", "EMK", "BYF"],
            completed_chunks=["20261217_20261224:YAT"],
            failed_chunks=["20261217_20261224:EMK"],
            date_from="2026-12-17",
            date_to="2026-12-24",
        )
        detail = run_ingestion_pipeline(
            mode="daily",
            bulk_client=_StaticBulkClient(batch),
            canary_funds=("TI3", "GTA"),
            api_readback_fetcher=lambda _c: {"prices": [{"date": "2026-12-24", "price_decimal": "1.234567"}]},
            today_date=date(2026, 12, 24),
            db_path=self.db_path,
        )
        self.assertEqual(detail["run"]["status"], "COMPLETED_WITH_WARNINGS")
        step1 = detail["steps"][0]
        step3 = detail["steps"][2]
        self.assertEqual(step1["status"], "WARNING")
        self.assertEqual(step3["status"], "WARNING")
        self.assertEqual(step3["evidence"]["missing_canaries"], ["TI3", "GTA"])

    def test_err224_throttling_backoff_and_recovery(self):
        sleeps = []
        attempts = {"n": 0}

        def post_handler(_url, json=None, **_kw):
            attempts["n"] += 1
            if attempts["n"] <= 2:
                return _FakeResp(
                    200,
                    '{"errorCode": "ERR-224", "errorMessage": "Çok fazla istek", "resultList": []}',
                )
            return _FakeResp(
                200,
                '{"errorCode": null, "errorMessage": null, "resultList": ['
                '{"fonKodu": "TI3", "tarih": "2026-12-24", "fiyat": 0.085306, '
                '"tedPaySayisi": 1000000, "portfoyBuyukluk": 85306.00, "kisiSayisi": 100}]}',
            )

        client = TefasBulkClient(
            session=_FakeSession(post_handler=post_handler),
            min_delay=0,
            max_delay=0,
            max_retries=3,
            sleep_fn=sleeps.append,
            rng=random.Random(42),
            today_fn=lambda: date(2026, 12, 24),
        )
        batch = client.fetch_bulk(mode="daily", fund_types=("YAT",))
        self.assertEqual(batch.status, "OK")
        self.assertEqual(len(batch.rows), 1)
        self.assertIsInstance(batch.rows[0]["fiyat"], Decimal)
        self.assertEqual(str(batch.rows[0]["fiyat"]), "0.085306")
        self.assertEqual(len(sleeps), 2)
        self.assertGreater(sleeps[1], sleeps[0])  # exponential backoff

    def test_bobcmn_challenge_triggers_one_time_warmup_refresh_and_passive_tspd_allowed(self):
        # 1) bobcmn challenge -> 1-time warmup refresh -> recovery
        state = {"post_n": 0}

        def post_bobcmn(_url, json=None, **_kw):
            state["post_n"] += 1
            if state["post_n"] == 1:
                return _FakeResp(
                    200,
                    '<html><script>window["bobcmn"]="challenge-token";</script></html>',
                    "text/html",
                )
            return _FakeResp(
                200,
                '{"resultList": [{"fonKodu": "TRL", "tarih": "2026-12-24", "fiyat": 1.423250, '
                '"tedPaySayisi": 1000000, "portfoyBuyukluk": 1423250.00, "kisiSayisi": 50}]}',
            )

        sess = _FakeSession(post_handler=post_bobcmn)
        client = TefasBulkClient(
            session=sess,
            min_delay=0,
            max_delay=0,
            max_retries=0,
            today_fn=lambda: date(2026, 12, 24),
        )
        batch = client.fetch_bulk(mode="daily", fund_types=("YAT",))
        self.assertEqual(batch.status, "OK")
        self.assertTrue(batch.session_refreshed)
        self.assertEqual(sess.get_calls, 2)  # initial warmup + 1-time refresh
        self.assertEqual(str(batch.rows[0]["fiyat"]), "1.423250")

        # 2) Passive TSPD script/marker inside real HTML page is allowed
        tspd_sess = _FakeSession(
            get_handler=lambda url, **_kw: _FakeResp(
                200,
                '<html><script src="/TSPD/08abc"></script><div id="__next">TarihselVeriler</div></html>',
                "text/html",
            ),
            post_handler=lambda _url, json=None, **_kw: _FakeResp(
                200,
                '{"resultList": [{"fonKodu": "MIN", "tarih": "2026-12-24", "fiyat": 0.000100, '
                '"tedPaySayisi": 1000000, "portfoyBuyukluk": 100.00, "kisiSayisi": 10}]}',
            ),
        )
        c2 = TefasBulkClient(
            session=tspd_sess,
            min_delay=0,
            max_delay=0,
            today_fn=lambda: date(2026, 12, 24),
        )
        self.assertTrue(c2.warm_up(force=True))
        b2 = c2.fetch_bulk(mode="daily", fund_types=("YAT",))
        self.assertEqual(b2.status, "OK")
        self.assertEqual(str(b2.rows[0]["fiyat"]), "0.000100")

    def test_duplicate_and_conflicting_records_caught_at_step8(self):
        rows = [
            _make_row("DUP", "2026-12-24", "1.500000", api_type="YAT"),
            _make_row("DUP", "2026-12-24", "1.500000", api_type="YAT"),      # exact duplicate
            _make_row("CNF", "2026-12-24", "2.000000", api_type="YAT"),
            _make_row("CNF", "2026-12-24", "2.500000", api_type="EMK"),      # price & type conflict
        ]
        detail = run_ingestion_pipeline(
            mode="daily",
            bulk_client=_StaticBulkClient(
                BulkFetchBatch(status="OK", rows=rows, fund_types_queried=["YAT", "EMK"])
            ),
            canary_funds=(),
            api_readback_fetcher=lambda code: {
                "prices": [
                    {
                        "date": "2026-12-24",
                        "price_decimal": "1.500000" if code == "DUP" else "2.000000",
                    }
                ]
            },
            today_date=date(2026, 12, 24),
            db_path=self.db_path,
        )
        step8 = detail["steps"][7]
        self.assertEqual(step8["step_key"], "uniqueness_and_type")
        self.assertEqual(step8["status"], "WARNING")
        self.assertEqual(step8["passed_count"], 2)
        self.assertEqual(step8["failed_count"], 2)

        q_items = list_quarantine_items(status="OPEN", run_id=detail["run"]["run_id"], db_path=self.db_path)
        self.assertEqual(len(q_items), 2)
        gates = {q["failed_gate"] for q in q_items}
        self.assertEqual(gates, {"uniqueness_and_type"})
        severities = {q["fund_code"]: q["severity"] for q in q_items}
        self.assertEqual(severities["DUP"], "LOW")
        self.assertEqual(severities["CNF"], "HIGH")

    def test_100x_scale_jump_quarantined_never_enters_fund_prices(self):
        self._seed_verified("TI3", "2026-12-23", "0.085306", ftype="Para Piyasası")
        rows = [
            _make_row("TI3", "2026-12-24", "8.530600", title="IS PORTFOY PARA PIYASASI FONU"),
        ]
        detail = run_ingestion_pipeline(
            mode="daily",
            bulk_client=_StaticBulkClient(BulkFetchBatch(status="OK", rows=rows, fund_types_queried=["YAT"])),
            canary_funds=("TI3",),
            today_date=date(2026, 12, 24),
            db_path=self.db_path,
        )
        self.assertEqual(detail["steps"][8]["step_key"], "jump_and_scale_anomaly")
        self.assertEqual(detail["steps"][8]["failed_count"], 1)
        self.assertEqual(detail["run"]["published_count"], 0)

        with closing(database.get_connection(self.db_path)) as conn:
            cnt_new = conn.execute(
                "SELECT COUNT(*) FROM fund_prices WHERE fund_code='TI3' AND date='2026-12-24';"
            ).fetchone()[0]
            old_p = conn.execute(
                "SELECT price_decimal FROM fund_prices WHERE fund_code='TI3' AND date='2026-12-23';"
            ).fetchone()[0]
        self.assertEqual(cnt_new, 0)
        self.assertEqual(old_p, "0.085306")

    def test_math_broken_strict_boundary_000001_vs_000002(self):
        # 1) abs_diff == 0.000001 -> PASSES
        ok_cand = StagingCandidate(
            fund_code="OKM",
            fund_title="OK MATH",
            fund_type="YAT",
            api_fund_type="YAT",
            date="2026-12-24",
            raw_row={},
            source="TEFAS_BULK_API",
            raw_hash="h1",
            price_decimal=Decimal("1.000000"),
            price_str="1.000000",
            total_value_decimal=Decimal("1000001.00"),
            unit_count_decimal=Decimal("1000000.000000"),
            investor_count=10,
        )
        # 2) abs_diff == 0.000002 -> QUARANTINED as MATH_BROKEN
        bad_cand = StagingCandidate(
            fund_code="BDM",
            fund_title="BAD MATH",
            fund_type="YAT",
            api_fund_type="YAT",
            date="2026-12-24",
            raw_row={},
            source="TEFAS_BULK_API",
            raw_hash="h2",
            price_decimal=Decimal("1.000000"),
            price_str="1.000000",
            total_value_decimal=Decimal("1000002.00"),
            unit_count_decimal=Decimal("1000000.000000"),
            investor_count=10,
        )
        passed, failed = check_internal_math([ok_cand, bad_cand])
        self.assertEqual(passed, 1)
        self.assertEqual(failed, 1)
        self.assertEqual(ok_cand.failed_gates, [])
        self.assertEqual(len(bad_cand.failed_gates), 1)
        self.assertIn("MATH_BROKEN", bad_cand.failed_gates[0]["reason"])

        # End-to-end pipeline confirmation
        rows = [
            _make_row("OKM", "2026-12-24", "1.000000", units="1000000", total_val="1000001.00"),
            _make_row("BDM", "2026-12-24", "1.000000", units="1000000", total_val="1000002.00"),
        ]
        detail = run_ingestion_pipeline(
            mode="daily",
            bulk_client=_StaticBulkClient(BulkFetchBatch(status="OK", rows=rows, fund_types_queried=["YAT"])),
            canary_funds=(),
            api_readback_fetcher=lambda _c: {"prices": [{"date": "2026-12-24", "price_decimal": "1.000000"}]},
            today_date=date(2026, 12, 24),
            db_path=self.db_path,
        )
        self.assertEqual(detail["run"]["published_count"], 1)
        self.assertEqual(detail["run"]["quarantined_count"], 1)
        q_items = list_quarantine_items(status="OPEN", run_id=detail["run"]["run_id"], db_path=self.db_path)
        self.assertEqual(q_items[0]["fund_code"], "BDM")
        self.assertIn("MATH_BROKEN", q_items[0]["reason"])

    def test_past_day_price_revision_logged_accurately(self):
        self._seed_verified("REV", "2026-12-22", "1.200000")
        rows = [
            _make_row("REV", "2026-12-22", "1.200450"),
        ]
        detail = run_ingestion_pipeline(
            mode="daily",
            bulk_client=_StaticBulkClient(BulkFetchBatch(status="OK", rows=rows, fund_types_queried=["YAT"])),
            canary_funds=(),
            api_readback_fetcher=lambda _c: {"prices": [{"date": "2026-12-22", "price_decimal": "1.200450"}]},
            today_date=date(2026, 12, 24),
            db_path=self.db_path,
        )
        step10 = detail["steps"][9]
        self.assertEqual(step10["step_key"], "gap_and_revision_scan")
        self.assertEqual(step10["status"], "WARNING")
        with closing(database.get_connection(self.db_path)) as conn:
            rev = conn.execute(
                "SELECT old_price_decimal, new_price_decimal, abs_diff_decimal FROM price_revision_logs WHERE run_id = ?;",
                (detail["run"]["run_id"],),
            ).fetchone()
        self.assertIsNotNone(rev)
        self.assertEqual(rev["old_price_decimal"], "1.200000")
        self.assertEqual(rev["new_price_decimal"], "1.200450")
        self.assertEqual(rev["abs_diff_decimal"], "0.000450")

    def test_synthetic_source_blocked_by_step5_and_store_double_lock(self):
        rows = [
            _make_row("SYN", "2026-12-24", "5.000000", source="TEFAS_FALLBACK_SEED"),
            _make_row("SY2", "2026-12-24", "5.000000", source="manual_synthetic_seed"),
        ]
        detail = run_ingestion_pipeline(
            mode="daily",
            bulk_client=_StaticBulkClient(BulkFetchBatch(status="OK", rows=rows, fund_types_queried=["YAT"])),
            canary_funds=(),
            today_date=date(2026, 12, 24),
            db_path=self.db_path,
        )
        self.assertEqual(detail["steps"][4]["step_key"], "source_allowlist")
        self.assertEqual(detail["steps"][4]["failed_count"], 2)
        self.assertEqual(detail["run"]["published_count"], 0)

        # Double-lock 1: atomic_publish_clean_rows refuses synthetic row
        syn_cand = StagingCandidate(
            fund_code="SYN",
            fund_title="SYN",
            fund_type="YAT",
            api_fund_type="YAT",
            date="2026-12-24",
            raw_row={},
            source="TEFAS_FALLBACK_SEED",
            raw_hash="hs",
            price_decimal=Decimal("5.000000"),
            price_str="5.000000",
        )
        with self.assertRaises(ValueError):
            atomic_publish_clean_rows("manual-try", [syn_cand], db_path=self.db_path)

        # Double-lock 2: resolve_quarantine_item APPROVE refuses synthetic/source_allowlist items
        q_items = list_quarantine_items(status="OPEN", run_id=detail["run"]["run_id"], db_path=self.db_path)
        self.assertEqual(len(q_items), 2)
        for q in q_items:
            with self.assertRaises(ValueError):
                resolve_quarantine_item(q["id"], "APPROVE", db_path=self.db_path)

        with closing(database.get_connection(self.db_path)) as conn:
            cnt = conn.execute("SELECT COUNT(*) FROM fund_prices;").fetchone()[0]
        self.assertEqual(cnt, 0)

    def test_round2_secondary_mismatch_and_external_unreachable_graceful(self):
        rows = [
            _make_row("MTH", "2026-12-24", "10.000000", units="100000", total_val="2500000.00"),
            _make_row("TI3", "2026-12-24", "0.085306"),
        ]
        batch = BulkFetchBatch(status="OK", rows=rows, fund_types_queried=["YAT"])
        secondary_map = {
            "MTH": SecondaryCheckOutcome(status="OK", price=Decimal("25.000000"), date="2026-12-24"),
            "TI3": SecondaryCheckOutcome(status="OK", price=Decimal("0.085306"), date="2026-12-24"),
        }

        def _ext_down(_code, _dt):
            raise RuntimeError("external source unreachable")

        detail = run_ingestion_pipeline(
            mode="daily",
            bulk_client=_StaticBulkClient(batch, secondary_map=secondary_map),
            external_sanity_client=ExternalSanityClient(lookup_fn=_ext_down),
            canary_funds=("TI3",),
            api_readback_fetcher=lambda _c: {"prices": [{"date": "2026-12-24", "price_decimal": "0.085306"}]},
            today_date=date(2026, 12, 24),
            db_path=self.db_path,
        )
        step13 = detail["steps"][12]
        self.assertEqual(step13["round_no"], 2)
        self.assertEqual(step13["status"], "WARNING")
        self.assertGreaterEqual(step13["failed_count"], 1)

        q_items = list_quarantine_items(status="OPEN", run_id=detail["run"]["run_id"], db_path=self.db_path)
        self.assertEqual(q_items[0]["fund_code"], "MTH")
        self.assertEqual(q_items[0]["secondary_price_decimal"], "25.000000")

    def test_round3_atomic_publish_and_char_by_char_api_readback(self):
        import main as api_main

        rows = [
            _make_row("TRL", "2026-12-24", "1.423250"),
            _make_row("TI3", "2026-12-24", "0.085306"),
            _make_row("MIN", "2026-12-24", "0.000100"),
        ]
        app_client = TestClient(api_main.app)
        with patch.object(database, "DB_PATH", self.db_path), \
             patch.object(api_main, "ensure_fund_prices_exist", lambda _c: None):
            detail = run_ingestion_pipeline(
                mode="daily",
                bulk_client=_StaticBulkClient(BulkFetchBatch(status="OK", rows=rows, fund_types_queried=["YAT"])),
                canary_funds=("TI3",),
                api_readback_fetcher=lambda code: json.loads(
                    app_client.get(f"/api/funds/{code}").text,
                    parse_float=Decimal,
                    parse_int=Decimal,
                ),
                today_date=date(2026, 12, 24),
                db_path=self.db_path,
            )

        self.assertEqual(detail["run"]["status"], "COMPLETED")
        self.assertEqual(detail["run"]["published_count"], 3)
        rb_step = detail["steps"][13]
        self.assertEqual(rb_step["round_no"], 3)
        self.assertEqual(rb_step["status"], "PASSED")
        by_code = {s["fund_code"]: s for s in rb_step["evidence"]["readback_samples"]}
        self.assertEqual(by_code["TRL"]["api_price_decimal"], "1.423250")
        self.assertEqual(by_code["TI3"]["api_price_decimal"], "0.085306")
        self.assertEqual(by_code["MIN"]["api_price_decimal"], "0.000100")
        self.assertTrue(all(s["exact_match"] for s in by_code.values()))

    def test_circuit_breaker_3_consecutive_and_idempotent_backfill_resume(self):
        # 1) 3 consecutive blocked calls -> CIRCUIT_BREAKER_TRIGGERED
        blocked_sess = _FakeSession(
            post_handler=lambda _url, json=None, **_kw: _FakeResp(503, "Service Unavailable", "text/plain")
        )
        cb_client = TefasBulkClient(
            session=blocked_sess,
            min_delay=0,
            max_delay=0,
            max_retries=0,
            circuit_breaker_limit=3,
            today_fn=lambda: date(2026, 12, 24),
        )
        detail = run_ingestion_pipeline(
            mode="backfill",
            days=60,
            bulk_client=cb_client,
            today_date=date(2026, 12, 24),
            db_path=self.db_path,
        )
        self.assertEqual(detail["run"]["status"], "ABORTED_SOURCE_BLOCKED")
        self.assertEqual(detail["run"]["summary"]["block_reason"], "CIRCUIT_BREAKER_TRIGGERED")
        self.assertEqual(len(detail["run"]["summary"]["failed_chunks"]), 3)
        self.assertEqual(blocked_sess.post_calls, 3)

        # 2) Idempotent backfill resume skipping completed_chunks
        ok_sess = _FakeSession(
            post_handler=lambda _url, json=None, **_kw: _FakeResp(
                200,
                '{"resultList": [{"fonKodu": "TI3", "tarih": "2026-12-24", "fiyat": 0.085306, '
                '"tedPaySayisi": 1000000, "portfoyBuyukluk": 85306.00, "kisiSayisi": 100}]}',
            )
        )
        res_client = TefasBulkClient(
            session=ok_sess,
            min_delay=0,
            max_delay=0,
            today_fn=lambda: date(2026, 12, 24),
        )
        # First chunk for 2026-12-17..2026-12-24 (days=7) has 3 fund types: YAT, EMK, BYF
        pre_done = ["20261217_20261224:YAT", "20261217_20261224:EMK"]
        res_detail = run_ingestion_pipeline(
            mode="backfill",
            days=7,
            completed_chunks=pre_done,
            bulk_client=res_client,
            canary_funds=("TI3",),
            api_readback_fetcher=lambda _c: {"prices": [{"date": "2026-12-24", "price_decimal": "0.085306"}]},
            today_date=date(2026, 12, 24),
            db_path=self.db_path,
        )
        self.assertEqual(ok_sess.post_calls, 1)
        self.assertEqual(ok_sess.post_payloads[0]["fonTipi"], "BYF")
        self.assertEqual(
            res_detail["run"]["summary"]["completed_chunks"],
            ["20261217_20261224:YAT", "20261217_20261224:EMK", "20261217_20261224:BYF"],
        )


if __name__ == "__main__":
    unittest.main()
