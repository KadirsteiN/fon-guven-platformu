"use client";

import React, { useEffect, useState } from "react";

/* ───────────── Kart ve düzen ───────────── */

export const cardCls =
  "rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722]";

export function Card({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`${cardCls} ${className}`}>{children}</div>;
}

export function PageHeader({
  title,
  description,
  right,
}: {
  title: string;
  description?: string;
  right?: React.ReactNode;
}) {
  return (
    <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6">
      <div className="min-w-0 space-y-1.5">
        <h2 className="text-2xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0]">
          {title}
        </h2>
        {description && (
          <p className="text-sm leading-relaxed text-[#525252] dark:text-[#9aa4b2] max-w-3xl">
            {description}
          </p>
        )}
      </div>
      {right && <div className="shrink-0">{right}</div>}
    </header>
  );
}

/** İmza detay: verinin kaynağı, tarih aralığı ve hesap yöntemi tek satırda. */
export function SourceNote({
  source,
  range,
  method,
  className = "",
}: {
  source: string;
  range?: string;
  method?: string;
  className?: string;
}) {
  return (
    <p
      className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] leading-relaxed text-[#737373] dark:text-[#7b8696] ${className}`}
    >
      <span
        aria-hidden="true"
        className="inline-block w-1.5 h-1.5 rounded-full bg-[#16794a] dark:bg-[#4cc38a]"
      />
      <span>Kaynak: {source}</span>
      {range && <span>· {range}</span>}
      {method && <span>· {method}</span>}
    </p>
  );
}

/** "Kaynak verisi" ile "Hesaplanan metrik" ayrımı için küçük etiket. */
export function DataTag({ kind }: { kind: "source" | "calc" }) {
  return (
    <span
      className={`inline-flex items-center h-5 px-1.5 rounded text-[10.5px] font-mono border ${
        kind === "source"
          ? "text-[#16794a] dark:text-[#4cc38a] border-[#16794a]/25 dark:border-[#4cc38a]/25"
          : "text-[#1d4ed8] dark:text-[#5b9cff] border-[#1d4ed8]/25 dark:border-[#5b9cff]/25"
      }`}
    >
      {kind === "source" ? "Kaynak verisi" : "Hesaplanan metrik"}
    </span>
  );
}

export function Stat({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  note?: string;
  tone?: "pos" | "neg";
}) {
  return (
    <div className="space-y-1">
      <div className="text-xs text-[#737373] dark:text-[#7b8696]">{label}</div>
      <div
        className={`text-2xl font-medium tracking-[-0.02em] tabular-nums ${
          tone === "pos"
            ? "text-[#16794a] dark:text-[#4cc38a]"
            : tone === "neg"
            ? "text-[#b42318] dark:text-[#f0706a]"
            : "text-[#171717] dark:text-[#e8ebf0]"
        }`}
      >
        {value}
      </div>
      {note && <div className="text-xs text-[#737373] dark:text-[#7b8696]">{note}</div>}
    </div>
  );
}

export function PosNeg({ value, children }: { value: number | null | undefined; children: React.ReactNode }) {
  const v = Number(value);
  const cls = !Number.isFinite(v) || v === 0
    ? "text-[#525252] dark:text-[#9aa4b2]"
    : v > 0
    ? "text-[#16794a] dark:text-[#4cc38a]"
    : "text-[#b42318] dark:text-[#f0706a]";
  return <span className={`tabular-nums ${cls}`}>{children}</span>;
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-[#b42318]/30 dark:border-[#f0706a]/30 bg-[#b42318]/[0.04] dark:bg-[#f0706a]/[0.06] p-4 text-sm text-[#b42318] dark:text-[#f0706a] flex items-center justify-between gap-3"
    >
      <span>{message}</span>
      {onRetry && (
        <button
          onClick={onRetry}
          className="h-8 px-3 rounded-lg border border-current text-xs font-medium hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
        >
          Yeniden dene
        </button>
      )}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      className={`rounded-md bg-black/[0.06] dark:bg-white/[0.06] ${className}`}
      aria-hidden="true"
    />
  );
}

/* ───────────── Sekmeler ───────────── */

export interface TabDef {
  key: string;
  label: string;
}

/** ?tab= parametresini okur/yazar (Suspense gerektirmeden, yalnızca istemcide). */
export function useTabParam(keys: string[], fallback: string) {
  const [tab, setTabState] = useState(fallback);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("tab");
    if (q && keys.includes(q)) setTabState(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setTab = (next: string) => {
    setTabState(next);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", next);
      window.history.replaceState(null, "", url.toString());
    } catch {}
  };

  return [tab, setTab] as const;
}

export function Tabs({
  tabs,
  active,
  onChange,
  ariaLabel,
}: {
  tabs: TabDef[];
  active: string;
  onChange: (key: string) => void;
  ariaLabel: string;
}) {
  const onKey = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next =
      (idx + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    onChange(tabs[next].key);
    const el = document.getElementById(`tab-${tabs[next].key}`);
    el?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="flex gap-1 overflow-x-auto border-b border-black/[0.08] dark:border-white/[0.08] mb-6 -mx-1 px-1"
    >
      {tabs.map((t, i) => {
        const on = t.key === active;
        return (
          <button
            key={t.key}
            id={`tab-${t.key}`}
            role="tab"
            type="button"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onKeyDown={(e) => onKey(e, i)}
            onClick={() => onChange(t.key)}
            className={`relative h-10 px-3.5 text-[13.5px] whitespace-nowrap transition-colors ${
              on
                ? "text-[#171717] dark:text-[#e8ebf0] font-medium"
                : "text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0]"
            }`}
          >
            {t.label}
            {on && (
              <span
                aria-hidden="true"
                className="absolute left-2 right-2 -bottom-px h-[2px] rounded-full bg-[#1d4ed8] dark:bg-[#5b9cff]"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Birincil / ikincil düğme sınıfları */
export const btnPrimary =
  "inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg text-sm font-medium bg-[#171717] text-white hover:bg-[#2a2a2a] dark:bg-[#e8ebf0] dark:text-[#0b1018] dark:hover:bg-white transition-colors";
export const btnSecondary =
  "inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg text-sm font-medium border border-black/[0.14] dark:border-white/[0.16] text-[#171717] dark:text-[#e8ebf0] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors";
