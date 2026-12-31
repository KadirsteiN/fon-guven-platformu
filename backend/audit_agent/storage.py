"""
TEFAS Audit Agent — Salt-Okunur DB Okuma, Rapor Kalıcılığı ve Kontrollü Düzeltme
Dosya: backend/audit_agent/storage.py

Güvenlik Kuralları:
- Denetim sırasında `fund_prices` tablosuna ASLA yazılmaz ve cache temizlenmez.
- Yalnızca `audit_runs` ve `audit_findings` tablolarına rapor/checkpoint kaydedilir.
- Kontrollü düzeltme (`apply_fixes_from_report`) varsayılan olarak `dry_run=True`
  çalışır ve gerçek yazım (`dry_run=False`) mutlaka `reconciliation_store.ingest_fund_quotes`
  üzerinden geçer.
"""

from __future__ import annotations

from contextlib import closing
from datetime import datetime, timezone
from decimal import Decimal
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

from database import (
    db_table_exists,
    execute_dialect,
    get_connection,
    is_postgres_connection,
    is_postgres_primary,
    pg_query,
)
from reconciliation_store import ingest_fund_quotes

from .decimal_parser import PRICE_QUANT, UNIT_QUANT, VALUE_QUANT, decimal_str
from .verifier import (
    CLASSIFICATION_NOT_PUBLISHED_YET,
    CLASSIFICATION_OK,
    SEVERITY_RANK,
    FundAuditFinding,
)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe_json(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, default=str)


def list_active_fund_codes(db_path: Optional[Path] = None) -> List[str]:
    """Veritabanındaki takip edilen tüm fon kodlarını sıralı olarak okur (salt-okunur)."""
    with closing(get_connection(db_path)) as conn:
        rows = execute_dialect(conn, "SELECT fund_code FROM funds ORDER BY fund_code ASC;").fetchall()
        return [str(r["fund_code"]).strip().upper() for r in rows if r["fund_code"]]


def read_db_fund_state(
    fund_code: str,
    *,
    target_date: Optional[str] = None,
    db_path: Optional[Path] = None,
) -> Optional[Dict[str, Any]]:
    """
    `fund_prices` tablosundan salt-okunur olarak ilgili fonun hedef tarih veya
    en güncel satırını getirir.
    """
    code = str(fund_code or "").strip().upper()
    if not code:
        return None
    with closing(get_connection(db_path)) as conn:
        if target_date:
            row = execute_dialect(
                conn,
                """
                SELECT fund_code, date, price, price_decimal, investor_count,
                       total_value, unit_count, source, verification_status, last_run_id
                FROM fund_prices
                WHERE fund_code = ? AND date = ?
                LIMIT 1;
                """,
                (code, target_date),
            ).fetchone()
            if row:
                return dict(row)

        row = execute_dialect(
            conn,
            """
            SELECT fund_code, date, price, price_decimal, investor_count,
                   total_value, unit_count, source, verification_status, last_run_id
            FROM fund_prices
            WHERE fund_code = ?
            ORDER BY date DESC
            LIMIT 1;
            """,
            (code,),
        ).fetchone()
        return dict(row) if row else None


