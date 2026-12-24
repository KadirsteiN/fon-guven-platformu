import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE_NAME, isAllowedOrigin } from "@/lib/security";

const REPORT_ID_PATTERN = /^[\w.-]{1,120}$/;

function getBackendBaseUrl(): string {
  const raw =
    process.env.AUDIT_BACKEND_URL ||
    process.env.BACKEND_API_URL ||
    "http://127.0.0.1:8000";
  return raw.replace(/\/+$/, "");
}

export function isValidReportId(reportId: string): boolean {
  return REPORT_ID_PATTERN.test(reportId);
}

export function extractAdminBearer(req: NextRequest): string | null {
  const auth = req.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  const cookieToken = req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value?.trim();
  return cookieToken || null;
}

export async function proxyAuditBackend(
  req: NextRequest,
  backendPath: string,
  method: "GET" | "POST"
): Promise<NextResponse> {
  if (method === "POST" && !isAllowedOrigin(req)) {
    return NextResponse.json(
      { detail: "Geçersiz kaynak (CSRF koruması)." },
      { status: 403 }
    );
  }

  const token = extractAdminBearer(req);
  if (!token) {
    return NextResponse.json(
      { detail: "Yönetici oturumu gerekli. Lütfen giriş yapın." },
      { status: 401 }
    );
  }

  const targetUrl = `${getBackendBaseUrl()}${backendPath}${req.nextUrl.search}`;

  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    };

    let body: string | undefined;
    if (method === "POST") {
      headers["Content-Type"] = "application/json";
      body = await req.text();
    }

    const upstream = await fetch(targetUrl, {
      method,
      headers,
      body,
      cache: "no-store",
    });

    // Decimal string hassasiyetini korumak için JSON parse/stringify yapmadan ham metni aktar.
    const rawText = await upstream.text();
    return new NextResponse(rawText, {
      status: upstream.status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      {
        detail:
          "TEFAS Audit Agent backend servisine ulaşılamadı. FastAPI sunucusunun çalıştığından emin olun.",
      },
      { status: 502 }
    );
  }
}
