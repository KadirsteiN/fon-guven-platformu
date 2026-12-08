"use client";

import React, { useEffect, useState } from "react";
import {
  FileSearch,
  CheckCircle2,
  ExternalLink,
  AlertCircle,
  Shield,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  StyleDriftRadar,
  ClosetIndexingDetective,
  AcademicPdfReportButton,
  EsgKatilimComplianceAuditor,
  WhaleLiquidityRadar,
} from "@/components/AcademicModules";

export default function TransparencyPage() {
  const [fundsList, setFundsList] = useState<any[]>([]);
  const [selectedFund, setSelectedFund] = useState("AFT");
  const [evalData, setEvalData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"SCORES_SPK" | "STYLE_DRIFT" | "KATILIM_ESG">(
    "SCORES_SPK"
  );

  useEffect(() => {
    apiFetch<any>("/api/funds").then((res) => {
      if (res?.funds) setFundsList(res.funds);
    });
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const qTab = (sp.get("tab") || "").trim().toUpperCase();
      if (qTab === "SCORES_SPK" || qTab === "STYLE_DRIFT" || qTab === "KATILIM_ESG") {
        setActiveTab(qTab as any);
      }
      const qFund = (sp.get("fund") || "").trim().toUpperCase();
      if (qFund) {
        setSelectedFund(qFund);
      }
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    apiFetch<any>(`/api/transparency/${selectedFund}`)
      .then((res) => setEvalData(res))
      .finally(() => setLoading(false));
  }, [selectedFund]);

  const chk = evalData?.structural_checklist || {};
  const codes =
    fundsList.length > 0
      ? fundsList.map((f: any) => f.fund_code)
      : ["AFT", "MAC", "TTA", "IPB", "TI1"];

  return (
    <div className="space-y-6">
      <div className="p-5 sm:p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[#737373] dark:text-[#7b8696]">
              <FileSearch className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
              <span>Fon şeffaflık kontrolü · 3 sekmeli denetim · {codes.length} fon</span>
            </div>
            <h2 className="text-xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0]">
              Fon şeffaflık, saklama ve akademik uyum denetim merkezi
            </h2>
            <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2]">
              TEFAS veri tamlığı, Takasbank saklama rejimi (SPKn Md. 52-53), bülten vaadi sapması ve Katılım/ESG denetimini inceleyin.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-black/[0.06] dark:border-white/[0.06] max-h-28 overflow-y-auto">
          {codes.map((code: string) => (
            <button
              key={code}
              onClick={() => setSelectedFund(code)}
              className={`h-8 px-3 rounded-lg text-xs font-mono font-medium transition-colors ${
                selectedFund === code
                  ? "bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018]"
                  : "bg-[#eeeeea] dark:bg-[#151e2c] text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0]"
              }`}
            >
              {code}
            </button>
          ))}
        </div>
      </div>

      {loading || !evalData ? (
        <div className="p-6 text-sm text-[#737373] dark:text-[#7b8696]">
          Şeffaflık değerlendirmesi yükleniyor
        </div>
      ) : (
        <div className="space-y-5">
          {/* Üst Özet Kartı */}
          <div className="p-5 sm:p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] border-l-2 border-l-[#1d4ed8] dark:border-l-[#5b9cff] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-mono text-[#1d4ed8] dark:text-[#5b9cff]">
                {evalData.fund_code} · {evalData.fund_type}
              </div>
              <h3 className="text-base sm:text-lg font-medium text-[#171717] dark:text-[#e8ebf0]">
                {evalData.fund_title}
              </h3>
              <p className="text-xs text-[#525252] dark:text-[#9aa4b2]">
                {evalData.evaluation_purpose}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 shrink-0">
              <AcademicPdfReportButton
                fundCode={evalData.fund_code || selectedFund}
                fundTitle={evalData.fund_title}
                fundType={evalData.fund_type}
                evalData={evalData}
              />
              <div className="text-right">
                <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                  Yapısal şeffaflık derecesi
                </div>
                <div className="text-sm font-medium text-[#16a34a] dark:text-[#4cc38a]">
                  {evalData.transparency_grade}
                </div>
              </div>
              <div className="px-4 py-2.5 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.08] dark:border-white/[0.08] text-center">
                <div className="text-xl font-mono tabular-nums font-medium text-[#171717] dark:text-[#e8ebf0] leading-none">
                  {evalData.total_transparency_score_out_of_100}
                </div>
                <div className="text-[11px] font-mono text-[#737373] dark:text-[#7b8696] mt-1">
                  / 100 puan
                </div>
              </div>
            </div>
          </div>

          {/* 3 SEKMELİ DENETİM MERKEZİ BAR */}
          <div className="p-1.5 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08]">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-1">
              {[
                {
                  id: "SCORES_SPK",
                  label: "Şeffaflık skorları ve SPK kanıtları",
                },
                {
                  id: "STYLE_DRIFT",
                  label: "Bülten vaadi ve portföy sapması (Style drift)",
                },
                {
                  id: "KATILIM_ESG",
                  label: "Katılım (faizsiz) ve ESG denetçisi",
                },
              ].map((t) => {
                const isActive = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id as any)}
                    className={`h-9 px-3.5 rounded-lg text-xs font-medium transition-colors text-center ${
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

          {/* SEKME 1: Fon Şeffaflık Skorları & SPK Kanıtları */}
          {activeTab === "SCORES_SPK" && (
            <div className="space-y-4">
              {/* 4 Kriter Kırılımı */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {evalData.criteria_breakdown.map((crit: any) => (
                  <div
                    key={crit.criterion_id}
                    className="p-5 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-sm text-[#171717] dark:text-[#e8ebf0]">
                        {crit.criterion_name}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-[#16a34a] dark:text-[#4cc38a] shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        {crit.awarded_points} / {crit.weight_points}
                      </span>
                    </div>
                    <p className="text-xs text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                      {crit.evidence_detail}
                    </p>
                  </div>
                ))}
              </div>

              {/* Resmi Kimlik, Saklama, Valör ve Vergi Kontrol Listesi */}
              <div className="p-5 sm:p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-4">
                <h4 className="font-medium text-base text-[#171717] dark:text-[#e8ebf0] flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
                  <span>Resmi KAP / TEFAS yapısal kimlik ve işlem esasları</span>
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs sm:text-sm">
                  <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                    <span className="text-[#737373] dark:text-[#7b8696] block text-xs mb-0.5">
                      Kurucu portföy yönetim şirketi (PYŞ)
                    </span>
                    <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                      {chk.founder_institution}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                    <span className="text-[#737373] dark:text-[#7b8696] block text-xs mb-0.5">
                      Bağımsız portföy saklayıcısı (SPKn Md. 56)
                    </span>
                    <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                      {chk.custodian_institution}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                    <span className="text-[#737373] dark:text-[#7b8696] block text-xs mb-0.5">
                      Katılma payı alım / satım valörü
                    </span>
                    <span className="font-medium font-mono text-[#171717] dark:text-[#e8ebf0]">
                      Alım: {chk.valor_buy} · Satım: {chk.valor_sell}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                    <span className="text-[#737373] dark:text-[#7b8696] block text-xs mb-0.5">
                      SPK standart risk değeri (1-7 ölçeği)
                    </span>
                    <span className="font-medium font-mono text-[#171717] dark:text-[#e8ebf0]">
                      {chk.risk_value_scale_1_7}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                    <span className="text-[#737373] dark:text-[#7b8696] block text-xs mb-0.5">
                      Yönetim ücreti kesinti yöntemi
                    </span>
                    <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                      {chk.management_fee_transparency}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                    <span className="text-[#737373] dark:text-[#7b8696] block text-xs mb-0.5">
                      Stopaj / vergilendirme notu (GVK Geçici Md. 67)
                    </span>
                    <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                      {chk.withholding_tax_note}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2.5 pt-1">
                  <a
                    href={chk.kap_page_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-3.5 rounded-lg bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity"
                  >
                    <span>Resmi KAP fon sayfası</span>
                    <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </a>
                  <a
                    href={chk.tefas_page_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-3.5 rounded-lg bg-[#eeeeea] dark:bg-[#151e2c] border border-black/[0.08] dark:border-white/[0.08] text-[#171717] dark:text-[#e8ebf0] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#e6e6e1] dark:hover:bg-[#2c2d33] transition-colors"
                  >
                    <span>Resmi TEFAS analiz sayfası</span>
                    <ExternalLink className="w-3.5 h-3.5 text-[#737373] dark:text-[#7b8696]" strokeWidth={1.5} />
                  </a>
                </div>
              </div>

              {/* Metodoloji Sınırı Uyarısı */}
              <div className="p-4 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.08] dark:border-white/[0.08] text-xs text-[#525252] dark:text-[#9aa4b2] flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-[#d97706] shrink-0 mt-0.5" strokeWidth={1.5} />
                <div>
                  <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                    Metodoloji ve sınırlama bildirimi:
                  </span>{" "}
                  {evalData.methodology_and_limitations}
                </div>
              </div>
            </div>
          )}

          {/* SEKME 2: 🔍 Bülten Vaadi vs. Fiili Portföy Sapma Denetçisi (Style Drift) */}
          {activeTab === "STYLE_DRIFT" && (
            <div className="space-y-4">
              <StyleDriftRadar
                fundCode={evalData.fund_code || selectedFund}
                fundTitle={evalData.fund_title}
                fundType={evalData.fund_type}
              />
              <ClosetIndexingDetective
                fundCodes={[evalData.fund_code || selectedFund]}
              />
            </div>
          )}

          {/* SEKME 3: ⚖️ Katılım (Faizsiz) & ESG Yeşil Yıkama Denetçisi */}
          {activeTab === "KATILIM_ESG" && (
            <div className="space-y-4">
              <EsgKatilimComplianceAuditor
                fundCode={evalData.fund_code || selectedFund}
                fundTitle={evalData.fund_title}
                fundType={evalData.fund_type}
              />
              <WhaleLiquidityRadar
                fundCodes={[evalData.fund_code || selectedFund]}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
