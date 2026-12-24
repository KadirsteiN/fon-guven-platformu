"""
Bağımsız TEFAS Audit Agent — Birim ve Entegrasyon Testleri
Dosya: backend/tests/test_tefas_audit_agent.py
"""

from __future__ import annotations

import ast
from contextlib import closing, redirect_stdout
from datetime import date
from decimal import Decimal
import gc
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from audit_agent.decimal_parser import (
    PRICE_QUANT,
    AuditDecimalError,
    normalize_audit_date,
    parse_audit_decimal,
)
from audit_agent.runner import (
    STATUS_ABORTED_SOURCE_UNAVAILABLE,
    STATUS_COMPLETED,
    STATUS_PAUSED_CIRCUIT_BREAKER,
    run_tefas_audit,
)
from audit_agent.storage import apply_fixes_from_report, get_audit_report, read_db_fund_state
from audit_agent.tefas_client import (
    TEFAS_JSON_API_URL,
    TEFAS_WARMUP_URL,
    IndependentTefasClient,
    TefasFetchOutcome,
    detect_tefas_block,
    parse_fon_analiz_html,
    parse_tefas_json_response,
)
from audit_agent.verifier import (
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
    SEVERITY_INFO,
    verify_fund_three_points,
)
import audit_agent.storage as audit_storage
import database
import main as api_main
import reconciliation_store
import tefas_audit_agent


class FakeTefasClient:
    def __init__(self, mapping):
        self.mapping = mapping
        self.calls = []

    def fetch_fund(self, code: str) -> TefasFetchOutcome:
        up = code.upper()
        self.calls.append(up)
        val = self.mapping.get(up)
        if callable(val):
            return val(up)
        if val is None:
            return TefasFetchOutcome(
                fund_code=up,
                status="SOURCE_BLOCKED",
                http_status=403,
                block_reason="HTTP 403",
            )
        return val

    def close(self):
        pass


