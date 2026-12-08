"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  HelpCircle,
  X,
} from "lucide-react";
import { apiFetch, getTelemetrySessionId } from "@/lib/api";
import { sanitizePublicText } from "@/lib/publicText";

export default function FloatingQuickPoll() {
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [manualClosed, setManualClosed] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [widgetConfig, setWidgetConfig] = useState({
    enabled: true,
    openSec: 8,
    waitSec: 25,
  });

  const [pollData, setPollData] = useState<any>({
    question_id: 3,
    question_text:
      "Bir fonun Takasbank saklamasında olması piyasadaki olası fiyat zararlarına karşı güvence sağlar mı?",
    options: [
      { text: "Evet, fon zarar ederse Takasbank karşılar.", code: "B", is_correct: false },
      {
        text: "Hayır, Takasbank piyasa zararına değil; şirket iflasına ve varlık suistimaline karşı korur.",
        code: "A",
        is_correct: true,
      },
      { text: "Kararsızım / Bilmiyorum.", code: "C", is_correct: false },
    ],
    correct_index: 1,
    explanation:
      "6362 sayılı SPKn Md. 53 uyarınca Takasbank, portföy yöneticisi iflas etse dahi varlıkların yatırımcı adına korunmasını güvenceye alır; ancak piyasa kaynaklı fiyat düşüşlerine karşı sermaye garantisi sunmaz.",
    total_votes: 8,
    distribution: {
      0: { count: 2, pct: 25 },
      1: { count: 5, pct: 62.5 },
      2: { count: 1, pct: 12.5 },
    },
  });

  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [hasVoted, setHasVoted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadSettings = () => {
    apiFetch<any>("/api/public/settings")
      .then((res) => {
        if (res) {
          setWidgetConfig({
            enabled: res.quick_poll_enabled !== false,
            openSec: Math.max(2, Number(res.quick_poll_open_sec || 8)),
            waitSec: Math.max(5, Number(res.quick_poll_wait_sec || 25)),
          });
        }
      })
      .catch(() => {});
  };

  const applyServerStats = (res: any) => {
    if (!res) return;
    if (res.question_text) {
      setPollData((prev: any) => ({
        ...prev,
        ...res,
        question_text: sanitizePublicText(res.question_text),
        explanation: sanitizePublicText(res.explanation || prev.explanation),
      }));
      return;
    }
    if (res.option_percentages && typeof res.total_votes === "number") {
      const cnt = res.option_counts || {};
      const pct = res.option_percentages || {};
      setPollData((prev: any) => ({
        ...prev,
        total_votes: res.total_votes,
        distribution: {
          0: { count: Number(cnt.B ?? 2), pct: Number(pct.B ?? 25) },
          1: { count: Number(cnt.A ?? 5), pct: Number(pct.A ?? 62.5) },
          2: { count: Number(cnt.C ?? 1), pct: Number(pct.C ?? 12.5) },
        },
      }));
    }
  };

  useEffect(() => {
    let alreadyVoted = false;
    let alreadyDismissed = false;
    const savedVote = localStorage.getItem("quick_poll_voted_3");
    if (savedVote !== null) {
      alreadyVoted = true;
      setHasVoted(true);
      setSelectedIdx(Number(savedVote));
    }
    if (sessionStorage.getItem("quick_poll_dismissed") === "true") {
      alreadyDismissed = true;
      setDismissed(true);
    }

    loadSettings();
    const onBrandingUpdate = () => loadSettings();
    window.addEventListener("branding-updated", onBrandingUpdate);

    apiFetch<any>("/api/survey/quick-poll")
      .then(applyServerStats)
      .catch(() => {});

    let initTimer: ReturnType<typeof setTimeout> | null = null;
    if (!alreadyVoted && !alreadyDismissed) {
      initTimer = setTimeout(() => setOpen(true), 2200);
    }

    return () => {
      window.removeEventListener("branding-updated", onBrandingUpdate);
      if (initTimer) clearTimeout(initTimer);
    };
  }, []);

  useEffect(() => {
    if (
      !widgetConfig.enabled ||
      dismissed ||
      manualClosed ||
      hasVoted ||
      isHovered
    ) {
      return;
    }

    const timer = setTimeout(
      () => setOpen((prev) => !prev),
      (open ? widgetConfig.openSec : widgetConfig.waitSec) * 1000
    );
    return () => clearTimeout(timer);
  }, [
    open,
    widgetConfig.enabled,
    widgetConfig.openSec,
    widgetConfig.waitSec,
    dismissed,
    manualClosed,
    hasVoted,
    isHovered,
  ]);

  const handleVote = async () => {
    if (selectedIdx === null) return;
    setSubmitting(true);
    setHasVoted(true);
    try {
      localStorage.setItem("quick_poll_voted_3", String(selectedIdx));
    } catch {}

    const optCode =
      selectedIdx === pollData.correct_index
        ? "A"
        : selectedIdx === 0
        ? "B"
        : "C";

    try {
      const sessionId = getTelemetrySessionId();
      await apiFetch<any>("/api/survey/quick-poll/vote", {
        method: "POST",
        body: JSON.stringify({
          session_id: sessionId,
          poll_question_id: pollData.question_id || 3,
          selected_option_index: selectedIdx,
          selected_option: optCode,
        }),
      });
      const latest = await apiFetch<any>("/api/survey/quick-poll").catch(
        () => null
      );
      if (latest) applyServerStats(latest);
    } catch {
      // Çevrimdışıysa yerel durum korunur
    } finally {
      setSubmitting(false);
    }
  };

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem("quick_poll_dismissed", "true");
    } catch {}
  };

  if (!widgetConfig.enabled || dismissed) return null;

  return (
    <div
      className="fixed bottom-5 right-5 z-40"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {!open && (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setManualClosed(false);
          }}
          className="h-10 px-4 rounded-xl bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018] font-medium text-xs shadow-[0_8px_24px_rgba(0,0,0,0.12)] border border-black/[0.08] dark:border-white/[0.12] inline-flex items-center gap-2 transition-colors hover:opacity-95"
        >
          <HelpCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          <span>Hızlı araştırma sorusu</span>
        </button>
      )}

      {open && (
        <div className="animate-fade-rise w-[340px] sm:w-[376px] p-5 rounded-2xl bg-white dark:bg-[#101722] border border-black/[0.1] dark:border-white/[0.12] shadow-[0_12px_32px_rgba(0,0,0,0.12)] space-y-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[#525252] dark:text-[#9aa4b2]">
              <HelpCircle
                className="w-4 h-4 text-[#1d4ed8] dark:text-[#5b9cff]"
                strokeWidth={1.5}
              />
              Yatırımcı Araştırması · Hızlı soru
            </span>
            <div className="flex items-center gap-2">
              {!hasVoted && !manualClosed && (
                <span className="text-[11px] font-mono tabular-nums text-[#737373] dark:text-[#7b8696]">
                  {isHovered ? "Duraklatıldı" : `${widgetConfig.openSec} sn`}
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setManualClosed(true);
                }}
                className="p-1 text-[#737373] hover:text-[#171717] dark:hover:text-[#e8ebf0] rounded-md transition-colors"
                aria-label="Küçült"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
          </div>

          <h4 className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0] leading-snug">
            {pollData.question_text}
          </h4>

          {!hasVoted && (
            <div className="space-y-2">
              {pollData.options.map((opt: any, idx: number) => {
                const isSel = selectedIdx === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedIdx(idx)}
                    className={`w-full p-3 rounded-lg border text-left text-xs transition-colors flex items-center justify-between gap-2.5 ${
                      isSel
                        ? "border-[#1d4ed8] dark:border-[#5b9cff] bg-[#1d4ed8]/[0.05] dark:bg-[#5b9cff]/[0.1] text-[#171717] dark:text-[#e8ebf0] font-medium"
                        : "border-black/[0.08] dark:border-white/[0.08] hover:bg-[#eeeeea] dark:hover:bg-[#151e2c] text-[#525252] dark:text-[#9aa4b2]"
                    }`}
                  >
                    <span>{opt.text}</span>
                    <span
                      className={`w-4 h-4 rounded-full border shrink-0 flex items-center justify-center ${
                        isSel
                          ? "border-[#1d4ed8] dark:border-[#5b9cff] bg-[#1d4ed8] dark:bg-[#5b9cff]"
                          : "border-black/20 dark:border-white/20"
                      }`}
                    >
                      {isSel && (
                        <span className="w-1.5 h-1.5 rounded-full bg-white" />
                      )}
                    </span>
                  </button>
                );
              })}

              <div className="pt-2 flex justify-between items-center">
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="text-xs text-[#737373] dark:text-[#7b8696] hover:text-[#171717] dark:hover:text-[#e8ebf0] transition-colors"
                >
                  Gizle
                </button>
                <button
                  type="button"
                  onClick={handleVote}
                  disabled={selectedIdx === null || submitting}
                  className="h-9 px-4 rounded-lg bg-[#171717] dark:bg-[#e8ebf0] disabled:opacity-40 text-white dark:text-[#0b1018] text-xs font-medium inline-flex items-center gap-1.5 transition-opacity"
                >
                  {submitting ? "Kaydediliyor" : "Yanıtı gönder"}
                </button>
              </div>
            </div>
          )}

          {hasVoted && (
            <div className="space-y-3">
              <div
                className={`p-3 rounded-lg border text-xs leading-relaxed ${
                  selectedIdx === pollData.correct_index
                    ? "border-[#16794a]/30 bg-[#16794a]/[0.06]"
                    : "border-[#b42318]/30 bg-[#b42318]/[0.06]"
                }`}
              >
                <div className="font-medium flex items-center gap-1.5 mb-1 text-[#171717] dark:text-[#e8ebf0]">
                  {selectedIdx === pollData.correct_index ? (
                    <>
                      <CheckCircle2
                        className="w-4 h-4 text-[#16794a] dark:text-[#4cc38a]"
                        strokeWidth={1.5}
                      />
                      <span>Doğru yanıt</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle
                        className="w-4 h-4 text-[#b42318] dark:text-[#f0706a]"
                        strokeWidth={1.5}
                      />
                      <span>Yaygın yanılgı · doğru yanıt: Hayır</span>
                    </>
                  )}
                </div>
                <div className="text-[#525252] dark:text-[#9aa4b2]">
                  {pollData.explanation}
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div className="font-mono tabular-nums text-[#737373] dark:text-[#7b8696]">
                  Katılımcı dağılımı ({pollData.total_votes} oy)
                </div>
                {pollData.options.map((opt: any, idx: number) => {
                  const dist = pollData.distribution?.[idx] || { pct: 33 };
                  return (
                    <div key={idx} className="space-y-1">
                      <div className="flex justify-between gap-2">
                        <span className="truncate text-[#525252] dark:text-[#9aa4b2]">
                          {opt.text}
                        </span>
                        <span className="font-mono tabular-nums font-medium text-[#171717] dark:text-[#e8ebf0] shrink-0">
                          %{Number(dist.pct).toFixed(1).replace(".", ",")}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            idx === pollData.correct_index
                              ? "bg-[#16794a] dark:bg-[#4cc38a]"
                              : "bg-[#737373] dark:bg-[#52525b]"
                          }`}
                          style={{ width: `${Math.max(5, Number(dist.pct))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-black/[0.08] dark:border-white/[0.08]">
                <Link
                  href="/survey"
                  onClick={() => setOpen(false)}
                  className="w-full h-9 rounded-lg bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018] text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity"
                >
                  <span>14 soruluk araştırmaya geç</span>
                  <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                </Link>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
