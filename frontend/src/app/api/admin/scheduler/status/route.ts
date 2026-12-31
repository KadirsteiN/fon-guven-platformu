import { NextRequest } from "next/server";
import { getNeonSchedulerStatus } from "@/lib/adminNeonStore";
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
    return proxyAuditBackend(req, "/api/admin/scheduler/status", "GET");
  }

  try {
    const data = await getNeonSchedulerStatus();
    return jsonNoStore(data, 200);
  } catch (err) {
    const detail =
      err instanceof Error ? err.message : "Zamanlayıcı durumu alınamadı.";
    return jsonNoStore({ detail }, 500);
  }
}