class TestIsolationAndParser(unittest.TestCase):
    def test_zero_tefas_fetcher_imports(self):
        targets = list((BACKEND_DIR / "audit_agent").glob("*.py"))
        targets.append(BACKEND_DIR / "tefas_audit_agent.py")
        for py_file in targets:
            tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    for alias in node.names:
                        self.assertNotIn("tefas_fetcher", alias.name, f"{py_file} imports {alias.name}")
                elif isinstance(node, ast.ImportFrom):
                    mod = node.module or ""
                    self.assertNotIn("tefas_fetcher", mod, f"{py_file} imports from {mod}")

    def test_decimal_parser_tr_and_invalid(self):
        self.assertEqual(parse_audit_decimal("1.234,567890"), Decimal("1234.567890"))
        self.assertEqual(parse_audit_decimal("0,050000"), Decimal("0.050000"))
        self.assertEqual(parse_audit_decimal("12.3456789"), Decimal("12.345679"))
        self.assertEqual(parse_audit_decimal("1.234,56 TL"), Decimal("1234.560000"))
        self.assertEqual(normalize_audit_date("24.12.2026"), "2026-12-24")
        self.assertEqual(normalize_audit_date("2026-12-24"), "2026-12-24")

        for bad in ("", "0", "-1.25", "NaN", "Inf", None):
            with self.assertRaises(AuditDecimalError):
                parse_audit_decimal(bad)

    def test_parse_fon_analiz_html_and_waf_block(self):
        html = """
        <html><body>
          <h1 id="MainContent_FormViewMainIndicators_LabelFund">Ornek Hisse Fonu</h1>
          <ul>
            <li>Son Fiyat (TL)<br /><span>12,345678</span></li>
            <li>Fiyat Tarihi<br /><span>24.12.2026</span></li>
            <li>Fon Toplam Değer (TL)<br /><span>1.234.567,80</span></li>
            <li>Tedavüldeki Pay Sayısı<br /><span>100.000,000000</span></li>
            <li>Kategorisi<br /><span>Hisse Senedi Şemsiye Fonu</span></li>
          </ul>
        </body></html>
        """
        ok = parse_fon_analiz_html(html, "abc")
        self.assertEqual(ok.status, "OK")
        self.assertEqual(ok.fund_code, "ABC")
        self.assertEqual(ok.price, Decimal("12.345678"))
        self.assertEqual(ok.date, "2026-12-24")
        self.assertEqual(ok.total_value, Decimal("1234567.80"))
        self.assertEqual(ok.unit_count, Decimal("100000.000000"))
        self.assertIn("Hisse", ok.fund_type or "")

        blocked = parse_fon_analiz_html("<html>Attention Required Cloudflare</html>", "ABC", http_status=403)
        self.assertEqual(blocked.status, "SOURCE_BLOCKED")
        self.assertEqual(blocked.block_reason, "HTTP 403")

        empty = parse_fon_analiz_html("", "ABC", http_status=200)
        self.assertEqual(empty.status, "SOURCE_BLOCKED")

    def test_parse_tefas_json_decimal_and_error_fields(self):
        raw_body = (
            '{"errorCode":null,"errorMessage":null,"resultList":['
            '{"fonKodu":"TI3","fonUnvan":"IS PORTFOY PARA PIYASASI FONU","tarih":"2026-12-23",'
            '"fiyat":0.082511,"tedPaySayisi":16200000000,"kisiSayisi":145210,'
            '"portfoyBuyukluk":1336678200.00,"borsaBultenFiyat":0},'
            '{"fonKodu":"TI3","fonUnvan":"IS PORTFOY PARA PIYASASI FONU","tarih":"2026-12-24",'
            '"fiyat":0.082925,"tedPaySayisi":16224131157,"kisiSayisi":145500,'
            '"portfoyBuyukluk":1345386699.35,"borsaBultenFiyat":0}'
            ']}'
        )
        outcome = parse_tefas_json_response(raw_body, "ti3")
        self.assertEqual(outcome.status, "OK")
        self.assertEqual(outcome.fund_code, "TI3")
        self.assertEqual(outcome.date, "2026-12-24")
        self.assertIsInstance(outcome.price, Decimal)
        self.assertEqual(outcome.price, Decimal("0.082925"))
        self.assertEqual(outcome.total_value, Decimal("1345386699.35"))
        self.assertEqual(outcome.unit_count, Decimal("16224131157.000000"))
        self.assertEqual(outcome.investor_count, 145500)
        self.assertEqual(outcome.exchange_bulletin_price, Decimal("0.000000"))
        self.assertEqual(outcome.api_fund_type, "YAT")

        # parse_float=Decimal hassasiyeti (IEEE-754 float hatası olmadan ROUND_HALF_UP)
        prec_body = (
            '{"errorCode":null,"errorMessage":null,"resultList":['
            '{"fonKodu":"PRC","tarih":"2026-12-24","fiyat":1.0000005}]}'
        )
        prec_out = parse_tefas_json_response(prec_body, "PRC")
        self.assertEqual(prec_out.price, Decimal("1.000001"))

        # target_date verildiğinde o tarihe kadar en güncel kayıt
        earlier_out = parse_tefas_json_response(raw_body, "TI3", target_date="2026-12-23")
        self.assertEqual(earlier_out.date, "2026-12-23")
        self.assertEqual(earlier_out.price, Decimal("0.082511"))

        # errorCode / errorMessage doluysa SOURCE_BLOCKED olarak raporla
        err_body = '{"errorCode":"ERR-224","errorMessage":"Throttling exceeded","resultList":[]}'
        err_out = parse_tefas_json_response(err_body, "TI3")
        self.assertEqual(err_out.status, "SOURCE_BLOCKED")
        self.assertIn("ERR-224", err_out.block_reason or "")
        self.assertEqual(err_out.raw_evidence.get("errorCode"), "ERR-224")
        self.assertEqual(err_out.raw_evidence.get("errorMessage"), "Throttling exceeded")

    def test_bobcmn_challenge_vs_passive_tspd(self):
        # Gerçek Next.js sayfasındaki pasif TSPD scripti engel SAYILMAMALI
        normal_nextjs_html = '<html><head><script src="/TSPD/08123"></script></head><body><div id="__next"></div><script id="__NEXT_DATA__">{}</script></body></html>'
        self.assertIsNone(detect_tefas_block(200, normal_nextjs_html, content_type="text/html", expect_json=False))

        # JSON beklenirken HTML gelirse (bobcmn) -> JS_CHALLENGE_BOBCMN
        bobcmn_html = '<html><script>window["bobcmn"]="abc";</script></html>'
        self.assertEqual(
            detect_tefas_block(200, bobcmn_html, content_type="text/html", expect_json=True),
            "JS_CHALLENGE_BOBCMN",
        )
        # Warmup sayfasında gerçek Next.js gövdesi olmadan bobcmn -> JS_CHALLENGE_BOBCMN
        self.assertEqual(
            detect_tefas_block(200, bobcmn_html, content_type="text/html", expect_json=False),
            "JS_CHALLENGE_BOBCMN",
        )
        # JSON beklenirken düz HTML (bobcmn olmadan) -> HTML_RESPONSE_FOR_JSON
        self.assertEqual(
            detect_tefas_block(200, normal_nextjs_html, content_type="text/html", expect_json=True),
            "HTML_RESPONSE_FOR_JSON",
        )

    def test_client_warmup_fallback_and_session_refresh(self):
        class FakeResp:
            def __init__(self, status_code, text, content_type="application/json"):
                self.status_code = status_code
                self.text = text
                self.headers = {"Content-Type": content_type}

        class FakeSession:
            def __init__(self, post_responses, get_responses=None):
                self.headers = {}
                self.cookies = {}
                self.get_calls = []
                self.post_calls = []
                self._post_responses = list(post_responses)
                self._get_responses = list(get_responses or [])

            def get(self, url, headers=None, timeout=None, params=None):
                self.get_calls.append({"url": url, "headers": dict(headers or {})})
                self.cookies["tefas.clientDeviceId"] = "dev-1"
                self.cookies["NEXT_LOCALE"] = "tr"
                if self._get_responses:
                    return self._get_responses.pop(0)
                return FakeResp(
                    200,
                    '<html><script src="/TSPD/passive"></script><div id="__next">TarihselVeriler</div></html>',
                    "text/html",
                )

            def post(self, url, json=None, headers=None, timeout=None):
                self.post_calls.append({"url": url, "json": dict(json or {}), "headers": dict(headers or {})})
                return self._post_responses.pop(0)

            def close(self):
                pass

        # 1) YAT boş -> EMK dolu fallback + tarih aralığı (son 10 gün)
        empty_json = '{"errorCode":null,"errorMessage":null,"resultList":[]}'
        emk_json = (
            '{"errorCode":null,"errorMessage":null,"resultList":['
            '{"fonKodu":"EM1","fonUnvan":"Emeklilik Fonu","tarih":"2026-12-24",'
            '"fiyat":1.234567,"tedPaySayisi":1000000,"kisiSayisi":500,"portfoyBuyukluk":1234567.00}]}'
        )
        sess = FakeSession([FakeResp(200, empty_json), FakeResp(200, emk_json)])
        client = IndependentTefasClient(
            session=sess,
            min_delay=0.0,
            max_delay=0.0,
            today_fn=lambda: date(2026, 12, 24),
        )
        res = client.fetch_fund("EM1")
        self.assertEqual(res.status, "OK")
        self.assertEqual(res.api_fund_type, "EMK")
        self.assertEqual(res.price, Decimal("1.234567"))
        self.assertEqual(len(sess.get_calls), 1)
        self.assertEqual(sess.get_calls[0]["url"], TEFAS_WARMUP_URL)
        self.assertEqual(sess.get_calls[0]["headers"]["User-Agent"], "python-requests/tefas-client")
        self.assertEqual(sess.get_calls[0]["headers"]["Accept-Language"], "tr-TR,tr;q=0.9")
        self.assertEqual(sess.post_calls[0]["url"], TEFAS_JSON_API_URL)
        self.assertEqual(sess.post_calls[0]["json"]["fonTipi"], "YAT")
        self.assertEqual(sess.post_calls[0]["json"]["basTarih"], "20261214")
        self.assertEqual(sess.post_calls[0]["json"]["bitTarih"], "20261224")
        self.assertEqual(sess.post_calls[1]["json"]["fonTipi"], "EMK")
        self.assertEqual(sess.post_calls[0]["headers"]["Referer"], TEFAS_WARMUP_URL)
        self.assertEqual(sess.post_calls[0]["headers"]["X-Requested-With"], "XMLHttpRequest")

        # 2) YAT + EMK + BYF hepsi boş -> NOT_PUBLISHED (hata değil)
        sess_empty = FakeSession([FakeResp(200, empty_json), FakeResp(200, empty_json), FakeResp(200, empty_json)])
        client_empty = IndependentTefasClient(
            session=sess_empty,
            min_delay=0.0,
            max_delay=0.0,
            today_fn=lambda: date(2026, 12, 24),
        )
        res_empty = client_empty.fetch_fund("NEW", target_date="2026-12-20")
        self.assertEqual(res_empty.status, "NOT_PUBLISHED")
        self.assertEqual([c["json"]["fonTipi"] for c in sess_empty.post_calls], ["YAT", "EMK", "BYF"])
        self.assertEqual(sess_empty.post_calls[0]["json"]["basTarih"], "20261210")
        self.assertEqual(sess_empty.post_calls[0]["json"]["bitTarih"], "20261220")

        # 3) HTML bobcmn challenge -> warmup 1 kez yenilenir ve retry başarılı olur
        sess_retry = FakeSession([
            FakeResp(200, '<html><script>window["bobcmn"]="x";</script></html>', "text/html"),
            FakeResp(200, emk_json, "application/json"),
        ])
        client_retry = IndependentTefasClient(session=sess_retry, min_delay=0.0, max_delay=0.0)
        res_retry = client_retry.fetch_fund("EM1")
        self.assertEqual(res_retry.status, "OK")
        self.assertEqual(len(sess_retry.get_calls), 2)  # İlk warmup + 1 yenileme

        # 4) Yenileme sonrası yine 403 -> SOURCE_BLOCKED
        sess_blk = FakeSession([
            FakeResp(403, "Forbidden", "text/html"),
            FakeResp(403, "Forbidden", "text/html"),
        ])
        client_blk = IndependentTefasClient(session=sess_blk, min_delay=0.0, max_delay=0.0)
        res_blk = client_blk.fetch_fund("EM1")
        self.assertEqual(res_blk.status, "SOURCE_BLOCKED")
        self.assertEqual(res_blk.block_reason, "HTTP 403")
        self.assertEqual(len(sess_blk.get_calls), 2)


