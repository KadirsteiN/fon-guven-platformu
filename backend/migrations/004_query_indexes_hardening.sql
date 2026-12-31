-- Migration 004: Sorgu Performansi ve Bilesik Indeks Sertlestirmesi
-- SQLite ve PostgreSQL (Neon) uyumlu, idempotent indeks guncellemesi.

CREATE INDEX IF NOT EXISTS idx_fund_prices_code_date_desc
    ON fund_prices (fund_code, date DESC);

CREATE INDEX IF NOT EXISTS idx_fund_prices_date_desc
    ON fund_prices (date DESC);

CREATE INDEX IF NOT EXISTS idx_pipeline_steps_run_round_step
    ON pipeline_step_logs (run_id, round_no, step_no);

CREATE INDEX IF NOT EXISTS idx_quarantine_res_run
    ON fund_prices_quarantine (resolution_status, run_id);

CREATE INDEX IF NOT EXISTS idx_audit_findings_rep_sev
    ON audit_findings (report_id, severity);
