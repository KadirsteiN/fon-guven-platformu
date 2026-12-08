"use client";

import React, { useEffect, useMemo, useState } from "react";
import { apiFetch, formatCurrencyTL, formatNumberTR } from "@/lib/api";
import SvgLineChart from "@/components/SvgLineChart";
import {
  Card,
  DataTag,
  ErrorBox,
  PageHeader,
  PosNeg,
  Skeleton,
  SourceNote,
} from "@/components/ui";

export default function ScenariosPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    setError(null);
    apiFetch<any>("/api/scenarios/simulate", {
      method: "POST",
      body: JSON.stringify({ scenario_type: "ALL", params: {} }),
    })
      .then((res) => setData(res))
      .catch((e) => setError(e?.message || "Senaryo verileri alınamadı."))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const proj = data?.goal_projection_3_scenarios || {};
  const stress = data?.portfolio_stress_test || {};
  const shockExp = data?.unexpected_expense_shock || {};
  const sIncome = data?.cashflow_income_increase_scenario || {};
  const sExpense = data?.cashflow_expense_increase_scenario || {};

  const targetTl = Number(proj.target_amount_tl || 250000);

  const projChartData: any[] = useMemo(
    () =>
      (proj?.monthly_projection_series || []).map((m: any) => ({
        month_label: `${m.month_index}. ay`,
        principal_only_tl: Number(m.principal_only_tl || 0),
        pessimistic_tl: Number(m.pessimistic_tl || 0),
        base_expected_tl: Number(m.base_expected_tl || 0),
        optimistic_tl: Number(m.optimistic_tl || 0),
      })),
    [proj]
  );

  // months_to_reach_goal alanı API yanıtında yoksa seriden güvenli olarak türet
  const monthsToGoal = useMemo(() => {
    if (proj?.months_to_reach_goal) return proj.months_to_reach_goal;
    const findMonth = (key: string, fallback: number) => {
      const hit = (proj?.monthly_projection_series || []).find(
        (m: any) => Number(m[key] || 0) >= targetTl
      );
      return hit ? hit.month_index : fallback;
    };
    return {
      zero_return_months: findMonth("principal_only_tl", 17),
      pessimistic_months: findMonth("pessimistic_tl", 15),
      base_expected_months: findMonth("base_expected_tl", 13),
      optimistic_months: findMonth("optimistic_tl", 11),
    };
  }, [proj, targetTl]);

  // Hem route.ts (stress.scenarios) hem eski şema (stress.stress_test_table) uyumu
  const stressRows = useMemo(() => {
    if (Array.isArray(stress?.stress_test_table) && stress.stress_test_table.length > 0) {
      return stress.stress_test_table.map((r: any) => ({
        name: r.scenario_label,
        impactPct: Number(r.shock_pct || 0),
        impactTl: -Math.abs(Number(r.portfolio_loss_tl || 0)),
        note: `Şok sonrası portföy: ${formatCurrencyTL(r.portfolio_value_after_tl)} · Hedef gecikmesi: +${r.goal_delay_months} ay`,
      }));
    }
    if (Array.isArray(stress?.scenarios)) {
      return stress.scenarios.map((s: any) => ({
        name: s.shock_name,
        impactPct: Number(s.impact_pct || 0),
        impactTl: Number(s.impact_tl || 0),
        note: s.comment || "",
      }));
    }
    return [];
  }, [stress]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Finansal Senaryolar"
        description="Gelir ve gider değişimlerinin, beklenmedik harcama şoklarının ve farklı getiri varsayımlarının birikim hedefinize ulaşma süresine etkisini inceleyin."
        right={
          <span className="inline-flex items-center h-7 px-2.5 rounded-md font-mono text-xs border border-black/[0.1] dark:border-white/[0.12] bg-[#eeeeea] dark:bg-[#101722] text-[#525252] dark:text-[#9aa4b2]">
            Varsayımsal senaryo simülasyonu
          </span>
        }
      />

      {error && <ErrorBox message={error} onRetry={load} />}

      {loading && !data ? (
        <Skeleton className="h-64" />
      ) : data ? (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="p-5 space-y-2">
              <div className="text-xs font-medium text-[#16794a] dark:text-[#4cc38a]">
                Gelir +%15 senaryosu
              </div>
              <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                {sIncome?.interpretation ||
                  "Ek gelirin düzenli birikime yönlendirilmesi hedefe ulaşma süresini kısaltır."}
              </p>
            </Card>

            <Card className="p-5 space-y-2">
              <div className="text-xs font-medium text-[#b42318] dark:text-[#f0706a]">
                Gider +%20 senaryosu
              </div>
              <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                {sExpense?.interpretation ||
                  "Değişken giderlerdeki artış aylık tasarruf oranını daraltarak hedef süresini uzatır."}
              </p>
            </Card>

            <Card className="p-5 space-y-2">
              <div className="text-xs font-medium text-[#d97706]">
                {formatCurrencyTL(Number(shockExp?.shock_amount_tl || 35000))}{" "}
                beklenmedik gider şoku
              </div>
              {shockExp?.pre_shock && shockExp?.post_shock ? (
                <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                  Acil durum rezervi{" "}
                  <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                    {formatCurrencyTL(shockExp.pre_shock.emergency_reserve_tl)}
                  </span>{" "}
                  seviyesinden{" "}
                  <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                    {formatCurrencyTL(shockExp.post_shock.emergency_reserve_tl)}
                  </span>{" "}
                  seviyesine iner; yerine koyma süresi{" "}
                  {shockExp.post_shock.months_to_replenish_from_savings} aydır.
                </p>
              ) : (
                <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                  {shockExp?.interpretation ||
                    "Likit para piyasası fonundaki acil durum rezervi uzun vadeli fonları bozmadan şoku karşılar."}
                </p>
              )}
            </Card>
          </div>

          {/* Birikim Projeksiyonu */}
          <Card className="p-6 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0]">
                    {formatCurrencyTL(targetTl)} birikim hedefi büyüme projeksiyonu
                  </h3>
                  <DataTag kind="calc" />
                </div>
                <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                  Düzenli aylık katkı altında sadece anapara, kötümser, baz ve iyimser getiri eğrileri
                </p>
              </div>

              <div className="flex flex-wrap gap-2 text-xs font-mono tabular-nums">
                <span className="px-2.5 py-1 rounded-md bg-[#eeeeea] dark:bg-[#151e2c] text-[#525252] dark:text-[#9aa4b2]">
                  %0 getiri: {monthsToGoal.zero_return_months} ay
                </span>
                <span className="px-2.5 py-1 rounded-md bg-[#d97706]/[0.1] text-[#b45309] dark:text-[#fbbf24]">
                  Kötümser: {monthsToGoal.pessimistic_months} ay
                </span>
                <span className="px-2.5 py-1 rounded-md bg-[#1d4ed8]/[0.1] text-[#1d4ed8] dark:text-[#5b9cff]">
                  Baz: {monthsToGoal.base_expected_months} ay
                </span>
                <span className="px-2.5 py-1 rounded-md bg-[#16794a]/[0.1] text-[#16794a] dark:text-[#4cc38a]">
                  İyimser: {monthsToGoal.optimistic_months} ay
                </span>
              </div>
            </div>

            {projChartData.length > 0 && (
              <div className="[&_svg]:w-full">
                <SvgLineChart
                  data={projChartData}
                  xKey="month_label"
                  yUnit=" TL"
                  referenceLineValue={targetTl}
                  referenceLineLabel={`Hedef: ${formatCurrencyTL(targetTl)}`}
                  series={[
                    {
                      key: "principal_only_tl",
                      label: "Sadece anapara",
                      color: "#7b8696",
                    },
                    {
                      key: "pessimistic_tl",
                      label: "Kötümser",
                      color: "#d97706",
                    },
                    {
                      key: "base_expected_tl",
                      label: "Baz senaryo",
                      color: "#5b9cff",
                    },
                    {
                      key: "optimistic_tl",
                      label: "İyimser",
                      color: "#4cc38a",
                    },
                  ]}
                />
              </div>
            )}

            <SourceNote
              source="Senaryo projeksiyon motoru"
              method="Gelecek getirisi taahhüdü değildir; sabit aylık katkı altında bileşik büyüme varsayımıdır"
            />
          </Card>

          {/* Portföy Stres Testi Tablosu */}
          {stressRows.length > 0 && (
            <Card className="overflow-hidden">
              <div className="px-6 py-4 border-b border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between">
                <h3 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0]">
                  Portföy şok ve stres testi senaryoları
                </h3>
                <DataTag kind="calc" />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[640px]">
                  <thead>
                    <tr className="text-xs text-[#737373] dark:text-[#7b8696] border-b border-black/[0.08] dark:border-white/[0.08] bg-[#f6f6f3]/60 dark:bg-white/[0.02]">
                      <th className="py-3 px-6 text-left font-normal">Senaryo</th>
                      <th className="py-3 px-4 text-right font-normal">Etki (%)</th>
                      <th className="py-3 px-4 text-right font-normal">Tutar etkisi</th>
                      <th className="py-3 px-6 text-left font-normal">Değerlendirme</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                    {stressRows.map((row: any, i: number) => (
                      <tr key={i}>
                        <td className="py-3 px-6 font-medium">{row.name}</td>
                        <td className="py-3 px-4 text-right font-mono text-xs">
                          <PosNeg value={row.impactPct}>
                            {row.impactPct > 0 ? "+" : ""}
                            %{formatNumberTR(row.impactPct, 2)}
                          </PosNeg>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                          <PosNeg value={row.impactTl}>
                            {row.impactTl > 0 ? "+" : ""}
                            {formatCurrencyTL(row.impactTl)}
                          </PosNeg>
                        </td>
                        <td className="py-3 px-6 text-xs text-[#525252] dark:text-[#9aa4b2]">
                          {row.note}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      ) : null}
    </div>
  );
}
