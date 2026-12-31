"""
14 Adımlı Veri Hattı Veritabanı Katmanı (PostgreSQL / SQLite Çift Diyalekt Atomik İşlemler)
Dosya: backend/ingestion/store.py
"""

from __future__ import annotations

from contextlib import closing
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
import json
import os
from pathlib import Path
import threading
from typing import Any, Dict, List, Optional, Sequence, Tuple
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

try:
    import psycopg2
    from psycopg2.extras import RealDictCursor
except ImportError:
    psycopg2 = None  # type: ignore[assignment]
    RealDictCursor = None  # type: ignore[assignment]

from database import (
    begin_write_transaction,
    db_table_exists,
    execute_dialect,
    executemany_dialect,
    get_connection,
    invalidate_cache,
    is_postgres_connection,
    is_postgres_primary,
)

from .decimal_utils import (
    APPROVED_SOURCES,
    PRICE_QUANT,
    VALUE_QUANT,
    format_decimal_6,
    is_synthetic_source,
)
from .gates import STEP_DEFINITIONS, StagingCandidate


_PG_SCHEMA_LOCK = threading.Lock()
_INITIALIZED_PG_DSNS: set[str] = set()


def _sanitize_pg_dsn(raw_dsn: str) -> str:
    """Strips channel_binding=require parameter unsupported by some libpq builds."""
    dsn = str(raw_dsn or "").strip()
    if "channel_binding" not in dsn:
        return dsn
    parsed = urlparse(dsn)
    filtered_q = [
        (k, v)
        for (k, v) in parse_qsl(parsed.query, keep_blank_values=True)
        if k.lower() != "channel_binding"
    ]
    return urlunparse(parsed._replace(query=urlencode(filtered_q)))


