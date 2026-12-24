-- Migration 002: Bağımsız TEFAS Audit Agent Raporlama ve Checkpoint Tabloları
-- SQLite ve PostgreSQL uyumlu, idempotent şema güncellemesi.
-- Mevcut fund_prices ve fund_price_audit_logs tablolarına dokunulmaz.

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

CREATE TABLE IF NOT EXISTS audit_findings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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

CREATE INDEX IF NOT EXISTS idx_audit_runs_started
    ON audit_runs (started_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_findings_report_sev
    ON audit_findings (report_id, severity, primary_classification);

CREATE INDEX IF NOT EXISTS idx_audit_findings_fund
    ON audit_findings (fund_code, created_at DESC);
