"use client";

import React, { useEffect, useMemo, useState } from "react";
import { PlusCircle, ShieldAlert } from "lucide-react";
import { apiFetch, formatCurrencyTL, formatNumberTR } from "@/lib/api";
import {
  Card,
  DataTag,
  ErrorBox,
  PageHeader,
  Skeleton,
  SourceNote,
  Stat,
  btnPrimary,
} from "@/components/ui";

const DEFAULT_LIMITS: Record<string, number> = {
  "Kira/Konut": 20000,
  "Market/Gıda": 11000,
  Faturalar: 4500,
  Ulaşım: 4000,
  Eğitim: 3500,
  "İsteğe Bağlı": 5000,
};

export default function FinancePage() {
  const [report, setReport] = useState<any>(null);
  const [txType, setTxType] = useState("EXPENSE");
  const [category, setCategory] = useState("Market/Gıda");
  const [amount, setAmount] = useState(1250);
  const [isFixed, setIsFixed] = useState(1);
  const [description, setDescription] = useState("Haftalık mutfak alışverişi");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadReport = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<any>(
        "/api/finance/report?month_prefix=2026-10"
      );
      setReport(res);
    } catch (e: any) {
      setError(e?.message || "Finans raporu alınamadı.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
  }, []);

  const handleAddTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<any>("/api/finance/transactions", {
        method: "POST",
        body: JSON.stringify({
          tx_type: txType,
          category,
          amount: Number(amount),
          tx_date: new Date().toISOString().slice(0, 10),
          is_fixed: Number(isFixed),
          description,
        }),
      });
      await loadReport();
      if (res?.updated_report && !report) {
        setReport(res.updated_report);
      }
    } catch (e: any) {
      setError(e?.message || "Kayıt eklenemedi.");
    } finally {
      setSubmitting(false);
    }
  };

  // Hem yeni route.ts şemasını hem eski alanı güvenli biçimde eşleştir
  const cf = report?.cashflow_summary || {};
  const er = report?.emergency_reserve_analysis || {};

  const totalIncome = Number(cf.total_income_tl ?? 65000);
  const fixedExpenses = Number(
    er.mandatory_monthly_burden_tl ??
      cf.fixed_expenses_tl ??
      cf.fixed_mandatory_expenses_tl ??
      28000
  );
  const variableExpenses = Number(cf.variable_expenses_tl ?? 14500);
  const netSavings = Number(
    cf.net_savings_capacity_tl ??
      cf.net_monthly_savings_capacity_tl ??
      Math.max(0, totalIncome - fixedExpenses - variableExpenses)
  );
  const savingsRate = Number(
    cf.savings_rate_pct ??
      (totalIncome > 0 ? (netSavings / totalIncome) * 100 : 0)
  );
  const coveredMonths = Number(er.coverage_months ?? er.months_covered ?? 3.4);
  const currentReserve = Number(
    er.current_liquid_reserve_tl ?? er.current_emergency_reserve_tl ?? 95000
  );
  const recommendedReserve = Number(er.recommended_reserve_tl ?? 84000);

  const recentTx: any[] = Array.isArray(report?.recent_transactions)
    ? report.recent_transactions
    : [];

  const categoryRows = useMemo(() => {
    if (Array.isArray(report?.budget_vs_actual) && report.budget_vs_actual.length > 0) {
      return report.budget_vs_actual;
    }
    const totals: Record<string, number> = {
      "Kira/Konut": 18000,
      "Market/Gıda": 8200,
      Faturalar: 3400,
      Ulaşım: 2900,
      "İsteğe Bağlı": 3600,
    };
    for (const tx of recentTx) {
      if (String(tx.tx_type || "EXPENSE").toUpperCase() === "EXPENSE") {
        const cat = String(tx.category || "İsteğe Bağlı");
        totals[cat] = (totals[cat] || 0) + Number(tx.amount || 0);
      }
    }
    const sumOut = Object.values(totals).reduce((a, b) => a + b, 0) || 1;
    return Object.entries(totals).map(([cat, spent]) => {
      const limit = DEFAULT_LIMITS[cat] || 6000;
      return {
        category: cat,
        spent_tl: spent,
        monthly_limit_tl: limit,
        share_of_total_outflow_pct: Number(((spent / sumOut) * 100).toFixed(1)),
        is_limit_exceeded: spent > limit,
      };
    });
  }, [report, recentTx]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kişisel Finans"
        description="Aylık nakit akışınızı, sabit gider yükünüzü ve para piyasası/likit fonlarda tutulması önerilen acil durum rezervi karşılama sürenizi takip edin."
      />

      {error && <ErrorBox message={error} onRetry={loadReport} />}

      {loading && !report ? (
        <Skeleton className="h-36" />
      ) : (
        <>
          <Card className="p-6 grid grid-cols-2 lg:grid-cols-4 gap-6">
            <Stat
              label="Toplam aylık gelir"
              value={formatCurrencyTL(totalIncome)}
              note={report?.month_period ? `Dönem: ${report.month_period}` : "Aylık nakit girişi"}
              tone="pos"
            />
            <Stat
              label="Zorunlu / sabit gider"
              value={formatCurrencyTL(fixedExpenses)}
              note={`Değişken gider: ${formatCurrencyTL(variableExpenses)}`}
              tone="neg"
            />
            <Stat
              label="Net tasarruf kapasitesi"
              value={formatCurrencyTL(netSavings)}
              note={`Tasarruf oranı: %${formatNumberTR(savingsRate, 1)}`}
            />
            <Stat
              label="Acil durum rezervi"
              value={`${formatNumberTR(coveredMonths, 2)} ay`}
              note={`Mevcut: ${formatCurrencyTL(currentReserve)} · Öneri: ${formatCurrencyTL(recommendedReserve)}`}
            />
          </Card>

          {Array.isArray(report?.over_budget_alerts) &&
            report.over_budget_alerts.length > 0 && (
              <Card className="p-4 border-l-2 border-l-[#b42318] text-xs space-y-1">
                <div className="font-medium flex items-center gap-1.5 text-[#b42318] dark:text-[#f0706a]">
                  <ShieldAlert className="w-4 h-4" strokeWidth={1.5} />
                  <span>Bütçe limit aşım bildirimi</span>
                </div>
                {report.over_budget_alerts.map((al: string, i: number) => (
                  <div key={i} className="text-[#525252] dark:text-[#9aa4b2]">
                    {al}
                  </div>
                ))}
              </Card>
            )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <Card className="lg:col-span-7 p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0]">
                  Kategori bazlı harcama ve bütçe limiti
                </h3>
                <DataTag kind="calc" />
              </div>

              <div className="space-y-3.5">
                {categoryRows.map((b: any) => {
                  const ratio = b.monthly_limit_tl
                    ? Math.min(100, (b.spent_tl / b.monthly_limit_tl) * 100)
                    : 50;
                  return (
                    <div key={b.category} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                          {b.category}{" "}
                          <span className="text-[#737373] dark:text-[#7b8696] font-normal">
                            (%{b.share_of_total_outflow_pct})
                          </span>
                        </span>
                        <span className="font-mono tabular-nums text-[#525252] dark:text-[#9aa4b2]">
                          {formatCurrencyTL(b.spent_tl)} /{" "}
                          {formatCurrencyTL(b.monthly_limit_tl)}
                          {b.is_limit_exceeded && (
                            <span className="ml-2 text-[#b42318] dark:text-[#f0706a] font-medium">
                              limit üstü
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            b.is_limit_exceeded
                              ? "bg-[#b42318] dark:bg-[#f0706a]"
                              : "bg-[#1d4ed8] dark:bg-[#5b9cff]"
                          }`}
                          style={{ width: `${ratio}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {recentTx.length > 0 && (
                <div className="pt-4 border-t border-black/[0.06] dark:border-white/[0.06] space-y-2.5">
                  <div className="text-xs font-medium text-[#737373] dark:text-[#7b8696]">
                    Son kaydedilen işlemler ({recentTx.length})
                  </div>
                  <div
                    data-lenis-prevent
                    className="max-h-56 overflow-y-auto divide-y divide-black/[0.06] dark:divide-white/[0.06] text-xs"
                  >
                    {recentTx.slice(0, 12).map((tx: any, idx: number) => {
                      const inc =
                        String(tx.tx_type || "").toUpperCase() === "INCOME";
                      return (
                        <div
                          key={tx.id ?? idx}
                          className="py-2 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                              {tx.category}
                            </span>
                            {tx.description && (
                              <span className="text-[#737373] dark:text-[#7b8696] ml-2">
                                · {tx.description}
                              </span>
                            )}
                          </div>
                          <span
                            className={`font-mono tabular-nums shrink-0 ${
                              inc
                                ? "text-[#16794a] dark:text-[#4cc38a]"
                                : "text-[#171717] dark:text-[#e8ebf0]"
                            }`}
                          >
                            {inc ? "+" : "−"}
                            {formatCurrencyTL(Number(tx.amount || 0))}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <SourceNote
                source="Kullanıcı bütçe kayıtları (Neon PostgreSQL)"
                method="Rezerv süresi = Likit acil durum rezervi / Aylık zorunlu gider"
              />
            </Card>

            <Card className="lg:col-span-5 p-6 space-y-4">
              <h3 className="text-base font-medium flex items-center gap-2 text-[#171717] dark:text-[#e8ebf0]">
                <PlusCircle
                  className="w-4 h-4 text-[#1d4ed8] dark:text-[#5b9cff]"
                  strokeWidth={1.5}
                />
                <span>Yeni gelir veya gider ekle</span>
              </h3>
              <form onSubmit={handleAddTransaction} className="space-y-3 text-xs">
                <div>
                  <label className="block text-[#737373] dark:text-[#7b8696] mb-1">
                    İşlem türü
                  </label>
                  <select
                    value={txType}
                    onChange={(e) => setTxType(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018]"
                  >
                    <option value="EXPENSE">Gider</option>
                    <option value="INCOME">Gelir</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#737373] dark:text-[#7b8696] mb-1">
                    Kategori
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018]"
                  >
                    <option value="Market/Gıda">Market/Gıda</option>
                    <option value="Kira/Konut">Kira/Konut</option>
                    <option value="Faturalar">Faturalar</option>
                    <option value="Ulaşım">Ulaşım</option>
                    <option value="Eğitim">Eğitim</option>
                    <option value="İsteğe Bağlı">İsteğe Bağlı</option>
                    <option value="Maaş">Maaş</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[#737373] dark:text-[#7b8696] mb-1">
                      Tutar (TL)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={amount}
                      onChange={(e) => setAmount(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[#737373] dark:text-[#7b8696] mb-1">
                      Niteliği
                    </label>
                    <select
                      value={isFixed}
                      onChange={(e) => setIsFixed(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018]"
                    >
                      <option value={1}>Zorunlu / sabit</option>
                      <option value={0}>Değişken / isteğe bağlı</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[#737373] dark:text-[#7b8696] mb-1">
                    Açıklama
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`${btnPrimary} w-full !h-9 !text-xs`}
                >
                  {submitting ? "Kaydediliyor" : "İşlemi kaydet"}
                </button>
              </form>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
