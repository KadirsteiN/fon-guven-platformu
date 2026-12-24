"""
Veri Doğruluğu, Decimal Normalizasyonu, Mutabakat, FastAPI Ingest/Karantina
ve Geçmiş Backfill Audit Test Paketi
"""

from contextlib import closing
from decimal import Decimal
import gc
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402

import backfill_quarantine_audit  # noqa: E402
import database  # noqa: E402
import main as api_main  # noqa: E402
from reconciliation import (  # noqa: E402
    DECISION_QUARANTINED,
    DECISION_REJECTED,
    DECISION_VERIFIED,
    DecimalValidationError,
    SourceQuote,
    parse_tr_decimal,
    strict_reconcile,
)
import reconciliation_store  # noqa: E402


class TestParseTrDecimal(unittest.TestCase):
    def test_turkish_and_dotted_formats(self):
        self.assertEqual(parse_tr_decimal("1.234,567890"), Decimal("1234.567890"))
        self.assertEqual(parse_tr_decimal("1234.567890"), Decimal("1234.567890"))
        self.assertEqual(parse_tr_decimal("0,648291 TL"), Decimal("0.648291"))
        self.assertEqual(parse_tr_decimal("1,234.567890"), Decimal("1234.567890"))

    def test_round_half_up_to_6_decimals(self):
        self.assertEqual(parse_tr_decimal("0.0000015"), Decimal("0.000002"))
        self.assertEqual(parse_tr_decimal("1.2345674"), Decimal("1.234567"))
        self.assertEqual(parse_tr_decimal("1.2345675"), Decimal("1.234568"))

    def test_rejects_negative_zero_nan_inf_empty(self):
        for bad in ["-1.25", "0", "0,000000", "NaN", "Inf", "-Infinity", "", "   ", None, float("nan"), float("inf")]:
            with self.subTest(bad=bad):
                with self.assertRaises(DecimalValidationError):
                    parse_tr_decimal(bad)


