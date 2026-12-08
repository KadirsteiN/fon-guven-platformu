"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Download,
  Play,
  Search,
  X,
  ArrowUpRight,
} from "lucide-react";
import { API_BASE_URL, apiFetch, formatCurrencyTL, formatNumberTR } from "@/lib/api";
import { loadFundMeta, signedPct, type FundMeta } from "@/lib/marketData";
import SvgLineChart from "@/components/SvgLineChart";
import RealReturnSimulator from "@/components/RealReturnSimulator";
import {
  BehavioralFinanceSimulator,
  ClosetIndexingDetective,
  HistoricalStressTestLab,
  ManagementFeeErosionCard,
  MonthlyReturnsHeatmap,
  StyleDriftRadar,
  UnderwaterDrawdownChart,
  WhaleLiquidityRadar,
} from "@/components/AcademicModules";
import {
  Card,
  DataTag,
  ErrorBox,
  PageHeader,
  PosNeg,
  Skeleton,
  SourceNote,
  Tabs,
  btnPrimary,
  btnSecondary,
} from "@/components/ui";

const PALETTE = [
  "#5b9cff",
  "#2dd4bf",
  "#d97706",
  "#e06c75",
  "#9aa4b2",
  "#16a34a",
  "#0284c7",
  "#ca8a04",
];

const ANALYTICS_TABS = [
  { key: "performance", label: "Performans Analizi" },
  { key: "risk", label: "Risk Analizi" },
  { key: "costs", label: "Maliyet Analizi" },
  { key: "simulation", label: "Simülasyon Merkezi" },
  { key: "advanced", label: "İleri Analiz" },
];

type TabKey = "performance" | "risk" | "costs" | "simulation" | "advanced";

function mapQueryTab(raw: string | null): TabKey {
  const v = (raw || "").trim();
  const up = v.toUpperCase();
  if (v === "performance" || up === "PERF_HEATMAP") return "performance";
  if (v === "risk" || up === "RISK_UNDERWATER") return "risk";
  if (v === "costs") return "costs";
  if (v === "simulation" || up === "BEHAVIORAL" || up === "REAL_RETURN")
    return "simulation";
  if (v === "advanced" || up === "AUDIT_RADAR") return "advanced";
  return "performance";
}

