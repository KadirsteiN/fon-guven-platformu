"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Compass,
  LineChart as LineChartIcon,
  Briefcase,
  ShieldCheck,
  BookOpen,
  LayoutDashboard,
  Search,
  Calculator,
  FileCheck2,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  getCachedMarketSnapshot,
  isoMinusDays,
  loadMarketSnapshot,
  signedPct,
  type FundSummary,
  type MarketSnapshot,
} from "@/lib/marketData";
import { sanitizePublicText } from "@/lib/publicText";
import SvgLineChart from "@/components/SvgLineChart";
import LandingAnalyticsShowcase from "@/components/LandingAnalyticsShowcase";
import ThemeToggle from "@/components/ThemeToggle";
import BrandMark, { useBranding } from "@/components/BrandMark";
import DarkVeilLazy from "@/components/motion/DarkVeilLazy";
import BlurText from "@/components/motion/BlurText";
import ScrollReveal from "@/components/motion/ScrollReveal";
import SpotlightCard from "@/components/motion/SpotlightCard";
import CountUp from "@/components/motion/CountUp";
import { PosNeg, Skeleton, SourceNote, btnPrimary, btnSecondary } from "@/components/ui";

const SERIES_COLORS = ["#5b9cff", "#7b8696", "#4b5563"];

const FEATURES = [
  {
    icon: LayoutDashboard,
    title: "Genel Bakış",
    desc: "Piyasa özeti, öne çıkan fonlar ve son yayımlanan bültenler tek ekranda.",
    href: "/dashboard",
  },
  {
    icon: Compass,
    title: "Fonları Keşfet",
    desc: "TEFAS fonlarını tür, getiri, risk ve ücrete göre süzün; fon detayında altı sekmeyle inceleyin.",
    href: "/funds",
  },
  {
    icon: LineChartIcon,
    title: "Fon Analizi",
    desc: "Performans, risk, maliyet, simülasyon ve ileri analiz: her ölçümde kaynak ve yöntem açık.",
    href: "/analytics",
  },
  {
    icon: Briefcase,
    title: "Portföyüm",
    desc: "Sanal portföy kurun; ağırlık, getiri katkısı ve korelasyon matrisiyle çeşitlenmeyi görün.",
    href: "/baskets",
  },
  {
    icon: ShieldCheck,
    title: "Güven Merkezi",
    desc: "Şeffaflık puanı, teknik denetimler ve 15 resmî mevzuat kanıtı.",
    href: "/transparency",
  },
  {
    icon: BookOpen,
    title: "Bilgi Merkezi",
    desc: "Kaynak atıflı fon bültenleri, finansal sözlük ve yatırımcı araştırması.",
    href: "/bulletins",
  },
];

const STEPS = [
  {
    n: "01",
    icon: Search,
    title: "Keşfedin",
    desc: "Fon kodu veya adıyla arayın, türe ve risk düzeyine göre daraltın.",
  },
  {
    n: "02",
    icon: Calculator,
    title: "Analiz edin",
    desc: "Getiri, azami düşüş ve maliyet etkisini aynı tarih aralığında karşılaştırın.",
  },
  {
    n: "03",
    icon: FileCheck2,
    title: "Doğrulayın",
    desc: "Şeffaflık puanını, resmî bülteni ve mevzuat kanıtını kaynağıyla birlikte okuyun.",
  },
];

