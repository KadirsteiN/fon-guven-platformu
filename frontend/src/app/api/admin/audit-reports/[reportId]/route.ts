import { NextRequest } from "next/server";
import { getNeonAuditReportDetail } from "@/lib/adminNeonStore";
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
  context: { params: { reportId: string } }
) {
  const authError = checkAdminAccess(req, "GET");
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
      `/api/admin/audit-reports/${encodeURIComponent(reportId)}`,
      "GET"
    );
  }

  try {
    const sp = req.nextUrl.searchParams;
    const report = await getNeonAuditReportDetail(reportId, {
      classification: sp.get("classification"),
      severity: sp.get("severity"),
    });
    if (!report) {
      return jsonNoStore(
        { detail: `Denetim raporu bulunamadı: ${reportId}` },
        404
      );
    }
    return jsonNoStore(report, 200);
  } catch (err) {
    const detail =
      err instanceof Error ? err.message : "Denetim raporu alınamadı.";
    return jsonNoStore({ detail }, 500);
  }
}
