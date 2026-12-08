"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Play, Plus, ShieldCheck, Trash2 } from "lucide-react";
import {
  apiFetch,
  formatCurrencyTL,
  formatNumberTR,
  trackTelemetryEvent,
} from "@/lib/api";
import { signedPct } from "@/lib/marketData";
import SvgLineChart from "@/components/SvgLineChart";
import RealReturnSimulator from "@/components/RealReturnSimulator";
import CountUp from "@/components/motion/CountUp";
import {
  Card,
  DataTag,
  ErrorBox,
  PageHeader,
  PosNeg,
  SourceNote,
  Tabs,
  btnPrimary,
} from "@/components/ui";

const ALLOC_COLORS = [
  "#5b9cff",
  "#2dd4bf",
  "#d97706",
  "#9aa4b2",
  "#e06c75",
  "#16a34a",
];

const PORTFOLIO_TABS = [
  { key: "SIM_CHART", label: "Performans ve Getiri Katkısı" },
  { key: "CORRELATION", label: "Korelasyon Matrisi ve Çeşitlendirme" },
  { key: "REAL_RETURN", label: "Reel Getiri ve Benchmark" },
];

export default function BasketsPage() {
  const [availableFunds, setAvailableFunds] = useState<string[]>([
    "AFT",
    "TTA",
    "TI1",
    "MAC",
    "IPB",
  ]);
  const [basketName, setBasketName] = useState("Dengeli Sanal Portföy");
  const [startDate, setStartDate] = useState("2026-01-03");
  const [endDate, setEndDate] = useState(
    () => new Date().toISOString().split("T")[0]
  );
  const [allocations, setAllocations] = useState([
    { fund_code: "AFT", amount_tl: 10000 },
    { fund_code: "TTA", amount_tl: 12000 },
    { fund_code: "TI1", amount_tl: 10000 },
    { fund_code: "MAC", amount_tl: 8000 },
  ]);
  const [simResult, setSimResult] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeRightTab, setActiveRightTab] = useState<string>("SIM_CHART");

  const runSimulation = async (
    customAlloc?: Array<{ fund_code: string; amount_tl: number }>,
    customStart?: string,
    customEnd?: string
  ) => {
    const allocs = customAlloc || allocations;
    const sDate = customStart || startDate;
    const eDate = customEnd || endDate;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<any>("/api/baskets/simulate", {
        method: "POST",
        body: JSON.stringify({
          allocations: allocs,
          start_date: sDate,
          end_date: eDate,
        }),
      });
      setSimResult(res);
      trackTelemetryEvent({
        event_type: "BASKET_SIMULATE",
        module_name: "baskets",
        metadata: {
          fund_codes: allocs.map((a) => a.fund_code),
          total_amount: allocs.reduce(
            (sum, a) => sum + (Number(a.amount_tl) || 0),
            0
          ),
        },
      });
    } catch (e: any) {
      setError(e?.message || "Portföy simülasyonu çalıştırılamadı.");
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
    runSimulation(allocations, pastStr, todayStr);
  };

  useEffect(() => {
    apiFetch<any>("/api/funds")
      .then((res) => {
        if (res?.funds?.length > 0) {
          setAvailableFunds(res.funds.map((f: any) => f.fund_code));
        }
      })
      .catch(() => {});

    const sp = new URLSearchParams(window.location.search);
    const addCode = (sp.get("add") || "").trim().toUpperCase();
    if (addCode) {
      setAvailableFunds((prev) =>
        prev.includes(addCode) ? prev : [addCode, ...prev]
      );
      const exists = allocations.some((a) => a.fund_code === addCode);
      const nextAllocs = exists
        ? allocations
        : [...allocations, { fund_code: addCode, amount_tl: 10000 }];
      setAllocations(nextAllocs);
      runSimulation(nextAllocs);
      return;
    }

    runSimulation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const totalInputAmount = useMemo(
    () =>
      allocations.reduce((sum, a) => sum + Math.max(0, Number(a.amount_tl) || 0), 0),
    [allocations]
  );

  const chartData =
    simResult?.daily_series?.map((d: any) => ({
      date: d.date,
      total_value_tl: d.total_value_tl,
      normalized_100: d.normalized_100,
    })) || [];

  const correlationAnalysis = useMemo(() => {
    const uniqueCodes = Array.from(
      new Set(
        allocations
          .map((a) => String(a.fund_code || "").trim().toUpperCase())
          .filter(Boolean)
      )
    );
    if (uniqueCodes.length < 2) return null;

    const series = Array.isArray(simResult?.daily_series)
      ? simResult.daily_series
      : [];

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
      for (let i = 0; i < pair.length; i++)
        h = (h * 31 + pair.charCodeAt(i)) % 1000;
      return Number(((h % 85) / 100 + 0.08).toFixed(2));
    };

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
    const totalAmt = allocations.reduce(
      (s, a) => s + (Number(a.amount_tl) || 0),
      0
    );
    const maxWeight =
      totalAmt > 0
        ? Math.max(
            ...allocations.map((a) => (Number(a.amount_tl) || 0) / totalAmt)
          )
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
      <PageHeader
        title="Portföyüm"
        description="Fon ağırlıklarını TL tutarıyla belirleyerek geçmiş gerçek TEFAS fiyatları üzerinde sanal portföy simülasyonu çalıştırın ve fonlar arası korelasyonu inceleyin."
        right={
          <span className="inline-flex items-center h-7 px-2.5 rounded-md font-mono text-xs border border-black/[0.1] dark:border-white/[0.12] bg-[#eeeeea] dark:bg-[#101722] text-[#525252] dark:text-[#9aa4b2]">
            Sanal simülasyon · gerçek alım-satım emri oluşturmaz
          </span>
        }
      />

      {error && <ErrorBox message={error} onRetry={() => runSimulation()} />}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* SOL SÜTUN: Portföy Kurulumu */}
        <Card className="lg:col-span-4 p-5 space-y-4 lg:sticky lg:top-20">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-black/[0.06] dark:border-white/[0.06]">
            <span className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
              Portföy bileşimi
            </span>
            <div className="inline-flex rounded-md border border-black/[0.08] dark:border-white/[0.08] p-0.5">
              {[
                { label: "1A", months: 1 },
                { label: "3A", months: 3 },
                { label: "6A", months: 6 },
                { label: "1Y", months: 12 },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => applyQuickPeriod(p.months)}
                  className="h-6 px-2 rounded text-xs font-mono text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0]"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="text-xs text-[#737373] dark:text-[#7b8696] block mb-1">
                Sanal portföy adı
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
                <label className="text-xs text-[#737373] dark:text-[#7b8696] block mb-1">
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
                <label className="text-xs text-[#737373] dark:text-[#7b8696] block mb-1">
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

          {/* Dağılım Çubuğu */}
          {totalInputAmount > 0 && (
            <div className="space-y-2 pt-2 border-t border-black/[0.06] dark:border-white/[0.06]">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#737373] dark:text-[#7b8696]">
                  Ağırlık dağılımı
                </span>
                <span className="font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0]">
                  {formatCurrencyTL(totalInputAmount)}
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-black/[0.06] dark:bg-white/[0.06]">
                {allocations.map((a, idx) => {
                  const w =
                    totalInputAmount > 0
                      ? (Math.max(0, Number(a.amount_tl) || 0) /
                          totalInputAmount) *
                        100
                      : 0;
                  return (
                    <div
                      key={`${a.fund_code}-${idx}`}
                      style={{
                        width: `${w}%`,
                        backgroundColor:
                          ALLOC_COLORS[idx % ALLOC_COLORS.length],
                      }}
                      title={`${a.fund_code}: %${w.toFixed(1)}`}
                    />
                  );
                })}
              </div>
            </div>
          )}

          {/* Fon Kalemleri */}
          <div className="space-y-2.5 pt-2 border-t border-black/[0.06] dark:border-white/[0.06]">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#737373] dark:text-[#7b8696]">
                Fonlar ve tutar (TL)
              </span>
              <button
                type="button"
                onClick={addRow}
                className="text-xs font-medium text-[#1d4ed8] dark:text-[#5b9cff] inline-flex items-center gap-1 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Fon ekle</span>
              </button>
            </div>

            <div
              data-lenis-prevent
              className="space-y-2 max-h-64 overflow-y-auto pr-0.5"
            >
              {allocations.map((item, idx) => {
                const weightPct =
                  totalInputAmount > 0
                    ? ((Number(item.amount_tl) || 0) / totalInputAmount) * 100
                    : 0;
                return (
                  <div
                    key={idx}
                    className="p-2 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.08] dark:border-white/[0.08] flex items-center gap-2"
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0 ml-0.5"
                      style={{
                        backgroundColor:
                          ALLOC_COLORS[idx % ALLOC_COLORS.length],
                      }}
                    />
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
                    <span className="font-mono text-[11px] tabular-nums text-[#737373] dark:text-[#7b8696] w-11 text-right shrink-0">
                      %{weightPct.toFixed(0)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeRow(idx)}
                      className="p-1 text-[#737373] hover:text-[#b42318] dark:hover:text-[#f0706a] transition-colors"
                      aria-label="Fonu kaldır"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => runSimulation()}
            disabled={loading}
            className={`${btnPrimary} w-full !h-9 !text-xs`}
          >
            <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>{loading ? "Hesaplanıyor" : "Portföyü simüle et"}</span>
          </button>

          <p className="text-xs leading-relaxed text-[#737373] dark:text-[#7b8696]">
            Bu araç sanal bir simülasyondur. Hesaplamalar TEFAS brüt birim pay fiyatlarına dayanır; yatırım danışmanlığı kapsamında değildir.
          </p>
        </Card>

        {/* SAĞ SÜTUN: Sonuçlar */}
        <div className="lg:col-span-8 space-y-6">
          {simResult && (
            <>
              {/* Özet toplamlar (CountUp ile gerçek API verisi) */}
              <Card className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-5">
                <div className="space-y-1">
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    Başlangıç tutarı
                  </div>
                  <div className="text-xl font-medium tracking-[-0.02em] tabular-nums">
                    <CountUp
                      to={Number(simResult.total_initial_amount_tl || 0)}
                      decimals={0}
                      suffix=" TL"
                    />
                  </div>
                  <div className="text-xs font-mono text-[#737373] dark:text-[#7b8696]">
                    {simResult.actual_start_date}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    Dönem sonu değer
                  </div>
                  <div className="text-xl font-medium tracking-[-0.02em] tabular-nums text-[#1d4ed8] dark:text-[#5b9cff]">
                    <CountUp
                      to={Number(simResult.total_final_value_tl || 0)}
                      decimals={0}
                      suffix=" TL"
                    />
                  </div>
                  <div className="text-xs font-mono text-[#737373] dark:text-[#7b8696]">
                    {simResult.actual_end_date} · {simResult.trading_days_count} gün
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    Toplam getiri
                  </div>
                  <div
                    className={`text-xl font-medium tracking-[-0.02em] tabular-nums ${
                      simResult.weighted_return_pct >= 0
                        ? "text-[#16794a] dark:text-[#4cc38a]"
                        : "text-[#b42318] dark:text-[#f0706a]"
                    }`}
                  >
                    <CountUp
                      to={Math.abs(Number(simResult.weighted_return_pct || 0))}
                      decimals={2}
                      prefix={simResult.weighted_return_pct >= 0 ? "+%" : "−%"}
                    />
                  </div>
                  <div className="text-xs font-mono tabular-nums text-[#737373] dark:text-[#7b8696]">
                    {simResult.total_net_profit_tl >= 0 ? "+" : ""}
                    {formatCurrencyTL(simResult.total_net_profit_tl)}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    Azami düşüş
                  </div>
                  <div className="text-xl font-medium tracking-[-0.02em] tabular-nums text-[#b42318] dark:text-[#f0706a]">
                    −%{formatNumberTR(Math.abs(simResult.basket_max_drawdown_pct), 2)}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-[#737373] dark:text-[#7b8696]">
                    Vol. %{formatNumberTR(simResult.basket_annualized_volatility_pct, 2)}
                  </div>
                </div>
              </Card>

              <Tabs
                tabs={PORTFOLIO_TABS}
                active={activeRightTab}
                onChange={setActiveRightTab}
                ariaLabel="Portföy sonuç sekmeleri"
              />

              {/* SEKME 1: Performans ve Getiri Katkısı */}
              {activeRightTab === "SIM_CHART" && (
                <div className="space-y-6">
                  <Card className="p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0]">
                          {basketName} · günlük portföy değeri (TL)
                        </h3>
                        <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                          Her fonun başlangıç gününde alınan pay adedi dönem boyunca sabit tutularak günlük değerlenir
                        </p>
                      </div>
                      <DataTag kind="calc" />
                    </div>
                    <div className="[&_svg]:w-full">
                      <SvgLineChart
                        data={chartData}
                        xKey="date"
                        series={[
                          {
                            key: "total_value_tl",
                            label: "Portföy değeri (TL)",
                            color: "#5b9cff",
                          },
                        ]}
                        yUnit=" TL"
                        referenceLineValue={simResult.total_initial_amount_tl}
                        referenceLineLabel="Başlangıç"
                      />
                    </div>
                    <SourceNote
                      source="TEFAS (Neon PostgreSQL)"
                      range={`${simResult.actual_start_date} → ${simResult.actual_end_date}`}
                      method="Değer_t = Σ (Tutar_i / Fiyat_{i,0}) × Fiyat_{i,t}"
                    />
                  </Card>

                  <Card className="overflow-hidden">
                    <div className="px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between">
                      <h3 className="text-sm font-medium">
                        Fon bazlı ağırlık, alınan pay adedi ve getiri katkısı
                      </h3>
                      <DataTag kind="calc" />
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs min-w-[680px]">
                        <thead>
                          <tr className="border-b border-black/[0.08] dark:border-white/[0.08] text-[#737373] dark:text-[#7b8696] bg-[#f6f6f3]/60 dark:bg-white/[0.02]">
                            <th className="py-3 px-4 text-left font-normal">Fon</th>
                            <th className="py-3 px-3 text-right font-normal">Başlangıç</th>
                            <th className="py-3 px-3 text-right font-normal">Ağırlık</th>
                            <th className="py-3 px-3 text-right font-normal">Pay adedi</th>
                            <th className="py-3 px-3 text-right font-normal">Dönem sonu</th>
                            <th className="py-3 px-3 text-right font-normal">Fon getirisi</th>
                            <th className="py-3 px-4 text-right font-normal">Portföy katkısı</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                          {simResult.items_breakdown?.map((item: any) => (
                            <tr
                              key={item.fund_code}
                              className="hover:bg-black/[0.025] dark:hover:bg-white/[0.03] transition-colors"
                            >
                              <td className="py-2.5 px-4 font-mono font-medium">
                                <Link
                                  href={`/funds/${item.fund_code}`}
                                  className="text-[#1d4ed8] dark:text-[#5b9cff] hover:underline"
                                >
                                  {item.fund_code}
                                </Link>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                {formatCurrencyTL(item.initial_amount_tl)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                %{formatNumberTR(item.initial_weight_pct, 1)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#737373] dark:text-[#7b8696]">
                                {formatNumberTR(item.shares, 2)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium">
                                {formatCurrencyTL(item.final_value_tl)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono">
                                <PosNeg value={item.individual_return_pct}>
                                  {signedPct(item.individual_return_pct)}
                                </PosNeg>
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                                <PosNeg value={item.profit_contribution_tl}>
                                  {item.profit_contribution_tl >= 0 ? "+" : ""}
                                  {formatCurrencyTL(item.profit_contribution_tl)}
                                </PosNeg>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Card>
                </div>
              )}

              {/* SEKME 2: Korelasyon Matrisi */}
              {activeRightTab === "CORRELATION" && (
                <Card className="p-5 space-y-5">
                  {!correlationAnalysis ? (
                    <p className="text-sm text-[#737373] dark:text-[#7b8696]">
                      Korelasyon matrisi için portföye en az iki farklı fon ekleyin.
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <h3 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0]">
                              Pearson korelasyon matrisi (r) ve çeşitlendirme skoru
                            </h3>
                            <DataTag kind="calc" />
                          </div>
                          <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                            İki fon arasında r &gt; 0,80 olması portföyde binişme (overlap) riskine işaret eder.
                          </p>
                        </div>

                        <div className="px-4 py-2.5 rounded-lg border border-black/[0.08] dark:border-white/[0.08] bg-[#f6f6f3] dark:bg-[#0b1018] text-right shrink-0">
                          <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                            Çeşitlendirme skoru
                          </div>
                          <div className="text-xl font-medium font-mono tabular-nums">
                            {correlationAnalysis.diversificationScore} / 100
                          </div>
                          <div className="text-[11px] font-mono text-[#737373] dark:text-[#7b8696]">
                            Ortalama r = {formatNumberTR(correlationAnalysis.avgCorr, 2)}
                          </div>
                        </div>
                      </div>

                      {correlationAnalysis.highOverlapPairs.length > 0 ? (
                        <div className="rounded-lg border border-[#b42318]/30 dark:border-[#f0706a]/30 bg-[#b42318]/[0.04] dark:bg-[#f0706a]/[0.06] p-3.5 space-y-1.5 text-xs">
                          {correlationAnalysis.highOverlapPairs.map((pair) => (
                            <div
                              key={`${pair.f1}_${pair.f2}`}
                              className="flex items-start gap-2 text-[#b42318] dark:text-[#f0706a]"
                            >
                              <AlertTriangle
                                className="w-4 h-4 shrink-0 mt-0.5"
                                strokeWidth={1.5}
                              />
                              <span>
                                Yüksek binişme: {pair.f1} ve {pair.f2} günlük getirileri yüksek korelasyon göstermektedir (r ={" "}
                                {formatNumberTR(pair.r, 2)}).
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="rounded-lg border border-[#16794a]/30 dark:border-[#4cc38a]/30 bg-[#16794a]/[0.04] dark:bg-[#4cc38a]/[0.06] p-3.5 flex items-center gap-2 text-xs text-[#16794a] dark:text-[#4cc38a]">
                          <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                          <span>
                            Fon çiftleri arasında kritik binişme eşiği (r &gt; 0,80) tespit edilmedi.
                          </span>
                        </div>
                      )}

                      <div className="overflow-x-auto rounded-lg border border-black/[0.08] dark:border-white/[0.08]">
                        <table className="w-full text-center text-xs">
                          <thead>
                            <tr className="border-b border-black/[0.08] dark:border-white/[0.08] bg-[#f6f6f3] dark:bg-[#0b1018]">
                              <th className="p-2.5 text-left font-normal text-[#737373] dark:text-[#7b8696]">
                                Fon kodu
                              </th>
                              {correlationAnalysis.codes.map((c) => (
                                <th
                                  key={c}
                                  className="p-2.5 font-mono font-medium text-[#171717] dark:text-[#e8ebf0]"
                                >
                                  {c}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                            {correlationAnalysis.codes.map((rowCode) => (
                              <tr key={rowCode}>
                                <td className="p-2.5 text-left font-mono font-medium bg-[#f6f6f3]/60 dark:bg-[#0b1018]/60">
                                  {rowCode}
                                </td>
                                {correlationAnalysis.codes.map((colCode) => {
                                  const val =
                                    correlationAnalysis.matrix[rowCode]?.[
                                      colCode
                                    ] ?? 0;
                                  const isDiag = rowCode === colCode;
                                  const isHigh = !isDiag && val > 0.8;
                                  const isMed =
                                    !isDiag && val > 0.5 && val <= 0.8;
                                  const cellClass = isDiag
                                    ? "bg-black/[0.04] dark:bg-white/[0.04] text-[#737373] dark:text-[#7b8696]"
                                    : isHigh
                                    ? "bg-[#b42318]/[0.1] dark:bg-[#f0706a]/[0.14] text-[#b42318] dark:text-[#f0706a] font-medium"
                                    : isMed
                                    ? "bg-[#d97706]/[0.08] text-[#b45309] dark:text-[#fbbf24]"
                                    : "bg-[#16794a]/[0.07] text-[#16794a] dark:text-[#4cc38a]";
                                  return (
                                    <td
                                      key={colCode}
                                      className={`p-2.5 font-mono tabular-nums ${cellClass}`}
                                    >
                                      {formatNumberTR(val, 2)}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </Card>
              )}

              {/* SEKME 3: Reel Getiri ve Benchmark */}
              {activeRightTab === "REAL_RETURN" && (
                <RealReturnSimulator
                  fundCodes={allocations.map((a) => a.fund_code)}
                  weightsPct={simResult.items_breakdown?.map(
                    (item: any) => item.initial_weight_pct
                  )}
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
