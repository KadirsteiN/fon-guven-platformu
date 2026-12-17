"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Calculator,
  Compass,
  Radar,
  TrendingDown,
} from "lucide-react";
import type { MarketSnapshot } from "@/lib/marketData";
import ScrollReveal from "@/components/motion/ScrollReveal";
import SpotlightCard from "@/components/motion/SpotlightCard";
import {
  DataTag,
  Skeleton,
  SourceNote,
  btnSecondary,
} from "@/components/ui";

interface TopFundItem {
  fund_code: string;
  fund_title: string;
  max_drawdown_pct: number;
  return_pct: number;
}

interface Props {
  snap: MarketSnapshot | null;
  topFunds: TopFundItem[];
}

interface UnderwaterPoint {
  date: string;
  drawdownPct: number;
}

const DIFFERENTIATORS = [
  {
    icon: Radar,
    tag: "Aktif yönetim kontrolü",
    metric: "R² · Jensen α",
    title: "Kopya Fon & Gerçek Başarı Kontrolü",
    subTerm: "(Closet Indexing & Jensen Alfa)",
    desc: "Yüksek yönetim ücreti kesip arka planda sadece BIST 100'ü veya altını kopyalayan fonları yakalayın. Fon yöneticisinin gerçekten ekstra kazanç üretip üretmediğini net olarak ölçün.",
    href: "/analytics?tab=advanced",
    cta: "İleri analizde aç",
  },
  {
    icon: Compass,
    tag: "Vaat ve yatırım uyumu",
    metric: "Style drift",
    title: "Sözünün Eri mi Kontrolü",
    subTerm: "(Style Drift)",
    desc: "Tanıtım belgesinde 'hisse fonuyum' deyip parasını başka yerlerde tutan fonları tespit edin. Fonun vaadi ile gerçekte aldığı yatırımların uyuşup uyuşmadığını denetleyin.",
    href: "/transparency?tab=audits",
    cta: "Teknik denetimlerde aç",
  },
  {
    icon: Activity,
    tag: "Yoğunlaşma uyarısı",
    metric: "AUM / Yatırımcı",
    title: "Büyük Para Çıkışı Alarmı",
    subTerm: "(Balina & Likidite Radarı)",
    desc: "Fonun parası birkaç büyük yatırımcının elinde mi toplanmış? Tek bir büyük yatırımcı parasını çektiğinde fonun sarsılma riskini önceden fark edin.",
    href: "/transparency?tab=audits",
    cta: "Likidite radarını aç",
  },
  {
    icon: Calculator,
    tag: "Alım gücü ve stres testi",
    metric: "Fisher · Stres · DCA",
    title: "Enflasyon Sonrası Gerçek Kazanç & Kriz Testi",
    subTerm: "(Fisher & Stres Simülasyonu)",
    desc: "Vergi, yönetim ücreti ve enflasyon düştükten sonra cebinize kalan gerçek alım gücünü görün. Geçmiş krizlerde ve panik satışlarında paranızın nasıl etkileneceğini test edin.",
    href: "/analytics?tab=simulation",
    cta: "Simülasyon merkezini aç",
  },
];

