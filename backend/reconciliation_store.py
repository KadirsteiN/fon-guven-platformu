"""
Fon Güven — Mutabakat Veritabanı & Audit Kayıt Katmanı
Dosya: backend/reconciliation_store.py

Kurallar:
- Her gelen paket (VERIFIED | QUARANTINED | REJECTED) ham verisi (raw_payload),
  kaynak adı, run_id ve hesaplanan farklarıyla fund_price_audit_logs tablosuna yazılır.
- QUARANTINED veya REJECTED kayıtlar ASLA son VERIFIED fund_prices snapshot'ını
  ezmez ve ilgili önbelleği (cache) sıfırlamaz.
- Yalnızca VERIFIED kayıtlar (veya manuel olarak APPROVED edilen karantina kayıtları)
  fund_prices tablosuna yazılır ve önbellek yenilenir.
"""

from __future__ import annotations

from contextlib import closing
from datetime import datetime, timezone
from decimal import Decimal
import json
from pathlib import Path
from typing import Any, Dict, List, Optional
import uuid

from database import get_connection, invalidate_cache
from reconciliation import (
    DECISION_QUARANTINED,
    DECISION_REJECTED,
    DECISION_VERIFIED,
    DEFAULT_MAX_ABS_DIFF,
    DEFAULT_MAX_PCT_DIFF,
    PRICE_QUANT,
    SourceQuote,
    VALUE_QUANT,
    parse_tr_decimal,
    strict_reconcile,
)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe_json(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, default=str)


def get_fund_type(fund_code: str, db_path: Optional[Path] = None) -> Optional[str]:
    clean = str(fund_code or "").strip().upper()
    if not clean:
        return None
    with closing(get_connection(db_path)) as conn:
        row = conn.execute(
            "SELECT fund_type FROM funds WHERE fund_code = ? LIMIT 1;",
            (clean,),
        ).fetchone()
        return row["fund_type"] if row else None


def get_latest_verified_price(
    fund_code: str,
    before_date: Optional[str] = None,
    db_path: Optional[Path] = None,
) -> Optional[Decimal]:
    """Belirli bir fonun en son VERIFIED birim pay fiyatını Decimal olarak döndürür."""
    clean = str(fund_code or "").strip().upper()
    if not clean:
        return None
    with closing(get_connection(db_path)) as conn:
        if before_date:
            row = conn.execute(
                """
                SELECT COALESCE(price_decimal, CAST(price AS TEXT)) AS p
                FROM fund_prices
                WHERE fund_code = ?
                  AND date < ?
                  AND COALESCE(verification_status, 'VERIFIED') = 'VERIFIED'
                ORDER BY date DESC
                LIMIT 1;
                """,
                (clean, before_date),
            ).fetchone()
        else:
            row = conn.execute(
                """
                SELECT COALESCE(price_decimal, CAST(price AS TEXT)) AS p
                FROM fund_prices
                WHERE fund_code = ?
                  AND COALESCE(verification_status, 'VERIFIED') = 'VERIFIED'
                ORDER BY date DESC
                LIMIT 1;
                """,
                (clean,),
            ).fetchone()

    if not row or row["p"] is None:
        return None
    try:
        return parse_tr_decimal(row["p"], quant=PRICE_QUANT, allow_zero=False)
    except ValueError:
        return None


def _upsert_verified_price(
    conn,
    *,
    fund_code: str,
    fund_title: Optional[str],
    fund_type: Optional[str],
    price_date: str,
    normalized_price: Decimal,
    total_value: Optional[Decimal],
    unit_count: Optional[Decimal],
    investor_count: Optional[int],
    source_name: str,
    run_id: str,
) -> None:
    title = (fund_title or f"{fund_code} Yatırım Fonu").strip()
    conn.execute(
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
        (fund_code, title, fund_type),
    )

    price_str = str(normalized_price.quantize(PRICE_QUANT))
    total_val_str = str(total_value.quantize(VALUE_QUANT)) if total_value is not None else None
    unit_cnt_str = str(unit_count) if unit_count is not None else None

    conn.execute(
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
            fund_code,
            price_date,
            price_str,
            price_str,
            investor_count,
            total_val_str,
            unit_cnt_str,
            source_name,
            run_id,
        ),
    )


