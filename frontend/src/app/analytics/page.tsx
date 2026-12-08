"use client";

import React, { useEffect, useState } from "react";
import {
  LineChart,
  AlertTriangle,
  Play,
  CheckSquare,
  Search,
  X,
  Download,
  FileSpreadsheet,
} from "lucide-react";
import { API_BASE_URL, apiFetch, formatNumberTR } from "@/lib/api";
import SvgLineChart from "@/components/SvgLineChart";
import RealReturnSimulator from "@/components/RealReturnSimulator";
import {
  AcademicPdfReportButton,
  BehavioralFinanceSimulator,
  ClosetIndexingDetective,
  HistoricalStressTestLab,
  ManagementFeeErosionCard,
  MonthlyReturnsHeatmap,
  StyleDriftRadar,
  UnderwaterDrawdownChart,
  WhaleLiquidityRadar,
} from "@/components/AcademicModules";

const PALETTE = [
  "#2563eb",
  "#dc2626",
  "#d97706",
  "#7c3aed",
  "#059669",
  "#db2777",
  "#0891b2",
  "#4f46e5",
  "#ca8a04",
  "#16a34a",
  "#9333ea",
  "#e11d48",
];

export default function AnalyticsPage() {
  const [availableFunds, setAvailableFunds] = useState<any[]>([
    {
      fund_code: "AFT",
      fund_title: "Ak Portföy Yeni Teknolojiler Yabancı Hisse Senedi Fonu",
      fund_type: "Yabancı Hisse / Teknoloji Fonu",
    },
    {
      fund_code: "MAC",
      fund_title: "Marmara Capital Portföy Hisse Senedi (TL) Fonu (Hisse Yoğun)",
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
    "IPB",
    "TI1",
  ]);
  const [fundSearchQuery, setFundSearchQuery] = useState("");
  const [startDate, setStartDate] = useState("2026-01-03");
  const [endDate, setEndDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeLabTab, setActiveLabTab] = useState<
    "PERF_HEATMAP" | "REAL_RETURN" | "RISK_UNDERWATER" | "BEHAVIORAL" | "AUDIT_RADAR"
  >("PERF_HEATMAP");

  const runComparison = async (codesToRun?: string[], customStart?: string, customEnd?: string) => {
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
      setError(err.message);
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
    apiFetch<any>("/api/funds").then((res) => {
      if (res?.funds?.length > 0) {
        setAvailableFunds(res.funds);
      }
    });
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const qTab = (sp.get("tab") || "").trim().toUpperCase();
      if (
        qTab === "PERF_HEATMAP" ||
        qTab === "REAL_RETURN" ||
        qTab === "RISK_UNDERWATER" ||
        qTab === "BEHAVIORAL" ||
        qTab === "AUDIT_RADAR"
      ) {
        setActiveLabTab(qTab as any);
      }
      const qFund = (sp.get("fund") || "").trim().toUpperCase();
      if (qFund) {
        const nextCodes = Array.from(new Set([qFund, "AFT", "MAC", "TTA", "TI1"]));
        setSelectedCodes(nextCodes);
        runComparison(nextCodes);
        return;
      }
    }
    runComparison();
  }, []);

  const toggleFund = (code: string) => {
    if (selectedCodes.includes(code)) {
      if (selectedCodes.length > 1) {
        setSelectedCodes(selectedCodes.filter((c) => c !== code));
      }
    } else {
      setSelectedCodes([...selectedCodes, code]);
    }
  };

  // GÖREV 3: Analizi Excel (.xlsx) Olarak İndirme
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
          errBody?.detail || `Excel indirme hatası: HTTP ${resp.status}`
        );
      }
      const blob = await resp.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const actStart = data?.actual_start_date || startDate;
      const actEnd = data?.actual_end_date || endDate;
      a.download = `fon_performans_analizi_${actStart}_${actEnd}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err.message || "Excel dosyası indirilemedi.");
    } finally {
      setDownloadingExcel(false);
    }
  };

  const filteredFunds = availableFunds.filter((f: any) => {
    const q = fundSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (f.fund_code || "").toLowerCase().includes(q) ||
      (f.fund_title || "").toLowerCase().includes(q) ||
      (f.fund_type || "").toLowerCase().includes(q)
    );
  });

  const chartData =
    data?.daily_series?.map((pt: any) => ({
      date: pt.date,
      ...pt.normalized,
    })) || [];

  const chartSeries = selectedCodes.map((code, idx) => ({
    key: code,
    label: code,
    color: PALETTE[idx % PALETTE.length],
  }));

  return (
    <div className="space-y-6">
      {/* Başlık ve Kompakt Filtre Paneli */}
      <div className="p-5 sm:p-6 rounded-xl bg-white dark:bg-[#191a1e] border border-black/[0.08] dark:border-white/[0.08] space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[#737373] dark:text-[#85858b]">
              <LineChart className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#3b82f6]" strokeWidth={1.5} />
              <span>Fon performans analizi · 100 bazlı normalizasyon · {availableFunds.length} fon</span>
            </div>
            <h2 className="text-xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#ededed]">
              Çoklu fon karşılaştırma ve performans / risk analizi
            </h2>
            <p className="text-xs sm:text-sm text-[#525252] dark:text-[#a1a1a6]">
              Farklı birim pay fiyatlarına sahip fonları adil kıyaslamak için başlangıç işlem günü{" "}
              <span className="font-mono tabular-nums font-medium text-[#171717] dark:text-[#ededed]">100,00 TL</span>{" "}
              kabul edilerek normalize edilir.
            </p>
          </div>
        </div>

        {/* Dinamik Fon Arama Çubuğu ve Seçim Alanı */}
        <div className="space-y-3 pt-4 border-t border-black/[0.06] dark:border-white/[0.06]">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <label className="text-xs font-medium text-[#171717] dark:text-[#ededed] block">
                Karşılaştırılacak TEFAS fonları ({selectedCodes.length} seçili / {availableFunds.length} mevcut)
              </label>
              <span className="text-xs text-[#737373] dark:text-[#85858b]">
                Fon kodu (AFT, TTA) veya kategori (Altın, Teknoloji) yazarak filtreleyin
              </span>
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-[#737373] dark:text-[#85858b] absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
              <input
                type="text"
                value={fundSearchQuery}
                onChange={(e) => setFundSearchQuery(e.target.value)}
                placeholder="Fon kodu veya kategori ara"
                className="w-full h-9 pl-9 pr-8 text-xs rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#fafafa] dark:bg-[#121316] text-[#171717] dark:text-[#ededed] placeholder:text-[#737373] dark:placeholder:text-[#85858b] focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]/30"
              />
              {fundSearchQuery && (
                <button
                  type="button"
                  onClick={() => setFundSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#737373] hover:text-[#171717] dark:hover:text-[#ededed]"
                  title="Aramayı Temizle"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              )}
            </div>
          </div>

          {/* Seçili Fonlar Şeridi */}
          <div className="flex flex-wrap items-center gap-1.5 p-2.5 rounded-lg bg-[#fafafa] dark:bg-[#121316] border border-black/[0.06] dark:border-white/[0.06]">
            <span className="text-xs font-mono text-[#737373] dark:text-[#85858b] mr-1">
              Seçili ({selectedCodes.length}):
            </span>
            {selectedCodes.map((code, idx) => {
              const fObj = availableFunds.find((x) => x.fund_code === code);
              return (
                <span
                  key={code}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono font-medium bg-white dark:bg-[#191a1e] text-[#171717] dark:text-[#ededed] border border-black/[0.08] dark:border-white/[0.1]"
                  title={fObj?.fund_title || code}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                  />
                  <span>{code}</span>
                  {selectedCodes.length > 1 && (
                    <button
                      type="button"
                      onClick={() => toggleFund(code)}
                      className="text-[#737373] hover:text-[#171717] dark:hover:text-[#ededed] ml-0.5"
                      title={`${code} fonunu seçimden çıkar`}
                    >
                      <X className="w-3 h-3" strokeWidth={1.5} />
                    </button>
                  )}
                </span>
              );
            })}
          </div>

          {/* Filtrelenmiş Fon Seçim Listesi */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto p-0.5">
            {filteredFunds.length === 0 ? (
              <div className="col-span-full py-4 text-center text-xs text-[#737373] dark:text-[#85858b]">
                &ldquo;{fundSearchQuery}&rdquo; aramasına uygun TEFAS fonu bulunamadı.
              </div>
            ) : (
              filteredFunds.map((f: any) => {
                const code = f.fund_code;
                const active = selectedCodes.includes(code);
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => toggleFund(code)}
                    className={`p-2.5 rounded-lg text-left border transition-colors flex items-start justify-between gap-2 ${
                      active
                        ? "bg-[#1d4ed8]/[0.07] dark:bg-[#3b82f6]/[0.14] text-[#171717] dark:text-[#ededed] border-[#1d4ed8] dark:border-[#3b82f6]"
                        : "bg-[#fafafa] dark:bg-[#121316] border-black/[0.08] dark:border-white/[0.08] text-[#525252] dark:text-[#a1a1a6] hover:border-black/20 dark:hover:border-white/20"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <CheckSquare
                          className={`w-3.5 h-3.5 shrink-0 ${
                            active ? "text-[#1d4ed8] dark:text-[#3b82f6]" : "text-[#737373] dark:text-[#85858b]"
                          }`}
                          strokeWidth={1.5}
                        />
                        <span className="font-mono font-medium text-xs text-[#171717] dark:text-[#ededed]">
                          {code}
                        </span>
                        <span className="text-[11px] text-[#737373] dark:text-[#85858b] truncate">
                          · {f.fund_type || "Yatırım Fonu"}
                        </span>
                      </div>
                      <div className="text-[11px] truncate mt-0.5 text-[#737373] dark:text-[#85858b]">
                        {f.fund_title || code}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Tarih Seçimi, Hızlı Dönem Butonları ve Analizi Çalıştır */}
        <div className="space-y-3 pt-4 border-t border-black/[0.06] dark:border-white/[0.06]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#525252] dark:text-[#a1a1a6]">
              Hızlı dönem seçimi
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { label: "1 ay", months: 1 },
                { label: "3 ay", months: 3 },
                { label: "6 ay", months: 6 },
                { label: "1 yıl", months: 12 },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => applyQuickPeriod(p.months)}
                  className="h-8 px-3 rounded-lg bg-[#f4f4f5] hover:bg-[#171717] hover:text-white dark:bg-[#232428] dark:hover:bg-[#ededed] dark:hover:text-[#121316] text-xs font-medium text-[#525252] dark:text-[#a1a1a6] transition-colors"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-4">
              <label className="text-xs font-medium text-[#525252] dark:text-[#a1a1a6] block mb-1.5">
                Başlangıç tarihi
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#fafafa] dark:bg-[#121316] text-[#171717] dark:text-[#ededed]"
              />
            </div>
            <div className="md:col-span-4">
              <label className="text-xs font-medium text-[#525252] dark:text-[#a1a1a6] block mb-1.5">
                Bitiş tarihi
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#fafafa] dark:bg-[#121316] text-[#171717] dark:text-[#ededed]"
              />
            </div>
            <div className="md:col-span-4 flex items-end gap-2">
              <button
                onClick={() => runComparison()}
                disabled={loading}
                className="w-full h-9 px-4 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white font-medium text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>{loading ? "Hesaplanıyor" : "Analizi çalıştır"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 text-xs text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}

      {data && (
        <>
          {/* Tatil Günü Çözümleyici Uyarısı */}
          {data.date_warning && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <div>
                <strong>Tatil ve İşlem Günü Çözümleyici:</strong>{" "}
                {data.date_warning} (Gerçekleşen Ortak İşlem Günü Aralığı:{" "}
                <strong>
                  {data.actual_start_date} &rarr; {data.actual_end_date}
                </strong>{" "}
                • {data.common_trading_days_count} İşlem Günü)
              </div>
            </div>
          )}

          {/* 100 Bazlı Normalize Grafik ve Sağ Üst Excel İndirme Butonu */}
          <div className="p-5 sm:p-6 rounded-xl bg-white dark:bg-[#191a1e] border border-black/[0.08] dark:border-white/[0.08] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-medium text-[#171717] dark:text-[#ededed]">
                  100 bazlı normalize performans zaman serisi
                </h3>
                <p className="text-xs text-[#737373] dark:text-[#85858b] mt-0.5">
                  Grafik üzerinde gezinerek her işlem günündeki 100 bazlı endeks değerini inceleyin
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-mono tabular-nums px-2.5 py-1.5 rounded-md bg-[#f4f4f5] dark:bg-[#232428] text-[#525252] dark:text-[#a1a1a6] border border-black/[0.06] dark:border-white/[0.06]">
                  {data.source} · {data.common_trading_days_count} gün
                </span>
                <AcademicPdfReportButton
                  fundCode={selectedCodes[0] || "AFT"}
                  fundTitle={data.funds_summary?.[0]?.fund_title}
                  fundType={data.funds_summary?.[0]?.fund_type}
                  periodReturnPct={data.funds_summary?.[0]?.return_pct}
                />
                <button
                  type="button"
                  onClick={handleDownloadExcel}
                  disabled={downloadingExcel}
                  className="h-8 px-3 rounded-lg bg-[#171717] dark:bg-[#ededed] hover:opacity-90 text-white dark:text-[#121316] text-xs font-medium inline-flex items-center gap-1.5 transition-opacity"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>
                    {downloadingExcel ? "Hazırlanıyor" : "Excel indir (.xlsx)"}
                  </span>
                </button>
              </div>
            </div>

            <SvgLineChart
              data={chartData}
              xKey="date"
              series={chartSeries}
              referenceLineValue={100}
              referenceLineLabel="Başlangıç bazı (100,0)"
            />

            {/* Yasal Koruma Notu */}
            <div className="p-3 rounded-lg bg-[#fafafa] dark:bg-[#121316] border border-black/[0.06] dark:border-white/[0.06] flex items-center gap-2.5 text-xs text-[#525252] dark:text-[#a1a1a6]">
              <AlertTriangle className="w-4 h-4 text-[#d97706] shrink-0" strokeWidth={1.5} />
              <span>
                Bu analiz geçmiş TEFAS brüt fiyatları üzerinden hesaplanmıştır. Geçmiş getiri geleceğin garantisi değildir; yatırım tavsiyesi değildir (YTD).
              </span>
            </div>
          </div>

          {/* 5 SEKMELİ KOMPAKT ANALİZ LABORATUVARI */}
          <div className="p-1.5 rounded-xl bg-white dark:bg-[#191a1e] border border-black/[0.08] dark:border-white/[0.08]">
            <div className="flex flex-wrap items-center gap-1">
              {[
                {
                  id: "PERF_HEATMAP",
                  label: "Performans ve ısı haritası",
                },
                {
                  id: "REAL_RETURN",
                  label: "Reel getiri ve benchmark",
                },
                {
                  id: "RISK_UNDERWATER",
                  label: "Risk, stres testi ve underwater",
                },
                {
                  id: "BEHAVIORAL",
                  label: "Davranışsal finans (Panik vs. DCA)",
                },
                {
                  id: "AUDIT_RADAR",
                  label: "Kurumsal denetim (Likidite ve R²)",
                },
              ].map((t) => {
                const isActive = activeLabTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveLabTab(t.id as any)}
                    className={`flex-1 min-w-[180px] h-9 px-3 rounded-lg text-xs font-medium transition-colors text-center ${
                      isActive
                        ? "bg-[#171717] dark:bg-[#ededed] text-white dark:text-[#121316]"
                        : "text-[#525252] dark:text-[#a1a1a6] hover:bg-[#f4f4f5] dark:hover:bg-[#232428] hover:text-[#171717] dark:hover:text-[#ededed]"
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* SEKME 1: Performans & Aylık Isı Haritası */}
          {activeLabTab === "PERF_HEATMAP" && (
            <div className="space-y-4">
              {/* Performans ve Risk Tablosu */}
              <div className="p-5 sm:p-6 rounded-xl bg-white dark:bg-[#191a1e] border border-black/[0.08] dark:border-white/[0.08] space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h3 className="text-base font-medium text-[#171717] dark:text-[#ededed]">
                    Performans, Max Drawdown ve volatilite tablosu
                  </h3>
                  <button
                    type="button"
                    onClick={handleDownloadExcel}
                    disabled={downloadingExcel}
                    className="text-xs font-medium text-[#1d4ed8] dark:text-[#3b82f6] hover:underline inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Özet tablo ve günlük seriyi indir (.xlsx)</span>
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-black/[0.08] dark:border-white/[0.08] text-xs text-[#737373] dark:text-[#85858b]">
                        <th className="py-2.5 pr-4 font-medium">Fon</th>
                        <th className="py-2.5 px-4 font-medium">Fon ünvanı ve kategori</th>
                        <th className="py-2.5 px-4 font-medium text-right">
                          Başlangıç ({data.actual_start_date})
                        </th>
                        <th className="py-2.5 px-4 font-medium text-right">
                          Bitiş ({data.actual_end_date})
                        </th>
                        <th className="py-2.5 px-4 font-medium text-right">Brüt getiri</th>
                        <th className="py-2.5 px-4 font-medium text-right">100 bazlı bitiş</th>
                        <th className="py-2.5 px-4 font-medium text-right">Max Drawdown</th>
                        <th className="py-2.5 pl-4 font-medium text-right">Yıllık volatilite</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                      {data.funds_summary?.map((f: any) => {
                        const pos = f.return_pct >= 0;
                        return (
                          <tr key={f.fund_code} className="hover:bg-[#fafafa] dark:hover:bg-white/[0.03] transition-colors">
                            <td className="py-3 pr-4 font-mono font-medium text-[#1d4ed8] dark:text-[#3b82f6]">
                              {f.fund_code}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-medium text-[#171717] dark:text-[#ededed]">
                                {f.fund_title}
                              </div>
                              <div className="text-xs text-[#737373] dark:text-[#85858b]">
                                {f.fund_type}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-[#525252] dark:text-[#a1a1a6]">
                              {formatNumberTR(f.start_price, 6)} TL
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-[#171717] dark:text-[#ededed]">
                              {formatNumberTR(f.end_price, 6)} TL
                            </td>
                            <td
                              className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                                pos
                                  ? "text-[#16a34a] dark:text-[#4cc38a]"
                                  : "text-[#dc2626] dark:text-[#e5484d]"
                              }`}
                            >
                              {pos ? "+" : ""}
                              {formatNumberTR(f.return_pct)}%
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#171717] dark:text-[#ededed]">
                              {formatNumberTR(f.normalized_base_100_end)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-[#dc2626] dark:text-[#e5484d]">
                              -{formatNumberTR(f.max_drawdown_pct)}%
                            </td>
                            <td className="py-3 pl-4 text-right font-mono tabular-nums text-[#525252] dark:text-[#a1a1a6]">
                              {formatNumberTR(f.annualized_volatility_pct)}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Yan Yana 2 Sütun: Aylık Getiri Isı Haritası & 10 Yıllık Yönetim Ücreti Erimesi */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
                <MonthlyReturnsHeatmap
                  fundCodes={selectedCodes}
                  fundsSummary={data.funds_summary}
                />
                <ManagementFeeErosionCard
                  fundCodes={selectedCodes}
                  fundsSummary={data.funds_summary}
                />
              </div>
            </div>
          )}

          {/* SEKME 2: 💰 Reel Getiri & Küresel Benchmark Simülatörü */}
          {activeLabTab === "REAL_RETURN" && (
            <RealReturnSimulator
              fundCodes={selectedCodes}
              startDate={data.actual_start_date || startDate}
              endDate={data.actual_end_date || endDate}
              defaultAmount={100000}
              fundsSummary={data.funds_summary}
              dailySeries={data.daily_series}
              defaultOpen={true}
            />
          )}

          {/* SEKME 3: 🌊 Risk, Stres Testi & Su Altı (Underwater) Analizi */}
          {activeLabTab === "RISK_UNDERWATER" && (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
              <UnderwaterDrawdownChart
                fundCodes={selectedCodes}
                dailySeries={data.daily_series}
              />
              <HistoricalStressTestLab fundCodes={selectedCodes} />
            </div>
          )}

          {/* SEKME 4: 🧠 Davranışsal Finans (Panik vs. DCA) */}
          {activeLabTab === "BEHAVIORAL" && (
            <BehavioralFinanceSimulator
              fundCodes={selectedCodes}
              dailySeries={data.daily_series}
              initialAmount={100000}
            />
          )}

          {/* SEKME 5: 🕵️‍♂️ Kurumsal Denetim (Balina Likidite & Gizli İndeksleme R²) */}
          {activeLabTab === "AUDIT_RADAR" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
                <WhaleLiquidityRadar
                  fundCodes={selectedCodes}
                  fundsSummary={data.funds_summary}
                />
                <ClosetIndexingDetective
                  fundCodes={selectedCodes}
                  fundsSummary={data.funds_summary}
                />
              </div>
              <StyleDriftRadar
                fundCode={selectedCodes[0] || "AFT"}
                fundTitle={data.funds_summary?.[0]?.fund_title}
                fundType={data.funds_summary?.[0]?.fund_type}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
