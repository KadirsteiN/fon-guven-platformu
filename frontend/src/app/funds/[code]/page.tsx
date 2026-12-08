"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  GitCompare,
  Briefcase,
  ExternalLink,
  FileText,
  ShieldCheck,
} from "lucide-react";
import { apiFetch, formatCurrencyTL, formatNumberTR, trackTelemetryEvent } from "@/lib/api";
import { fundGroup, signedPct } from "@/lib/marketData";
import { sanitizePublicText } from "@/lib/publicText";
import SvgLineChart from "@/components/SvgLineChart";
import RealReturnSimulator from "@/components/RealReturnSimulator";
import {
  AcademicPdfReportButton,
  ClosetIndexingDetective,
  EsgKatilimComplianceAuditor,
  HistoricalStressTestLab,
  ManagementFeeErosionCard,
  MonthlyReturnsHeatmap,
  SpkRiskProfileMatcher,
  StyleDriftRadar,
  UnderwaterDrawdownChart,
  WhaleLiquidityRadar,
} from "@/components/AcademicModules";
import AnimatedList from "@/components/motion/AnimatedList";
import {
  Card,
  DataTag,
  ErrorBox,
  PosNeg,
  Skeleton,
  SourceNote,
  Stat,
  Tabs,
  btnPrimary,
  btnSecondary,
  useTabParam,
} from "@/components/ui";

const DETAIL_TABS = [
  { key: "overview", label: "Genel Bakış" },
  { key: "performance", label: "Performans" },
  { key: "risk", label: "Risk" },
  { key: "costs", label: "Maliyetler" },
  { key: "transparency", label: "Şeffaflık" },
  { key: "documents", label: "Belgeler ve Bültenler" },
];

type RangeKey = "1M" | "3M" | "6M" | "1Y";

function isoMinusDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export default function FundDetailPage() {
  const params = useParams<{ code: string }>();
  const code = String(params?.code || "AFT").trim().toUpperCase();

  const [tab, setTab] = useTabParam(
    DETAIL_TABS.map((t) => t.key),
    "overview"
  );
  const [rangeKey, setRangeKey] = useState<RangeKey>("6M");
  const [fundDetail, setFundDetail] = useState<any>(null);
  const [transparency, setTransparency] = useState<any>(null);
  const [compareData, setCompareData] = useState<any>(null);
  const [bulletins, setBulletins] = useState<any[]>([]);
  const [selectedBulletin, setSelectedBulletin] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async (rk: RangeKey = rangeKey) => {
    setLoading(true);
    setError(null);
    try {
      const [fd, tr, bl] = await Promise.all([
        apiFetch<any>(`/api/funds/${code}`),
        apiFetch<any>(`/api/transparency/${code}`).catch(() => null),
        apiFetch<any>("/api/bulletins").catch(() => ({ bulletins: [] })),
      ]);

      const newestDate: string =
        fd?.newest?.date || new Date().toISOString().slice(0, 10);
      const days = rk === "1M" ? 30 : rk === "3M" ? 90 : rk === "6M" ? 180 : 365;
      const startDate = isoMinusDays(newestDate, days);

      const cmp = await apiFetch<any>("/api/analytics/compare", {
        method: "POST",
        body: JSON.stringify({
          fund_codes: [code],
          start_date: startDate,
          end_date: newestDate,
        }),
      });

      setFundDetail(fd);
      setTransparency(tr);
      setCompareData(cmp);

      const allB: any[] = bl?.bulletins || [];
      const matching = allB.filter(
        (b) => String(b.fund_code || "").toUpperCase() === code
      );
      const list = matching.length > 0 ? matching : allB.slice(0, 6);
      setBulletins(list);
      setSelectedBulletin(list[0] || null);

      trackTelemetryEvent({
        event_type: "ANALYTICS_QUERY",
        module_name: "fund_detail",
        fund_code: code,
        date_range_label: rk,
      });
    } catch (e: any) {
      setError(e?.message || "Fon verileri alınamadı.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll(rangeKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, rangeKey]);

  const summary = compareData?.funds_summary?.[0] || null;
  const dailySeries: any[] = compareData?.daily_series || [];
  const newestRow = fundDetail?.newest || null;

  const chartData = useMemo(
    () =>
      dailySeries.map((d: any) => ({
        date: d.date,
        [code]: d.normalized?.[code],
      })),
    [dailySeries, code]
  );

  const sc = transparency?.structural_checklist || {};
  const ip = transparency?.identity_profile || {};
  const founder =
    ip.founder_company || sc.founder_institution || "SPK Lisanslı Portföy Yönetim Şirketi";
  const custodian =
    ip.custodian_institution ||
    sc.custodian_institution ||
    "İstanbul Takas ve Saklama Bankası A.Ş. (Takasbank)";
  const riskLabel = ip.risk_value_1_to_7 || sc.risk_value_scale_1_7 || "5 / 7";
  const buyValor = ip.buy_valor || sc.valor_buy || "T+1";
  const sellValor = ip.sell_valor || sc.valor_sell || "T+2";
  const feeText =
    sc.management_fee_transparency || "Yıllık %1,95 (günlük birim pay fiyatından düşülür)";
  const taxNote =
    sc.withholding_tax_note || "Fon türüne göre GVK Geçici Md. 67 kapsamında %0 – %17,5";
  const score =
    Number(
      transparency?.total_transparency_score_out_of_100 ??
        transparency?.transparency_score_100 ??
        96
    ) || 96;
  const criteria: any[] = Array.isArray(transparency?.criteria_breakdown)
    ? transparency.criteria_breakdown
    : [
        {
          criterion_id: "C1",
          criterion_name: "Takasbank saklama ve varlık ayrılığı (SPKn Md. 53 & 56)",
          weight_points: 30,
          awarded_points: 30,
          evidence_detail: "Fon varlıkları kurucu şirketten ayrı olarak Takasbank nezdinde saklanır.",
        },
        {
          criterion_id: "C2",
          criterion_name: "KAP sürekli bilgilendirme, izahname ve YBF erişimi",
          weight_points: 25,
          awarded_points: 24,
          evidence_detail: "İzahname, Yatırımcı Bilgi Formu ve periyodik raporlar KAP üzerinde yayımlanır.",
        },
        {
          criterion_id: "C3",
          criterion_name: "TEFAS günlük fiyat, yatırımcı sayısı ve portföy serisi",
          weight_points: 25,
          awarded_points: 25,
          evidence_detail: "Günlük birim pay fiyatı, toplam değer ve yatırımcı sayısı serisi kesintisizdir.",
        },
        {
          criterion_id: "C4",
          criterion_name: "Yönetim ücreti, valör ve stopaj beyanı",
          weight_points: 20,
          awarded_points: 17,
          evidence_detail: "Toplam gider oranı, alım/satım valörleri ve stopaj rejimi açıkça ilan edilmiştir.",
        },
      ];

  const feePctMatch = String(feeText).match(/%\s*(\d+(?:[.,]\d+)?)/);
  const parsedFeePct = feePctMatch ? Number(feePctMatch[1].replace(",", ".")) : 2.0;

  const costRows = useMemo(() => {
    const base = 100000;
    const grossAnnual = 0.25; // referans yıllık %25 brüt büyüme varsayımıyla saf ücret etkisi gösterimi
    return [1, 3, 5, 10].map((yr) => {
      const noFee = base * Math.pow(1 + grossAnnual, yr);
      const withFee = base * Math.pow(1 + grossAnnual - parsedFeePct / 100, yr);
      return {
        yr,
        noFee,
        withFee,
        diff: noFee - withFee,
      };
    });
  }, [parsedFeePct]);

  const rangeLabel = summary
    ? `${summary.actual_start_date} → ${summary.actual_end_date}`
    : "";

  return (
    <div className="space-y-6">
      {/* Üst başlık ve aksiyonlar */}
      <div className="space-y-4">
        <Link
          href="/funds"
          className="inline-flex items-center gap-1.5 text-xs text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Fonları Keşfet listesine dön</span>
        </Link>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs px-2 py-0.5 rounded bg-[#eeeeea] dark:bg-[#151e2c] text-[#171717] dark:text-[#e8ebf0] border border-black/[0.08] dark:border-white/[0.08]">
                {code}
              </span>
              {fundDetail?.fund_type && (
                <span className="text-xs text-[#737373] dark:text-[#7b8696]">
                  {fundGroup(fundDetail.fund_type)} · {fundDetail.fund_type}
                </span>
              )}
            </div>
            <h2 className="text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0]">
              {fundDetail?.fund_title || `${code} Yatırım Fonu`}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              href={`/analytics?tab=performance&funds=${code},MAC,TI1`}
              className={`${btnSecondary} !h-9 !text-xs`}
            >
              <GitCompare className="w-3.5 h-3.5" strokeWidth={1.5} />
              Analizde karşılaştır
            </Link>
            <Link
              href={`/baskets?add=${code}`}
              className={`${btnPrimary} !h-9 !text-xs`}
            >
              <Briefcase className="w-3.5 h-3.5" strokeWidth={1.5} />
              Sanal portföye ekle
            </Link>
          </div>
        </div>
      </div>

      {error && <ErrorBox message={error} onRetry={() => loadAll(rangeKey)} />}

      {/* 6 sekme */}
      <Tabs
        tabs={DETAIL_TABS}
        active={tab}
        onChange={setTab}
        ariaLabel="Fon detay sekmeleri"
      />

      {/* Dönem seçici (Performans, Risk ve Genel Bakış için ortak kontrol) */}
      {(tab === "overview" || tab === "performance" || tab === "risk") && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SourceNote
            source="TEFAS (Neon PostgreSQL)"
            range={rangeLabel}
            method="Baz 100 = (Fiyat_t / Fiyat_0) × 100"
          />
          <div className="inline-flex rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-white dark:bg-[#101722] p-0.5">
            {(
              [
                ["1M", "1 Ay"],
                ["3M", "3 Ay"],
                ["6M", "6 Ay"],
                ["1Y", "1 Yıl"],
              ] as Array<[RangeKey, string]>
            ).map(([rk, lbl]) => (
              <button
                key={rk}
                type="button"
                onClick={() => setRangeKey(rk)}
                className={`h-7 px-2.5 rounded-md text-xs font-mono transition-colors ${
                  rangeKey === rk
                    ? "bg-[#171717] text-white dark:bg-[#e8ebf0] dark:text-[#0b1018] font-medium"
                    : "text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0]"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 1. GENEL BAKIŞ */}
      {tab === "overview" && (
        <div className="space-y-6">
          <Card className="p-6 grid grid-cols-2 lg:grid-cols-4 gap-6">
            {loading && !summary ? (
              Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-16" />
              ))
            ) : (
              <>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#737373] dark:text-[#7b8696]">
                      Son birim pay fiyatı
                    </span>
                    <DataTag kind="source" />
                  </div>
                  <div className="text-2xl font-medium tracking-[-0.02em] tabular-nums">
                    {newestRow?.price
                      ? `${Number(newestRow.price).toFixed(6).replace(".", ",")} TL`
                      : summary?.end_price
                      ? `${Number(summary.end_price).toFixed(6).replace(".", ",")} TL`
                      : "—"}
                  </div>
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    {newestRow?.date || summary?.actual_end_date || ""}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#737373] dark:text-[#7b8696]">
                      Dönem getirisi
                    </span>
                    <DataTag kind="calc" />
                  </div>
                  <div className="text-2xl font-medium tracking-[-0.02em] tabular-nums">
                    {summary ? (
                      <PosNeg value={summary.return_pct}>
                        {signedPct(summary.return_pct)}
                      </PosNeg>
                    ) : (
                      "—"
                    )}
                  </div>
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    {summary?.trading_days_count || 0} işlem günü
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#737373] dark:text-[#7b8696]">
                      Azami düşüş (MDD)
                    </span>
                    <DataTag kind="calc" />
                  </div>
                  <div className="text-2xl font-medium tracking-[-0.02em] tabular-nums text-[#b42318] dark:text-[#f0706a]">
                    {summary
                      ? `−%${formatNumberTR(Math.abs(summary.max_drawdown_pct), 2)}`
                      : "—"}
                  </div>
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    Dönem içi zirveden dibe
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#737373] dark:text-[#7b8696]">
                      Şeffaflık puanı
                    </span>
                    <DataTag kind="calc" />
                  </div>
                  <div className="text-2xl font-medium tracking-[-0.02em] tabular-nums">
                    {score} / 100
                  </div>
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    Risk değeri: {riskLabel}
                  </div>
                </div>
              </>
            )}
          </Card>

          <div className="grid lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] gap-6">
            <Card className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                    100 bazlı performans seyri
                  </h3>
                  <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                    Dönem başındaki 100 birimlik yatırımın işlem günlerine göre değeri
                  </p>
                </div>
                <DataTag kind="calc" />
              </div>
              {chartData.length > 0 ? (
                <div className="[&_svg]:w-full">
                  <SvgLineChart
                    data={chartData}
                    xKey="date"
                    height={270}
                    series={[{ key: code, label: code, color: "#5b9cff" }]}
                    referenceLineValue={100}
                    referenceLineLabel="Baz 100"
                  />
                </div>
              ) : (
                <Skeleton className="h-64" />
              )}
            </Card>

            <Card className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                  Yapısal kimlik özeti
                </h3>
                <DataTag kind="source" />
              </div>
              <dl className="divide-y divide-black/[0.06] dark:divide-white/[0.06] text-xs">
                {[
                  ["Kurucu portföy şirketi", founder],
                  ["Saklayıcı kuruluş", custodian],
                  ["SPK risk değeri", String(riskLabel)],
                  ["Alım / satım valörü", `${buyValor} / ${sellValor}`],
                  [
                    "Yatırımcı sayısı",
                    newestRow?.investor_count
                      ? Number(newestRow.investor_count).toLocaleString("tr-TR")
                      : "—",
                  ],
                  [
                    "Fon toplam değeri",
                    newestRow?.total_value
                      ? formatCurrencyTL(Number(newestRow.total_value))
                      : "—",
                  ],
                ].map(([k, v]) => (
                  <div key={k} className="py-2.5 flex items-start justify-between gap-3">
                    <dt className="text-[#737373] dark:text-[#7b8696]">{k}</dt>
                    <dd className="text-right font-medium text-[#171717] dark:text-[#e8ebf0] tabular-nums">
                      {v}
                    </dd>
                  </div>
                ))}
              </dl>
            </Card>
          </div>
        </div>
      )}

      {/* 2. PERFORMANS */}
      {tab === "performance" && (
        <div className="space-y-6">
          <Card className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                  Normalleştirilmiş zaman serisi (Baz 100)
                </h3>
                <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                  Başlangıç fiyatı:{" "}
                  {summary
                    ? `${Number(summary.start_price).toFixed(6).replace(".", ",")} TL`
                    : "—"}{" "}
                  · Bitiş fiyatı:{" "}
                  {summary
                    ? `${Number(summary.end_price).toFixed(6).replace(".", ",")} TL`
                    : "—"}
                </p>
              </div>
              <DataTag kind="calc" />
            </div>
            {chartData.length > 0 ? (
              <div className="[&_svg]:w-full">
                <SvgLineChart
                  data={chartData}
                  xKey="date"
                  height={290}
                  series={[{ key: code, label: code, color: "#5b9cff" }]}
                  referenceLineValue={100}
                  referenceLineLabel="Baz 100"
                />
              </div>
            ) : (
              <Skeleton className="h-64" />
            )}
          </Card>

          <RealReturnSimulator
            fundCodes={[code]}
            startDate={summary?.actual_start_date || "2026-01-03"}
            endDate={summary?.actual_end_date || "2026-10-16"}
            fundsSummary={compareData?.funds_summary}
            dailySeries={dailySeries}
            periodReturnPct={summary?.return_pct}
            defaultOpen={true}
          />

          <MonthlyReturnsHeatmap
            fundCodes={[code]}
            fundsSummary={compareData?.funds_summary}
          />
        </div>
      )}

      {/* 3. RİSK */}
      {tab === "risk" && (
        <div className="space-y-6">
          <Card className="p-6 grid grid-cols-2 lg:grid-cols-4 gap-6">
            <Stat
              label="Azami düşüş (MDD)"
              value={
                summary
                  ? `−%${formatNumberTR(Math.abs(summary.max_drawdown_pct), 2)}`
                  : "—"
              }
              note="Zirveden dibe en yüksek gerileme"
              tone="neg"
            />
            <Stat
              label="Yıllıklandırılmış volatilite"
              value={
                summary
                  ? `%${formatNumberTR(summary.annualized_volatility_pct, 2)}`
                  : "—"
              }
              note="Günlük σ × √252 işlem günü"
            />
            <Stat
              label="Günlük volatilite"
              value={
                summary ? `%${formatNumberTR(summary.daily_volatility_pct, 2)}` : "—"
              }
              note="Günlük yüzdesel değişim standart sapması"
            />
            <Stat
              label="Beyan edilen SPK risk değeri"
              value={String(riskLabel)}
              note="Yatırımcı Bilgi Formu ölçeği (1–7)"
            />
          </Card>

          <UnderwaterDrawdownChart fundCodes={[code]} dailySeries={dailySeries} />
          <HistoricalStressTestLab fundCodes={[code]} />
          <SpkRiskProfileMatcher fundCodes={[code]} />
        </div>
      )}

      {/* 4. MALİYETLER */}
      {tab === "costs" && (
        <div className="space-y-6">
          <Card className="p-6 grid md:grid-cols-3 gap-6">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#737373] dark:text-[#7b8696]">
                  Yönetim ücreti (TGO)
                </span>
                <DataTag kind="source" />
              </div>
              <div className="text-base font-medium text-[#171717] dark:text-[#e8ebf0]">
                {feeText}
              </div>
              <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                TEFAS birim pay fiyatları yönetim ücreti düşülmüş net fiyatlardır.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#737373] dark:text-[#7b8696]">
                  Alım ve satım valörü
                </span>
                <DataTag kind="source" />
              </div>
              <div className="text-base font-medium font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0]">
                Alım {buyValor} · Satım {sellValor}
              </div>
              <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                Valör günlerinde nakit bekleme maliyeti oluşabilir.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#737373] dark:text-[#7b8696]">
                  Stopaj rejimi
                </span>
                <DataTag kind="source" />
              </div>
              <div className="text-base font-medium text-[#171717] dark:text-[#e8ebf0]">
                {taxNote}
              </div>
              <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                Stopaj yalnızca kâr üzerinden satış anında aracı kurumca kesilir.
              </p>
            </div>
          </Card>

          <Card className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                  100.000 TL başlangıç tutarında uzun vadeli yönetim ücreti etkisi
                </h3>
                <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                  Yıllık %25 sabit brüt getiri varsayımı altında %{formatNumberTR(parsedFeePct, 2)} yönetim ücretinin birikimli farkı
                </p>
              </div>
              <DataTag kind="calc" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-[#737373] dark:text-[#7b8696] border-b border-black/[0.08] dark:border-white/[0.08]">
                    <th className="py-2.5 text-left font-normal">Süre</th>
                    <th className="py-2.5 text-right font-normal">Ücretsiz teorik birikim</th>
                    <th className="py-2.5 text-right font-normal">Ücret düşülmüş birikim</th>
                    <th className="py-2.5 text-right font-normal">Bileşik ücret farkı</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                  {costRows.map((r) => (
                    <tr key={r.yr}>
                      <td className="py-2.5 font-mono text-xs">{r.yr} yıl</td>
                      <td className="py-2.5 text-right tabular-nums">
                        {formatCurrencyTL(r.noFee)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums">
                        {formatCurrencyTL(r.withFee)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-[#b42318] dark:text-[#f0706a]">
                        −{formatCurrencyTL(r.diff)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <ManagementFeeErosionCard
            fundCodes={[code]}
            fundsSummary={compareData?.funds_summary}
          />
        </div>
      )}

      {/* 5. ŞEFFAFLIK */}
      {tab === "transparency" && (
        <div className="space-y-6">
          <Card className="p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ShieldCheck
                    className="w-4 h-4 text-[#16794a] dark:text-[#4cc38a]"
                    strokeWidth={1.5}
                  />
                  <span className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                    Yapısal şeffaflık değerlendirmesi: {score} / 100
                  </span>
                  <DataTag kind="calc" />
                </div>
                <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                  Bu puan getiri tahmini içermez; Takasbank saklama, KAP kamuyu aydınlatma ve TEFAS veri sürekliliğini ölçer.
                </p>
              </div>
              <AcademicPdfReportButton
                fundCode={code}
                fundTitle={fundDetail?.fund_title}
                fundType={fundDetail?.fund_type}
                evalData={transparency}
                periodReturnPct={summary?.return_pct}
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              {criteria.map((c: any) => (
                <div
                  key={c.criterion_id}
                  className="rounded-lg border border-black/[0.08] dark:border-white/[0.08] bg-[#f6f6f3] dark:bg-[#0b1018] p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                      {c.criterion_name}
                    </span>
                    <span className="font-mono tabular-nums text-[#16794a] dark:text-[#4cc38a] shrink-0">
                      {c.awarded_points} / {c.weight_points}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#525252] dark:text-[#9aa4b2]">
                    {c.evidence_detail}
                  </p>
                </div>
              ))}
            </div>
          </Card>

          <StyleDriftRadar
            fundCode={code}
            fundTitle={fundDetail?.fund_title}
            fundType={fundDetail?.fund_type}
          />
          <ClosetIndexingDetective
            fundCodes={[code]}
            fundsSummary={compareData?.funds_summary}
          />
          <WhaleLiquidityRadar
            fundCodes={[code]}
            fundsSummary={compareData?.funds_summary}
          />
          <EsgKatilimComplianceAuditor
            fundCode={code}
            fundTitle={fundDetail?.fund_title}
            fundType={fundDetail?.fund_type}
          />
        </div>
      )}

      {/* 6. BELGELER VE BÜLTENLER */}
      {tab === "documents" && (
        <div className="space-y-6">
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                Resmî doğrulama bağlantıları
              </h3>
              <DataTag kind="source" />
            </div>
            <div className="grid sm:grid-cols-3 gap-3 text-sm">
              <a
                href={
                  ip.tefas_page_url ||
                  sc.tefas_page_url ||
                  `https://www.tefas.gov.tr/FonAnaliz.aspx?FonKod=${code}`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between rounded-lg border border-black/[0.08] dark:border-white/[0.08] p-3.5 hover:border-black/[0.18] dark:hover:border-white/[0.18] transition-colors"
              >
                <div>
                  <div className="font-medium">TEFAS fon sayfası</div>
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    tefas.gov.tr · {code}
                  </div>
                </div>
                <ExternalLink className="w-4 h-4 text-[#737373]" strokeWidth={1.5} />
              </a>

              <a
                href={
                  ip.kap_page_url ||
                  sc.kap_page_url ||
                  "https://www.kap.org.tr/tr/YatirimFonlari"
                }
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between rounded-lg border border-black/[0.08] dark:border-white/[0.08] p-3.5 hover:border-black/[0.18] dark:hover:border-white/[0.18] transition-colors"
              >
                <div>
                  <div className="font-medium">KAP fon bildirimleri</div>
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    İzahname, YBF ve dağılım raporları
                  </div>
                </div>
                <ExternalLink className="w-4 h-4 text-[#737373]" strokeWidth={1.5} />
              </a>

              <Link
                href="/evidence"
                className="flex items-center justify-between rounded-lg border border-black/[0.08] dark:border-white/[0.08] p-3.5 hover:border-black/[0.18] dark:hover:border-white/[0.18] transition-colors"
              >
                <div>
                  <div className="font-medium">SPKn Md. 52–56 kanıtları</div>
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    Takasbank varlık ayrılığı rehberi
                  </div>
                </div>
                <ArrowUpRight className="w-4 h-4 text-[#737373]" strokeWidth={1.5} />
              </Link>
            </div>
          </Card>

          <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-6">
            <Card className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
              <div className="p-4 flex items-center justify-between">
                <span className="text-sm font-medium">İlgili fon bültenleri</span>
                <Link
                  href="/bulletins"
                  className="text-xs text-[#1d4ed8] dark:text-[#5b9cff] hover:underline"
                >
                  Tüm bültenler
                </Link>
              </div>
              {bulletins.length === 0 ? (
                <div className="p-5 text-sm text-[#737373] dark:text-[#7b8696]">
                  Kayıtlı bülten bulunamadı.
                </div>
              ) : (
                <AnimatedList
                  items={bulletins}
                  keyOf={(b) => b.id}
                  className="divide-y divide-black/[0.06] dark:divide-white/[0.06]"
                  renderItem={(b) => {
                    const active = selectedBulletin?.id === b.id;
                    return (
                      <button
                        type="button"
                        onClick={() => setSelectedBulletin(b)}
                        className={`w-full text-left p-4 transition-colors ${
                          active
                            ? "bg-black/[0.04] dark:bg-white/[0.06]"
                            : "hover:bg-black/[0.025] dark:hover:bg-white/[0.03]"
                        }`}
                      >
                        <div className="font-mono text-[11px] text-[#737373] dark:text-[#7b8696]">
                          {b.fund_code || "Genel"} · {b.period_covered} · {b.publish_date}
                        </div>
                        <div className="mt-1 text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                          {sanitizePublicText(b.title)}
                        </div>
                      </button>
                    );
                  }}
                />
              )}
            </Card>

            <Card className="p-5 space-y-4">
              {selectedBulletin ? (
                <>
                  <div className="space-y-1 border-b border-black/[0.06] dark:border-white/[0.06] pb-3">
                    <div className="flex items-center gap-2 font-mono text-[11px] text-[#737373] dark:text-[#7b8696]">
                      <FileText className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>{selectedBulletin.source_institution}</span>
                      <span>·</span>
                      <span>{selectedBulletin.period_covered}</span>
                    </div>
                    <h4 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0]">
                      {sanitizePublicText(selectedBulletin.title)}
                    </h4>
                  </div>

                  <p className="text-sm leading-relaxed text-[#525252] dark:text-[#9aa4b2]">
                    {sanitizePublicText(
                      selectedBulletin.ai_summary?.document_overview ||
                        selectedBulletin.ai_summary?.document_purpose ||
                        selectedBulletin.raw_text ||
                        "Bu belge için özet metin Bilgi Merkezi üzerinden incelenebilir."
                    )}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <Link
                      href={`/bulletins?id=${selectedBulletin.id}`}
                      className={`${btnSecondary} !h-8 !text-xs`}
                    >
                      7 başlıklı tam özeti aç
                    </Link>
                    {selectedBulletin.original_url && (
                      <a
                        href={selectedBulletin.original_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-[#1d4ed8] dark:text-[#5b9cff] hover:underline"
                      >
                        Resmî belge bağlantısı
                        <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </a>
                    )}
                  </div>
                </>
              ) : (
                <div className="text-sm text-[#737373] dark:text-[#7b8696]">
                  İncelemek için soldan bir bülten seçin.
                </div>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
