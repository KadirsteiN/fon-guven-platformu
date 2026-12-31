import { NextRequest } from "next/server";
import { toggleNeonScheduler } from "@/lib/adminNeonStore";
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
    return proxyAuditBackend(req, "/api/admin/scheduler/toggle", "POST");
  }

  const parsed = await readJsonBodyLimited(req, 16 * 1024);
  if (!parsed.ok) {
    return jsonNoStore({ detail: parsed.detail }, parsed.status);
  }

  if (typeof parsed.data?.enabled !== "boolean") {
    return jsonNoStore(
      { detail: "'enabled' alanı boolean (true/false) olmalıdır." },
      400
    );
  }

  try {
    const updated = await toggleNeonScheduler(parsed.data.enabled);
    return jsonNoStore(updated, 200);
  } catch (err) {
    const detail =
      err instanceof Error
        ? err.message
        : "Zamanlayıcı durumu güncellenemedi.";
    return jsonNoStore({ detail }, 500);
  }
}
