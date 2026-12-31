import { clearAdminToken, getAdminToken } from "@/lib/api";
import type {
  PipelineMode,
  PipelineRunDetailResponse,
  PipelineRunsListResponse,
  PipelineStartResponse,
  QuarantineListResponse,
  QuarantineResolveResponse,
} from "@/types/pipeline";

export class PipelineApiError extends Error {
  readonly status: number;
  readonly isAuthError: boolean;
  readonly activeRunId?: string;

  constructor(status: number, message: string, activeRunId?: string) {
    super(message);
    this.name = "PipelineApiError";
    this.status = status;
    this.isAuthError = status === 401 || status === 403;
    this.activeRunId = activeRunId;
  }
}

async function pipelineRequest<T>(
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
    throw new PipelineApiError(
      401,
      "Yönetici oturumu sona erdi veya yetkisiz erişim."
    );
  }

  if (res.status === 403) {
    throw new PipelineApiError(
      403,
      "Bu işlem için yönetici yetkisi gerekiyor."
    );
  }

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    let activeRunId: string | undefined;
    try {
      const raw = await res.text();
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        const obj = parsed as Record<string, unknown>;
        if (typeof obj.detail === "string") detail = obj.detail;
        if (typeof obj.active_run_id === "string") activeRunId = obj.active_run_id;
      }
    } catch {
      // ignore parse failure
    }
    throw new PipelineApiError(res.status, detail, activeRunId);
  }

  return (await res.json()) as T;
}

export function startPipeline(payload: {
  mode: PipelineMode;
  funds?: string[];
  days?: number;
  target_date?: string;
}): Promise<PipelineStartResponse> {
  return pipelineRequest<PipelineStartResponse>("/api/admin/pipeline/start", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchPipelineRuns(
  limit = 25
): Promise<PipelineRunsListResponse> {
  return pipelineRequest<PipelineRunsListResponse>(
    `/api/admin/pipeline/runs?limit=${limit}`
  );
}

export function fetchPipelineRunDetail(
  runId: string
): Promise<PipelineRunDetailResponse> {
  return pipelineRequest<PipelineRunDetailResponse>(
    `/api/admin/pipeline/runs/${encodeURIComponent(runId)}`
  );
}

export function fetchQuarantineItems(params?: {
  status?: string;
  run_id?: string;
  limit?: number;
}): Promise<QuarantineListResponse> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.run_id) qs.set("run_id", params.run_id);
  if (params?.limit) qs.set("limit", String(params.limit));
  const q = qs.toString();
  return pipelineRequest<QuarantineListResponse>(
    `/api/admin/pipeline/quarantine${q ? `?${q}` : ""}`
  );
}

export function resolveQuarantineItem(
  id: number,
  payload: {
    action: "APPROVE" | "REJECT";
    reviewed_by?: string;
    review_note?: string;
  }
): Promise<QuarantineResolveResponse> {
  return pipelineRequest<QuarantineResolveResponse>(
    `/api/admin/pipeline/quarantine/${id}/resolve`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}
