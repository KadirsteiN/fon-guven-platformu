import { clearAdminToken, getAdminToken } from "@/lib/api";
import type {
  ApplyFixesRequest,
  ApplyFixesResponse,
  AuditReportDetailResponse,
  AuditRunsListResponse,
} from "@/types/auditReports";

export class AuditApiError extends Error {
  readonly status: number;
  readonly isAuthError: boolean;

  constructor(status: number, message: string) {
    super(message);
    this.name = "AuditApiError";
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
      parsed.detail !== undefined
    ) {
      const detail = (parsed as { detail: unknown }).detail;
      return typeof detail === "string" ? detail : JSON.stringify(detail);
    }
    return raw;
  } catch {
    return `HTTP ${res.status}`;
  }
}

async function auditRequest<T>(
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
    const detail = await parseErrorDetail(res);
    throw new AuditApiError(
      401,
      detail || "Yönetici oturumu sona erdi veya yetkisiz erişim."
    );
  }

  if (res.status === 403) {
    const detail = await parseErrorDetail(res);
    throw new AuditApiError(
      403,
      detail || "Bu işlem için yönetici yetkisi gerekiyor."
    );
  }

  if (!res.ok) {
    const detail = await parseErrorDetail(res);
    throw new AuditApiError(res.status, detail);
  }

  return (await res.json()) as T;
}

export function fetchAuditRuns(params?: {
  window?: string;
  status?: string;
  limit?: number;
}): Promise<AuditRunsListResponse> {
  const qs = new URLSearchParams();
  if (params?.window) qs.set("window", params.window);
  if (params?.status) qs.set("status", params.status);
  if (params?.limit) qs.set("limit", String(params.limit));
  const query = qs.toString();
  return auditRequest<AuditRunsListResponse>(
    `/api/admin/audit-reports${query ? `?${query}` : ""}`
  );
}

export function fetchAuditReportDetail(
  reportId: string,
  params?: { classification?: string; severity?: string }
): Promise<AuditReportDetailResponse> {
  const qs = new URLSearchParams();
  if (params?.classification) qs.set("classification", params.classification);
  if (params?.severity) qs.set("severity", params.severity);
  const query = qs.toString();
  return auditRequest<AuditReportDetailResponse>(
    `/api/admin/audit-reports/${encodeURIComponent(reportId)}${
      query ? `?${query}` : ""
    }`
  );
}

export function postApplyAuditFixes(
  reportId: string,
  payload: ApplyFixesRequest
): Promise<ApplyFixesResponse> {
  return auditRequest<ApplyFixesResponse>(
    `/api/admin/audit-reports/${encodeURIComponent(reportId)}/apply-fixes`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}