_PG_SCHEMA_STATEMENTS: Tuple[str, ...] = (
    # Live Neon fund_prices column compatibility (idempotent)
    "ALTER TABLE fund_prices ADD COLUMN IF NOT EXISTS price_decimal TEXT;",
    "ALTER TABLE fund_prices ADD COLUMN IF NOT EXISTS unit_count TEXT;",
    "ALTER TABLE fund_prices ADD COLUMN IF NOT EXISTS verification_status TEXT DEFAULT 'VERIFIED';",
    "ALTER TABLE fund_prices ADD COLUMN IF NOT EXISTS last_run_id TEXT;",
    # 1. fund_price_audit_logs
    """
    CREATE TABLE IF NOT EXISTS fund_price_audit_logs (
        id BIGSERIAL PRIMARY KEY,
        run_id TEXT NOT NULL,
        fund_code TEXT NOT NULL,
        price_date TEXT,
        source_name TEXT NOT NULL,
        decision TEXT NOT NULL CHECK(decision IN ('VERIFIED', 'QUARANTINED', 'REJECTED')),
        normalized_price TEXT,
        total_value TEXT,
        unit_count TEXT,
        investor_count INTEGER,
        abs_diff TEXT,
        pct_diff TEXT,
        jump_pct TEXT,
        implied_price TEXT,
        reasons_json TEXT NOT NULL DEFAULT '[]',
        peer_comparisons_json TEXT NOT NULL DEFAULT '[]',
        raw_payload TEXT NOT NULL,
        review_status TEXT NOT NULL DEFAULT 'PENDING'
            CHECK(review_status IN ('AUTO_VERIFIED', 'PENDING', 'APPROVED', 'REJECTED')),
        reviewed_by TEXT,
        review_note TEXT,
        reviewed_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    """,
    # 2. audit_runs
    """
    CREATE TABLE IF NOT EXISTS audit_runs (
        report_id TEXT PRIMARY KEY,
        window_label TEXT NOT NULL DEFAULT 'manual',
        target_date TEXT,
        status TEXT NOT NULL,
        total_funds INTEGER NOT NULL DEFAULT 0,
        processed_funds INTEGER NOT NULL DEFAULT 0,
        ok_count INTEGER NOT NULL DEFAULT 0,
        issue_count INTEGER NOT NULL DEFAULT 0,
        critical_count INTEGER NOT NULL DEFAULT 0,
        high_count INTEGER NOT NULL DEFAULT 0,
        medium_count INTEGER NOT NULL DEFAULT 0,
        low_count INTEGER NOT NULL DEFAULT 0,
        info_count INTEGER NOT NULL DEFAULT 0,
        canary_summary_json TEXT NOT NULL DEFAULT '{}',
        summary_json TEXT NOT NULL DEFAULT '{}',
        checkpoint_json TEXT NOT NULL DEFAULT '{}',
        json_report_path TEXT,
        md_report_path TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    """,
    # 3. audit_findings
    """
    CREATE TABLE IF NOT EXISTS audit_findings (
        id BIGSERIAL PRIMARY KEY,
        report_id TEXT NOT NULL,
        fund_code TEXT NOT NULL,
        target_date TEXT,
        primary_classification TEXT NOT NULL,
        classifications_json TEXT NOT NULL DEFAULT '[]',
        severity TEXT NOT NULL,
        tefas_date TEXT,
        tefas_price TEXT,
        tefas_total_value TEXT,
        tefas_unit_count TEXT,
        tefas_fund_type TEXT,
        implied_price TEXT,
        db_date TEXT,
        db_price TEXT,
        db_unit_count TEXT,
        db_status TEXT,
        api_date TEXT,
        api_price TEXT,
        abs_diff TEXT,
        pct_diff TEXT,
        reasons_json TEXT NOT NULL DEFAULT '[]',
        raw_evidence_json TEXT NOT NULL DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(report_id, fund_code),
        FOREIGN KEY (report_id) REFERENCES audit_runs(report_id) ON DELETE CASCADE
    );
    """,
    # 4. pipeline_runs
    """
    CREATE TABLE IF NOT EXISTS pipeline_runs (
        run_id TEXT PRIMARY KEY,
        mode TEXT NOT NULL CHECK(mode IN ('daily', 'backfill', 'verify_only')),
        status TEXT NOT NULL CHECK(status IN (
            'QUEUED', 'RUNNING', 'COMPLETED', 'COMPLETED_WITH_WARNINGS',
            'FAILED', 'ABORTED_SOURCE_BLOCKED'
        )),
        target_date TEXT,
        date_from TEXT,
        date_to TEXT,
        total_funds INTEGER NOT NULL DEFAULT 0,
        staged_count INTEGER NOT NULL DEFAULT 0,
        passed_count INTEGER NOT NULL DEFAULT 0,
        quarantined_count INTEGER NOT NULL DEFAULT 0,
        published_count INTEGER NOT NULL DEFAULT 0,
        current_step INTEGER NOT NULL DEFAULT 0,
        summary_json TEXT NOT NULL DEFAULT '{}',
        started_at TEXT NOT NULL,
        finished_at TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    """,
    # 5. pipeline_step_logs
    """
    CREATE TABLE IF NOT EXISTS pipeline_step_logs (
        id BIGSERIAL PRIMARY KEY,
        run_id TEXT NOT NULL,
        round_no INTEGER NOT NULL,
        step_no INTEGER NOT NULL,
        step_key TEXT NOT NULL,
        step_title TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN (
            'PENDING', 'RUNNING', 'PASSED', 'WARNING', 'FAILED', 'SKIPPED'
        )),
        checked_count INTEGER NOT NULL DEFAULT 0,
        passed_count INTEGER NOT NULL DEFAULT 0,
        failed_count INTEGER NOT NULL DEFAULT 0,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        message TEXT NOT NULL DEFAULT '',
        evidence_json TEXT NOT NULL DEFAULT '{}',
        started_at TEXT,
        finished_at TEXT,
        UNIQUE(run_id, step_no),
        FOREIGN KEY (run_id) REFERENCES pipeline_runs(run_id) ON DELETE CASCADE
    );
    """,
    # 6. fund_prices_staging
    """
    CREATE TABLE IF NOT EXISTS fund_prices_staging (
        id BIGSERIAL PRIMARY KEY,
        run_id TEXT NOT NULL,
        fund_code TEXT NOT NULL,
        fund_type TEXT,
        date TEXT NOT NULL,
        price_decimal TEXT NOT NULL,
        total_value_decimal TEXT,
        unit_count_decimal TEXT,
        investor_count INTEGER,
        source TEXT NOT NULL,
        raw_payload_hash TEXT NOT NULL,
        gate_status TEXT NOT NULL DEFAULT 'STAGED',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(run_id, fund_code, date),
        FOREIGN KEY (run_id) REFERENCES pipeline_runs(run_id) ON DELETE CASCADE
    );
    """,
    # 7. fund_prices_quarantine
    """
    CREATE TABLE IF NOT EXISTS fund_prices_quarantine (
        id BIGSERIAL PRIMARY KEY,
        run_id TEXT NOT NULL,
        fund_code TEXT NOT NULL,
        date TEXT,
        failed_step_no INTEGER NOT NULL,
        failed_gate TEXT NOT NULL,
        severity TEXT NOT NULL,
        reason TEXT NOT NULL,
        tefas_price_decimal TEXT,
        existing_db_price_decimal TEXT,
        secondary_price_decimal TEXT,
        evidence_json TEXT NOT NULL DEFAULT '{}',
        resolution_status TEXT NOT NULL DEFAULT 'OPEN'
            CHECK(resolution_status IN ('OPEN', 'APPROVED', 'REJECTED')),
        created_at TEXT NOT NULL,
        resolved_at TEXT,
        FOREIGN KEY (run_id) REFERENCES pipeline_runs(run_id) ON DELETE CASCADE
    );
    """,
    # 8. price_revision_logs
    """
    CREATE TABLE IF NOT EXISTS price_revision_logs (
        id BIGSERIAL PRIMARY KEY,
        run_id TEXT NOT NULL,
        fund_code TEXT NOT NULL,
        date TEXT NOT NULL,
        old_price_decimal TEXT NOT NULL,
        new_price_decimal TEXT NOT NULL,
        abs_diff_decimal TEXT NOT NULL,
        detected_at TEXT NOT NULL,
        FOREIGN KEY (run_id) REFERENCES pipeline_runs(run_id) ON DELETE CASCADE
    );
    """,
    # 5 composite indexes (Migration 004)
    "CREATE INDEX IF NOT EXISTS idx_fund_prices_code_date_desc ON fund_prices (fund_code, date DESC);",
    "CREATE INDEX IF NOT EXISTS idx_fund_prices_date_desc ON fund_prices (date DESC);",
    "CREATE INDEX IF NOT EXISTS idx_pipeline_steps_run_round_step ON pipeline_step_logs (run_id, round_no, step_no);",
    "CREATE INDEX IF NOT EXISTS idx_quarantine_res_run ON fund_prices_quarantine (resolution_status, run_id);",
    "CREATE INDEX IF NOT EXISTS idx_audit_findings_rep_sev ON audit_findings (report_id, severity);",
    # Operational indexes (Migrations 001-003)
    "CREATE INDEX IF NOT EXISTS idx_audit_decision_review ON fund_price_audit_logs (decision, review_status, created_at DESC);",
    "CREATE INDEX IF NOT EXISTS idx_audit_fund_date ON fund_price_audit_logs (fund_code, price_date DESC);",
    "CREATE INDEX IF NOT EXISTS idx_audit_run_id ON fund_price_audit_logs (run_id);",
    "CREATE INDEX IF NOT EXISTS idx_audit_runs_started ON audit_runs (started_at DESC);",
    "CREATE INDEX IF NOT EXISTS idx_audit_findings_report_sev ON audit_findings (report_id, severity, primary_classification);",
    "CREATE INDEX IF NOT EXISTS idx_audit_findings_fund ON audit_findings (fund_code, created_at DESC);",
    "CREATE INDEX IF NOT EXISTS idx_pipeline_runs_started ON pipeline_runs (started_at DESC);",
    "CREATE INDEX IF NOT EXISTS idx_pipeline_steps_run ON pipeline_step_logs (run_id, step_no ASC);",
    "CREATE INDEX IF NOT EXISTS idx_staging_run_status ON fund_prices_staging (run_id, gate_status);",
    "CREATE INDEX IF NOT EXISTS idx_quarantine_status_run ON fund_prices_quarantine (resolution_status, run_id, created_at DESC);",
    "CREATE INDEX IF NOT EXISTS idx_revision_fund_date ON price_revision_logs (fund_code, date DESC);",
)


