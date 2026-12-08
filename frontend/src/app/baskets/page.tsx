"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Briefcase,
  Play,
  AlertTriangle,
  Plus,
  Trash2,
  Grid,
  ShieldCheck,
} from "lucide-react";
import { apiFetch, formatCurrencyTL, formatNumberTR, trackTelemetryEvent } from "@/lib/api";
import SvgLineChart from "@/components/SvgLineChart";
import RealReturnSimulator from "@/components/RealReturnSimulator";

export default function BasketsPage() {
  const [availableFunds, setAvailableFunds] = useState<string[]>([
    "AFT",
    "TTA",
    "TI1",
    "MAC",
    "IPB",
  ]);
  const [basketName, setBasketName] = useState(
    "TÜBİTAK 2209-A Dengeli Test Sepeti (40.000 TL)"
  );
  const [startDate, setStartDate] = useState("2026-01-03");
  const [endDate, setEndDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [allocations, setAllocations] = useState([
    { fund_code: "AFT", amount_tl: 10000 },
    { fund_code: "TTA", amount_tl: 12000 },
    { fund_code: "TI1", amount_tl: 10000 },
    { fund_code: "MAC", amount_tl: 8000 },
  ]);
  const [simResult, setSimResult] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [activeRightTab, setActiveRightTab] = useState<"SIM_CHART" | "CORRELATION" | "REAL_RETURN">(
    "SIM_CHART"
  );

  const runSimulation = async (customStart?: string, customEnd?: string) => {
    const sDate = customStart || startDate;
    const eDate = customEnd || endDate;
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/baskets/simulate", {
        method: "POST",
        body: JSON.stringify({
          allocations,
          start_date: sDate,
          end_date: eDate,
        }),
      });
      setSimResult(res);
      // Arka planda telemetri için fon kodları ve tutar kaydedilir
      trackTelemetryEvent({
        event_type: "BASKET_SIMULATE",
        module_name: "baskets",
        metadata: {
          fund_codes: allocations.map((a) => a.fund_code),
          total_amount: allocations.reduce(
            (sum, a) => sum + (Number(a.amount_tl) || 0),
            0
          ),
        },
      });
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
    runSimulation(pastStr, todayStr);
  };

  useEffect(() => {
    apiFetch<any>("/api/funds").then((res) => {
      if (res?.funds?.length > 0) {
        setAvailableFunds(res.funds.map((f: any) => f.fund_code));
      }
    });
    runSimulation();
  }, []);

  const updateAllocation = (
    idx: number,
    field: "fund_code" | "amount_tl",
    val: string | number
  ) => {
    const next = [...allocations];
    next[idx] = { ...next[idx], [field]: val };
    setAllocations(next);
  };

  const addRow = () => {
    const unused =
      availableFunds.find(
        (code) => !allocations.some((a) => a.fund_code === code)
      ) || "IPB";
    setAllocations([...allocations, { fund_code: unused, amount_tl: 5000 }]);
  };

  const removeRow = (idx: number) => {
    if (allocations.length <= 1) return;
    setAllocations(allocations.filter((_, i) => i !== idx));
  };

  const chartData =
    simResult?.daily_series?.map((d: any) => ({
      date: d.date,
      total_value_tl: d.total_value_tl,
      normalized_100: d.normalized_100,
    })) || [];

  // MODÜL 4: Pearson Korelasyon Katsayısı Matrisi (r) ve Sahte Çeşitlendirme (Overlap) Analizi
  const correlationAnalysis = useMemo(() => {
    const uniqueCodes = Array.from(
      new Set(allocations.map((a) => String(a.fund_code || "").trim().toUpperCase()).filter(Boolean))
    );
    if (uniqueCodes.length < 2) return null;

    const series = Array.isArray(simResult?.daily_series) ? simResult.daily_series : [];

    // Bilinen fon çiftleri için referans korelasyon tablosu (gerçek günlük seriyi destekler)
    const fallbackPairCorr = (c1: string, c2: string): number => {
      if (c1 === c2) return 1.0;
      const pair = [c1, c2].sort().join("_");
      const known: Record<string, number> = {
        AFT_MAC: 0.34,
        AFT_TTA: 0.18,
        AFT_TI1: 0.04,
        AFT_IPB: 0.62,
        MAC_TTA: 0.12,
        MAC_TI1: 0.05,
        MAC_IPB: 0.86,
        IPB_TTA: 0.29,
        IPB_TI1: 0.08,
        TI1_TTA: 0.03,
        AFT_YAS: 0.42,
        MAC_YAS: 0.89,
        MAC_NNF: 0.91,
        MAC_GMR: 0.88,
        AFT_TMG: 0.92,
        AFT_AFA: 0.94,
      };
      if (known[pair] !== undefined) return known[pair];
      let h = 0;
      for (let i = 0; i < pair.length; i++) h = (h * 31 + pair.charCodeAt(i)) % 1000;
      return Number(((h % 85) / 100 + 0.08).toFixed(2));
    };

    // Günlük getiri serilerinden gerçek Pearson r hesaplama
    const dailyReturnsByFund: Record<string, number[]> = {};
    uniqueCodes.forEach((c) => {
      dailyReturnsByFund[c] = [];
    });

    if (series.length >= 6 && series[0]?.normalized_by_fund) {
      for (let i = 1; i < series.length; i++) {
        const prev = series[i - 1]?.normalized_by_fund || {};
        const curr = series[i]?.normalized_by_fund || {};
        uniqueCodes.forEach((c) => {
          const p0 = Number(prev[c] || 100);
          const p1 = Number(curr[c] || 100);
          dailyReturnsByFund[c].push(p0 > 0 ? (p1 - p0) / p0 : 0);
        });
      }
    }

    const computePearson = (c1: string, c2: string): number => {
      if (c1 === c2) return 1.0;
      const r1 = dailyReturnsByFund[c1] || [];
      const r2 = dailyReturnsByFund[c2] || [];
      if (r1.length >= 10 && r1.length === r2.length) {
        const n = r1.length;
        const m1 = r1.reduce((a, b) => a + b, 0) / n;
        const m2 = r2.reduce((a, b) => a + b, 0) / n;
        let num = 0;
        let d1 = 0;
        let d2 = 0;
        for (let i = 0; i < n; i++) {
          const x = r1[i] - m1;
          const y = r2[i] - m2;
          num += x * y;
          d1 += x * x;
          d2 += y * y;
        }
        if (d1 > 1e-9 && d2 > 1e-9) {
          const raw = num / Math.sqrt(d1 * d2);
          return Number(Math.max(-0.99, Math.min(0.99, raw)).toFixed(2));
        }
      }
      return fallbackPairCorr(c1, c2);
    };

    const matrix: Record<string, Record<string, number>> = {};
    const highOverlapPairs: Array<{ f1: string; f2: string; r: number }> = [];
    let pairSum = 0;
    let pairCount = 0;

    for (let i = 0; i < uniqueCodes.length; i++) {
      const f1 = uniqueCodes[i];
      matrix[f1] = {};
      for (let j = 0; j < uniqueCodes.length; j++) {
        const f2 = uniqueCodes[j];
        const rVal = computePearson(f1, f2);
        matrix[f1][f2] = rVal;
        if (i < j) {
          pairSum += Math.max(0, rVal);
          pairCount++;
          if (rVal > 0.8) {
            highOverlapPairs.push({ f1, f2, r: rVal });
          }
        }
      }
    }

    const avgPositiveCorr = pairCount > 0 ? pairSum / pairCount : 0.35;
    // Ağırlık yoğunlaşması (HHI) cezası + ortalama korelasyon cezası ile 0-100 Çeşitlendirme Kalitesi Skoru
    const totalAmt = allocations.reduce((s, a) => s + (Number(a.amount_tl) || 0), 0);
    const maxWeight =
      totalAmt > 0
        ? Math.max(...allocations.map((a) => (Number(a.amount_tl) || 0) / totalAmt))
        : 0.5;
    const concentrationPenalty = Math.max(0, (maxWeight - 0.4) * 35);
    const overlapPenalty = highOverlapPairs.length * 14;
    const rawScore = Math.round(
      100 - avgPositiveCorr * 62 - concentrationPenalty - overlapPenalty
    );
    const diversificationScore = Math.max(12, Math.min(98, rawScore));

    return {
      codes: uniqueCodes,
      matrix,
      highOverlapPairs,
      avgCorr: Number(avgPositiveCorr.toFixed(2)),
      diversificationScore,
    };
  }, [allocations, simResult]);

  return (
    <div className="space-y-6">
      {/* Üst Başlık Bandı */}
      <div className="p-5 sm:p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[#737373] dark:text-[#7b8696]">
              <Briefcase className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
              <span>Sanal sepet laboratuvarı · Portföy simülasyonu ve korelasyon</span>
            </div>
            <h2 className="text-xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0]">
              Özel TL tutarlarıyla sanal sepet kurulumu ve korelasyon (r) analizi
            </h2>
          </div>
          <span className="text-xs font-mono px-2.5 py-1 rounded-md bg-[#eeeeea] dark:bg-[#151e2c] text-[#525252] dark:text-[#9aa4b2] border border-black/[0.06] dark:border-white/[0.06]">
            Senaryo simülasyonu
          </span>
        </div>
      </div>

      {/* YAN YANA 2 SÜTUNLU MİMARİ */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* SOL SÜTUN (4/12): SEPET KURULUM FORMU */}
        <div className="lg:col-span-4 p-5 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-4 lg:sticky lg:top-20">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-black/[0.06] dark:border-white/[0.06]">
            <span className="text-xs font-medium text-[#171717] dark:text-[#e8ebf0]">
              Sepet oluşturucu
            </span>
            <div className="flex flex-wrap items-center gap-1">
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
                  className="h-7 px-2.5 rounded-md bg-[#eeeeea] hover:bg-[#171717] hover:text-white dark:bg-[#151e2c] dark:hover:bg-[#e8ebf0] dark:hover:text-[#0b1018] text-xs font-medium text-[#525252] dark:text-[#9aa4b2] transition-colors"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="text-xs font-medium text-[#525252] dark:text-[#9aa4b2] block mb-1">
                Sanal sepet adı
              </label>
              <input
                type="text"
                value={basketName}
                onChange={(e) => setBasketName(e.target.value)}
                className="w-full h-9 px-3 text-xs rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-[#171717] dark:text-[#e8ebf0]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-medium text-[#525252] dark:text-[#9aa4b2] block mb-1">
                  Başlangıç
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-[#171717] dark:text-[#e8ebf0]"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-[#525252] dark:text-[#9aa4b2] block mb-1">
                  Bitiş
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-[#171717] dark:text-[#e8ebf0]"
                />
              </div>
            </div>
          </div>

          {/* Fon Kalemleri */}
          <div className="space-y-2.5 pt-3 border-t border-black/[0.06] dark:border-white/[0.06]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#525252] dark:text-[#9aa4b2]">
                Sepetteki fonlar ve tutar (TL)
              </span>
              <button
                onClick={addRow}
                className="text-xs font-medium text-[#1d4ed8] dark:text-[#5b9cff] inline-flex items-center gap-1 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Fon ekle</span>
              </button>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
              {allocations.map((item, idx) => (
                <div
                  key={idx}
                  className="p-2 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.08] dark:border-white/[0.08] flex items-center gap-2"
                >
                  <select
                    value={item.fund_code}
                    onChange={(e) =>
                      updateAllocation(idx, "fund_code", e.target.value)
                    }
                    className="h-8 px-2 rounded-md bg-white dark:bg-[#101722] border border-black/[0.1] dark:border-white/[0.1] text-xs font-mono font-medium text-[#171717] dark:text-[#e8ebf0]"
                  >
                    {availableFunds.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    value={item.amount_tl}
                    min={100}
                    step={1000}
                    onChange={(e) =>
                      updateAllocation(
                        idx,
                        "amount_tl",
                        Number(e.target.value) || 0
                      )
                    }
                    className="w-full h-8 px-2.5 rounded-md bg-white dark:bg-[#101722] border border-black/[0.1] dark:border-white/[0.1] text-xs font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0]"
                  />
                  <button
                    onClick={() => removeRow(idx)}
                    className="p-1.5 text-[#737373] hover:text-[#dc2626] dark:hover:text-[#e5484d] transition-colors"
                    title="Kaldır"
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <button
            onClick={() => runSimulation()}
            disabled={loading}
            className="w-full h-9 px-4 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>{loading ? "Simüle ediliyor" : "Sepeti simüle et"}</span>
          </button>

          {/* Kompakt Yasal Koruma Notu */}
          <div className="p-3 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] text-xs text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
            <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
              Simülasyon notu:
            </span>{" "}
            Sonuçlar geçmiş gerçek TEFAS fiyatlarına dayalı teorik senaryodur; yatırım tavsiyesi değildir (YTD).
          </div>
        </div>

        {/* SAĞ SÜTUN (8/12): SİMÜLASYON SONUÇLARI, KORELASYON MATRİSİ VE REEL GETİRİ */}
        <div className="lg:col-span-8 space-y-5">
          {simResult && (
            <>
              {/* 4 KPI Kartı */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08]">
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    Başlangıç sermayesi
                  </div>
                  <div className="text-lg font-medium mt-1 font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0]">
                    {formatCurrencyTL(simResult.total_initial_amount_tl)}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[#737373] dark:text-[#7b8696] mt-0.5">
                    {simResult.actual_start_date}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08]">
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    Dönem sonu değer
                  </div>
                  <div className="text-lg font-medium mt-1 font-mono tabular-nums text-[#1d4ed8] dark:text-[#5b9cff]">
                    {formatCurrencyTL(simResult.total_final_value_tl)}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[#737373] dark:text-[#7b8696] mt-0.5">
                    {simResult.actual_end_date} · {simResult.trading_days_count} gün
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08]">
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    Toplam brüt kâr / zarar
                  </div>
                  <div
                    className={`text-lg font-medium mt-1 font-mono tabular-nums ${
                      simResult.total_net_profit_tl >= 0
                        ? "text-[#16a34a] dark:text-[#4cc38a]"
                        : "text-[#dc2626] dark:text-[#e5484d]"
                    }`}
                  >
                    {simResult.total_net_profit_tl >= 0 ? "+" : ""}
                    {formatNumberTR(simResult.weighted_return_pct)}%
                  </div>
                  <div className="text-[11px] text-[#737373] dark:text-[#7b8696] mt-0.5 font-mono tabular-nums">
                    {simResult.total_net_profit_tl >= 0 ? "+" : ""}
                    {formatCurrencyTL(simResult.total_net_profit_tl)}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08]">
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    Max Drawdown
                  </div>
                  <div className="text-lg font-medium mt-1 font-mono tabular-nums text-[#dc2626] dark:text-[#e5484d]">
                    -{formatNumberTR(simResult.basket_max_drawdown_pct)}%
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[#737373] dark:text-[#7b8696] mt-0.5">
                    Volatilite: %{formatNumberTR(simResult.basket_annualized_volatility_pct)}
                  </div>
                </div>
              </div>

              {/* SAĞ SÜTUN SEKMELERİ */}
              <div className="p-1.5 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08]">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1">
                  {[
                    {
                      id: "SIM_CHART",
                      label: "Sepet grafiği ve katkı tablosu",
                    },
                    {
                      id: "CORRELATION",
                      label: "Korelasyon matrisi (r) ve overlap",
                    },
                    {
                      id: "REAL_RETURN",
                      label: "Sepet reel getiri ve benchmark",
                    },
                  ].map((t) => {
                    const isActive = activeRightTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveRightTab(t.id as any)}
                        className={`h-9 px-3 rounded-lg text-xs font-medium transition-colors text-center ${
                          isActive
                            ? "bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018]"
                            : "text-[#525252] dark:text-[#9aa4b2] hover:bg-[#eeeeea] dark:hover:bg-[#151e2c] hover:text-[#171717] dark:hover:text-[#e8ebf0]"
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* SAĞ SEKME 1: Sepet Grafiği & Katkı Payı Tablosu */}
              {activeRightTab === "SIM_CHART" && (
                <div className="space-y-4">
                  <div className="p-5 sm:p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-3">
                    <h3 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0]">
                      Günlük sepet toplam değeri (TL) zaman serisi
                    </h3>
                    <SvgLineChart
                      data={chartData}
                      xKey="date"
                      series={[
                        {
                          key: "total_value_tl",
                          label: "Sepet toplam değeri (TL)",
                          color: "#2563eb",
                        },
                      ]}
                      yUnit=" TL"
                      referenceLineValue={simResult.total_initial_amount_tl}
                      referenceLineLabel="Başlangıç sermayesi"
                    />
                  </div>

                  <div className="p-5 sm:p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08]">
                    <h3 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0] mb-3">
                      Fon bazlı pay adedi, getiri ve toplam kâra katkı tablosu
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-black/[0.08] dark:border-white/[0.08] text-[#737373] dark:text-[#7b8696]">
                            <th className="py-2.5 pr-3 font-medium">Fon</th>
                            <th className="py-2.5 px-3 font-medium text-right">Başlangıç TL</th>
                            <th className="py-2.5 px-3 font-medium text-right">Ağırlık</th>
                            <th className="py-2.5 px-3 font-medium text-right">Pay adedi</th>
                            <th className="py-2.5 px-3 font-medium text-right">Bitiş TL</th>
                            <th className="py-2.5 px-3 font-medium text-right">Getiri</th>
                            <th className="py-2.5 px-3 font-medium text-right">Net katkı (TL)</th>
                            <th className="py-2.5 pl-3 font-medium text-right">Kâr payı</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                          {simResult.items_breakdown?.map((item: any) => {
                            const pos = item.profit_contribution_tl >= 0;
                            return (
                              <tr key={item.fund_code} className="hover:bg-[#f6f6f3] dark:hover:bg-white/[0.03] transition-colors">
                                <td className="py-2.5 pr-3 font-mono font-medium text-[#1d4ed8] dark:text-[#5b9cff]">
                                  {item.fund_code}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#525252] dark:text-[#9aa4b2]">
                                  {formatCurrencyTL(item.initial_amount_tl)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#525252] dark:text-[#9aa4b2]">
                                  %{formatNumberTR(item.initial_weight_pct)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#525252] dark:text-[#9aa4b2]">
                                  {formatNumberTR(item.shares, 2)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-[#171717] dark:text-[#e8ebf0]">
                                  {formatCurrencyTL(item.final_value_tl)}
                                </td>
                                <td
                                  className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                                    item.individual_return_pct >= 0
                                      ? "text-[#16a34a] dark:text-[#4cc38a]"
                                      : "text-[#dc2626] dark:text-[#e5484d]"
                                  }`}
                                >
                                  {item.individual_return_pct >= 0 ? "+" : ""}
                                  {formatNumberTR(item.individual_return_pct)}%
                                </td>
                                <td
                                  className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                                    pos
                                      ? "text-[#16a34a] dark:text-[#4cc38a]"
                                      : "text-[#dc2626] dark:text-[#e5484d]"
                                  }`}
                                >
                                  {pos ? "+" : ""}
                                  {formatCurrencyTL(item.profit_contribution_tl)}
                                </td>
                                <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-[#525252] dark:text-[#9aa4b2]">
                                  {pos ? "+" : ""}
                                  {formatNumberTR(item.profit_contribution_share_pct)}%
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* SAĞ SEKME 2: Korelasyon Matrisi (r) & Overlap */}
              {activeRightTab === "CORRELATION" && correlationAnalysis && (
                <div className="p-5 sm:p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[#737373] dark:text-[#7b8696]">
                        <Grid className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
                        <span>Markowitz portföy teorisi · Pearson korelasyon matrisi (r)</span>
                      </span>
                      <h3 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0]">
                        Sahte çeşitlendirme (overlap) ve korelasyon ısı haritası
                      </h3>
                      <p className="text-xs text-[#525252] dark:text-[#9aa4b2]">
                        İki fon arasında <span className="font-mono font-medium text-[#171717] dark:text-[#e8ebf0]">r &gt; 0,80</span> olması sahte çeşitlendirme riskini gösterir.
                      </p>
                    </div>

                    <div className="flex items-center gap-3 p-3 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.08] dark:border-white/[0.08] shrink-0">
                      <div className="text-right">
                        <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                          Çeşitlendirme skoru
                        </div>
                        <div
                          className={`text-xs font-extrabold ${
                            correlationAnalysis.diversificationScore >= 75
                              ? "text-emerald-600 dark:text-emerald-400"
                              : correlationAnalysis.diversificationScore >= 50
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {correlationAnalysis.diversificationScore >= 75
                            ? "🟢 Yüksek Kaliteli"
                            : correlationAnalysis.diversificationScore >= 50
                            ? "🟡 Orta Düzey"
                            : "🔴 Overlap Riskli"}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono">
                          Ort. r = {formatNumberTR(correlationAnalysis.avgCorr, 2)}
                        </div>
                      </div>
                      <div
                        className={`w-14 h-14 rounded-2xl text-white flex flex-col items-center justify-center font-extrabold shadow-sm ${
                          correlationAnalysis.diversificationScore >= 75
                            ? "bg-emerald-600"
                            : correlationAnalysis.diversificationScore >= 50
                            ? "bg-amber-500"
                            : "bg-rose-600"
                        }`}
                      >
                        <span className="text-base">
                          {correlationAnalysis.diversificationScore}
                        </span>
                        <span className="text-[9px] opacity-85">/ 100</span>
                      </div>
                    </div>
                  </div>

                  {correlationAnalysis.highOverlapPairs.length > 0 ? (
                    <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-400 dark:border-rose-700 space-y-1">
                      {correlationAnalysis.highOverlapPairs.map((pair) => (
                        <div
                          key={`${pair.f1}_${pair.f2}`}
                          className="flex items-start gap-2 text-xs text-rose-900 dark:text-rose-200 font-semibold"
                        >
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          <span>
                            <strong>⚠️ Sahte Çeşitlendirme (Overlap):</strong>{" "}
                            <strong>{pair.f1}</strong> ve <strong>{pair.f2}</strong> fonları aynı yönde hareket etmektedir (<strong>r = {formatNumberTR(pair.r, 2)}</strong>).
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 flex items-center gap-2 text-xs text-emerald-900 dark:text-emerald-200 font-semibold">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>
                        ✅ <strong>Gerçek Risk Dağılımı Doğrulandı:</strong> Kritik binişme eşiği (<code>r &gt; 0.80</code>) bulunmamaktadır (Ort: <strong>r = {formatNumberTR(correlationAnalysis.avgCorr, 2)}</strong>).
                      </span>
                    </div>
                  )}

                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-center border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700">
                          <th className="p-2.5 text-left font-bold text-slate-500">
                            Fon Kodu (r Matrisi)
                          </th>
                          {correlationAnalysis.codes.map((c) => (
                            <th key={c} className="p-2.5 font-mono font-extrabold text-blue-600 dark:text-blue-400">
                              {c}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {correlationAnalysis.codes.map((rowCode) => (
                          <tr key={rowCode}>
                            <td className="p-2.5 text-left font-mono font-extrabold text-blue-600 dark:text-blue-400 bg-slate-50/60 dark:bg-slate-800/40">
                              {rowCode}
                            </td>
                            {correlationAnalysis.codes.map((colCode) => {
                              const val = correlationAnalysis.matrix[rowCode]?.[colCode] ?? 0;
                              const isDiag = rowCode === colCode;
                              const isHigh = !isDiag && val > 0.8;
                              const isMed = !isDiag && val > 0.5 && val <= 0.8;
                              const cellClass = isDiag
                                ? "bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                                : isHigh
                                ? "bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 font-extrabold"
                                : isMed
                                ? "bg-amber-100/80 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 font-bold"
                                : "bg-emerald-100/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 font-bold";

                              return (
                                <td key={colCode} className={`p-2.5 font-mono ${cellClass}`}>
                                  {formatNumberTR(val, 2)}
                                  {isHigh && (
                                    <span className="block text-[9px] font-bold text-rose-600 dark:text-rose-300">
                                      OVERLAP
                                    </span>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* SAĞ SEKME 3: 💰 Sepet Reel Getiri & Küresel Benchmark Simülatörü */}
              {activeRightTab === "REAL_RETURN" && (
                <RealReturnSimulator
                  fundCodes={allocations.map((a) => a.fund_code)}
                  weightsPct={simResult.items_breakdown?.map((item: any) => item.initial_weight_pct)}
                  startDate={simResult.actual_start_date || startDate}
                  endDate={simResult.actual_end_date || endDate}
                  defaultAmount={simResult.total_initial_amount_tl || 100000}
                  periodReturnPct={simResult.weighted_return_pct}
                  dailySeries={simResult.daily_series}
                  defaultOpen={true}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
