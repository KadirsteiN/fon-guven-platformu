"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Search, ArrowUpDown, GitCompare } from "lucide-react";
import {
  fundGroup,
  loadFundMeta,
  loadMarketSnapshot,
  signedPct,
  type FundMeta,
  type MarketSnapshot,
} from "@/lib/marketData";
import { Card, ErrorBox, PageHeader, PosNeg, Skeleton, SourceNote, btnPrimary } from "@/components/ui";

type SortKey = "code" | "return" | "dd" | "risk" | "fee";

const inputCls =
  "h-10 rounded-lg border border-black/[0.12] dark:border-white/[0.12] bg-white dark:bg-[#0b1018] px-3 text-sm text-[#171717] dark:text-[#e8ebf0] placeholder:text-[#8a8a8a] focus:outline-none focus:border-[#1d4ed8] dark:focus:border-[#5b9cff] transition-colors";

export default function FundsPage() {
  const [snap, setSnap] = useState<MarketSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [metas, setMetas] = useState<Record<string, FundMeta>>({});
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("ALL");
  const [riskBand, setRiskBand] = useState("ALL");
  const [feeBand, setFeeBand] = useState("ALL");
  const [minReturn, setMinReturn] = useState("ALL");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "return", dir: -1 });
  const [picked, setPicked] = useState<string[]>([]);

  const load = () => {
    setError(null);
    loadMarketSnapshot()
      .then(setSnap)
      .catch((e) => setError(e?.message || "Fon listesi alınamadı."));
  };
  useEffect(load, []);

  // Risk ve ücret bilgisini fon şeffaflık kaydından, küçük gruplar halinde arka planda oku
  useEffect(() => {
    if (!snap) return;
    let alive = true;
    const codes = snap.funds.map((f) => f.fund_code);
    (async () => {
      for (let i = 0; i < codes.length; i += 6) {
        const batch = codes.slice(i, i + 6);
        const res = await Promise.all(batch.map((c) => loadFundMeta(c)));
        if (!alive) return;
        setMetas((prev) => {
          const next = { ...prev };
          batch.forEach((c, idx) => (next[c] = res[idx]));
          return next;
        });
      }
    })();
    return () => {
      alive = false;
    };
  }, [snap]);

  const loadedMeta = Object.keys(metas).length;
  const totalFunds = snap?.funds.length || 0;

  const groups = useMemo(
    () => (snap ? Array.from(new Set(snap.funds.map((f) => fundGroup(f.fund_type)))).sort() : []),
    [snap]
  );

  const rows = useMemo(() => {
    if (!snap) return [];
    const q = query.trim().toLocaleLowerCase("tr-TR");
    const list = snap.funds
      .map((f) => {
        const s = snap.summaries[f.fund_code];
        const m = metas[f.fund_code];
        return {
          code: f.fund_code,
          title: f.fund_title,
          type: f.fund_type,
          group: fundGroup(f.fund_type),
          ret: s ? s.return_pct : null,
          dd: s ? Math.abs(s.max_drawdown_pct) : null,
          risk: m?.risk ?? null,
          fee: m?.feePct ?? null,
          score: m?.score ?? null,
        };
      })
      .filter((r) => {
        if (q && !`${r.code} ${r.title}`.toLocaleLowerCase("tr-TR").includes(q)) return false;
        if (group !== "ALL" && r.group !== group) return false;
        if (riskBand !== "ALL") {
          if (r.risk === null) return false;
          if (riskBand === "LOW" && r.risk > 2) return false;
          if (riskBand === "MID" && (r.risk < 3 || r.risk > 4)) return false;
          if (riskBand === "HIGH" && r.risk < 5) return false;
        }
        if (feeBand !== "ALL") {
          if (r.fee === null) return false;
          if (feeBand === "LOW" && r.fee > 1) return false;
          if (feeBand === "MID" && (r.fee <= 1 || r.fee > 2)) return false;
          if (feeBand === "HIGH" && r.fee <= 2) return false;
        }
        if (minReturn !== "ALL") {
          if (r.ret === null || r.ret < Number(minReturn)) return false;
        }
        return true;
      });

    const val = (r: (typeof list)[number]) =>
      sort.key === "code" ? r.code : sort.key === "return" ? r.ret : sort.key === "dd" ? r.dd : sort.key === "risk" ? r.risk : r.fee;
    list.sort((a, b) => {
      const va = val(a);
      const vb = val(b);
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      if (typeof va === "string" && typeof vb === "string") return va.localeCompare(vb, "tr") * sort.dir;
      return ((va as number) - (vb as number)) * sort.dir;
    });
    return list;
  }, [snap, metas, query, group, riskBand, feeBand, minReturn, sort]);

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: (s.dir * -1) as 1 | -1 } : { key, dir: key === "code" ? 1 : -1 }));

  const togglePick = (code: string) =>
    setPicked((p) => (p.includes(code) ? p.filter((c) => c !== code) : p.length >= 5 ? p : [...p, code]));

  const th = (label: string, key: SortKey, align = "text-right") => (
    <th scope="col" className={`py-3 px-3 font-normal ${align}`} aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => toggleSort(key)}
        className="inline-flex items-center gap-1 hover:text-[#171717] dark:hover:text-[#e8ebf0] transition-colors"
      >
        {label}
        <ArrowUpDown className={`w-3 h-3 ${sort.key === key ? "text-[#1d4ed8] dark:text-[#5b9cff]" : "opacity-50"}`} strokeWidth={1.5} />
      </button>
    </th>
  );

  const range = snap ? `${snap.startDate} → ${snap.endDate}` : "";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fonları Keşfet"
        description="TEFAS fonlarını kod veya adla arayın; tür, getiri, risk düzeyi ve yönetim ücretine göre süzün. En fazla beş fonu seçip performans analizinde karşılaştırın."
      />

      {error && <ErrorBox message={error} onRetry={load} />}

      <Card className="p-4 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_repeat(4,minmax(0,1fr))]">
          <label className="relative block">
            <span className="sr-only">Fon kodu veya adı</span>
            <Search className="w-4 h-4 absolute left-3 top-3 text-[#737373]" strokeWidth={1.5} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Fon kodu veya adı"
              className={`${inputCls} w-full pl-9`}
            />
          </label>
          <label>
            <span className="sr-only">Fon türü</span>
            <select value={group} onChange={(e) => setGroup(e.target.value)} className={`${inputCls} w-full`}>
              <option value="ALL">Tüm fon türleri</option>
              {groups.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Dönem getirisi</span>
            <select value={minReturn} onChange={(e) => setMinReturn(e.target.value)} className={`${inputCls} w-full`}>
              <option value="ALL">Tüm getiriler</option>
              <option value="0">Getirisi pozitif</option>
              <option value="10">%10 ve üzeri</option>
              <option value="25">%25 ve üzeri</option>
              <option value="50">%50 ve üzeri</option>
            </select>
          </label>
          <label>
            <span className="sr-only">Risk seviyesi</span>
            <select value={riskBand} onChange={(e) => setRiskBand(e.target.value)} className={`${inputCls} w-full`}>
              <option value="ALL">Tüm risk seviyeleri</option>
              <option value="LOW">Düşük (1–2)</option>
              <option value="MID">Orta (3–4)</option>
              <option value="HIGH">Yüksek (5–7)</option>
            </select>
          </label>
          <label>
            <span className="sr-only">Yönetim ücreti</span>
            <select value={feeBand} onChange={(e) => setFeeBand(e.target.value)} className={`${inputCls} w-full`}>
              <option value="ALL">Tüm yönetim ücretleri</option>
              <option value="LOW">%1 ve altı</option>
              <option value="MID">%1 – %2</option>
              <option value="HIGH">%2 üzeri</option>
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#737373] dark:text-[#7b8696] tabular-nums">
            {rows.length} / {totalFunds} fon
            {totalFunds > 0 && loadedMeta < totalFunds && (
              <span className="ml-2">· risk ve ücret bilgisi okunuyor {loadedMeta}/{totalFunds}</span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-[#737373] dark:text-[#7b8696] tabular-nums">{picked.length}/5 seçili</span>
            {picked.length >= 2 ? (
              <Link href={`/analytics?tab=performance&funds=${picked.join(",")}`} className={`${btnPrimary} !h-9`}>
                <GitCompare className="w-4 h-4" strokeWidth={1.5} />
                Karşılaştır
              </Link>
            ) : (
              <span className="text-xs text-[#737373] dark:text-[#7b8696]">Karşılaştırmak için en az iki fon seçin</span>
            )}
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[860px]">
            <thead>
              <tr className="text-xs text-[#737373] dark:text-[#7b8696] border-b border-black/[0.08] dark:border-white/[0.08] bg-[#f6f6f3]/60 dark:bg-white/[0.02]">
                <th scope="col" className="py-3 pl-4 pr-1 w-8 font-normal text-left"><span className="sr-only">Seç</span></th>
                {th("Fon", "code", "text-left")}
                <th scope="col" className="py-3 px-3 font-normal text-left">Tür</th>
                {th("180 gün getiri", "return")}
                {th("Azami düşüş", "dd")}
                {th("Risk (1–7)", "risk")}
                {th("Yönetim ücr.", "fee")}
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
              {!snap && !error &&
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={7} className="p-3"><Skeleton className="h-5" /></td>
                  </tr>
                ))}
              {snap && rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-sm text-[#737373] dark:text-[#7b8696]">
                    Bu koşullara uyan fon bulunamadı. Filtreleri gevşetmeyi deneyin.
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.code} className="hover:bg-black/[0.025] dark:hover:bg-white/[0.03] transition-colors">
                  <td className="py-2.5 pl-4 pr-1">
                    <input
                      type="checkbox"
                      checked={picked.includes(r.code)}
                      onChange={() => togglePick(r.code)}
                      aria-label={`${r.code} fonunu karşılaştırmaya ekle`}
                      className="w-4 h-4 accent-[#1d4ed8]"
                    />
                  </td>
                  <td className="py-2.5 px-3">
                    <Link href={`/funds/${r.code}`} className="font-mono font-medium text-[#171717] dark:text-[#e8ebf0] hover:underline">
                      {r.code}
                    </Link>
                    <div className="text-xs text-[#737373] dark:text-[#7b8696] max-w-[300px] truncate">{r.title}</div>
                  </td>
                  <td className="py-2.5 px-3 text-xs text-[#525252] dark:text-[#9aa4b2]">{r.group}</td>
                  <td className="py-2.5 px-3 text-right">
                    {r.ret === null ? "—" : <PosNeg value={r.ret}>{signedPct(r.ret)}</PosNeg>}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-[#525252] dark:text-[#9aa4b2]">
                    {r.dd === null ? "—" : `−%${r.dd.toFixed(2).replace(".", ",")}`}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-[#525252] dark:text-[#9aa4b2]">
                    {r.risk === null ? "—" : `${r.risk} / 7`}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-[#525252] dark:text-[#9aa4b2]">
                    {r.fee === null ? "—" : `%${r.fee.toFixed(2).replace(".", ",")}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {snap && (
        <SourceNote
          source="TEFAS (Neon PostgreSQL); risk ve ücret: fon şeffaflık kaydı"
          range={range}
          method="getiri ve azami düşüş brüt birim pay fiyatından hesaplanır; ücret fonun beyan ettiği alt sınırdır"
        />
      )}
    </div>
  );
}