def save_audit_run(
    *,
    report_id: str,
    window_label: str,
    target_date: Optional[str],
    status: str,
    total_funds: int,
    processed_funds: int,
    counts: Dict[str, int],
    canary_summary: Dict[str, Any],
    summary: Dict[str, Any],
    checkpoint: Dict[str, Any],
    started_at: str,
    finished_at: Optional[str] = None,
    json_report_path: Optional[str] = None,
    md_report_path: Optional[str] = None,
    db_path: Optional[Path] = None,
) -> None:
    """`audit_runs` tablosuna denetim çalıştırması özetini UPSERT eder."""
    with closing(get_connection(db_path)) as conn:
        execute_dialect(
            conn,
            """
            INSERT INTO audit_runs (
                report_id, window_label, target_date, status,
                total_funds, processed_funds, ok_count, issue_count,
                critical_count, high_count, medium_count, low_count, info_count,
                canary_summary_json, summary_json, checkpoint_json,
                json_report_path, md_report_path, started_at, finished_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(report_id) DO UPDATE SET
                window_label = excluded.window_label,
                target_date = excluded.target_date,
                status = excluded.status,
                total_funds = excluded.total_funds,
                processed_funds = excluded.processed_funds,
                ok_count = excluded.ok_count,
                issue_count = excluded.issue_count,
                critical_count = excluded.critical_count,
                high_count = excluded.high_count,
                medium_count = excluded.medium_count,
                low_count = excluded.low_count,
                info_count = excluded.info_count,
                canary_summary_json = excluded.canary_summary_json,
                summary_json = excluded.summary_json,
                checkpoint_json = excluded.checkpoint_json,
                json_report_path = COALESCE(excluded.json_report_path, audit_runs.json_report_path),
                md_report_path = COALESCE(excluded.md_report_path, audit_runs.md_report_path),
                finished_at = excluded.finished_at;
            """,
            (
                report_id,
                window_label,
                target_date,
                status,
                int(total_funds),
                int(processed_funds),
                int(counts.get("ok_count", 0)),
                int(counts.get("issue_count", 0)),
                int(counts.get("critical_count", 0)),
                int(counts.get("high_count", 0)),
                int(counts.get("medium_count", 0)),
                int(counts.get("low_count", 0)),
                int(counts.get("info_count", 0)),
                _safe_json(canary_summary),
                _safe_json(summary),
                _safe_json(checkpoint),
                json_report_path,
                md_report_path,
                started_at,
                finished_at,
            ),
        )
        conn.commit()


def save_audit_finding(
    report_id: str,
    finding: FundAuditFinding,
    *,
    db_path: Optional[Path] = None,
) -> None:
    """`audit_findings` tablosuna tek bir fonun bulgusunu UPSERT eder."""
    with closing(get_connection(db_path)) as conn:
        execute_dialect(
            conn,
            """
            INSERT INTO audit_findings (
                report_id, fund_code, target_date, primary_classification,
                classifications_json, severity,
                tefas_date, tefas_price, tefas_total_value, tefas_unit_count, tefas_fund_type, implied_price,
                db_date, db_price, db_unit_count, db_status,
                api_date, api_price, abs_diff, pct_diff,
                reasons_json, raw_evidence_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(report_id, fund_code) DO UPDATE SET
                target_date = excluded.target_date,
                primary_classification = excluded.primary_classification,
                classifications_json = excluded.classifications_json,
                severity = excluded.severity,
                tefas_date = excluded.tefas_date,
                tefas_price = excluded.tefas_price,
                tefas_total_value = excluded.tefas_total_value,
                tefas_unit_count = excluded.tefas_unit_count,
                tefas_fund_type = excluded.tefas_fund_type,
                implied_price = excluded.implied_price,
                db_date = excluded.db_date,
                db_price = excluded.db_price,
                db_unit_count = excluded.db_unit_count,
                db_status = excluded.db_status,
                api_date = excluded.api_date,
                api_price = excluded.api_price,
                abs_diff = excluded.abs_diff,
                pct_diff = excluded.pct_diff,
                reasons_json = excluded.reasons_json,
                raw_evidence_json = excluded.raw_evidence_json;
            """,
            (
                report_id,
                finding.fund_code,
                finding.target_date,
                finding.primary_classification,
                _safe_json(finding.classifications),
                finding.severity,
                finding.tefas_date,
                decimal_str(finding.tefas_price, PRICE_QUANT),
                decimal_str(finding.tefas_total_value, VALUE_QUANT),
                decimal_str(finding.tefas_unit_count, UNIT_QUANT),
                finding.tefas_fund_type,
                decimal_str(finding.implied_price, PRICE_QUANT),
                finding.db_date,
                decimal_str(finding.db_price, PRICE_QUANT),
                decimal_str(finding.db_unit_count, UNIT_QUANT),
                finding.db_status,
                finding.api_date,
                decimal_str(finding.api_price, PRICE_QUANT),
                decimal_str(finding.abs_diff, PRICE_QUANT),
                decimal_str(finding.pct_diff, PRICE_QUANT),
                _safe_json(finding.reasons),
                _safe_json(finding.raw_evidence),
            ),
        )
        conn.commit()


