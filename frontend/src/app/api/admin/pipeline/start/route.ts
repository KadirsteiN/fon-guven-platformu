import { NextRequest } from "next/server";
import { NeonStoreError, startNeonPipelineRun } from "@/lib/adminNeonStore";
import {
  checkAdminAccess,
  getProxyableExternalBackend,
  jsonNoStore,
  proxyAuditBackend,
} from "@/lib/auditBackendProxy";
import { readJsonBodyLimited } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const authError = checkAdminAccess(req, "POST");
  if (authError) return authError;

  if (getProxyableExternalBackend(req)) {
    return proxyAuditBackend(req, "/api/admin/pipeline/start", "POST");
  }

  const parsed = await readJsonBodyLimited(req, 64 * 1024);
  if (!parsed.ok) {
    return jsonNoStore({ detail: parsed.detail }, parsed.status);
  }

  try {
    const result = await startNeonPipelineRun(parsed.data);
    return jsonNoStore(result.body, result.httpStatus);
  } catch (err) {
    if (err instanceof NeonStoreError) {
      return jsonNoStore(
        {
          detail: err.message,
          ...(err.activeRunId ? { active_run_id: err.activeRunId } : {}),
        },
        err.status
      );
    }
    const detail =
      err instanceof Error ? err.message : "Veri hattı başlatılamadı.";
    return jsonNoStore({ detail }, 500);
  }
}
