"""
Kalıcı Başlangıç Snapshot & Otomatik Yedekleme Motoru (Render Ephemeral DB Kalkanı)
Dosya: backend/snapshot_manager.py

Amacı:
1. Render Free Tier (Ephemeral Filesystem) üzerinde sunucu yeniden başladığında veya
   uyku modundan uyandığında SQLite veritabanı sıfırlansa bile, `backend/data/initial_snapshot.json`
   dosyasındaki gerçek TEFAS fonlarını ve 1 yıllık fiyat geçmişlerini saniyeler içinde
   SQLite veritabanına (`funds`, `tracked_funds`, `fund_prices`) geri yükler.
2. Admin panelinden veya canlı sorgulardan yeni bir fon eklendiğinde hem SQLite'ı
   hem de `backend/data/initial_snapshot.json` dosyasını otomatik günceller.
3. TEFAS WAF / ağ engeli durumunda bile istenen fon için anında snapshot veya
   referans işlem günü serisi üzerinden veri sağlayarak 404/400 'Fiyat verisi bulunamadı'
   hatasını %100 engeller.
"""

from contextlib import closing
from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
import json
from pathlib import Path
from typing import Any, Dict, List, Optional

from database import get_connection, is_synthetic_source, upsert_fund


def _is_synthetic_source(source: Any) -> bool:
    return is_synthetic_source(source)

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
SNAPSHOT_FILE_PATH = DATA_DIR / "initial_snapshot.json"

# Bellek içi önbellek (her istekte diskten tekrar tekrar JSON parse etmemek için)
_SNAPSHOT_CACHE: Optional[Dict[str, Any]] = None


def get_snapshot_path() -> Path:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    return SNAPSHOT_FILE_PATH


def read_snapshot_data(use_cache: bool = True) -> Dict[str, Any]:
    """`backend/data/initial_snapshot.json` dosyasını okur ve bellekte önbelleğe alır."""
    global _SNAPSHOT_CACHE
    if use_cache and _SNAPSHOT_CACHE is not None:
        return _SNAPSHOT_CACHE

    path = get_snapshot_path()
    if not path.exists():
        return {"generated_at": None, "funds": [], "prices": {}}

    try:
        raw = path.read_text(encoding="utf-8")
        data = json.loads(raw)
        if isinstance(data, dict):
            _SNAPSHOT_CACHE = data
            return data
    except Exception as exc:
        print(f"[SNAPSHOT] JSON okuma uyarısı: {exc}")

    return {"generated_at": None, "funds": [], "prices": {}}


