"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  Play,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import type {
  PipelineMode,
  PipelineRun,
  PipelineStepLog,
  PipelineStepStatus,
} from "@/types/pipeline";
import {
  fetchPipelineRunDetail,
  fetchPipelineRuns,
  fetchQuarantineItems,
  PipelineApiError,
  startPipeline,
} from "@/lib/pipelineApi";
import {
  formatAuditDateTimeTR,
  formatExactDecimalPrice,
} from "@/lib/auditDecimalFormat";

const TERMINAL_STATUSES = new Set([
  "COMPLETED",
  "COMPLETED_WITH_WARNINGS",
  "FAILED",
  "ABORTED_SOURCE_BLOCKED",
]);

const STEP_STATUS_META: Record<
  PipelineStepStatus,
  { label: string; cls: string }
> = {
  PENDING: {
    label: "BEKLİYOR",
    cls: "bg-black/[0.05] text-[#525252] border-black/[0.1] dark:bg-white/[0.06] dark:text-[#9aa4b2] dark:border-white/[0.1]",
  },
  RUNNING: {
    label: "ÇALIŞIYOR",
    cls: "bg-[#1d4ed8]/10 text-[#1d4ed8] border-[#1d4ed8]/30 dark:bg-[#5b9cff]/15 dark:text-[#5b9cff] dark:border-[#5b9cff]/30 animate-pulse",
  },
  PASSED: {
    label: "GEÇTİ",
    cls: "bg-[#16794a]/10 text-[#16794a] border-[#16794a]/25 dark:bg-[#4cc38a]/12 dark:text-[#4cc38a] dark:border-[#4cc38a]/25",
  },
  WARNING: {
    label: "UYARI",
    cls: "bg-[#a16207]/10 text-[#a16207] border-[#a16207]/30 dark:bg-[#facc15]/15 dark:text-[#facc15] dark:border-[#facc15]/30",
  },
  FAILED: {
    label: "KALDI",
    cls: "bg-[#b42318]/10 text-[#b42318] border-[#b42318]/30 dark:bg-[#f0706a]/15 dark:text-[#f0706a] dark:border-[#f0706a]/30",
  },
  SKIPPED: {
    label: "ATLANDI",
    cls: "bg-black/[0.04] text-[#737373] border-black/[0.08] dark:bg-white/[0.04] dark:text-[#7b8696] dark:border-white/[0.08]",
  },
};

const ROUND_TITLES: Record<number, string> = {
  1: "Tur 1: Adım 1–12 — Toplu Çekim & 12 Staging Kapısı",
  2: "Tur 2: Adım 13 — Bağımsız 2. Kanal & Dış Akıl Sağlığı Kontrolü",
  3: "Tur 3: Adım 14 — Atomik Yayın & Canlı API Read-Back",
};

const PRICE_KEYS = new Set([
  "price_decimal",
  "tefas_price",
  "db_price",
  "api_price",
  "tefas_price_decimal",
  "existing_db_price_decimal",
  "secondary_price_decimal",
  "implied_price",
  "abs_diff",
]);

function modeLabelTR(mode: string): string {
  switch (mode) {
    case "daily":
      return "Günlük";
    case "backfill":
      return "Geçmiş Doldurma (Backfill)";
    case "verify_only":
      return "Sadece Doğrula (Dry-Run)";
    default:
      return mode;
  }
}

function extractExactPriceSamples(
  evidence: Record<string, unknown> | null | undefined
): Array<{ fund_code?: string; key: string; value: string }> {
  if (!evidence || typeof evidence !== "object") return [];
  const results: Array<{ fund_code?: string; key: string; value: string }> = [];

  const visit = (obj: unknown, fundCode?: string) => {
    if (results.length >= 12 || !obj || typeof obj !== "object") return;
    if (Array.isArray(obj)) {
      for (const item of obj) {
        if (results.length >= 12) break;
        visit(item, fundCode);
      }
      return;
    }
    const rec = obj as Record<string, unknown>;
    const code =
      typeof rec.fund_code === "string" ? rec.fund_code : fundCode;
    for (const [k, v] of Object.entries(rec)) {
      if (results.length >= 12) break;
      if (PRICE_KEYS.has(k) && typeof v === "string" && v.trim()) {
        results.push({ fund_code: code, key: k, value: v.trim() });
      } else if (v && typeof v === "object") {
        visit(v, code);
      }
    }
  };

  visit(evidence);
  return results;
}

