"""
Fon Güven — Geçmiş Veri Doğrulama, Decimal Backfill ve Karantina Audit Scripti
Dosya: backend/backfill_quarantine_audit.py

Kullanım:
  python backend/backfill_quarantine_audit.py --dry-run
  python backend/backfill_quarantine_audit.py --apply
  python backend/backfill_quarantine_audit.py --db /tmp/test.db --peers-json peers.json --apply
"""

from __future__ import annotations

import argparse
from contextlib import closing
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
import json
from pathlib import Path
from typing import Any, Dict, List, Optional
import uuid

from database import DB_PATH, get_connection, init_db
from reconciliation import (
    DEFAULT_MAX_ABS_DIFF,
    DEFAULT_MAX_PCT_DIFF,
    DecimalValidationError,
    PCT_QUANT,
    PRICE_QUANT,
    normalize_iso_date,
    parse_tr_decimal,
    resolve_jump_threshold,
)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _load_peers_map(peers_json_path: Optional[Path]) -> Dict[str, List[Dict[str, Any]]]:
    """
    Beklenen JSON formatı:
    - liste: [{"fund_code": "AFT", "date": "2026-10-16", "source": "KAP", "price": "1.250000"}, ...]
    - veya sözlük: {"AFT|2026-10-16": [{"source": "KAP", "date": "2026-10-16", "price": "1.25"}]}
    """
    if not peers_json_path or not peers_json_path.exists():
        return {}
    raw = json.loads(peers_json_path.read_text(encoding="utf-8"))
    out: Dict[str, List[Dict[str, Any]]] = {}
    if isinstance(raw, list):
        for item in raw:
            code = str(item.get("fund_code") or "").strip().upper()
            d = str(item.get("date") or "").strip()
            if code and d:
                out.setdefault(f"{code}|{d}", []).append(item)
    elif isinstance(raw, dict):
        for k, v in raw.items():
            if isinstance(v, list):
                out[k.strip().upper()] = v
            elif isinstance(v, dict):
                out[k.strip().upper()] = [v]
    return out


