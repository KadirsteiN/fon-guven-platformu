import { apiFetch } from "./api";

export interface FundListItem {
  fund_code: string;
  fund_title: string;
  fund_type: string;
  total_days: number;
  oldest_date: string | null;
  newest_date: string | null;
}

export interface FundSummary {
  fund_code: string;
  fund_title: string;
  fund_type: string;
  actual_start_date: string;
  actual_end_date: string;
  trading_days_count: number;
  start_price: number;
  end_price: number;
  return_pct: number;
  max_drawdown_pct: number;
  annualized_volatility_pct: number;
}

export interface MarketSnapshot {
  health: any;
  funds: FundListItem[];
  summaries: Record<string, FundSummary>;
  dailySeries: Array<{ date: string; normalized: Record<string, number> }>;
  startDate: string;
  endDate: string;
}

let snapshotPromise: Promise<MarketSnapshot> | null = null;
const SNAP_CACHE_KEY = "fg_market_snapshot_v1";
const SNAP_CACHE_TTL_MS = 3 * 60 * 1000;

export function invalidateMarketSnapshotCache(): void {
  snapshotPromise = null;
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(SNAP_CACHE_KEY);
  } catch {}
}

export function getCachedMarketSnapshot(): MarketSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(SNAP_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.ts !== "number" || !parsed.data) return null;
    if (Date.now() - parsed.ts > SNAP_CACHE_TTL_MS) return null;
    return parsed.data as MarketSnapshot;
  } catch {
    return null;
  }
}

function saveCachedMarketSnapshot(data: MarketSnapshot): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(
      SNAP_CACHE_KEY,
      JSON.stringify({ ts: Date.now(), data })
    );
  } catch {}
}

export function isoMinusDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/**
 * Landing, Genel Bakış ve Fonları Keşfet için ortak gerçek veri özeti.
 * Kaynak: /api/health + /api/funds + /api/analytics/compare (TEFAS, Neon PostgreSQL).
 * Pencere: veritabanındaki son işlem gününden geriye 180 gün.
 * Sayfalar arası geçişte aynı istek yeniden yapılmaz.
 */
export function loadMarketSnapshot(force = false): Promise<MarketSnapshot> {
  if (!force) {
    const cached = getCachedMarketSnapshot();
    if (cached) return Promise.resolve(cached);
    if (snapshotPromise) return snapshotPromise;
  }

  snapshotPromise = (async () => {
    const [health, fundsRes] = await Promise.all([
      apiFetch<any>("/api/health"),
      apiFetch<{ funds: FundListItem[] }>("/api/funds"),
    ]);
    const funds = fundsRes?.funds || [];
    const endDate: string =
      health?.database_summary?.latest_price_date ||
      new Date().toISOString().slice(0, 10);
    const startDate = isoMinusDays(endDate, 180);

    const codes = funds.map((f) => f.fund_code);
    const summaries: Record<string, FundSummary> = {};
    let dailySeries: MarketSnapshot["dailySeries"] = [];

    if (codes.length > 0) {
      const cmp = await apiFetch<any>("/api/analytics/compare", {
        method: "POST",
        body: JSON.stringify({
          fund_codes: codes,
          start_date: startDate,
          end_date: endDate,
        }),
      });
      for (const s of cmp?.funds_summary || []) summaries[s.fund_code] = s;
      dailySeries = cmp?.daily_series || [];
    }

    const result = { health, funds, summaries, dailySeries, startDate, endDate };
    saveCachedMarketSnapshot(result);
    return result;
  })().catch((err) => {
    snapshotPromise = null; // Hata sonrası yeniden denenebilsin
    throw err;
  });

  return snapshotPromise;
}

export interface FundMeta {
  risk: number | null;
  feePct: number | null;
  score: number | null;
  founder: string | null;
  raw: any;
}

const metaCache = new Map<string, Promise<FundMeta>>();

function firstInt(s: unknown): number | null {
  const m = String(s ?? "").match(/(\d+)\s*\/\s*7/);
  if (m) return Number(m[1]);
  return null;
}

function firstPercent(s: unknown): number | null {
  const m = String(s ?? "").match(/%\s*(\d+(?:[.,]\d+)?)/);
  return m ? Number(m[1].replace(",", ".")) : null;
}

/** /api/transparency/{kod} kaydından risk (1-7), yönetim ücreti ve şeffaflık puanı okur. */
export function loadFundMeta(code: string): Promise<FundMeta> {
  const key = code.toUpperCase();
  const cached = metaCache.get(key);
  if (cached) return cached;
  const p = apiFetch<any>(`/api/transparency/${key}`)
    .then((raw) => {
      const sc = raw?.structural_checklist || {};
      const ip = raw?.identity_profile || {};
      return {
        risk: firstInt(ip.risk_value_1_to_7 ?? sc.risk_value_scale_1_7),
        feePct: firstPercent(sc.management_fee_transparency ?? ip.management_fee),
        score: Number(
          raw?.transparency_score_100 ?? raw?.total_transparency_score_out_of_100
        ) || null,
        founder: ip.founder_company || sc.founder_institution || null,
        raw,
      } as FundMeta;
    })
    .catch(() => ({ risk: null, feePct: null, score: null, founder: null, raw: null }));
  metaCache.set(key, p);
  return p;
}

/** Fon türünü 6 geniş gruba indirger (filtre için). */
export function fundGroup(type: string): string {
  const t = (type || "").toLowerCase();
  if (t.includes("katılım")) return "Katılım";
  if (t.includes("para piyasası")) return "Para piyasası";
  if (t.includes("altın") || t.includes("kıymetli") || t.includes("gümüş")) return "Altın ve kıymetli maden";
  if (t.includes("yabancı") || t.includes("teknoloji")) return "Yabancı hisse";
  if (t.includes("hisse")) return "Hisse senedi";
  if (t.includes("borçlanma") || t.includes("eurobond") || t.includes("tahvil")) return "Borçlanma araçları";
  return "Değişken ve diğer";
}

export function signedPct(v: number | null | undefined, decimals = 2): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const s = new Intl.NumberFormat("tr-TR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(v));
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}%${s}`;
}
