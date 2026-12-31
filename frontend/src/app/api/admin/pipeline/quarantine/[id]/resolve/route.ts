import { NextRequest, NextResponse } from "next/server";
import { proxyAuditBackend } from "@/lib/auditBackendProxy";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: { id: string } }
) {
  const rawId = context.params.id || "";
  if (!/^\d+$/.test(rawId)) {
    return NextResponse.json(
      { detail: "Geçersiz karantina kayıt kimliği." },
      { status: 400 }
    );
  }
  return proxyAuditBackend(
    req,
    `/api/admin/pipeline/quarantine/${rawId}/resolve`,
    "POST"
  );
}