export default function AnalyticsPage() {
  const [availableFunds, setAvailableFunds] = useState<any[]>([
    {
      fund_code: "AFT",
      fund_title: "Ak Portföy Yeni Teknolojiler Yabancı Hisse Senedi Fonu",
      fund_type: "Yabancı Hisse / Teknoloji Fonu",
    },
    {
      fund_code: "MAC",
      fund_title: "Marmara Capital Portföy Hisse Senedi (TL) Fonu",
      fund_type: "Hisse Senedi Yoğun Fon",
    },
    {
      fund_code: "TTA",
      fund_title: "İş Portföy Altın Fonu",
      fund_type: "Kıymetli Madenler / Altın Fonu",
    },
    {
      fund_code: "IPB",
      fund_title: "İstanbul Portföy Birinci Değişken Fon",
      fund_type: "Değişken / Çoklu Varlık Fonu",
    },
    {
      fund_code: "TI1",
      fund_title: "İş Portföy Para Piyasası (TL) Fonu",
      fund_type: "Para Piyasası (TL) Fonu",
    },
  ]);
  const [selectedCodes, setSelectedCodes] = useState<string[]>([
    "AFT",
    "MAC",
    "TTA",
    "TI1",
  ]);
  const [activeCodeForAudit, setActiveCodeForAudit] = useState<string>("AFT");
  const [fundSearchQuery, setFundSearchQuery] = useState("");
  const [startDate, setStartDate] = useState("2026-01-03");
  const [endDate, setEndDate] = useState(
    () => new Date().toISOString().split("T")[0]
  );
  const [data, setData] = useState<any>(null);
  const [metas, setMetas] = useState<Record<string, FundMeta>>({});
  const [loading, setLoading] = useState(true);
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTabState] = useState<TabKey>("performance");

  const setTab = (next: string) => {
    const k = mapQueryTab(next);
    setTabState(k);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", k);
      window.history.replaceState(null, "", url.toString());
    } catch {}
  };

  const runComparison = async (
    codesToRun?: string[],
    customStart?: string,
    customEnd?: string
  ) => {
    const codes = codesToRun || selectedCodes;
    const sDate = customStart || startDate;
    const eDate = customEnd || endDate;
    if (codes.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<any>("/api/analytics/compare", {
        method: "POST",
        body: JSON.stringify({
          fund_codes: codes,
          start_date: sDate,
          end_date: eDate,
        }),
      });
      setData(res);
    } catch (err: any) {
      setError(err.message || "Analiz verileri alınamadı.");
    } finally {
      setLoading(false);
    }
  };

  const applyQuickPeriod = (months: number) => {
    const now = new Date();
    const todayStr = now.toISOString().split("T")[0];
    const past = new Date(now);
    past.setMonth(past.getMonth() - months);
    const pastStr = past.toISOString().split("T")[0];
    setStartDate(pastStr);
    setEndDate(todayStr);
    runComparison(selectedCodes, pastStr, todayStr);
  };

  useEffect(() => {
    apiFetch<any>("/api/funds")
      .then((res) => {
        if (res?.funds?.length > 0) setAvailableFunds(res.funds);
      })
      .catch(() => {});

    const sp = new URLSearchParams(window.location.search);
    setTabState(mapQueryTab(sp.get("tab")));

    const qFunds = sp.get("funds");
    const qFund = sp.get("fund");
    if (qFunds) {
      const parsed = Array.from(
        new Set(
          qFunds
            .split(",")
            .map((s) => s.trim().toUpperCase())
            .filter(Boolean)
        )
      ).slice(0, 8);
      if (parsed.length > 0) {
        setSelectedCodes(parsed);
        setActiveCodeForAudit(parsed[0]);
        runComparison(parsed);
        return;
      }
    } else if (qFund) {
      const c = qFund.trim().toUpperCase();
      const nextCodes = Array.from(new Set([c, "AFT", "MAC", "TI1"]));
      setSelectedCodes(nextCodes);
      setActiveCodeForAudit(c);
      runComparison(nextCodes);
      return;
    }

    runComparison();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedCodes.includes(activeCodeForAudit) && selectedCodes.length > 0) {
      setActiveCodeForAudit(selectedCodes[0]);
    }
    let alive = true;
    Promise.all(selectedCodes.map((c) => loadFundMeta(c))).then((res) => {
      if (!alive) return;
      setMetas((prev) => {
        const next = { ...prev };
        selectedCodes.forEach((c, i) => (next[c] = res[i]));
        return next;
      });
    });
    return () => {
      alive = false;
    };
  }, [selectedCodes, activeCodeForAudit]);

  const toggleFund = (code: string) => {
    const next = selectedCodes.includes(code)
      ? selectedCodes.length > 1
        ? selectedCodes.filter((c) => c !== code)
        : selectedCodes
      : [...selectedCodes, code];
    setSelectedCodes(next);
  };

  const handleDownloadExcel = async () => {
    if (selectedCodes.length === 0) return;
    setDownloadingExcel(true);
    setError(null);
    try {
      const resp = await fetch(`${API_BASE_URL}/api/analytics/export-xlsx`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fund_codes: selectedCodes,
          start_date: startDate,
          end_date: endDate,
        }),
      });
      if (!resp.ok) {
        const errBody = await resp.json().catch(() => null);
        throw new Error(
          errBody?.detail || `Dışa aktarma hatası: HTTP ${resp.status}`
        );
      }
      const blob = await resp.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const actStart = data?.actual_start_date || startDate;
      const actEnd = data?.actual_end_date || endDate;
      a.download = `fon_analizi_${actStart}_${actEnd}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err.message || "Tablo indirilemedi.");
    } finally {
      setDownloadingExcel(false);
    }
  };

  const filteredFunds = useMemo(() => {
    const q = fundSearchQuery.trim().toLocaleLowerCase("tr-TR");
    if (!q) return availableFunds.slice(0, 18);
    return availableFunds.filter(
      (f: any) =>
        (f.fund_code || "").toLocaleLowerCase("tr-TR").includes(q) ||
        (f.fund_title || "").toLocaleLowerCase("tr-TR").includes(q) ||
        (f.fund_type || "").toLocaleLowerCase("tr-TR").includes(q)
    );
  }, [availableFunds, fundSearchQuery]);

  const summaries: any[] = data?.funds_summary || [];
  const dailySeries: any[] = data?.daily_series || [];

  const chartData = useMemo(
    () =>
      dailySeries.map((pt: any) => ({
        date: pt.date,
        ...pt.normalized,
      })),
    [dailySeries]
  );

  const chartSeries = selectedCodes.map((code, idx) => ({
    key: code,
    label: code,
    color: PALETTE[idx % PALETTE.length],
  }));

  const rangeStr = data
    ? `${data.actual_start_date} → ${data.actual_end_date} (${data.common_trading_days_count} işlem günü)`
    : `${startDate} → ${endDate}`;

  // Risk / Getiri dağılım koordinatları (X: yıllık volatilite, Y: dönem getirisi)
  const scatterPoints = useMemo(() => {
    if (summaries.length === 0) return null;
    const vols = summaries.map((s) => Number(s.annualized_volatility_pct || 0));
    const rets = summaries.map((s) => Number(s.return_pct || 0));
    const minX = Math.max(0, Math.min(...vols) - 2);
    const maxX = Math.max(...vols, minX + 5) + 2;
    const minY = Math.min(0, ...rets) - 3;
    const maxY = Math.max(...rets, minY + 10) + 3;
    return { summaries, minX, maxX, minY, maxY };
  }, [summaries]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fon Analizi"
        description="Seçtiğiniz TEFAS fonlarını aynı tarih aralığında performans, risk, maliyet, simülasyon ve ileri strateji ölçütleriyle karşılaştırın."
        right={
          <button
            type="button"
            onClick={handleDownloadExcel}
            disabled={downloadingExcel || loading}
            className={`${btnSecondary} !h-9 !text-xs`}
          >
            <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
            {downloadingExcel ? "Hazırlanıyor" : "Veriyi indir (CSV)"}
          </button>
        }
      />

      {error && <ErrorBox message={error} onRetry={() => runComparison()} />}

      {/* Ortak Kontrol Paneli: Fon seçimi + Tarih aralığı */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-[#737373] dark:text-[#7b8696] mr-1">
              Seçili fonlar ({selectedCodes.length}):
            </span>
            {selectedCodes.map((code, idx) => (
              <span
                key={code}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-mono bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.08] dark:border-white/[0.1]"
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                />
                <Link href={`/funds/${code}`} className="hover:underline">
                  {code}
                </Link>
                {selectedCodes.length > 1 && (
                  <button
                    type="button"
                    onClick={() => toggleFund(code)}
                    aria-label={`${code} fonunu çıkar`}
                    className="text-[#737373] hover:text-[#b42318] dark:hover:text-[#f0706a]"
                  >
                    <X className="w-3 h-3" strokeWidth={1.5} />
                  </button>
                )}
              </span>
            ))}
          </div>

          <div className="relative w-full lg:w-72">
            <Search
              className="w-4 h-4 text-[#737373] absolute left-3 top-2.5"
              strokeWidth={1.5}
            />
            <input
              type="text"
              value={fundSearchQuery}
              onChange={(e) => setFundSearchQuery(e.target.value)}
              placeholder="Fon ekle (kod veya ad)"
              className="w-full h-9 pl-9 pr-8 text-xs rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-[#171717] dark:text-[#e8ebf0] focus:outline-none focus:border-[#1d4ed8] dark:focus:border-[#5b9cff]"
            />
            {fundSearchQuery && (
              <button
                type="button"
                onClick={() => setFundSearchQuery("")}
                className="absolute right-2.5 top-2.5 text-[#737373]"
                aria-label="Aramayı temizle"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            )}
          </div>
        </div>

        {/* Hızlı fon ekleme çipleri */}
        <div
          data-lenis-prevent
          className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pt-1"
        >
          {filteredFunds.map((f: any) => {
            const on = selectedCodes.includes(f.fund_code);
            return (
              <button
                key={f.fund_code}
                type="button"
                onClick={() => toggleFund(f.fund_code)}
                title={f.fund_title}
                className={`h-7 px-2.5 rounded-md text-xs font-mono transition-colors border ${
                  on
                    ? "bg-[#171717] text-white border-[#171717] dark:bg-[#e8ebf0] dark:text-[#0b1018] dark:border-[#e8ebf0]"
                    : "bg-transparent border-black/[0.08] dark:border-white/[0.08] text-[#525252] dark:text-[#9aa4b2] hover:border-black/[0.2] dark:hover:border-white/[0.2]"
                }`}
              >
                {f.fund_code}
              </button>
            );
          })}
        </div>

        {/* Tarih aralığı ve çalıştır */}
        <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 text-[#525252] dark:text-[#9aa4b2]">
              <span>Başlangıç</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-8 px-2.5 rounded-md border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] font-mono text-[#171717] dark:text-[#e8ebf0]"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[#525252] dark:text-[#9aa4b2]">
              <span>Bitiş</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-8 px-2.5 rounded-md border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] font-mono text-[#171717] dark:text-[#e8ebf0]"
              />
            </label>
            <div className="inline-flex rounded-md border border-black/[0.08] dark:border-white/[0.08] p-0.5">
              {[
                { m: 1, l: "1A" },
                { m: 3, l: "3A" },
                { m: 6, l: "6A" },
                { m: 12, l: "1Y" },
              ].map((p) => (
                <button
                  key={p.l}
                  type="button"
                  onClick={() => applyQuickPeriod(p.m)}
                  className="h-7 px-2 text-xs font-mono text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0] rounded"
                >
                  {p.l}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => runComparison()}
            disabled={loading}
            className={`${btnPrimary} !h-9 !text-xs`}
          >
            <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
            {loading ? "Hesaplanıyor" : "Analizi güncelle"}
          </button>
        </div>

        {data?.date_warning && (
          <div className="rounded-lg border border-[#d97706]/30 bg-[#d97706]/[0.05] px-3.5 py-2.5 text-xs text-[#525252] dark:text-[#9aa4b2] flex items-start gap-2">
            <AlertTriangle
              className="w-4 h-4 text-[#d97706] shrink-0 mt-0.5"
              strokeWidth={1.5}
            />
            <span>{data.date_warning}</span>
          </div>
        )}
      </Card>

      {/* 5 Net Sekme */}
      <Tabs
        tabs={ANALYTICS_TABS}
        active={tab}
        onChange={setTab}
        ariaLabel="Fon analizi bölümleri"
      />

      {/* A. PERFORMANS ANALİZİ */}
      {tab === "performance" && (
        <div className="space-y-6">
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0]">
                  100 bazlı çoklu fon performans karşılaştırması
                </h3>
                <p className="text-xs text-[#737373] dark:text-[#7b8696] mt-0.5">
                  Başlangıç işlem gününde her fona yatırılan 100 birimin dönem sonundaki karşılığı
                </p>
              </div>
              <DataTag kind="calc" />
            </div>

            {loading && chartData.length === 0 ? (
              <Skeleton className="h-72" />
            ) : (
              <div className="[&_svg]:w-full">
                <SvgLineChart
                  data={chartData}
                  xKey="date"
                  height={310}
                  series={chartSeries}
                  referenceLineValue={100}
                  referenceLineLabel="Baz 100"
                />
              </div>
            )}

            <SourceNote
              source="TEFAS (Neon PostgreSQL)"
              range={rangeStr}
              method="Endeks_t = (Fiyat_t / Fiyat_0) × 100 · brüt birim pay fiyatı"
            />
          </Card>

          {/* Performans ve kaynak fiyat tablosu */}
          <Card className="overflow-hidden">
            <div className="px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                Dönem başı/sonu fiyatları ve hesaplanan getiri tablosu
              </h3>
              <div className="flex items-center gap-2">
                <DataTag kind="source" />
                <DataTag kind="calc" />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[760px]">
                <thead>
                  <tr className="text-xs text-[#737373] dark:text-[#7b8696] border-b border-black/[0.08] dark:border-white/[0.08] bg-[#f6f6f3]/60 dark:bg-white/[0.02]">
                    <th className="py-3 px-4 text-left font-normal">Fon</th>
                    <th className="py-3 px-3 text-right font-normal">
                      Başlangıç fiyatı (Kaynak)
                    </th>
                    <th className="py-3 px-3 text-right font-normal">
                      Son fiyat (Kaynak)
                    </th>
                    <th className="py-3 px-3 text-right font-normal">
                      Baz 100 sonu (Hesaplanan)
                    </th>
                    <th className="py-3 px-4 text-right font-normal">
                      Dönem getirisi (Hesaplanan)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                  {summaries.map((s: any) => (
                    <tr
                      key={s.fund_code}
                      className="hover:bg-black/[0.025] dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <td className="py-3 px-4">
                        <Link
                          href={`/funds/${s.fund_code}`}
                          className="font-mono font-medium text-[#171717] dark:text-[#e8ebf0] hover:underline"
                        >
                          {s.fund_code}
                        </Link>
                        <div className="text-xs text-[#737373] dark:text-[#7b8696] truncate max-w-[260px]">
                          {s.fund_title}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                        {Number(s.start_price).toFixed(6).replace(".", ",")} TL
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                        {Number(s.end_price).toFixed(6).replace(".", ",")} TL
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                        {formatNumberTR(s.normalized_base_100_end, 2)}
                      </td>
                      <td className="py-3 px-4 text-right font-medium">
                        <PosNeg value={s.return_pct}>
                          {signedPct(s.return_pct)}
                        </PosNeg>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <RealReturnSimulator
            fundCodes={selectedCodes}
            startDate={data?.actual_start_date || startDate}
            endDate={data?.actual_end_date || endDate}
            fundsSummary={summaries}
            dailySeries={dailySeries}
            defaultOpen={true}
          />

          <MonthlyReturnsHeatmap
            fundCodes={selectedCodes}
            fundsSummary={summaries}
          />
        </div>
      )}

      {/* B. RİSK ANALİZİ */}
      {tab === "risk" && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-6">
            {/* SVG Risk / Getiri Görünümü */}
            <Card className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0]">
                    Risk ve getiri konumu
                  </h3>
                  <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                    Yatay eksen yıllıklandırılmış volatilite (%), dikey eksen dönem getirisi (%)
                  </p>
                </div>
                <DataTag kind="calc" />
              </div>

              {scatterPoints ? (
                <svg
                  viewBox="0 0 560 260"
                  className="w-full h-auto"
                  role="img"
                  aria-label="Fonların risk ve getiri dağılımı"
                >
                  {/* Eksen çizgileri */}
                  <line
                    x1="54"
                    y1="20"
                    x2="54"
                    y2="222"
                    stroke="currentColor"
                    strokeOpacity="0.16"
                  />
                  <line
                    x1="54"
                    y1="222"
                    x2="536"
                    y2="222"
                    stroke="currentColor"
                    strokeOpacity="0.16"
                  />
                  <text
                    x="295"
                    y="250"
                    textAnchor="middle"
                    className="fill-[#737373] dark:fill-[#7b8696] text-[11px] font-mono"
                  >
                    Yıllıklandırılmış volatilite (%)
                  </text>
                  <text
                    x="16"
                    y="122"
                    textAnchor="middle"
                    transform="rotate(-90 16 122)"
                    className="fill-[#737373] dark:fill-[#7b8696] text-[11px] font-mono"
                  >
                    Getiri (%)
                  </text>

                  {scatterPoints.summaries.map((s: any, idx: number) => {
                    const vx = Number(s.annualized_volatility_pct || 0);
                    const ry = Number(s.return_pct || 0);
                    const px =
                      54 +
                      ((vx - scatterPoints.minX) /
                        Math.max(1e-6, scatterPoints.maxX - scatterPoints.minX)) *
                        472;
                    const py =
                      222 -
                      ((ry - scatterPoints.minY) /
                        Math.max(1e-6, scatterPoints.maxY - scatterPoints.minY)) *
                        196;
                    const col = PALETTE[idx % PALETTE.length];
                    return (
                      <g key={s.fund_code}>
                        <circle cx={px} cy={py} r="6" fill={col} />
                        <text
                          x={px + 9}
                          y={py + 4}
                          className="fill-[#171717] dark:fill-[#e8ebf0] text-[11px] font-mono font-medium"
                        >
                          {s.fund_code}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              ) : (
                <Skeleton className="h-60" />
              )}

              <SourceNote
                source="TEFAS günlük fiyat serisi"
                range={rangeStr}
                method="σ_yıllık = σ_günlük × √252"
              />
            </Card>

            {/* Tarihsel risk metrikleri tablosu */}
            <Card className="overflow-hidden flex flex-col justify-between">
              <div>
                <div className="px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between">
                  <h3 className="text-sm font-medium">Tarihsel risk ölçümleri</h3>
                  <DataTag kind="calc" />
                </div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-[#737373] dark:text-[#7b8696] border-b border-black/[0.08] dark:border-white/[0.08]">
                      <th className="py-2.5 px-4 text-left font-normal">Fon</th>
                      <th className="py-2.5 px-3 text-right font-normal">Azami düşüş</th>
                      <th className="py-2.5 px-3 text-right font-normal">Yıllık vol.</th>
                      <th className="py-2.5 px-4 text-right font-normal">SPK risk</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                    {summaries.map((s: any) => (
                      <tr key={s.fund_code}>
                        <td className="py-2.5 px-4 font-mono font-medium">
                          <Link
                            href={`/funds/${s.fund_code}?tab=risk`}
                            className="hover:underline"
                          >
                            {s.fund_code}
                          </Link>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-[#b42318] dark:text-[#f0706a]">
                          −%{formatNumberTR(Math.abs(s.max_drawdown_pct), 2)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums">
                          %{formatNumberTR(s.annualized_volatility_pct, 2)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-[#737373] dark:text-[#7b8696]">
                          {metas[s.fund_code]?.risk
                            ? `${metas[s.fund_code].risk} / 7`
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="p-4 border-t border-black/[0.06] dark:border-white/[0.06] text-xs text-[#737373] dark:text-[#7b8696]">
                SPK 1–7 risk değeri kaynak beyanıdır; azami düşüş ve volatilite seçili dönemdeki fiyat serisinden hesaplanır.
              </div>
            </Card>
          </div>

          <UnderwaterDrawdownChart
            fundCodes={selectedCodes}
            dailySeries={dailySeries}
          />
        </div>
      )}

      {/* C. MALİYET ANALİZİ */}
      {tab === "costs" && (
        <div className="space-y-6">
          <Card className="overflow-hidden">
            <div className="px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0]">
                  Seçili fonların yönetim ücreti ve uzun vadeli maliyet karşılaştırması
                </h3>
                <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                  100.000 TL başlangıç tutarı ve yıllık %25 eşit brüt büyüme varsayımıyla 10 yıllık saf ücret etkisi
                </p>
              </div>
              <div className="flex items-center gap-2">
                <DataTag kind="source" />
                <DataTag kind="calc" />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[720px]">
                <thead>
                  <tr className="text-xs text-[#737373] dark:text-[#7b8696] border-b border-black/[0.08] dark:border-white/[0.08] bg-[#f6f6f3]/60 dark:bg-white/[0.02]">
                    <th className="py-3 px-4 text-left font-normal">Fon</th>
                    <th className="py-3 px-3 text-right font-normal">
                      Yıllık yönetim ücr. (Kaynak)
                    </th>
                    <th className="py-3 px-3 text-right font-normal">
                      10 yıl sonunda net birikim (Hesaplanan)
                    </th>
                    <th className="py-3 px-4 text-right font-normal">
                      10 yıllık bileşik ücret etkisi (Hesaplanan)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                  {selectedCodes.map((c) => {
                    const fee = metas[c]?.feePct ?? 1.95;
                    const noFee = 100000 * Math.pow(1.25, 10);
                    const withFee = 100000 * Math.pow(1.25 - fee / 100, 10);
                    const erosion = noFee - withFee;
                    return (
                      <tr key={c}>
                        <td className="py-3 px-4 font-mono font-medium">
                          <Link
                            href={`/funds/${c}?tab=costs`}
                            className="hover:underline"
                          >
                            {c}
                          </Link>
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                          %{formatNumberTR(fee, 2)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                          {formatCurrencyTL(withFee)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-[#b42318] dark:text-[#f0706a]">
                          −{formatCurrencyTL(erosion)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-3 border-t border-black/[0.06] dark:border-white/[0.06]">
              <SourceNote
                source="KAP Yatırımcı Bilgi Formu / Fon Şeffaflık Kaydı"
                method="Bileşik etki = Anapara × [(1 + r)^10 − (1 + r − ücret)^10]"
              />
            </div>
          </Card>

          <ManagementFeeErosionCard
            fundCodes={selectedCodes}
            fundsSummary={summaries}
          />
        </div>
      )}

      {/* D. SİMÜLASYON MERKEZİ */}
      {tab === "simulation" && (
        <div className="space-y-6">
          <SourceNote
            source="TEFAS tarihsel fiyat serisi + TÜFE / kıstas katsayıları"
            range={rangeStr}
            method="Senaryo ve davranışsal simülasyonlar geçmiş seriler üzerinde varsayımsal hesaplama yapar"
          />

          <HistoricalStressTestLab fundCodes={selectedCodes} />

          <BehavioralFinanceSimulator
            fundCodes={selectedCodes}
            dailySeries={dailySeries}
          />

          <RealReturnSimulator
            fundCodes={selectedCodes}
            startDate={data?.actual_start_date || startDate}
            endDate={data?.actual_end_date || endDate}
            fundsSummary={summaries}
            dailySeries={dailySeries}
            defaultOpen={true}
          />

          <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                Kişisel birikim hedefi ve bütçe şok senaryoları
              </div>
              <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                250.000 TL hedef projeksiyonu, gelir/gider değişimi ve acil durum rezervi stres testini kişisel araçlarda çalıştırın.
              </p>
            </div>
            <Link href="/scenarios" className={`${btnSecondary} !h-9 !text-xs shrink-0`}>
              Finansal Senaryolar
              <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.5} />
            </Link>
          </Card>
        </div>
      )}

      {/* E. İLERİ ANALİZ */}
      {tab === "advanced" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SourceNote
              source="TEFAS & KAP portföy dağılım profili"
              range={rangeStr}
              method="CAPM regresyonu (R², Jensen α) ve izahname hedef dağılım sapması"
            />
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-[#737373] dark:text-[#7b8696]">
                Strateji sapma fonu:
              </span>
              {selectedCodes.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setActiveCodeForAudit(c)}
                  className={`h-7 px-2.5 rounded-md text-xs font-mono transition-colors ${
                    activeCodeForAudit === c
                      ? "bg-[#171717] text-white dark:bg-[#e8ebf0] dark:text-[#0b1018]"
                      : "bg-[#eeeeea] dark:bg-[#151e2c] text-[#525252] dark:text-[#9aa4b2]"
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <ClosetIndexingDetective
            fundCodes={selectedCodes}
            fundsSummary={summaries}
          />

          <StyleDriftRadar fundCode={activeCodeForAudit} />

          <WhaleLiquidityRadar
            fundCodes={selectedCodes}
            fundsSummary={summaries}
          />
        </div>
      )}
    </div>
  );
}