def ingest_fund_quotes(
    items: List[Dict[str, Any]],
    *,
    run_id: Optional[str] = None,
    max_abs_diff: Decimal = DEFAULT_MAX_ABS_DIFF,
    max_pct_diff: Decimal = DEFAULT_MAX_PCT_DIFF,
    jump_thresholds: Optional[Dict[str, Decimal]] = None,
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    """
    Gelen fon fiyat paketlerini strict_reconcile ile denetler, her paket için
    fund_price_audit_logs kaydı açar ve YALNIZCA VERIFIED kayıtları fund_prices
    tablosuna yazar. Hata/karantina halinde son VERIFIED snapshot ve cache korunur.
    """
    active_run_id = run_id or f"run-{uuid.uuid4().hex[:12]}"
    results: List[Dict[str, Any]] = []
    counts = {
        DECISION_VERIFIED: 0,
        DECISION_QUARANTINED: 0,
        DECISION_REJECTED: 0,
    }
    verified_codes = set()

    with closing(get_connection(db_path)) as conn:
        for item in items:
            raw_payload = item.get("raw_payload") if isinstance(item.get("raw_payload"), dict) else item
            primary_quote = SourceQuote(
                source=str(item.get("source") or "TEFAS"),
                fund_code=str(item.get("fund_code") or ""),
                date=item.get("date"),
                price=item.get("price"),
                total_value=item.get("total_value"),
                unit_count=item.get("unit_count"),
                investor_count=item.get("investor_count"),
                fund_title=item.get("fund_title"),
                fund_type=item.get("fund_type"),
                raw_payload=raw_payload,
            )

            peer_quotes: List[SourceQuote] = []
            for p in item.get("peers") or []:
                peer_quotes.append(
                    SourceQuote(
                        source=str(p.get("source") or "PEER"),
                        fund_code=str(p.get("fund_code") or primary_quote.fund_code),
                        date=p.get("date"),
                        price=p.get("price"),
                        total_value=p.get("total_value"),
                        unit_count=p.get("unit_count"),
                        investor_count=p.get("investor_count"),
                        fund_title=p.get("fund_title") or primary_quote.fund_title,
                        fund_type=p.get("fund_type") or primary_quote.fund_type,
                        raw_payload=p if isinstance(p, dict) else {},
                    )
                )

            effective_fund_type = primary_quote.fund_type or get_fund_type(
                primary_quote.fund_code, db_path=db_path
            )
            prev_price = item.get("prev_verified_price")
            if prev_price is None and primary_quote.date is not None:
                prev_price = get_latest_verified_price(
                    primary_quote.fund_code,
                    before_date=str(primary_quote.date),
                    db_path=db_path,
                )

            rec = strict_reconcile(
                primary_quote,
                peer_quotes,
                prev_verified_price=prev_price,
                fund_type=effective_fund_type,
                max_abs_diff=max_abs_diff,
                max_pct_diff=max_pct_diff,
                jump_thresholds=jump_thresholds,
            )

            review_status = (
                "AUTO_VERIFIED"
                if rec.decision == DECISION_VERIFIED
                else "PENDING"
                if rec.decision == DECISION_QUARANTINED
                else "REJECTED"
            )

            cur = conn.execute(
                """
                INSERT INTO fund_price_audit_logs (
                    run_id, fund_code, price_date, source_name, decision,
                    normalized_price, total_value, unit_count, investor_count,
                    abs_diff, pct_diff, jump_pct, implied_price,
                    reasons_json, peer_comparisons_json, raw_payload,
                    review_status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    active_run_id,
                    rec.fund_code,
                    rec.price_date,
                    rec.primary_source,
                    rec.decision,
                    str(rec.normalized_price) if rec.normalized_price is not None else None,
                    str(rec.normalized_total_value) if rec.normalized_total_value is not None else None,
                    str(rec.normalized_unit_count) if rec.normalized_unit_count is not None else None,
                    rec.investor_count,
                    str(rec.max_abs_diff) if rec.max_abs_diff is not None else None,
                    str(rec.max_pct_diff) if rec.max_pct_diff is not None else None,
                    str(rec.jump_pct) if rec.jump_pct is not None else None,
                    str(rec.implied_price) if rec.implied_price is not None else None,
                    _safe_json(rec.reasons),
                    _safe_json(rec.peer_comparisons),
                    _safe_json(item),
                    review_status,
                    _utc_now_iso(),
                ),
            )
            audit_id = cur.lastrowid

            if rec.decision == DECISION_VERIFIED and rec.normalized_price is not None and rec.price_date:
                _upsert_verified_price(
                    conn,
                    fund_code=rec.fund_code,
                    fund_title=primary_quote.fund_title,
                    fund_type=effective_fund_type,
                    price_date=rec.price_date,
                    normalized_price=rec.normalized_price,
                    total_value=rec.normalized_total_value,
                    unit_count=rec.normalized_unit_count,
                    investor_count=rec.investor_count,
                    source_name=rec.primary_source,
                    run_id=active_run_id,
                )
                verified_codes.add(rec.fund_code)

            counts[rec.decision] += 1
            entry = rec.to_dict()
            entry["audit_id"] = audit_id
            entry["run_id"] = active_run_id
            entry["review_status"] = review_status
            results.append(entry)

        conn.commit()

    # Önbellek yalnızca en az bir VERIFIED kayıt yazıldıysa temizlenir;
    # karantina veya red durumunda mevcut snapshot/cache korunur.
    if verified_codes:
        invalidate_cache("funds")
        for code in verified_codes:
            invalidate_cache(f"fund:{code}")

    return {
        "run_id": active_run_id,
        "total_received": len(items),
        "verified_count": counts[DECISION_VERIFIED],
        "quarantined_count": counts[DECISION_QUARANTINED],
        "rejected_count": counts[DECISION_REJECTED],
        "cache_invalidated": bool(verified_codes),
        "results": results,
    }


def _row_to_audit_dict(row) -> Dict[str, Any]:
    d = dict(row)
    try:
        d["reasons"] = json.loads(d.get("reasons_json") or "[]")
    except Exception:
        d["reasons"] = []
    try:
        d["peer_comparisons"] = json.loads(d.get("peer_comparisons_json") or "[]")
    except Exception:
        d["peer_comparisons"] = []
    try:
        d["raw_payload"] = json.loads(d.get("raw_payload") or "{}")
    except Exception:
        pass
    return d


def list_quarantined_records(
    *,
    fund_code: Optional[str] = None,
    review_status: Optional[str] = "PENDING",
    limit: int = 100,
    db_path: Optional[Path] = None,
) -> List[Dict[str, Any]]:
    clauses = ["decision = 'QUARANTINED'"]
    params: List[Any] = []
    if review_status:
        clauses.append("review_status = ?")
        params.append(review_status.strip().upper())
    if fund_code:
        clauses.append("fund_code = ?")
        params.append(fund_code.strip().upper())
    params.append(max(1, min(int(limit), 500)))

    sql = f"""
        SELECT * FROM fund_price_audit_logs
        WHERE {' AND '.join(clauses)}
        ORDER BY id DESC
        LIMIT ?;
    """
    with closing(get_connection(db_path)) as conn:
        rows = conn.execute(sql, tuple(params)).fetchall()
    return [_row_to_audit_dict(r) for r in rows]


def list_audit_logs(
    *,
    fund_code: Optional[str] = None,
    decision: Optional[str] = None,
    run_id: Optional[str] = None,
    limit: int = 100,
    db_path: Optional[Path] = None,
) -> List[Dict[str, Any]]:
    clauses = ["1=1"]
    params: List[Any] = []
    if fund_code:
        clauses.append("fund_code = ?")
        params.append(fund_code.strip().upper())
    if decision:
        clauses.append("decision = ?")
        params.append(decision.strip().upper())
    if run_id:
        clauses.append("run_id = ?")
        params.append(run_id.strip())
    params.append(max(1, min(int(limit), 500)))

    sql = f"""
        SELECT * FROM fund_price_audit_logs
        WHERE {' AND '.join(clauses)}
        ORDER BY id DESC
        LIMIT ?;
    """
    with closing(get_connection(db_path)) as conn:
        rows = conn.execute(sql, tuple(params)).fetchall()
    return [_row_to_audit_dict(r) for r in rows]


def review_quarantined_record(
    audit_id: int,
    action: str,
    *,
    reviewed_by: str = "admin",
    review_note: str = "",
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    """
    Karantinadaki bir kaydı manuel olarak onaylar (APPROVED -> fund_prices VERIFIED)
    veya reddeder (REJECTED -> fund_prices ve cache değişmez).
    """
    act = action.strip().upper()
    if act not in {"APPROVE", "REJECT"}:
        raise ValueError("action alanı 'APPROVE' veya 'REJECT' olmalıdır.")

    now_iso = _utc_now_iso()
    with closing(get_connection(db_path)) as conn:
        row = conn.execute(
            "SELECT * FROM fund_price_audit_logs WHERE id = ? LIMIT 1;",
            (audit_id,),
        ).fetchone()
        if not row:
            raise LookupError(f"Audit kaydı bulunamadı (id={audit_id}).")
        if row["decision"] != DECISION_QUARANTINED:
            raise ValueError(
                f"Yalnızca QUARANTINED kayıtlar incelenebilir (mevcut durum: {row['decision']})."
            )

        if act == "APPROVE":
            if not row["normalized_price"] or not row["price_date"]:
                raise ValueError("Onaylanacak geçerli fiyat veya tarih bulunamadı.")
            price_dec = parse_tr_decimal(row["normalized_price"], quant=PRICE_QUANT, allow_zero=False)
            total_dec = (
                parse_tr_decimal(row["total_value"], quant=VALUE_QUANT, allow_zero=False)
                if row["total_value"]
                else None
            )
            unit_dec = (
                parse_tr_decimal(row["unit_count"], allow_zero=False)
                if row["unit_count"]
                else None
            )
            f_row = conn.execute(
                "SELECT fund_title, fund_type FROM funds WHERE fund_code = ? LIMIT 1;",
                (row["fund_code"],),
            ).fetchone()
            _upsert_verified_price(
                conn,
                fund_code=row["fund_code"],
                fund_title=f_row["fund_title"] if f_row else None,
                fund_type=f_row["fund_type"] if f_row else None,
                price_date=row["price_date"],
                normalized_price=price_dec,
                total_value=total_dec,
                unit_count=unit_dec,
                investor_count=row["investor_count"],
                source_name=row["source_name"],
                run_id=row["run_id"],
            )
            new_status = "APPROVED"
        else:
            new_status = "REJECTED"

        conn.execute(
            """
            UPDATE fund_price_audit_logs
            SET review_status = ?, reviewed_by = ?, review_note = ?, reviewed_at = ?
            WHERE id = ?;
            """,
            (new_status, reviewed_by, review_note, now_iso, audit_id),
        )
        updated = conn.execute(
            "SELECT * FROM fund_price_audit_logs WHERE id = ? LIMIT 1;",
            (audit_id,),
        ).fetchone()
        conn.commit()

    if act == "APPROVE":
        invalidate_cache("funds")
        invalidate_cache(f"fund:{row['fund_code']}")

    return _row_to_audit_dict(updated)
