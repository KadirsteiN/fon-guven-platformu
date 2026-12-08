"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, LineChart, Send, ShieldCheck } from "lucide-react";
import { apiFetch, formatNumberTR } from "@/lib/api";
import { signedPct } from "@/lib/marketData";
import { sanitizePublicText } from "@/lib/publicText";
import {
  Card,
  DataTag,
  ErrorBox,
  PageHeader,
  PosNeg,
  Skeleton,
  btnPrimary,
} from "@/components/ui";

const PRESET_QUESTIONS = [
  "Fonu yöneten şirket batarsa param yanar mı; fon malvarlığının yasal güvencesi nedir?",
  "AFT fonunun risk değeri, valörü ve son dönem performans göstergeleri nasıldır?",
  "AFT ile TI1 fonlarının tarihsel getiri, volatilite ve azami düşüş farkı nedir?",
  "TTA altın fonunun şeffaflık puanı ve saklama yapısı nedir?",
  "Hisse senedi yoğun fonlarda (ör. MAC) stopaj ve yönetim ücreti nasıl işler?",
  "Portföy çeşitlendirmesinde korelasyon (r) neden önemlidir?",
];

function extractFundCodes(text: string): string[] {
  const matches = text.toUpperCase().match(/\b[A-Z]{2}[A-Z0-9]\b/g) || [];
  const stop = new Set(["SPK", "KAP", "YBF", "TGO", "GVK", "MDD", "TRY", "USD", "EUR", "VAR"]);
  return Array.from(new Set(matches.filter((m) => !stop.has(m)))).slice(0, 4);
}

