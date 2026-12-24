-- Migration 001: Veri Doğruluğu, Decimal Normalizasyonu ve Mutabakat Audit Katmanı
-- PostgreSQL (Neon) ve SQLite uyumlu, veri kaybı içermeyen şema güncellemesi.

CREATE TABLE IF NOT EXISTS fund_price_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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

CREATE INDEX IF NOT EXISTS idx_audit_decision_review
    ON fund_price_audit_logs (decision, review_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_fund_date
    ON fund_price_audit_logs (fund_code, price_date DESC);

CREATE INDEX IF NOT EXISTS idx_audit_run_id
    ON fund_price_audit_logs (run_id);

-- fund_prices tablosuna kesin 6-ondalık Decimal ve mutabakat durumu sütunları:
-- (init_db() içinde mevcut sütunlar kontrol edilerek idempotent olarak eklenir)
-- ALTER TABLE fund_prices ADD COLUMN price_decimal TEXT;
-- ALTER TABLE fund_prices ADD COLUMN unit_count TEXT;
-- ALTER TABLE fund_prices ADD COLUMN verification_status TEXT DEFAULT 'VERIFIED';
-- ALTER TABLE fund_prices ADD COLUMN last_run_id TEXT;