export default function LandingPage() {
  const branding = useBranding();
  const [snap, setSnap] = useState<MarketSnapshot | null>(null);
  const [healthSummary, setHealthSummary] = useState<any>(null);
  const [failed, setFailed] = useState(false);
  const [bulletins, setBulletins] = useState<any[]>([]);
  const [bulletinsLoaded, setBulletinsLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    let fullReady = false;

    const cached = getCachedMarketSnapshot();
    if (cached) {
      fullReady = true;
      setSnap(cached);
      if (cached.health?.database_summary) {
        setHealthSummary(cached.health.database_summary);
      }
    }

    // 1. Hizli saglik ozeti (sayaclar icin)
    apiFetch<any>("/api/health")
      .then((h) => alive && h?.database_summary && setHealthSummary(h.database_summary))
      .catch(() => {});

    // 2. Ilk ekran grafigi icin hizli 8 fon onizlemesi (60 fonu beklemeden)
    if (!cached) {
      const todayIso = new Date().toISOString().slice(0, 10);
      const fastStart = isoMinusDays(todayIso, 180);
      apiFetch<any>("/api/analytics/compare", {
        method: "POST",
        body: JSON.stringify({
          fund_codes: ["AFT", "MAC", "TTA", "IPB", "TI1", "KZL", "YAY", "GMR"],
          start_date: fastStart,
          end_date: todayIso,
        }),
      })
        .then((cmp) => {
          if (!alive || fullReady || !cmp?.funds_summary?.length) return;
          const summaries: Record<string, FundSummary> = {};
          for (const s of cmp.funds_summary) summaries[s.fund_code] = s;
          setSnap({
            health: null,
            funds: [],
            summaries,
            dailySeries: cmp.daily_series || [],
            startDate: cmp.actual_start_date || fastStart,
            endDate: cmp.actual_end_date || todayIso,
          });
        })
        .catch(() => {});
    }

    // 3. Arka planda tam 60 fonluk snapshot + bultenler paralel yuklenir
    loadMarketSnapshot()
      .then((s) => {
        if (!alive) return;
        fullReady = true;
        setSnap(s);
      })
      .catch(() => {
        if (!alive || fullReady) return;
        setSnap((prev) => {
          if (!prev) setFailed(true);
          return prev;
        });
      });

    apiFetch<any>("/api/bulletins")
      .then((r) => {
        if (!alive) return;
        setBulletins((r?.bulletins || []).slice(0, 3));
        setBulletinsLoaded(true);
      })
      .catch(() => {
        if (alive) setBulletinsLoaded(true);
      });

    return () => {
      alive = false;
    };
  }, []);

  const scrollTo = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Öne çıkan: dönem getirisine göre ilk 4 fon (gerçek TEFAS verisi)
  const ranked = snap
    ? Object.values(snap.summaries)
        .filter((s) => Number.isFinite(s.return_pct))
        .sort((a, b) => b.return_pct - a.return_pct)
    : [];
  const top = ranked.slice(0, 4);
  const chartCodes = top.slice(0, 3).map((t) => t.fund_code);
  const chartData =
    snap && chartCodes.length
      ? snap.dailySeries.map((d) => {
          const row: Record<string, any> = { date: d.date };
          chartCodes.forEach((c) => (row[c] = d.normalized?.[c]));
          return row;
        })
      : [];

  const hs = healthSummary || snap?.health?.database_summary;

  return (
    <div className="relative overflow-x-clip">
      {/* Üst bar */}
      <header className="absolute top-0 inset-x-0 z-20">
        <div className="max-w-[1280px] mx-auto h-16 px-4 sm:px-5 lg:px-8 flex items-center justify-between gap-2">
          <Link href="/" className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <BrandMark logoUrl={branding.site_logo_url} alt={branding.site_title} size={32} />
            <span className="text-sm font-semibold text-[#171717] dark:text-[#e8ebf0] truncate">
              {branding.site_title}
            </span>
          </Link>
          <nav className="hidden md:flex items-center gap-7 text-sm text-[#525252] dark:text-[#9aa4b2] shrink-0" aria-label="Sayfa bölümleri">
            <a href="#nasil" onClick={scrollTo("nasil")} className="hover:text-[#171717] dark:hover:text-[#e8ebf0] transition-colors">Nasıl çalışır</a>
            <a href="#fark-yaratan" onClick={scrollTo("fark-yaratan")} className="hover:text-[#171717] dark:hover:text-[#e8ebf0] transition-colors">Ayırt edici analizler</a>
            <a href="#ozellikler" onClick={scrollTo("ozellikler")} className="hover:text-[#171717] dark:hover:text-[#e8ebf0] transition-colors">Bölümler</a>
            <a href="#guven" onClick={scrollTo("guven")} className="hover:text-[#171717] dark:hover:text-[#e8ebf0] transition-colors">Güven yaklaşımı</a>
          </nav>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ThemeToggle variant="icon" />
            <Link href="/dashboard" className={`${btnPrimary} !h-9 !px-3 sm:!px-4 text-xs sm:text-sm whitespace-nowrap`}>
              Platforma Gir
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden min-h-[600px] lg:min-h-[88vh] flex items-center">
        <DarkVeilLazy />
        <div className="relative z-10 w-full max-w-[1280px] mx-auto px-4 sm:px-5 lg:px-8 pt-24 sm:pt-28 pb-12 sm:pb-16 grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] gap-8 lg:gap-12 items-center">
          <div className="space-y-5 sm:space-y-6 min-w-0">
            <p className="font-mono text-xs text-[#525252] dark:text-[#9aa4b2] break-words">
              TEFAS · KAP · Takasbank verileriyle
            </p>
            <BlurText
              as="h1"
              text="TEFAS fonlarını gerçek verilerle, kanıtlarıyla birlikte inceleyin"
              className="text-[30px] sm:text-5xl lg:text-[54px] leading-[1.1] sm:leading-[1.08] font-medium tracking-[-0.03em] text-[#171717] dark:text-[#e8ebf0]"
            />
            <p className="text-sm sm:text-base leading-relaxed text-[#525252] dark:text-[#9aa4b2] max-w-xl break-words">
              Performans, risk ve maliyet analizleri; şeffaflık puanları, resmî bültenler ve mevzuat
              kanıtları tek yerde. Her ölçüm veri kaynağını ve hesaplama yöntemini gösterir.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link href="/dashboard" className={btnPrimary}>
                Platforma Gir
                <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
              </Link>
              <a href="#nasil" onClick={scrollTo("nasil")} className={btnSecondary}>
                Nasıl Çalışır?
              </a>
            </div>
          </div>

          {/* Gerçek verili mini piyasa önizlemesi */}
          <div className="min-w-0 rounded-2xl border border-black/[0.1] dark:border-white/[0.1] bg-white/90 dark:bg-[#101722]/90 shadow-[0_8px_30px_rgba(0,0,0,0.06)] dark:shadow-none overflow-hidden">
            <div className="px-4 sm:px-5 pt-4 pb-3 flex flex-wrap items-center justify-between gap-2 sm:gap-3 border-b border-black/[0.06] dark:border-white/[0.08]">
              <div className="min-w-0">
                <div className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0] break-words">
                  Son 180 günün en yüksek getirili fonları
                </div>
                <div className="text-xs text-[#737373] dark:text-[#7b8696] mt-0.5">
                  Baz 100 · brüt birim pay fiyatı
                </div>
              </div>
              {snap && (
                <span className="font-mono text-[11px] tabular-nums text-[#737373] dark:text-[#7b8696] shrink-0">
                  {snap.endDate}
                </span>
              )}
            </div>

            {!snap && !failed && (
              <div className="p-5 space-y-3" aria-busy="true">
                <Skeleton className="h-44 w-full" />
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-5 w-2/3" />
              </div>
            )}
            {failed && (
              <div className="p-5 text-sm text-[#525252] dark:text-[#9aa4b2]">
                Piyasa verisi şu anda alınamadı. Sayfayı yenileyerek tekrar deneyebilirsiniz.
              </div>
            )}
            {snap && top.length > 0 && (
              <div className="p-4 sm:p-5 pt-3 space-y-4">
                <div className="[&_svg]:w-full">
                  <SvgLineChart
                    data={chartData}
                    xKey="date"
                    height={210}
                    series={chartCodes.map((c, i) => ({
                      key: c,
                      label: c,
                      color: SERIES_COLORS[i] || "#4b5563",
                    }))}
                    referenceLineValue={100}
                  />
                </div>
                <div className="w-full overflow-x-auto" data-lenis-prevent>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs text-[#737373] dark:text-[#7b8696] text-left">
                        <th className="font-normal pb-2">Fon</th>
                        <th className="font-normal pb-2 text-right">Getiri</th>
                        <th className="font-normal pb-2 text-right">Azami düşüş</th>
                      </tr>
                    </thead>
                    <tbody>
                      {top.map((f) => (
                        <tr key={f.fund_code} className="border-t border-black/[0.06] dark:border-white/[0.06]">
                          <td className="py-2 pr-2">
                            <Link href={`/funds/${f.fund_code}`} className="font-mono text-[13px] font-medium text-[#171717] dark:text-[#e8ebf0] hover:underline">
                              {f.fund_code}
                            </Link>
                            <span className="ml-2 text-xs text-[#737373] dark:text-[#7b8696] hidden sm:inline truncate">
                              {String(f.fund_title || "").slice(0, 34)}
                            </span>
                          </td>
                          <td className="py-2 text-right whitespace-nowrap"><PosNeg value={f.return_pct}>{signedPct(f.return_pct)}</PosNeg></td>
                          <td className="py-2 text-right whitespace-nowrap"><PosNeg value={-Math.abs(f.max_drawdown_pct)}>{`−%${Math.abs(f.max_drawdown_pct).toFixed(2).replace(".", ",")}`}</PosNeg></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <SourceNote
                  source="TEFAS (Neon PostgreSQL)"
                  range={`${snap.startDate} → ${snap.endDate}`}
                  method="getiri = (son/ilk − 1) × 100"
                />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Gerçek sayaçlar */}
      <section className="border-y border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#080c13]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-5 lg:px-8 py-8 sm:py-10 grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8">
          {[
            { label: "Takip edilen fon", v: hs?.tracked_funds_count, fallback: 60 },
            { label: "TEFAS fiyat kaydı", v: hs?.total_real_tefas_price_records, fallback: 15185 },
            { label: "Yayımlanan bülten", v: hs?.bulletins_count, fallback: 123 },
            { label: "Mevzuat kanıt kartı", v: hs?.evidence_cards_count, fallback: 15 },
          ].map((k) => (
            <div key={k.label} className="space-y-1 min-w-0">
              <div className="text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0]">
                <CountUp
                  to={typeof k.v === "number" ? k.v : k.fallback}
                  duration={1500}
                  immediate
                />
              </div>
              <div className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] break-words">{k.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Nasıl çalışır */}
      <section id="nasil" className="scroll-mt-8 max-w-[1280px] mx-auto px-4 sm:px-5 lg:px-8 py-14 sm:py-20">
        <ScrollReveal className="space-y-8 sm:space-y-10 min-w-0">
          <div data-reveal className="max-w-2xl space-y-3 min-w-0">
            <h2 className="text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0] break-words">
              Üç adımda fon değerlendirmesi
            </h2>
            <p className="text-sm sm:text-base text-[#525252] dark:text-[#9aa4b2] leading-relaxed break-words">
              Önce fonu bulun, sonra aynı koşullarda ölçün, en sonunda resmî kaynakla doğrulayın.
            </p>
          </div>
          <div className="grid md:grid-cols-3 gap-4 min-w-0">
            {STEPS.map((s) => (
              <div key={s.n} data-reveal className="min-w-0 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <s.icon className="w-5 h-5 text-[#525252] dark:text-[#9aa4b2]" strokeWidth={1.5} />
                  <span className="font-mono text-xs text-[#737373] dark:text-[#7b8696]">{s.n}</span>
                </div>
                <h3 className="text-lg font-medium text-[#171717] dark:text-[#e8ebf0] break-words">{s.title}</h3>
                <p className="text-sm leading-relaxed text-[#525252] dark:text-[#9aa4b2] break-words">{s.desc}</p>
              </div>
            ))}
          </div>
        </ScrollReveal>
      </section>

      {/* Ayırt edici analizler ve Underwater vitrini */}
      <LandingAnalyticsShowcase snap={snap} topFunds={top} />

      {/* Bölümler */}
      <section id="ozellikler" className="scroll-mt-8 border-t border-black/[0.08] dark:border-white/[0.08]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-5 lg:px-8 py-14 sm:py-20">
          <ScrollReveal className="space-y-8 sm:space-y-10 min-w-0">
            <div data-reveal className="max-w-2xl space-y-3 min-w-0">
              <h2 className="text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0] break-words">
                Platformdaki altı bölüm
              </h2>
              <p className="text-sm sm:text-base text-[#525252] dark:text-[#9aa4b2] leading-relaxed break-words">
                Bölümlerin her biri bir soruya yanıt verir: hangi fon, ne kadar riskli, ne kadara mal oluyor, ne kadar şeffaf.
              </p>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 min-w-0">
              {FEATURES.map((f) => (
                <div key={f.title} data-reveal className="min-w-0">
                  <Link href={f.href} className="block h-full min-w-0">
                    <SpotlightCard className="h-full rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] p-5 sm:p-6 hover:border-black/[0.16] dark:hover:border-white/[0.16] transition-colors">
                      <div className="space-y-3 min-w-0">
                        <f.icon className="w-5 h-5 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
                        <h3 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0] break-words">{f.title}</h3>
                        <p className="text-sm leading-relaxed text-[#525252] dark:text-[#9aa4b2] break-words">{f.desc}</p>
                      </div>
                    </SpotlightCard>
                  </Link>
                </div>
              ))}
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Güven yaklaşımı + son bültenler */}
      <section id="guven" className="scroll-mt-8 border-t border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#080c13]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-5 lg:px-8 py-14 sm:py-20 grid lg:grid-cols-2 gap-10 lg:gap-14">
          <ScrollReveal className="space-y-6 min-w-0">
            <div data-reveal className="space-y-3 min-w-0">
              <h2 className="text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0] break-words">
                Güven yaklaşımımız
              </h2>
              <p className="text-sm sm:text-base text-[#525252] dark:text-[#9aa4b2] leading-relaxed break-words">
                Platform yatırım tavsiyesi vermez. Amaç, kararınızı destekleyecek verinin nereden geldiğini ve nasıl hesaplandığını görünür kılmaktır.
              </p>
            </div>
            <ul className="space-y-4">
              {[
                ["Kaynak verisi ile hesaplanan metrik ayrı etiketlenir", "Resmî veriler ile platformun türettiği ölçümler karışmaz."],
                ["Her sonucun yanında tarih aralığı ve yöntem yazar", "Aynı fonun farklı dönemlerde farklı sonuç verebileceği açıkça görünür."],
                ["Mevzuat atıfları resmî kaynağa bağlanır", "SPKn, Takasbank ve KAP düzenlemeleri 15 kanıt kartında özetlenir."],
              ].map(([t, d]) => (
                <li key={t} data-reveal className="flex gap-3 min-w-0">
                  <ShieldCheck className="w-4 h-4 mt-1 shrink-0 text-[#16794a] dark:text-[#4cc38a]" strokeWidth={1.5} />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0] break-words">{t}</div>
                    <div className="text-sm text-[#525252] dark:text-[#9aa4b2] mt-0.5 break-words">{d}</div>
                  </div>
                </li>
              ))}
            </ul>
            <div data-reveal>
              <Link href="/evidence" className={btnSecondary}>
                Mevzuat kanıtlarını incele
              </Link>
            </div>
          </ScrollReveal>

          <ScrollReveal className="space-y-4 min-w-0">
            <div data-reveal className="flex flex-wrap items-end justify-between gap-3">
              <h3 className="text-lg font-medium text-[#171717] dark:text-[#e8ebf0]">Son yayımlanan bültenler</h3>
              <Link href="/bulletins" className="text-sm text-[#1d4ed8] dark:text-[#5b9cff] hover:underline shrink-0">
                Tümünü gör
              </Link>
            </div>
            <div data-reveal className="rounded-xl border border-black/[0.08] dark:border-white/[0.08] divide-y divide-black/[0.06] dark:divide-white/[0.06] bg-[#f6f6f3] dark:bg-[#0b1018]">
              {!bulletinsLoaded ? (
                <div className="p-4 space-y-3" aria-busy="true">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : bulletins.length === 0 ? (
                <div className="p-5 text-sm text-[#737373] dark:text-[#7b8696]">Yayımlanmış bülten bulunmuyor.</div>
              ) : (
                bulletins.map((b) => (
                  <Link key={b.id} href="/bulletins" className="block p-4 hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-[#737373] dark:text-[#7b8696]">
                      <span>{b.fund_code || "Genel"}</span>
                      <span>·</span>
                      <span>{b.period_covered}</span>
                      <span>·</span>
                      <span>{b.publish_date}</span>
                    </div>
                    <div className="mt-1 text-sm font-medium text-[#171717] dark:text-[#e8ebf0] leading-snug break-words">
                      {sanitizePublicText(b.title)}
                    </div>
                    <div className="mt-0.5 text-xs text-[#737373] dark:text-[#7b8696] break-words">{b.source_institution}</div>
                  </Link>
                ))
              )}
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Kapanış */}
      <section className="border-t border-black/[0.08] dark:border-white/[0.08]">
        <ScrollReveal className="max-w-[1280px] mx-auto px-4 sm:px-5 lg:px-8 py-12 sm:py-16 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div data-reveal className="space-y-2 max-w-xl min-w-0">
            <h2 className="text-2xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0] break-words">
              Fonları karşılaştırmaya başlayın
            </h2>
            <p className="text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed break-words">
              Kayıt gerekmez. Geçmiş performans gelecekteki getirinin garantisi değildir; içerik yatırım danışmanlığı kapsamında değildir.
            </p>
          </div>
          <div data-reveal className="flex flex-wrap items-center gap-3 shrink-0">
            <Link href="/dashboard" className={btnPrimary}>
              Platforma Gir
              <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
            </Link>
            <Link href="/funds" className={btnSecondary}>Fonları keşfet</Link>
          </div>
        </ScrollReveal>
      </section>
    </div>
  );
}
