import { NextRequest } from "next/server";
import { NeonStoreError, applyNeonAuditFixes } from "@/lib/adminNeonStore";
import {
  checkAdminAccess,
  getProxyableExternalBackend,
  isValidReportId,
  jsonNoStore,
  proxyAuditBackend,
} from "@/lib/auditBackendProxy";
import { readJsonBodyLimited } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: { reportId: string } }
) {
  const authError = checkAdminAccess(req, "POST");
  if (authError) return authError;

  const reportId = context.params.reportId || "";
  if (!isValidReportId(reportId)) {
    return jsonNoStore(
      { detail: "Geçersiz rapor kimliği (report_id)." },
      400
    );
  }

  if (getProxyableExternalBackend(req)) {
    return proxyAuditBackend(
      req,
      `/api/admin/audit-reports/${encodeURIComponent(reportId)}/apply-fixes`,
      "POST"
    );
  }

  const parsed = await readJsonBodyLimited(req, 64 * 1024);
  if (!parsed.ok) {
    return jsonNoStore({ detail: parsed.detail }, parsed.status);
  }

  try {
    const result = await applyNeonAuditFixes(reportId, parsed.data);
    return jsonNoStore(result, 200);
  } catch (err) {
    if (err instanceof NeonStoreError) {
      return jsonNoStore({ detail: err.message }, err.status);
    }
    const detail =
      err instanceof Error ? err.message : "Düzeltme işlemi başarısız.";
    return jsonNoStore({ detail }, 500);
  }
}