class TestThreePointVerifier(unittest.TestCase):
    def test_ok_exact_match(self):
        tefas = TefasFetchOutcome(
            fund_code="AAA",
            status="OK",
            price=Decimal("10.123456"),
            date="2026-12-24",
            total_value=Decimal("1012345.60"),
            unit_count=Decimal("100000.000000"),
        )
        db_row = {"fund_code": "AAA", "date": "2026-12-24", "price_decimal": "10.123456", "verification_status": "VERIFIED"}
        api_payload = {"prices": [{"date": "2026-12-24", "price": "10.123456"}]}
        finding = verify_fund_three_points("AAA", "2026-12-24", tefas, db_row, api_payload)
        self.assertEqual(finding.classifications, [CLASSIFICATION_OK])
        self.assertEqual(finding.severity, SEVERITY_INFO)
        self.assertEqual(finding.raw_evidence, {})

    def test_small_price_high_pct_is_critical(self):
        # 0.05 TL'lik fonda 0.002 TL = %4 sapma -> CRITICAL
        tefas = TefasFetchOutcome(fund_code="SML", status="OK", price=Decimal("0.050000"), date="2026-12-24")
        db_row = {"fund_code": "SML", "date": "2026-12-24", "price_decimal": "0.048000", "verification_status": "VERIFIED"}
        api_payload = {"prices": [{"date": "2026-12-24", "price": "0.048000"}]}
        finding = verify_fund_three_points("SML", "2026-12-24", tefas, db_row, api_payload)
        self.assertIn(CLASSIFICATION_PRICE_MISMATCH, finding.classifications)
        self.assertEqual(finding.severity, SEVERITY_CRITICAL)
        self.assertEqual(finding.abs_diff, Decimal("0.002000"))
        self.assertEqual(finding.pct_diff, Decimal("0.040000"))
        self.assertIn("tefas", finding.raw_evidence)

    def test_precision_loss_detection(self):
        # Aynı tarih, çok küçük yuvarlama kaybı (0.000044 / 100.123456 < 0.0001)
        tefas = TefasFetchOutcome(fund_code="PRC", status="OK", price=Decimal("100.123456"), date="2026-12-24")
        db_row = {"fund_code": "PRC", "date": "2026-12-24", "price_decimal": "100.120000"}
        api_payload = {"prices": [{"date": "2026-12-24", "price": "100.120000"}]}
        finding = verify_fund_three_points("PRC", "2026-12-24", tefas, db_row, api_payload)
        self.assertIn(CLASSIFICATION_PRECISION_LOSS, finding.classifications)

    def test_stale_date_api_drift_math_broken_not_published_blocked(self):
        # STALE_DATE
        f_stale = verify_fund_three_points(
            "STL",
            "2026-12-24",
            TefasFetchOutcome(fund_code="STL", status="OK", price=Decimal("2.000000"), date="2026-12-24"),
            {"fund_code": "STL", "date": "2026-12-23", "price_decimal": "1.950000"},
            {"prices": [{"date": "2026-12-23", "price": "1.950000"}]},
        )
        self.assertIn(CLASSIFICATION_STALE_DATE, f_stale.classifications)

        # API_CACHE_DRIFT (TEFAS ve DB uyumlu, API eski)
        f_drift = verify_fund_three_points(
            "DRF",
            "2026-12-24",
            TefasFetchOutcome(fund_code="DRF", status="OK", price=Decimal("5.000000"), date="2026-12-24"),
            {"fund_code": "DRF", "date": "2026-12-24", "price_decimal": "5.000000"},
            {"prices": [{"date": "2026-12-23", "price": "4.900000"}]},
        )
        self.assertIn(CLASSIFICATION_API_CACHE_DRIFT, f_drift.classifications)

        # MATH_BROKEN (total_value / unit_count != price)
        f_math = verify_fund_three_points(
            "MTH",
            "2026-12-24",
            TefasFetchOutcome(
                fund_code="MTH",
                status="OK",
                price=Decimal("10.000000"),
                date="2026-12-24",
                total_value=Decimal("2000000.00"),
                unit_count=Decimal("100000.000000"),
            ),
            {"fund_code": "MTH", "date": "2026-12-24", "price_decimal": "10.000000"},
            {"prices": [{"date": "2026-12-24", "price": "10.000000"}]},
        )
        self.assertIn(CLASSIFICATION_MATH_BROKEN, f_math.classifications)

        # NOT_PUBLISHED_YET
        f_np = verify_fund_three_points(
            "NPY",
            "2026-12-25",
            TefasFetchOutcome(fund_code="NPY", status="OK", price=Decimal("3.000000"), date="2026-12-24"),
            {"fund_code": "NPY", "date": "2026-12-24", "price_decimal": "3.000000"},
            {"prices": [{"date": "2026-12-24", "price": "3.000000"}]},
        )
        self.assertEqual(f_np.classifications, [CLASSIFICATION_NOT_PUBLISHED_YET])
        self.assertEqual(f_np.severity, SEVERITY_INFO)

        # SOURCE_BLOCKED
        f_blk = verify_fund_three_points(
            "BLK",
            "2026-12-24",
            TefasFetchOutcome(fund_code="BLK", status="SOURCE_BLOCKED", http_status=429, block_reason="HTTP 429"),
            {"fund_code": "BLK", "date": "2026-12-24", "price_decimal": "3.000000"},
            {"prices": [{"date": "2026-12-24", "price": "3.000000"}]},
        )
        self.assertIn(CLASSIFICATION_SOURCE_BLOCKED, f_blk.classifications)

        # NOT_PUBLISHED (tüm fon tiplerinde boş resultList) -> SOURCE_BLOCKED değil, INFO
        f_empty = verify_fund_three_points(
            "EMP",
            "2026-12-24",
            TefasFetchOutcome(fund_code="EMP", status="NOT_PUBLISHED", block_reason="EMPTY_RESULT_LIST_ALL_TYPES"),
            {"fund_code": "EMP", "date": "2026-12-24", "price_decimal": "3.000000"},
            {"prices": [{"date": "2026-12-24", "price": "3.000000"}]},
        )
        self.assertEqual(f_empty.classifications, [CLASSIFICATION_NOT_PUBLISHED_YET])
        self.assertEqual(f_empty.severity, SEVERITY_INFO)

    def test_real_ti3_example_and_rounding_tolerance_no_math_broken(self):
        # Gerçek TI3 örneği: portfoyBuyukluk=1345386699.35, tedPaySayisi=16224131157, fiyat=0.082925
        raw_json = (
            '{"errorCode":null,"errorMessage":null,"resultList":['
            '{"fonKodu":"TI3","fonUnvan":"IS PORTFOY PARA PIYASASI FONU","tarih":"2026-12-24",'
            '"fiyat":0.082925,"tedPaySayisi":16224131157,"kisiSayisi":145500,'
            '"portfoyBuyukluk":1345386699.35,"borsaBultenFiyat":0}]}'
        )
        tefas_ti3 = parse_tefas_json_response(raw_json, "TI3")
        finding = verify_fund_three_points(
            "TI3",
            "2026-12-24",
            tefas_ti3,
            {"fund_code": "TI3", "date": "2026-12-24", "price_decimal": "0.082925", "verification_status": "VERIFIED"},
            {"prices": [{"date": "2026-12-24", "price": "0.082925"}]},
        )
        self.assertEqual(finding.implied_price, Decimal("0.082925"))
        self.assertNotIn(CLASSIFICATION_MATH_BROKEN, finding.classifications)
        self.assertEqual(finding.classifications, [CLASSIFICATION_OK])

        # 0.000001 yuvarlama farkı da MATH_BROKEN üretmemeli
        tefas_round = TefasFetchOutcome(
            fund_code="TI3",
            status="OK",
            price=Decimal("0.082926"),
            date="2026-12-24",
            total_value=Decimal("1345386699.35"),
            unit_count=Decimal("16224131157"),
        )
        finding_round = verify_fund_three_points(
            "TI3",
            "2026-12-24",
            tefas_round,
            {"fund_code": "TI3", "date": "2026-12-24", "price_decimal": "0.082926", "verification_status": "VERIFIED"},
            {"prices": [{"date": "2026-12-24", "price": "0.082926"}]},
        )
        self.assertEqual(finding_round.implied_price, Decimal("0.082925"))
        self.assertNotIn(CLASSIFICATION_MATH_BROKEN, finding_round.classifications)


