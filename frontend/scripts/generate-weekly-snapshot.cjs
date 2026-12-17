const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

function resolveDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envPath = path.join(__dirname, "..", ".env.local");
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, "utf8");
    const match = raw.match(/^\s*DATABASE_URL\s*=\s*["']?([^"'\r\n]+)["']?/m);
    if (match?.[1]) return match[1].trim();
  }
  throw new Error(
    "DATABASE_URL ortam degiskeni veya frontend/.env.local icinde DATABASE_URL tanimli olmalidir."
  );
}

function computeRisk(prices) {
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
  const rets = [];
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

async function main() {
  const url = resolveDatabaseUrl()
    .replace("&channel_binding=require", "")
    .replace("?channel_binding=require&", "?");

  const pool = new Pool({
    connectionString: url,
    ssl: { rejectUnauthorized: false },
  });

  try {
    const maxRes = await pool.query(
      "SELECT MAX(date) AS max_d FROM fund_prices;"
    );
    const endDate =
      maxRes.rows[0]?.max_d || new Date().toISOString().slice(0, 10);
    const dEnd = new Date(`${endDate}T00:00:00Z`);
    dEnd.setUTCDate(dEnd.getUTCDate() - 175); // 25 weeks = 175 days
    const startDate = dEnd.toISOString().slice(0, 10);

    const [metaRes, priceRes] = await Promise.all([
      pool.query("SELECT fund_code, fund_title, fund_type FROM funds;"),
      pool.query(
        `SELECT fund_code, date, price::float AS price
         FROM fund_prices
         WHERE date >= $1 AND date <= $2
         ORDER BY date ASC;`,
        [startDate, endDate]
      ),
    ]);

    const metaMap = {};
    for (const r of metaRes.rows) {
      metaMap[r.fund_code] = {
        fund_title: r.fund_title || `${r.fund_code} Yatırım Fonu`,
        fund_type: r.fund_type || "Yatırım Fonu",
      };
    }

    const byFund = {};
    for (const r of priceRes.rows) {
      if (!byFund[r.fund_code]) byFund[r.fund_code] = [];
      byFund[r.fund_code].push({ date: r.date, price: Number(r.price) });
    }

    const summaries = [];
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

    const dateSet = new Set();
    const priceLookup = {};
    const basePrices = {};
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
    const lastPrice = { ...basePrices };
    const dailySeries = sortedDates.map((date) => {
      const normalized = {};
      for (const code of topCodes) {
        if (priceLookup[code][date] !== undefined) {
          lastPrice[code] = priceLookup[code][date];
        }
        const p0 = basePrices[code] || 1;
        normalized[code] = Number(((lastPrice[code] / p0) * 100).toFixed(2));
      }
      return { date, normalized };
    });

    const out = {
      generated_at: new Date().toISOString(),
      window_weeks: 25,
      start_date: sortedDates[0] || startDate,
      end_date: sortedDates[sortedDates.length - 1] || endDate,
      top_funds: topFunds,
      daily_series: dailySeries,
    };

    const outPath = path.join(
      __dirname,
      "..",
      "src",
      "data",
      "topFundsWeeklySnapshot.json"
    );
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n", "utf8");
    console.log(
      `Snapshot written: ${topCodes.join(", ")} (${dailySeries.length} days, ${out.start_date} -> ${out.end_date})`
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
