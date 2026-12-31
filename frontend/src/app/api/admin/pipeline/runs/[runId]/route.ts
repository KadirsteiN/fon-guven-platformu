import { NextRequest, NextResponse } from "next/server";
import { isValidReportId, proxyAuditBackend } from "@/lib/auditBackendProxy";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: { runId: string } }
) {
  const runId = context.params.runId || "";
  if (!isValidReportId(runId)) {
    return NextResponse.json(
      { detail: "Geçersiz koşu kimliği (run_id)." },
      { status: 400 }
    );
  }
  return proxyAuditBackend(
    req,
    `/api/admin/pipeline/runs/${encodeURIComponent(runId)}`,
    "GET"
  );
}