export default function PipelineControlRoom() {
  const [runs, setRuns] = useState<PipelineRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string>("");
  const [activeRun, setActiveRun] = useState<PipelineRun | null>(null);
  const [steps, setSteps] = useState<PipelineStepLog[]>([]);
  const [expandedStep, setExpandedStep] = useState<number | null>(null);
  const [openQuarantineCount, setOpenQuarantineCount] = useState<number>(0);

  const [startingMode, setStartingMode] = useState<PipelineMode | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [noticeTone, setNoticeTone] = useState<"info" | "warning">("info");

  const loadRuns = useCallback(async () => {
    try {
      const res = await fetchPipelineRuns(25);
      setRuns(res.items);
      setSelectedRunId((prev) => {
        if (prev && res.items.some((r) => r.run_id === prev)) return prev;
        return res.items[0]?.run_id || "";
      });
    } catch (err) {
      if (err instanceof PipelineApiError && err.isAuthError) {
        setAuthError(err.message);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : "Koşu listesi alınamadı."
        );
      }
    }
  }, []);

  const loadRunDetail = useCallback(async (runId: string) => {
    if (!runId) {
      setActiveRun(null);
      setSteps([]);
      return;
    }
    try {
      const detail = await fetchPipelineRunDetail(runId);
      setActiveRun(detail.run);
      setSteps(detail.steps);
    } catch (err) {
      if (err instanceof PipelineApiError && err.isAuthError) {
        setAuthError(err.message);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : "Koşu detayı alınamadı."
        );
      }
    }
  }, []);

  const loadQuarantineCount = useCallback(async () => {
    try {
      const res = await fetchQuarantineItems({ status: "OPEN", limit: 200 });
      setOpenQuarantineCount(res.count);
    } catch (err) {
      if (err instanceof PipelineApiError && err.isAuthError) {
        setAuthError(err.message);
      }
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setAuthError(null);
    setErrorMsg(null);
    await Promise.all([loadRuns(), loadQuarantineCount()]);
    setLoading(false);
  }, [loadRuns, loadQuarantineCount]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!selectedRunId || authError) return;
    void loadRunDetail(selectedRunId);
  }, [selectedRunId, authError, loadRunDetail]);

  // 2 saniyelik otomatik polling: yalnızca QUEUED veya RUNNING iken
  const isRunActive =
    Boolean(activeRun) &&
    (activeRun?.status === "QUEUED" || activeRun?.status === "RUNNING") &&
    !TERMINAL_STATUSES.has(activeRun?.status || "");

  useEffect(() => {
    if (!selectedRunId || !isRunActive || authError) return;
    const timer = window.setInterval(() => {
      void loadRunDetail(selectedRunId).then(() => {
        void loadRuns();
        void loadQuarantineCount();
      });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [
    selectedRunId,
    isRunActive,
    authError,
    loadRunDetail,
    loadRuns,
    loadQuarantineCount,
  ]);

  const handleStart = async (mode: PipelineMode) => {
    setStartingMode(mode);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await startPipeline({
        mode,
        days: mode === "backfill" ? 60 : 7,
      });
      if (res.dispatcher === "unconfigured" || res.status === "UNCONFIGURED") {
        setNoticeTone("warning");
        setNoticeMsg(
          res.detail ||
            "GitHub Actions otomatik tetiklemesi için Vercel ortam değişkenlerine GITHUB_WORKFLOW_TOKEN tanımlayın."
        );
      } else if (res.dispatcher === "github-actions") {
        setNoticeTone("info");
        setNoticeMsg(
          `${res.message || "GitHub Actions 14 adımlı veri hattı kuyruğa alındı."} (${modeLabelTR(mode)}: ${res.run_id})`
        );
      } else {
        setNoticeTone("info");
        setNoticeMsg(
          res.message ||
            `Koşu başlatıldı (${modeLabelTR(mode)}): ${res.run_id}`
        );
      }
      await loadRuns();
      setSelectedRunId(res.run_id);
      await loadRunDetail(res.run_id);
    } catch (err) {
      if (err instanceof PipelineApiError && err.isAuthError) {
        setAuthError(err.message);
      } else if (err instanceof PipelineApiError && err.status === 409) {
        setErrorMsg(
          err.activeRunId
            ? `Başka bir yazma koşusu zaten çalışıyor (${err.activeRunId}).`
            : err.message
        );
        if (err.activeRunId) {
          setSelectedRunId(err.activeRunId);
        }
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : "Koşu başlatılamadı."
        );
      }
    } finally {
      setStartingMode(null);
    }
  };

  const stepsByRound = useMemo(() => {
    const groups: Record<number, PipelineStepLog[]> = { 1: [], 2: [], 3: [] };
    for (const s of steps) {
      const r = s.round_no in groups ? s.round_no : 1;
      groups[r].push(s);
    }
    return groups;
  }, [steps]);

  return (
    <AdminShell
      title="14 Adımlı Kontrol Odası"
      subtitle="3 turlu bulk-first TEFAS veri hattı, canlı adım takibi ve 6 haneli kanıt incelemesi."
      authError={authError}
      openQuarantineCount={openQuarantineCount}
      actions={
        <button
          type="button"
          onClick={() => void refreshAll()}
          disabled={loading}
          className="h-8 px-3 rounded-lg border border-black/[0.12] dark:border-white/[0.12] bg-white dark:bg-[#101722] text-xs font-medium text-[#171717] dark:text-[#e8ebf0] inline-flex items-center gap-1.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.05] disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Yenile</span>
        </button>
      }
    >
      <div className="space-y-5 pb-12">
        {errorMsg && (
          <div className="p-3.5 rounded-xl border border-[#b42318]/30 bg-[#b42318]/[0.06] text-xs text-[#b42318] dark:text-[#f0706a] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
        {noticeMsg && (
          <div
            className={`p-3.5 rounded-xl border text-xs flex items-start gap-2 ${
              noticeTone === "warning"
                ? "border-[#a16207]/30 bg-[#a16207]/[0.06] text-[#a16207] dark:text-[#facc15]"
                : "border-[#16794a]/30 bg-[#16794a]/[0.06] text-[#16794a] dark:text-[#4cc38a]"
            }`}
          >
            {noticeTone === "warning" ? (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{noticeMsg}</span>
          </div>
        )}

        {/* Kontrol Çubuğu */}
        <section className="p-4 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={startingMode !== null}
              onClick={() => void handleStart("daily")}
              className="h-9 px-3.5 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {startingMode === "daily" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>Günlük Güncelleme Başlat (14 Adım)</span>
            </button>
            <button
              type="button"
              disabled={startingMode !== null}
              onClick={() => void handleStart("backfill")}
              className="h-9 px-3.5 rounded-lg border border-black/[0.12] dark:border-white/[0.12] bg-[#f6f6f3] dark:bg-[#0b1018] hover:bg-black/[0.05] dark:hover:bg-white/[0.06] text-[#171717] dark:text-[#e8ebf0] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {startingMode === "backfill" && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>Geçmiş Eksikleri Doldur (Backfill)</span>
            </button>
            <button
              type="button"
              disabled={startingMode !== null}
              onClick={() => void handleStart("verify_only")}
              className="h-9 px-3.5 rounded-lg border border-[#16794a]/35 bg-[#16794a]/[0.06] hover:bg-[#16794a]/[0.12] text-[#16794a] dark:text-[#4cc38a] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {startingMode === "verify_only" && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>Sadece Doğrula (Dry-Run)</span>
            </button>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <label
              htmlFor="pipeline-run-select"
              className="text-xs text-[#737373] dark:text-[#7b8696] shrink-0"
            >
              Geçmiş Koşu:
            </label>
            <select
              id="pipeline-run-select"
              value={selectedRunId}
              onChange={(e) => setSelectedRunId(e.target.value)}
              className="h-9 max-w-[360px] flex-1 px-2.5 rounded-lg border border-black/[0.12] dark:border-white/[0.12] bg-[#f6f6f3] dark:bg-[#0b1018] text-xs font-mono text-[#171717] dark:text-[#e8ebf0]"
            >
              {runs.length === 0 ? (
                <option value="">Henüz koşu yok</option>
              ) : (
                runs.map((r) => (
                  <option key={r.run_id} value={r.run_id}>
                    {r.run_id} · {r.status} ({modeLabelTR(r.mode)})
                  </option>
                ))
              )}
            </select>
          </div>
        </section>

        {/* Seçili Koşu KPI Özeti */}
        {activeRun && (
          <section className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
            {[
              { label: "Durum", value: activeRun.status },
              { label: "Mod", value: modeLabelTR(activeRun.mode) },
              { label: "Staging", value: String(activeRun.staged_count) },
              { label: "Geçen", value: String(activeRun.passed_count) },
              { label: "Karantina", value: String(activeRun.quarantined_count) },
              { label: "Yayınlanan", value: String(activeRun.published_count) },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="p-3.5 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] space-y-1 min-w-0"
              >
                <div className="text-[11px] text-[#737373] dark:text-[#7b8696]">
                  {kpi.label}
                </div>
                <div className="text-sm font-mono tabular-nums font-semibold text-[#171717] dark:text-[#e8ebf0] truncate">
                  {kpi.value}
                </div>
              </div>
            ))}
          </section>
        )}

        {/* Açık Karantina Hızlı Yönlendirme */}
        {openQuarantineCount > 0 && (
          <div className="p-3.5 rounded-xl border border-[#c2410c]/30 bg-[#c2410c]/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-2 text-[#c2410c] dark:text-[#fb923c] font-medium">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>
                İnceleme bekleyen{" "}
                <strong className="font-mono tabular-nums">
                  {openQuarantineCount}
                </strong>{" "}
                açık karantina kaydı var.
              </span>
            </span>
            <Link
              href="/admin/quarantine"
              className="inline-flex items-center gap-1 font-medium text-[#c2410c] dark:text-[#fb923c] hover:underline"
            >
              <span>Karantina Kutusunu Aç</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}

        {/* 3 Turlu Gruplanmış Stepper */}
        {!activeRun && !loading ? (
          <div className="p-10 rounded-xl border border-dashed border-black/[0.15] dark:border-white/[0.15] bg-white dark:bg-[#101722] text-center space-y-2">
            <p className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
              Henüz çalıştırılmış veri hattı koşusu yok.
            </p>
            <p className="text-xs text-[#737373] dark:text-[#7b8696]">
              Yukarıdaki butonlardan 14 adımlı günlük güncelleme, backfill veya sadece doğrulama başlatabilirsiniz.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {[1, 2, 3].map((roundNo) => {
              const roundSteps = stepsByRound[roundNo] || [];
              if (roundSteps.length === 0) return null;
              return (
                <section
                  key={roundNo}
                  className="rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] overflow-hidden"
                >
                  <div className="px-4 py-2.5 bg-[#f6f6f3] dark:bg-[#0b1018] border-b border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-2">
                    <h2 className="text-xs font-semibold text-[#171717] dark:text-[#e8ebf0]">
                      {ROUND_TITLES[roundNo]}
                    </h2>
                    {roundNo === 1 && isRunActive && (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#1d4ed8] dark:text-[#5b9cff]">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>Canlı güncelleniyor (2s)</span>
                      </span>
                    )}
                  </div>

                  <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                    {roundSteps.map((step) => {
                      const meta =
                        STEP_STATUS_META[step.status] || STEP_STATUS_META.PENDING;
                      const isExpanded = expandedStep === step.step_no;
                      const priceSamples = isExpanded
                        ? extractExactPriceSamples(step.evidence)
                        : [];

                      return (
                        <div key={step.step_no}>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedStep(isExpanded ? null : step.step_no)
                            }
                            className="w-full px-4 py-3 text-left flex flex-wrap items-center justify-between gap-3 hover:bg-[#fafaf8] dark:hover:bg-[#141c29] transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 text-[#737373] shrink-0" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-[#737373] shrink-0" />
                              )}
                              <span className="w-6 h-6 rounded-full bg-black/[0.06] dark:bg-white/[0.08] inline-flex items-center justify-center text-[11px] font-mono font-semibold text-[#171717] dark:text-[#e8ebf0] shrink-0">
                                {step.step_no}
                              </span>
                              <div className="min-w-0">
                                <div className="text-xs sm:text-sm font-medium text-[#171717] dark:text-[#e8ebf0] truncate">
                                  {step.step_title}
                                </div>
                                <div className="text-[11px] text-[#737373] dark:text-[#7b8696] truncate">
                                  {step.message || step.step_key}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums shrink-0">
                              <span className="text-[#737373] dark:text-[#7b8696]">
                                {step.checked_count} /{" "}
                                <span className="text-[#16794a] dark:text-[#4cc38a]">
                                  {step.passed_count}
                                </span>{" "}
                                /{" "}
                                <span className="text-[#b42318] dark:text-[#f0706a]">
                                  {step.failed_count}
                                </span>
                              </span>
                              <span className="inline-flex items-center gap-1 text-[#737373] dark:text-[#7b8696] min-w-[60px] justify-end">
                                <Clock className="w-3 h-3" />
                                {step.duration_ms} ms
                              </span>
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-mono border ${meta.cls}`}
                              >
                                {meta.label}
                              </span>
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="px-4 pb-4 pt-2 bg-[#fafaf8] dark:bg-[#0b1018] border-t border-black/[0.05] dark:border-white/[0.05] space-y-3">
                              <div className="text-xs text-[#404040] dark:text-[#cbd5e1]">
                                {step.message || "Henüz adım mesajı üretilmedi."}
                              </div>

                              {priceSamples.length > 0 && (
                                <div className="space-y-1.5">
                                  <div className="text-[11px] font-semibold text-[#525252] dark:text-[#9aa4b2]">
                                    Kesin 6 Haneli Fiyat Kıyasları (string)
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                    {priceSamples.map((sample, idx) => (
                                      <div
                                        key={`${sample.fund_code || "row"}-${sample.key}-${idx}`}
                                        className="px-3 py-2 rounded-lg border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] flex items-center justify-between gap-2 text-[11px] font-mono"
                                      >
                                        <span className="text-[#737373] dark:text-[#7b8696] truncate">
                                          {sample.fund_code
                                            ? `${sample.fund_code} · `
                                            : ""}
                                          {sample.key}
                                        </span>
                                        <span className="tabular-nums font-semibold text-[#171717] dark:text-[#e8ebf0] shrink-0">
                                          {formatExactDecimalPrice(sample.value)}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              <pre
                                data-lenis-prevent
                                className="p-3 rounded-lg border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] text-[11px] font-mono tabular-nums overflow-x-auto max-h-64 text-[#171717] dark:text-[#cbd5e1]"
                              >
                                {JSON.stringify(step.evidence || {}, null, 2)}
                              </pre>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {activeRun?.started_at && (
          <div className="text-[11px] font-mono text-[#737373] dark:text-[#7b8696]">
            Seçili koşu başlangıcı: {formatAuditDateTimeTR(activeRun.started_at)}
            {activeRun.finished_at
              ? ` · Bitiş: ${formatAuditDateTimeTR(activeRun.finished_at)}`
              : ""}
          </div>
        )}
      </div>
    </AdminShell>
  );
}