def _safe_json_loads(raw: Any, default: Any) -> Any:
    if raw is None:
        return default
    if isinstance(raw, (dict, list)):
        return raw
    try:
        parsed = json.loads(raw) if raw else default
        return parsed if parsed is not None else default
    except Exception:
        return default


def _hydrate_run_row(row: Any) -> Dict[str, Any]:
    d = dict(row)
    for col in ("canary_summary_json", "summary_json", "checkpoint_json"):
        if col in d:
            raw = d.pop(col, "{}")
            key = col.replace("_json", "")
            d[key] = _safe_json_loads(raw, {})
    d.setdefault("canary_summary", {})
    d.setdefault("summary", {})
    d.setdefault("checkpoint", {})
    return d


def _hydrate_finding_row(row: Any) -> Dict[str, Any]:
    d = dict(row)
    for col, key, default in (
        ("classifications_json", "classifications", []),
        ("reasons_json", "reasons", []),
        ("raw_evidence_json", "raw_evidence", {}),
    ):
        raw = d.pop(col, None)
        d[key] = _safe_json_loads(raw, default)
    return d


def load_checkpoint(
    report_id: str,
    *,
    db_path: Optional[Path] = None,
) -> Optional[Dict[str, Any]]:
    """Kaldığı yerden devam etmek için `audit_runs` ve mevcut bulguları yükler."""
    with closing(get_connection(db_path)) as conn:
        run_row = execute_dialect(
            conn,
            "SELECT * FROM audit_runs WHERE report_id = ? LIMIT 1;",
            (report_id,),
        ).fetchone()
        if not run_row:
            return None
        finding_rows = execute_dialect(
            conn,
            "SELECT * FROM audit_findings WHERE report_id = ? ORDER BY fund_code ASC;",
            (report_id,),
        ).fetchall()
    return {
        "run": _hydrate_run_row(run_row),
        "findings": [_hydrate_finding_row(r) for r in finding_rows],
    }


def list_audit_runs(
    *,
    limit: int = 25,
    window: Optional[str] = None,
    status: Optional[str] = None,
    db_path: Optional[Path] = None,
) -> List[Dict[str, Any]]:
    """Hafif denetim turu özeti döndürür (dev checkpoint/raw_evidence gömülmez)."""
    safe_limit = max(1, min(int(limit or 25), 100))
    clauses: List[str] = []
    params: List[Any] = []
    if window:
        clauses.append("window_label = ?")
        params.append(window.strip().lower())
    if status:
        clauses.append("status = ?")
        params.append(status.strip().upper())

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    params.append(safe_limit)

    try:
        if is_postgres_primary(db_path):
            tbl_rows = pg_query(
                "SELECT 1 AS ok FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'audit_runs' LIMIT 1;"
            )
            if not tbl_rows:
                return []
            pg_clauses: List[str] = []
            pg_params: List[Any] = []
            if window:
                pg_clauses.append("window_label = %s")
                pg_params.append(window.strip().lower())
            if status:
                pg_clauses.append("status = %s")
                pg_params.append(status.strip().upper())
            pg_where = f"WHERE {' AND '.join(pg_clauses)}" if pg_clauses else ""
            pg_params.append(safe_limit)
            rows = pg_query(
                f"""
                SELECT report_id, window_label, target_date, status,
                       total_funds, processed_funds, ok_count, issue_count,
                       critical_count, high_count, medium_count, low_count, info_count,
                       canary_summary_json, summary_json, started_at, finished_at, created_at
                FROM audit_runs
                {pg_where}
                ORDER BY started_at DESC
                LIMIT %s;
                """,
                tuple(pg_params),
            )
            return [_hydrate_run_row(r) for r in rows]

        with closing(get_connection(db_path)) as conn:
            if not db_table_exists(conn, "audit_runs"):
                return []
            rows = execute_dialect(
                conn,
                f"""
                SELECT report_id, window_label, target_date, status,
                       total_funds, processed_funds, ok_count, issue_count,
                       critical_count, high_count, medium_count, low_count, info_count,
                       canary_summary_json, summary_json, started_at, finished_at, created_at
                FROM audit_runs
                {where_sql}
                ORDER BY started_at DESC
                LIMIT ?;
                """,
                tuple(params),
            ).fetchall()
        return [_hydrate_run_row(r) for r in rows]
    except Exception:
        return []


