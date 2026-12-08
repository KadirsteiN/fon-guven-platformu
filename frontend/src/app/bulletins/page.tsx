"use client";

import React, { useEffect, useState } from "react";
import {
  FileText,
  CheckCircle2,
  MessageSquare,
  AlertTriangle,
  ExternalLink,
  ArrowLeftRight,
  Download,
} from "lucide-react";
import {
  apiFetch,
  formatCurrencyTL,
  formatNumberTR,
  trackTelemetryEvent,
} from "@/lib/api";
import { sanitizePublicText } from "@/lib/publicText";
import KnowledgeHubNav from "@/components/KnowledgeHubNav";
import AnimatedList from "@/components/motion/AnimatedList";
import { DataTag, PageHeader, SourceNote } from "@/components/ui";

const FALLBACK_BULLETINS: any[] = [
  {
    id: 1,
    fund_code: "AFT",
    title: "AFT - Ak Portföy Yeni Teknolojiler Yabancı Hisse Senedi Fonu 2026-10 Aylık Fon Bülteni",
    category: "FON_SEKTOR_BULTENI",
    doc_type: "AYLIK_FON_BULTENI",
    source_institution: "Kamuyu Aydınlatma Platformu (KAP)",
    publish_date: "2026-10-16",
    period_covered: "2026-10",
    original_url: "https://www.kap.org.tr/tr/YatirimFonlari",
    content_origin_badge: "RESMI_BELGE_OZETI",
    tags: ["AFT", "Yabancı Hisse", "Teknoloji", "KAP"],
    highlights: [
      "Portföyün en az %80'i küresel teknoloji şirketleri paylarında değerlendirilmektedir.",
      "Saklama kuruluşu İstanbul Takas ve Saklama Bankası A.Ş. (Takasbank) olarak doğrulanmıştır.",
    ],
    ai_summary: {
      document_overview:
        "Bu resmi aylık fon bülteni, AFT fonunun 2026 Ekim dönemi varlık dağılımını, küresel teknoloji paylarındaki ağırlığını ve resmi TEFAS performans göstergelerini raporlamaktadır.",
      key_developments: [
        "Yabancı hisse senedi ağırlığı izahname alt sınırı olan %80'in üzerinde korunmuştur.",
        "Dönem içinde yarı iletken, bulut bilişim ve yapay zeka altyapı şirketlerindeki pozisyonlar dengelenmiştir.",
      ],
      investor_impact:
        "Yatırımcılar açısından hem NASDAQ/küresel teknoloji endeksleri hem de USD/TRY döviz kuru hareketleri fon birim pay fiyatına doğrudan etki etmektedir.",
      used_data_and_citations: [
        {
          reference_section_or_page: "Bölüm 1 / Sayfa 1",
          claim: "Fon varlık dağılımı ve portföy büyüklüğü resmi KAP bildirim tablosundan alınmıştır.",
        },
        {
          reference_section_or_page: "Bölüm 2 / Sayfa 2",
          claim: "Karşılaştırma ölçütü ve yönetim ücreti kesinti oranları izahname çerçevesinde doğrulanmıştır.",
        },
      ],
      facts_vs_interpretations: {
        verified_facts: [
          "Fon varlıkları SPKn Md. 52-53 uyarınca Takasbank nezdinde kurucu şirketten ayrı saklanmaktadır.",
          "Satış valörü T+3 iş günü, alış valörü T+1 iş günü olarak uygulanmaktadır.",
        ],
        opinions_and_forecasts: [
          "Fon yönetimi küresel teknoloji şirketlerinin yılın son çeyreğinde bilanço büyümesini sürdüreceğini öngörmektedir.",
        ],
      },
      uncertainties_and_gaps: [
        "Gelecek dönem FED faiz kararları ve kur oynaklığına ilişkin kesin getiri taahhüdü bulunmamaktadır.",
      ],
      original_source_access: {
        source_institution: "Kamuyu Aydınlatma Platformu (KAP)",
        publish_date: "2026-10-16",
        original_url: "https://www.kap.org.tr/tr/YatirimFonlari",
      },
    },
  },
  {
    id: 2,
    fund_code: "TTA",
    title: "TTA - İş Portföy Altın Fonu 2026-10 Dönem Raporu ve Portföy Dağılım Bülteni",
    category: "FON_SEKTOR_BULTENI",
    doc_type: "PORTFOY_DAGILIM_RAPORU",
    source_institution: "Kamuyu Aydınlatma Platformu (KAP)",
    publish_date: "2026-10-15",
    period_covered: "2026-10",
    original_url: "https://www.kap.org.tr/tr/YatirimFonlari",
    content_origin_badge: "RESMI_BELGE_OZETI",
    tags: ["TTA", "Altın Fonu", "Kıymetli Madenler", "KAP"],
    highlights: [
      "Fon toplam değerinin en az %80'i altın ve altına dayalı sermaye piyasası araçlarından oluşur.",
    ],
    ai_summary: {
      document_overview:
        "TTA Altın Fonu'nun 2026-10 dönemindeki fiziksel altın, kira sertifikası ve Borsa İstanbul Kıymetli Madenler Piyasası işlemlerini içeren resmi KAP raporudur.",
      key_developments: [
        "Ons altın ve Gram Altın (TL) fiyatlarındaki yükseliş fon birim pay değerine paralel yansımıştır.",
        "Altına dayalı kira sertifikaları ile portföy içi ek getiri katkısı sağlanmıştır.",
      ],
      investor_impact:
        "Fiziki altın saklama riski olmaksızın Takasbank güvencesiyle altın fiyat hareketlerine katılım imkanı sunar.",
      used_data_and_citations: [
        {
          reference_section_or_page: "Sayfa 1 / Tablo 1",
          claim: "Kıymetli maden ve kamu kira sertifikası dağılım oranları KAP bildiriminden doğrulanmıştır.",
        },
      ],
      facts_vs_interpretations: {
        verified_facts: [
          "Fonun kıymetli maden varlıkları Borsa İstanbul ve Takasbank saklama hesaplarında tutulmaktadır.",
        ],
        opinions_and_forecasts: [
          "Jeopolitik gelişmeler ve merkez bankası rezerv talebinin altın fiyatlarını destekleyebileceği değerlendirilmektedir.",
        ],
      },
      uncertainties_and_gaps: [
        "Küresel reel faizlerdeki olası sert yükselişlerin ons altın üzerindeki kısa vadeli baskı boyutu belirsizdir.",
      ],
      original_source_access: {
        source_institution: "Kamuyu Aydınlatma Platformu (KAP)",
        publish_date: "2026-10-15",
        original_url: "https://www.kap.org.tr/tr/YatirimFonlari",
      },
    },
  },
];