export default function AssistantPage() {
  const [query, setQuery] = useState(PRESET_QUESTIONS[0]);
  const [response, setResponse] = useState<any>(null);
  const [liveFundMetrics, setLiveFundMetrics] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const askQuestion = async (qText: string) => {
    setQuery(qText);
    setLoading(true);
    setError(null);
    try {
      const codes = extractFundCodes(qText);
      const [res, cmp] = await Promise.all([
        apiFetch<any>("/api/assistant/ask", {
          method: "POST",
          body: JSON.stringify({ user_query: qText }),
        }),
        codes.length > 0
          ? apiFetch<any>("/api/analytics/compare", {
              method: "POST",
              body: JSON.stringify({
                fund_codes: codes,
                start_date: "2026-01-03",
                end_date: new Date().toISOString().slice(0, 10),
              }),
            }).catch(() => null)
          : Promise.resolve(null),
      ]);
      setResponse(res);
      setLiveFundMetrics(cmp?.funds_summary || []);
    } catch (e: any) {
      setError(e?.message || "Yanıt alınamadı.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    askQuestion(PRESET_QUESTIONS[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hem route.ts (official_evidence_layer / historical_data_layer / limitations_and_warnings)
  // hem eski şema (answer_summary / official_legal_evidence / data_limitations_warning) uyumu
  const evidenceSummary =
    response?.official_evidence_layer?.summary ||
    response?.answer_summary ||
    "";
  const evidenceRef =
    response?.official_evidence_layer?.source_ref ||
    "6362 sayılı SPKn Md. 52–56 · Takasbank Saklama Rejimi";
  const historicalSummary = response?.historical_data_layer?.summary || "";
  const legacyEvidenceList: any[] = Array.isArray(
    response?.official_legal_evidence
  )
    ? response.official_legal_evidence
    : [];
  const warnings: string[] = Array.isArray(response?.limitations_and_warnings)
    ? response.limitations_and_warnings
    : response?.data_limitations_warning
    ? [String(response.data_limitations_warning)]
    : [
        "Bu yanıt yatırım danışmanlığı kapsamında değildir.",
        "Geçmiş dönem performansları gelecek dönem getirilerinin garantisi değildir.",
      ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Karar Asistanı"
        description="Sorularınızı sayısal tahmin yapmadan; resmî mevzuat dayanağı, doğrulanmış TEFAS fiyat serisi ve metodolojik sınır katmanlarına ayırarak yanıtlar."
      />

      {error && <ErrorBox message={error} onRetry={() => askQuestion(query)} />}

      <Card className="p-5 space-y-4">
        <div className="text-xs text-[#737373] dark:text-[#7b8696]">
          Örnek sorular (tıklayarak sorgulayın veya fon kodu içeren kendi sorunuzu yazın)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {PRESET_QUESTIONS.map((pq) => (
            <button
              key={pq}
              type="button"
              onClick={() => askQuestion(pq)}
              className={`text-left p-3 rounded-lg border text-xs transition-colors ${
                query === pq
                  ? "bg-[#1d4ed8]/[0.06] dark:bg-[#5b9cff]/[0.12] border-[#1d4ed8] dark:border-[#5b9cff] text-[#171717] dark:text-[#e8ebf0] font-medium"
                  : "bg-[#f6f6f3] dark:bg-[#0b1018] border-black/[0.08] dark:border-white/[0.08] text-[#525252] dark:text-[#9aa4b2] hover:border-black/20 dark:hover:border-white/20"
              }`}
            >
              {pq}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) askQuestion(query.trim());
          }}
          className="flex gap-2 pt-1"
        >
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Fon kodu (ör. AFT, MAC, TI1) veya mevzuat konusu yazın"
            className="flex-1 h-10 px-3.5 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-sm text-[#171717] dark:text-[#e8ebf0]"
          />
          <button
            type="submit"
            disabled={loading}
            className={`${btnPrimary} !h-10 shrink-0`}
          >
            <Send className="w-4 h-4" strokeWidth={1.5} />
            <span>{loading ? "Sorgulanıyor" : "Sor"}</span>
          </button>
        </form>
      </Card>

      {loading && !response ? (
        <Skeleton className="h-56" />
      ) : response ? (
        <div className="space-y-4">
          {/* Katman 1: Resmî Mevzuat ve Hukuki Kanıt */}
          <Card className="p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#16794a] dark:text-[#4cc38a]">
                <ShieldCheck className="w-4 h-4" strokeWidth={1.5} />
                <span>1. Resmî mevzuat ve kurumsal kanıt katmanı</span>
              </div>
              <DataTag kind="source" />
            </div>
            <p className="text-sm leading-relaxed text-[#171717] dark:text-[#e8ebf0]">
              {sanitizePublicText(evidenceSummary)}
            </p>
            <div className="font-mono text-[11px] text-[#737373] dark:text-[#7b8696]">
              Dayanak: {evidenceRef}
            </div>

            {legacyEvidenceList.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                {legacyEvidenceList.map((ev: any, i: number) => (
                  <div
                    key={i}
                    className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] text-xs space-y-1"
                  >
                    <div className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                      {sanitizePublicText(ev.question)}
                    </div>
                    <p className="text-[#525252] dark:text-[#9aa4b2]">
                      {sanitizePublicText(ev.claim_summary)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Katman 2: Doğrulanmış Tarihsel TEFAS Verisi */}
          <Card className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#1d4ed8] dark:text-[#5b9cff]">
                <LineChart className="w-4 h-4" strokeWidth={1.5} />
                <span>2. Doğrulanabilir tarihsel TEFAS veri katmanı</span>
              </div>
              <DataTag kind="calc" />
            </div>

            {historicalSummary && (
              <p className="text-sm leading-relaxed text-[#525252] dark:text-[#9aa4b2]">
                {sanitizePublicText(historicalSummary)}
              </p>
            )}

            {liveFundMetrics.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-black/[0.08] dark:border-white/[0.08]">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-black/[0.08] dark:border-white/[0.08] bg-[#f6f6f3] dark:bg-[#0b1018] text-[#737373] dark:text-[#7b8696]">
                      <th className="py-2.5 px-3 text-left font-normal">Sorgulanan fon</th>
                      <th className="py-2.5 px-3 text-right font-normal">Son fiyat</th>
                      <th className="py-2.5 px-3 text-right font-normal">Dönem getirisi</th>
                      <th className="py-2.5 px-3 text-right font-normal">Azami düşüş</th>
                      <th className="py-2.5 px-3 text-right font-normal">Yıllık vol.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                    {liveFundMetrics.map((f: any) => (
                      <tr key={f.fund_code}>
                        <td className="py-2.5 px-3 font-mono font-medium">
                          <Link
                            href={`/funds/${f.fund_code}`}
                            className="text-[#1d4ed8] dark:text-[#5b9cff] hover:underline"
                          >
                            {f.fund_code}
                          </Link>{" "}
                          <span className="font-sans font-normal text-[#737373] dark:text-[#7b8696]">
                            · {f.actual_start_date} → {f.actual_end_date}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {Number(f.end_price).toFixed(6).replace(".", ",")} TL
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          <PosNeg value={f.return_pct}>
                            {signedPct(f.return_pct)}
                          </PosNeg>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#b42318] dark:text-[#f0706a]">
                          −%{formatNumberTR(Math.abs(f.max_drawdown_pct), 2)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          %{formatNumberTR(f.annualized_volatility_pct, 2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Katman 3: Sınırlılıklar */}
          <Card className="p-5 border-l-2 border-l-[#d97706] space-y-2 text-xs">
            <div className="font-medium flex items-center gap-1.5 text-[#171717] dark:text-[#e8ebf0]">
              <AlertTriangle
                className="w-4 h-4 text-[#d97706]"
                strokeWidth={1.5}
              />
              <span>3. Kesin veri ve varsayım sınırları</span>
            </div>
            <ul className="list-disc list-inside space-y-1 text-[#525252] dark:text-[#9aa4b2]">
              {warnings.map((w, i) => (
                <li key={i}>{sanitizePublicText(w)}</li>
              ))}
            </ul>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
