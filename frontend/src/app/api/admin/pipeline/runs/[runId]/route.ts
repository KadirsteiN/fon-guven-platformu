import { NextRequest } from "next/server";
import { getNeonPipelineRunDetail } from "@/lib/adminNeonStore";
import {
  checkAdminAccess,
  getProxyableExternalBackend,
  isValidReportId,
  jsonNoStore,
  proxyAuditBackend,
} from "@/lib/auditBackendProxy";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: { runId: string } }
) {
  const authError = checkAdminAccess(req, "GET");
  if (authError) return authError;

  const runId = context.params.runId || "";
  if (!isValidReportId(runId)) {
    return jsonNoStore(
      { detail: "Geçersiz koşu kimliği (run_id)." },
      400
    );
  }

  if (getProxyableExternalBackend(req)) {
    return proxyAuditBackend(
      req,
      `/api/admin/pipeline/runs/${encodeURIComponent(runId)}`,
      "GET"
    );
  }

  try {
    const detail = await getNeonPipelineRunDetail(runId);
    if (!detail) {
      return jsonNoStore({ detail: `Koşu bulunamadı: ${runId}` }, 404);
    }
    return jsonNoStore(detail, 200);
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Koşu detayı alınamadı.";
    return jsonNoStore({ detail: msg }, 500);
  }
}
