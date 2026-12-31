"""
14 Adımlı, 3 Turlu Bulk-First Veri Hattı & Cloudflare 520 Dayanıklılık Testleri
Dosya: backend/tests/test_ingestion_pipeline.py
"""

from __future__ import annotations

from contextlib import closing
from datetime import date
from decimal import Decimal
import gc
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import audit_agent.storage as audit_storage
import database
from ingestion import (
    ExternalSanityClient,
    TefasBulkClient,
    get_pipeline_run_detail,
    list_quarantine_items,
    resolve_quarantine_item,
    run_ingestion_pipeline,
)
import ingestion.store as ingestion_store
import main as api_main
from ingestion.tefas_bulk_client import BulkFetchBatch, SecondaryCheckOutcome


class FakeBulkClient:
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


class TestIngestionPipelineAnd520Fix(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "pipeline_test.db"
        database.init_db(self.db_path)
        self.headers = {"Authorization": f"Bearer {api_main.ADMIN_SECRET_TOKEN}"}
        self.db_redirect = lambda db_path=None: database.get_connection(db_path or self.db_path)

    def tearDown(self):
        gc.collect()
        self.tmp.cleanup()

    def _seed_prev_verified(self, fund_code: str, p_date: str, price_str: str):
        with closing(database.get_connection(self.db_path)) as conn:
            conn.execute(
                "INSERT OR IGNORE INTO funds (fund_code, fund_title, fund_type) VALUES (?, ?, ?);",
                (fund_code, f"{fund_code} Fon", "Hisse Senedi"),
            )
            conn.execute(
                """
                INSERT OR REPLACE INTO fund_prices (
                    fund_code, date, price, price_decimal, source, verification_status, last_run_id
                ) VALUES (?, ?, ?, ?, 'TEFAS_API', 'VERIFIED', 'seed-1');
                """,
                (fund_code, p_date, float(price_str), price_str),
            )
            conn.commit()

    def test_14_steps_6_decimal_lock_and_bad_records_quarantined(self):
        # Önceki fiyat: SCL için 1.000000 (10x ölçek sıçraması testi için)
        self._seed_prev_verified("SCL", "2026-12-23", "1.000000")

        rows = [
            # 1) Temiz TI3 (0.085306 exact)
            {
                "fonKodu": "TI3",
                "fonUnvan": "IS PORTFOY PARA PIYASASI FONU",
                "tarih": "2026-12-24",
                "fiyat": Decimal("0.085306"),
                "tedPaySayisi": Decimal("16300000000"),
                "portfoyBuyukluk": Decimal("1390487800.00"),
                "kisiSayisi": Decimal("146000"),
                "_api_fund_type": "YAT",
                "_source": "TEFAS_BULK_API",
            },
            # 2) Temiz TRL — sondaki sıfır korunmalı ("1.423250")
            {
                "fonKodu": "TRL",
                "fonUnvan": "SIFIR KORUMA FONU",
                "tarih": "2026-12-24",
                "fiyat": Decimal("1.423250"),
                "tedPaySayisi": Decimal("1000000"),
                "portfoyBuyukluk": Decimal("1423250.00"),
                "kisiSayisi": Decimal("500"),
                "_api_fund_type": "YAT",
                "_source": "TEFAS_BULK_API",
            },
            # 3) Sentetik kaynak -> Adım 5 source_allowlist reddi
            {
                "fonKodu": "SYN",
                "fonUnvan": "SAHTE FON",
                "tarih": "2026-12-24",
                "fiyat": Decimal("5.000000"),
                "tedPaySayisi": Decimal("100000"),
                "portfoyBuyukluk": Decimal("500000.00"),
                "kisiSayisi": Decimal("10"),
                "_api_fund_type": "YAT",
                "_source": "TEFAS_FALLBACK_SEED",
            },
            # 4) MATH_BROKEN -> Adım 7 karantinası
            {
                "fonKodu": "MTH",
                "fonUnvan": "MATEMATIK BOZUK",
                "tarih": "2026-12-24",
                "fiyat": Decimal("10.000000"),
                "tedPaySayisi": Decimal("100000"),
                "portfoyBuyukluk": Decimal("2500000.00"),
                "kisiSayisi": Decimal("50"),
                "_api_fund_type": "YAT",
                "_source": "TEFAS_BULK_API",
            },
            # 5) 10x ölçek kayması -> Adım 9 karantinası
            {
                "fonKodu": "SCL",
                "fonUnvan": "OLCEK SIÇRAMASI",
                "tarih": "2026-12-24",
                "fiyat": Decimal("10.000000"),
                "tedPaySayisi": Decimal("100000"),
                "portfoyBuyukluk": Decimal("1000000.00"),
                "kisiSayisi": Decimal("25"),
                "_api_fund_type": "YAT",
                "_source": "TEFAS_BULK_API",
            },
        ]

        fake_client = FakeBulkClient(
            BulkFetchBatch(
                status="OK",
                rows=rows,
                http_status=200,
                content_type="application/json",
                fund_types_queried=["YAT", "EMK", "BYF"],
                date_from="2026-12-17",
                date_to="2026-12-24",
            ),
            secondary_map={
                "TI3": SecondaryCheckOutcome(status="OK", price=Decimal("0.085306"), date="2026-12-24"),
                "TRL": SecondaryCheckOutcome(status="OK", price=Decimal("1.423250"), date="2026-12-24"),
                "MTH": SecondaryCheckOutcome(status="OK", price=Decimal("25.000000"), date="2026-12-24"),
            },
        )
        ext_client = ExternalSanityClient(
            lookup_fn=lambda code, dt: {"price": "0.085306", "date": dt} if code == "TI3" else None
        )

        # Read-back gerçek FastAPI GET /api/funds/{code} üzerinden
        app_client = TestClient(api_main.app)
        with patch.object(database, "DB_PATH", self.db_path), \
             patch.object(api_main, "ensure_fund_prices_exist", lambda codes: None):
            detail = run_ingestion_pipeline(
                mode="daily",
                bulk_client=fake_client,
                external_sanity_client=ext_client,
                api_readback_fetcher=lambda code: app_client.get(f"/api/funds/{code}").json(),
                canary_funds=("TI3",),
                today_date=date(2026, 12, 24),
                db_path=self.db_path,
            )

        # 1) Tüm 14 adımın tek tek pipeline_step_logs kaydı var mı?
        steps = detail["steps"]
        self.assertEqual(len(steps), 14)
        self.assertEqual([s["step_no"] for s in steps], list(range(1, 15)))
        self.assertEqual(steps[12]["round_no"], 2)  # Adım 13 -> Tur 2
        self.assertEqual(steps[13]["round_no"], 3)  # Adım 14 -> Tur 3
        self.assertEqual(detail["run"]["published_count"], 2)
        self.assertEqual(detail["run"]["quarantined_count"], 3)

        # 2) Read-back adım 14 karakter karakter eşit mi?
        rb_samples = steps[13]["evidence"]["readback_samples"]
        self.assertTrue(any(s["fund_code"] == "TI3" and s["api_price_decimal"] == "0.085306" and s["exact_match"] for s in rb_samples))
        self.assertTrue(any(s["fund_code"] == "TRL" and s["api_price_decimal"] == "1.423250" and s["exact_match"] for s in rb_samples))

        # 3) Kötü satırlar canlı fund_prices'a ASLA sızmamalı
        with closing(database.get_connection(self.db_path)) as conn:
            syn_cnt = conn.execute("SELECT COUNT(*) AS c FROM fund_prices WHERE fund_code='SYN';").fetchone()["c"]
            mth_cnt = conn.execute("SELECT COUNT(*) AS c FROM fund_prices WHERE fund_code='MTH';").fetchone()["c"]
            scl_new = conn.execute("SELECT COUNT(*) AS c FROM fund_prices WHERE fund_code='SCL' AND date='2026-12-24';").fetchone()["c"]
            trl_p = conn.execute("SELECT price_decimal FROM fund_prices WHERE fund_code='TRL' AND date='2026-12-24';").fetchone()["price_decimal"]
        self.assertEqual(syn_cnt, 0)
        self.assertEqual(mth_cnt, 0)
        self.assertEqual(scl_new, 0)
        self.assertEqual(trl_p, "1.423250")

        # 4) Manuel APPROVE yalnızca onaylanan kaydı fund_prices'a yazar; REJECT dokunmaz
        q_items = list_quarantine_items(status="OPEN", run_id=detail["run"]["run_id"], db_path=self.db_path)
        self.assertEqual(len(q_items), 3)
        by_code = {q["fund_code"]: q for q in q_items}
        self.assertEqual(by_code["MTH"]["secondary_price_decimal"], "25.000000")

        rej = resolve_quarantine_item(by_code["SYN"]["id"], "REJECT", db_path=self.db_path)
        self.assertEqual(rej["resolution_status"], "REJECTED")
        app_res = resolve_quarantine_item(by_code["SCL"]["id"], "APPROVE", reviewed_by="qa", db_path=self.db_path)
        self.assertEqual(app_res["resolution_status"], "APPROVED")

        with closing(database.get_connection(self.db_path)) as conn:
            syn_after = conn.execute("SELECT COUNT(*) AS c FROM fund_prices WHERE fund_code='SYN';").fetchone()["c"]
            scl_after = conn.execute("SELECT price_decimal FROM fund_prices WHERE fund_code='SCL' AND date='2026-12-24';").fetchone()["price_decimal"]
        self.assertEqual(syn_after, 0)
        self.assertEqual(scl_after, "10.000000")

    def test_waf_bobcmn_abort_preserves_db(self):
        self._seed_prev_verified("TI3", "2026-12-23", "0.082925")

        class FakeResp:
            def __init__(self, status_code, text, content_type):
                self.status_code = status_code
                self.text = text
                self.headers = {"Content-Type": content_type}

        class FakeBobcmnSession:
            def __init__(self):
                self.headers = {}

            def get(self, url, headers=None, timeout=None):
                return FakeResp(200, '<html><div id="__next">TarihselVeriler</div></html>', "text/html")

            def post(self, url, json=None, headers=None, timeout=None):
                return FakeResp(200, '<html><script>window["bobcmn"]="challenge";</script></html>', "text/html")

            def close(self):
                pass

        client = TefasBulkClient(session=FakeBobcmnSession(), min_delay=0, max_delay=0, max_retries=0)
        detail = run_ingestion_pipeline(
            mode="daily",
            bulk_client=client,
            today_date=date(2026, 12, 24),
            db_path=self.db_path,
        )
        self.assertEqual(detail["run"]["status"], "ABORTED_SOURCE_BLOCKED")
        self.assertEqual(detail["steps"][0]["status"], "FAILED")
        self.assertEqual(detail["steps"][1]["status"], "SKIPPED")
        with closing(database.get_connection(self.db_path)) as conn:
            row = conn.execute("SELECT price_decimal FROM fund_prices WHERE fund_code='TI3';").fetchone()
        self.assertEqual(row["price_decimal"], "0.082925")

    def test_empty_audit_reports_health_and_background_start_202(self):
        app_client = TestClient(api_main.app)

        with patch.object(database, "DB_PATH", self.db_path), \
             patch.object(audit_storage, "get_connection", self.db_redirect), \
             patch.object(ingestion_store, "get_connection", self.db_redirect):
            # Boş audit_runs -> 200 OK ve boş liste
            r_list = app_client.get("/api/admin/audit-reports", headers=self.headers)
            self.assertEqual(r_list.status_code, 200)
            self.assertEqual(r_list.json(), {"count": 0, "items": []})

            # /api/admin/audit-reports/health
            r_health = app_client.get("/api/admin/audit-reports/health", headers=self.headers)
            self.assertEqual(r_health.status_code, 200)
            hb = r_health.json()
            self.assertEqual(hb["status"], "ok")
            self.assertTrue(hb["tables"]["pipeline_runs"]["exists"])
            self.assertTrue(hb["tables"]["fund_prices_quarantine"]["exists"])

            # POST /api/admin/pipeline/start -> 202 Accepted + arka plan çalışması
            with patch("ingestion.pipeline.run_ingestion_pipeline") as mock_run:
                mock_run.side_effect = lambda **kw: time.sleep(0.15)
                r_start = app_client.post(
                    "/api/admin/pipeline/start",
                    json={"mode": "daily"},
                    headers=self.headers,
                )
                self.assertEqual(r_start.status_code, 202)
                run_id = r_start.json()["run_id"]
                self.assertEqual(r_start.json()["status"], "QUEUED")

                # İkinci çakışan yazma koşusu -> 409 Conflict
                r_conflict = app_client.post(
                    "/api/admin/pipeline/start",
                    json={"mode": "backfill"},
                    headers=self.headers,
                )
                self.assertEqual(r_conflict.status_code, 409)
                self.assertEqual(r_conflict.json()["active_run_id"], run_id)

                # Koşu detayı (14 PENDING adım önceden oluşturulmuş olmalı)
                r_detail = app_client.get(f"/api/admin/pipeline/runs/{run_id}", headers=self.headers)
                self.assertEqual(r_detail.status_code, 200)
                self.assertEqual(len(r_detail.json()["steps"]), 14)


if __name__ == "__main__":
    unittest.main()