def get_audit_reports_health(db_path: Optional[Path] = None) -> Dict[str, Any]:
    """Audit ve pipeline tablolarının varlığını ve satır sayılarını döndürür."""
    target_tables = (
        "audit_runs",
        "audit_findings",
        "pipeline_runs",
        "pipeline_step_logs",
        "fund_prices_staging",
        "fund_prices_quarantine",
        "price_revision_logs",
        "fund_prices",
    )
    table_status: Dict[str, Dict[str, Any]] = {}
    if is_postgres_primary(db_path):
        tbl_rows = pg_query(
            "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public';"
        )
        existing = {str(r.get("name") or "") for r in tbl_rows if r.get("name")}
        for tname in target_tables:
            exists = tname in existing
            row_count = 0
            if exists:
                try:
                    cnt_rows = pg_query(f"SELECT COUNT(*) AS c FROM {tname};")
                    row_count = int(cnt_rows[0]["c"]) if cnt_rows and cnt_rows[0].get("c") is not None else 0
                except Exception:
                    row_count = -1
            table_status[tname] = {"exists": exists, "row_count": row_count}
        db_engine = "postgresql"
    else:
        with closing(get_connection(db_path)) as conn:
            db_engine = "postgresql" if is_postgres_connection(conn) else "sqlite"
            for tname in target_tables:
                exists = db_table_exists(conn, tname)
                row_count = 0
                if exists:
                    try:
                        fetched = execute_dialect(conn, f"SELECT COUNT(*) AS c FROM {tname};").fetchone()
                        row_count = int((fetched["c"] if isinstance(fetched, dict) else fetched[0]) or 0)
                    except Exception:
                        row_count = -1
                table_status[tname] = {"exists": exists, "row_count": row_count}

    return {
        "status": "ok" if all(v["exists"] for v in table_status.values()) else "degraded",
        "db_engine": db_engine,
        "tables": table_status,
        "checked_at": _utc_now_iso(),
    }


def get_audit_report(
    report_id: str,
    *,
    classification: Optional[str] = None,
    severity: Optional[str] = None,
    db_path: Optional[Path] = None,
) -> Optional[Dict[str, Any]]:
    """Tek bir denetim raporunu ve filtrelenmiş/sıralı bulgularını döndürür."""
    with closing(get_connection(db_path)) as conn:
        run_row = execute_dialect(
            conn,
            "SELECT * FROM audit_runs WHERE report_id = ? LIMIT 1;",
            (report_id,),
        ).fetchone()
        if not run_row:
            return None
        finding_rows = execute_dialect(
            conn,
            "SELECT * FROM audit_findings WHERE report_id = ?;",
            (report_id,),
        ).fetchall()

    findings = [_hydrate_finding_row(r) for r in finding_rows]

    if severity:
        sev_upper = severity.strip().upper()
        findings = [f for f in findings if str(f.get("severity", "")).upper() == sev_upper]

    if classification:
        cls_upper = classification.strip().upper()
        findings = [
            f
            for f in findings
            if str(f.get("primary_classification", "")).upper() == cls_upper
            or cls_upper in [str(c).upper() for c in (f.get("classifications") or [])]
        ]

    def _sort_key(f: Dict[str, Any]):
        sev = SEVERITY_RANK.get(str(f.get("severity") or "INFO").upper(), 99)
        try:
            pct = Decimal(str(f.get("pct_diff") or "0"))
        except Exception:
            pct = Decimal("0")
        try:
            ab = Decimal(str(f.get("abs_diff") or "0"))
        except Exception:
            ab = Decimal("0")
        return (sev, -pct, -ab, str(f.get("fund_code") or ""))

    findings.sort(key=_sort_key)

    return {
        "run": _hydrate_run_row(run_row),
        "finding_count": len(findings),
        "findings": findings,
    }


