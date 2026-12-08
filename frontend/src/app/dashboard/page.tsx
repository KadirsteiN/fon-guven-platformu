"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, LineChart, Briefcase, ShieldCheck, BookOpen } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { loadMarketSnapshot, signedPct, type MarketSnapshot } from "@/lib/marketData";
import { sanitizePublicText } from "@/lib/publicText";
import CountUp from "@/components/motion/CountUp";
import SpotlightCard from "@/components/motion/SpotlightCard";
import AnimatedList from "@/components/motion/AnimatedList";
import { Card, ErrorBox, PageHeader, PosNeg, Skeleton, SourceNote, Stat } from "@/components/ui";

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const SHORTCUTS = [
  { href: "/analytics", icon: LineChart, title: "Fon Analizi", desc: "Performans, risk, maliyet ve simülasyonlar" },
  { href: "/baskets", icon: Briefcase, title: "Portföyüm", desc: "Sanal portföy ve korelasyon matrisi" },
  { href: "/transparency", icon: ShieldCheck, title: "Güven Merkezi", desc: "Şeffaflık puanı ve mevzuat kanıtları" },
  { href: "/bulletins", icon: BookOpen, title: "Bilgi Merkezi", desc: "Bültenler, sözlük ve yatırımcı araştırması" },
];