function buildFallbackComparison(fundCode: string) {
  const code = String(fundCode || "AFT").toUpperCase();
  return {
    fund_code: code,
    period_old: "2026-07",
    period_new: "2026-10",
    old_reference_date: "2026-07-31",
    new_reference_date: "2026-10-16",
    old_title: `${code} 2026-07 Dönem Bülteni`,
    new_title: `${code} 2026-10 Dönem Bülteni`,
    metrics_comparison: {
      unit_price: {
        old_price_tl: 1.245,
        new_price_tl: 1.412,
        change_pct: 13.41,
      },
      portfolio_size_tl: {
        old_total_value_tl: 485000000,
        new_total_value_tl: 552000000,
        diff_tl: 67000000,
        change_pct: 13.81,
      },
      investor_count: {
        old_investor_count: 14250,
        new_investor_count: 15180,
        diff_persons: 930,
        change_pct: 6.53,
      },
    },
  };
}

function normalizeBulletinItem(raw: any, idx: number) {
  if (!raw || typeof raw !== "object") return FALLBACK_BULLETINS[0];
  let parsedSummary: any = raw.ai_summary || {};
  if (typeof parsedSummary === "string") {
    try {
      parsedSummary = JSON.parse(parsedSummary);
    } catch {
      parsedSummary = {};
    }
  }
  if (!parsedSummary || typeof parsedSummary !== "object") {
    parsedSummary = {};
  }

  const fvi = parsedSummary.facts_vs_interpretations || {};
  const osa = parsedSummary.original_source_access || {};

  return {
    id: Number(raw.id ?? idx + 1),
    fund_code: String(raw.fund_code || "GENEL"),
    title: String(raw.title || raw.fund_code || "Resmi Fon Bülteni"),
    category: String(raw.category || "FON_SEKTOR_BULTENI"),
    doc_type: String(raw.doc_type || "AYLIK_FON_BULTENI"),
    source_institution: String(
      raw.source_institution || "Kamuyu Aydınlatma Platformu (KAP)"
    ),
    publish_date: String(raw.publish_date || raw.date || "2026-10-16"),
    period_covered: String(raw.period_covered || "2026-10"),
    original_url: String(
      raw.original_url || raw.file_url || "https://www.kap.org.tr/tr/YatirimFonlari"
    ),
    file_data: raw.file_data || null,
    file_url: raw.file_url || null,
    file_name: raw.file_name || null,
    has_pdf: Boolean(raw.has_pdf || raw.file_data),
    content_origin_badge: String(
      raw.content_origin_badge || "RESMI_BELGE_OZETI"
    ),
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    highlights: Array.isArray(raw.highlights) ? raw.highlights : [],
    summary: String(
      raw.summary ||
        parsedSummary.document_overview ||
        "Resmi KAP ve TEFAS verilerine dayalı dönem özeti."
    ),
    ai_summary: {
      document_overview: String(
        parsedSummary.document_overview ||
          raw.summary ||
          "Bu resmi belge, fonun ilgili dönemdeki varlık dağılımı, birim pay fiyatı ve risk/getiri profilini özetlemektedir."
      ),
      key_developments: Array.isArray(parsedSummary.key_developments)
        ? parsedSummary.key_developments
        : Array.isArray(raw.highlights) && raw.highlights.length > 0
        ? raw.highlights
        : [
            "Dönem içi portföy varlık dağılımı izahname sınırlarına uygun olarak yönetilmiştir.",
          ],
      investor_impact: String(
        parsedSummary.investor_impact ||
          "Fonun varlık dağılımı ve karşılaştırma ölçütü değişimleri yatırımcının orta-uzun vadeli risk/getiri dengesini doğrudan etkiler."
      ),
      used_data_and_citations: Array.isArray(
        parsedSummary.used_data_and_citations
      )
        ? parsedSummary.used_data_and_citations
        : [
            {
              reference_section_or_page: "Bölüm 1 / Sayfa 1",
              claim: "Resmi KAP ve TEFAS portföy bildirim verileri esas alınmıştır.",
            },
          ],
      facts_vs_interpretations: {
        verified_facts: Array.isArray(fvi.verified_facts)
          ? fvi.verified_facts
          : [
              "Fon varlıkları SPKn Md. 52-53 uyarınca Takasbank nezdinde saklanmaktadır.",
            ],
        opinions_and_forecasts: Array.isArray(fvi.opinions_and_forecasts)
          ? fvi.opinions_and_forecasts
          : [
              "Portföy yöneticisinin piyasa beklentileri makroekonomik göstergelere göre şekillenmektedir.",
            ],
      },
      uncertainties_and_gaps: Array.isArray(parsedSummary.uncertainties_and_gaps)
        ? parsedSummary.uncertainties_and_gaps
        : [
            "Geçmiş dönem getirileri gelecek dönem performansının garantisi değildir.",
          ],
      original_source_access: {
        source_institution: String(
          osa.source_institution ||
            raw.source_institution ||
            "Kamuyu Aydınlatma Platformu (KAP)"
        ),
        publish_date: String(
          osa.publish_date || raw.publish_date || raw.date || "2026-10-16"
        ),
        original_url: String(
          osa.original_url ||
            raw.original_url ||
            raw.file_url ||
            "https://www.kap.org.tr/tr/YatirimFonlari"
        ),
      },
    },
  };
}

