export type PipelineMode = "daily" | "backfill" | "verify_only";

export type PipelineRunStatus =
  | "QUEUED"
  | "RUNNING"
  | "COMPLETED"
  | "COMPLETED_WITH_WARNINGS"
  | "FAILED"
  | "ABORTED_SOURCE_BLOCKED"
  | (string & {});

export type PipelineStepStatus =
  | "PENDING"
  | "RUNNING"
  | "PASSED"
  | "WARNING"
  | "FAILED"
  | "SKIPPED";

export interface PipelineStepLog {
  id?: number;
  run_id: string;
  round_no: number;
  step_no: number;
  step_key: string;
  step_title: string;
  status: PipelineStepStatus;
  checked_count: number;
  passed_count: number;
  failed_count: number;
  duration_ms: number;
  message: string;
  evidence: Record<string, unknown>;
  started_at?: string | null;
  finished_at?: string | null;
}

export interface PipelineRun {
  run_id: string;
  mode: PipelineMode | string;
  status: PipelineRunStatus;
  target_date: string | null;
  date_from: string | null;
  date_to: string | null;
  total_funds: number;
  staged_count: number;
  passed_count: number;
  quarantined_count: number;
  published_count: number;
  current_step: number;
  summary: Record<string, unknown>;
  started_at: string;
  finished_at?: string | null;
}

export interface PipelineRunsListResponse {
  count: number;
  items: PipelineRun[];
}

export interface PipelineRunDetailResponse {
  run: PipelineRun;
  steps: PipelineStepLog[];
}

export interface PipelineStartResponse {
  run_id: string;
  status: string;
  mode: PipelineMode | string;
  dispatcher?: "github-actions" | "unconfigured" | string;
  message?: string;
  detail?: string;
}

export interface QuarantineItem {
  id: number;
  run_id: string;
  fund_code: string;
  date: string | null;
  failed_step_no: number;
  failed_gate: string;
  severity: string;
  reason: string;
  tefas_price_decimal: string | null;
  existing_db_price_decimal: string | null;
  secondary_price_decimal: string | null;
  evidence: Record<string, unknown>;
  resolution_status: "OPEN" | "APPROVED" | "REJECTED";
  created_at: string;
  resolved_at: string | null;
}

export interface QuarantineListResponse {
  count: number;
  items: QuarantineItem[];
}

export interface QuarantineResolveResponse {
  id: number;
  resolution_status: "APPROVED" | "REJECTED";
  fund_code: string;
  date: string | null;
  price_decimal?: string;
  resolved_at: string;
}