class TestRunnerReadOnlyAndApi(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.tmp_path = Path(self.tmp.name)
        self.db_path = self.tmp_path / "test_audit.db"
        self.report_dir = self.tmp_path / "reports"
        database.init_db(self.db_path)
        self._seed_funds()

    def tearDown(self):
        gc.collect()
        self.tmp.cleanup()

    def _seed_funds(self):
        with closing(database.get_connection(self.db_path)) as conn:
            for code in ("AAA", "BBB", "CCC", "DDD", "EEE"):
                conn.execute(
                    "INSERT INTO funds (fund_code, fund_title, fund_type) VALUES (?, ?, ?);",
                    (code, f"{code} Test Fonu", "Hisse Senedi"),
                )
            conn.execute(
                """
                INSERT INTO fund_prices (fund_code, date, price, price_decimal, source, verification_status)
                VALUES ('AAA', '2026-12-24', 10.0, '10.000000', 'TEFAS', 'VERIFIED'),
                       ('BBB', '2026-12-24', 0.048, '0.048000', 'TEFAS', 'VERIFIED'),
                       ('CCC', '2026-12-24', 5.0, '5.000000', 'TEFAS', 'VERIFIED'),
                       ('DDD', '2026-12-24', 7.0, '7.000000', 'TEFAS', 'VERIFIED'),
                       ('EEE', '2026-12-24', 8.0, '8.000000', 'TEFAS', 'VERIFIED');
                """
            )
            conn.commit()

    def _snapshot_fund_prices(self):
        with closing(database.get_connection(self.db_path)) as conn:
            rows = conn.execute(
                """
                SELECT fund_code, date, price, price_decimal, investor_count,
                       total_value, unit_count, source, verification_status, last_run_id
                FROM fund_prices
                ORDER BY fund_code ASC, date ASC;
                """
            ).fetchall()
        return [tuple(r) for r in rows]

    def test_canary_abort(self):
        before_rows = self._snapshot_fund_prices()
        client = FakeTefasClient({})  # Tüm kanaryalar 403/SOURCE_BLOCKED
        report = run_tefas_audit(
            funds=["AAA", "BBB"],
            target_date="2026-12-24",
            window="morning",
            canary_funds=["CAN1", "CAN2", "CAN3"],
            tefas_client=client,
            report_out_dir=self.report_dir,
            db_path=self.db_path,
        )
        self.assertEqual(report["run"]["status"], STATUS_ABORTED_SOURCE_UNAVAILABLE)
        self.assertEqual(report["run"]["processed_funds"], 0)
        self.assertEqual(self._snapshot_fund_prices(), before_rows)
        self.assertTrue(Path(report["run"]["json_report_path"]).exists())
        self.assertTrue(Path(report["run"]["md_report_path"]).exists())

    def test_circuit_breaker_and_resume_and_read_only_cache(self):
        database.set_cached("audit_sentinel", {"keep": True}, ttl_sec=300)
        before_rows = self._snapshot_fund_prices()

        # İlk çalışmada: kanarya OK, AAA OK, BBB/CCC/DDD üst üste 3 blok -> PAUSED_CIRCUIT_BREAKER
        first_client = FakeTefasClient(
            {
                "CAN1": TefasFetchOutcome(fund_code="CAN1", status="OK", price=Decimal("1.000000"), date="2026-12-24"),
                "AAA": TefasFetchOutcome(fund_code="AAA", status="OK", price=Decimal("10.000000"), date="2026-12-24"),
            }
        )
        paused = run_tefas_audit(
            funds=["AAA", "BBB", "CCC", "DDD", "EEE"],
            target_date="2026-12-24",
            window="afternoon",
            canary_funds=["CAN1"],
            tefas_client=first_client,
            api_fetcher=lambda c: {"prices": [{"date": "2026-12-24", "price": "10.000000"}]},
            report_out_dir=self.report_dir,
            db_path=self.db_path,
        )
        self.assertEqual(paused["run"]["status"], STATUS_PAUSED_CIRCUIT_BREAKER)
        self.assertEqual(paused["run"]["processed_funds"], 4)  # AAA + BBB + CCC + DDD
        self.assertEqual(paused["run"]["checkpoint"]["remaining_funds"], ["EEE"])

        # Salt-okunur ve cache korunumu garantisi (tüm fund_prices tablosu byte-for-byte aynı)
        self.assertEqual(database.get_cached("audit_sentinel"), {"keep": True})
        self.assertEqual(self._snapshot_fund_prices(), before_rows)

        # Resume -> kalan EEE tamamlanır
        resume_client = FakeTefasClient(
            {
                "EEE": TefasFetchOutcome(fund_code="EEE", status="OK", price=Decimal("8.000000"), date="2026-12-24"),
            }
        )
        resumed = run_tefas_audit(
            resume_report_id=paused["run"]["report_id"],
            tefas_client=resume_client,
            api_fetcher=lambda c: {"prices": [{"date": "2026-12-24", "price": "8.000000"}]},
            report_out_dir=self.report_dir,
            db_path=self.db_path,
        )
        self.assertEqual(resumed["run"]["status"], STATUS_COMPLETED)
        self.assertEqual(resumed["run"]["processed_funds"], 5)
        self.assertNotIn("AAA", resume_client.calls)
        self.assertEqual(resume_client.calls, ["EEE"])
        self.assertEqual(database.get_cached("audit_sentinel"), {"keep": True})
        self.assertEqual(self._snapshot_fund_prices(), before_rows)

    def test_apply_fixes_dry_run_and_real_and_fastapi_endpoints(self):
        client = FakeTefasClient(
            {
                "CAN1": TefasFetchOutcome(fund_code="CAN1", status="OK", price=Decimal("1.000000"), date="2026-12-24"),
                "AAA": TefasFetchOutcome(fund_code="AAA", status="OK", price=Decimal("10.000000"), date="2026-12-24"),
                "BBB": TefasFetchOutcome(fund_code="BBB", status="OK", price=Decimal("0.050000"), date="2026-12-24"),
            }
        )
        api_prices = {"AAA": "10.000000", "BBB": "0.048000"}
        report = run_tefas_audit(
            funds=["AAA", "BBB"],
            target_date="2026-12-24",
            window="manual",
            canary_funds=["CAN1"],
            tefas_client=client,
            api_fetcher=lambda c: {"prices": [{"date": "2026-12-24", "price": api_prices[c]}]},
            report_out_dir=self.report_dir,
            db_path=self.db_path,
        )
        report_id = report["run"]["report_id"]

        # Markdown UTF-8 ve sıralama: BBB (CRITICAL) en üstte
        self.assertEqual(report["findings"][0]["fund_code"], "BBB")
        md_text = Path(report["run"]["md_report_path"]).read_text(encoding="utf-8")
        self.assertIn("TEFAS Bağımsız Denetim Raporu", md_text)
        json_obj = json.loads(Path(report["run"]["json_report_path"]).read_text(encoding="utf-8"))
        self.assertEqual(json_obj["run"]["report_id"], report_id)

        # Uçtan uca FastAPI TestClient (geçici SQLite DB'ye yönlendirilmiş, mock yok)
        db_conn_redirect = lambda db_path=None: database.get_connection(db_path or self.db_path)
        app_client = TestClient(api_main.app)
        self.assertEqual(app_client.get("/api/admin/audit-reports").status_code, 401)
        headers = {"Authorization": f"Bearer {api_main.ADMIN_SECRET_TOKEN}"}

        with patch.object(database, "DB_PATH", self.db_path), \
             patch.object(audit_storage, "get_connection", db_conn_redirect), \
             patch.object(reconciliation_store, "get_connection", db_conn_redirect):
            # 1) Rapor listeleme
            r1 = app_client.get("/api/admin/audit-reports", headers=headers)
            self.assertEqual(r1.status_code, 200)
            self.assertEqual(r1.json()["count"], 1)
            self.assertEqual(r1.json()["items"][0]["report_id"], report_id)

            # 2) Sınıf + önem derecesi filtreleme
            r2 = app_client.get(
                f"/api/admin/audit-reports/{report_id}?classification=PRICE_MISMATCH&severity=CRITICAL",
                headers=headers,
            )
            self.assertEqual(r2.status_code, 200)
            self.assertEqual(r2.json()["finding_count"], 1)
            self.assertEqual(r2.json()["findings"][0]["fund_code"], "BBB")

            # 3) dry_run=True -> DB değişmez
            r3 = app_client.post(
                f"/api/admin/audit-reports/{report_id}/apply-fixes",
                json={"funds": ["AAA", "BBB"], "dry_run": True},
                headers=headers,
            )
            self.assertEqual(r3.status_code, 200)
            self.assertTrue(r3.json()["dry_run"])
            self.assertEqual(r3.json()["planned_count"], 1)
            self.assertEqual(read_db_fund_state("BBB", db_path=self.db_path)["price_decimal"], "0.048000")

            # 4) dry_run=False -> reconciliation_store üzerinden VERIFIED yazar
            r4 = app_client.post(
                f"/api/admin/audit-reports/{report_id}/apply-fixes",
                json={"funds": ["BBB"], "dry_run": False, "reviewed_by": "qa-admin"},
                headers=headers,
            )
            self.assertEqual(r4.status_code, 200)
            self.assertFalse(r4.json()["dry_run"])
            self.assertEqual(r4.json()["applied_count"], 1)
            self.assertEqual(r4.json()["ingest_result"]["verified_count"], 1)
            self.assertEqual(read_db_fund_state("BBB", db_path=self.db_path)["price_decimal"], "0.050000")

    def test_cli_apply_fixes_defaults_to_dry_run(self):
        client = FakeTefasClient(
            {
                "CAN1": TefasFetchOutcome(fund_code="CAN1", status="OK", price=Decimal("1.000000"), date="2026-12-24"),
                "BBB": TefasFetchOutcome(fund_code="BBB", status="OK", price=Decimal("0.050000"), date="2026-12-24"),
            }
        )
        report = run_tefas_audit(
            funds=["BBB"],
            target_date="2026-12-24",
            window="manual",
            canary_funds=["CAN1"],
            tefas_client=client,
            api_fetcher=lambda c: {"prices": [{"date": "2026-12-24", "price": "0.048000"}]},
            report_out_dir=self.report_dir,
            db_path=self.db_path,
        )
        report_id = report["run"]["report_id"]

        # Bayrak vermeden çağrı -> varsayılan dry_run=True (DB değişmemeli)
        buf_dry = io.StringIO()
        with redirect_stdout(buf_dry):
            rc = tefas_audit_agent.main(
                ["--apply-fixes", report_id, "--funds", "BBB", "--db", str(self.db_path)]
            )
        self.assertEqual(rc, 0)
        dry_json = json.loads(buf_dry.getvalue())
        self.assertTrue(dry_json["dry_run"])
        self.assertEqual(dry_json["planned_count"], 1)
        self.assertEqual(read_db_fund_state("BBB", db_path=self.db_path)["price_decimal"], "0.048000")

        # --no-dry-run -> reconciliation_store üzerinden uygular
        buf_real = io.StringIO()
        with redirect_stdout(buf_real):
            rc2 = tefas_audit_agent.main(
                ["--apply-fixes", report_id, "--funds", "BBB", "--no-dry-run", "--db", str(self.db_path)]
            )
        self.assertEqual(rc2, 0)
        real_json = json.loads(buf_real.getvalue())
        self.assertFalse(real_json["dry_run"])
        self.assertEqual(real_json["ingest_result"]["verified_count"], 1)
        self.assertEqual(read_db_fund_state("BBB", db_path=self.db_path)["price_decimal"], "0.050000")

    def test_local_testclient_api_base_url(self):
        client = FakeTefasClient(
            {
                "CAN1": TefasFetchOutcome(fund_code="CAN1", status="OK", price=Decimal("1.000000"), date="2026-12-24"),
                "AAA": TefasFetchOutcome(fund_code="AAA", status="OK", price=Decimal("10.000000"), date="2026-12-24"),
            }
        )
        with patch.object(database, "DB_PATH", self.db_path), \
             patch.object(api_main, "ensure_fund_prices_exist", lambda codes: None):
            report = run_tefas_audit(
                funds=["AAA"],
                target_date="2026-12-24",
                window="manual",
                api_base_url="local",
                canary_funds=["CAN1"],
                tefas_client=client,
                report_out_dir=self.report_dir,
                db_path=self.db_path,
            )
        self.assertEqual(report["run"]["status"], STATUS_COMPLETED)
        self.assertEqual(report["findings"][0]["fund_code"], "AAA")
        self.assertEqual(report["findings"][0]["api_date"], "2026-12-24")
        self.assertEqual(report["findings"][0]["api_price"], "10.000000")
        self.assertEqual(report["findings"][0]["classifications"], [CLASSIFICATION_OK])

    def test_missing_fund_returns_404_no_synthetic_seed(self):
        import snapshot_manager
        import tefas_fetcher

        # 1) restore_single_fund_from_snapshot bilinmeyen fon için 0 döner, DB'ye yazmaz
        with patch.object(snapshot_manager, "read_snapshot_data", return_value={"funds": [], "prices": {}}):
            restored = snapshot_manager.restore_single_fund_from_snapshot("NOEXIST", db_path=self.db_path)
        self.assertEqual(restored, 0)
        self.assertIsNone(read_db_fund_state("NOEXIST", db_path=self.db_path))

        # 2) bulk_upsert_fund_prices sentetik kaynağı reddeder ve gerçek kayıtta price_decimal/unit_count/last_run_id yazar
        saved_synth = database.bulk_upsert_fund_prices(
            [
                {
                    "fund_code": "AAA",
                    "date": "2026-12-25",
                    "price": "9.999999",
                    "source": "TEFAS_FALLBACK_SEED",
                }
            ],
            db_path=self.db_path,
        )
        self.assertEqual(saved_synth, 0)
        with closing(database.get_connection(self.db_path)) as conn:
            synth_row = conn.execute(
                "SELECT * FROM fund_prices WHERE fund_code = 'AAA' AND date = '2026-12-25';"
            ).fetchone()
        self.assertIsNone(synth_row)

        saved_real = database.bulk_upsert_fund_prices(
            [
                {
                    "fund_code": "AAA",
                    "date": "2026-12-25",
                    "price": "10.123456",
                    "total_value": "1012345.60",
                    "unit_count": "100000",
                    "source": "TEFAS_API",
                    "last_run_id": "run-test-1",
                }
            ],
            db_path=self.db_path,
        )
        self.assertEqual(saved_real, 1)
        row = read_db_fund_state("AAA", target_date="2026-12-25", db_path=self.db_path)
        self.assertEqual(row["price_decimal"], "10.123456")
        self.assertEqual(row["unit_count"], "100000.000000")
        self.assertEqual(row["last_run_id"], "run-test-1")

        # 3) GET /api/funds/NOEXIST canlı TEFAS yokken 404 (DATA_UNAVAILABLE) döner
        app_client = TestClient(api_main.app)
        with patch.object(database, "DB_PATH", self.db_path), \
             patch.object(snapshot_manager, "read_snapshot_data", return_value={"funds": [], "prices": {}}), \
             patch.object(tefas_fetcher, "fetch_tefas_history_chunked", side_effect=RuntimeError("WAF")):
            resp = app_client.get("/api/funds/NOEXIST")
        self.assertEqual(resp.status_code, 404)
        self.assertEqual(resp.json()["detail"]["code"], "DATA_UNAVAILABLE")
        self.assertIsNone(read_db_fund_state("NOEXIST", db_path=self.db_path))

    def test_stale_db_equal_api_no_drift_and_fallback_source_critical(self):
        # GTA/GUM/TCD senaryosu: DB ve API aynı eski tarihte/fiyatta -> SADECE STALE_DATE
        f_stale_only = verify_fund_three_points(
            "GTA",
            "2026-12-24",
            TefasFetchOutcome(fund_code="GTA", status="OK", price=Decimal("5.200000"), date="2026-12-24"),
            {"fund_code": "GTA", "date": "2026-10-20", "price_decimal": "4.900000", "source": "TEFAS_API"},
            {"prices": [{"date": "2026-10-20", "price": "4.900000", "source": "TEFAS_API"}]},
        )
        self.assertIn(CLASSIFICATION_STALE_DATE, f_stale_only.classifications)
        self.assertNotIn(CLASSIFICATION_API_CACHE_DRIFT, f_stale_only.classifications)

        # DB boş + API 404 -> SADECE STALE_DATE (API_CACHE_DRIFT yok)
        f_missing_both = verify_fund_three_points(
            "MIS",
            "2026-12-24",
            TefasFetchOutcome(fund_code="MIS", status="OK", price=Decimal("1.000000"), date="2026-12-24"),
            None,
            {"_error": "HTTP 404"},
        )
        self.assertIn(CLASSIFICATION_STALE_DATE, f_missing_both.classifications)
        self.assertNotIn(CLASSIFICATION_API_CACHE_DRIFT, f_missing_both.classifications)

        # TI3 senaryosu: DB boş + API TEFAS_FALLBACK_SEED dönüyor -> FALLBACK_SOURCE (CRITICAL) + API_CACHE_DRIFT
        f_fallback = verify_fund_three_points(
            "TI3",
            "2026-12-24",
            TefasFetchOutcome(fund_code="TI3", status="OK", price=Decimal("0.085306"), date="2026-12-24"),
            None,
            {"prices": [{"date": "2026-10-20", "price": "11.803538", "source": "TEFAS_FALLBACK_SEED"}]},
        )
        self.assertIn(CLASSIFICATION_FALLBACK_SOURCE, f_fallback.classifications)
        self.assertIn(CLASSIFICATION_API_CACHE_DRIFT, f_fallback.classifications)
        self.assertEqual(f_fallback.severity, SEVERITY_CRITICAL)
        self.assertEqual(f_fallback.primary_classification, CLASSIFICATION_FALLBACK_SOURCE)

        # Rapor yüzde gösterimi (JSON pct_diff_percent + Markdown Yüzde Fark (%))
        f_dict = f_fallback.to_dict()
        self.assertEqual(f_dict["pct_diff_unit"], "ratio")
        self.assertTrue(f_dict["pct_diff_percent"].endswith("%"))
        from audit_agent.reporter import render_markdown_report
        md = render_markdown_report(
            {
                "run": {
                    "report_id": "test_rep",
                    "status": "COMPLETED",
                    "window_label": "manual",
                    "target_date": "2026-12-24",
                    "started_at": "2026-12-24T12:00:00+00:00",
                    "finished_at": "2026-12-24T12:00:01+00:00",
                    "processed_funds": 1,
                    "total_funds": 1,
                },
                "findings": [
                    {
                        **verify_fund_three_points(
                            "SML",
                            "2026-12-24",
                            TefasFetchOutcome(fund_code="SML", status="OK", price=Decimal("0.050000"), date="2026-12-24"),
                            {"fund_code": "SML", "date": "2026-12-24", "price_decimal": "0.048000", "source": "TEFAS_API"},
                            {"prices": [{"date": "2026-12-24", "price": "0.048000", "source": "TEFAS_API"}]},
                        ).to_dict()
                    }
                ],
            }
        )
        self.assertIn("Yüzde Fark (%)", md)
        self.assertIn("%4.0000", md)

    def test_fetcher_writes_decimal_unit_count_and_does_not_skip_latest_window(self):
        from datetime import datetime, timedelta
        import tefas_fetcher

        today = datetime.now()
        d_prev = (today - timedelta(days=1)).strftime("%Y-%m-%d")
        d_curr = today.strftime("%Y-%m-%d")

        # DB'de son pencere %58'den fazla eski (unit_count NULL) kayıtla dolu olsa bile atlanmamalı
        with closing(database.get_connection(self.db_path)) as conn:
            conn.execute("INSERT INTO funds (fund_code, fund_title, fund_type) VALUES ('TI3', 'TI3', 'Para Piyasası');")
            old_rows = [
                ("TI3", (today - timedelta(days=i)).strftime("%Y-%m-%d"), 0.082, "TEFAS_API")
                for i in range(1, 20)
            ]
            conn.executemany(
                "INSERT INTO fund_prices (fund_code, date, price, source) VALUES (?, ?, ?, ?);",
                old_rows,
            )
            conn.commit()

        class FakeFetcherResp:
            def __init__(self, status_code, text, content_type="application/json"):
                self.status_code = status_code
                self.text = text
                self.headers = {"Content-Type": content_type}

        class FakeFetcherSession:
            def __init__(self):
                self.posts = []

            def get(self, url, headers=None, timeout=None):
                return FakeFetcherResp(200, "<html></html>", "text/html")

            def post(self, url, json=None, data=None, headers=None, timeout=None):
                self.posts.append(url)
                if "BindHistoryInfo" in url:
                    return FakeFetcherResp(404, '{"errorCode":"ERR-006"}')
                payload = (
                    '{"resultList":['
                    f'{{"fonKodu":"TI3","fonUnvan":"IS PORTFOY PARA PIYASASI FONU","tarih":"{d_prev}",'
                    '"fiyat":0.082925,"tedPaySayisi":16224131157,"kisiSayisi":145500,"portfoyBuyukluk":1345386699.35},'
                    f'{{"fonKodu":"TI3","fonUnvan":"IS PORTFOY PARA PIYASASI FONU","tarih":"{d_curr}",'
                    '"fiyat":0.085306,"tedPaySayisi":16300000000,"kisiSayisi":146000,"portfoyBuyukluk":1390487800.00}'
                    ']}'
                )
                return FakeFetcherResp(200, payload)

        fake_sess = FakeFetcherSession()
        with patch.object(database, "DB_PATH", self.db_path), \
             patch.object(tefas_fetcher, "_LEGACY_ENDPOINT_DISABLED", True), \
             patch.object(tefas_fetcher.requests, "Session", return_value=fake_sess):
            res = tefas_fetcher.fetch_tefas_history(
                "TI3",
                (today - timedelta(days=20)).strftime("%Y-%m-%d"),
                d_curr,
            )

        self.assertGreaterEqual(res["saved_count"], 2)
        latest = read_db_fund_state("TI3", target_date=d_curr, db_path=self.db_path)
        self.assertIsNotNone(latest)
        self.assertEqual(latest["price_decimal"], "0.085306")
        self.assertEqual(latest["unit_count"], "16300000000.000000")
        self.assertTrue(bool(latest["last_run_id"]))


if __name__ == "__main__":
    unittest.main()