class TestStrictReconcile(unittest.TestCase):
    def test_tefas_priority_and_exact_match_verified(self):
        kap = SourceQuote(source="KAP", fund_code="AFT", date="2026-10-16", price="1,250000")
        tefas = SourceQuote(
            source="TEFAS",
            fund_code="AFT",
            date="2026-10-16",
            price="1.250000",
            total_value="12500000.00",
            unit_count="10000000",
        )
        res = strict_reconcile(kap, peers=[tefas])
        self.assertEqual(res.decision, DECISION_VERIFIED)
        self.assertEqual(res.primary_source, "TEFAS")
        self.assertEqual(res.normalized_price, Decimal("1.250000"))
        self.assertEqual(res.implied_price, Decimal("1.250000"))
        self.assertEqual(res.max_abs_diff, Decimal("0.000000"))

    def test_invalid_primary_price_rejected(self):
        q = SourceQuote(source="TEFAS", fund_code="AFT", date="2026-10-16", price="NaN")
        res = strict_reconcile(q)
        self.assertEqual(res.decision, DECISION_REJECTED)
        self.assertIsNone(res.normalized_price)

    def test_peer_date_mismatch_quarantined(self):
        primary = SourceQuote(source="TEFAS", fund_code="AFT", date="2026-10-16", price="1.250000")
        peer = SourceQuote(source="KAP", fund_code="AFT", date="2026-10-15", price="1.250000")
        res = strict_reconcile(primary, peers=[peer])
        self.assertEqual(res.decision, DECISION_QUARANTINED)
        self.assertTrue(any("DATE_MISMATCH" in r for r in res.reasons))

    def test_abs_diff_over_one_kurus_quarantined(self):
        primary = SourceQuote(source="TEFAS", fund_code="AFT", date="2026-10-16", price="200.000000")
        peer = SourceQuote(source="KAP", fund_code="AFT", date="2026-10-16", price="200.015000")
        res = strict_reconcile(primary, peers=[peer])
        self.assertEqual(res.decision, DECISION_QUARANTINED)
        self.assertEqual(res.max_abs_diff, Decimal("0.015000"))
        self.assertTrue(any("PRICE_DIFF_EXCEEDED" in r for r in res.reasons))

    def test_pct_diff_over_threshold_quarantined(self):
        primary = SourceQuote(source="TEFAS", fund_code="AFT", date="2026-10-16", price="1.000000")
        peer = SourceQuote(source="KAP", fund_code="AFT", date="2026-10-16", price="1.000500")
        res = strict_reconcile(primary, peers=[peer])
        self.assertEqual(res.decision, DECISION_QUARANTINED)
        self.assertEqual(res.max_abs_diff, Decimal("0.000500"))
        self.assertEqual(res.max_pct_diff, Decimal("0.000500"))

    def test_fund_type_jump_threshold(self):
        # Para Piyasası fonu için %5 sıçrama karantina (limit %2)
        mm_quote = SourceQuote(
            source="TEFAS",
            fund_code="TI1",
            date="2026-10-16",
            price="1.050000",
            fund_type="Para Piyasası (TL) Fonu",
        )
        res_mm = strict_reconcile(mm_quote, prev_verified_price="1.000000")
        self.assertEqual(res_mm.decision, DECISION_QUARANTINED)
        self.assertTrue(any("PRICE_JUMP_EXCEEDED" in r for r in res_mm.reasons))

        # Hisse Senedi fonu için %5 sıçrama kabul edilebilir (limit %15)
        eq_quote = SourceQuote(
            source="TEFAS",
            fund_code="MAC",
            date="2026-10-16",
            price="1.050000",
            fund_type="Hisse Senedi Yoğun Fon",
        )
        res_eq = strict_reconcile(eq_quote, prev_verified_price="1.000000")
        self.assertEqual(res_eq.decision, DECISION_VERIFIED)

    def test_implied_price_mismatch_quarantined(self):
        primary = SourceQuote(
            source="TEFAS",
            fund_code="TTA",
            date="2026-10-16",
            price="1.500000",
            total_value="16000000.00",
            unit_count="10000000",  # implied = 1.600000
        )
        res = strict_reconcile(primary)
        self.assertEqual(res.decision, DECISION_QUARANTINED)
        self.assertEqual(res.implied_price, Decimal("1.600000"))
        self.assertTrue(any("IMPLIED_PRICE_MISMATCH" in r for r in res.reasons))


