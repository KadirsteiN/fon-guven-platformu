-- Migration 003: 14 Adımlı, 3 Turlu Bulk-First TEFAS Veri Hattı (Staging, Quarantine, Revision)
-- SQLite uyumlu idempotent şema.
-- PostgreSQL (Neon) karşılıklarında:
--   id INTEGER PRIMARY KEY AUTOINCREMENT -> id BIGSERIAL PRIMARY KEY
--   price_decimal TEXT / total_value_decimal TEXT / unit_count_decimal TEXT -> NUMERIC(18,6)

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

CREATE TABLE IF NOT EXISTS pipeline_step_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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

CREATE TABLE IF NOT EXISTS fund_prices_staging (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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

CREATE TABLE IF NOT EXISTS fund_prices_quarantine (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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

CREATE TABLE IF NOT EXISTS price_revision_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    fund_code TEXT NOT NULL,
    date TEXT NOT NULL,
    old_price_decimal TEXT NOT NULL,
    new_price_decimal TEXT NOT NULL,
    abs_diff_decimal TEXT NOT NULL,
    detected_at TEXT NOT NULL,
    FOREIGN KEY (run_id) REFERENCES pipeline_runs(run_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pipeline_runs_started
    ON pipeline_runs (started_at DESC);

CREATE INDEX IF NOT EXISTS idx_pipeline_steps_run
    ON pipeline_step_logs (run_id, step_no ASC);

CREATE INDEX IF NOT EXISTS idx_staging_run_status
    ON fund_prices_staging (run_id, gate_status);

CREATE INDEX IF NOT EXISTS idx_quarantine_status_run
    ON fund_prices_quarantine (resolution_status, run_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_revision_fund_date
    ON price_revision_logs (fund_code, date DESC);
