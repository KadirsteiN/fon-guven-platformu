"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  GraduationCap,
  X,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  ArrowRight,
  TrendingUp,
} from "lucide-react";
import { apiFetch, getTelemetrySessionId } from "@/lib/api";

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
      { text: "Evet, fon zarar ederse Takasbank karşılar.", is_correct: false },
      {
        text: "Hayır, Takasbank piyasa zararına değil; şirket iflasına ve varlık suistimaline karşı korur.",
        is_correct: true,
      },
      { text: "Kararsızım / Bilmiyorum.", is_correct: false },
    ],
    correct_index: 1,
    explanation:
      "6362 sayılı SPKn Md. 53 uyarınca Takasbank, portföy yöneticisi iflas etse dahi varlıkların yatırımcı adına korunmasını güvenceye alır; ancak piyasa kaynaklı fiyat düşüşlerine karşı sermaye garantisi sunmaz.",
    total_votes: 68,
    distribution: {
      0: { count: 38, pct: 56 },
      1: { count: 22, pct: 32 },
      2: { count: 8, pct: 12 },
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

  useEffect(() => {
    let alreadyVoted = false;
    let alreadyDismissed = false;
    if (typeof window !== "undefined") {
      const savedVote = localStorage.getItem("quick_poll_voted_3");
      if (savedVote !== null) {
        alreadyVoted = true;
        setHasVoted(true);
        setSelectedIdx(Number(savedVote));
      }
      const isDismissed = sessionStorage.getItem("quick_poll_dismissed");
      if (isDismissed === "true") {
        alreadyDismissed = true;
        setDismissed(true);
      }
    }

    loadSettings();
    const onBrandingUpdate = () => loadSettings();
    window.addEventListener("branding-updated", onBrandingUpdate);

    apiFetch<any>("/api/survey/quick-poll")
      .then((res) => {
        if (res?.question_text) setPollData(res);
      })
      .catch(() => {});

    // İlk yüklemede (kullanıcı oy vermediyse ve kapatmadıysa) 2 saniye sonra yumuşak animasyonla aç
    let initTimer: any = null;
    if (!alreadyVoted && !alreadyDismissed) {
      initTimer = setTimeout(() => {
        setOpen(true);
      }, 2000);
    }

    return () => {
      window.removeEventListener("branding-updated", onBrandingUpdate);
      if (initTimer) clearTimeout(initTimer);
    };
  }, []);

  // Otomatik Açılma / Küçülme Döngüsü (Admin süre ayarlarına göre, hover durumunda duraklar)
  useEffect(() => {
    if (!widgetConfig.enabled || dismissed || manualClosed || hasVoted || isHovered) {
      return;
    }

    let timer: any = null;
    if (open) {
      // Açık kalma süresi sonunda otomatik küçült
      timer = setTimeout(() => {
        setOpen(false);
      }, widgetConfig.openSec * 1000);
    } else {
      // Kapandıktan sonra bekleme süresi sonunda tekrar aç
      timer = setTimeout(() => {
        setOpen(true);
      }, widgetConfig.waitSec * 1000);
    }

    return () => {
      if (timer) clearTimeout(timer);
    };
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
    if (typeof window !== "undefined") {
      localStorage.setItem("quick_poll_voted_3", String(selectedIdx));
    }

    try {
      const sessionId = getTelemetrySessionId();
      await apiFetch<any>("/api/survey/quick-poll/vote", {
        method: "POST",
        body: JSON.stringify({
          session_id: sessionId,
          poll_question_id: pollData.question_id || 3,
          selected_option_index: selectedIdx,
        }),
      });
    } catch {
      // offline fallback
    } finally {
      setSubmitting(false);
    }
  };

  const handleDismiss = () => {
    setDismissed(true);
    if (typeof window !== "undefined") {
      sessionStorage.setItem("quick_poll_dismissed", "true");
    }
  };

  if (!widgetConfig.enabled || dismissed) return null;

  return (
    <div
      className="fixed bottom-5 right-5 z-40"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <style jsx>{`
        @keyframes quickPollSlideUp {
          0% {
            opacity: 0;
            transform: translateY(24px) scale(0.96);
          }
          100% {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }
        .quick-poll-card-anim {
          animation: quickPollSlideUp 0.48s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
      `}</style>

      {/* Kapalı Hal */}
      {!open && (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setManualClosed(false);
          }}
          className="h-10 px-4 rounded-xl bg-[#171717] dark:bg-[#ededed] text-white dark:text-[#121316] font-medium text-xs shadow-md border border-black/[0.08] dark:border-white/[0.12] inline-flex items-center gap-2 transition-colors hover:opacity-95"
        >
          <GraduationCap className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          <span>Hızlı akademik soru</span>
        </button>
      )}

      {/* Açık Hal: İnteraktif Mini Soru Kartı */}
      {open && (
        <div className="quick-poll-card-anim w-[340px] sm:w-[376px] p-5 rounded-2xl bg-white dark:bg-[#191a1e] border border-black/[0.08] dark:border-white/[0.1] shadow-xl space-y-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[#525252] dark:text-[#a1a1a6]">
              <GraduationCap className="w-4 h-4 text-[#1d4ed8] dark:text-[#3b82f6]" strokeWidth={1.5} />
              TÜBİTAK 2209-A · Hızlı soru
            </span>
            <div className="flex items-center gap-2">
              {!hasVoted && !manualClosed && (
                <span className="text-[11px] font-mono tabular-nums text-[#737373] dark:text-[#85858b]">
                  {isHovered ? "Duraklatıldı" : `${widgetConfig.openSec} sn`}
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setManualClosed(true);
                }}
                className="p-1 text-[#737373] hover:text-[#171717] dark:hover:text-[#ededed] rounded-md transition-colors"
                title="Simge durumuna küçült"
                aria-label="Küçült"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
          </div>

          <h4 className="text-sm font-medium text-[#171717] dark:text-[#ededed] leading-snug">
            {pollData.question_text}
          </h4>

          {/* Henüz Oy Verilmediyse Seçenekler */}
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
                        ? "border-[#1d4ed8] dark:border-[#3b82f6] bg-[#1d4ed8]/[0.05] dark:bg-[#3b82f6]/[0.1] text-[#171717] dark:text-[#ededed] font-medium"
                        : "border-black/[0.08] dark:border-white/[0.08] hover:bg-[#f4f4f5] dark:hover:bg-[#232428] text-[#525252] dark:text-[#a1a1a6]"
                    }`}
                  >
                    <span>{opt.text}</span>
                    <div
                      className={`w-4 h-4 rounded-full border shrink-0 flex items-center justify-center ${
                        isSel
                          ? "border-[#1d4ed8] dark:border-[#3b82f6] bg-[#1d4ed8] dark:bg-[#3b82f6]"
                          : "border-black/20 dark:border-white/20"
                      }`}
                    >
                      {isSel && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </div>
                  </button>
                );
              })}

              <div className="pt-2 flex justify-between items-center">
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="text-xs text-[#737373] dark:text-[#85858b] hover:text-[#171717] dark:hover:text-[#ededed] transition-colors"
                >
                  Gösterme
                </button>
                <button
                  type="button"
                  onClick={handleVote}
                  disabled={selectedIdx === null || submitting}
                  className="h-9 px-4 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] disabled:opacity-40 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  {submitting ? "Kaydediliyor" : "Yanıtı gönder"}
                </button>
              </div>
            </div>
          )}

          {/* Oy Verildikten Sonra Sonuç ve Dağılım */}
          {hasVoted && (
            <div className="space-y-3">
              <div
                className={`p-3 rounded-lg border text-xs leading-relaxed ${
                  selectedIdx === pollData.correct_index
                    ? "border-[#16a34a]/30 bg-[#16a34a]/[0.06] text-[#171717] dark:text-[#ededed]"
                    : "border-[#dc2626]/30 bg-[#dc2626]/[0.06] text-[#171717] dark:text-[#ededed]"
                }`}
              >
                <div className="font-medium flex items-center gap-1.5 mb-1">
                  {selectedIdx === pollData.correct_index ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-[#16a34a] dark:text-[#4cc38a]" strokeWidth={1.5} />
                      <span>Doğru yanıt</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-4 h-4 text-[#dc2626] dark:text-[#e5484d]" strokeWidth={1.5} />
                      <span>Yaygın yanılgı · Doğru cevap: &ldquo;Hayır&rdquo;</span>
                    </>
                  )}
                </div>
                <div className="text-[#525252] dark:text-[#a1a1a6]">{pollData.explanation}</div>
              </div>

              {/* Katılımcı Dağılımı */}
              <div className="space-y-2 text-xs">
                <div className="text-xs font-mono tabular-nums text-[#737373] dark:text-[#85858b]">
                  Katılımcı dağılımı ({pollData.total_votes || 68} kişi)
                </div>
                {pollData.options.map((opt: any, idx: number) => {
                  const dist = pollData.distribution?.[idx] || { pct: idx === 0 ? 56 : idx === 1 ? 32 : 12 };
                  return (
                    <div key={idx} className="space-y-1">
                      <div className="flex justify-between text-xs gap-2">
                        <span className="truncate text-[#525252] dark:text-[#a1a1a6]">
                          {opt.text}
                        </span>
                        <span className="font-mono tabular-nums font-medium text-[#171717] dark:text-[#ededed] shrink-0">
                          %{dist.pct}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            idx === pollData.correct_index
                              ? "bg-[#16a34a] dark:bg-[#4cc38a]"
                              : "bg-[#737373] dark:bg-[#52525b]"
                          }`}
                          style={{ width: `${Math.max(6, dist.pct)}%` }}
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
                  className="w-full h-9 rounded-lg bg-[#171717] dark:bg-[#ededed] text-white dark:text-[#121316] text-xs font-medium text-center inline-flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity"
                >
                  <span>Tüm anketi çöz (14 soru)</span>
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
