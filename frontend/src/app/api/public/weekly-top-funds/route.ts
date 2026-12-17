import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { dbQuery, withCache, invalidateCache } from "@/lib/db";
import { ADMIN_SESSION_COOKIE_NAME, safeSecretEqual } from "@/lib/security";
import staticSnapshot from "@/data/topFundsWeeklySnapshot.json";

// Haftalik sunucu/edge onbellekleme (7 gun = 604800 saniye)
export const revalidate = 604800;

const WEEKLY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_KEY = "weekly_top_funds_25w";
const ADMIN_SECRET_TOKEN =
  process.env.ADMIN_SECRET_TOKEN || "tubitak2209a-fon-guven-admin-token-2026";
const CRON_SECRET = process.env.CRON_SECRET || "";

function computeRisk(prices: number[]) {
  if (prices.length < 2) {
    return { max_drawdown_pct: 0, annualized_volatility_pct: 0 };
  }
  let peak = prices[0];
  let maxDd = 0;
  for (const p of prices) {
    if (p > peak) peak = p;
    if (peak > 0) {
      const dd = ((p - peak) / peak) * 100;
      if (dd < maxDd) maxDd = dd;
    }
  }
  const rets: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    if (prices[i - 1] > 0) rets.push(prices[i] / prices[i - 1] - 1);
  }
  let annVol = 0;
  if (rets.length >= 2) {
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const variance =
      rets.reduce((acc, r) => acc + Math.pow(r - mean, 2), 0) /
      (rets.length - 1);
    annVol = Math.sqrt(variance) * Math.sqrt(252) * 100;
  }
  return {
    max_drawdown_pct: Number(Math.abs(maxDd).toFixed(4)),
    annualized_volatility_pct: Number(annVol.toFixed(4)),
  };
}

async function computeWeeklyTopFunds() {
  const maxRes = await dbQuery<{ max_d: string }>(
    "SELECT MAX(date) AS max_d FROM fund_prices;"
  );
  const endDate =
    maxRes.rows[0]?.max_d || new Date().toISOString().slice(0, 10);
  const dEnd = new Date(`${endDate}T00:00:00Z`);
  dEnd.setUTCDate(dEnd.getUTCDate() - 175); // Son 25 hafta (175 gun)
  const startDate = dEnd.toISOString().slice(0, 10);

  const [metaRes, priceRes] = await Promise.all([
    dbQuery<{ fund_code: string; fund_title: string; fund_type: string }>(
      "SELECT fund_code, fund_title, fund_type FROM funds;"
    ),
    dbQuery<{ fund_code: string; date: string; price: number }>(
      `SELECT fund_code, date, price::float AS price
       FROM fund_prices
       WHERE date >= $1 AND date <= $2
       ORDER BY date ASC;`,
      [startDate, endDate]
    ),
  ]);

  const metaMap: Record<string, { fund_title: string; fund_type: string }> = {};
  for (const r of metaRes.rows) {
    metaMap[r.fund_code] = {
      fund_title: r.fund_title || `${r.fund_code} Yatırım Fonu`,
      fund_type: r.fund_type || "Yatırım Fonu",
    };
  }

  const byFund: Record<string, Array<{ date: string; price: number }>> = {};
  for (const r of priceRes.rows) {
    if (!byFund[r.fund_code]) byFund[r.fund_code] = [];
    byFund[r.fund_code].push({ date: r.date, price: Number(r.price) });
  }

  const summaries: Array<{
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
  }> = [];

  for (const [code, series] of Object.entries(byFund)) {
    if (series.length < 15) continue;
    const p0 = series[0].price;
    const pEnd = series[series.length - 1].price;
    if (p0 <= 0) continue;
    const retPct = ((pEnd / p0) - 1) * 100;
    const risk = computeRisk(series.map((s) => s.price));
    summaries.push({
      fund_code: code,
      fund_title: metaMap[code]?.fund_title || `${code} Yatırım Fonu`,
      fund_type: metaMap[code]?.fund_type || "Yatırım Fonu",
      actual_start_date: series[0].date,
      actual_end_date: series[series.length - 1].date,
      trading_days_count: series.length,
      start_price: Number(p0.toFixed(6)),
      end_price: Number(pEnd.toFixed(6)),
      return_pct: Number(retPct.toFixed(4)),
      max_drawdown_pct: risk.max_drawdown_pct,
      annualized_volatility_pct: risk.annualized_volatility_pct,
    });
  }

  summaries.sort((a, b) => b.return_pct - a.return_pct);
  const topFunds = summaries.slice(0, 4);
  const topCodes = topFunds.map((f) => f.fund_code);

  const dateSet = new Set<string>();
  const priceLookup: Record<string, Record<string, number>> = {};
  const basePrices: Record<string, number> = {};
  for (const code of topCodes) {
    priceLookup[code] = {};
    const s = byFund[code] || [];
    basePrices[code] = s[0]?.price || 1;
    for (const pt of s) {
      priceLookup[code][pt.date] = pt.price;
      dateSet.add(pt.date);
    }
  }

  const sortedDates = Array.from(dateSet).sort();
  const lastPrice: Record<string, number> = { ...basePrices };
  const dailySeries = sortedDates.map((date) => {
    const normalized: Record<string, number> = {};
    for (const code of topCodes) {
      if (priceLookup[code][date] !== undefined) {
        lastPrice[code] = priceLookup[code][date];
      }
      const p0 = basePrices[code] || 1;
      normalized[code] = Number(((lastPrice[code] / p0) * 100).toFixed(2));
    }
    return { date, normalized };
  });

  return {
    generated_at: new Date().toISOString(),
    window_weeks: 25,
    start_date: sortedDates[0] || startDate,
    end_date: sortedDates[sortedDates.length - 1] || endDate,
    top_funds: topFunds,
    daily_series: dailySeries,
  };
}

function isRefreshAuthorized(req: NextRequest): boolean {
  if (req.headers.get("x-vercel-cron") === "1") return true;
  const auth = req.headers.get("authorization") || "";
  if (auth.startsWith("Bearer ")) {
    const token = auth.slice(7).trim();
    if (safeSecretEqual(token, ADMIN_SECRET_TOKEN)) return true;
    if (CRON_SECRET && safeSecretEqual(token, CRON_SECRET)) return true;
  }
  const cookieToken = req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value || "";
  if (cookieToken && safeSecretEqual(cookieToken, ADMIN_SECRET_TOKEN)) return true;
  return false;
}

export async function GET() {
  try {
    const data = await withCache(
      CACHE_KEY,
      computeWeeklyTopFunds,
      WEEKLY_TTL_MS
    );
    return NextResponse.json(data, {
      headers: {
        "Cache-Control":
          "public, s-maxage=604800, stale-while-revalidate=86400",
      },
    });
  } catch (err) {
    console.error("[WEEKLY_TOP_FUNDS_FALLBACK]", err);
    return NextResponse.json(staticSnapshot, {
      headers: {
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  }
}

export async function POST(req: NextRequest) {
  if (!isRefreshAuthorized(req)) {
    return NextResponse.json(
      { detail: "Yetkisiz erişim (401)" },
      { status: 401 }
    );
  }
  invalidateCache(CACHE_KEY);
  const fresh = await withCache(
    CACHE_KEY,
    computeWeeklyTopFunds,
    WEEKLY_TTL_MS
  );
  try {
    revalidatePath("/");
  } catch {}
  return NextResponse.json({
    status: "REFRESHED",
    ...fresh,
  });
}
