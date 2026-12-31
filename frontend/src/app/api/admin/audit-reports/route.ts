import { NextRequest } from "next/server";
import { listNeonAuditRuns } from "@/lib/adminNeonStore";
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
    return proxyAuditBackend(req, "/api/admin/audit-reports", "GET");
  }

  const sp = req.nextUrl.searchParams;
  const rawLimit = Number(sp.get("limit") || "25");
  const limit = Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : 25;

  try {
    const data = await listNeonAuditRuns({
      window: sp.get("window"),
      status: sp.get("status"),
      limit,
    });
    return jsonNoStore(data, 200);
  } catch (err) {
    const detail =
      err instanceof Error ? err.message : "Audit rapor listesi alınamadı.";
    return jsonNoStore({ detail }, 500);
  }
}