export default function LandingAnalyticsShowcase({ snap, topFunds }: Props) {
  const candidates = useMemo(() => {
    if (topFunds.length > 0) return topFunds.slice(0, 3);
    return [
      {
        fund_code: "AFT",
        fund_title: "Yabancı Hisse / Teknoloji Fonu",
        max_drawdown_pct: 0,
        return_pct: 0,
      },
    ];
  }, [topFunds]);

  const [selectedCode, setSelectedCode] = useState<string>("");
  const activeFund =
    candidates.find((f) => f.fund_code === selectedCode) || candidates[0];
  const activeCode = activeFund.fund_code;

  const underwater = useMemo(() => {
    const series = snap?.dailySeries || [];
    const points: UnderwaterPoint[] = [];
    let peak = -Infinity;
    let maxDd = 0;
    let deepestIdx = 0;
    let currentStreak = 0;
    let longestStreak = 0;

    for (const row of series) {
      const val = Number(row.normalized?.[activeCode]);
      if (!Number.isFinite(val) || val <= 0) continue;

      if (val >= peak) {
        peak = val;
        currentStreak = 0;
      } else {
        currentStreak += 1;
        if (currentStreak > longestStreak) longestStreak = currentStreak;
      }

      const dd = peak > 0 ? ((val - peak) / peak) * 100 : 0;
      if (dd < maxDd) {
        maxDd = dd;
        deepestIdx = points.length;
      }
      points.push({ date: row.date, drawdownPct: Number(dd.toFixed(2)) });
    }

    const latestDd =
      points.length > 0 ? points[points.length - 1].drawdownPct : 0;

    return {
      points,
      maxDrawdownPct: Math.abs(maxDd),
      maxUnderwaterDays: longestStreak,
      currentUnderwaterDays: currentStreak,
      latestDd,
      deepestIdx,
      deepestDate: points[deepestIdx]?.date || "",
    };
  }, [snap, activeCode]);

  // SVG geometri (0% üst çizgi, en derin düşüş alt sınır)
  const svgGeom = useMemo(() => {
    const pts = underwater.points;
    if (pts.length < 2) return null;
    const width = 680;
    const height = 220;
    const padLeft = 52;
    const padRight = 18;
    const padTop = 18;
    const padBottom = 30;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const minY = Math.min(-2, -Math.ceil(underwater.maxDrawdownPct * 1.15));
    const maxY = 0;

    const getX = (i: number) => padLeft + (i / (pts.length - 1)) * plotW;
    const getY = (v: number) =>
      padTop + ((maxY - v) / Math.max(0.5, maxY - minY)) * plotH;

    const lineCoords = pts.map(
      (p, i) => `${getX(i).toFixed(1)},${getY(p.drawdownPct).toFixed(1)}`
    );
    const baselineY = getY(0);
    const areaPath = [
      `M ${getX(0).toFixed(1)} ${baselineY.toFixed(1)}`,
      ...pts.map(
        (p, i) => `L ${getX(i).toFixed(1)} ${getY(p.drawdownPct).toFixed(1)}`
      ),
      `L ${getX(pts.length - 1).toFixed(1)} ${baselineY.toFixed(1)} Z`,
    ].join(" ");

    const ticks = [0, minY / 2, minY].map((val) => ({
      val,
      y: getY(val),
    }));

    const deepest = pts[underwater.deepestIdx];

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      plotH,
      baselineY,
      linePoints: lineCoords.join(" "),
      areaPath,
      ticks,
      deepestX: deepest ? getX(underwater.deepestIdx) : padLeft,
      deepestY: deepest ? getY(deepest.drawdownPct) : baselineY,
      startDate: pts[0].date,
      midDate: pts[Math.floor((pts.length - 1) / 2)].date,
      endDate: pts[pts.length - 1].date,
    };
  }, [underwater]);

  const fmtPct = (v: number) =>
    new Intl.NumberFormat("tr-TR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(v);

  return (
    <section
      id="fark-yaratan"
      className="scroll-mt-8 overflow-x-clip border-t border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#080c13]"
    >
      <div className="max-w-[1280px] mx-auto px-4 sm:px-5 lg:px-8 py-14 sm:py-20">
        <ScrollReveal className="space-y-8 min-w-0">
          {/* Başlık */}
          <div
            data-reveal
            className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 min-w-0"
          >
            <div className="max-w-2xl space-y-3 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-[#737373] dark:text-[#7b8696]">
                  Ayırt edici analiz katmanı
                </span>
                <DataTag kind="calc" />
              </div>
              <h2 className="text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0] break-words [text-wrap:balance]">
                Yalnızca getiriye değil, görünmeyen detaylara da bakın
              </h2>
              <p className="text-sm sm:text-base text-[#525252] dark:text-[#9aa4b2] leading-relaxed break-words">
                Bir fona para yatırmadan önce ne kadar süre zararda bekletebileceğini, ücretini hak edip etmediğini, sözünü tutup tutmadığını ve enflasyon sonrası cebinize ne kaldığını kontrol edin.
              </p>
            </div>
            <Link
              href="/analytics?tab=risk"
              className={`${btnSecondary} !h-9 shrink-0 self-start lg:self-auto whitespace-nowrap`}
            >
              Analiz merkezini aç
              <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
            </Link>
          </div>

          {/* Öncelikli Vurgu: Underwater (Su Altında Kalma ve Sabır Testi) */}
          <div
            data-reveal
            className="rounded-2xl border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#101722] p-4 sm:p-6 lg:p-8 grid lg:grid-cols-12 gap-6 lg:gap-8 items-center min-w-0"
          >
            <div className="lg:col-span-5 space-y-5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-mono text-[#b42318] dark:text-[#f0706a]">
                  <TrendingDown className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                  <span>Underwater · Sabır testi</span>
                </span>
                <span className="font-mono text-[11px] text-[#737373] dark:text-[#7b8696]">
                  Öncelikli risk grafiği
                </span>
              </div>

              <div className="space-y-2 min-w-0">
                <h3 className="text-xl sm:text-2xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0] break-words">
                  Zararda Bekleme &amp; Sabır Testi{" "}
                  <span className="text-sm font-normal text-[#737373] dark:text-[#7b8696]">
                    (Underwater)
                  </span>
                </h3>
                <p className="text-sm leading-relaxed text-[#525252] dark:text-[#9aa4b2] break-words">
                  Bir fon zirve yaptıktan sonra ne kadar düşmüş ve eski seviyesine dönmesi kaç gün sürmüş? Yatırım yapmadan önce sabrınızın ne kadar sınanacağını önceden görün.
                </p>
              </div>

              {/* Gerçek verili özet metrikler */}
              <div className="grid grid-cols-2 gap-4 py-3 border-y border-black/[0.08] dark:border-white/[0.08]">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs text-[#737373] dark:text-[#7b8696] break-words">
                    Azami derinlik ({activeCode})
                  </div>
                  <div className="text-xl sm:text-2xl font-medium font-mono tabular-nums text-[#b42318] dark:text-[#f0706a]">
                    {snap ? `−%${fmtPct(underwater.maxDrawdownPct)}` : "—"}
                  </div>
                  <div className="text-[11px] font-mono text-[#737373] dark:text-[#7b8696] break-words">
                    {underwater.deepestDate
                      ? `Dip: ${underwater.deepestDate}`
                      : "Zirveden dibe"}
                  </div>
                </div>
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs text-[#737373] dark:text-[#7b8696] break-words">
                    En uzun bekleme
                  </div>
                  <div className="text-xl sm:text-2xl font-medium font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0]">
                    {snap ? `${underwater.maxUnderwaterDays} gün` : "—"}
                  </div>
                  <div className="text-[11px] font-mono text-[#737373] dark:text-[#7b8696] break-words">
                    {underwater.currentUnderwaterDays > 0
                      ? `Son ${underwater.currentUnderwaterDays} gündür zirve altında`
                      : "Dönem sonunda zirvede"}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <Link
                  href={`/analytics?tab=risk&funds=${activeCode}`}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#1d4ed8] dark:text-[#5b9cff] hover:underline break-words"
                >
                  <span>{activeCode} için tam risk analizini aç</span>
                  <ArrowRight className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                </Link>
              </div>
            </div>

            {/* Sağ: Canlı Underwater Alan Grafiği */}
            <div className="lg:col-span-7 min-w-0 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0b1018] p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#171717] dark:text-[#e8ebf0] truncate">
                    {activeCode} · {activeFund.fund_title}
                  </div>
                  <div className="text-[11px] text-[#737373] dark:text-[#7b8696]">
                    Zirveden (%0) günlük yüzdesel gerileme · son 25 hafta
                  </div>
                </div>
                {candidates.length > 1 && (
                  <div className="inline-flex flex-wrap rounded-lg border border-black/[0.08] dark:border-white/[0.08] p-0.5 bg-[#f6f6f3] dark:bg-[#101722] shrink-0">
                    {candidates.map((f) => {
                      const on = f.fund_code === activeCode;
                      return (
                        <button
                          key={f.fund_code}
                          type="button"
                          onClick={() => setSelectedCode(f.fund_code)}
                          className={`h-7 px-2.5 rounded-md text-xs font-mono transition-colors ${
                            on
                              ? "bg-[#171717] text-white dark:bg-[#e8ebf0] dark:text-[#0b1018] font-medium"
                              : "text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0]"
                          }`}
                        >
                          {f.fund_code}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {!snap ? (
                <Skeleton className="h-52 w-full" />
              ) : svgGeom ? (
                <div className="w-full overflow-x-auto" data-lenis-prevent>
                  <svg
                    viewBox={`0 0 ${svgGeom.width} ${svgGeom.height}`}
                    className="w-full h-auto select-none"
                    role="img"
                    aria-label={`${activeCode} fonu su altında kalma grafiği`}
                  >
                    <defs>
                      <linearGradient id="fg-uw-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#b42318" stopOpacity="0.12" />
                        <stop offset="100%" stopColor="#b42318" stopOpacity="0.32" />
                      </linearGradient>
                    </defs>

                    {svgGeom.ticks.map((t, i) => (
                      <g key={i}>
                        <line
                          x1={svgGeom.padLeft}
                          y1={t.y}
                          x2={svgGeom.width - svgGeom.padRight}
                          y2={t.y}
                          stroke="currentColor"
                          className={
                            t.val === 0
                              ? "text-black/25 dark:text-white/25"
                              : "text-black/[0.08] dark:text-white/[0.08]"
                          }
                          strokeDasharray={t.val === 0 ? undefined : "3 4"}
                          strokeWidth={1}
                        />
                        <text
                          x={svgGeom.padLeft - 8}
                          y={t.y + 4}
                          textAnchor="end"
                          className="fill-[#737373] dark:fill-[#7b8696] text-[10.5px] font-mono tabular-nums"
                        >
                          {t.val === 0 ? "%0" : `${t.val.toFixed(1).replace(".", ",")}%`}
                        </text>
                      </g>
                    ))}

                    <path d={svgGeom.areaPath} fill="url(#fg-uw-fill)" />
                    <polyline
                      fill="none"
                      stroke="#b42318"
                      className="dark:stroke-[#f0706a]"
                      strokeWidth={1.75}
                      strokeLinejoin="round"
                      points={svgGeom.linePoints}
                    />

                    {underwater.maxDrawdownPct > 0 && (
                      <circle
                        cx={svgGeom.deepestX}
                        cy={svgGeom.deepestY}
                        r={3.5}
                        fill="#b42318"
                        className="dark:fill-[#f0706a]"
                      />
                    )}

                    {[
                      { label: svgGeom.startDate, x: svgGeom.padLeft, anchor: "start" },
                      {
                        label: svgGeom.midDate,
                        x: (svgGeom.padLeft + svgGeom.width - svgGeom.padRight) / 2,
                        anchor: "middle",
                      },
                      {
                        label: svgGeom.endDate,
                        x: svgGeom.width - svgGeom.padRight,
                        anchor: "end",
                      },
                    ].map((xTick, idx) => (
                      <text
                        key={idx}
                        x={xTick.x}
                        y={svgGeom.height - 8}
                        textAnchor={xTick.anchor as "start" | "middle" | "end"}
                        className="fill-[#737373] dark:fill-[#7b8696] text-[10px] font-mono tabular-nums"
                      >
                        {xTick.label}
                      </text>
                    ))}
                  </svg>
                </div>
              ) : (
                <div className="h-44 flex items-center justify-center text-xs text-[#737373] dark:text-[#7b8696]">
                  Çizim için yeterli işlem günü verisi bulunmuyor.
                </div>
              )}

              <SourceNote
                source="TEFAS günlük birim pay fiyatı (Neon PostgreSQL)"
                range={snap ? `${snap.startDate} → ${snap.endDate}` : undefined}
                method="Analitik değerlendirme aracı · dd_t = (Fiyat_t / Zirve_t − 1) × 100"
              />
            </div>
          </div>

          {/* Diğer 4 Ayırt Edici Analiz (2x2 Grid) */}
          <div className="grid md:grid-cols-2 gap-4 min-w-0">
            {DIFFERENTIATORS.map((item) => (
              <div key={item.title} data-reveal className="min-w-0">
                <Link href={item.href} className="block h-full min-w-0">
                  <SpotlightCard className="h-full rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-[#f6f6f3] dark:bg-[#101722] p-4 sm:p-6 hover:border-black/[0.18] dark:hover:border-white/[0.18] transition-colors">
                    <div className="h-full flex flex-col justify-between gap-5 min-w-0">
                      <div className="space-y-3 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-2 text-xs font-mono text-[#737373] dark:text-[#7b8696] min-w-0">
                            <item.icon
                              className="w-4 h-4 shrink-0 text-[#1d4ed8] dark:text-[#5b9cff]"
                              strokeWidth={1.5}
                            />
                            <span className="break-words">{item.tag}</span>
                          </div>
                          <span className="font-mono text-[11px] tabular-nums text-[#525252] dark:text-[#9aa4b2]">
                            {item.metric}
                          </span>
                        </div>
                        <h3 className="text-base font-medium text-[#171717] dark:text-[#e8ebf0] break-words">
                          {item.title}{" "}
                          <span className="text-xs font-normal text-[#737373] dark:text-[#7b8696]">
                            {item.subTerm}
                          </span>
                        </h3>
                        <p className="text-sm leading-relaxed text-[#525252] dark:text-[#9aa4b2] break-words">
                          {item.desc}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-[#737373] dark:text-[#7b8696]">
                          Analitik değerlendirme aracı
                        </span>
                        <span className="inline-flex items-center gap-1 font-medium text-[#1d4ed8] dark:text-[#5b9cff]">
                          <span>{item.cta}</span>
                          <ArrowRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                        </span>
                      </div>
                    </div>
                  </SpotlightCard>
                </Link>
              </div>
            ))}
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
