"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Eye,
  FilterX,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import type {
  ApplyFixesDryRunResponse,
  ApplyFixesLiveResponse,
  AuditFinding,
  AuditRun,
} from "@/types/auditReports";
import {
  AuditApiError,
  fetchAuditReportDetail,
  fetchAuditRuns,
  postApplyAuditFixes,
} from "@/lib/auditReportsApi";
import {
  formatAuditDateTimeTR,
  formatDecimalExact,
  formatPercentExact,
  formatWindowLabelTR,
  isFindingFixable,
} from "@/lib/auditDecimalFormat";
import {
  ALL_CLASSIFICATIONS,
  ALL_SEVERITIES,
  getClassificationBadgeClass,
  getRunStatusBadge,
  SEVERITY_BADGE_MAP,
} from "@/components/audit/auditBadges";
import AuditEvidenceDrawer from "@/components/audit/AuditEvidenceDrawer";
import AuditFixModal, { type FixModalMode } from "@/components/audit/AuditFixModal";

export default function AuditReportsView() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const urlReportId = searchParams.get("report_id") || "";
  const urlClassification = searchParams.get("classification") || "";
  const urlSeverity = searchParams.get("severity") || "";

  const [runs, setRuns] = useState<AuditRun[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string>(urlReportId);
  const [classification, setClassification] = useState<string>(urlClassification);
  const [severity, setSeverity] = useState<string>(urlSeverity);
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [activeRun, setActiveRun] = useState<AuditRun | null>(null);
  const [findings, setFindings] = useState<AuditFinding[]>([]);

  const [loadingRuns, setLoadingRuns] = useState<boolean>(true);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedCodes, setSelectedCodes] = useState<Set<string>>(new Set());
  const [evidenceFinding, setEvidenceFinding] = useState<AuditFinding | null>(null);

  // Düzeltme modalı state
  const [fixModalOpen, setFixModalOpen] = useState<boolean>(false);
  const [fixModalMode, setFixModalMode] = useState<FixModalMode>("dry_run");
  const [fixLoading, setFixLoading] = useState<boolean>(false);
  const [fixError, setFixError] = useState<string | null>(null);
  const [dryRunData, setDryRunData] = useState<ApplyFixesDryRunResponse | null>(null);
  const [liveResult, setLiveResult] = useState<ApplyFixesLiveResponse | null>(null);

  const syncUrlParams = useCallback(
    (nextReportId: string, nextClass: string, nextSev: string) => {
      const qs = new URLSearchParams();
      if (nextReportId) qs.set("report_id", nextReportId);
      if (nextClass) qs.set("classification", nextClass);
      if (nextSev) qs.set("severity", nextSev);
      const q = qs.toString();
      router.replace(`/admin/audit-reports${q ? `?${q}` : ""}`, { scroll: false });
    },
    [router]
  );

  const loadRuns = useCallback(async () => {
    setLoadingRuns(true);
    setAuthError(null);
    setErrorMsg(null);
    try {
      const data = await fetchAuditRuns({ limit: 50 });
      setRuns(data.items);
      setSelectedReportId((prev) => {
        if (prev && data.items.some((r) => r.report_id === prev)) return prev;
        if (urlReportId && data.items.some((r) => r.report_id === urlReportId)) {
          return urlReportId;
        }
        return data.items[0]?.report_id || "";
      });
    } catch (err) {
      if (err instanceof AuditApiError && err.isAuthError) {
        setAuthError(err.message);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : "Denetim turları yüklenemedi."
        );
      }
      setRuns([]);
      setActiveRun(null);
      setFindings([]);
    } finally {
      setLoadingRuns(false);
    }
  }, [urlReportId]);

  const loadReportDetail = useCallback(
    async (repId: string, cls: string, sev: string) => {
      if (!repId) {
        setActiveRun(null);
        setFindings([]);
        return;
      }
      setLoadingDetail(true);
      setAuthError(null);
      setErrorMsg(null);
      try {
        const detail = await fetchAuditReportDetail(repId, {
          classification: cls || undefined,
          severity: sev || undefined,
        });
        setActiveRun(detail.run);
        setFindings(detail.findings);
        setSelectedCodes(new Set());
      } catch (err) {
        if (err instanceof AuditApiError && err.isAuthError) {
          setAuthError(err.message);
        } else {
          setErrorMsg(
            err instanceof Error ? err.message : "Rapor detayı yüklenemedi."
          );
        }
        setFindings([]);
      } finally {
        setLoadingDetail(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  useEffect(() => {
    if (!selectedReportId || authError) return;
    syncUrlParams(selectedReportId, classification, severity);
    void loadReportDetail(selectedReportId, classification, severity);
  }, [selectedReportId, classification, severity, authError, loadReportDetail, syncUrlParams]);

  const handleRefreshAll = async () => {
    await loadRuns();
    if (selectedReportId) {
      await loadReportDetail(selectedReportId, classification, severity);
    }
  };

  const classCounts = useMemo<Record<string, number>>(() => {
    const fromRun = activeRun?.summary?.classifications;
    if (fromRun && Object.keys(fromRun).length > 0) {
      return fromRun;
    }
    const counts: Record<string, number> = {};
    for (const f of findings) {
      for (const tag of f.classifications || []) {
        counts[tag] = (counts[tag] || 0) + 1;
      }
    }
    return counts;
  }, [activeRun, findings]);

  const filteredFindings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return findings;
    return findings.filter((f) => {
      const codeMatch = f.fund_code.toLowerCase().includes(q);
      const titleMatch = (f.tefas_fund_title || "").toLowerCase().includes(q);
      return codeMatch || titleMatch;
    });
  }, [findings, searchQuery]);

  const fixableRows = useMemo(
    () => filteredFindings.filter((f) => isFindingFixable(f).fixable),
    [filteredFindings]
  );

  const allFixableSelected =
    fixableRows.length > 0 &&
    fixableRows.every((f) => selectedCodes.has(f.fund_code));

  const toggleSelectAllFixable = () => {
    setSelectedCodes((prev) => {
      const next = new Set(prev);
      if (allFixableSelected) {
        for (const f of fixableRows) next.delete(f.fund_code);
      } else {
        for (const f of fixableRows) next.add(f.fund_code);
      }
      return next;
    });
  };

  const toggleRow = (code: string) => {
    setSelectedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const selectedCodeList = useMemo(
    () => Array.from(selectedCodes).sort(),
    [selectedCodes]
  );

  const handleOpenDryRun = async () => {
    if (!selectedReportId || selectedCodeList.length === 0) return;
    setFixModalMode("dry_run");
    setFixModalOpen(true);
    setFixLoading(true);
    setFixError(null);
    setDryRunData(null);
    setLiveResult(null);
    try {
      const res = await postApplyAuditFixes(selectedReportId, {
        funds: selectedCodeList,
        dry_run: true,
      });
      if (res.dry_run) {
        setDryRunData(res);
      }
    } catch (err) {
      if (err instanceof AuditApiError && err.isAuthError) {
        setFixModalOpen(false);
        setAuthError(err.message);
      } else {
        setFixError(err instanceof Error ? err.message : "Dry-run başarısız.");
      }
    } finally {
      setFixLoading(false);
    }
  };

  const handleOpenConfirmDirect = () => {
    if (!selectedReportId || selectedCodeList.length === 0) return;
    setFixError(null);
    setLiveResult(null);
    setFixModalMode("confirm");
    setFixModalOpen(true);
  };

  const handleConfirmExecute = async (reviewedBy: string) => {
    if (!selectedReportId || selectedCodeList.length === 0) return;
    setFixLoading(true);
    setFixError(null);
    try {
      const res = await postApplyAuditFixes(selectedReportId, {
        funds: selectedCodeList,
        dry_run: false,
        reviewed_by: reviewedBy,
      });
      if (!res.dry_run) {
        setLiveResult(res);
        setFixModalMode("result");
      }
    } catch (err) {
      if (err instanceof AuditApiError && err.isAuthError) {
        setFixModalOpen(false);
        setAuthError(err.message);
      } else {
        setFixError(
          err instanceof Error ? err.message : "Düzeltme işlemi başarısız."
        );
      }
    } finally {
      setFixLoading(false);
    }
  };

  const handleCloseFixModal = () => {
    const shouldReload = fixModalMode === "result" && liveResult !== null;
    setFixModalOpen(false);
    if (shouldReload) {
      void handleRefreshAll();
    }
  };

  const showRunWarningBanner =
    activeRun &&
    (activeRun.status === "ABORTED_SOURCE_UNAVAILABLE" ||
      activeRun.status === "PAUSED_CIRCUIT_BREAKER");

  return (
    <div className="space-y-5 pb-24">
      {/* Üst Başlık */}
      <div className="p-5 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 font-medium text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Admin Paneline Dön</span>
            </Link>
            <span className="text-black/20 dark:text-white/20">·</span>
            <Link
              href="/admin/pipeline"
              className="inline-flex items-center gap-1 font-medium text-[#1d4ed8] dark:text-[#5b9cff] hover:underline"
            >
              <span>Veri Hattı &amp; Canlı Doğrulama</span>
            </Link>
          </div>
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.6} />
            <h1 className="text-xl font-semibold tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0]">
              TEFAS Denetim Raporları
            </h1>
          </div>
          <p className="text-xs text-[#525252] dark:text-[#9aa4b2]">
            Bağımsız 3 noktalı doğrulama (TEFAS · DB · API), kesin Decimal(6) karşılaştırma ve onaylı düzeltme merkezi.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleRefreshAll()}
          disabled={loadingRuns || loadingDetail}
          className="h-9 px-3.5 rounded-lg border border-black/[0.12] dark:border-white/[0.12] bg-[#f6f6f3] dark:bg-[#0b1018] hover:bg-black/[0.05] dark:hover:bg-white/[0.06] text-xs font-medium text-[#171717] dark:text-[#e8ebf0] inline-flex items-center gap-1.5 self-start shrink-0 disabled:opacity-50 transition-colors"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loadingRuns || loadingDetail ? "animate-spin" : ""}`}
          />
          <span>Yenile</span>
        </button>
      </div>

      {/* 401/403 Yetki Hatası */}
      {authError && (
        <div className="p-6 rounded-xl border border-[#b42318]/30 bg-[#b42318]/[0.06] space-y-3">
          <div className="flex items-start gap-2.5 text-[#b42318] dark:text-[#f0706a]">
            <Lock className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-sm font-semibold">Yönetici Yetkisi Gerekli</h2>
              <p className="text-xs">{authError}</p>
            </div>
          </div>
          <Link
            href="/admin/login"
            className="inline-flex items-center h-9 px-4 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-medium transition-colors"
          >
            Admin Girişine Git
          </Link>
        </div>
      )}

      {/* Genel Ağ/API Hatası */}
      {!authError && errorMsg && (
        <div className="p-4 rounded-xl border border-[#b42318]/30 bg-[#b42318]/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2 text-xs text-[#b42318] dark:text-[#f0706a]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => void handleRefreshAll()}
            className="h-8 px-3 rounded-lg border border-[#b42318]/30 text-xs font-medium text-[#b42318] dark:text-[#f0706a] hover:bg-[#b42318]/10 self-start shrink-0"
          >
            Tekrar Dene
          </button>
        </div>
      )}

      {/* Tur Seçici (Run Listesi) */}
      {!authError && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-[#525252] dark:text-[#9aa4b2]">
              Geçmiş Denetim Turları ({runs.length})
            </h2>
          </div>

          {loadingRuns ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] animate-pulse"
                />
              ))}
            </div>
          ) : runs.length === 0 && !errorMsg ? (
            <div className="p-8 rounded-xl border border-dashed border-black/[0.15] dark:border-white/[0.15] bg-white dark:bg-[#101722] text-center space-y-2">
              <p className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                Henüz kayıtlı denetim raporu bulunmuyor.
              </p>
              <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                İlk raporu üretmek için backend üzerinde TEFAS Audit Agent çalıştırın:
              </p>
              <code className="inline-block px-3 py-1.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] text-[11px] font-mono text-[#171717] dark:text-[#cbd5e1]">
                python tefas_audit_agent.py --window afternoon --api-base-url http://127.0.0.1:8000
              </code>
            </div>
          ) : (
            <div className="flex gap-3 overflow-x-auto pb-2" data-lenis-prevent>
              {runs.map((run) => {
                const isActive = run.report_id === selectedReportId;
                const badge = getRunStatusBadge(run.status);
                return (
                  <button
                    key={run.report_id}
                    type="button"
                    onClick={() => setSelectedReportId(run.report_id)}
                    className={`min-w-[290px] max-w-[340px] shrink-0 text-left p-3.5 rounded-xl border transition-colors space-y-2 ${
                      isActive
                        ? "bg-[#1d4ed8]/[0.06] dark:bg-[#5b9cff]/[0.12] border-[#1d4ed8] dark:border-[#5b9cff]"
                        : "bg-white dark:bg-[#101722] border-black/[0.08] dark:border-white/[0.08] hover:border-black/[0.2] dark:hover:border-white/[0.2]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-semibold text-[#171717] dark:text-[#e8ebf0] truncate">
                        {run.report_id}
                      </span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-black/[0.05] dark:bg-white/[0.07] text-[#525252] dark:text-[#9aa4b2] shrink-0">
                        {formatWindowLabelTR(run.window_label)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono border ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[#737373] dark:text-[#7b8696]">
                        {run.processed_funds}/{run.total_funds} fon
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                      <span className="text-[#16794a] dark:text-[#4cc38a]">
                        OK {run.ok_count}
                      </span>
                      <span className="text-[#525252] dark:text-[#9aa4b2]">
                        Sorun {run.issue_count}
                      </span>
                      <span className="text-[#b42318] dark:text-[#f0706a]">
                        C:{run.critical_count}
                      </span>
                      <span className="text-[#c2410c] dark:text-[#fb923c]">
                        H:{run.high_count}
                      </span>
                    </div>

                    <div className="text-[10.5px] font-mono text-[#737373] dark:text-[#7b8696]">
                      {formatAuditDateTimeTR(run.started_at)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Uyarı Banner (ABORTED / PAUSED) + Canary Summary */}
      {!authError && showRunWarningBanner && activeRun && (
        <div className="p-4 rounded-xl border border-[#b42318]/35 bg-[#b42318]/[0.07] dark:bg-[#f0706a]/10 space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#b42318] dark:text-[#f0706a]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {activeRun.status === "ABORTED_SOURCE_UNAVAILABLE"
                ? "Denetim Kanarya Kontrolünde Durduruldu (ABORTED_SOURCE_UNAVAILABLE)"
                : "Denetim Devre Kesiciyle Duraklatıldı (PAUSED_CIRCUIT_BREAKER)"}
            </span>
          </div>
          {activeRun.canary_summary && (
            <p className="text-xs font-mono text-[#7a271a] dark:text-[#fecaca]">
              Kanarya: status={activeRun.canary_summary.status ?? "-"} · ok=
              {activeRun.canary_summary.ok_count ?? 0}/
              {activeRun.canary_summary.total ?? 0} · blocked=
              {activeRun.canary_summary.blocked_count ?? 0}
            </p>
          )}
        </div>
      )}

      {/* KPI Kartları */}
      {!authError && activeRun && (
        <section className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
          {[
            {
              label: "Taranan / Toplam",
              value: `${activeRun.processed_funds} / ${activeRun.total_funds}`,
              cls: "text-[#171717] dark:text-[#e8ebf0]",
            },
            {
              label: "Uyumlu (OK)",
              value: String(activeRun.ok_count),
              cls: "text-[#16794a] dark:text-[#4cc38a]",
            },
            {
              label: "Sorunlu",
              value: String(activeRun.issue_count),
              cls: "text-[#171717] dark:text-[#e8ebf0]",
            },
            {
              label: "CRITICAL",
              value: String(activeRun.critical_count),
              cls: "text-[#b42318] dark:text-[#f0706a]",
            },
            {
              label: "HIGH",
              value: String(activeRun.high_count),
              cls: "text-[#c2410c] dark:text-[#fb923c]",
            },
            {
              label: "FALLBACK_SOURCE",
              value: String(classCounts.FALLBACK_SOURCE || 0),
              cls: "text-[#b42318] dark:text-[#f0706a]",
              highlight: "border-[#b42318]/35 bg-[#b42318]/[0.04]",
            },
            {
              label: "STALE_DATE",
              value: String(classCounts.STALE_DATE || 0),
              cls: "text-[#c2410c] dark:text-[#fb923c]",
              highlight: "border-[#c2410c]/30 bg-[#c2410c]/[0.04]",
            },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className={`p-3.5 rounded-xl border ${
                kpi.highlight ||
                "border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722]"
              } space-y-1`}
            >
              <div className="text-[11px] font-medium text-[#737373] dark:text-[#7b8696] truncate">
                {kpi.label}
              </div>
              <div
                className={`text-xl font-mono tabular-nums font-semibold ${kpi.cls}`}
              >
                {kpi.value}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Filtreleme Çubuğu */}
      {!authError && activeRun && (
        <section className="p-4 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] space-y-3.5">
          {/* Hızlı Sınıf Chip'leri */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setClassification("")}
              className={`h-7 px-2.5 rounded-full text-[11px] font-medium border transition-colors ${
                classification === ""
                  ? "bg-[#171717] text-white border-[#171717] dark:bg-[#e8ebf0] dark:text-[#0b1018] dark:border-[#e8ebf0]"
                  : "bg-[#f6f6f3] dark:bg-[#0b1018] text-[#525252] dark:text-[#9aa4b2] border-black/[0.1] dark:border-white/[0.1] hover:border-black/[0.25]"
              }`}
            >
              Tümü
            </button>
            {ALL_CLASSIFICATIONS.map((tag) => {
              const active = classification === tag;
              const cnt = classCounts[tag] || 0;
              const isFallback = tag === "FALLBACK_SOURCE";
              const isStale = tag === "STALE_DATE";
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setClassification(active ? "" : tag)}
                  className={`h-7 px-2.5 rounded-full text-[11px] font-mono border inline-flex items-center gap-1.5 transition-colors ${
                    active
                      ? isFallback
                        ? "bg-[#b42318] text-white border-[#b42318]"
                        : isStale
                        ? "bg-[#c2410c] text-white border-[#c2410c]"
                        : "bg-[#1d4ed8] text-white border-[#1d4ed8]"
                      : isFallback
                      ? "bg-[#b42318]/[0.08] text-[#b42318] border-[#b42318]/40 dark:text-[#f0706a] dark:border-[#f0706a]/40 font-semibold"
                      : isStale
                      ? "bg-[#c2410c]/[0.08] text-[#c2410c] border-[#c2410c]/35 dark:text-[#fb923c] dark:border-[#fb923c]/35 font-semibold"
                      : "bg-[#f6f6f3] dark:bg-[#0b1018] text-[#525252] dark:text-[#9aa4b2] border-black/[0.1] dark:border-white/[0.1] hover:border-black/[0.25]"
                  }`}
                >
                  <span>{tag}</span>
                  <span
                    className={`px-1 rounded text-[10px] tabular-nums ${
                      active ? "bg-white/20" : "bg-black/[0.06] dark:bg-white/[0.08]"
                    }`}
                  >
                    {cnt}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Önem Filtresi + Arama + Temizle */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[#737373] dark:text-[#7b8696] mr-1">
                Önem:
              </span>
              <button
                type="button"
                onClick={() => setSeverity("")}
                className={`h-7 px-2.5 rounded-md text-[11px] font-medium border ${
                  severity === ""
                    ? "bg-[#171717] text-white border-[#171717] dark:bg-[#e8ebf0] dark:text-[#0b1018]"
                    : "bg-transparent text-[#525252] dark:text-[#9aa4b2] border-black/[0.1] dark:border-white/[0.1]"
                }`}
              >
                Tümü
              </button>
              {ALL_SEVERITIES.map((sev) => {
                const active = severity === sev;
                return (
                  <button
                    key={sev}
                    type="button"
                    onClick={() => setSeverity(active ? "" : sev)}
                    className={`h-7 px-2.5 rounded-md text-[11px] font-mono border transition-colors ${
                      active
                        ? SEVERITY_BADGE_MAP[sev] + " ring-1 ring-current"
                        : "bg-transparent text-[#525252] dark:text-[#9aa4b2] border-black/[0.1] dark:border-white/[0.1] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                    }`}
                  >
                    {sev}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#737373] absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Fon kodu veya unvan ara..."
                  className="w-full h-8 pl-8 pr-3 rounded-lg border border-black/[0.12] dark:border-white/[0.12] bg-[#f6f6f3] dark:bg-[#0b1018] text-xs text-[#171717] dark:text-[#e8ebf0] focus:outline-none focus:border-[#1d4ed8] dark:focus:border-[#5b9cff]"
                />
              </div>
              {(classification || severity || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setClassification("");
                    setSeverity("");
                    setSearchQuery("");
                  }}
                  className="h-8 px-2.5 rounded-lg border border-black/[0.12] dark:border-white/[0.12] text-xs font-medium text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0] inline-flex items-center gap-1 shrink-0"
                >
                  <FilterX className="w-3.5 h-3.5" />
                  <span>Filtreleri Temizle</span>
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Bulgular Tablosu (3 Noktalı Kıyas) */}
      {!authError && activeRun && (
        <section className="rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] overflow-hidden">
          <div className="overflow-x-auto" data-lenis-prevent>
            <table className="w-full text-xs">
              <thead className="bg-[#f6f6f3] dark:bg-[#0b1018] border-b border-black/[0.08] dark:border-white/[0.08] text-[#525252] dark:text-[#9aa4b2]">
                <tr>
                  <th className="w-10 px-3 py-3 text-center">
                    <input
                      type="checkbox"
                      checked={allFixableSelected}
                      disabled={fixableRows.length === 0}
                      onChange={toggleSelectAllFixable}
                      aria-label="Düzeltilebilir tüm fonları seç"
                      className="rounded border-black/20 dark:border-white/20"
                    />
                  </th>
                  <th className="px-3 py-3 text-left font-medium">Fon</th>
                  <th className="px-3 py-3 text-left font-medium">Önem</th>
                  <th className="px-3 py-3 text-left font-medium">Etiketler</th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                    TEFAS (Tarih)
                  </th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                    DB (Tarih)
                  </th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                    API (Tarih)
                  </th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                    Abs Fark (TL)
                  </th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                    Yüzde Fark (%)
                  </th>
                  <th className="px-3 py-3 text-center font-medium">Kanıt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                {loadingDetail ? (
                  [0, 1, 2, 3, 4].map((rowIdx) => (
                    <tr key={rowIdx}>
                      <td colSpan={10} className="px-3 py-3">
                        <div className="h-5 rounded bg-black/[0.05] dark:bg-white/[0.06] animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : filteredFindings.length === 0 ? (
                  <tr>
                    <td
                      colSpan={10}
                      className="px-4 py-10 text-center text-xs text-[#737373] dark:text-[#7b8696]"
                    >
                      Seçili filtrelerle eşleşen fon bulgusu bulunamadı.
                    </td>
                  </tr>
                ) : (
                  filteredFindings.map((finding) => {
                    const fixInfo = isFindingFixable(finding);
                    const checked = selectedCodes.has(finding.fund_code);
                    const pctDisplay = formatPercentExact(
                      finding.pct_diff_percent,
                      finding.pct_diff,
                      Boolean(finding.abs_diff)
                    );
                    return (
                      <tr
                        key={finding.fund_code}
                        onClick={() => setEvidenceFinding(finding)}
                        className={`cursor-pointer transition-colors ${
                          checked
                            ? "bg-[#1d4ed8]/[0.05] dark:bg-[#5b9cff]/[0.08]"
                            : "hover:bg-[#fafaf8] dark:hover:bg-[#141c29]"
                        }`}
                      >
                        <td
                          className="px-3 py-2.5 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!fixInfo.fixable}
                            title={
                              fixInfo.fixable
                                ? `${finding.fund_code} düzeltme için seç`
                                : fixInfo.reason
                            }
                            onChange={() => toggleRow(finding.fund_code)}
                            aria-label={`${finding.fund_code} seç`}
                            className="rounded border-black/20 dark:border-white/20 disabled:opacity-35 disabled:cursor-not-allowed"
                          />
                        </td>
                        <td className="px-3 py-2.5 max-w-[210px]">
                          <div className="font-mono font-semibold text-[#171717] dark:text-[#e8ebf0]">
                            {finding.fund_code}
                          </div>
                          {finding.tefas_fund_title && (
                            <div
                              title={finding.tefas_fund_title}
                              className="text-[11px] text-[#737373] dark:text-[#7b8696] truncate"
                            >
                              {finding.tefas_fund_title}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-mono border ${
                              SEVERITY_BADGE_MAP[finding.severity]
                            }`}
                          >
                            {finding.severity}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1 max-w-[260px]">
                            {finding.classifications.map((tag) => (
                              <span
                                key={tag}
                                className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono border whitespace-nowrap ${getClassificationBadgeClass(
                                  tag
                                )}`}
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-[#171717] dark:text-[#e8ebf0]">
                            {formatDecimalExact(finding.tefas_price)}
                          </div>
                          <div className="text-[10.5px] text-[#737373] dark:text-[#7b8696]">
                            {finding.tefas_date || "-"}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <div
                            className={
                              finding.db_price
                                ? "text-[#171717] dark:text-[#e8ebf0]"
                                : "text-[#b42318] dark:text-[#f0706a]"
                            }
                          >
                            {finding.db_price
                              ? formatDecimalExact(finding.db_price)
                              : "Kayıt yok"}
                          </div>
                          <div className="text-[10.5px] text-[#737373] dark:text-[#7b8696]">
                            {finding.db_date || "-"}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <div
                            className={
                              finding.api_price
                                ? "text-[#171717] dark:text-[#e8ebf0]"
                                : "text-[#737373] dark:text-[#7b8696]"
                            }
                          >
                            {finding.api_price
                              ? formatDecimalExact(finding.api_price)
                              : "404 / Yok"}
                          </div>
                          <div className="text-[10.5px] text-[#737373] dark:text-[#7b8696]">
                            {finding.api_date || "-"}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#171717] dark:text-[#e8ebf0]">
                          {finding.abs_diff
                            ? formatDecimalExact(finding.abs_diff)
                            : "-"}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#171717] dark:text-[#e8ebf0]">
                          {pctDisplay}
                        </td>
                        <td
                          className="px-3 py-2.5 text-center whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => setEvidenceFinding(finding)}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-black/[0.1] dark:border-white/[0.1] text-[11px] font-medium text-[#171717] dark:text-[#e8ebf0] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                          >
                            <Eye className="w-3 h-3" />
                            <span>İncele</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {!loadingDetail && filteredFindings.length > 0 && (
            <div className="px-4 py-2.5 border-t border-black/[0.06] dark:border-white/[0.06] bg-[#fafaf8] dark:bg-[#0b1018] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#737373] dark:text-[#7b8696]">
              <span>
                Gösterilen: <strong className="font-mono">{filteredFindings.length}</strong> fon ·
                Düzeltilebilir: <strong className="font-mono">{fixableRows.length}</strong> fon
              </span>
              <span>
                SOURCE_BLOCKED ve NOT_PUBLISHED_YET satırları güvenlik nedeniyle toplu düzeltmeye seçilemez.
              </span>
            </div>
          )}
        </section>
      )}

      {/* Sabit Alt İşlem Çubuğu */}
      {selectedCodes.size > 0 && (
        <div className="fixed bottom-4 left-4 right-4 z-40 flex justify-center pointer-events-none">
          <div className="pointer-events-auto w-full max-w-3xl px-4 py-3 rounded-xl border border-black/[0.12] dark:border-white/[0.15] bg-white/95 dark:bg-[#101722]/95 backdrop-blur-md shadow-xl flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <span className="inline-flex items-center justify-center h-6 min-w-[24px] px-1.5 rounded-full bg-[#1d4ed8] text-white font-mono tabular-nums font-semibold">
                {selectedCodes.size}
              </span>
              <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                {selectedCodes.size} fon seçildi
              </span>
              <button
                type="button"
                onClick={() => setSelectedCodes(new Set())}
                className="text-[#737373] hover:text-[#171717] dark:text-[#7b8696] dark:hover:text-[#e8ebf0] underline underline-offset-2"
              >
                Seçimi temizle
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleOpenDryRun()}
                className="h-9 px-3.5 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Önizle (Dry-Run)</span>
              </button>
              <button
                type="button"
                onClick={handleOpenConfirmDirect}
                className="h-9 px-3.5 rounded-lg border border-[#c2410c]/40 bg-[#c2410c]/[0.08] hover:bg-[#c2410c]/[0.15] text-[#c2410c] dark:text-[#fb923c] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>Seçili Fonları Düzelt</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ham Kanıt Drawer */}
      <AuditEvidenceDrawer
        finding={evidenceFinding}
        onClose={() => setEvidenceFinding(null)}
      />

      {/* Dry-Run & Onaylı Düzeltme Modalı */}
      <AuditFixModal
        open={fixModalOpen}
        mode={fixModalMode}
        selectedCodes={selectedCodeList}
        dryRunData={dryRunData}
        liveResult={liveResult}
        loading={fixLoading}
        error={fixError}
        onClose={handleCloseFixModal}
        onProceedToConfirm={() => setFixModalMode("confirm")}
        onConfirmExecute={(by) => void handleConfirmExecute(by)}
      />
    </div>
  );
}
