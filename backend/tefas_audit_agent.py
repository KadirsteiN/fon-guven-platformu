"""
Bağımsız TEFAS Audit Agent — Komut Satırı Arayüzü (CLI)
Dosya: backend/tefas_audit_agent.py

Örnek kullanımlar:
  python tefas_audit_agent.py --window morning --api-base-url http://127.0.0.1:8000
  python tefas_audit_agent.py --window morning --api-base-url local
  python tefas_audit_agent.py --funds TI3,TCD,GTA --window manual --min-delay 1.0 --max-delay 2.5
  python tefas_audit_agent.py --resume morning_20261224_083000_ab12cd
  python tefas_audit_agent.py --apply-fixes morning_20261224_083000_ab12cd --funds TI3,TCD --dry-run
  python tefas_audit_agent.py --apply-fixes morning_20261224_083000_ab12cd --funds TI3,TCD --no-dry-run
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import List, Optional

_BACKEND_DIR = Path(__file__).resolve().parent
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from audit_agent.runner import VALID_WINDOWS, run_tefas_audit
from audit_agent.storage import apply_fixes_from_report
from audit_agent.tefas_client import VALID_TEFAS_SOURCES
from database import init_db


def _split_codes(raw: Optional[str]) -> Optional[List[str]]:
    if not raw:
        return None
    codes = [part.strip().upper() for part in raw.split(",") if part.strip()]
    return codes or None


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Fon Güven — Bağımsız 3 Noktalı TEFAS Denetim Ajanı (Salt-Okunur)"
    )
    parser.add_argument("--funds", help="Virgülle ayrılmış fon kodları (ör: TI3,TCD,GTA).")
    parser.add_argument("--date", dest="target_date", help="Hedef fiyat tarihi (YYYY-MM-DD veya DD.MM.YYYY).")
    parser.add_argument(
        "--window",
        choices=VALID_WINDOWS,
        default="manual",
        help="Denetim penceresi etiketi: morning | afternoon | manual.",
    )
    parser.add_argument(
        "--source",
        choices=VALID_TEFAS_SOURCES,
        default="json_api",
        help="Bağımsız TEFAS okuma kaynağı: json_api (varsayılan) | fon_analiz_html (yedek).",
    )
    parser.add_argument(
        "--api-base-url",
        default=None,
        help="Canlı site API taban adresi (ör: http://127.0.0.1:8000 veya yerel TestClient için 'local').",
    )
    parser.add_argument("--min-delay", type=float, default=0.8, help="İstekler arası min bekleme (sn).")
    parser.add_argument("--max-delay", type=float, default=2.0, help="İstekler arası max bekleme (sn).")
    parser.add_argument(
        "--canary-funds",
        default=None,
        help="Kanarya kontrolü için virgülle ayrılmış fon kodları.",
    )
    parser.add_argument(
        "--resume",
        default=None,
        help="Checkpoint üzerinden devam edilecek report_id.",
    )
    parser.add_argument(
        "--report-out",
        default=None,
        help="JSON ve Markdown raporların yazılacağı klasör.",
    )
    parser.add_argument(
        "--apply-fixes",
        default=None,
        help="Belirtilen report_id bulgularından seçili fonları reconciliation_store hattıyla düzelt.",
    )
    parser.add_argument(
        "--dry-run",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="--apply-fixes için varsayılan olarak açıktır (DB'ye yazmadan planı gösterir; uygulamak için --no-dry-run).",
    )
    parser.add_argument(
        "--execute",
        action="store_true",
        default=False,
        help="--apply-fixes için gerçek DB güncellemesini açıkça onaylar (--no-dry-run ile eşdeğer).",
    )
    parser.add_argument(
        "--db",
        default=None,
        help="Alternatif SQLite veritabanı yolu (varsayılan: backend/fon_platformu.db).",
    )
    return parser


def main(argv: Optional[List[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    db_path = Path(args.db) if args.db else None

    init_db(db_path)

    if args.apply_fixes:
        selected_funds = _split_codes(args.funds)
        if not selected_funds:
            parser.error("--apply-fixes için --funds ABC,DEF belirtilmelidir.")
        effective_dry_run = False if args.execute else bool(args.dry_run)
        res = apply_fixes_from_report(
            args.apply_fixes,
            selected_funds,
            dry_run=effective_dry_run,
            db_path=db_path,
        )
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0

    report = run_tefas_audit(
        funds=_split_codes(args.funds),
        target_date=args.target_date,
        window=args.window,
        source=args.source,
        api_base_url=args.api_base_url,
        canary_funds=_split_codes(args.canary_funds),
        min_delay=args.min_delay,
        max_delay=args.max_delay,
        resume_report_id=args.resume,
        report_out_dir=Path(args.report_out) if args.report_out else None,
        db_path=db_path,
    )
    run = report["run"]
    summary = {
        "report_id": run["report_id"],
        "status": run["status"],
        "window": run["window_label"],
        "processed_funds": run["processed_funds"],
        "total_funds": run["total_funds"],
        "ok_count": run["ok_count"],
        "issue_count": run["issue_count"],
        "critical_count": run["critical_count"],
        "high_count": run["high_count"],
        "medium_count": run["medium_count"],
        "low_count": run["low_count"],
        "json_report_path": run.get("json_report_path"),
        "md_report_path": run.get("md_report_path"),
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
