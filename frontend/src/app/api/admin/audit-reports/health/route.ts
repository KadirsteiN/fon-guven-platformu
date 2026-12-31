import { NextRequest } from "next/server";
import { proxyAuditBackend } from "@/lib/auditBackendProxy";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return proxyAuditBackend(req, "/api/admin/audit-reports/health", "GET");
}
