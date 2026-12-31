import { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_SESSION_COOKIE_NAME,
  isAllowedOrigin,
  safeSecretEqual,
} from "@/lib/security";

const REPORT_ID_PATTERN = /^[\w.-]{1,120}$/;
const UPSTREAM_TIMEOUT_MS = 25000;
const ADMIN_SECRET_TOKEN =
  process.env.ADMIN_SECRET_TOKEN || "tubitak2209a-fon-guven-admin-token-2026";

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

export interface ResolvedExternalBackend {
  baseUrl: string;
  origin: string;
  host: string;
}

function isBlockedExternalHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (host === "onrender.com" || host.endsWith(".onrender.com")) {
    return true;
  }
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0"
  ) {
    return true;
  }
  return false;
}

export function isExternalAuditBackendEnabled(): boolean {
  return (
    (process.env.USE_EXTERNAL_AUDIT_BACKEND || "").trim().toLowerCase() ===
    "true"
  );
}

function parseHttpBaseUrl(raw: string | undefined): ResolvedExternalBackend | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (isBlockedExternalHost(parsed.hostname)) {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    const baseUrl = `${parsed.origin}${cleanPath}`;
    return {
      baseUrl,
      origin: parsed.origin,
      host: parsed.host.toLowerCase(),
    };
  } catch {
    return null;
  }
}

/**
 * Yalnızca USE_EXTERNAL_AUDIT_BACKEND=true ise ve geçerli, bloklu olmayan
 * (onrender.com / localhost / loopback dışı) bir harici HTTP/HTTPS backend URL'si
 * tanımlıysa çözümler. Varsayılan olarak null döner (100% Neon PostgreSQL doğrudan modu).
 */
export function resolveExternalBackendUrl(): ResolvedExternalBackend | null {
  if (!isExternalAuditBackendEnabled()) return null;
  return (
    parseHttpBaseUrl(process.env.AUDIT_BACKEND_URL) ||
    parseHttpBaseUrl(process.env.BACKEND_API_URL) ||
    parseHttpBaseUrl(process.env.NEXT_PUBLIC_API_URL)
  );
}

function getIncomingRequestHost(req: NextRequest): string {
  const raw =
    req.headers.get("x-forwarded-host") ||
    req.headers.get("host") ||
    req.nextUrl.host ||
    "";
  return raw.split(",")[0].trim().toLowerCase();
}

/**
 * Self-loop koruması: çözümlenen upstream host gelen istek host'u ile eşleşirse
 * Vercel / Next.js kendisini proxy'leyip sonsuz döngü oluşturmaz.
 */
export function isSelfLoopTarget(
  req: NextRequest,
  backend: ResolvedExternalBackend
): boolean {
  const incomingHost = getIncomingRequestHost(req);
  if (!incomingHost) return false;
  return backend.host === incomingHost;
}

/**
 * USE_EXTERNAL_AUDIT_BACKEND=true ile açıkça etkinleştirilmiş, onrender.com/localhost dışı
 * ve self-loop olmayan bir harici backend varsa onu döndürür; varsayılan olarak null döner
 * (tüm admin route'ları doğrudan Neon PostgreSQL deposunu kullanır).
 */
export function getProxyableExternalBackend(
  req: NextRequest
): ResolvedExternalBackend | null {
  if (!isExternalAuditBackendEnabled()) return null;
  const backend = resolveExternalBackendUrl();
  if (!backend) return null;
  if (isSelfLoopTarget(req, backend)) return null;
  return backend;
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
  const xAdminToken = req.headers.get("x-admin-token")?.trim();
  if (xAdminToken) return xAdminToken;
  const cookieToken = req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value?.trim();
  return cookieToken || null;
}

/**
 * Constant-time (timing-safe) yönetici kimlik doğrulaması.
 * Authorization: Bearer, X-Admin-Token başlığı veya HttpOnly oturum çerezini kontrol eder.
 */
export function isValidAdminRequest(req: NextRequest): boolean {
  const auth = req.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    const bearer = auth.slice(7).trim();
    if (bearer && safeSecretEqual(bearer, ADMIN_SECRET_TOKEN)) {
      return true;
    }
  }
  const xAdminToken = req.headers.get("x-admin-token")?.trim() || "";
  if (xAdminToken && safeSecretEqual(xAdminToken, ADMIN_SECRET_TOKEN)) {
    return true;
  }
  const cookieToken = req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value?.trim() || "";
  if (cookieToken && safeSecretEqual(cookieToken, ADMIN_SECRET_TOKEN)) {
    return true;
  }
  return false;
}

