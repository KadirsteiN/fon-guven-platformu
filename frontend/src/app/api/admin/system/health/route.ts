import { NextRequest } from "next/server";
import { getNeonSystemHealth } from "@/lib/adminNeonStore";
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
    return proxyAuditBackend(req, "/api/admin/system/health", "GET");
  }

  try {
    const data = await getNeonSystemHealth();
    return jsonNoStore(data, 200);
  } catch (err) {
    const detail =
      err instanceof Error ? err.message : "Sistem sağlık kontrolü başarısız.";
    return jsonNoStore({ detail }, 500);
  }
}
