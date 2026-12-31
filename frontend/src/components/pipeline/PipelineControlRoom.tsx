"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type {
  PipelineMode,
  PipelineRun,
  PipelineStepLog,
  PipelineStepStatus,
  QuarantineItem,
} from "@/types/pipeline";
import {
  fetchPipelineRunDetail,
  fetchPipelineRuns,
  fetchQuarantineItems,
  PipelineApiError,
  resolveQuarantineItem,
  startPipeline,
} from "@/lib/pipelineApi";
import {
  formatAuditDateTimeTR,
  formatExactDecimalPrice,
} from "@/lib/auditDecimalFormat";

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
  1: "Tur 1 — Toplu Çekim & 12 Staging Kapısı (Adım 1–12)",
  2: "Tur 2 — Bağımsız 2. Kanal & Dış Akıl Sağlığı Kontrolü (Adım 13)",
  3: "Tur 3 — Atomik Yayın & Canlı API Read-Back (Adım 14)",
};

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

export default function PipelineControlRoom() {
  const [activeTab, setActiveTab] = useState<"stepper" | "quarantine">("stepper");
  const [runs, setRuns] = useState<PipelineRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string>("");
  const [activeRun, setActiveRun] = useState<PipelineRun | null>(null);
  const [steps, setSteps] = useState<PipelineStepLog[]>([]);
  const [expandedStep, setExpandedStep] = useState<number | null>(null);

  const [quarantineItems, setQuarantineItems] = useState<QuarantineItem[]>([]);
  const [confirmApproveItem, setConfirmApproveItem] = useState<QuarantineItem | null>(null);
  const [resolvingId, setResolvingId] = useState<number | null>(null);

  const [startingMode, setStartingMode] = useState<PipelineMode | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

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

  const loadQuarantine = useCallback(async () => {
    try {
      const res = await fetchQuarantineItems({ status: "OPEN", limit: 150 });
      setQuarantineItems(res.items);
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
    await Promise.all([loadRuns(), loadQuarantine()]);
    setLoading(false);
  }, [loadRuns, loadQuarantine]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!selectedRunId || authError) return;
    void loadRunDetail(selectedRunId);
  }, [selectedRunId, authError, loadRunDetail]);

  // Canlı 2 saniyelik polling: yalnızca QUEUED veya RUNNING iken
  const isRunActive =
    activeRun?.status === "QUEUED" || activeRun?.status === "RUNNING";

  useEffect(() => {
    if (!selectedRunId || !isRunActive || authError) return;
    const timer = window.setInterval(() => {
      void loadRunDetail(selectedRunId).then(() => {
        void loadRuns();
        void loadQuarantine();
      });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [selectedRunId, isRunActive, authError, loadRunDetail, loadRuns, loadQuarantine]);

  const handleStart = async (mode: PipelineMode) => {
    setStartingMode(mode);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await startPipeline({
        mode,
        days: mode === "backfill" ? 60 : 7,
      });
      setNoticeMsg(`Koşu başlatıldı (${modeLabelTR(mode)}): ${res.run_id}`);
      await loadRuns();
      setSelectedRunId(res.run_id);
      await loadRunDetail(res.run_id);
      setActiveTab("stepper");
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

  const handleResolveQuarantine = async (
    item: QuarantineItem,
    action: "APPROVE" | "REJECT"
  ) => {
    setResolvingId(item.id);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await resolveQuarantineItem(item.id, {
        action,
        reviewed_by: "admin",
        review_note:
          action === "APPROVE"
            ? "Canlı Kontrol Odası üzerinden manuel onaylandı."
            : "Canlı Kontrol Odası üzerinden reddedildi.",
      });
      setConfirmApproveItem(null);
      setNoticeMsg(
        action === "APPROVE"
          ? `${item.fund_code} (${item.date || "-"}) onaylandı ve fund_prices tablosuna yazıldı.`
          : `${item.fund_code} (${item.date || "-"}) reddedildi.`
      );
      await loadQuarantine();
    } catch (err) {
      if (err instanceof PipelineApiError && err.isAuthError) {
        setAuthError(err.message);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : "Karantina işlemi başarısız."
        );
      }
    } finally {
      setResolvingId(null);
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
    <div className="space-y-5 pb-16">
      {/* Üst Başlık */}
      <div className="p-5 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 font-medium text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Admin Paneline Dön</span>
            </Link>
            <span className="text-black/20 dark:text-white/20">·</span>
            <Link
              href="/admin/audit-reports"
              className="inline-flex items-center gap-1 font-medium text-[#1d4ed8] dark:text-[#5b9cff] hover:underline"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>TEFAS Denetim Raporları</span>
            </Link>
          </div>
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#1d4ed8] dark:text-[#5b9cff]" />
            <h1 className="text-xl font-semibold tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0]">
              Veri Hattı &amp; Canlı Doğrulama
            </h1>
          </div>
          <p className="text-xs text-[#525252] dark:text-[#9aa4b2]">
            14 adımlı, 3 turlu bulk-first TEFAS veri hattı, 6 hane küsurat kilidi ve canlı karantina kontrol odası.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refreshAll()}
          disabled={loading}
          className="h-9 px-3.5 rounded-lg border border-black/[0.12] dark:border-white/[0.12] bg-[#f6f6f3] dark:bg-[#0b1018] text-xs font-medium text-[#171717] dark:text-[#e8ebf0] inline-flex items-center gap-1.5 self-start shrink-0 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Yenile</span>
        </button>
      </div>

      {/* 401/403 */}
      {authError && (
        <div className="p-6 rounded-xl border border-[#b42318]/30 bg-[#b42318]/[0.06] space-y-3">
          <div className="flex items-start gap-2.5 text-[#b42318] dark:text-[#f0706a]">
            <Lock className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold">Yönetici Yetkisi Gerekli</h2>
              <p className="text-xs mt-1">{authError}</p>
            </div>
          </div>
          <Link
            href="/admin/login"
            className="inline-flex items-center h-9 px-4 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-medium"
          >
            Admin Girişine Git
          </Link>
        </div>
      )}

      {/* Mesaj / Hata */}
      {!authError && errorMsg && (
        <div className="p-3.5 rounded-xl border border-[#b42318]/30 bg-[#b42318]/[0.06] text-xs text-[#b42318] dark:text-[#f0706a] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}
      {!authError && noticeMsg && (
        <div className="p-3.5 rounded-xl border border-[#16794a]/30 bg-[#16794a]/[0.06] text-xs text-[#16794a] dark:text-[#4cc38a] flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{noticeMsg}</span>
        </div>
      )}

      {/* Üst Kontrol Çubuğu */}
      {!authError && (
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
              Koşu:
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
      )}

      {/* Sekmeler */}
      {!authError && (
        <div className="inline-flex p-1 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] gap-1">
          <button
            type="button"
            onClick={() => setActiveTab("stepper")}
            className={`h-8 px-3.5 rounded-lg text-xs font-medium transition-colors ${
              activeTab === "stepper"
                ? "bg-[#171717] text-white dark:bg-[#e8ebf0] dark:text-[#0b1018]"
                : "text-[#525252] dark:text-[#9aa4b2] hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
            }`}
          >
            Canlı 14 Adımlık Doğrulama
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("quarantine")}
            className={`h-8 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
              activeTab === "quarantine"
                ? "bg-[#c2410c] text-white"
                : "text-[#525252] dark:text-[#9aa4b2] hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
            }`}
          >
            <span>Karantina Kutusu</span>
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums bg-black/[0.08] dark:bg-white/[0.12]">
              {quarantineItems.length}
            </span>
          </button>
        </div>
      )}

      {/* TAB 1: CANLI 14 ADIMLIK STEPPER */}
      {!authError && activeTab === "stepper" && (
        <div className="space-y-4">
          {activeRun && (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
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
            </div>
          )}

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
                        const meta = STEP_STATUS_META[step.status] || STEP_STATUS_META.PENDING;
                        const isExpanded = expandedStep === step.step_no;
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
                                <span className="inline-flex items-center gap-1 text-[#737373] dark:text-[#7b8696] min-w-[58px] justify-end">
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
                              <div className="px-4 pb-4 pt-1 bg-[#fafaf8] dark:bg-[#0b1018] border-t border-black/[0.05] dark:border-white/[0.05] space-y-2">
                                <div className="text-xs text-[#404040] dark:text-[#cbd5e1]">
                                  {step.message || "Henüz adım mesajı üretilmedi."}
                                </div>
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
        </div>
      )}

      {/* TAB 2: KARANTİNA KUTUSU */}
      {!authError && activeTab === "quarantine" && (
        <section className="rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] overflow-hidden">
          <div className="overflow-x-auto" data-lenis-prevent>
            <table className="w-full text-xs">
              <thead className="bg-[#f6f6f3] dark:bg-[#0b1018] border-b border-black/[0.08] dark:border-white/[0.08] text-[#525252] dark:text-[#9aa4b2]">
                <tr>
                  <th className="px-3 py-3 text-left font-medium">Fon / Tarih</th>
                  <th className="px-3 py-3 text-left font-medium">Kapı / Önem</th>
                  <th className="px-3 py-3 text-left font-medium">Neden</th>
                  <th className="px-3 py-3 text-right font-medium">TEFAS (6 Hane)</th>
                  <th className="px-3 py-3 text-right font-medium">Mevcut DB</th>
                  <th className="px-3 py-3 text-right font-medium">2. Kanal</th>
                  <th className="px-3 py-3 text-center font-medium">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                {quarantineItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-10 text-center text-xs text-[#737373] dark:text-[#7b8696]"
                    >
                      Açık karantina kaydı bulunmuyor. Tüm temiz kayıtlar yayına hazır.
                    </td>
                  </tr>
                ) : (
                  quarantineItems.map((item) => (
                    <tr
                      key={item.id}
                      className="hover:bg-[#fafaf8] dark:hover:bg-[#141c29]"
                    >
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-mono font-semibold text-[#171717] dark:text-[#e8ebf0]">
                          {item.fund_code}
                        </div>
                        <div className="text-[10.5px] font-mono text-[#737373] dark:text-[#7b8696]">
                          {item.date || "-"}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-mono text-[11px] text-[#171717] dark:text-[#e8ebf0]">
                          Adım {item.failed_step_no}: {item.failed_gate}
                        </div>
                        <span className="inline-flex mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono border border-[#b42318]/30 text-[#b42318] dark:text-[#f0706a] bg-[#b42318]/[0.08]">
                          {item.severity}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 max-w-[300px] text-[#404040] dark:text-[#cbd5e1]">
                        {item.reason}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#171717] dark:text-[#e8ebf0]">
                        {formatExactDecimalPrice(item.tefas_price_decimal)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#737373] dark:text-[#7b8696]">
                        {formatExactDecimalPrice(item.existing_db_price_decimal)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#1d4ed8] dark:text-[#5b9cff]">
                        {formatExactDecimalPrice(item.secondary_price_decimal)}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={resolvingId === item.id}
                            onClick={() => setConfirmApproveItem(item)}
                            className="h-7 px-2.5 rounded-md bg-[#16794a] hover:bg-[#11603b] text-white text-[11px] font-medium disabled:opacity-40"
                          >
                            Onayla ve Yayınla
                          </button>
                          <button
                            type="button"
                            disabled={resolvingId === item.id}
                            onClick={() =>
                              void handleResolveQuarantine(item, "REJECT")
                            }
                            className="h-7 px-2.5 rounded-md border border-[#b42318]/30 text-[#b42318] dark:text-[#f0706a] hover:bg-[#b42318]/10 text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-40"
                          >
                            <XCircle className="w-3 h-3" />
                            <span>Reddet</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {activeRun?.started_at && (
            <div className="px-4 py-2 border-t border-black/[0.06] dark:border-white/[0.06] bg-[#fafaf8] dark:bg-[#0b1018] text-[11px] font-mono text-[#737373] dark:text-[#7b8696]">
              Son seçili koşu başlangıcı: {formatAuditDateTimeTR(activeRun.started_at)}
            </div>
          )}
        </section>
      )}

      {/* Onayla ve Yayınla Modalı */}
      {confirmApproveItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
          onClick={() => setConfirmApproveItem(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-black/[0.1] dark:border-white/[0.1] bg-white dark:bg-[#101722] p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-2.5 text-[#c2410c] dark:text-[#fb923c]">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">
                  Karantina Kaydını Onayla ve Yayınla
                </h3>
                <p className="text-xs text-[#525252] dark:text-[#9aa4b2]">
                  <span className="font-mono font-semibold text-[#171717] dark:text-[#e8ebf0]">
                    {confirmApproveItem.fund_code} ({confirmApproveItem.date || "-"})
                  </span>{" "}
                  için{" "}
                  <span className="font-mono font-semibold text-[#171717] dark:text-[#e8ebf0]">
                    {formatExactDecimalPrice(confirmApproveItem.tefas_price_decimal)}
                  </span>{" "}
                  değeri canlı <code className="font-mono">fund_prices</code> ve audit log hattına yazılacak.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmApproveItem(null)}
                className="h-9 px-3.5 rounded-lg border border-black/[0.12] dark:border-white/[0.12] text-xs font-medium text-[#525252] dark:text-[#9aa4b2]"
              >
                İptal
              </button>
              <button
                type="button"
                disabled={resolvingId === confirmApproveItem.id}
                onClick={() =>
                  void handleResolveQuarantine(confirmApproveItem, "APPROVE")
                }
                className="h-9 px-4 rounded-lg bg-[#16794a] hover:bg-[#11603b] text-white text-xs font-medium disabled:opacity-40"
              >
                Evet, Onayla ve Yayınla
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