export function buildNoStoreJsonResponse(
  payload: string,
  status: number
): NextResponse {
  const res = new NextResponse(payload, { status });
  res.headers.set("Content-Type", "application/json; charset=utf-8");
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  for (const h of Array.from(HOP_BY_HOP_HEADERS)) {
    res.headers.delete(h);
  }
  return res;
}

export function jsonNoStore(data: unknown, status = 200): NextResponse {
  return buildNoStoreJsonResponse(JSON.stringify(data), status);
}

/**
 * Ortak yönetici erişim kapısı: POST isteklerinde CSRF origin kontrolü, tüm isteklerde
 * timing-safe yönetici token doğrulaması yapar.
 */
export function checkAdminAccess(
  req: NextRequest,
  method: "GET" | "POST"
): NextResponse | null {
  if (method === "POST" && !isAllowedOrigin(req)) {
    return jsonNoStore(
      { detail: "Geçersiz kaynak (CSRF koruması)." },
      403
    );
  }

  if (!isValidAdminRequest(req)) {
    return jsonNoStore(
      { detail: "Yönetici oturumu gerekli veya yetkisiz erişim (401)." },
      401
    );
  }

  return null;
}

function buildUpstreamUrl(
  backend: ResolvedExternalBackend,
  backendPath: string,
  search: string
): string {
  const normalizedPath = backendPath.startsWith("/")
    ? backendPath
    : `/${backendPath}`;
  // Base URL "/api" ile bitiyorsa ve backendPath "/api/" ile başlıyorsa çift "/api/api" önlenir.
  const baseNoApi = backend.baseUrl.endsWith("/api") && normalizedPath.startsWith("/api/")
    ? backend.baseUrl.slice(0, -4)
    : backend.baseUrl;
  const cleanTarget = `${baseNoApi}${normalizedPath}`.replace(/([^:]\/)\/+/g, "$1");
  return `${cleanTarget}${search}`;
}

function buildUpstreamHeaders(
  req: NextRequest,
  token: string,
  method: "GET" | "POST"
): Headers {
  // Kesin allowlist: sıfırdan yeni Headers nesnesi oluşturulur.
  // host, cf-*, x-forwarded-*, cookie, connection, upgrade, content-length ve
  // HTTP/2 pseudo-header'ları upstream'e ASLA iletilmez.
  const headers = new Headers();
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("Accept", "application/json");
  headers.set("Accept-Encoding", "identity");

  const xAdminToken = req.headers.get("x-admin-token")?.trim();
  if (xAdminToken) {
    headers.set("X-Admin-Token", xAdminToken);
  }

  if (method === "POST") {
    headers.set("Content-Type", "application/json");
  }

  return headers;
}

function hintForUpstreamStatus(status: number): string {
  if (status === 404) {
    return "Upstream backend bu endpoint'i barındırmıyor (eski sürüm/commit olabilir). Backend servisini güncelleyin veya AUDIT_BACKEND_URL değişkenini kaldırıp Neon doğrudan modunu kullanın.";
  }
  if (status === 520) {
    return "Cloudflare 520: Origin sunucu boş/bozuk yanıt döndürdü veya bağlantı koptu. Origin loglarını ve cf_ray kimliğini kontrol edin.";
  }
  if (status === 502 || status === 503 || status === 504) {
    return "Harici backend servisi geçici olarak erişilemez veya zaman aşımına uğradı. Origin sunucu durumunu ve ağ bağlantısını kontrol edin.";
  }
  if (status >= 300 && status < 400) {
    return "Upstream yönlendirme (3xx) döndürdü; redirect:'manual' Authorization başlığının ve POST gövdesinin düşmesini engelledi. AUDIT_BACKEND_URL değerini doğrudan HTTPS kök URL olarak güncelleyin.";
  }
  return "Harici backend yanıtı geçerli JSON formatında değil. Backend route yapılandırmasını ve sunucu loglarını kontrol edin.";
}

