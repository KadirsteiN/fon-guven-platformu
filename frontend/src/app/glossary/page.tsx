"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Search,
  Lightbulb,
  Scale,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  SearchX,
} from "lucide-react";
import { apiFetch, trackTelemetryEvent } from "@/lib/api";
import {
  GLOSSARY_CATEGORIES,
  GLOSSARY_TERMS,
  GlossaryCategory,
  GlossaryTerm,
} from "@/lib/glossaryData";

const CATEGORY_STYLES: Record<GlossaryCategory, string> = {
  "Temel Kavramlar":
    "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-900",
  "Hukuk & Güvenlik":
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900",
  "Risk & Performans":
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900",
  "Vergi & Kesintiler":
    "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-900",
};

export default function GlossaryPage() {
  const [termsList, setTermsList] = useState<GlossaryTerm[]>(GLOSSARY_TERMS);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<GlossaryCategory | "ALL">("ALL");
  const [openTerm, setOpenTerm] = useState<string | null>(null);
  const lastSearchSent = useRef("");

  useEffect(() => {
    apiFetch<{ terms?: GlossaryTerm[] }>("/api/glossary")
      .then((res) => {
        if (Array.isArray(res?.terms) && res.terms.length > 0) {
          setTermsList(res.terms);
        }
      })
      .catch(() => {});
  }, []);

  const normalized = (s: string) =>
    s
      .toLocaleLowerCase("tr-TR")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

  const filtered = useMemo(() => {
    const q = normalized(query.trim());
    return termsList.filter((t) => {
      if (category !== "ALL" && t.category !== category) return false;
      if (!q) return true;
      return normalized(
        `${t.term} ${t.tip} ${t.spk} ${t.importance} ${t.category}`
      ).includes(q);
    });
  }, [query, category, termsList]);

  // Arama telemetrisi (yazma durduktan 1.2 sn sonra, en az 3 karakter)
  useEffect(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 3 || q === lastSearchSent.current) return;
    const timer = window.setTimeout(() => {
      lastSearchSent.current = q;
      trackTelemetryEvent({
        event_type: "GLOSSARY_SEARCH",
        module_name: "glossary",
        metadata: { query: q, result_count: filtered.length },
      });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [query, filtered.length]);

  const handleToggle = (term: string, cat: GlossaryCategory) => {
    const willOpen = openTerm !== term;
    setOpenTerm(willOpen ? term : null);
    if (willOpen) {
      trackTelemetryEvent({
        event_type: "GLOSSARY_TERM_READ",
        module_name: "glossary",
        metadata: { term, category: cat },
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="p-5 sm:p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[#737373] dark:text-[#7b8696]">
            <BookOpen className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
            <span>Finansal sözlük ve SPK rehberi · {GLOSSARY_TERMS.length} terim</span>
          </div>
          <h2 className="text-xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0]">
            Finansal terimler ve SPK mevzuat sözlüğü
          </h2>
          <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2]">
            Her terim için sadeleştirilmiş özet, 6362 sayılı SPKn ve ilgili tebliğlerdeki resmi karşılığı ve yatırımcı için önemi üç katmanda açıklanır.
          </p>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[#737373] dark:text-[#7b8696] absolute left-3.5 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Terim ara: izahname, stopaj, volatilite, valör"
            className="w-full h-10 pl-10 pr-3.5 text-sm rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-[#171717] dark:text-[#e8ebf0] placeholder:text-[#737373] dark:placeholder:text-[#7b8696] focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]/30"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(["ALL", ...GLOSSARY_CATEGORIES] as const).map((c) => {
            const count =
              c === "ALL"
                ? GLOSSARY_TERMS.length
                : GLOSSARY_TERMS.filter((t) => t.category === c).length;
            const active = category === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors ${
                  active
                    ? "bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018]"
                    : "bg-[#eeeeea] dark:bg-[#151e2c] text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0]"
                }`}
              >
                {c === "ALL" ? "Tümü" : c} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-10 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] text-center text-sm text-[#737373] dark:text-[#7b8696] flex flex-col items-center gap-2">
          <SearchX className="w-6 h-6 text-[#737373]" strokeWidth={1.5} />
          <span>
            &ldquo;{query}&rdquo; için sonuç bulunamadı. Farklı bir kelime veya kategori deneyin.
          </span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {filtered.map((t) => {
            const open = openTerm === t.term;
            return (
              <div
                key={t.term}
                className={`rounded-xl bg-white dark:bg-[#101722] border transition-colors ${
                  open
                    ? "border-[#1d4ed8] dark:border-[#5b9cff]"
                    : "border-black/[0.08] dark:border-white/[0.08]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleToggle(t.term, t.category)}
                  className="w-full text-left p-4 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1.5 min-w-0">
                    <span className="inline-block text-[11px] font-mono text-[#737373] dark:text-[#7b8696]">
                      {t.category}
                    </span>
                    <div className="font-medium text-sm sm:text-base text-[#171717] dark:text-[#e8ebf0]">
                      {t.term}
                    </div>
                    {!open && (
                      <p className="text-xs text-[#525252] dark:text-[#9aa4b2] line-clamp-2">
                        {t.tip}
                      </p>
                    )}
                  </div>
                  {open ? (
                    <ChevronUp className="w-4 h-4 text-[#737373] shrink-0 mt-1" strokeWidth={1.5} />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#737373] shrink-0 mt-1" strokeWidth={1.5} />
                  )}
                </button>

                {open && (
                  <div className="px-4 pb-4 space-y-3">
                    <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] border-l-2 border-l-[#d97706]">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-[#171717] dark:text-[#e8ebf0] mb-1">
                        <Lightbulb className="w-3.5 h-3.5 text-[#d97706]" strokeWidth={1.5} />
                        <span>Sadeleştirilmiş özet</span>
                      </div>
                      <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                        {t.tip}
                      </p>
                    </div>

                    <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] border-l-2 border-l-[#1d4ed8] dark:border-l-[#5b9cff]">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-[#171717] dark:text-[#e8ebf0] mb-1">
                        <Scale className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
                        <span>SPK mevzuatı ve resmi karşılığı</span>
                      </div>
                      <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                        {t.spk}
                      </p>
                    </div>

                    <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] border-l-2 border-l-[#16a34a] dark:border-l-[#4cc38a]">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-[#171717] dark:text-[#e8ebf0] mb-1">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#16a34a] dark:text-[#4cc38a]" strokeWidth={1.5} />
                        <span>Yatırımcı için önemi</span>
                      </div>
                      <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                        {t.importance}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="p-4 rounded-xl bg-[#f6f6f3] dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] text-xs text-[#525252] dark:text-[#9aa4b2]">
        Bu sözlük finansal okuryazarlık ve TÜBİTAK 2209-A araştırma amacıyla hazırlanmıştır; yatırım danışmanlığı değildir. Güncel mevzuat için SPK (spk.gov.tr), KAP (kap.org.tr) ve GİB kaynaklarını esas alınız.
      </div>
    </div>
  );
}
