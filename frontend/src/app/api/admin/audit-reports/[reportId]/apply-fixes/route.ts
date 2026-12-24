import { NextRequest, NextResponse } from "next/server";
import { isValidReportId, proxyAuditBackend } from "@/lib/auditBackendProxy";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: { reportId: string } }
) {
  const reportId = context.params.reportId || "";
  if (!isValidReportId(reportId)) {
    return NextResponse.json(
      { detail: "Geçersiz rapor kimliği (report_id)." },
      { status: 400 }
    );
  }
  return proxyAuditBackend(
    req,
    `/api/admin/audit-reports/${encodeURIComponent(reportId)}/apply-fixes`,
    "POST"
  );
}