class TestFastApiReconciliationIntegration(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp_dir.name) / "test_fonguven.db"
        database.init_db(self.db_path)
        database.invalidate_cache()
        self.headers = {"Authorization": f"Bearer {api_main.ADMIN_SECRET_TOKEN}"}

        # database.DB_PATH ve reconciliation_store üzerindeki varsayılan db_path'i geçici DB'ye yönlendir
        self.patchers = [
            patch.object(database, "DB_PATH", self.db_path),
            patch.object(reconciliation_store, "get_connection", lambda db_path=None: database.get_connection(db_path or self.db_path)),
        ]
        for p in self.patchers:
            p.start()

        self.client = TestClient(api_main.app)

    def tearDown(self):
        for p in self.patchers:
            p.stop()
        database.invalidate_cache()
        gc.collect()
        self.tmp_dir.cleanup()

    def test_ingest_preserves_verified_snapshot_and_cache_on_quarantine(self):
        # 1. Önce temiz VERIFIED fiyat kaydet
        r1 = self.client.post(
            "/api/admin/ingest/prices",
            headers=self.headers,
            json={
                "run_id": "run-verified-1",
                "quotes": [
                    {
                        "source": "TEFAS",
                        "fund_code": "AFT",
                        "fund_title": "Ak Portföy Yeni Teknolojiler Fonu",
                        "fund_type": "Yabancı Hisse / Teknoloji Fonu",
                        "date": "2026-10-16",
                        "price": "1,250000",
                        "total_value": "12500000,00",
                        "unit_count": "10000000",
                        "peers": [
                            {"source": "KAP", "date": "2026-10-16", "price": "1.250000"}
                        ],
                    }
                ],
            },
        )
        self.assertEqual(r1.status_code, 200)
        b1 = r1.json()
        self.assertEqual(b1["verified_count"], 1)
        self.assertEqual(b1["quarantined_count"], 0)

        # Önbellekte son VERIFIED snapshot simülasyonu
        database.set_cached("funds:snapshot", {"AFT": "1.250000"})

        # 2. Aynı gün için hatalı (QUARANTINED + REJECTED) paket gönder
        r2 = self.client.post(
            "/api/admin/ingest/prices",
            headers=self.headers,
            json={
                "run_id": "run-bad-2",
                "quotes": [
                    {
                        "source": "TEFAS",
                        "fund_code": "AFT",
                        "date": "2026-10-16",
                        "price": "1.500000",
                        "peers": [
                            {"source": "KAP", "date": "2026-10-16", "price": "1.250000"}
                        ],
                    },
                    {
                        "source": "TEFAS",
                        "fund_code": "MAC",
                        "date": "2026-10-16",
                        "price": "-5.00",
                    },
                ],
            },
        )
        self.assertEqual(r2.status_code, 200)
        b2 = r2.json()
        self.assertEqual(b2["verified_count"], 0)
        self.assertEqual(b2["quarantined_count"], 1)
        self.assertEqual(b2["rejected_count"], 1)
        self.assertFalse(b2["cache_invalidated"])

        # Cache ve VERIFIED snapshot kesinlikle bozulmamalı
        self.assertEqual(database.get_cached("funds:snapshot"), {"AFT": "1.250000"})
        with closing(database.get_connection(self.db_path)) as conn:
            row = conn.execute(
                "SELECT price_decimal, verification_status FROM fund_prices WHERE fund_code='AFT' AND date='2026-10-16';"
            ).fetchone()
            self.assertEqual(row["price_decimal"], "1.250000")
            self.assertEqual(row["verification_status"], "VERIFIED")

        # 3. Karantina listeleme ve manuel red / onay akışı
        q_res = self.client.get("/api/admin/reconciliation/quarantine", headers=self.headers)
        self.assertEqual(q_res.status_code, 200)
        q_items = q_res.json()["items"]
        self.assertEqual(len(q_items), 1)
        audit_id = q_items[0]["id"]
        self.assertEqual(q_items[0]["run_id"], "run-bad-2")
        self.assertIn("raw_payload", q_items[0])

        # Manuel RED -> snapshot yine değişmez
        rej_res = self.client.post(
            f"/api/admin/reconciliation/quarantine/{audit_id}/reject",
            headers=self.headers,
            json={"reviewed_by": "qa-admin", "review_note": "Kaynak uyuşmazlığı"},
        )
        self.assertEqual(rej_res.status_code, 200)
        self.assertEqual(rej_res.json()["status"], "REJECTED")
        self.assertEqual(database.get_cached("funds:snapshot"), {"AFT": "1.250000"})

        # Yeni karantina kaydı oluştur ve manuel ONAY dene
        r3 = self.client.post(
            "/api/admin/ingest/prices",
            headers=self.headers,
            json={
                "run_id": "run-approve-3",
                "quotes": [
                    {
                        "source": "TEFAS",
                        "fund_code": "AFT",
                        "date": "2026-10-17",
                        "price": "1.300000",
                        "peers": [
                            {"source": "KAP", "date": "2026-10-17", "price": "1.280000"}
                        ],
                    }
                ],
            },
        )
        approve_id = r3.json()["results"][0]["audit_id"]
        app_res = self.client.post(
            f"/api/admin/reconciliation/quarantine/{approve_id}/approve",
            headers=self.headers,
            json={"reviewed_by": "qa-admin", "review_note": "TEFAS teyit edildi"},
        )
        self.assertEqual(app_res.status_code, 200)
        self.assertEqual(app_res.json()["status"], "APPROVED")

        with closing(database.get_connection(self.db_path)) as conn:
            row_new = conn.execute(
                "SELECT price_decimal, verification_status FROM fund_prices WHERE fund_code='AFT' AND date='2026-10-17';"
            ).fetchone()
            self.assertEqual(row_new["price_decimal"], "1.300000")
            self.assertEqual(row_new["verification_status"], "VERIFIED")

        # Audit log doğrulaması
        aud = self.client.get("/api/admin/reconciliation/audit", headers=self.headers)
        self.assertEqual(aud.status_code, 200)
        self.assertEqual(aud.json()["count"], 4)