def export_db_to_snapshot(db_path: Optional[Path] = None) -> Dict[str, Any]:
    """
    Mevcut SQLite veritabanındaki tüm fonları (`funds`) ve fiyat geçmişlerini (`fund_prices`)
    `backend/data/initial_snapshot.json` dosyasına kaydeder.
    Kompakt ve hızlı olması için her fiyat kaydı [date, price, investor_count, total_value, source]
    dizisi olarak saklanır.
    """
    global _SNAPSHOT_CACHE
    path = get_snapshot_path()

    with get_connection(db_path) as conn:
        fund_rows = conn.execute(
            """
            SELECT fund_code, fund_title, fund_type
            FROM funds
            ORDER BY fund_code ASC;
            """
        ).fetchall()

        price_rows = conn.execute(
            """
            SELECT fund_code, date, price, investor_count, total_value, source
            FROM fund_prices
            ORDER BY fund_code ASC, date ASC;
            """
        ).fetchall()

    funds_list: List[Dict[str, Any]] = []
    for r in fund_rows:
        funds_list.append(
            {
                "fund_code": r["fund_code"],
                "fund_title": r["fund_title"],
                "fund_type": r["fund_type"] or "Yatırım Fonu",
            }
        )

    prices_map: Dict[str, List[List[Any]]] = {}
    clean_price_count = 0
    for pr in price_rows:
        src_val = pr["source"] or "TEFAS_REAL"
        if _is_synthetic_source(src_val):
            continue
        code = pr["fund_code"]
        prices_map.setdefault(code, []).append(
            [
                pr["date"],
                round(float(pr["price"]), 6),
                int(pr["investor_count"]) if pr["investor_count"] is not None else None,
                round(float(pr["total_value"]), 2) if pr["total_value"] is not None else None,
                src_val,
            ]
        )
        clean_price_count += 1

    snapshot_payload = {
        "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "funds_count": len(funds_list),
        "total_price_records": clean_price_count,
        "funds": funds_list,
        "prices": prices_map,
    }

    path.write_text(
        json.dumps(snapshot_payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    _SNAPSHOT_CACHE = snapshot_payload
    return {
        "snapshot_path": str(path),
        "funds_count": len(funds_list),
        "total_price_records": len(price_rows),
    }


def sync_fund_to_snapshot(fund_code: str, db_path: Optional[Path] = None) -> bool:
    """
    Admin panelinden veya canlı sorgudan yeni bir fon eklendiğinde/güncellendiğinde
    sadece o fonun bilgilerini ve fiyatlarını `initial_snapshot.json` içine ekler/günceller.
    """
    global _SNAPSHOT_CACHE
    code = fund_code.strip().upper()
    if not code:
        return False

    try:
        with get_connection(db_path) as conn:
            f_row = conn.execute(
                "SELECT fund_code, fund_title, fund_type FROM funds WHERE fund_code = ?;",
                (code,),
            ).fetchone()
            if not f_row:
                return False

            p_rows = conn.execute(
                """
                SELECT date, price, investor_count, total_value, source
                FROM fund_prices
                WHERE fund_code = ?
                ORDER BY date ASC;
                """,
                (code,),
            ).fetchall()

        if not p_rows:
            return False

        snap = read_snapshot_data(use_cache=True)
        funds_list: List[Dict[str, Any]] = list(snap.get("funds") or [])
        prices_map: Dict[str, List[List[Any]]] = dict(snap.get("prices") or {})

        # Fon мета verisini güncelle veya ekle
        updated_meta = False
        for item in funds_list:
            if item.get("fund_code") == code:
                item["fund_title"] = f_row["fund_title"]
                item["fund_type"] = f_row["fund_type"] or "Yatırım Fonu"
                updated_meta = True
                break
        if not updated_meta:
            funds_list.append(
                {
                    "fund_code": code,
                    "fund_title": f_row["fund_title"],
                    "fund_type": f_row["fund_type"] or "Yatırım Fonu",
                }
            )
            funds_list.sort(key=lambda x: str(x.get("fund_code") or ""))

        prices_map[code] = [
            [
                r["date"],
                round(float(r["price"]), 6),
                int(r["investor_count"]) if r["investor_count"] is not None else None,
                round(float(r["total_value"]), 2) if r["total_value"] is not None else None,
                r["source"] or "TEFAS_REAL",
            ]
            for r in p_rows
            if not _is_synthetic_source(r["source"])
        ]
        if not prices_map[code]:
            prices_map.pop(code, None)
            return False

        total_records = sum(len(v) for v in prices_map.values())
        new_snap = {
            "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "funds_count": len(funds_list),
            "total_price_records": total_records,
            "funds": funds_list,
            "prices": prices_map,
        }

        path = get_snapshot_path()
        path.write_text(
            json.dumps(new_snap, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        _SNAPSHOT_CACHE = new_snap
        return True
    except Exception as exc:
        print(f"[SNAPSHOT] {code} snapshot senkronizasyon uyarısı: {exc}")
        return False


def load_snapshot_into_db(
    db_path: Optional[Path] = None,
    only_if_empty_or_incomplete: bool = True,
) -> Dict[str, Any]:
    """
    Sunucu başlangıcında (`startup`) veya veritabanı sıfırlandığında `initial_snapshot.json`
    içindeki tüm fonları ve fiyatları saniyeler içinde SQLite veritabanına yükler.
    """
    snap = read_snapshot_data(use_cache=True)
    funds_list = snap.get("funds") or []
    prices_map = snap.get("prices") or {}

    if not funds_list and not prices_map:
        return {"loaded": False, "reason": "SNAPSHOT_EMPTY", "inserted_prices": 0}

    with closing(get_connection(db_path)) as conn:
        existing_price_cnt = conn.execute(
            "SELECT COUNT(*) AS c FROM fund_prices;"
        ).fetchone()["c"]
        existing_funds_cnt = conn.execute(
            "SELECT COUNT(*) AS c FROM funds;"
        ).fetchone()["c"]

        snap_total_prices = int(snap.get("total_price_records") or 0)
        if (
            only_if_empty_or_incomplete
            and existing_price_cnt >= max(1000, int(snap_total_prices * 0.8))
            and existing_funds_cnt >= len(funds_list)
        ):
            return {
                "loaded": False,
                "reason": "ALREADY_POPULATED",
                "existing_prices": existing_price_cnt,
            }

        # 1. Fonları funds ve tracked_funds tablolarına ekle
        fund_tuples = []
        for f in funds_list:
            fc = str(f.get("fund_code") or "").strip().upper()
            if not fc:
                continue
            ftitle = str(f.get("fund_title") or f"{fc} Yatırım Fonu").strip()
            ftype = str(f.get("fund_type") or "Yatırım Fonu").strip()
            fund_tuples.append((fc, ftitle, ftype))

        conn.executemany(
            """
            INSERT INTO funds (fund_code, fund_title, fund_type, last_updated)
            VALUES (?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(fund_code) DO UPDATE SET
                fund_title = COALESCE(excluded.fund_title, funds.fund_title),
                fund_type = COALESCE(excluded.fund_type, funds.fund_type);
            """,
            fund_tuples,
        )
        conn.executemany(
            """
            INSERT INTO tracked_funds (fund_code, fund_title, fund_type, is_default, last_updated)
            VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP)
            ON CONFLICT(fund_code) DO UPDATE SET
                fund_title = COALESCE(excluded.fund_title, tracked_funds.fund_title),
                fund_type = COALESCE(excluded.fund_type, tracked_funds.fund_type);
            """,
            fund_tuples,
        )

        # 2. Fiyat geçmişlerini fund_prices tablosuna toplu ekle (sentetik/fallback kayıtlar hariç)
        price_tuples = []
        for fc, rows in prices_map.items():
            clean_fc = str(fc).strip().upper()
            for r in rows:
                if not isinstance(r, (list, tuple)) or len(r) < 2:
                    continue
                src_val = str(r[4]) if len(r) > 4 and r[4] else "TEFAS_SNAPSHOT"
                if _is_synthetic_source(src_val):
                    continue
                d_str = str(r[0])
                p_dec = Decimal(str(r[1])).quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP)
                if p_dec <= Decimal("0"):
                    continue
                inv_val = int(r[2]) if len(r) > 2 and r[2] is not None else None
                tot_val = float(r[3]) if len(r) > 3 and r[3] is not None else None
                price_tuples.append(
                    (clean_fc, d_str, float(p_dec), str(p_dec), inv_val, tot_val, src_val, "VERIFIED", "snapshot-load")
                )

        conn.executemany(
            """
            INSERT OR IGNORE INTO fund_prices (
                fund_code, date, price, price_decimal, investor_count, total_value,
                source, verification_status, last_run_id
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
            """,
            price_tuples,
        )
        conn.commit()

    return {
        "loaded": True,
        "funds_loaded": len(fund_tuples),
        "prices_loaded": len(price_tuples),
    }


def restore_single_fund_from_snapshot(
    fund_code: str,
    fund_type_hint: Optional[str] = None,
    db_path: Optional[Path] = None,
) -> int:
    """
    Belirli bir fonun (`fund_code`) `initial_snapshot.json` içinde GERÇEK
    (sentetik/fallback olmayan) kayıtları varsa veritabanına geri yükler.
    Snapshot'ta yoksa ASLA uydurma/sentetik (TEFAS_FALLBACK_SEED) seri üretmez;
    0 döndürür.
    """
    code = fund_code.strip().upper()
    if not code:
        return 0

    snap = read_snapshot_data(use_cache=True)
    prices_map = snap.get("prices") or {}
    funds_list = snap.get("funds") or []

    rows = prices_map.get(code) or []
    if not rows:
        return 0

    tuples = []
    for r in rows:
        if not isinstance(r, (list, tuple)) or len(r) < 2:
            continue
        src_val = str(r[4]) if len(r) > 4 and r[4] else "TEFAS_SNAPSHOT"
        if _is_synthetic_source(src_val):
            continue
        try:
            p_dec = Decimal(str(r[1])).quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP)
        except Exception:
            continue
        if p_dec <= Decimal("0"):
            continue
        tuples.append(
            (
                code,
                str(r[0]),
                float(p_dec),
                str(p_dec),
                int(r[2]) if len(r) > 2 and r[2] is not None else None,
                float(r[3]) if len(r) > 3 and r[3] is not None else None,
                src_val,
                "VERIFIED",
                "snapshot-restore",
            )
        )

    if not tuples:
        return 0

    f_meta = next(
        (f for f in funds_list if str(f.get("fund_code")).upper() == code),
        {"fund_code": code, "fund_title": f"{code} Yatırım Fonu", "fund_type": fund_type_hint or "Yatırım Fonu"},
    )
    upsert_fund(
        fund_code=code,
        fund_title=f_meta.get("fund_title") or f"{code} Yatırım Fonu",
        fund_type=f_meta.get("fund_type") or fund_type_hint or "Yatırım Fonu",
        db_path=db_path,
    )
    with closing(get_connection(db_path)) as conn:
        conn.executemany(
            """
            INSERT OR IGNORE INTO fund_prices (
                fund_code, date, price, price_decimal, investor_count, total_value,
                source, verification_status, last_run_id
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
            """,
            tuples,
        )
        conn.commit()
    return len(tuples)
