import { NextRequest } from "next/server";
import { listNeonQuarantineItems } from "@/lib/adminNeonStore";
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
    return proxyAuditBackend(req, "/api/admin/pipeline/quarantine", "GET");
  }

  const sp = req.nextUrl.searchParams;
  const rawLimit = Number(sp.get("limit") || "100");
  const limit = Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : 100;

  try {
    const data = await listNeonQuarantineItems({
      status: sp.has("status") ? sp.get("status") : "OPEN",
      run_id: sp.get("run_id"),
      limit,
    });
    return jsonNoStore(data, 200);
  } catch (err) {
    const detail =
      err instanceof Error ? err.message : "Karantina kayıtları alınamadı.";
    return jsonNoStore({ detail }, 500);
  }
}
