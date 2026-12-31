import { NextRequest } from "next/server";
import { listNeonPipelineRuns } from "@/lib/adminNeonStore";
import {
  checkAdminAccess,
  getProxyableExternalBackend,
  jsonNoStore,
  proxyAuditBackend,
} from "@/lib/auditBackendProxy";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authError = checkAdminAccess(req, "GET");
  if (authError) return authError;

  if (getProxyableExternalBackend(req)) {
    return proxyAuditBackend(req, "/api/admin/pipeline/runs", "GET");
  }

  const rawLimit = Number(req.nextUrl.searchParams.get("limit") || "25");
  const limit = Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : 25;

  try {
    const data = await listNeonPipelineRuns(limit);
    return jsonNoStore(data, 200);
  } catch (err) {
    const detail =
      err instanceof Error ? err.message : "Veri hattı koşuları alınamadı.";
    return jsonNoStore({ detail }, 500);
  }
}
