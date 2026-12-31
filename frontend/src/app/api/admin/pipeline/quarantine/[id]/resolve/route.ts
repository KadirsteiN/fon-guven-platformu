import { NextRequest } from "next/server";
import {
  NeonStoreError,
  resolveNeonQuarantineItem,
} from "@/lib/adminNeonStore";
import {
  checkAdminAccess,
  getProxyableExternalBackend,
  jsonNoStore,
  proxyAuditBackend,
} from "@/lib/auditBackendProxy";
import { readJsonBodyLimited } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: { id: string } }
) {
  const authError = checkAdminAccess(req, "POST");
  if (authError) return authError;

  const rawId = context.params.id || "";
  if (!/^\d+$/.test(rawId)) {
    return jsonNoStore(
      { detail: "Geçersiz karantina kayıt kimliği." },
      400
    );
  }

  if (getProxyableExternalBackend(req)) {
    return proxyAuditBackend(
      req,
      `/api/admin/pipeline/quarantine/${rawId}/resolve`,
      "POST"
    );
  }

  const parsed = await readJsonBodyLimited(req, 64 * 1024);
  if (!parsed.ok) {
    return jsonNoStore({ detail: parsed.detail }, parsed.status);
  }

  try {
    const result = await resolveNeonQuarantineItem(
      parseInt(rawId, 10),
      parsed.data
    );
    return jsonNoStore(result, 200);
  } catch (err) {
    if (err instanceof NeonStoreError) {
      return jsonNoStore({ detail: err.message }, err.status);
    }
    const detail =
      err instanceof Error
        ? err.message
        : "Karantina kaydı sonuçlandırılamadı.";
    return jsonNoStore({ detail }, 500);
  }
}
