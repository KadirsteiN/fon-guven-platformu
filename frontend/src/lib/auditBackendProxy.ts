import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE_NAME, isAllowedOrigin } from "@/lib/security";

const REPORT_ID_PATTERN = /^[\w.-]{1,120}$/;
const UPSTREAM_TIMEOUT_MS = 25000;

export const HOP_BY_HOP_HEADERS = new Set([
  "content-encoding",
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "upgrade",
]);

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

function buildSafeJsonResponse(payload: string, status: number): NextResponse {
  const res = new NextResponse(payload, { status });
  res.headers.set("Content-Type", "application/json; charset=utf-8");
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  for (const h of Array.from(HOP_BY_HOP_HEADERS)) {
    res.headers.delete(h);
  }
  return res;
}

export async function proxyAuditBackend(
  req: NextRequest,
  backendPath: string,
  method: "GET" | "POST"
): Promise<NextResponse> {
  if (method === "POST" && !isAllowedOrigin(req)) {
    return NextResponse.json(
      { detail: "Geçersiz kaynak (CSRF koruması)." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const token = extractAdminBearer(req);
  if (!token) {
    return NextResponse.json(
      { detail: "Yönetici oturumu gerekli. Lütfen giriş yapın." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const targetUrl = `${getBackendBaseUrl()}${backendPath}${req.nextUrl.search}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Accept-Encoding": "identity",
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
      signal: controller.signal,
    });

    // Decimal string hassasiyetini bozmamak için ham metni koruruz; ancak Cloudflare 520'yi
    // önlemek adına boş veya JSON olmayan origin yanıtlarını geçerli JSON hatasına sararız.
    const rawText = await upstream.text();
    const trimmed = rawText.trim();
    const looksJson =
      trimmed.startsWith("{") ||
      trimmed.startsWith("[") ||
      trimmed === "null";

    if (!trimmed || !looksJson) {
      return NextResponse.json(
        {
          detail:
            upstream.status >= 500
              ? `Backend geçersiz veya boş yanıt döndürdü (HTTP ${upstream.status}).`
              : `Backend JSON dışı yanıt döndürdü (HTTP ${upstream.status}).`,
          upstream_status: upstream.status,
        },
        {
          status: upstream.status >= 400 ? upstream.status : 502,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    return buildSafeJsonResponse(rawText, upstream.status);
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return NextResponse.json(
      {
        detail: isAbort
          ? "Backend yanıt süresi aşıldı (timeout). Lütfen tekrar deneyin."
          : "TEFAS backend servisine ulaşılamadı. FastAPI sunucusunun çalıştığından emin olun.",
      },
      {
        status: isAbort ? 504 : 502,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
