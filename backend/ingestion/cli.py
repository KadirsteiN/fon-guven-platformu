"""
14 Adımlı TEFAS Veri Hattı CLI Giriş Noktası
Dosya: backend/ingestion/cli.py

Kullanım:
  python -m ingestion.cli --mode daily|backfill|verify_only [--days 30] [--run-id <id>] [--funds AFT,TTE] [--db-path <sqlite>]
"""

from __future__ import annotations

import argparse
from decimal import Decimal
import json
import os
from pathlib import Path
import sys
from typing import Any, Dict, List, Optional, Sequence

from .pipeline import run_ingestion_pipeline

VALID_MODES = ("daily", "backfill", "verify_only")
SUCCESS_STATUSES = frozenset({"COMPLETED", "COMPLETED_WITH_WARNINGS"})


def _parse_funds(raw: Optional[str]) -> Optional[List[str]]:
    if not raw:
        return None
    codes = [part.strip().upper() for part in str(raw).split(",") if part.strip()]
    return codes or None


def _positive_int(raw: str) -> int:
    try:
        val = int(raw)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"Geçersiz tam sayı: {raw!r}") from exc
    if val < 1:
        raise argparse.ArgumentTypeError("days değeri en az 1 olmalıdır.")
    return val


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m ingestion.cli",
        description="Fon Güven — 14 Adımlı Bulk-First TEFAS Veri Hattı CLI",
    )
    parser.add_argument(
        "--mode",
        required=True,
        choices=VALID_MODES,
        help="Çalıştırma modu: daily, backfill veya verify_only",
    )
    parser.add_argument(
        "--days",
        type=_positive_int,
        default=None,
        help="Backfill gün sayısı (örn: 30)",
    )
    parser.add_argument(
        "--run-id",
        dest="run_id",
        default=None,
        help="Devralınacak mevcut QUEUED koşu kimliği",
    )
    parser.add_argument(
        "--funds",
        default=None,
        help="Virgülle ayrılmış fon kodları filtresi (örn: AFT,TTE)",
    )
    parser.add_argument(
        "--db-path",
        dest="db_path",
        default=None,
        help="İsteğe bağlı yerel SQLite veritabanı yolu",
    )
    return parser


def _json_default(obj: Any) -> Any:
    if isinstance(obj, Decimal):
        return str(obj)
    return str(obj)


def _build_cli_summary(detail: Dict[str, Any]) -> Dict[str, Any]:
    run = detail.get("run") or {}
    steps = detail.get("steps") or []
    step_summary = [
        {
            "step_no": s.get("step_no"),
            "step_key": s.get("step_key"),
            "status": s.get("status"),
            "checked_count": s.get("checked_count"),
            "passed_count": s.get("passed_count"),
            "failed_count": s.get("failed_count"),
            "message": s.get("message"),
        }
        for s in steps
    ]
    step14 = next((s for s in steps if s.get("step_no") == 14), None)
    readback_samples = []
    if step14 and isinstance(step14.get("evidence"), dict):
        readback_samples = step14["evidence"].get("readback_samples") or []
    return {
        "run_id": run.get("run_id"),
        "mode": run.get("mode"),
        "status": run.get("status"),
        "date_from": run.get("date_from"),
        "date_to": run.get("date_to"),
        "total_funds": run.get("total_funds"),
        "staged_count": run.get("staged_count"),
        "passed_count": run.get("passed_count"),
        "quarantined_count": run.get("quarantined_count"),
        "published_count": run.get("published_count"),
        "current_step": run.get("current_step"),
        "started_at": run.get("started_at"),
        "finished_at": run.get("finished_at"),
        "summary": run.get("summary") or {},
        "readback_samples": readback_samples,
        "steps": step_summary,
    }


def _maybe_enable_postgres(db_path: Optional[Path]) -> None:
    if db_path is not None:
        return
    dsn = os.environ.get("DATABASE_URL", "").strip()
    if dsn.startswith(("postgres://", "postgresql://")):
        os.environ.setdefault("DB_ENGINE", "postgresql")


def main(
    argv: Optional[Sequence[str]] = None,
    *,
    pipeline_kwargs: Optional[Dict[str, Any]] = None,
) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    db_path = Path(args.db_path) if args.db_path else None
    run_id = (args.run_id or "").strip() or None
    funds = _parse_funds(args.funds)

    _maybe_enable_postgres(db_path)

    extra = dict(pipeline_kwargs or {})
    try:
        detail = run_ingestion_pipeline(
            mode=args.mode,
            days=args.days,
            run_id=run_id,
            funds=funds,
            db_path=db_path,
            **extra,
        )
    except Exception as exc:
        err_payload = {
            "run_id": run_id,
            "mode": args.mode,
            "status": "FAILED",
            "error": f"{type(exc).__name__}: {exc}",
        }
        print(json.dumps(err_payload, ensure_ascii=False, default=_json_default), flush=True)
        return 1

    payload = _build_cli_summary(detail)
    print(json.dumps(payload, ensure_ascii=False, default=_json_default), flush=True)

    status = str(payload.get("status") or "").upper()
    return 0 if status in SUCCESS_STATUSES else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
