import { clearAdminToken, getAdminToken } from "@/lib/api";

export interface SystemHealthTableInfo {
  exists: boolean;
  row_count: number;
}

export interface SystemHealthResponse {
  status: "HEALTHY" | "DEGRADED" | (string & {});
  db_engine: string;
  wal_mode: string;
  backend_mode?: string;
  git_commit?: string;
  build_version?: string;
  upstream_origin?: string;
  upstream_status?: number;
  cf_ray?: string;
  tables: Record<string, SystemHealthTableInfo>;
  indexes: Record<string, boolean>;
  last_successful_pipeline_at: string | null;
  open_quarantine_count: number;
  verified_funds_count: number;
  checked_at: string;
}

export interface SchedulerStatusResponse {
  enabled: boolean;
  running: boolean;
  timezone: string;
  windows: string[];
  next_run_at: string | null;
  last_run_at: string | null;
  last_run_id: string | null;
  last_status: string | null;
  last_skip_reason: string | null;
  last_triggered_window: string | null;
  dispatcher?: string;
  backend_mode?: string;
  git_commit?: string;
  build_version?: string;
  upstream_origin?: string;
  upstream_status?: number;
  cf_ray?: string;
}

export class AdminControlApiError extends Error {
  readonly status: number;
  readonly isAuthError: boolean;

  constructor(status: number, message: string) {
    super(message);
    this.name = "AdminControlApiError";
    this.status = status;
    this.isAuthError = status === 401 || status === 403;
  }
}

async function parseErrorDetail(res: Response): Promise<string> {
  try {
    const raw = await res.text();
    if (!raw) return `HTTP ${res.status}`;
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      "detail" in parsed &&
      (parsed as { detail: unknown }).detail !== undefined
    ) {
      const detail = (parsed as { detail: unknown }).detail;
      return typeof detail === "string" ? detail : JSON.stringify(detail);
    }
    return raw;
  } catch {
    return `HTTP ${res.status}`;
  }
}

async function adminControlRequest<T>(
  endpoint: string,
  options?: RequestInit
): Promise<T> {
  const token = getAdminToken();
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options?.body ? { "Content-Type": "application/json" } : {}),
    ...((options?.headers as Record<string, string>) || {}),
  };

  const res = await fetch(endpoint, {
    ...options,
    headers,
    cache: "no-store",
  });

  if (res.status === 401) {
    clearAdminToken();
    throw new AdminControlApiError(
      401,
      "Yönetici oturumu sona erdi veya yetkisiz erişim. Lütfen tekrar giriş yapın."
    );
  }

  if (res.status === 403) {
    throw new AdminControlApiError(
      403,
      "Bu işlem için yönetici yetkisi gerekiyor."
    );
  }

  if (!res.ok) {
    const detail = await parseErrorDetail(res);
    throw new AdminControlApiError(res.status, detail);
  }

  return (await res.json()) as T;
}

export function fetchSystemHealth(): Promise<SystemHealthResponse> {
  return adminControlRequest<SystemHealthResponse>("/api/admin/system/health");
}

export function fetchSchedulerStatus(): Promise<SchedulerStatusResponse> {
  return adminControlRequest<SchedulerStatusResponse>(
    "/api/admin/scheduler/status"
  );
}

export function toggleScheduler(
  enabled: boolean
): Promise<SchedulerStatusResponse> {
  return adminControlRequest<SchedulerStatusResponse>(
    "/api/admin/scheduler/toggle",
    {
      method: "POST",
      body: JSON.stringify({ enabled }),
    }
  );
}
