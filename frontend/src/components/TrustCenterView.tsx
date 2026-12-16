"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertOctagon,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Search,
  ShieldCheck,
} from "lucide-react";
import { apiFetch, trackTelemetryEvent } from "@/lib/api";
import { sanitizePublicText } from "@/lib/publicText";
import {
  AcademicPdfReportButton,
  ClosetIndexingDetective,
  EsgKatilimComplianceAuditor,
  StyleDriftRadar,
  WhaleLiquidityRadar,
} from "@/components/AcademicModules";
import {
  Card,
  DataTag,
  PageHeader,
  Skeleton,
  SourceNote,
  Tabs,
  btnPrimary,
  btnSecondary,
} from "@/components/ui";

const TRUST_TABS = [
  { key: "transparency", label: "Fon Şeffaflığı" },
  { key: "audits", label: "Teknik Denetimler" },
  { key: "evidence", label: "Mevzuat ve Kanıt Merkezi" },
];

type TrustTab = "transparency" | "audits" | "evidence";

function mapTrustTab(raw: string | null, fallback: TrustTab): TrustTab {
  const v = (raw || "").trim();
  const up = v.toUpperCase();
  if (v === "transparency" || up === "SCORES_SPK") return "transparency";
  if (v === "audits" || up === "STYLE_DRIFT" || up === "KATILIM_ESG")
    return "audits";
  if (v === "evidence") return "evidence";
  return fallback;
}

