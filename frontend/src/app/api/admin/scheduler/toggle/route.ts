import { NextRequest } from "next/server";
import { proxyAuditBackend } from "@/lib/auditBackendProxy";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  return proxyAuditBackend(req, "/api/admin/scheduler/toggle", "POST");
}
