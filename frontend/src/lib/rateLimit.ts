import { logSecurityEvent } from "@/lib/db";

export type RateLimitBucket =
  | "auth_login"
  | "public_write"
  | "telemetry"
  | "general_read"
  | "admin_write";

export const RATE_LIMIT_PRESETS: Record<RateLimitBucket, number> = {
  auth_login: 10,
  public_write: 20,
  telemetry: 90,
  general_read: 180,
  admin_write: 60,
};

interface RateEntry {
  count: number;
  resetAt: number;
}

declare global {
  // eslint-disable-next-line no-var
  var __scopedRateLimitMap: Map<string, RateEntry> | undefined;
}

const MAX_MAP_ENTRIES = 5000;

function getScopedMap(): Map<string, RateEntry> {
  if (!globalThis.__scopedRateLimitMap) {
    globalThis.__scopedRateLimitMap = new Map();
  }
  const map = globalThis.__scopedRateLimitMap;
  if (map.size > MAX_MAP_ENTRIES) {
    const now = Date.now();
    map.forEach((v, k) => {
      if (v.resetAt <= now) {
        map.delete(k);
      }
    });
    if (map.size > MAX_MAP_ENTRIES) {
      const oldest = Array.from(map.keys()).slice(0, map.size - MAX_MAP_ENTRIES);
      for (const k of oldest) {
        map.delete(k);
      }
    }
  }
  return map;
}

export function resolveRateLimitBucket(
  subPath: string,
  method: string
): RateLimitBucket {
  if (subPath === "/admin/login" && method === "POST") {
    return "auth_login";
  }
  if (subPath === "/telemetry/track" && method === "POST") {
    return "telemetry";
  }
  if (subPath.startsWith("/admin/") && method !== "GET") {
    return "admin_write";
  }
  if (
    method !== "GET" &&
    (subPath === "/contact" ||
      subPath === "/public/contact" ||
      subPath === "/survey/submit" ||
      subPath === "/survey/quick-poll/vote" ||
      subPath === "/finance/transactions" ||
      subPath === "/funds/fetch" ||
      subPath === "/assistant/ask")
  ) {
    return "public_write";
  }
  return "general_read";
}

export function checkScopedRateLimit(
  ip: string,
  bucket: RateLimitBucket,
  endpoint: string,
  customLimit?: number
): { allowed: boolean; remaining: number; resetInSec: number; limit: number } {
  const limit = customLimit ?? RATE_LIMIT_PRESETS[bucket] ?? 180;
  const map = getScopedMap();
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const windowMs = 60 * 1000;
  const entry = map.get(key);

  if (!entry || entry.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + windowMs });
    return {
      allowed: true,
      remaining: Math.max(0, limit - 1),
      resetInSec: 60,
      limit,
    };
  }

  entry.count += 1;
  const resetInSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

  if (entry.count > limit) {
    if (entry.count === limit + 1) {
      logSecurityEvent(
        "RATE_LIMIT_EXCEEDED",
        bucket === "auth_login" ? "CRITICAL" : "WARNING",
        ip,
        endpoint,
        `Kapsamli hiz siniri (${bucket}: ${limit}/dk) asildi.`
      );
    }
    return {
      allowed: false,
      remaining: 0,
      resetInSec,
      limit,
    };
  }

  return {
    allowed: true,
    remaining: Math.max(0, limit - entry.count),
    resetInSec,
    limit,
  };
}