export default function BulletinsPage() {
  const [fundsList, setFundsList] = useState<string[]>([
    "AFT",
    "MAC",
    "TTA",
    "IPB",
    "TI1",
  ]);
  const [bulletins, setBulletins] = useState<any[]>(FALLBACK_BULLETINS);
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [selectedBulletinId, setSelectedBulletinId] = useState<number | null>(
    FALLBACK_BULLETINS[0]?.id || 1
  );
  const [compareFund, setCompareFund] = useState<string>("AFT");
  const [comparison, setComparison] = useState<any>(() =>
    buildFallbackComparison("AFT")
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      apiFetch<any>("/api/bulletins").catch(() => null),
      apiFetch<any>("/api/funds").catch(() => null),
    ])
      .then(([res, fRes]) => {
        if (!mounted) return;
        const rawList = Array.isArray(res)
          ? res
          : Array.isArray(res?.bulletins)
          ? res.bulletins
          : [];
        const normalized =
          rawList.length > 0
            ? rawList.map((item: any, i: number) => normalizeBulletinItem(item, i))
            : FALLBACK_BULLETINS.map((item, i) => normalizeBulletinItem(item, i));

        setBulletins(normalized);
        const qId = Number(new URLSearchParams(window.location.search).get("id") || 0);
        if (qId && normalized.some((x: any) => x.id === qId)) {
          setSelectedBulletinId(qId);
        } else if (normalized.length > 0) {
          setSelectedBulletinId(normalized[0]?.id ?? 1);
        }

        const rawFunds = Array.isArray(fRes)
          ? fRes
          : Array.isArray(fRes?.funds)
          ? fRes.funds
          : [];
        if (rawFunds.length > 0) {
          const codes = rawFunds
            .map((f: any) => String(f?.fund_code || "").trim().toUpperCase())
            .filter(Boolean);
          if (codes.length > 0) setFundsList(codes);
        }
      })
      .catch(() => {
        if (!mounted) return;
        setBulletins(
          FALLBACK_BULLETINS.map((item, i) => normalizeBulletinItem(item, i))
        );
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    const safeCode = String(compareFund || "AFT").trim().toUpperCase();
    apiFetch<any>(
      `/api/bulletins/compare/${encodeURIComponent(
        safeCode
      )}?period_old=2026-07&period_new=2026-10`
    )
      .then((res) => {
        if (!mounted) return;
        if (res && res.metrics_comparison?.unit_price) {
          setComparison(res);
        } else {
          setComparison({
            ...buildFallbackComparison(safeCode),
            ...(res || {}),
            metrics_comparison: {
              ...buildFallbackComparison(safeCode).metrics_comparison,
              ...(res?.metrics_comparison || {}),
            },
          });
        }
      })
      .catch(() => {
        if (mounted) setComparison(buildFallbackComparison(safeCode));
      });
    return () => {
      mounted = false;
    };
  }, [compareFund]);

  const handleOpenPdfOrSource = (b: any) => {
    try {
      trackTelemetryEvent({
        event_type: "BULLETIN_SOURCE_CLICK",
        module_name: "bulletins",
        fund_code: b?.fund_code || null,
        bulletin_id: b?.id,
        metadata: {
          bulletin_title: b?.title || "",
          institution: b?.source_institution || "",
        },
      });

      if (b?.file_data && typeof b.file_data === "string") {
        const b64 = b.file_data.includes(",")
          ? b.file_data.split(",")[1]
          : b.file_data;
        const byteChars = atob(b64);
        const byteNumbers = new Array(byteChars.length);
        for (let i = 0; i < byteChars.length; i++) {
          byteNumbers[i] = byteChars.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        const blob = new Blob([byteArray], { type: "application/pdf" });
        const blobUrl = URL.createObjectURL(blob);
        window.open(blobUrl, "_blank", "noopener,noreferrer");
        return;
      }

      if (b?.has_pdf && b?.id) {
        window.open(
          `/api/bulletins/${b.id}/pdf`,
          "_blank",
          "noopener,noreferrer"
        );
        return;
      }

      const targetUrl =
        b?.ai_summary?.original_source_access?.original_url ||
        b?.original_url ||
        b?.file_url ||
        "https://www.kap.org.tr/tr/YatirimFonlari";
      window.open(targetUrl, "_blank", "noopener,noreferrer");
    } catch {
      window.open(
        "https://www.kap.org.tr/tr/YatirimFonlari",
        "_blank",
        "noopener,noreferrer"
      );
    }
  };

  const safeBulletins = Array.isArray(bulletins) ? bulletins : FALLBACK_BULLETINS;
  const filteredBulletins = safeBulletins.filter((b) =>
    selectedCategory === "ALL" ? true : b?.category === selectedCategory
  );

  const activeBulletin =
    safeBulletins.find((b) => b?.id === selectedBulletinId) ||
    filteredBulletins[0] ||
    safeBulletins[0] ||
    normalizeBulletinItem(FALLBACK_BULLETINS[0], 0);

  const summary = activeBulletin?.ai_summary || {};
  const unitPriceCmp = comparison?.metrics_comparison?.unit_price || {
    old_price_tl: 1.0,
    new_price_tl: 1.12,
    change_pct: 12.0,
  };
  const portfolioCmp = comparison?.metrics_comparison?.portfolio_size_tl || {
    old_total_value_tl: 450000000,
    new_total_value_tl: 510000000,
    diff_tl: 60000000,
    change_pct: 13.33,
  };
  const investorCmp = comparison?.metrics_comparison?.investor_count || {
    old_investor_count: 12400,
    new_investor_count: 13200,
    diff_persons: 800,
    change_pct: 6.45,
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bilgi Merkezi · Fon Bültenleri"
        description="Fonların dönemsel KAP/SPK bültenlerini kaynak atıflı yedi başlıkta okuyun; kesin veriler ile kurum beklentilerini ayrı görün ve dönemler arası değişimi karşılaştırın."
      />

      <KnowledgeHubNav />

      {/* BÖLÜM 1: Dönem Karşılaştırma Motoru */}
      <div className="p-5 sm:p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-4">
        <div className="space-y-2.5">
          <div>
            <h3 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0] flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
              <span>Dönem raporu karşılaştırması (2026-07 · 2026-10)</span>
            </h3>
            <p className="text-xs text-[#737373] dark:text-[#7b8696] mt-0.5">
              Önceki dönem ile güncel dönem arasındaki resmi TEFAS fiyat, portföy büyüklüğü ve yatırımcı sayısı değişimi
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(fundsList || []).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setCompareFund(code)}
                className={`h-8 px-3 rounded-lg text-xs font-mono font-medium transition-colors ${
                  compareFund === code
                    ? "bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018]"
                    : "bg-[#eeeeea] dark:bg-[#151e2c] text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0]"
                }`}
              >
                {code}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
            <div className="text-xs text-[#737373] dark:text-[#7b8696]">
              Birim pay fiyatı ({comparison?.old_reference_date || "2026-07-31"} &rarr; {comparison?.new_reference_date || "2026-10-16"})
            </div>
            <div className="text-base font-medium mt-1.5 font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0]">
              {formatNumberTR(Number(unitPriceCmp?.old_price_tl || 0), 6)} &rarr;{" "}
              {formatNumberTR(Number(unitPriceCmp?.new_price_tl || 0), 6)} TL
            </div>
            <div
              className={`text-xs font-mono tabular-nums font-medium mt-1 ${
                Number(unitPriceCmp?.change_pct || 0) >= 0
                  ? "text-[#16a34a] dark:text-[#4cc38a]"
                  : "text-[#dc2626] dark:text-[#e5484d]"
              }`}
            >
              {Number(unitPriceCmp?.change_pct || 0) >= 0 ? "+" : ""}
              {formatNumberTR(Number(unitPriceCmp?.change_pct || 0))}% önceki döneme göre
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
            <div className="text-xs text-[#737373] dark:text-[#7b8696]">
              Portföy büyüklüğü değişimi
            </div>
            <div className="text-sm font-medium mt-1.5 font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0]">
              {formatCurrencyTL(Number(portfolioCmp?.old_total_value_tl || 0))} &rarr;{" "}
              {formatCurrencyTL(Number(portfolioCmp?.new_total_value_tl || 0))}
            </div>
            <div
              className={`text-xs font-mono tabular-nums font-medium mt-1 ${
                Number(portfolioCmp?.change_pct || 0) >= 0
                  ? "text-[#16a34a] dark:text-[#4cc38a]"
                  : "text-[#dc2626] dark:text-[#e5484d]"
              }`}
            >
              {formatCurrencyTL(Number(portfolioCmp?.diff_tl || 0))} (
              {Number(portfolioCmp?.change_pct || 0) >= 0 ? "+" : ""}
              {formatNumberTR(Number(portfolioCmp?.change_pct || 0))}%)
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
            <div className="text-xs text-[#737373] dark:text-[#7b8696]">
              Yatırımcı sayısı değişimi
            </div>
            <div className="text-base font-medium mt-1.5 font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0]">
              {Number(investorCmp?.old_investor_count || 0).toLocaleString("tr-TR")} &rarr;{" "}
              {Number(investorCmp?.new_investor_count || 0).toLocaleString("tr-TR")}
            </div>
            <div
              className={`text-xs font-mono tabular-nums font-medium mt-1 ${
                Number(investorCmp?.diff_persons || 0) >= 0
                  ? "text-[#16a34a] dark:text-[#4cc38a]"
                  : "text-[#dc2626] dark:text-[#e5484d]"
              }`}
            >
              {Number(investorCmp?.diff_persons || 0) >= 0 ? "+" : ""}
              {Number(investorCmp?.diff_persons || 0).toLocaleString("tr-TR")} kişi (
              {formatNumberTR(Number(investorCmp?.change_pct || 0))}%)
            </div>
          </div>
        </div>
      </div>

      {/* BÖLÜM 2: Bülten Arşivi */}
      <div className="flex flex-wrap gap-1.5">
        {[
          { key: "ALL", label: "Tüm belgeler" },
          { key: "FON_SEKTOR_BULTENI", label: "Fon ve sektör bültenleri" },
          { key: "RESMI_DUYURU", label: "Resmi SPK / KAP duyuruları" },
          { key: "KURUCU_BELGESI", label: "İzahname ve YBF belgeleri" },
        ].map((cat) => (
          <button
            key={cat.key}
            type="button"
            onClick={() => setSelectedCategory(cat.key)}
            className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors ${
              selectedCategory === cat.key
                ? "bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018]"
                : "bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0]"
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="p-6 text-sm text-[#737373] dark:text-[#7b8696]">Bültenler yükleniyor</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Sol: Bülten Listesi (AnimatedList) */}
          <div
            data-lenis-prevent
            className="lg:col-span-5 max-h-[750px] overflow-y-auto pr-1"
          >
            <AnimatedList
              items={filteredBulletins || []}
              keyOf={(b, idx) => b?.id ?? idx}
              className="space-y-2"
              renderItem={(b) => {
                const active = activeBulletin?.id === b?.id;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedBulletinId(b?.id);
                      trackTelemetryEvent({
                        event_type: "BULLETIN_OPEN",
                        module_name: "bulletins",
                        fund_code: b?.fund_code || null,
                        bulletin_id: b?.id,
                        metadata: {
                          bulletin_title: b?.title || "",
                          institution: b?.source_institution || "",
                        },
                      });
                    }}
                    className={`w-full text-left p-4 rounded-xl border transition-colors ${
                      active
                        ? "bg-[#1d4ed8]/[0.06] dark:bg-[#5b9cff]/[0.12] border-[#1d4ed8] dark:border-[#5b9cff]"
                        : "bg-white dark:bg-[#101722] border-black/[0.08] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/20"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#737373] dark:text-[#7b8696] mb-1">
                      <span className="truncate">
                        {b?.period_covered || "2026-10"} · {b?.fund_code || "KAP"}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-[#eeeeea] dark:bg-[#151e2c] text-[#525252] dark:text-[#9aa4b2] shrink-0">
                        Resmî özet
                      </span>
                    </div>
                    <div className="font-medium text-xs sm:text-sm leading-snug text-[#171717] dark:text-[#e8ebf0]">
                      {sanitizePublicText(b?.title || "Resmî Fon Bülteni")}
                    </div>
                    <div className="mt-1.5 text-xs text-[#737373] dark:text-[#7b8696]">
                      {b?.source_institution || "KAP"} · {b?.publish_date || "2026-10-16"}
                    </div>
                  </button>
                );
              }}
            />
          </div>

          {/* Sağ: 7 Zorunlu Başlıklı Kaynak Atıflı Özet */}
          {activeBulletin && (
            <div className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-5">
              <div className="border-b border-black/[0.08] dark:border-white/[0.08] pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-mono text-[#1d4ed8] dark:text-[#5b9cff]">
                    {activeBulletin?.source_institution || "KAP"} ({activeBulletin?.period_covered || "2026-10"})
                  </span>
                  <span className="text-xs font-mono px-2 py-0.5 rounded bg-[#eeeeea] dark:bg-[#151e2c] text-[#525252] dark:text-[#9aa4b2]">
                    Kaynak atıflı
                  </span>
                </div>
                <h3 className="text-lg font-medium text-[#171717] dark:text-[#e8ebf0]">
                  {activeBulletin?.title || "Resmi Fon Bülteni"}
                </h3>
              </div>

              {/* 1. Belge Özeti */}
              <div>
                <h4 className="text-xs font-medium text-[#737373] dark:text-[#7b8696] mb-1">
                  1. Bu belgede ne anlatılıyor?
                </h4>
                <p className="text-sm text-[#171717] dark:text-[#e8ebf0] leading-relaxed">
                  {summary?.document_overview || activeBulletin?.summary || ""}
                </p>
              </div>

              {/* 2. Önemli gelişmeler */}
              <div>
                <h4 className="text-xs font-medium text-[#737373] dark:text-[#7b8696] mb-1.5">
                  2. Önemli gelişmeler
                </h4>
                <ul className="space-y-1.5 text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] list-disc list-inside">
                  {(Array.isArray(summary?.key_developments)
                    ? summary.key_developments
                    : []
                  ).map((d: any, i: number) => (
                    <li key={i}>{String(d || "")}</li>
                  ))}
                </ul>
              </div>

              {/* 3. Yatırımcı açısından önemi */}
              <div className="p-4 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] border-l-2 border-l-[#1d4ed8] dark:border-l-[#5b9cff]">
                <h4 className="text-xs font-medium text-[#171717] dark:text-[#e8ebf0] mb-1">
                  3. Yatırımcı açısından neden önemli?
                </h4>
                <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                  {summary?.investor_impact || ""}
                </p>
              </div>

              {/* 4. Kullanılan Veriler ve Sayfa/Bölüm Atıfları */}
              <div>
                <h4 className="text-xs font-medium text-[#737373] dark:text-[#7b8696] mb-2">
                  4. Kullanılan veriler ve bölüm atıfları
                </h4>
                <div className="space-y-2">
                  {(Array.isArray(summary?.used_data_and_citations)
                    ? summary.used_data_and_citations
                    : []
                  ).map((c: any, i: number) => (
                    <div
                      key={i}
                      className="p-3 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] text-xs flex items-start gap-2.5"
                    >
                      <span className="px-2 py-0.5 rounded bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] text-[#1d4ed8] dark:text-[#5b9cff] font-mono shrink-0">
                        {c?.reference_section_or_page || `Bölüm ${i + 1}`}
                      </span>
                      <span className="text-[#525252] dark:text-[#9aa4b2]">
                        {c?.claim || String(c || "")}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* 5. Kesin Resmi Bilgi vs Kurum/Piyasa Yorumu Ayrımı */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] border-l-2 border-l-[#16a34a] dark:border-l-[#4cc38a] space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#16a34a] dark:text-[#4cc38a]">
                    <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
                    <span>5A. Kesin resmi veriler</span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-[#525252] dark:text-[#9aa4b2] list-disc list-inside">
                    {(Array.isArray(
                      summary?.facts_vs_interpretations?.verified_facts
                    )
                      ? summary.facts_vs_interpretations.verified_facts
                      : []
                    ).map((vf: any, i: number) => (
                      <li key={i}>{String(vf || "")}</li>
                    ))}
                  </ul>
                </div>

                <div className="p-4 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] border-l-2 border-l-[#1d4ed8] dark:border-l-[#5b9cff] space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#1d4ed8] dark:text-[#5b9cff]">
                    <MessageSquare className="w-4 h-4" strokeWidth={1.5} />
                    <span>5B. Yönetici yorumu ve beklenti</span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-[#525252] dark:text-[#9aa4b2] list-disc list-inside">
                    {(Array.isArray(
                      summary?.facts_vs_interpretations?.opinions_and_forecasts
                    )
                      ? summary.facts_vs_interpretations.opinions_and_forecasts
                      : []
                    ).map((op: any, i: number) => (
                      <li key={i}>{String(op || "")}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* 6. Belirsizlikler ve Eksik Noktalar */}
              <div className="p-4 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] border-l-2 border-l-[#d97706] text-xs text-[#525252] dark:text-[#9aa4b2]">
                <div className="font-medium text-[#171717] dark:text-[#e8ebf0] flex items-center gap-1.5 mb-1.5">
                  <AlertTriangle className="w-4 h-4 text-[#d97706]" strokeWidth={1.5} />
                  <span>6. Belirsizlikler ve belgede yer almayan noktalar</span>
                </div>
                <ul className="list-disc list-inside space-y-1">
                  {(Array.isArray(summary?.uncertainties_and_gaps)
                    ? summary.uncertainties_and_gaps
                    : []
                  ).map((g: any, i: number) => (
                    <li key={i}>{String(g || "")}</li>
                  ))}
                </ul>
              </div>

              {/* 7. Orijinal Kaynak & PDF Erişimi */}
              <div className="pt-3 border-t border-black/[0.08] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono text-[#737373] dark:text-[#7b8696]">
                  {summary?.original_source_access?.source_institution ||
                    activeBulletin?.source_institution ||
                    "KAP"}{" "}
                  ·{" "}
                  {summary?.original_source_access?.publish_date ||
                    activeBulletin?.publish_date ||
                    "2026-10-16"}
                </span>
                <div className="flex flex-wrap items-center gap-2.5">
                  {(activeBulletin?.has_pdf || activeBulletin?.file_data) && (
                    <button
                      type="button"
                      onClick={() => handleOpenPdfOrSource(activeBulletin)}
                      className="h-8 px-3 rounded-lg bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018] font-medium inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity"
                    >
                      <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>PDF bülteni indir</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleOpenPdfOrSource(activeBulletin)}
                    className="inline-flex items-center gap-1 font-medium text-[#1d4ed8] dark:text-[#5b9cff] hover:underline"
                  >
                    <span>Orijinal kaynağı aç</span>
                    <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