def ensure_pipeline_schema_pg(conn: Any) -> None:
    """Idempotently creates the 8 operational tables, 5+ composite indexes, and live fund_prices columns on PostgreSQL."""
    for stmt in _PG_SCHEMA_STATEMENTS:
        execute_dialect(conn, stmt)
    conn.commit()


def _open_store_connection(db_path: Optional[Path] = None) -> Any:
    """
    Opens SQLite when db_path is explicitly provided or PG mode is inactive.
    Opens psycopg2 (RealDictCursor) when db_path is None, is_postgres_primary(None) is True,
    and DATABASE_URL starts with postgres:// or postgresql://.
    """
    if db_path is not None:
        return get_connection(db_path)

    raw_dsn = os.environ.get("DATABASE_URL", "").strip()
    if is_postgres_primary(None) and raw_dsn.startswith(("postgres://", "postgresql://")):
        if psycopg2 is None or RealDictCursor is None:
            raise RuntimeError("psycopg2 yüklü değil; PostgreSQL bağlantısı açılamadı.")
        clean_dsn = _sanitize_pg_dsn(raw_dsn)
        conn = psycopg2.connect(clean_dsn, cursor_factory=RealDictCursor)
        with _PG_SCHEMA_LOCK:
            if clean_dsn not in _INITIALIZED_PG_DSNS:
                try:
                    ensure_pipeline_schema_pg(conn)
                    _INITIALIZED_PG_DSNS.add(clean_dsn)
                except Exception:
                    try:
                        conn.rollback()
                    except Exception:
                        pass
                    conn.close()
                    raise
        return conn

    return get_connection(db_path)


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe_json(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, default=str)


def _safe_loads(raw: Any, default: Any) -> Any:
    if raw is None:
        return default
    if isinstance(raw, (dict, list)):
        return raw
    try:
        out = json.loads(raw) if raw else default
        return out if out is not None else default
    except Exception:
        return default


def create_pipeline_run(
    run_id: str,
    mode: str,
    *,
    target_date: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    status: str = "QUEUED",
    db_path: Optional[Path] = None,
) -> None:
    now = _utc_now()
    with closing(_open_store_connection(db_path)) as conn:
        execute_dialect(
            conn,
            """
            INSERT INTO pipeline_runs (
                run_id, mode, status, target_date, date_from, date_to,
                total_funds, staged_count, passed_count, quarantined_count,
                published_count, current_step, summary_json, started_at
            ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, '{}', ?);
            """,
            (run_id, mode, status, target_date, date_from, date_to, now),
        )
        executemany_dialect(
            conn,
            """
            INSERT INTO pipeline_step_logs (
                run_id, round_no, step_no, step_key, step_title, status,
                checked_count, passed_count, failed_count, duration_ms,
                message, evidence_json
            ) VALUES (?, ?, ?, ?, ?, 'PENDING', 0, 0, 0, 0, '', '{}')
            ON CONFLICT(run_id, step_no) DO NOTHING;
            """,
            [(run_id, r_no, s_no, s_key, s_title) for (r_no, s_no, s_key, s_title) in STEP_DEFINITIONS],
        )
        conn.commit()