class TestBackfillQuarantineAudit(unittest.TestCase):
    def test_dry_run_and_apply(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "legacy.db"
            database.init_db(db_path)
            with closing(database.get_connection(db_path)) as conn:
                conn.execute(
                    "INSERT INTO funds (fund_code, fund_title, fund_type) VALUES ('TI1', 'Para Piyasası', 'Para Piyasası (TL) Fonu');"
                )
                conn.executemany(
                    "INSERT INTO fund_prices (fund_code, date, price, source) VALUES (?, ?, ?, ?);",
                    [
                        ("TI1", "2026-10-01", 1.0000004, "TEFAS"),      # temiz, float yuvarlama normalize edilir
                        ("TI1", "2026-10-02", 1.050000, "TEFAS"),       # %5 sıçrama (limit %2) -> QUARANTINED
                        ("TI1", "2026-10-03", -0.50, "TEFAS"),          # negatif -> QUARANTINED
                        ("TI1", "04.10.2026", 1.005000, "TEFAS"),       # tarih biçim kayması -> QUARANTINED
                        ("TI1", "2026-10-05", 1.008000, "TEFAS"),       # peer farkı >0.01 TL -> QUARANTINED
                    ],
                )
                conn.commit()

            peers_map = {
                "TI1|2026-10-05": [
                    {"source": "KAP", "date": "2026-10-05", "price": "1.030000"}
                ]
            }

            dry = backfill_quarantine_audit.run_backfill_audit(
                db_path=db_path, peers_map=peers_map, apply=False
            )
            self.assertEqual(dry["mode"], "DRY_RUN")
            self.assertEqual(dry["scanned_rows"], 5)
            self.assertEqual(dry["clean_verified_rows"], 1)
            self.assertEqual(dry["quarantined_rows"], 4)

            # Dry-run DB'yi değiştirmemiş olmalı
            with closing(database.get_connection(db_path)) as conn:
                audit_cnt = conn.execute("SELECT COUNT(*) AS c FROM fund_price_audit_logs;").fetchone()["c"]
                self.assertEqual(audit_cnt, 0)

            applied = backfill_quarantine_audit.run_backfill_audit(
                db_path=db_path, peers_map=peers_map, apply=True
            )
            self.assertEqual(applied["mode"], "APPLY")
            self.assertEqual(applied["quarantined_rows"], 4)

            with closing(database.get_connection(db_path)) as conn:
                audit_cnt = conn.execute("SELECT COUNT(*) AS c FROM fund_price_audit_logs;").fetchone()["c"]
                self.assertEqual(audit_cnt, 4)
                clean_row = conn.execute(
                    "SELECT price_decimal, verification_status FROM fund_prices WHERE fund_code='TI1' AND date='2026-10-01';"
                ).fetchone()
                self.assertEqual(clean_row["price_decimal"], "1.000000")
                self.assertEqual(clean_row["verification_status"], "VERIFIED")
                q_row = conn.execute(
                    "SELECT verification_status FROM fund_prices WHERE fund_code='TI1' AND date='2026-10-03';"
                ).fetchone()
                self.assertEqual(q_row["verification_status"], "QUARANTINED")
            gc.collect()


if __name__ == "__main__":
    unittest.main()
