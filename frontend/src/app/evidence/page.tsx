"use client";

import React, { useEffect, useState } from "react";
import {
  ShieldCheck,
  ExternalLink,
  AlertOctagon,
  BookOpen,
  Search,
  CheckCircle2,
  HelpCircle,
} from "lucide-react";
import { apiFetch, trackTelemetryEvent } from "@/lib/api";

export default function EvidencePage() {
  const [cards, setCards] = useState<any[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<number>(3);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<any>("/api/evidence-cards")
      .then((res) => {
        setCards(res.evidence_cards || []);
      })
      .finally(() => setLoading(false));
  }, []);

  const filteredCards = cards.filter((c) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      c.question.toLowerCase().includes(q) ||
      c.claim_summary.toLowerCase().includes(q) ||
      c.regulation_ref.toLowerCase().includes(q)
    );
  });

  const activeCard =
    cards.find((c) => c.order_no === selectedOrder) || filteredCards[0];

  return (
    <div className="space-y-6">
      {/* Başlık */}
      <div className="p-5 sm:p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[#737373] dark:text-[#7b8696]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#16a34a] dark:text-[#4cc38a]" strokeWidth={1.5} />
              <span>Fonlara güven ve kanıt merkezi · 15 resmi mevzuat kartı</span>
            </div>
            <h2 className="text-xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0]">
              Fonlara neden güvenmeliyiz? Hukuki statü, varlık ayrılığı ve sınırlar
            </h2>
            <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2]">
              Her kart 6362 sayılı Sermaye Piyasası Kanunu, SPK tebliğleri, Takasbank saklama rejimi ve KAP bildirim standartlarındaki resmi maddelere atıf yapar.
            </p>
          </div>
          <div className="relative w-full md:w-72 shrink-0">
            <Search className="w-4 h-4 text-[#737373] dark:text-[#7b8696] absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Soru veya kanun maddesi ara"
              className="w-full h-9 pl-9 pr-3 text-xs rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-[#171717] dark:text-[#e8ebf0] placeholder:text-[#737373] dark:placeholder:text-[#7b8696] focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]/30"
            />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="p-6 text-sm text-[#737373] dark:text-[#7b8696]">
          Kanıt kartları yükleniyor
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Sol: 15 Soru Listesi */}
          <div className="lg:col-span-5 space-y-2 max-h-[750px] overflow-y-auto pr-1">
            {filteredCards.map((c) => {
              const isSelected = activeCard?.order_no === c.order_no;
              return (
                <button
                  key={c.id}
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
                  className={`relative w-full text-left p-3.5 rounded-xl border transition-colors ${
                    isSelected
                      ? "bg-[#1d4ed8]/[0.06] dark:bg-[#5b9cff]/[0.12] border-[#1d4ed8] dark:border-[#5b9cff]"
                      : "bg-white dark:bg-[#101722] border-black/[0.08] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/20"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <span className="font-medium text-xs sm:text-sm leading-snug text-[#171717] dark:text-[#e8ebf0]">
                      {c.question}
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

          {/* Sağ: Seçili Kanıt Kartı Detayı */}
          {activeCard && (
            <div className="lg:col-span-7 space-y-4">
              <div className="p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.08] dark:border-white/[0.08] pb-4">
                  <span className="text-xs font-mono font-medium text-[#1d4ed8] dark:text-[#5b9cff]">
                    Resmi kanıt kartı #{activeCard.order_no}
                  </span>
                  <span className="text-xs font-mono tabular-nums px-2.5 py-1 rounded-md bg-[#eeeeea] dark:bg-[#151e2c] text-[#525252] dark:text-[#9aa4b2]">
                    Tarih / RG: {activeCard.source_date}
                  </span>
                </div>

                <div>
                  <h3 className="text-lg font-medium text-[#171717] dark:text-[#e8ebf0]">
                    {activeCard.question}
                  </h3>
                  <div className="mt-3 p-4 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.08] dark:border-white/[0.08] border-l-2 border-l-[#1d4ed8] dark:border-l-[#5b9cff] text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                    {activeCard.claim_summary}
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-medium text-[#737373] dark:text-[#7b8696] flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-[#737373] dark:text-[#7b8696]" strokeWidth={1.5} />
                    <span>Mevzuat ve kurumsal mekanizma açıklaması</span>
                  </h4>
                  <p className="text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed whitespace-pre-line">
                    {activeCard.detailed_explanation}
                  </p>
                </div>

                {/* Resmi Kaynak ve Madde Kutusu */}
                <div className="p-4 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <span className="text-[#737373] dark:text-[#7b8696] block mb-0.5">
                        Resmi kaynak kurum
                      </span>
                      <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                        {activeCard.official_source}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#737373] dark:text-[#7b8696] block mb-0.5">
                        Kanun / tebliğ referansı
                      </span>
                      <span className="font-medium text-[#1d4ed8] dark:text-[#5b9cff]">
                        {activeCard.regulation_ref}
                      </span>
                    </div>
                  </div>
                  <div className="pt-2.5 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between">
                    <span className="text-[#737373] dark:text-[#7b8696]">
                      Resmi mevzuat bağlantısı
                    </span>
                    <a
                      href={activeCard.official_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-[#1d4ed8] dark:text-[#5b9cff] hover:underline"
                    >
                      <span>Resmi kaynağı aç</span>
                      <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </a>
                  </div>
                </div>

                {/* Yatırımcı İçin Anlamı */}
                <div className="p-4 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] border-l-2 border-l-[#16a34a] dark:border-l-[#4cc38a] space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#16a34a] dark:text-[#4cc38a]">
                    <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
                    <span>Bireysel yatırımcı için pratik anlamı</span>
                  </div>
                  <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                    {activeCard.user_meaning}
                  </p>
                </div>

                {/* Sınırlar ve Riskler */}
                <div className="p-4 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] border-l-2 border-l-[#d97706] space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#d97706]">
                    <AlertOctagon className="w-4 h-4" strokeWidth={1.5} />
                    <span>Hukuki korumanın sınırı ve piyasa riski</span>
                  </div>
                  <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                    {activeCard.limitations_and_risks}
                  </p>
                </div>

                {/* Yaygın Yanlış İnanış */}
                <div className="p-4 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] border-l-2 border-l-[#dc2626] dark:border-l-[#e5484d] space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#dc2626] dark:text-[#e5484d]">
                    <HelpCircle className="w-4 h-4" strokeWidth={1.5} />
                    <span>Yaygın yanlış inanış ve hukuki gerçek</span>
                  </div>
                  <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                    {activeCard.common_misconception}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