def adopt_or_create_pipeline_run(
    run_id: str,
    mode: str,
    *,
    target_date: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    status: str = "RUNNING",
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    """
    Mevcut bir QUEUED koşuyu (ör. Vercel tarafından oluşturulmuş) temiz biçimde
    RUNNING durumuna geçirir veya kayıt yoksa oluşturur; 14 adım logunun tamamının
    var olmasını (ON CONFLICT DO NOTHING) garanti eder.
    """
    now = _utc_now()
    with closing(_open_store_connection(db_path)) as conn:
        existing = execute_dialect(
            conn,
            "SELECT run_id, status FROM pipeline_runs WHERE run_id = ? LIMIT 1;",
            (run_id,),
        ).fetchone()
        if existing:
            prev_status = str(existing["status"])
            execute_dialect(
                conn,
                """
                UPDATE pipeline_runs
                SET status = ?,
                    target_date = COALESCE(?, target_date),
                    date_from = COALESCE(?, date_from),
                    date_to = COALESCE(?, date_to)
                WHERE run_id = ?;
                """,
                (status, target_date, date_from, date_to, run_id),
            )
            adopted = True
        else:
            prev_status = None
            execute_dialect(
                conn,
                """
                INSERT INTO pipeline_runs (
                    run_id, mode, status, target_date, date_from, date_to,
                    total_funds, staged_count, passed_count, quarantined_count,
                    published_count, current_step, summary_json, started_at
                ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, '{}', ?)
                ON CONFLICT(run_id) DO NOTHING;
                """,
                (run_id, mode, status, target_date, date_from, date_to, now),
            )
            execute_dialect(
                conn,
                """
                UPDATE pipeline_runs
                SET status = ?,
                    target_date = COALESCE(?, target_date),
                    date_from = COALESCE(?, date_from),
                    date_to = COALESCE(?, date_to)
                WHERE run_id = ?;
                """,
                (status, target_date, date_from, date_to, run_id),
            )
            adopted = False

        executemany_dialect(
            conn,
            """
            INSERT INTO pipeline_step_logs (
                run_id, round_no, step_no, step_key, step_title, status,
                checked_count, passed_count, failed_count, duration_ms,
                message, evidence_json
            ) VALUES (?, ?, ?, ?, ?, 'PENDING', 0, 0, 0, 0, '', '{}')
            ON CONFLICT(run_id, step_no) DO NOTHING;
            """,
            [(run_id, r_no, s_no, s_key, s_title) for (r_no, s_no, s_key, s_title) in STEP_DEFINITIONS],
        )
        conn.commit()
    return {
        "run_id": run_id,
        "status": status,
        "previous_status": prev_status,
        "adopted": adopted,
    }


def update_pipeline_run(run_id: str, *, db_path: Optional[Path] = None, **fields: Any) -> None:
    if not fields:
        return
    allowed = {
        "status", "target_date", "date_from", "date_to", "total_funds",
        "staged_count", "passed_count", "quarantined_count", "published_count",
        "current_step", "summary_json", "finished_at",
    }
    sets: List[str] = []
    params: List[Any] = []
    for k, v in fields.items():
        if k not in allowed:
            continue
        if k == "summary_json" and not isinstance(v, str):
            v = _safe_json(v)
        sets.append(f"{k} = ?")
        params.append(v)
    if not sets:
        return
    params.append(run_id)
    with closing(_open_store_connection(db_path)) as conn:
        execute_dialect(conn, f"UPDATE pipeline_runs SET {', '.join(sets)} WHERE run_id = ?;", tuple(params))
        conn.commit()


def update_step_log(
    run_id: str,
    step_no: int,
    *,
    status: str,
    checked_count: int = 0,
    passed_count: int = 0,
    failed_count: int = 0,
    duration_ms: int = 0,
    message: str = "",
    evidence: Optional[Dict[str, Any]] = None,
    started_at: Optional[str] = None,
    finished_at: Optional[str] = None,
    db_path: Optional[Path] = None,
) -> None:
    with closing(_open_store_connection(db_path)) as conn:
        execute_dialect(
            conn,
            """
            UPDATE pipeline_step_logs
            SET status = ?,
                checked_count = ?,
                passed_count = ?,
                failed_count = ?,
                duration_ms = ?,
                message = ?,
                evidence_json = ?,
                started_at = COALESCE(?, started_at),
                finished_at = COALESCE(?, finished_at)
            WHERE run_id = ? AND step_no = ?;
            """,
            (
                status,
                int(checked_count),
                int(passed_count),
                int(failed_count),
                int(duration_ms),
                message,
                _safe_json(evidence or {}),
                started_at,
                finished_at,
                run_id,
                int(step_no),
            ),
        )
        conn.commit()


def insert_staging_rows(run_id: str, candidates: Sequence[StagingCandidate], *, db_path: Optional[Path] = None) -> int:
    rows = []
    for c in candidates:
        if not c.price_str and c.price_decimal is None:
            continue
        p_str = format_decimal_6(c.price_decimal) if c.price_decimal is not None else c.price_str
        rows.append(
            (
                run_id,
                c.fund_code,
                c.fund_type,
                c.date,
                p_str,
                str(c.total_value_decimal.quantize(VALUE_QUANT, rounding=ROUND_HALF_UP)) if c.total_value_decimal is not None else None,
                format_decimal_6(c.unit_count_decimal),
                c.investor_count,
                c.source,
                c.raw_hash,
                c.gate_status,
            )
        )
    if not rows:
        return 0
    with closing(_open_store_connection(db_path)) as conn:
        executemany_dialect(
            conn,
            """
            INSERT INTO fund_prices_staging (
                run_id, fund_code, fund_type, date, price_decimal,
                total_value_decimal, unit_count_decimal, investor_count,
                source, raw_payload_hash, gate_status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(run_id, fund_code, date) DO UPDATE SET
                fund_type = excluded.fund_type,
                price_decimal = excluded.price_decimal,
                total_value_decimal = excluded.total_value_decimal,
                unit_count_decimal = excluded.unit_count_decimal,
                investor_count = excluded.investor_count,
                source = excluded.source,
                raw_payload_hash = excluded.raw_payload_hash,
                gate_status = excluded.gate_status;
            """,
            rows,
        )
        conn.commit()
    return len(rows)


def update_staging_gate_statuses(run_id: str, candidates: Sequence[StagingCandidate], *, db_path: Optional[Path] = None) -> None:
    tuples = [(c.gate_status, run_id, c.fund_code, c.date) for c in candidates if c.price_str]
    if not tuples:
        return
    with closing(_open_store_connection(db_path)) as conn:
        executemany_dialect(
            conn,
            """
            UPDATE fund_prices_staging SET gate_status = ?
            WHERE run_id = ? AND fund_code = ? AND date = ?;
            """,
            tuples,
        )
        conn.commit()


def insert_quarantine_row(
    run_id: str,
    candidate: StagingCandidate,
    failure: Dict[str, Any],
    *,
    secondary_price_decimal: Optional[str] = None,
    db_path: Optional[Path] = None,
) -> int:
    with closing(_open_store_connection(db_path)) as conn:
        is_pg = is_postgres_connection(conn)
        insert_sql = """
            INSERT INTO fund_prices_quarantine (
                run_id, fund_code, date, failed_step_no, failed_gate, severity, reason,
                tefas_price_decimal, existing_db_price_decimal, secondary_price_decimal,
                evidence_json, resolution_status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)
        """
        if is_pg:
            insert_sql += " RETURNING id;"
        else:
            insert_sql += ";"
        cur = execute_dialect(
            conn,
            insert_sql,
            (
                run_id,
                candidate.fund_code,
                candidate.date or None,
                int(failure["step_no"]),
                str(failure["gate"]),
                str(failure["severity"]),
                str(failure["reason"]),
                candidate.price_str,
                failure.get("existing_db_price"),
                secondary_price_decimal,
                _safe_json(
                    {
                        "source": candidate.source,
                        "fund_title": candidate.fund_title,
                        "fund_type": candidate.fund_type,
                        "total_value_decimal": str(candidate.total_value_decimal) if candidate.total_value_decimal is not None else None,
                        "unit_count_decimal": format_decimal_6(candidate.unit_count_decimal),
                        "investor_count": candidate.investor_count,
                        "all_failures": candidate.failed_gates,
                    }
                ),
                _utc_now(),
            ),
        )
        if is_pg:
            fetched = cur.fetchone()
            new_id = int(fetched["id"] if isinstance(fetched, dict) else fetched[0])
        else:
            new_id = int(cur.lastrowid)
        conn.commit()
        return new_id


def update_quarantine_secondary_price(
    quarantine_id: int,
    secondary_price_decimal: str,
    extra_note: Optional[str] = None,
    *,
    db_path: Optional[Path] = None,
) -> None:
    with closing(_open_store_connection(db_path)) as conn:
        if extra_note:
            row = execute_dialect(
                conn,
                "SELECT evidence_json FROM fund_prices_quarantine WHERE id = ?;",
                (int(quarantine_id),),
            ).fetchone()
            ev = _safe_loads(row["evidence_json"] if row else "{}", {})
            ev["round2_note"] = extra_note
            execute_dialect(
                conn,
                "UPDATE fund_prices_quarantine SET secondary_price_decimal = ?, evidence_json = ? WHERE id = ?;",
                (secondary_price_decimal, _safe_json(ev), int(quarantine_id)),
            )
        else:
            execute_dialect(
                conn,
                "UPDATE fund_prices_quarantine SET secondary_price_decimal = ? WHERE id = ?;",
                (secondary_price_decimal, int(quarantine_id)),
            )
        conn.commit()


def insert_revision_log(
    run_id: str,
    fund_code: str,
    price_date: str,
    old_price: Decimal,
    new_price: Decimal,
    *,
    db_path: Optional[Path] = None,
) -> None:
    diff = abs(new_price - old_price).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
    with closing(_open_store_connection(db_path)) as conn:
        execute_dialect(
            conn,
            """
            INSERT INTO price_revision_logs (
                run_id, fund_code, date, old_price_decimal, new_price_decimal,
                abs_diff_decimal, detected_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?);
            """,
            (
                run_id,
                fund_code,
                price_date,
                format_decimal_6(old_price),
                format_decimal_6(new_price),
                format_decimal_6(diff),
                _utc_now(),
            ),
        )
        conn.commit()


def load_prev_verified_map(db_path: Optional[Path] = None) -> Dict[str, Tuple[str, Decimal]]:
    out: Dict[str, Tuple[str, Decimal]] = {}
    with closing(_open_store_connection(db_path)) as conn:
        rows = execute_dialect(
            conn,
            """
            SELECT fp.fund_code, fp.date, COALESCE(fp.price_decimal, CAST(fp.price AS TEXT)) AS p
            FROM fund_prices fp
            INNER JOIN (
                SELECT fund_code, MAX(date) AS max_d
                FROM fund_prices
                WHERE COALESCE(verification_status, 'VERIFIED') = 'VERIFIED'
                  AND UPPER(COALESCE(source, '')) NOT LIKE '%FALLBACK%'
                  AND UPPER(COALESCE(source, '')) NOT LIKE '%SEED%'
                  AND UPPER(COALESCE(source, '')) NOT LIKE '%SYNTHETIC%'
                GROUP BY fund_code
            ) latest ON latest.fund_code = fp.fund_code AND latest.max_d = fp.date;
            """
        ).fetchall()
    for r in rows:
        try:
            formatted = format_decimal_6(Decimal(str(r["p"])))
            if formatted is None:
                continue
            out[str(r["fund_code"]).upper()] = (
                str(r["date"]),
                Decimal(formatted),
            )
        except Exception:
            continue
    return out


def load_existing_price_map(dates: Sequence[str], db_path: Optional[Path] = None) -> Dict[Tuple[str, str], Decimal]:
    if not dates:
        return {}
    placeholders = ",".join("?" for _ in dates)
    out: Dict[Tuple[str, str], Decimal] = {}
    with closing(_open_store_connection(db_path)) as conn:
        rows = execute_dialect(
            conn,
            f"""
            SELECT fund_code, date, COALESCE(price_decimal, CAST(price AS TEXT)) AS p
            FROM fund_prices
            WHERE date IN ({placeholders})
              AND UPPER(COALESCE(source, '')) NOT LIKE '%FALLBACK%'
              AND UPPER(COALESCE(source, '')) NOT LIKE '%SEED%'
              AND UPPER(COALESCE(source, '')) NOT LIKE '%SYNTHETIC%';
            """,
            tuple(dates),
        ).fetchall()
    for r in rows:
        try:
            formatted = format_decimal_6(Decimal(str(r["p"])))
            if formatted is None:
                continue
            out[(str(r["fund_code"]).upper(), str(r["date"]))] = Decimal(formatted)
        except Exception:
            continue
    return out


def load_latest_fund_price(
    fund_code: str,
    *,
    db_path: Optional[Path] = None,
) -> Optional[Dict[str, Any]]:
    code = str(fund_code or "").strip().upper()
    if not code:
        return None
    with closing(_open_store_connection(db_path)) as conn:
        row = execute_dialect(
            conn,
            """
            SELECT fund_code, date,
                   COALESCE(price_decimal, CAST(price AS TEXT)) AS p,
                   source, verification_status
            FROM fund_prices
            WHERE fund_code = ?
            ORDER BY date DESC
            LIMIT 1;
            """,
            (code,),
        ).fetchone()
    if not row:
        return None
    try:
        p_str = format_decimal_6(Decimal(str(row["p"])))
    except Exception:
        p_str = str(row["p"]) if row["p"] is not None else None
    return {
        "fund_code": str(row["fund_code"]).upper(),
        "date": str(row["date"]),
        "price_decimal": p_str,
        "source": row["source"],
        "verification_status": row["verification_status"],
    }


def atomic_publish_clean_rows(
    run_id: str,
    clean_candidates: Sequence[StagingCandidate],
    *,
    db_path: Optional[Path] = None,
) -> int:
    """Tur 3: Temiz aday kayıtları TEK atomik SQL transaction içinde fund_prices tablosuna yazar."""
    if not clean_candidates:
        return 0
    for c in clean_candidates:
        src_upper = str(c.source or "").strip().upper()
        if is_synthetic_source(src_upper) or src_upper not in APPROVED_SOURCES:
            raise ValueError(
                f"Sentetik veya onaylanmamış kaynak fund_prices tablosuna yazılamaz: "
                f"{c.fund_code} ({c.date}) source={c.source!r}"
            )

    published = 0
    with closing(_open_store_connection(db_path)) as conn:
        is_pg = is_postgres_connection(conn)
        try:
            begin_write_transaction(conn)
            for c in clean_candidates:
                if not c.price_str or c.price_decimal is None:
                    continue
                price_str = format_decimal_6(c.price_decimal)
                if price_str is None:
                    continue
                price_dec = Decimal(price_str)
                tv_dec = (
                    c.total_value_decimal.quantize(VALUE_QUANT, rounding=ROUND_HALF_UP)
                    if c.total_value_decimal is not None
                    else None
                )
                title = c.fund_title or f"{c.fund_code} Yatırım Fonu"
                execute_dialect(
                    conn,
                    """
                    INSERT INTO funds (fund_code, fund_title, fund_type, last_updated)
                    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
                    ON CONFLICT(fund_code) DO UPDATE SET
                        fund_title = CASE
                            WHEN excluded.fund_title LIKE '%Yatırım Fonu' AND funds.fund_title NOT LIKE '%Yatırım Fonu'
                            THEN funds.fund_title
                            ELSE excluded.fund_title
                        END,
                        fund_type = COALESCE(excluded.fund_type, funds.fund_type),
                        last_updated = CURRENT_TIMESTAMP;
                    """,
                    (c.fund_code, title, c.fund_type),
                )
                execute_dialect(
                    conn,
                    """
                    INSERT INTO fund_prices (
                        fund_code, date, price, price_decimal, investor_count,
                        total_value, unit_count, source, verification_status, last_run_id
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'VERIFIED', ?)
                    ON CONFLICT(fund_code, date) DO UPDATE SET
                        price = excluded.price,
                        price_decimal = excluded.price_decimal,
                        investor_count = COALESCE(excluded.investor_count, fund_prices.investor_count),
                        total_value = COALESCE(excluded.total_value, fund_prices.total_value),
                        unit_count = COALESCE(excluded.unit_count, fund_prices.unit_count),
                        source = excluded.source,
                        verification_status = 'VERIFIED',
                        last_run_id = excluded.last_run_id;
                    """,
                    (
                        c.fund_code,
                        c.date,
                        price_dec if is_pg else price_str,
                        price_str,
                        c.investor_count,
                        (tv_dec if is_pg else str(tv_dec)) if tv_dec is not None else None,
                        format_decimal_6(c.unit_count_decimal),
                        str(c.source).strip().upper(),
                        run_id,
                    ),
                )
                published += 1
            conn.commit()
        except Exception:
            conn.rollback()
            raise

    invalidate_cache("funds")
    return published


def list_pipeline_runs(*, limit: int = 25, db_path: Optional[Path] = None) -> List[Dict[str, Any]]:
    safe_limit = max(1, min(int(limit or 25), 100))
    try:
        with closing(_open_store_connection(db_path)) as conn:
            if not db_table_exists(conn, "pipeline_runs"):
                return []
            rows = execute_dialect(
                conn,
                """
                SELECT run_id, mode, status, target_date, date_from, date_to,
                       total_funds, staged_count, passed_count, quarantined_count,
                       published_count, current_step, summary_json, started_at, finished_at
                FROM pipeline_runs
                ORDER BY started_at DESC
                LIMIT ?;
                """,
                (safe_limit,),
            ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["summary"] = _safe_loads(d.pop("summary_json", "{}"), {})
            out.append(d)
        return out
    except Exception:
        return []


def get_pipeline_run_detail(run_id: str, *, db_path: Optional[Path] = None) -> Optional[Dict[str, Any]]:
    with closing(_open_store_connection(db_path)) as conn:
        run_row = execute_dialect(
            conn,
            "SELECT * FROM pipeline_runs WHERE run_id = ? LIMIT 1;",
            (run_id,),
        ).fetchone()
        if not run_row:
            return None
        step_rows = execute_dialect(
            conn,
            "SELECT * FROM pipeline_step_logs WHERE run_id = ? ORDER BY step_no ASC;",
            (run_id,),
        ).fetchall()

    run_dict = dict(run_row)
    run_dict["summary"] = _safe_loads(run_dict.pop("summary_json", "{}"), {})
    steps = []
    for sr in step_rows:
        sd = dict(sr)
        sd["evidence"] = _safe_loads(sd.pop("evidence_json", "{}"), {})
        steps.append(sd)

    return {"run": run_dict, "steps": steps}


def list_quarantine_items(
    *,
    status: Optional[str] = "OPEN",
    run_id: Optional[str] = None,
    limit: int = 100,
    db_path: Optional[Path] = None,
) -> List[Dict[str, Any]]:
    clauses: List[str] = []
    params: List[Any] = []
    if status and status.upper() != "ALL":
        clauses.append("resolution_status = ?")
        params.append(status.strip().upper())
    if run_id:
        clauses.append("run_id = ?")
        params.append(run_id.strip())
    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    params.append(max(1, min(int(limit or 100), 500)))

    try:
        with closing(_open_store_connection(db_path)) as conn:
            if not db_table_exists(conn, "fund_prices_quarantine"):
                return []
            rows = execute_dialect(
                conn,
                f"""
                SELECT * FROM fund_prices_quarantine
                {where_sql}
                ORDER BY created_at DESC, id DESC
                LIMIT ?;
                """,
                tuple(params),
            ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["evidence"] = _safe_loads(d.pop("evidence_json", "{}"), {})
            out.append(d)
        return out
    except Exception:
        return []


def resolve_quarantine_item(
    quarantine_id: int,
    action: str,
    *,
    reviewed_by: str = "admin",
    review_note: str = "",
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    act = str(action or "").strip().upper()
    if act not in ("APPROVE", "REJECT"):
        raise ValueError("action 'APPROVE' veya 'REJECT' olmalıdır.")

    now = _utc_now()
    with closing(_open_store_connection(db_path)) as conn:
        is_pg = is_postgres_connection(conn)
        row = execute_dialect(
            conn,
            "SELECT * FROM fund_prices_quarantine WHERE id = ? LIMIT 1;",
            (int(quarantine_id),),
        ).fetchone()
        if not row:
            raise LookupError(f"Karantina kaydı bulunamadı: {quarantine_id}")
        item = dict(row)
        if item["resolution_status"] != "OPEN":
            raise ValueError(f"Bu kayıt zaten sonuçlandırılmış: {item['resolution_status']}")

        ev = _safe_loads(item.get("evidence_json"), {})
        if act == "APPROVE":
            ev_source = str(ev.get("source") or item.get("source") or "").strip()
            if is_synthetic_source(ev_source):
                raise ValueError(
                    f"Sentetik kaynaklı karantina kaydı ({ev_source!r}) onaylanamaz ve fund_prices tablosuna yazılamaz."
                )
            if str(item.get("failed_gate") or "").strip() == "source_allowlist":
                raise ValueError(
                    f"Kaynak izin listesi (source_allowlist) ihlalli karantina kaydı onaylanamaz: {ev_source or item.get('reason')!r}"
                )
            price_str = item.get("tefas_price_decimal")
            p_date = item.get("date")
            if not price_str or not p_date:
                raise ValueError("Onaylanacak kayıtta geçerli tefas_price_decimal veya tarih yok.")
            p_dec = Decimal(str(price_str)).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
            unit_count_val = ev.get("unit_count_decimal")
            if unit_count_val not in (None, ""):
                try:
                    unit_count_val = format_decimal_6(Decimal(str(unit_count_val)))
                except Exception:
                    pass
            fix_run_id = f"quarantine-approve-{quarantine_id}"
            try:
                begin_write_transaction(conn)
                execute_dialect(
                    conn,
                    """
                    INSERT INTO funds (fund_code, fund_title, fund_type, last_updated)
                    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
                    ON CONFLICT(fund_code) DO UPDATE SET last_updated = CURRENT_TIMESTAMP;
                    """,
                    (
                        item["fund_code"],
                        ev.get("fund_title") or f"{item['fund_code']} Yatırım Fonu",
                        ev.get("fund_type"),
                    ),
                )
                execute_dialect(
                    conn,
                    """
                    INSERT INTO fund_prices (
                        fund_code, date, price, price_decimal, investor_count,
                        total_value, unit_count, source, verification_status, last_run_id
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'TEFAS_MANUAL_FIX', 'VERIFIED', ?)
                    ON CONFLICT(fund_code, date) DO UPDATE SET
                        price = excluded.price,
                        price_decimal = excluded.price_decimal,
                        investor_count = COALESCE(excluded.investor_count, fund_prices.investor_count),
                        total_value = COALESCE(excluded.total_value, fund_prices.total_value),
                        unit_count = COALESCE(excluded.unit_count, fund_prices.unit_count),
                        source = 'TEFAS_MANUAL_FIX',
                        verification_status = 'VERIFIED',
                        last_run_id = excluded.last_run_id;
                    """,
                    (
                        item["fund_code"],
                        p_date,
                        p_dec if is_pg else format_decimal_6(p_dec),
                        format_decimal_6(p_dec),
                        ev.get("investor_count"),
                        (
                            Decimal(str(ev["total_value_decimal"])).quantize(VALUE_QUANT, rounding=ROUND_HALF_UP)
                            if is_pg
                            else str(Decimal(str(ev["total_value_decimal"])).quantize(VALUE_QUANT, rounding=ROUND_HALF_UP))
                        )
                        if ev.get("total_value_decimal")
                        else None,
                        unit_count_val,
                        fix_run_id,
                    ),
                )
                execute_dialect(
                    conn,
                    """
                    INSERT INTO fund_price_audit_logs (
                        run_id, fund_code, price_date, source_name, decision,
                        normalized_price, reasons_json, peer_comparisons_json,
                        raw_payload, review_status, reviewed_by, review_note, reviewed_at
                    ) VALUES (?, ?, ?, 'TEFAS_MANUAL_FIX', 'VERIFIED', ?, ?, '[]', ?, 'APPROVED', ?, ?, ?);
                    """,
                    (
                        fix_run_id,
                        item["fund_code"],
                        p_date,
                        format_decimal_6(p_dec),
                        _safe_json([item["reason"]]),
                        _safe_json(ev),
                        reviewed_by,
                        review_note,
                        now,
                    ),
                )
                execute_dialect(
                    conn,
                    "UPDATE fund_prices_quarantine SET resolution_status = 'APPROVED', resolved_at = ? WHERE id = ?;",
                    (now, int(quarantine_id)),
                )
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            invalidate_cache("funds")
            return {
                "id": int(quarantine_id),
                "resolution_status": "APPROVED",
                "fund_code": item["fund_code"],
                "date": p_date,
                "price_decimal": format_decimal_6(p_dec),
                "resolved_at": now,
            }

        execute_dialect(
            conn,
            "UPDATE fund_prices_quarantine SET resolution_status = 'REJECTED', resolved_at = ? WHERE id = ?;",
            (now, int(quarantine_id)),
        )
        conn.commit()
        return {
            "id": int(quarantine_id),
            "resolution_status": "REJECTED",
            "fund_code": item["fund_code"],
            "date": item.get("date"),
            "resolved_at": now,
        }


def find_active_write_run(db_path: Optional[Path] = None) -> Optional[str]:
    try:
        with closing(_open_store_connection(db_path)) as conn:
            if not db_table_exists(conn, "pipeline_runs"):
                return None
            row = execute_dialect(
                conn,
                """
                SELECT run_id FROM pipeline_runs
                WHERE mode IN ('daily', 'backfill')
                  AND status IN ('QUEUED', 'RUNNING')
                ORDER BY started_at DESC
                LIMIT 1;
                """
            ).fetchone()
        return str(row["run_id"]) if row else None
    except Exception:
        return None