export default function DashboardPage() {
  const [snap, setSnap] = useState<MarketSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bulletins, setBulletins] = useState<any[] | null>(null);

  const load = () => {
    setError(null);
    setSnap(null);
    loadMarketSnapshot(true)
      .then(setSnap)
      .catch((e) => setError(e?.message || "Piyasa verisi alınamadı."));
  };

  useEffect(() => {
    load();
    apiFetch<any>("/api/bulletins")
      .then((r) => setBulletins((r?.bulletins || []).slice(0, 6)))
      .catch(() => setBulletins([]));
  }, []);

  const rows = snap ? Object.values(snap.summaries).filter((s) => Number.isFinite(s.return_pct)) : [];
  const ranked = [...rows].sort((a, b) => b.return_pct - a.return_pct);
  const featured = ranked.slice(0, 6);
  const medReturn = median(rows.map((r) => r.return_pct));
  const medDD = median(rows.map((r) => Math.abs(r.max_drawdown_pct)));
  const positiveShare = rows.length ? (rows.filter((r) => r.return_pct > 0).length / rows.length) * 100 : 0;
  const range = snap ? `${snap.startDate} → ${snap.endDate}` : "";

  return (
    <div className="space-y-10">
      <PageHeader
        title="Genel Bakış"
        description="Takip edilen TEFAS fonlarının son 180 günlük özeti, öne çıkan fonlar ve yeni yayımlanan bültenler."
      />

      {error && <ErrorBox message={error} onRetry={load} />}

      {/* Göstergeler */}
      <section aria-label="Piyasa göstergeleri" className="space-y-3">
        <Card className="p-6 grid grid-cols-2 lg:grid-cols-4 gap-6">
          {!snap && !error ? (
            Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16" />)
          ) : snap ? (
            <>
              <Stat label="Takip edilen fon" value={<CountUp to={snap.funds.length} />} note="Veritabanındaki aktif fon" />
              <Stat
                label="Medyan dönem getirisi"
                value={<CountUp to={medReturn} decimals={2} prefix={medReturn > 0 ? "+%" : medReturn < 0 ? "−%" : "%"} />}
                note="Son 180 gün, tüm fonlar"
                tone={medReturn >= 0 ? "pos" : "neg"}
              />
              <Stat
                label="Medyan azami düşüş"
                value={<CountUp to={medDD} decimals={2} prefix="−%" />}
                note="Zirveden dibe, son 180 gün"
                tone="neg"
              />
              <Stat
                label="Getirisi pozitif fon payı"
                value={<CountUp to={positiveShare} decimals={0} prefix="%" />}
                note={`${rows.filter((r) => r.return_pct > 0).length} / ${rows.length} fon`}
              />
            </>
          ) : null}
        </Card>
        {snap && <SourceNote source="TEFAS (Neon PostgreSQL)" range={range} method="getiri = (son/ilk − 1) × 100, medyan = ortanca değer" />}
      </section>

      {/* Öne çıkan fonlar */}
      <section aria-label="Öne çıkan fonlar" className="space-y-4">
        <div className="flex items-end justify-between gap-3">
          <h3 className="text-lg font-medium text-[#171717] dark:text-[#e8ebf0]">Öne çıkan fonlar</h3>
          <Link href="/funds" className="text-sm text-[#1d4ed8] dark:text-[#5b9cff] hover:underline">
            Tüm fonları keşfet
          </Link>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {!snap && !error
            ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-32" />)
            : featured.map((f) => (
                <Link key={f.fund_code} href={`/funds/${f.fund_code}`} className="block">
                  <SpotlightCard className="h-full rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] p-5 hover:border-black/[0.16] dark:hover:border-white/[0.16] transition-colors">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-mono text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">{f.fund_code}</div>
                          <div className="text-xs text-[#737373] dark:text-[#7b8696] truncate mt-0.5">{f.fund_title}</div>
                        </div>
                        <ArrowUpRight className="w-4 h-4 text-[#737373] dark:text-[#7b8696] shrink-0" strokeWidth={1.5} />
                      </div>
                      <div className="flex items-end justify-between gap-3">
                        <div>
                          <div className="text-xl font-medium tabular-nums tracking-[-0.02em]">
                            <PosNeg value={f.return_pct}>{signedPct(f.return_pct)}</PosNeg>
                          </div>
                          <div className="text-xs text-[#737373] dark:text-[#7b8696]">180 gün getiri</div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm tabular-nums text-[#525252] dark:text-[#9aa4b2]">
                            −%{Math.abs(f.max_drawdown_pct).toFixed(2).replace(".", ",")}
                          </div>
                          <div className="text-xs text-[#737373] dark:text-[#7b8696]">azami düşüş</div>
                        </div>
                      </div>
                    </div>
                  </SpotlightCard>
                </Link>
              ))}
        </div>
      </section>

      {/* Son bültenler */}
      <section aria-label="Son bültenler" className="space-y-4">
        <div className="flex items-end justify-between gap-3">
          <h3 className="text-lg font-medium text-[#171717] dark:text-[#e8ebf0]">Son yayımlanan bültenler</h3>
          <Link href="/bulletins" className="text-sm text-[#1d4ed8] dark:text-[#5b9cff] hover:underline">
            Bilgi Merkezi
          </Link>
        </div>
        {bulletins === null ? (
          <Skeleton className="h-40" />
        ) : bulletins.length === 0 ? (
          <Card className="p-5 text-sm text-[#737373] dark:text-[#7b8696]">Yayımlanmış bülten bulunmuyor.</Card>
        ) : (
          <Card className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
            <AnimatedList
              items={bulletins}
              keyOf={(b) => b.id}
              className="divide-y divide-black/[0.06] dark:divide-white/[0.06]"
              renderItem={(b) => (
                <Link href="/bulletins" className="flex items-start gap-4 p-4 hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors">
                  <div className="w-24 shrink-0 font-mono text-[11px] leading-relaxed text-[#737373] dark:text-[#7b8696]">
                    <div className="text-[#171717] dark:text-[#e8ebf0] text-xs">{b.fund_code || "Genel"}</div>
                    <div>{b.publish_date}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0] leading-snug">{sanitizePublicText(b.title)}</div>
                    <div className="text-xs text-[#737373] dark:text-[#7b8696] mt-0.5">
                      {b.source_institution} · {b.period_covered}
                    </div>
                  </div>
                </Link>
              )}
            />
          </Card>
        )}
      </section>

      {/* Hızlı erişim */}
      <section aria-label="Hızlı erişim" className="space-y-4">
        <h3 className="text-lg font-medium text-[#171717] dark:text-[#e8ebf0]">Hızlı erişim</h3>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {SHORTCUTS.map((s) => (
            <Link
              key={s.href}
              href={s.href}
              className="group rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] p-5 hover:border-black/[0.16] dark:hover:border-white/[0.16] transition-colors"
            >
              <s.icon className="w-5 h-5 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
              <div className="mt-3 text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">{s.title}</div>
              <div className="mt-1 text-xs leading-relaxed text-[#737373] dark:text-[#7b8696]">{s.desc}</div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