def run_backfill_audit(
    db_path: Optional[Path] = None,
    *,
    peers_map: Optional[Dict[str, List[Dict[str, Any]]]] = None,
    apply: bool = False,
    max_abs_diff: Decimal = DEFAULT_MAX_ABS_DIFF,
    max_pct_diff: Decimal = DEFAULT_MAX_PCT_DIFF,
) -> Dict[str, Any]:
    """
    Mevcut fund_prices kayıtlarını tarar:
    - Sıfır, negatif, NaN/Inf veya ayrıştırılamayan fiyatları tespit eder -> QUARANTINED
    - Geçersiz/kayıp tarihleri tespit eder -> QUARANTINED
    - Float yuvarlama sapması (price_decimal eksik veya 6 ondalıktan farklı) -> normalize eder
    - peers_map ile >0.01 TL / >%0.01 veya tarih uyuşmazlığı -> QUARANTINED
    - Önceki temiz fiyata göre fon tipi sıçrama eşiği aşımı -> QUARANTINED
    apply=False (dry-run) durumunda veritabanında hiçbir değişiklik yapmaz.
    """
    target_db = Path(db_path) if db_path else DB_PATH
    if apply:
        init_db(target_db)

    run_id = f"backfill-{uuid.uuid4().hex[:12]}"
    peers = peers_map or {}

    summary = {
        "run_id": run_id,
        "mode": "APPLY" if apply else "DRY_RUN",
        "db_path": str(target_db),
        "scanned_rows": 0,
        "clean_verified_rows": 0,
        "float_rounding_normalized": 0,
        "quarantined_rows": 0,
        "anomalies": [],
    }

    with closing(get_connection(target_db)) as conn:
        cols = [r["name"] for r in conn.execute("PRAGMA table_info(fund_prices);").fetchall()]
        has_price_decimal = "price_decimal" in cols
        has_verif_status = "verification_status" in cols
        has_last_run = "last_run_id" in cols

        select_dec = "fp.price_decimal" if has_price_decimal else "NULL AS price_decimal"
        select_ver = "fp.verification_status" if has_verif_status else "'VERIFIED' AS verification_status"

        rows = conn.execute(
            f"""
            SELECT fp.id, fp.fund_code, fp.date, fp.price, {select_dec},
                   fp.investor_count, fp.total_value, fp.source, {select_ver},
                   f.fund_type
            FROM fund_prices fp
            LEFT JOIN funds f ON f.fund_code = fp.fund_code
            ORDER BY fp.fund_code ASC, fp.date ASC, fp.id ASC;
            """
        ).fetchall()

        prev_verified_by_fund: Dict[str, Decimal] = {}

        for row in rows:
            summary["scanned_rows"] += 1
            row_id = row["id"]
            code = str(row["fund_code"] or "").strip().upper()
            raw_date = row["date"]
            raw_price = row["price"]
            existing_dec = row["price_decimal"]
            fund_type = row["fund_type"]
            source_name = str(row["source"] or "LEGACY").strip().upper()

            reasons: List[str] = []
            norm_date: Optional[str] = None
            norm_price: Optional[Decimal] = None
            worst_abs: Optional[Decimal] = None
            worst_pct: Optional[Decimal] = None
            jump_pct: Optional[Decimal] = None
            rounding_adjusted = False

            # 1. Tarih kontrolü
            try:
                norm_date = normalize_iso_date(raw_date)
                if norm_date != str(raw_date).strip():
                    reasons.append(f"DATE_SHIFT_OR_FORMAT: raw={raw_date!r} != iso={norm_date}")
            except DecimalValidationError as exc:
                reasons.append(f"INVALID_DATE: {exc.message}")

            # 2. Fiyat kontrolü (negatif / sıfır / NaN / Inf / float sapma)
            try:
                norm_price = parse_tr_decimal(raw_price, quant=PRICE_QUANT, allow_zero=False)
                raw_str = str(raw_price).strip()
                if existing_dec is None or str(existing_dec).strip() != str(norm_price):
                    rounding_adjusted = True
                elif raw_str != str(norm_price):
                    # Mevcut REAL alanındaki gösterim 6 ondalık kanonik biçimden farklı
                    rounding_adjusted = True
            except DecimalValidationError as exc:
                reasons.append(f"INVALID_OR_NON_POSITIVE_PRICE: {exc.message}")

            # 3. Kaynaklar arası çapraz kontrol (varsa peers_map)
            if norm_date and norm_price is not None:
                peer_key = f"{code}|{norm_date}"
                for peer in peers.get(peer_key, []):
                    p_src = str(peer.get("source") or "PEER").strip().upper()
                    try:
                        p_date = normalize_iso_date(peer.get("date"))
                    except DecimalValidationError as exc:
                        reasons.append(f"PEER_INVALID_DATE ({p_src}): {exc.message}")
                        continue
                    if p_date != norm_date:
                        reasons.append(f"DATE_MISMATCH ({p_src}): peer={p_date} != db={norm_date}")
                        continue
                    try:
                        p_price = parse_tr_decimal(peer.get("price"), quant=PRICE_QUANT, allow_zero=False)
                    except DecimalValidationError as exc:
                        reasons.append(f"PEER_INVALID_PRICE ({p_src}): {exc.message}")
                        continue

                    abs_diff = abs(norm_price - p_price).quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)
                    pct_diff = (abs_diff / norm_price).quantize(PCT_QUANT, rounding=ROUND_HALF_UP)
                    if worst_abs is None or abs_diff > worst_abs:
                        worst_abs = abs_diff
                    if worst_pct is None or pct_diff > worst_pct:
                        worst_pct = pct_diff
                    if abs_diff > max_abs_diff or pct_diff > max_pct_diff:
                        reasons.append(
                            f"PRICE_DIFF_EXCEEDED ({p_src}): db={norm_price}, "
                            f"peer={p_price}, abs_diff={abs_diff}, pct_diff={pct_diff}"
                        )

            # 4. Önceki temiz fiyata göre sıçrama kontrolü
            if norm_price is not None and code in prev_verified_by_fund:
                prev_p = prev_verified_by_fund[code]
                jump_pct = (abs(norm_price - prev_p) / prev_p).quantize(
                    PCT_QUANT, rounding=ROUND_HALF_UP
                )
                limit = resolve_jump_threshold(fund_type)
                if jump_pct > limit:
                    reasons.append(
                        f"PRICE_JUMP_EXCEEDED: prev={prev_p}, current={norm_price}, "
                        f"jump_pct={jump_pct} > limit={limit}"
                    )

            is_quarantined = bool(reasons)
            if is_quarantined:
                summary["quarantined_rows"] += 1
                summary["anomalies"].append(
                    {
                        "id": row_id,
                        "fund_code": code,
                        "date": str(raw_date),
                        "raw_price": str(raw_price),
                        "normalized_price": str(norm_price) if norm_price is not None else None,
                        "decision": "QUARANTINED",
                        "reasons": reasons,
                        "abs_diff": str(worst_abs) if worst_abs is not None else None,
                        "pct_diff": str(worst_pct) if worst_pct is not None else None,
                        "jump_pct": str(jump_pct) if jump_pct is not None else None,
                    }
                )
            else:
                summary["clean_verified_rows"] += 1
                if norm_price is not None:
                    prev_verified_by_fund[code] = norm_price

            if rounding_adjusted and not is_quarantined:
                summary["float_rounding_normalized"] += 1

            if apply:
                new_status = "QUARANTINED" if is_quarantined else "VERIFIED"
                set_parts = []
                params: List[Any] = []
                if has_price_decimal and norm_price is not None:
                    set_parts.append("price_decimal = ?")
                    params.append(str(norm_price))
                if has_verif_status:
                    set_parts.append("verification_status = ?")
                    params.append(new_status)
                if has_last_run:
                    set_parts.append("last_run_id = ?")
                    params.append(run_id)
                if set_parts:
                    params.append(row_id)
                    conn.execute(
                        f"UPDATE fund_prices SET {', '.join(set_parts)} WHERE id = ?;",
                        tuple(params),
                    )

                if is_quarantined:
                    raw_obj = {
                        "id": row_id,
                        "fund_code": code,
                        "date": str(raw_date),
                        "price": str(raw_price),
                        "total_value": str(row["total_value"]) if row["total_value"] is not None else None,
                        "source": source_name,
                    }
                    conn.execute(
                        """
                        INSERT INTO fund_price_audit_logs (
                            run_id, fund_code, price_date, source_name, decision,
                            normalized_price, total_value, investor_count,
                            abs_diff, pct_diff, jump_pct,
                            reasons_json, raw_payload, review_status, created_at
                        ) VALUES (?, ?, ?, ?, 'QUARANTINED', ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?);
                        """,
                        (
                            run_id,
                            code,
                            norm_date,
                            source_name,
                            str(norm_price) if norm_price is not None else None,
                            str(row["total_value"]) if row["total_value"] is not None else None,
                            row["investor_count"],
                            str(worst_abs) if worst_abs is not None else None,
                            str(worst_pct) if worst_pct is not None else None,
                            str(jump_pct) if jump_pct is not None else None,
                            json.dumps(reasons, ensure_ascii=False),
                            json.dumps(raw_obj, ensure_ascii=False),
                            _utc_now_iso(),
                        ),
                    )

        if apply:
            conn.commit()

    return summary


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Geçmiş fund_prices kayıtları için Decimal normalizasyonu ve karantina denetimi."
    )
    parser.add_argument("--db", type=Path, default=DB_PATH, help="SQLite veritabanı yolu.")
    parser.add_argument(
        "--peers-json",
        type=Path,
        default=None,
        help="Opsiyonel çapraz kaynak (KAP/Takasbank) JSON dosyası.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Değişiklik yapmadan yalnızca rapor üretir (varsayılan).",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Tespit edilen normalizasyon ve karantina güncellemelerini uygular.",
    )
    args = parser.parse_args()

    peers_map = _load_peers_map(args.peers_json)
    should_apply = bool(args.apply and not args.dry_run)
    report = run_backfill_audit(
        db_path=args.db,
        peers_map=peers_map,
        apply=should_apply,
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
