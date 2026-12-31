"""
14 Adımlı Veri Hattı Veritabanı Katmanı (SQLite Atomik İşlemler)
Dosya: backend/ingestion/store.py
"""

from __future__ import annotations

from contextlib import closing
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

from database import (
    begin_write_transaction,
    db_table_exists,
    execute_dialect,
    executemany_dialect,
    get_connection,
    invalidate_cache,
    is_postgres_connection,
)

from .decimal_utils import (
    APPROVED_SOURCES,
    PRICE_QUANT,
    VALUE_QUANT,
    format_decimal_6,
    is_synthetic_source,
)
from .gates import STEP_DEFINITIONS, StagingCandidate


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
    with closing(get_connection(db_path)) as conn:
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
    with closing(get_connection(db_path)) as conn:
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
    with closing(get_connection(db_path)) as conn:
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
    with closing(get_connection(db_path)) as conn:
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
    with closing(get_connection(db_path)) as conn:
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
    with closing(get_connection(db_path)) as conn:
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
    with closing(get_connection(db_path)) as conn:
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
    with closing(get_connection(db_path)) as conn:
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
    with closing(get_connection(db_path)) as conn:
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
            out[str(r["fund_code"]).upper()] = (
                str(r["date"]),
                Decimal(str(r["p"])).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP),
            )
        except Exception:
            continue
    return out


def load_existing_price_map(dates: Sequence[str], db_path: Optional[Path] = None) -> Dict[Tuple[str, str], Decimal]:
    if not dates:
        return {}
    placeholders = ",".join("?" for _ in dates)
    out: Dict[Tuple[str, str], Decimal] = {}
    with closing(get_connection(db_path)) as conn:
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
            out[(str(r["fund_code"]).upper(), str(r["date"]))] = Decimal(str(r["p"])).quantize(
                PRICE_QUANT, rounding=ROUND_HALF_UP
            )
        except Exception:
            continue
    return out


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
    with closing(get_connection(db_path)) as conn:
        try:
            begin_write_transaction(conn)
            for c in clean_candidates:
                if not c.price_str or c.price_decimal is None:
                    continue
                price_str = format_decimal_6(c.price_decimal)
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
                        float(c.price_decimal),
                        price_str,
                        c.investor_count,
                        float(c.total_value_decimal) if c.total_value_decimal is not None else None,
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
        with closing(get_connection(db_path)) as conn:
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
    with closing(get_connection(db_path)) as conn:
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
        with closing(get_connection(db_path)) as conn:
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
    with closing(get_connection(db_path)) as conn:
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
                        float(p_dec),
                        format_decimal_6(p_dec),
                        ev.get("investor_count"),
                        float(Decimal(str(ev["total_value_decimal"]))) if ev.get("total_value_decimal") else None,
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
        with closing(get_connection(db_path)) as conn:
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