export async function proxyAuditBackend(
  req: NextRequest,
  backendPath: string,
  method: "GET" | "POST"
): Promise<NextResponse> {
  const authError = checkAdminAccess(req, method);
  if (authError) return authError;

  const backend = resolveExternalBackendUrl();
  if (!backend) {
    return jsonNoStore(
      {
        detail: "Harici audit/pipeline backend proxy etkin değil veya URL geçersiz/engellenmiş.",
        hint: "Doğrudan Neon PostgreSQL modunu kullanın veya USE_EXTERNAL_AUDIT_BACKEND=true ile geçerli bir harici http/https URL tanımlayın (onrender.com ve localhost engellenir).",
      },
      503
    );
  }

  if (isSelfLoopTarget(req, backend)) {
    return jsonNoStore(
      {
        detail: "Proxy self-loop tespit edildi ve istek engellendi.",
        upstream_origin: backend.origin,
        hint: "AUDIT_BACKEND_URL / BACKEND_API_URL / NEXT_PUBLIC_API_URL değeri mevcut Vercel/host adresiyle aynı olamaz.",
      },
      502
    );
  }

  const token = extractAdminBearer(req);
  if (!token) {
    return jsonNoStore(
      { detail: "Yönetici oturumu gerekli. Lütfen giriş yapın." },
      401
    );
  }

  const targetUrl = buildUpstreamUrl(backend, backendPath, req.nextUrl.search);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const headers = buildUpstreamHeaders(req, token, method);
    let body: string | undefined;
    if (method === "POST") {
      body = await req.text();
    }

    const upstream = await fetch(targetUrl, {
      method,
      headers,
      body,
      redirect: "manual",
      cache: "no-store",
      signal: controller.signal,
    });

    const cfRay = upstream.headers.get("cf-ray") || undefined;

    if (upstream.status >= 300 && upstream.status < 400) {
      return jsonNoStore(
        {
          detail: `Harici backend beklenmeyen yönlendirme döndürdü (HTTP ${upstream.status}).`,
          upstream_origin: backend.origin,
          upstream_status: upstream.status,
          redirect_status: upstream.status,
          ...(cfRay ? { cf_ray: cfRay } : {}),
          hint: hintForUpstreamStatus(upstream.status),
        },
        502
      );
    }

    // Decimal string hassasiyetini bozmamak için ham metin korunur; ancak Cloudflare 520 /
    // HTML / boş / 404 yanıtları geçerli tanısal JSON hatasına sarılır.
    const rawText = await upstream.text();
    const trimmed = rawText.trim();
    const looksJson =
      trimmed.startsWith("{") ||
      trimmed.startsWith("[") ||
      trimmed === "null";

    if (!trimmed || !looksJson) {
      return jsonNoStore(
        {
          detail:
            upstream.status >= 500
              ? `Harici backend geçersiz veya boş yanıt döndürdü (HTTP ${upstream.status}).`
              : upstream.status === 404
                ? "Harici backend bu endpoint'i bulamadı (HTTP 404)."
                : `Harici backend JSON dışı yanıt döndürdü (HTTP ${upstream.status}).`,
          upstream_origin: backend.origin,
          upstream_status: upstream.status,
          ...(cfRay ? { cf_ray: cfRay } : {}),
          hint: hintForUpstreamStatus(upstream.status),
        },
        upstream.status >= 400 ? upstream.status : 502
      );
    }

    // 404/5xx JSON yanıtlarına da tanısal origin bilgisi eklenir (gizli veri içermez).
    if (upstream.status === 404 || upstream.status === 520 || upstream.status >= 502) {
      try {
        const parsed = JSON.parse(rawText);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return jsonNoStore(
            {
              ...parsed,
              upstream_origin: backend.origin,
              upstream_status: upstream.status,
              ...(cfRay ? { cf_ray: cfRay } : {}),
              hint: hintForUpstreamStatus(upstream.status),
            },
            upstream.status
          );
        }
      } catch {
        // parse edilemezse aşağıdaki güvenli metin yanıtına düş
      }
    }

    return buildNoStoreJsonResponse(rawText, upstream.status);
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return jsonNoStore(
      {
        detail: isAbort
          ? "Harici backend yanıt süresi aşıldı (timeout). Lütfen tekrar deneyin."
          : "Harici TEFAS backend servisine ulaşılamadı.",
        upstream_origin: backend.origin,
        upstream_status: isAbort ? 504 : 502,
        hint: isAbort
          ? "Upstream yanıt süresi 25 saniyeyi aştı. Origin sunucu yükünü veya soğuk başlangıç süresini kontrol edin."
          : "AUDIT_BACKEND_URL / BACKEND_API_URL erişilebilirliğini, DNS/TLS yapılandırmasını ve sunucu durumunu kontrol edin.",
      },
      isAbort ? 504 : 502
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
