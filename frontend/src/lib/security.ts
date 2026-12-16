import crypto from "crypto";
import type { NextRequest } from "next/server";

export const ADMIN_SESSION_COOKIE_NAME = "fg_admin_session";

/**
 * Sabit zamanli (timing-safe) gizli anahtar / parola karsilastirmasi.
 * Uzunluk farklarindan bilgi sizmasini onlemek icin SHA-256 digest uzerinden compare eder.
 */
export function safeSecretEqual(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (!a || !b) return false;
  const hashA = crypto.createHash("sha256").update(a, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Ham IP gibi kisisel verileri (PII) veritabanina yazmadan once tek yonlu ozetler.
 */
export function hashForPrivacy(value: string): string {
  const salt = process.env.PRIVACY_HASH_SALT || "fon-guven-privacy-v1";
  return crypto
    .createHash("sha256")
    .update(`${salt}:${String(value || "")}`, "utf8")
    .digest("hex")
    .slice(0, 16);
}

export function isValidFundCode(code: string): boolean {
  return /^[A-Z0-9]{2,6}$/.test(String(code || "").trim().toUpperCase());
}

export function isValidIsoDate(d: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const parsed = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(parsed);
}

export function isSafeHttpUrl(url: string): boolean {
  const raw = String(url || "").trim();
  if (!raw) return false;
  if (raw.startsWith("/") && !raw.startsWith("//")) {
    return !/[\r\n\0]/.test(raw);
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function sanitizeFilename(
  name: string,
  fallback: string = "belge.pdf"
): string {
  const cleaned = String(name || "")
    .replace(/[/\\]/g, "_")
    .replace(/[\r\n\0"']/g, "")
    .replace(/[^\w.\- ()]/g, "_")
    .trim();
  if (!cleaned || cleaned.length > 140) return fallback;
  return cleaned;
}

/**
 * CSV Formula Injection (DDE / Excel =, +, -, @ enjeksiyonu) korumasi.
 */
export function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  const needsPrefix = /^[=+\-@\t\r]/.test(s);
  const safeStr = needsPrefix ? `'${s}` : s;
  const escaped = safeStr.replace(/"/g, '""');
  return `"${escaped}"`;
}

/**
 * State-degistiren API istekleri icin Origin / Host ve Sec-Fetch-Site CSRF dogrulamasi.
 */
export function isAllowedOrigin(req: NextRequest): boolean {
  const secFetchSite = (req.headers.get("sec-fetch-site") || "").toLowerCase();
  if (secFetchSite === "cross-site") {
    return false;
  }

  const origin = req.headers.get("origin");
  if (!origin) {
    // Tarayici disi ayni-origin fetch veya SSR cagrilarinda Sec-Fetch-Site kontrolu yeterli
    return true;
  }

  if (origin === "null") {
    return false;
  }

  try {
    const originHost = new URL(origin).host.toLowerCase();
    const requestHost = (
      req.headers.get("x-forwarded-host") ||
      req.headers.get("host") ||
      req.nextUrl.host ||
      ""
    )
      .split(",")[0]
      .trim()
      .toLowerCase();

    if (!requestHost) return true;
    return originHost === requestHost;
  } catch {
    return false;
  }
}

/**
 * Bellek tuketimi / buyuk payload DoS saldirilarina karsi JSON boyut siniri kontrolu.
 */
export async function readJsonBodyLimited(
  req: NextRequest,
  maxBytes: number
): Promise<{ ok: true; data: any } | { ok: false; status: number; detail: string }> {
  const clHeader = req.headers.get("content-length");
  if (clHeader) {
    const declared = Number(clHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        status: 413,
        detail: `Istek govdesi izin verilen boyut sinirini (${Math.round(
          maxBytes / 1024
        )} KB) asiyor.`,
      };
    }
  }

  let rawText = "";
  try {
    rawText = await req.text();
  } catch {
    return { ok: false, status: 400, detail: "Istek govdesi okunamadi." };
  }

  if (!rawText || !rawText.trim()) {
    return { ok: true, data: {} };
  }

  const actualBytes = Buffer.byteLength(rawText, "utf8");
  if (actualBytes > maxBytes) {
    return {
      ok: false,
      status: 413,
      detail: `Istek govdesi izin verilen boyut sinirini (${Math.round(
        maxBytes / 1024
      )} KB) asiyor.`,
    };
  }

  try {
    const parsed = JSON.parse(rawText);
    if (parsed === null || typeof parsed !== "object") {
      return { ok: true, data: {} };
    }
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, status: 400, detail: "Gecersiz JSON formati." };
  }
}
