export type AuditClassification =
  | "OK"
  | "FALLBACK_SOURCE"
  | "STALE_DATE"
  | "API_CACHE_DRIFT"
  | "PRICE_MISMATCH"
  | "PRECISION_LOSS"
  | "MATH_BROKEN"
  | "NOT_PUBLISHED_YET"
  | "SOURCE_BLOCKED";

export type AuditSeverity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";

export type AuditRunStatus =
  | "COMPLETED"
  | "ABORTED_SOURCE_UNAVAILABLE"
  | "PAUSED_CIRCUIT_BREAKER"
  | "RUNNING"
  | (string & {});

export type AuditWindowLabel = "morning" | "afternoon" | "manual" | (string & {});

export interface CanaryFundResult {
  fund_code: string;
  status: string;
  http_status?: number | null;
  block_reason?: string | null;
}

export interface CanarySummary {
  status?: string;
  total?: number;
  ok_count?: number;
  blocked_count?: number;
  results?: CanaryFundResult[];
}

export interface AuditRunSummary {
  classifications?: Record<string, number>;
  api_source?: string;
  consecutive_blocks?: number;
  circuit_breaker_limit?: number;
}

export interface AuditCheckpoint {
  report_id?: string;
  planned_funds?: string[];
  completed_funds?: string[];
  remaining_funds?: string[];
  consecutive_blocks?: number;
  updated_at?: string;
}

export interface AuditRun {
  report_id: string;
  window_label: AuditWindowLabel;
  target_date: string | null;
  status: AuditRunStatus;
  total_funds: number;
  processed_funds: number;
  ok_count: number;
  issue_count: number;
  critical_count: number;
  high_count: number;
  medium_count: number;
  low_count: number;
  info_count: number;
  canary_summary: CanarySummary;
  summary: AuditRunSummary;
  checkpoint: AuditCheckpoint;
  json_report_path?: string | null;
  md_report_path?: string | null;
  started_at: string;
  finished_at?: string | null;
  created_at?: string | null;
}

export interface AuditRunsListResponse {
  count: number;
  items: AuditRun[];
}

export interface AuditRawEvidence {
  tefas?: Record<string, unknown> | null;
  db?: Record<string, unknown> | null;
  api?: Record<string, unknown> | null;
}

export interface AuditFinding {
  id?: number;
  report_id?: string;
  fund_code: string;
  target_date: string | null;
  primary_classification: AuditClassification | string;
  classifications: Array<AuditClassification | string>;
  severity: AuditSeverity;
  tefas_date: string | null;
  tefas_price: string | null;
  tefas_total_value: string | null;
  tefas_unit_count: string | null;
  tefas_fund_type: string | null;
  tefas_fund_title?: string | null;
  implied_price: string | null;
  db_date: string | null;
  db_price: string | null;
  db_unit_count: string | null;
  db_status: string | null;
  api_date: string | null;
  api_price: string | null;
  abs_diff: string | null;
  pct_diff: string | null;
  pct_diff_unit?: string | null;
  pct_diff_percent?: string | null;
  reasons: string[];
  raw_evidence: AuditRawEvidence;
  created_at?: string | null;
}

export interface AuditReportDetailResponse {
  run: AuditRun;
  finding_count: number;
  findings: AuditFinding[];
}

export interface ApplyFixesRequest {
  funds: string[];
  dry_run: boolean;
  reviewed_by?: string;
}

export interface PlannedFixItem {
  fund_code: string;
  date: string;
  price: string;
  previous_db_price: string | null;
  previous_db_date: string | null;
}

export interface SkippedFixItem {
  fund_code: string;
  reason: string;
}

export interface IngestResultSummary {
  run_id: string;
  total_received: number;
  verified_count: number;
  quarantined_count: number;
  rejected_count: number;
  cache_invalidated: boolean;
}

export interface ApplyFixesDryRunResponse {
  report_id: string;
  dry_run: true;
  planned_count: number;
  skipped_count: number;
  planned_fixes: PlannedFixItem[];
  skipped: SkippedFixItem[];
}

export interface ApplyFixesLiveResponse {
  report_id: string;
  dry_run: false;
  fix_run_id?: string;
  applied_count: number;
  skipped_count: number;
  ingest_result: IngestResultSummary | null;
  skipped: SkippedFixItem[];
}

export type ApplyFixesResponse =
  | ApplyFixesDryRunResponse
  | ApplyFixesLiveResponse;