def apply_fixes_from_report(
    report_id: str,
    fund_codes: Sequence[str],
    *,
    dry_run: bool = True,
    reviewed_by: str = "audit-agent",
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    """
    Rapor bulgularındaki seçili fonlar için kontrollü düzeltme yapar.
    - Varsayılan `dry_run=True` olduğunda hiçbir DB değişikliği yapılmaz.
    - `dry_run=False` olduğunda yalnızca geçerli TEFAS fiyatı/tarihi olan bulgular
      `reconciliation_store.ingest_fund_quotes(...)` hattına gönderilir.
    """
    report = get_audit_report(report_id, db_path=db_path)
    if report is None:
        raise LookupError(f"Denetim raporu bulunamadı: {report_id}")

    wanted = {str(c).strip().upper() for c in fund_codes if str(c).strip()}
    if not wanted:
        raise ValueError("En az bir fon kodu (--funds) belirtilmelidir.")

    by_code = {f["fund_code"]: f for f in report["findings"]}
    candidates: List[Dict[str, Any]] = []
    skipped: List[Dict[str, str]] = []

    for code in sorted(wanted):
        item = by_code.get(code)
        if not item:
            skipped.append({"fund_code": code, "reason": "Raporda bu fon kodu bulunamadı."})
            continue

        tags = set(item.get("classifications") or [])
        if tags == {CLASSIFICATION_OK}:
            skipped.append({"fund_code": code, "reason": "Fon zaten OK durumunda."})
            continue
        if tags == {CLASSIFICATION_NOT_PUBLISHED_YET}:
            skipped.append({"fund_code": code, "reason": "TEFAS verisi henüz yayınlanmamış."})
            continue
        if not item.get("tefas_price") or not item.get("tefas_date"):
            skipped.append({"fund_code": code, "reason": "Geçerli bağımsız TEFAS fiyat/tarih kanıtı yok."})
            continue

        quote_payload: Dict[str, Any] = {
            "source": "TEFAS",
            "fund_code": code,
            "date": item["tefas_date"],
            "price": item["tefas_price"],
            "total_value": item.get("tefas_total_value"),
            "unit_count": item.get("tefas_unit_count"),
            "fund_type": item.get("tefas_fund_type"),
            "raw_payload": {
                "origin": "tefas_audit_agent_fix",
                "report_id": report_id,
                "reviewed_by": reviewed_by,
                "previous_db_price": item.get("db_price"),
                "previous_db_date": item.get("db_date"),
                "classifications": item.get("classifications"),
                "tefas_evidence": (item.get("raw_evidence") or {}).get("tefas"),
            },
        }
        candidates.append(quote_payload)

    if dry_run:
        return {
            "report_id": report_id,
            "dry_run": True,
            "planned_count": len(candidates),
            "skipped_count": len(skipped),
            "planned_fixes": [
                {
                    "fund_code": c["fund_code"],
                    "date": c["date"],
                    "price": c["price"],
                    "previous_db_price": c["raw_payload"]["previous_db_price"],
                    "previous_db_date": c["raw_payload"]["previous_db_date"],
                }
                for c in candidates
            ],
            "skipped": skipped,
        }

    if not candidates:
        return {
            "report_id": report_id,
            "dry_run": False,
            "applied_count": 0,
            "skipped_count": len(skipped),
            "ingest_result": None,
            "skipped": skipped,
        }

    fix_run_id = f"audit-fix-{report_id}-{datetime.now(timezone.utc).strftime('%H%M%S')}"
    ingest_res = ingest_fund_quotes(
        candidates,
        run_id=fix_run_id,
        db_path=db_path,
    )
    return {
        "report_id": report_id,
        "dry_run": False,
        "fix_run_id": fix_run_id,
        "applied_count": len(candidates),
        "skipped_count": len(skipped),
        "ingest_result": ingest_res,
        "skipped": skipped,
    }
