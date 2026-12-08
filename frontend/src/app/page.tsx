"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ShieldCheck,
  FileSearch,
  AlertTriangle,
  ArrowRight,
  FileText,
  Briefcase,
  LineChart,
  GraduationCap,
  BookOpen,
  CheckCircle2,
  Scale,
  Brain,
  Calculator,
  Search,
  TrendingDown,
  Activity,
  Radar,
  Grid,
  Calendar,
  FileCheck2,
  ChevronDown,
} from "lucide-react";
import { apiFetch, formatNumberTR } from "@/lib/api";

function LandingAndDashboardContent() {
  const router = useRouter();
  const pathname = usePathname();
  const forceDashboard = pathname === "/dashboard";
  const [viewMode, setViewMode] = useState<"landing" | "dashboard">(
    forceDashboard ? "dashboard" : "landing"
  );
  const [health, setHealth] = useState<any>(null);
  const [compareData, setCompareData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCat, setSelectedCat] = useState("ALL");
  const [showAllFunds, setShowAllFunds] = useState(false);

  async function loadDashboard() {
    setLoading(true);
    setError(null);
    try {
      const [h, f] = await Promise.all([
        apiFetch<any>("/api/health"),
        apiFetch<any>("/api/funds"),
      ]);
      const allCodes = (f?.funds || []).map((x: any) => x.fund_code);
      const c = await apiFetch<any>("/api/analytics/compare", {
        method: "POST",
        body: JSON.stringify({
          fund_codes:
            allCodes.length > 0
              ? allCodes
              : ["AFT", "MAC", "TTA", "IPB", "TI1"],
          start_date: "2026-01-03",
          end_date: "2026-10-16",
        }),
      });
      setHealth(h);
      setCompareData(c);
    } catch (err: any) {
      setError(err.message || "Backend sunucusuna bağlanılamadı.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();

    if (forceDashboard) {
      setViewMode("dashboard");
      try {
        sessionStorage.setItem("fg_view_mode", "dashboard");
      } catch {}
      window.dispatchEvent(
        new CustomEvent("set-view-mode", { detail: "dashboard" })
      );
      return;
    }

    try {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get("view") === "dashboard") {
        setViewMode("dashboard");
        sessionStorage.setItem("fg_view_mode", "dashboard");
        window.dispatchEvent(
          new CustomEvent("set-view-mode", { detail: "dashboard" })
        );
      } else if (sp.get("view") === "landing") {
        setViewMode("landing");
        sessionStorage.setItem("fg_view_mode", "landing");
        window.dispatchEvent(
          new CustomEvent("set-view-mode", { detail: "landing" })
        );
      } else {
        const saved = sessionStorage.getItem("fg_view_mode");
        if (saved === "dashboard") {
          setViewMode("dashboard");
        }
      }
    } catch {}

    const handleViewModeEvent = (ev: Event) => {
      const customEv = ev as CustomEvent<"landing" | "dashboard">;
      if (customEv.detail === "landing" || customEv.detail === "dashboard") {
        setViewMode(customEv.detail);
      }
    };
    window.addEventListener("set-view-mode", handleViewModeEvent);
    return () => {
      window.removeEventListener("set-view-mode", handleViewModeEvent);
    };
  }, [forceDashboard]);

  const enterDashboardMode = () => {
    setViewMode("dashboard");
    try {
      sessionStorage.setItem("fg_view_mode", "dashboard");
    } catch {}
    window.dispatchEvent(
      new CustomEvent("set-view-mode", { detail: "dashboard" })
    );
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const navigateToModule = (href: string) => {
    setViewMode("dashboard");
    try {
      sessionStorage.setItem("fg_view_mode", "dashboard");
    } catch {}
    window.dispatchEvent(
      new CustomEvent("set-view-mode", { detail: "dashboard" })
    );
    router.push(href);
  };

  const scrollToGuide = () => {
    const el = document.getElementById("onboarding-guide");
    if (el) {
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  const dbSum = health?.database_summary || {};
  const summaries = compareData?.funds_summary || [];

  // ─────────────────────────────────────────────────────────────────────────────
  // TANITIM VİTRİNİ (LANDING PAGE)
  // ─────────────────────────────────────────────────────────────────────────────
  if (viewMode === "landing" && !forceDashboard) {
    const trackedCount = dbSum.tracked_funds_count || 60;
    const totalRecords = Number(
      dbSum.total_real_tefas_price_records || 10540
    ).toLocaleString("tr-TR");

    const previewFunds =
      summaries.length >= 4
        ? summaries.slice(0, 4).map((f: any) => ({
            code: f.fund_code,
            name: f.fund_title || f.fund_type,
            ret: Number(f.return_pct || 0),
            mdd: Number(f.max_drawdown_pct || 0),
            score: f.fund_code === "TI1" ? 99 : f.fund_code === "MAC" ? 98 : f.fund_code === "AFT" ? 96 : 95,
          }))
        : [
            {
              code: "AFT",
              name: "Ak Portföy Yeni Teknolojiler Yabancı Hisse",
              ret: 38.4,
              mdd: 12.4,
              score: 96,
            },
            {
              code: "MAC",
              name: "Marmara Capital Hisse Senedi (TL)",
              ret: 43.2,
              mdd: 9.8,
              score: 98,
            },
            {
              code: "TTA",
              name: "İş Portföy Altın Fonu",
              ret: 45.1,
              mdd: 7.5,
              score: 95,
            },
            {
              code: "TI1",
              name: "İş Portföy Para Piyasası (TL)",
              ret: 39.8,
              mdd: 0.08,
              score: 99,
            },
          ];

    const BENTO_LABS = [
      {
        meta: "Fisher denklemi ve kıyas",
        icon: Calculator,
        title: "Fisher reel getiri ve küresel benchmark simülatörü",
        desc: "Yönetim ücreti, stopaj ve TÜFE enflasyonu düşülmüş gerçek alım gücü ile Altın, Dolar ve S&P 500 kıyaslaması.",
        href: "/analytics",
      },
      {
        meta: "SPKn Md. 52-53 denetimi",
        icon: ShieldCheck,
        title: "Şeffaflık skoru ve bülten sapma radarı",
        desc: "İzahname vaatleri ile canlı TEFAS varlık dağılımının uyumu ve Takasbank saklama kanıtları.",
        href: "/transparency",
      },
      {
        meta: "Yatırımcı psikolojisi",
        icon: Brain,
        title: "Davranışsal finans ve kriz stres testi",
        desc: "Panik satışı ile düzenli birikim (DCA) farkı ve su altında kalma (underwater) süre analizi.",
        href: "/analytics",
      },
      {
        meta: "Markowitz portföy teorisi",
        icon: Grid,
        title: "Sanal sepet ve korelasyon (r) matrisi",
        desc: "Sahte çeşitlendirme (overlap) uyarısı ve çoklu fon ağırlıklı portföy simülasyonu.",
        href: "/baskets",
      },
      {
        meta: "TÜBİTAK 2209-A ölçeği",
        icon: GraduationCap,
        title: "Finansal okuryazarlık anketi ve SPK risk testi",
        desc: "14 soruluk okuryazarlık ölçümü ve 1-7 ölçeğinde kişisel SPK risk profili eşleştirmesi.",
        href: "/survey",
      },
      {
        meta: "Mevzuat ve bülten arşivi",
        icon: BookOpen,
        title: "Finansal sözlük ve resmi fon bültenleri",
        desc: "Sadeleştirilmiş kavram açıklamaları, SPK mevzuat rehberi ve kaynak atıflı bülten özetleri.",
        href: "/glossary",
      },
    ];

    const UNIQUE_MODULES = [
      {
        no: "01",
        tag: "Drawdown ve sabır testi",
        metricLabel: "MDD · Recovery",
        icon: TrendingDown,
        title: "Su altında kalma (underwater) ve yatırımcı sabır testi grafiği",
        desc: "Fonun yalnızca getirisine değil, zirvesinden düştükten sonra yatırımcıyı kaç iş günü zararda beklettiğine ve azami düşüş derinliğine (Max Drawdown) bakın.",
        footer: "Gerçek TEFAS zirve-dip serisi",
        href: "/analytics?tab=RISK_UNDERWATER",
        previewType: "underwater" as const,
      },
      {
        no: "02",
        tag: "Kurumsal likidite radarı",
        metricLabel: "AUM / Yatırımcı",
        icon: Activity,
        title: "Balina çıkışı ve sıcak para (likidite şoku) radarı",
        desc: "Yatırımcı sayısı sabitken fon toplam değerindeki ani değişimleri izleyin; kişi başı ortalama portföy büyüklüğü ve 30 günlük net nakit akışını inceleyin.",
        footer: "Fon toplam değeri ve yatırımcı sayısı analizi",
        href: "/analytics?tab=AUDIT_RADAR",
        previewType: "whale" as const,
      },
      {
        no: "03",
        tag: "Aktif yönetim testi",
        metricLabel: "R² · Jensen α",
        icon: Radar,
        title: "Gizli indeksleme (closet indexing) ve Jensen alfası dedektifi",
        desc: "Fon yöneticisinin aktif yönetim mi yaptığını yoksa endeksi birebir kopyalayıp (R² > 0,92) yüksek yönetim ücreti mi kestiğini Jensen alfası ile test edin.",
        footer: "Yıllık yönetim ücreti haklılık denetimi",
        href: "/analytics?tab=AUDIT_RADAR",
        previewType: "closet" as const,
      },
      {
        no: "04",
        tag: "İzahname sadakati",
        metricLabel: "Style drift",
        icon: FileSearch,
        title: "Bülten vaadi ve fiili portföy sapma denetçisi",
        desc: "Fonun izahnamesinde ve aylık bülteninde vaat ettiği hedef varlık dağılımı ile TEFAS'taki fiili dağılımını yan yana kıyaslayıp stil kaymalarını görün.",
        footer: "KAP izahname ve canlı TEFAS dağılımı",
        href: "/transparency?tab=STYLE_DRIFT",
        previewType: "drift" as const,
      },
      {
        no: "05",
        tag: "Faizsizlik ve ESG denetimi",
        metricLabel: "%0 tolerans",
        icon: Scale,
        title: "Katılım (faizsiz) ve ESG yeşil yıkama denetçisi",
        desc: "Katılım veya sürdürülebilirlik unvanlı fonların portföyünde faizli mevduat, ters repo veya uyumsuz enstrüman olup olmadığını %0 tolerans kuralıyla tarayın.",
        footer: "Danışma kurulu ve ESG kriter kontrolü",
        href: "/transparency?tab=KATILIM_ESG",
        previewType: "esg" as const,
      },
      {
        no: "06",
        tag: "Gerçek alım gücü ve TGO",
        metricLabel: "Fisher (1930)",
        icon: Calculator,
        title: "Fisher denklemi ile net reel getiri ve 10 yıllık ücret erimesi",
        desc: "Yönetim ücreti, stopaj ve TÜİK enflasyonu düşüldükten sonra kalan gerçek alım gücünü hesaplayın; yıllık ücret oranının 10 yıldaki bileşik etkisini görün.",
        footer: "Enflasyon, stopaj ve yönetim ücreti simülatörü",
        href: "/analytics?tab=REAL_RETURN",
        previewType: "fisher" as const,
      },
      {
        no: "07",
        tag: "Yatırımcı psikolojisi",
        metricLabel: "Panik vs. DCA",
        icon: Brain,
        title: "Davranışsal finans: panik satışı ve düzenli birikim (DCA)",
        desc: "Düşüş anında korkup satan yatırımcı ile düzenli alım yapan (DCA) ve sabırlı bekleyen yatırımcı arasındaki davranışsal kayıp maliyetini simüle edin.",
        footer: "Kahneman ve Tversky kayıptan kaçınma modeli",
        href: "/analytics?tab=BEHAVIORAL",
        previewType: "behavioral" as const,
      },
      {
        no: "08",
        tag: "Isı haritası ve stres testi",
        metricLabel: "Win rate %",
        icon: Calendar,
        title: "Aylık getiri ısı haritası ve tarihi kriz stres testi",
        desc: "Fonun son 12 ayda hangi aylarda pozitif kapattığını ısı haritasında görün ve geçmiş piyasa şoklarındaki tahmini toparlanma süresini test edin.",
        footer: "12 aylık pozitif kapanış ve kriz dayanıklılığı",
        href: "/analytics?tab=PERF_HEATMAP",
        previewType: "heatmap" as const,
      },
      {
        no: "09",
        tag: "Markowitz korelasyon matrisi",
        metricLabel: "Pearson r",
        icon: Grid,
        title: "Sanal sepet Pearson korelasyon (r) ve overlap analizi",
        desc: "Sepetinize eklediğiniz fonların birbirini tekrar edip etmediğini (r > 0,80) matematiksel korelasyon matrisiyle ölçün ve gerçek çeşitlendirme kurun.",
        footer: "Çoklu fon portföy ve korelasyon laboratuvarı",
        href: "/baskets",
        previewType: "correlation" as const,
      },
      {
        no: "10",
        tag: "Akademik PDF karne",
        metricLabel: "PDF · SPK 1-7",
        icon: FileCheck2,
        title: "Tek tıkla resmi PDF fon şeffaflık karnesi ve SPK risk eşleştirici",
        desc: "İncelediğiniz her fonun şeffaflık, SPKn Md. 52-53 kanıt ve risk metriklerini tek sayfalık yazdırılabilir akademik PDF raporu olarak oluşturun.",
        footer: "Tek sayfalık rapor ve yatırımcı risk uyumu",
        href: "/transparency?tab=SCORES_SPK",
        previewType: "pdf" as const,
      },
    ];

    return (
      <div className="min-h-screen bg-[#0b1018] text-[#e8ebf0] overflow-x-hidden">
        {/* Üst Gezinme Çubuğu */}
        <header className="fixed top-0 inset-x-0 z-50 border-b border-white/[0.08] bg-[#0b1018]/90 backdrop-blur-md">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#e8ebf0] flex items-center justify-center text-[#0b1018] font-mono text-xs font-semibold shrink-0">
                FG
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#e8ebf0] truncate">
                  Fon Güven &amp; Şeffaflık
                </div>
                <div className="text-xs text-[#7b8696] hidden sm:block truncate">
                  TÜBİTAK 2209-A Araştırma Platformu
                </div>
              </div>
            </div>

            <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-[#9aa4b2]">
              <a
                href="#onboarding-guide"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToGuide();
                }}
                className="hover:text-[#e8ebf0] transition-colors"
              >
                Nasıl çalışır
              </a>
              <a
                href="#bento-labs"
                className="hover:text-[#e8ebf0] transition-colors"
              >
                Laboratuvarlar
              </a>
              <a
                href="#unique-academic-tech"
                className="hover:text-[#e8ebf0] transition-colors"
              >
                Akademik modüller
              </a>
              <a
                href="#live-stats"
                className="hover:text-[#e8ebf0] transition-colors"
              >
                Veri altyapısı
              </a>
            </nav>

            <div className="flex items-center gap-4 shrink-0">
              <button
                type="button"
                onClick={() => navigateToModule("/survey")}
                className="hidden sm:inline-flex items-center text-xs font-medium text-[#9aa4b2] hover:text-[#e8ebf0] transition-colors"
              >
                Araştırma anketi
              </button>
              <button
                type="button"
                onClick={enterDashboardMode}
                className="h-9 px-4 rounded-lg bg-[#e8ebf0] hover:bg-white text-[#0b1018] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <span>Panele giriş yap</span>
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>
          </div>
        </header>

        {/* ASİMETRİK BÖLÜNMÜŞ HERO (SOL METİN · SAĞ CANLI ÜRÜN TERMİNALİ) */}
        <section className="pt-28 pb-16 lg:pt-36 lg:pb-24 border-b border-white/[0.08]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Sol Sütun: Başlık, Özet ve Aksiyonlar */}
              <div className="lg:col-span-5 space-y-6 animate-fade-rise">
                <div className="inline-flex items-center gap-2 text-xs font-mono text-[#9aa4b2]">
                  <span className="w-2 h-2 rounded-full bg-[#5b9cff]" />
                  <span>TÜBİTAK 2209-A · Sermaye piyasası şeffaflık projesi</span>
                </div>

                <h1 className="text-4xl sm:text-5xl font-medium tracking-[-0.03em] leading-[1.08] text-[#e8ebf0]">
                  Yatırım fonlarını nominal getiriyle değil, kanıt ve reel alım gücüyle ölçün
                </h1>

                <p className="text-base sm:text-lg text-[#9aa4b2] leading-relaxed max-w-xl">
                  Enflasyon, yönetim ücreti ve stopaj etkisini Fisher denklemiyle hesaplayın; fon bülteni vaatlerini canlı TEFAS kayıtları ve SPKn Md. 52-53 güvencesiyle denetleyin.
                </p>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={enterDashboardMode}
                    className="h-11 px-5 rounded-lg bg-[#e8ebf0] hover:bg-white text-[#0b1018] font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>Analiz paneline giriş yap</span>
                    <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                  </button>

                  <button
                    type="button"
                    onClick={scrollToGuide}
                    className="h-11 px-5 rounded-lg bg-[#101722] hover:bg-[#151e2c] border border-white/[0.1] text-[#e8ebf0] font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>Nasıl çalışır</span>
                    <ChevronDown className="w-4 h-4 text-[#7b8696]" strokeWidth={1.5} />
                  </button>
                </div>

                <div className="pt-4 border-t border-white/[0.08] grid grid-cols-3 gap-4 text-xs">
                  <div>
                    <div className="font-mono tabular-nums text-base font-medium text-[#e8ebf0]">
                      {totalRecords}+
                    </div>
                    <div className="text-[#7b8696] mt-0.5">TEFAS fiyat kaydı</div>
                  </div>
                  <div>
                    <div className="font-mono tabular-nums text-base font-medium text-[#e8ebf0]">
                      {trackedCount} fon
                    </div>
                    <div className="text-[#7b8696] mt-0.5">Canlı piyasa takibi</div>
                  </div>
                  <div>
                    <div className="font-mono tabular-nums text-base font-medium text-[#e8ebf0]">
                      SPKn 52-53
                    </div>
                    <div className="text-[#7b8696] mt-0.5">15 mevzuat kanıtı</div>
                  </div>
                </div>
              </div>

              {/* Sağ Sütun: Gerçek Ürün Önizleme Terminali (Hero Moment) */}
              <div className="lg:col-span-7">
                <div className="rounded-2xl bg-[#101722] border border-white/[0.1] overflow-hidden">
                  {/* Terminal Üst Barı */}
                  <div className="px-5 py-3.5 border-b border-white/[0.08] bg-[#141518] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-[#4cc38a] shrink-0" />
                      <span className="text-xs font-medium text-[#e8ebf0] truncate">
                        TEFAS Şeffaflık &amp; Performans Denetim Masası
                      </span>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-[#7b8696] shrink-0">
                      {compareData?.actual_end_date || "2026-10-16"} · Baz 100
                    </span>
                  </div>

                  {/* Önizleme İçeriği */}
                  <div className="p-5 space-y-5">
                    {/* Canlı Fon Tablosu */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-white/[0.08] text-[#7b8696]">
                            <th className="py-2 pr-3 font-medium">Kod</th>
                            <th className="py-2 px-3 font-medium">Fon ünvanı</th>
                            <th className="py-2 px-3 font-medium text-right">Dönem getiri</th>
                            <th className="py-2 px-3 font-medium text-right">Max DD</th>
                            <th className="py-2 pl-3 font-medium text-right">Şeffaflık</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {previewFunds.map((row: any, idx: number) => (
                            <tr
                              key={row.code}
                              className={idx === 0 ? "bg-white/[0.03]" : ""}
                            >
                              <td className="py-2.5 pr-3 font-mono font-medium text-[#5b9cff] relative">
                                {idx === 0 && (
                                  <span
                                    aria-hidden="true"
                                    className="absolute left-0 top-1.5 bottom-1.5 w-[2px] bg-[#5b9cff]"
                                  />
                                )}
                                <span className={idx === 0 ? "pl-2" : ""}>
                                  {row.code}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-[#d4d4d8] max-w-[200px] truncate">
                                {row.name}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                                  row.ret >= 0
                                    ? "text-[#4cc38a]"
                                    : "text-[#e5484d]"
                                }`}
                              >
                                {row.ret >= 0 ? "+" : ""}%
                                {formatNumberTR(row.ret, 1)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#9aa4b2]">
                                -%{formatNumberTR(row.mdd, 1)}
                              </td>
                              <td className="py-2.5 pl-3 text-right">
                                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[#e8ebf0]">
                                  <span>{row.score}/100</span>
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Alt Grafik & Fisher Denklemi Özeti */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pt-2 border-t border-white/[0.08]">
                      <div className="sm:col-span-7 p-3.5 rounded-xl bg-[#0b1018] border border-white/[0.06] space-y-2">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[#9aa4b2] font-medium">
                            Su altında kalma (underwater) eğrisi
                          </span>
                          <span className="font-mono tabular-nums text-[#e5484d]">
                            MDD -%12,4
                          </span>
                        </div>
                        <svg
                          viewBox="0 0 320 60"
                          className="w-full h-14 overflow-visible"
                        >
                          <line
                            x1="0"
                            y1="8"
                            x2="320"
                            y2="8"
                            stroke="rgba(255,255,255,0.12)"
                            strokeDasharray="3 3"
                            strokeWidth="1"
                          />
                          <line
                            x1="0"
                            y1="32"
                            x2="320"
                            y2="32"
                            stroke="rgba(255,255,255,0.06)"
                            strokeWidth="1"
                          />
                          <path
                            d="M0,8 L30,8 L58,24 L92,46 L128,36 L160,50 L196,22 L222,8 L250,8 L278,28 L302,14 L320,8 L320,8 Z"
                            fill="rgba(229,72,77,0.16)"
                          />
                          <path
                            d="M0,8 L30,8 L58,24 L92,46 L128,36 L160,50 L196,22 L222,8 L250,8 L278,28 L302,14 L320,8"
                            fill="none"
                            stroke="#e5484d"
                            strokeWidth="1.75"
                            strokeLinejoin="round"
                          />
                        </svg>
                        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#7b8696]">
                          <span>Zirve hizası 0,0%</span>
                          <span>En uzun toparlanma: 38 iş günü</span>
                        </div>
                      </div>

                      <div className="sm:col-span-5 p-3.5 rounded-xl bg-[#0b1018] border border-white/[0.06] flex flex-col justify-between space-y-3">
                        <div>
                          <div className="text-[11px] text-[#7b8696]">
                            Fisher net reel getiri örneği
                          </div>
                          <div className="text-2xl font-mono tabular-nums font-medium text-[#4cc38a] mt-1">
                            +%18,4
                          </div>
                          <div className="text-[11px] text-[#9aa4b2] mt-0.5">
                            TÜFE, stopaj ve TGO arındırılmış
                          </div>
                        </div>
                        <div className="pt-2.5 border-t border-white/[0.06] flex items-center justify-between text-[11px] font-mono text-[#7b8696]">
                          <span>Style drift: %2,4</span>
                          <span className="text-[#e8ebf0]">Uyumlu</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* KAYDIRILABİLİR ANA BÖLÜMLER */}
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-20 space-y-24">
          {/* BÖLÜM A — 3 ADIMDA NASIL KULLANILIR */}
          <section id="onboarding-guide" className="scroll-mt-24 space-y-8">
            <div className="max-w-2xl space-y-2">
              <div className="text-xs font-mono text-[#7b8696]">
                Kullanım akışı
              </div>
              <h2 className="text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#e8ebf0]">
                3 adımda şeffaf fon analizi
              </h2>
              <p className="text-sm sm:text-base text-[#9aa4b2]">
                Karmaşık finansal tablolar arasında kaybolmadan bilimsel fon denetimini üç net adımda tamamlayın.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                {
                  no: "01",
                  icon: Search,
                  title: "Fonu veya sepetini seç",
                  desc: "TEFAS veri havuzundan incelemek istediğiniz fonları seçin veya Sanal Sepet Laboratuvarında kendi ağırlıklı portföyünüzü oluşturun.",
                },
                {
                  no: "02",
                  icon: ShieldCheck,
                  title: "Şeffaflık ve vaat denetimi yap",
                  desc: "Fonun aylık bültenindeki vaatlerle fiili portföy dağılımını (style drift), SPK kanıtlarını ve Katılım/ESG uyumunu tek ekranda denetleyin.",
                },
                {
                  no: "03",
                  icon: Calculator,
                  title: "Gerçek alım gücünü ve riskini ölç",
                  desc: "Fisher reel getiri simülatörü, davranışsal finans (panik satışı ve DCA) ve kriz stres testi ile enflasyondan arındırılmış net kazancınızı görün.",
                },
              ].map((step) => {
                const Icon = step.icon;
                return (
                  <div
                    key={step.no}
                    className="p-6 rounded-xl bg-[#101722] border border-white/[0.08] space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <div className="w-9 h-9 rounded-lg bg-[#151e2c] border border-white/[0.08] flex items-center justify-center">
                        <Icon
                          className="w-4 h-4 text-[#9aa4b2]"
                          strokeWidth={1.5}
                        />
                      </div>
                      <span className="text-xs font-mono tabular-nums text-[#7b8696]">
                        {step.no}
                      </span>
                    </div>
                    <h3 className="text-base font-medium text-[#e8ebf0]">
                      {step.title}
                    </h3>
                    <p className="text-sm text-[#9aa4b2] leading-relaxed">
                      {step.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* BÖLÜM B — 6 TEMEL AKADEMİK LABORATUVAR */}
          <section id="bento-labs" className="scroll-mt-24 space-y-8">
            <div className="max-w-2xl space-y-2">
              <div className="text-xs font-mono text-[#7b8696]">
                Çalışma modülleri
              </div>
              <h2 className="text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#e8ebf0]">
                Platformdaki 6 akademik laboratuvar
              </h2>
              <p className="text-sm sm:text-base text-[#9aa4b2]">
                Her modül, yatırım fonlarını yalnızca geçmiş fiyatıyla değil; hukuki güvencesi, reel alım gücü ve portföy sadakatiyle analiz eder.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {BENTO_LABS.map((lab, idx) => {
                const Icon = lab.icon;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => navigateToModule(lab.href)}
                    className="text-left p-6 rounded-xl bg-[#101722] border border-white/[0.08] hover:border-white/[0.18] hover:bg-[#1e1f24] transition-colors flex flex-col justify-between space-y-6 group"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <Icon
                          className="w-4 h-4 text-[#9aa4b2]"
                          strokeWidth={1.5}
                        />
                        <span className="text-xs font-mono text-[#7b8696]">
                          {lab.meta}
                        </span>
                      </div>
                      <h3 className="text-base font-medium text-[#e8ebf0]">
                        {lab.title}
                      </h3>
                      <p className="text-sm text-[#9aa4b2] leading-relaxed">
                        {lab.desc}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between text-xs font-medium text-[#5b9cff]">
                      <span>Aracı aç</span>
                      <ArrowRight
                        className="w-4 h-4 transition-transform group-hover:translate-x-0.5"
                        strokeWidth={1.5}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* BÖLÜM C — 10 AKADEMİK TEKNOLOJİ VİTRİNİ */}
          <section id="unique-academic-tech" className="scroll-mt-24 space-y-8">
            <div className="max-w-3xl space-y-2">
              <div className="text-xs font-mono text-[#7b8696]">
                Akademik araştırma teknolojileri · 10 modül
              </div>
              <h2 className="text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#e8ebf0]">
                Klasik finans portallarında bulunmayan 10 denetim ve analiz aracı
              </h2>
              <p className="text-sm sm:text-base text-[#9aa4b2] leading-relaxed">
                Standart finans siteleri yalnızca geçmiş yüzdesel getiriyi listeler. TÜBİTAK 2209-A araştırma altyapımız ise su altında kalma süresini, balina çıkışlarını, gizli indekslemeyi, bülten sapmalarını ve reel alım gücü erimesini matematiksel modellerle ölçer.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {UNIQUE_MODULES.map((mod) => {
                const Icon = mod.icon;
                return (
                  <div
                    key={mod.no}
                    className="p-6 rounded-xl bg-[#101722] border border-white/[0.08] flex flex-col justify-between space-y-5"
                  >
                    <div className="space-y-3.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-2 font-mono text-[#7b8696]">
                          <Icon className="w-4 h-4 text-[#9aa4b2]" strokeWidth={1.5} />
                          <span>{mod.no} · {mod.tag}</span>
                        </span>
                        <span className="font-mono text-[#9aa4b2]">
                          {mod.metricLabel}
                        </span>
                      </div>

                      <h3 className="text-base font-medium text-[#e8ebf0]">
                        {mod.title}
                      </h3>

                      <p className="text-sm text-[#9aa4b2] leading-relaxed">
                        {mod.desc}
                      </p>

                      {/* Kompakt Veri Önizleme Şeridi */}
                      {mod.previewType === "underwater" && (
                        <div className="p-3 rounded-lg bg-[#0b1018] border border-white/[0.06] space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#7b8696]">
                            <span>Zirve (0,0%)</span>
                            <span className="text-[#e5484d]">
                              38 iş günü · MDD -%14,2
                            </span>
                          </div>
                          <svg
                            viewBox="0 0 320 42"
                            className="w-full h-10 overflow-visible"
                          >
                            <line
                              x1="0"
                              y1="6"
                              x2="320"
                              y2="6"
                              stroke="rgba(255,255,255,0.12)"
                              strokeDasharray="3 3"
                              strokeWidth="1"
                            />
                            <path
                              d="M0,6 L28,6 L54,18 L84,36 L118,28 L150,38 L184,16 L210,6 L240,6 L270,24 L298,12 L320,6 Z"
                              fill="rgba(229,72,77,0.16)"
                            />
                            <path
                              d="M0,6 L28,6 L54,18 L84,36 L118,28 L150,38 L184,16 L210,6 L240,6 L270,24 L298,12 L320,6"
                              fill="none"
                              stroke="#e5484d"
                              strokeWidth="1.5"
                            />
                          </svg>
                        </div>
                      )}

                      {mod.previewType === "whale" && (
                        <div className="p-3 rounded-lg bg-[#0b1018] border border-white/[0.06] grid grid-cols-3 gap-2 text-center">
                          <div>
                            <div className="text-[11px] text-[#7b8696]">Kişi başı</div>
                            <div className="text-xs font-mono tabular-nums font-medium text-[#e8ebf0] mt-0.5">
                              184.500 TL
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-[#7b8696]">30G akış</div>
                            <div className="text-xs font-mono tabular-nums font-medium text-[#4cc38a] mt-0.5">
                              +%6,8
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-[#7b8696]">Likidite</div>
                            <div className="text-xs font-medium text-[#e8ebf0] mt-0.5">
                              Stabil
                            </div>
                          </div>
                        </div>
                      )}

                      {mod.previewType === "closet" && (
                        <div className="p-3 rounded-lg bg-[#0b1018] border border-white/[0.06] flex items-center justify-between gap-3 text-xs font-mono tabular-nums">
                          <span className="text-[#9aa4b2]">
                            R² = 0,68 · Aktif seçim
                          </span>
                          <span className="text-[#4cc38a] font-medium">
                            Jensen α: +%6,40
                          </span>
                        </div>
                      )}

                      {mod.previewType === "drift" && (
                        <div className="p-3 rounded-lg bg-[#0b1018] border border-white/[0.06] space-y-2 text-xs">
                          <div className="flex items-center justify-between font-mono tabular-nums">
                            <span className="text-[#9aa4b2]">Hisse vaadi: %80</span>
                            <span className="text-[#4cc38a]">Fiili: %82,4</span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden flex">
                            <div className="bg-[#5b9cff] h-full" style={{ width: "82%" }} />
                            <div className="bg-[#4cc38a] h-full" style={{ width: "18%" }} />
                          </div>
                        </div>
                      )}

                      {mod.previewType === "esg" && (
                        <div className="p-3 rounded-lg bg-[#0b1018] border border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                          <span className="text-[#9aa4b2]">
                            Faizli enstrüman: %0,00
                          </span>
                          <span className="text-[#4cc38a]">Tam uyumlu</span>
                        </div>
                      )}

                      {mod.previewType === "fisher" && (
                        <div className="p-3 rounded-lg bg-[#0b1018] border border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                          <span className="text-[#9aa4b2]">
                            (1 + r_net) / (1 + π) − 1
                          </span>
                          <span className="text-[#e5484d]">10Y TGO: -%26,3</span>
                        </div>
                      )}

                      {mod.previewType === "behavioral" && (
                        <div className="p-3 rounded-lg bg-[#0b1018] border border-white/[0.06] grid grid-cols-3 gap-2 text-center text-xs font-mono tabular-nums">
                          <div>
                            <div className="text-[11px] text-[#7b8696] font-sans">Sabırlı</div>
                            <div className="text-[#4cc38a] font-medium mt-0.5">+%42,8</div>
                          </div>
                          <div>
                            <div className="text-[11px] text-[#7b8696] font-sans">DCA</div>
                            <div className="text-[#5b9cff] font-medium mt-0.5">+%47,1</div>
                          </div>
                          <div>
                            <div className="text-[11px] text-[#7b8696] font-sans">Panik</div>
                            <div className="text-[#e5484d] font-medium mt-0.5">+%11,4</div>
                          </div>
                        </div>
                      )}

                      {mod.previewType === "heatmap" && (
                        <div className="p-3 rounded-lg bg-[#0b1018] border border-white/[0.06] grid grid-cols-4 sm:grid-cols-8 gap-1.5 text-center">
                          {[
                            "+4,2",
                            "+6,1",
                            "-1,8",
                            "+5,4",
                            "+3,9",
                            "-0,9",
                            "+7,2",
                            "+4,8",
                          ].map((v, i) => (
                            <span
                              key={i}
                              className={`py-1 rounded text-[11px] font-mono tabular-nums ${
                                v.startsWith("+")
                                  ? "bg-[#4cc38a]/15 text-[#4cc38a]"
                                  : "bg-[#e5484d]/15 text-[#e5484d]"
                              }`}
                            >
                              {v}%
                            </span>
                          ))}
                        </div>
                      )}

                      {mod.previewType === "correlation" && (
                        <div className="p-3 rounded-lg bg-[#0b1018] border border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                          <span className="text-[#4cc38a]">AFT × TTA: r = 0,18</span>
                          <span className="text-[#7b8696]">Eşik: r &gt; 0,80</span>
                        </div>
                      )}

                      {mod.previewType === "pdf" && (
                        <div className="p-3 rounded-lg bg-[#0b1018] border border-white/[0.06] flex items-center justify-between gap-2 text-xs font-mono">
                          <span className="text-[#d4d4d8]">
                            Akademik fon şeffaflık karnesi (.pdf)
                          </span>
                          <span className="text-[#7b8696]">SPK 1-7</span>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between gap-2">
                      <span className="text-xs text-[#7b8696] truncate">
                        {mod.footer}
                      </span>
                      <button
                        type="button"
                        onClick={() => navigateToModule(mod.href)}
                        className="h-8 px-3 rounded-lg bg-[#151e2c] hover:bg-[#2c2d33] border border-white/[0.08] text-[#e8ebf0] text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors"
                      >
                        <span>Analizde gör</span>
                        <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* BÖLÜM D — VERİ ALTYAPISI ÖZETİ */}
          <section
            id="live-stats"
            className="scroll-mt-24 p-6 sm:p-8 rounded-2xl bg-[#101722] border border-white/[0.08]"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08]">
              <div className="pt-4 first:pt-0 sm:pt-0 sm:pl-6 first:pl-0 space-y-1">
                <div className="text-xs text-[#7b8696]">TEFAS veri entegrasyonu</div>
                <div className="text-2xl sm:text-3xl font-mono tabular-nums font-medium text-[#e8ebf0]">
                  {totalRecords}+
                </div>
                <div className="text-xs text-[#9aa4b2]">
                  {trackedCount} gerçek yatırım fonu zaman serisi
                </div>
              </div>

              <div className="pt-4 sm:pt-0 sm:pl-6 space-y-1">
                <div className="text-xs text-[#7b8696]">Akademik formül motoru</div>
                <div className="text-2xl sm:text-3xl font-mono font-medium text-[#e8ebf0]">
                  Fisher · Sharpe
                </div>
                <div className="text-xs text-[#9aa4b2]">
                  R², Jensen alfası (α), Sortino ve MDD
                </div>
              </div>

              <div className="pt-4 sm:pt-0 sm:pl-6 space-y-1">
                <div className="text-xs text-[#7b8696]">Kalıcı bulut depolama</div>
                <div className="text-2xl sm:text-3xl font-mono font-medium text-[#e8ebf0]">
                  PostgreSQL
                </div>
                <div className="text-xs text-[#9aa4b2]">
                  Neon Serverless · Otomatik günlük senkron
                </div>
              </div>

              <div className="pt-4 sm:pt-0 sm:pl-6 space-y-1">
                <div className="text-xs text-[#7b8696]">Mevzuat dayanağı</div>
                <div className="text-2xl sm:text-3xl font-mono font-medium text-[#e8ebf0]">
                  SPKn 52-53
                </div>
                <div className="text-xs text-[#9aa4b2]">
                  Takasbank saklama ve 15 resmi kanıt kartı
                </div>
              </div>
            </div>
          </section>

          {/* BÖLÜM E — ALT KAPANIŞ ÇAĞRISI */}
          <section className="p-8 sm:p-10 rounded-2xl bg-[#101722] border border-white/[0.08] border-t-2 border-t-[#5b9cff] flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="text-xs font-mono text-[#7b8696]">
                TÜBİTAK 2209-A açık bilim ve yatırımcı okuryazarlığı
              </div>
              <h2 className="text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#e8ebf0]">
                Finansal verileri şeffaf ve bilimsel ölçütlerle inceleyin
              </h2>
              <p className="text-sm text-[#9aa4b2] leading-relaxed">
                Uygulama paneline geçerek {trackedCount}+ gerçek TEFAS fonunu karşılaştırın veya 14 soruluk araştırma anketine katılarak kişisel finansal okuryazarlık karnenizi görüntüleyin.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={enterDashboardMode}
                className="h-11 px-5 rounded-lg bg-[#e8ebf0] hover:bg-white text-[#0b1018] font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span>Panele giriş yap</span>
                <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
              </button>
              <button
                type="button"
                onClick={() => navigateToModule("/survey")}
                className="h-11 px-5 rounded-lg bg-[#151e2c] hover:bg-[#2c2d33] border border-white/[0.1] text-[#e8ebf0] font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span>Araştırma anketine katıl</span>
                <ArrowRight className="w-4 h-4 text-[#7b8696]" strokeWidth={1.5} />
              </button>
            </div>
          </section>
        </div>

        {/* Alt Bilgilendirme Satırı */}
        <footer className="border-t border-white/[0.08] py-6 text-center text-xs text-[#7b8696] px-4">
          TÜBİTAK 2209-A Üniversite Öğrencileri Araştırma Projeleri Destekleme Programı · Bu platformdaki hiçbir veri yatırım tavsiyesi değildir (YTD).
        </footer>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // UYGULAMA PANELİ (DASHBOARD GÖRÜNÜMÜ — SOL MENÜ AKTİF)
  // ─────────────────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="p-6 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] space-y-4">
        <div className="h-5 bg-black/[0.06] dark:bg-white/[0.06] rounded w-1/3" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-24 bg-black/[0.04] dark:bg-white/[0.04] rounded-lg"
            />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-5 rounded-xl border border-[#dc2626]/30 bg-[#dc2626]/[0.06] text-[#171717] dark:text-[#e8ebf0]">
        <div className="flex items-center gap-2 font-medium text-sm mb-1 text-[#dc2626] dark:text-[#e5484d]">
          <AlertTriangle className="w-4 h-4" strokeWidth={1.5} />
          <span>Canlı veri bağlantı hatası</span>
        </div>
        <p className="text-xs text-[#525252] dark:text-[#9aa4b2]">{error}</p>
      </div>
    );
  }

  const filteredSummaries = summaries.filter((f: any) => {
    const q = searchQuery.trim().toLowerCase();
    const matchSearch =
      !q ||
      f.fund_code.toLowerCase().includes(q) ||
      (f.fund_title || "").toLowerCase().includes(q) ||
      (f.fund_type || "").toLowerCase().includes(q);
    if (!matchSearch) return false;
    if (selectedCat === "ALL") return true;
    const t = ((f.fund_type || "") + " " + (f.fund_title || "")).toUpperCase();
    if (selectedCat === "HISSE")
      return t.includes("HİSSE") && !t.includes("YABANCI");
    if (selectedCat === "YABANCI")
      return (
        t.includes("YABANCI") || t.includes("TEKNOLOJİ") || t.includes("AMER")
      );
    if (selectedCat === "ALTIN")
      return (
        t.includes("ALTIN") || t.includes("GÜMÜŞ") || t.includes("KIYMETLİ")
      );
    if (selectedCat === "PARA") return t.includes("PARA PİYASASI");
    if (selectedCat === "DEGISKEN") return t.includes("DEĞİŞKEN");
    if (selectedCat === "KATILIM") return t.includes("KATILIM");
    if (selectedCat === "BORCLANMA")
      return (
        t.includes("EUROBOND") ||
        t.includes("BORÇLANMA") ||
        t.includes("EMTİA")
      );
    return true;
  });

  const displayedSummaries = showAllFunds
    ? filteredSummaries
    : filteredSummaries.slice(0, 10);

  return (
    <div className="space-y-6">
      {/* 1. Üst Genel Bakış ve Sistem Doğrulama Kartı */}
      <div className="p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] border-l-2 border-l-[#1d4ed8] dark:border-l-[#5b9cff]">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="text-xs font-mono text-[#737373] dark:text-[#7b8696]">
              TÜBİTAK 2209-A araştırma projesi · Gerçek piyasa verisi
            </div>
            <h2 className="text-xl sm:text-2xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0]">
              Genel bakış ve TEFAS fon özeti
            </h2>
            <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] max-w-3xl leading-relaxed">
              Tüm analizler{" "}
              <span className="font-mono tabular-nums font-medium text-[#171717] dark:text-[#e8ebf0]">
                {Number(
                  dbSum.total_real_tefas_price_records || 0
                ).toLocaleString("tr-TR")}
              </span>{" "}
              gerçek TEFAS işlem günü kaydına ({dbSum.oldest_price_date} &rarr;{" "}
              {dbSum.latest_price_date},{" "}
              <span className="font-mono tabular-nums font-medium text-[#171717] dark:text-[#e8ebf0]">
                {dbSum.tracked_funds_count} fon
              </span>
              ), hukuki kanıtlar ise 6362 sayılı SPKn ve SPK tebliğlerine dayanır.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <Link
              href="/evidence"
              className="h-9 px-3.5 rounded-lg bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018] font-medium text-xs hover:opacity-90 transition-opacity inline-flex items-center gap-1.5"
            >
              <ShieldCheck className="w-4 h-4" strokeWidth={1.5} />
              <span>15 kanıt kartı</span>
            </Link>
            <Link
              href="/baskets"
              className="h-9 px-3.5 rounded-lg bg-[#eeeeea] dark:bg-[#151e2c] border border-black/[0.08] dark:border-white/[0.08] text-[#171717] dark:text-[#e8ebf0] font-medium text-xs hover:bg-[#e6e6e1] dark:hover:bg-[#2c2d33] transition-colors inline-flex items-center gap-1.5"
            >
              <Briefcase className="w-4 h-4 text-[#737373] dark:text-[#7b8696]" strokeWidth={1.5} />
              <span>Sanal sepet laboratuvarı</span>
            </Link>
          </div>
        </div>
      </div>

      {/* 2. Kompakt Okuryazarlık Anketi Davet Şeridi */}
      <div className="px-5 py-3.5 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <GraduationCap
            className="w-4 h-4 text-[#1d4ed8] dark:text-[#5b9cff] shrink-0"
            strokeWidth={1.5}
          />
          <span className="text-xs sm:text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
            Finansal okuryazarlık ve SPK risk profili testi
          </span>
          <span className="text-xs text-[#525252] dark:text-[#9aa4b2]">
            14 soruda Takasbank güvencesi, stopaj ve ücret bilginizi ölçün.
          </span>
        </div>

        <Link
          href="/survey"
          className="h-8 px-3.5 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white font-medium text-xs inline-flex items-center gap-1.5 shrink-0 transition-colors"
        >
          <span>Testi çöz</span>
          <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
        </Link>
      </div>

      {/* 3. 4 Temel Modül Yönlendirme Kartları */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono text-[#737373] dark:text-[#7b8696]">
                Hukuki güvence
              </span>
              <ShieldCheck
                className="w-4 h-4 text-[#737373] dark:text-[#7b8696]"
                strokeWidth={1.5}
              />
            </div>
            <h3 className="font-medium text-sm text-[#171717] dark:text-[#e8ebf0]">
              Fonlara Güven &amp; Kanıt Merkezi
            </h3>
            <p className="text-xs text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
              SPKn Md. 52-53 varlık ayrılığı, Takasbank saklama güvencesi ve{" "}
              <span className="font-mono tabular-nums font-medium text-[#171717] dark:text-[#e8ebf0]">
                {dbSum.evidence_cards_count}
              </span>{" "}
              mevzuat kanıt kartı.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-black/[0.06] dark:border-white/[0.06] text-xs font-medium">
            <Link
              href="/evidence"
              className="text-[#1d4ed8] dark:text-[#5b9cff] hover:underline inline-flex items-center gap-1"
            >
              <span>15 kanıt kartı</span>
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
            </Link>
            <span className="text-[#d4d4d8] dark:text-[#3f3f46]">·</span>
            <Link
              href="/transparency"
              className="text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0] inline-flex items-center gap-1"
            >
              <span>Şeffaflık</span>
            </Link>
          </div>
        </div>

        <Link
          href="/bulletins"
          className="p-5 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/20 transition-colors flex flex-col justify-between space-y-4 group"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono tabular-nums text-[#737373] dark:text-[#7b8696]">
                {dbSum.bulletins_count} rapor
              </span>
              <FileText
                className="w-4 h-4 text-[#737373] dark:text-[#7b8696]"
                strokeWidth={1.5}
              />
            </div>
            <h3 className="font-medium text-sm text-[#171717] dark:text-[#e8ebf0]">
              Fon Bültenleri &amp; Raporlar
            </h3>
            <p className="text-xs text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
              Resmi veriler ile yönetici yorumlarını ayıran 7 başlıklı kaynak atıflı bülten özetleri ve dönem kıyaslaması.
            </p>
          </div>
          <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.06] text-xs font-medium text-[#1d4ed8] dark:text-[#5b9cff] inline-flex items-center gap-1">
            <span>Bültenleri aç</span>
            <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
          </div>
        </Link>

        <Link
          href="/analytics"
          className="p-5 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/20 transition-colors flex flex-col justify-between space-y-4 group"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono tabular-nums text-[#737373] dark:text-[#7b8696]">
                5 sekme · {dbSum.tracked_funds_count} fon
              </span>
              <LineChart
                className="w-4 h-4 text-[#737373] dark:text-[#7b8696]"
                strokeWidth={1.5}
              />
            </div>
            <h3 className="font-medium text-sm text-[#171717] dark:text-[#e8ebf0]">
              Fon Performans Analizi
            </h3>
            <p className="text-xs text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
              100 bazlı normalize grafik, aylık ısı haritası, reel getiri, stres testi ve su altı (underwater) analizi.
            </p>
          </div>
          <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.06] text-xs font-medium text-[#1d4ed8] dark:text-[#5b9cff] inline-flex items-center gap-1">
            <span>Analiz laboratuvarını aç</span>
            <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
          </div>
        </Link>

        <Link
          href="/baskets"
          className="p-5 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/20 transition-colors flex flex-col justify-between space-y-4 group"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono text-[#737373] dark:text-[#7b8696]">
                Portföy ve korelasyon
              </span>
              <Briefcase
                className="w-4 h-4 text-[#737373] dark:text-[#7b8696]"
                strokeWidth={1.5}
              />
            </div>
            <h3 className="font-medium text-sm text-[#171717] dark:text-[#e8ebf0]">
              Sanal Sepet Laboratuvarı
            </h3>
            <p className="text-xs text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
              Özel TL tutarlarıyla çoklu fon sepeti kurulumu, Pearson korelasyon matrisi (r) ve ağırlıklı getiri simülasyonu.
            </p>
          </div>
          <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.06] text-xs font-medium text-[#1d4ed8] dark:text-[#5b9cff] inline-flex items-center gap-1">
            <span>Simülatörü aç</span>
            <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
          </div>
        </Link>
      </div>

      {/* 4. Güncel TEFAS Fonları Performans Özeti Tablosu */}
      <div className="p-5 sm:p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0]">
                Takip edilen {summaries.length} TEFAS yatırım fonu
              </h3>
              <span className="text-xs font-mono px-2 py-0.5 rounded bg-[#eeeeea] dark:bg-[#151e2c] text-[#16a34a] dark:text-[#4cc38a] border border-black/[0.06] dark:border-white/[0.06]">
                Canlı veri
              </span>
            </div>
            <p className="text-xs font-mono tabular-nums text-[#737373] dark:text-[#7b8696] mt-1">
              {compareData?.actual_start_date} &rarr;{" "}
              {compareData?.actual_end_date} ·{" "}
              {compareData?.common_trading_days_count} ortak işlem günü
            </p>
          </div>
          <Link
            href="/analytics"
            className="text-xs font-medium text-[#1d4ed8] dark:text-[#5b9cff] hover:underline inline-flex items-center gap-1"
          >
            <span>Detaylı 100 bazlı grafik</span>
            <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
          </Link>
        </div>

        {/* Kategori ve Arama Filtreleri */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-black/[0.06] dark:border-white/[0.06]">
          <div className="flex flex-wrap gap-1.5">
            {[
              { key: "ALL", label: `Tümü (${summaries.length})` },
              { key: "HISSE", label: "Yerli hisse" },
              { key: "YABANCI", label: "Yabancı ve teknoloji" },
              { key: "ALTIN", label: "Altın ve gümüş" },
              { key: "PARA", label: "Para piyasası" },
              { key: "DEGISKEN", label: "Değişken" },
              { key: "KATILIM", label: "Katılım" },
              { key: "BORCLANMA", label: "Eurobond / Borçlanma" },
            ].map((cat) => (
              <button
                key={cat.key}
                onClick={() => setSelectedCat(cat.key)}
                className={`h-8 px-2.5 rounded-lg text-xs font-medium transition-colors ${
                  selectedCat === cat.key
                    ? "bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018]"
                    : "bg-[#eeeeea] dark:bg-[#151e2c] text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0]"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
          <input
            type="text"
            placeholder="Fon kodu veya ünvanı ara"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-9 px-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-xs text-[#171717] dark:text-[#e8ebf0] placeholder:text-[#737373] dark:placeholder:text-[#7b8696] focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]/30 w-full md:w-56"
          />
        </div>

        {compareData?.date_warning && (
          <div className="p-3 rounded-lg bg-[#eeeeea] dark:bg-[#151e2c] border border-black/[0.08] dark:border-white/[0.08] text-xs text-[#525252] dark:text-[#9aa4b2]">
            <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
              Tatil günü çözümleme bildirimi:
            </span>{" "}
            {compareData.date_warning}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead className="sticky top-0 bg-white dark:bg-[#101722] z-10">
              <tr className="border-b border-black/[0.08] dark:border-white/[0.08] text-xs text-[#737373] dark:text-[#7b8696]">
                <th className="py-2.5 pr-4 font-medium">Fon kodu</th>
                <th className="py-2.5 px-4 font-medium">Fon ünvanı ve türü</th>
                <th className="py-2.5 px-4 font-medium text-right">
                  Başlangıç fiyatı
                </th>
                <th className="py-2.5 px-4 font-medium text-right">
                  Güncel fiyat
                </th>
                <th className="py-2.5 px-4 font-medium text-right">
                  Dönem getirisi
                </th>
                <th className="py-2.5 px-4 font-medium text-right">
                  100 TL değeri
                </th>
                <th className="py-2.5 px-4 font-medium text-right">
                  Max Drawdown
                </th>
                <th className="py-2.5 pl-4 font-medium text-right">
                  Yıllık volatilite
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
              {displayedSummaries.map((f: any) => {
                const pos = f.return_pct >= 0;
                return (
                  <tr
                    key={f.fund_code}
                    className="hover:bg-[#f6f6f3] dark:hover:bg-white/[0.03] transition-colors"
                  >
                    <td className="py-3 pr-4 font-mono font-medium text-[#1d4ed8] dark:text-[#5b9cff]">
                      {f.fund_code}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                        {f.fund_title}
                      </div>
                      <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                        {f.fund_type}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#525252] dark:text-[#9aa4b2]">
                      {formatNumberTR(f.start_price, 6)} TL
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#171717] dark:text-[#e8ebf0]">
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
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#171717] dark:text-[#e8ebf0]">
                      {formatNumberTR(f.normalized_base_100_end)} TL
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#dc2626] dark:text-[#e5484d]">
                      -{formatNumberTR(f.max_drawdown_pct)}%
                    </td>
                    <td className="py-3 pl-4 text-right font-mono tabular-nums text-[#525252] dark:text-[#9aa4b2]">
                      {formatNumberTR(f.annualized_volatility_pct)}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Sayfalama / Tüm Fonları Gör Butonu */}
        {filteredSummaries.length > 10 && (
          <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-2">
            <span className="text-xs font-mono tabular-nums text-[#737373] dark:text-[#7b8696]">
              {displayedSummaries.length} / {filteredSummaries.length} fon gösteriliyor
            </span>
            <button
              type="button"
              onClick={() => setShowAllFunds(!showAllFunds)}
              className="h-8 px-3.5 rounded-lg bg-[#eeeeea] dark:bg-[#151e2c] hover:bg-[#e6e6e1] dark:hover:bg-[#2c2d33] border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium text-[#171717] dark:text-[#e8ebf0] transition-colors"
            >
              {showAllFunds
                ? "İlk 10 fonu göster"
                : `Tümünü göster (+${filteredSummaries.length - 10})`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function HomePage() {
  return <LandingAndDashboardContent />;
}