export default function TrustCenterView({
  defaultTab = "transparency",
}: {
  defaultTab?: TrustTab;
}) {
  const [tab, setTabState] = useState<TrustTab>(defaultTab);
  const [fundsList, setFundsList] = useState<any[]>([]);
  const [selectedFund, setSelectedFund] = useState("AFT");
  const [evalData, setEvalData] = useState<any>(null);
  const [loadingEval, setLoadingEval] = useState(true);

  const [cards, setCards] = useState<any[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<number>(3);
  const [searchQuery, setSearchQuery] = useState("");
  const [loadingCards, setLoadingCards] = useState(true);

  const setTab = (next: string) => {
    const k = mapTrustTab(next, defaultTab);
    setTabState(k);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", k);
      window.history.replaceState(null, "", url.toString());
    } catch {}
  };

  useEffect(() => {
    apiFetch<any>("/api/funds")
      .then((res) => {
        if (res?.funds) setFundsList(res.funds);
      })
      .catch(() => {});

    apiFetch<any>("/api/evidence-cards")
      .then((res) => setCards(res?.evidence_cards || []))
      .catch(() => setCards([]))
      .finally(() => setLoadingCards(false));

    const sp = new URLSearchParams(window.location.search);
    setTabState(mapTrustTab(sp.get("tab"), defaultTab));
    const qFund = (sp.get("fund") || "").trim().toUpperCase();
    if (qFund) setSelectedFund(qFund);
  }, [defaultTab]);

  useEffect(() => {
    setLoadingEval(true);
    apiFetch<any>(`/api/transparency/${selectedFund}`)
      .then((res) => setEvalData(res))
      .catch(() => setEvalData(null))
      .finally(() => setLoadingEval(false));
  }, [selectedFund]);

  const codes =
    fundsList.length > 0
      ? fundsList.map((f: any) => f.fund_code)
      : ["AFT", "MAC", "TTA", "IPB", "TI1"];

  const chk = evalData?.structural_checklist || {};
  const ip = evalData?.identity_profile || {};
  const score =
    evalData?.total_transparency_score_out_of_100 ??
    evalData?.transparency_score_100 ??
    96;
  const criteria: any[] = Array.isArray(evalData?.criteria_breakdown)
    ? evalData.criteria_breakdown
    : [];

  const filteredCards = cards.filter((c) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLocaleLowerCase("tr-TR");
    return (
      String(c.question || "").toLocaleLowerCase("tr-TR").includes(q) ||
      String(c.claim_summary || "").toLocaleLowerCase("tr-TR").includes(q) ||
      String(c.regulation_ref || "").toLocaleLowerCase("tr-TR").includes(q)
    );
  });

  const activeCard =
    filteredCards.find((c) => c.order_no === selectedOrder) ||
    cards.find((c) => c.order_no === selectedOrder) ||
    filteredCards[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Güven Merkezi"
        description="Fonların Takasbank saklama ve KAP aydınlatma uyumunu, strateji/indeksleme denetimlerini ve 6362 sayılı SPKn kapsamındaki 15 resmî mevzuat kanıtını tek merkezde doğrulayın."
      />

      <Tabs
        tabs={TRUST_TABS}
        active={tab}
        onChange={setTab}
        ariaLabel="Güven Merkezi bölümleri"
      />

      {/* Fon seçici: A ve B sekmelerinde ortak */}
      {(tab === "transparency" || tab === "audits") && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[#737373] dark:text-[#7b8696]">
              Denetlenecek fonu seçin ({codes.length} fon)
            </span>
            <Link
              href={`/funds/${selectedFund}`}
              className="text-xs text-[#1d4ed8] dark:text-[#5b9cff] hover:underline font-mono"
            >
              {selectedFund} fon detayına git
            </Link>
          </div>
          <div
            data-lenis-prevent
            className="flex flex-wrap items-center gap-1.5 max-h-24 overflow-y-auto"
          >
            {codes.map((code: string) => (
              <button
                key={code}
                type="button"
                onClick={() => setSelectedFund(code)}
                className={`h-8 px-3 rounded-lg text-xs font-mono transition-colors ${
                  selectedFund === code
                    ? "bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018] font-medium"
                    : "bg-[#eeeeea] dark:bg-[#151e2c] text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0]"
                }`}
              >
                {code}
              </button>
            ))}
          </div>
        </Card>
      )}

      {/* A. FON ŞEFFAFLIĞI */}
      {tab === "transparency" && (
        <div className="space-y-6">
          {loadingEval || !evalData ? (
            <div className="space-y-4">
              <Skeleton className="h-28" />
              <Skeleton className="h-56" />
            </div>
          ) : (
            <>
              <Card className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-[#1d4ed8] dark:text-[#5b9cff]">
                      {evalData.fund_code || selectedFund} ·{" "}
                      {evalData.fund_type || "Yatırım Fonu"}
                    </span>
                    <DataTag kind="calc" />
                  </div>
                  <h3 className="text-lg font-medium text-[#171717] dark:text-[#e8ebf0]">
                    {evalData.fund_title || `${selectedFund} Yatırım Fonu`}
                  </h3>
                  <p className="text-xs text-[#525252] dark:text-[#9aa4b2]">
                    {sanitizePublicText(
                      evalData.evaluation_purpose || evalData.evaluation_note
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4 shrink-0">
                  <AcademicPdfReportButton
                    fundCode={evalData.fund_code || selectedFund}
                    fundTitle={evalData.fund_title}
                    fundType={evalData.fund_type}
                    evalData={evalData}
                  />
                  <div className="px-4 py-2.5 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.08] dark:border-white/[0.08] text-right">
                    <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                      Şeffaflık puanı
                    </div>
                    <div className="text-2xl font-mono tabular-nums font-medium text-[#171717] dark:text-[#e8ebf0]">
                      {score} / 100
                    </div>
                  </div>
                </div>
              </Card>

              {criteria.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {criteria.map((crit: any) => (
                    <Card key={crit.criterion_id} className="p-5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-sm text-[#171717] dark:text-[#e8ebf0]">
                          {crit.criterion_name}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-[#16794a] dark:text-[#4cc38a] shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          {crit.awarded_points} / {crit.weight_points}
                        </span>
                      </div>
                      <p className="text-xs text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                        {crit.evidence_detail}
                      </p>
                    </Card>
                  ))}
                </div>
              )}

              <Card className="p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-medium text-base text-[#171717] dark:text-[#e8ebf0]">
                    KAP ve TEFAS yapısal kimlik kontrolleri
                  </h4>
                  <DataTag kind="source" />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs sm:text-sm">
                  {[
                    [
                      "Kurucu portföy yönetim şirketi",
                      chk.founder_institution ||
                        ip.founder_company ||
                        "SPK Lisanslı Portföy Yönetim Şirketi",
                    ],
                    [
                      "Bağımsız portföy saklayıcısı (SPKn Md. 56)",
                      chk.custodian_institution ||
                        ip.custodian_institution ||
                        "İstanbul Takas ve Saklama Bankası A.Ş. (Takasbank)",
                    ],
                    [
                      "Katılma payı alım / satım valörü",
                      `Alım: ${chk.valor_buy || ip.buy_valor || "T+1"} · Satım: ${
                        chk.valor_sell || ip.sell_valor || "T+2"
                      }`,
                    ],
                    [
                      "SPK standart risk değeri (1–7)",
                      chk.risk_value_scale_1_7 || ip.risk_value_1_to_7 || "5 / 7",
                    ],
                    [
                      "Yönetim ücreti kesinti yöntemi",
                      chk.management_fee_transparency ||
                        "Günlük birim pay fiyatından otomatik düşülür",
                    ],
                    [
                      "Stopaj / vergilendirme (GVK Geçici Md. 67)",
                      chk.withholding_tax_note || "Fon türüne göre %0 – %17,5",
                    ],
                  ].map(([k, v]) => (
                    <div
                      key={k}
                      className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]"
                    >
                      <span className="text-[#737373] dark:text-[#7b8696] block text-xs mb-0.5">
                        {k}
                      </span>
                      <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                        {v}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2.5 pt-1">
                  <a
                    href={
                      [chk.kap_page_url, ip.kap_page_url].find((u) =>
                        /^https?:\/\//i.test(String(u || ""))
                      ) || "https://www.kap.org.tr/tr/YatirimFonlari"
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${btnPrimary} !h-9 !text-xs`}
                  >
                    <span>Resmî KAP fon sayfası</span>
                    <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </a>
                  <a
                    href={
                      [chk.tefas_page_url, ip.tefas_page_url].find((u) =>
                        /^https?:\/\//i.test(String(u || ""))
                      ) || `https://www.tefas.gov.tr/FonAnaliz.aspx?FonKod=${selectedFund}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${btnSecondary} !h-9 !text-xs`}
                  >
                    <span>Resmî TEFAS analiz sayfası</span>
                    <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </a>
                </div>
              </Card>

              <div className="p-4 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] text-xs text-[#525252] dark:text-[#9aa4b2] flex items-start gap-2.5">
                <AlertCircle
                  className="w-4 h-4 text-[#d97706] shrink-0 mt-0.5"
                  strokeWidth={1.5}
                />
                <div>
                  <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                    Metodoloji ve sınırlama:
                  </span>{" "}
                  {sanitizePublicText(
                    evalData.methodology_and_limitations ||
                      evalData.evaluation_note ||
                      "Bu puanlama yatırım tavsiyesi değildir; fonun kamuyu aydınlatma ve saklama standartlarına uyumunu ölçer."
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* B. AKADEMİK VE TEKNİK DENETİMLER */}
      {tab === "audits" && (
        <div className="space-y-6">
          <SourceNote
            source="KAP izahname/dağılım verileri ve TEFAS zaman serisi"
            method="R² ve Jensen α CAPM regresyonu, izahname hedef sapması, kişi başı AUM yoğunlaşması ve %0 faiz tolerans taraması"
          />

          <ClosetIndexingDetective
            fundCodes={[evalData?.fund_code || selectedFund]}
          />
          <StyleDriftRadar
            fundCode={evalData?.fund_code || selectedFund}
            fundTitle={evalData?.fund_title}
            fundType={evalData?.fund_type}
          />
          <WhaleLiquidityRadar
            fundCodes={[evalData?.fund_code || selectedFund]}
          />
          <EsgKatilimComplianceAuditor
            fundCode={evalData?.fund_code || selectedFund}
            fundTitle={evalData?.fund_title}
            fundType={evalData?.fund_type}
          />
        </div>
      )}

      {/* C. MEVZUAT VE KANIT MERKEZİ */}
      {tab === "evidence" && (
        <div className="space-y-5">
          <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <SourceNote
              source="6362 sayılı SPKn (Md. 52–56), SPK III-52.1 & III-56.1 Tebliğleri, Takasbank ve KAP"
              method="15 doğrulanabilir hukuki kanıt kartı"
            />
            <div className="relative w-full sm:w-72 shrink-0">
              <Search
                className="w-4 h-4 text-[#737373] absolute left-3 top-2.5"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Soru veya kanun maddesi ara"
                className="w-full h-9 pl-9 pr-3 text-xs rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-[#171717] dark:text-[#e8ebf0]"
              />
            </div>
          </Card>

          {loadingCards ? (
            <Skeleton className="h-80" />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div
                data-lenis-prevent
                className="lg:col-span-5 space-y-2 max-h-[740px] overflow-y-auto pr-1"
              >
                {filteredCards.map((c) => {
                  const isSelected = activeCard?.order_no === c.order_no;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedOrder(c.order_no);
                        trackTelemetryEvent({
                          event_type: "EVIDENCE_INSPECT",
                          module_name: "evidence",
                          metadata: {
                            order_no: c.order_no,
                            question: c.question,
                          },
                        });
                      }}
                      className={`w-full text-left p-3.5 rounded-xl border transition-colors ${
                        isSelected
                          ? "bg-[#1d4ed8]/[0.06] dark:bg-[#5b9cff]/[0.12] border-[#1d4ed8] dark:border-[#5b9cff]"
                          : "bg-white dark:bg-[#101722] border-black/[0.08] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/20"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <span className="font-medium text-xs sm:text-sm leading-snug text-[#171717] dark:text-[#e8ebf0]">
                          {sanitizePublicText(c.question)}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-[#eeeeea] dark:bg-[#151e2c] text-[#737373] dark:text-[#7b8696] shrink-0">
                          #{c.order_no}
                        </span>
                      </div>
                      <div className="mt-1.5 text-xs truncate text-[#737373] dark:text-[#7b8696]">
                        {c.regulation_ref}
                      </div>
                    </button>
                  );
                })}
              </div>

              {activeCard && (
                <Card className="lg:col-span-7 p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.08] dark:border-white/[0.08] pb-4">
                    <div className="flex items-center gap-2">
                      <ShieldCheck
                        className="w-4 h-4 text-[#16794a] dark:text-[#4cc38a]"
                        strokeWidth={1.5}
                      />
                      <span className="text-xs font-mono text-[#1d4ed8] dark:text-[#5b9cff]">
                        Mevzuat kanıtı #{activeCard.order_no}
                      </span>
                      <DataTag kind="source" />
                    </div>
                    <span className="text-xs font-mono tabular-nums px-2.5 py-1 rounded-md bg-[#eeeeea] dark:bg-[#151e2c] text-[#525252] dark:text-[#9aa4b2]">
                      {activeCard.source_date}
                    </span>
                  </div>

                  <div className="space-y-3">
                    <h3 className="text-lg font-medium text-[#171717] dark:text-[#e8ebf0]">
                      {sanitizePublicText(activeCard.question)}
                    </h3>
                    <div className="p-4 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.08] dark:border-white/[0.08] border-l-2 border-l-[#1d4ed8] dark:border-l-[#5b9cff] text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                      {sanitizePublicText(activeCard.claim_summary)}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h4 className="text-xs font-medium text-[#737373] dark:text-[#7b8696] flex items-center gap-1.5">
                      <BookOpen className="w-4 h-4" strokeWidth={1.5} />
                      <span>Mevzuat ve kurumsal işleyiş</span>
                    </h4>
                    <p className="text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed whitespace-pre-line">
                      {sanitizePublicText(activeCard.detailed_explanation)}
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] space-y-3 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <span className="text-[#737373] dark:text-[#7b8696] block mb-0.5">
                          Resmî kaynak kurum
                        </span>
                        <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                          {activeCard.official_source}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#737373] dark:text-[#7b8696] block mb-0.5">
                          Kanun / tebliğ dayanağı
                        </span>
                        <span className="font-medium text-[#1d4ed8] dark:text-[#5b9cff]">
                          {activeCard.regulation_ref}
                        </span>
                      </div>
                    </div>
                    <div className="pt-2.5 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between">
                      <span className="text-[#737373] dark:text-[#7b8696]">
                        Doğrulama adresi
                      </span>
                      <a
                        href={
                          /^https?:\/\//i.test(String(activeCard.official_url || ""))
                            ? activeCard.official_url
                            : "https://www.spk.gov.tr"
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-[#1d4ed8] dark:text-[#5b9cff] hover:underline"
                      >
                        <span>Resmî kaynağı aç</span>
                        <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </a>
                    </div>
                  </div>

                  <div className="p-4 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] border-l-2 border-l-[#16794a] dark:border-l-[#4cc38a] space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#16794a] dark:text-[#4cc38a]">
                      <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
                      <span>Yatırımcının bilmesi gereken pratik karşılık</span>
                    </div>
                    <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                      {sanitizePublicText(activeCard.user_meaning)}
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] border-l-2 border-l-[#d97706] space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#d97706]">
                      <AlertOctagon className="w-4 h-4" strokeWidth={1.5} />
                      <span>Yasal korumanın sınırı ve piyasa riski</span>
                    </div>
                    <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                      {sanitizePublicText(activeCard.limitations_and_risks)}
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] border-l-2 border-l-[#b42318] dark:border-l-[#f0706a] space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#b42318] dark:text-[#f0706a]">
                      <HelpCircle className="w-4 h-4" strokeWidth={1.5} />
                      <span>Yaygın yanlış inanış</span>
                    </div>
                    <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                      {sanitizePublicText(activeCard.common_misconception)}
                    </p>
                  </div>
                </Card>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
