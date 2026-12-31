"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Database,
  HardDrive,
  Loader2,
  Power,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Table2,
  XCircle,
} from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import {
  AdminControlApiError,
  fetchSchedulerStatus,
  fetchSystemHealth,
  toggleScheduler,
  type SchedulerStatusResponse,
  type SystemHealthResponse,
} from "@/lib/adminControlApi";
import { formatAuditDateTimeTR } from "@/lib/auditDecimalFormat";

const REQUIRED_INDEXES = [
  "idx_fund_prices_code_date_desc",
  "idx_fund_prices_date_desc",
  "idx_pipeline_steps_run_round_step",
  "idx_quarantine_res_run",
  "idx_audit_findings_rep_sev",
];

function formatCountdown(targetIso: string | null | undefined, nowMs: number): string {
  if (!targetIso) return "Planlanmadı";
  const targetMs = Date.parse(targetIso);
  if (Number.isNaN(targetMs)) return "-";
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  if (diffSec === 0) return "Tetikleniyor...";
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  const seconds = diffSec % 60;
  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return days > 0 ? `${days}g ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`;
}

export default function SystemHealthDashboard() {
  const [health, setHealth] = useState<SystemHealthResponse | null>(null);
  const [scheduler, setScheduler] = useState<SchedulerStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const loadAll = useCallback(async () => {
    setLoading(true);
    setAuthError(null);
    setErrorMsg(null);
    const [healthRes, schedRes] = await Promise.allSettled([
      fetchSystemHealth(),
      fetchSchedulerStatus(),
    ]);

    let nextAuthError: string | null = null;
    const errors: string[] = [];

    if (healthRes.status === "fulfilled") {
      setHealth(healthRes.value);
    } else {
      const err = healthRes.reason;
      if (err instanceof AdminControlApiError && err.isAuthError) {
        nextAuthError = err.message;
      } else {
        errors.push(
          err instanceof Error
            ? `Sistem sağlığı: ${err.message}`
            : "Sistem sağlığı alınamadı."
        );
      }
    }

    if (schedRes.status === "fulfilled") {
      setScheduler(schedRes.value);
    } else {
      const err = schedRes.reason;
      if (err instanceof AdminControlApiError && err.isAuthError) {
        nextAuthError = nextAuthError || err.message;
      } else {
        errors.push(
          err instanceof Error
            ? `Zamanlayıcı durumu: ${err.message}`
            : "Zamanlayıcı durumu alınamadı."
        );
      }
    }

    if (nextAuthError) {
      setAuthError(nextAuthError);
    } else if (errors.length > 0) {
      setErrorMsg(errors.join(" · "));
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleToggleScheduler = async () => {
    if (!scheduler) return;
    setToggling(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const nextState = !scheduler.enabled;
      const updated = await toggleScheduler(nextState);
      setScheduler(updated);
      setNoticeMsg(
        updated.enabled
          ? "Otomatik hafta içi zamanlayıcı etkinleştirildi."
          : "Otomatik hafta içi zamanlayıcı duraklatıldı."
      );
    } catch (err) {
      if (err instanceof AdminControlApiError && err.isAuthError) {
        setAuthError(err.message);
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Zamanlayıcı durumu güncellenemedi."
        );
      }
    } finally {
      setToggling(false);
    }
  };

  const indexList = useMemo(() => {
    const map = health?.indexes || {};
    const keys = Array.from(new Set([...REQUIRED_INDEXES, ...Object.keys(map)]));
    return keys.map((name) => ({ name, ok: Boolean(map[name]) }));
  }, [health]);

  const tableEntries = useMemo(() => {
    return Object.entries(health?.tables || {}).sort(([a], [b]) =>
      a.localeCompare(b)
    );
  }, [health]);

  const isHealthy = health?.status === "HEALTHY";
  const allIndexesOk =
    indexList.length > 0 && indexList.every((item) => item.ok);
  const windowsText =
    scheduler?.windows && scheduler.windows.length > 0
      ? scheduler.windows.join(" / ")
      : "11:15 / 14:15 / 16:45";

  return (
    <AdminShell
      title="Sistem Sağlığı & Zamanlayıcı"
      subtitle="Veritabanı bütünlüğü, bileşik indeksler, karantina özeti ve hafta içi otomatik 14 adımlı veri hattı."
      authError={authError}
      openQuarantineCount={health?.open_quarantine_count}
      actions={
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="h-8 px-3 rounded-lg border border-black/[0.12] dark:border-white/[0.12] bg-white dark:bg-[#101722] text-xs font-medium text-[#171717] dark:text-[#e8ebf0] inline-flex items-center gap-1.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.05] disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Yenile</span>
        </button>
      }
    >
      <div className="space-y-5">
        {errorMsg && (
          <div className="p-3.5 rounded-xl border border-[#b42318]/30 bg-[#b42318]/[0.06] text-xs text-[#b42318] dark:text-[#f0706a] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {noticeMsg && (
          <div className="p-3.5 rounded-xl border border-[#16794a]/30 bg-[#16794a]/[0.06] text-xs text-[#16794a] dark:text-[#4cc38a] flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{noticeMsg}</span>
          </div>
        )}

        {/* Üst KPI Özeti */}
        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] space-y-2.5">
            <div className="flex items-center justify-between text-xs text-[#525252] dark:text-[#9aa4b2]">
              <span className="font-medium">Sistem Durumu</span>
              <Database className="w-4 h-4 text-[#737373]" strokeWidth={1.6} />
            </div>
            {loading && !health ? (
              <div className="h-7 w-28 rounded bg-black/[0.06] dark:bg-white/[0.08] animate-pulse" />
            ) : (
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono font-semibold border ${
                    isHealthy
                      ? "bg-[#16794a]/10 text-[#16794a] border-[#16794a]/25 dark:bg-[#4cc38a]/12 dark:text-[#4cc38a] dark:border-[#4cc38a]/25"
                      : "bg-[#c2410c]/10 text-[#c2410c] border-[#c2410c]/30 dark:bg-[#fb923c]/15 dark:text-[#fb923c] dark:border-[#fb923c]/30"
                  }`}
                >
                  {isHealthy ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  )}
                  {health?.status || "BİLİNMİYOR"}
                </span>
              </div>
            )}
            <div className="text-[11px] font-mono text-[#737373] dark:text-[#7b8696]">
              Motor: {health?.db_engine?.toUpperCase() || "-"} · Mod:{" "}
              {health?.backend_mode || health?.wal_mode?.toUpperCase() || "-"}
            </div>
          </div>

          <div className="p-4 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] space-y-2.5">
            <div className="flex items-center justify-between text-xs text-[#525252] dark:text-[#9aa4b2]">
              <span className="font-medium">Doğrulanmış Fonlar</span>
              <ShieldCheck className="w-4 h-4 text-[#16794a] dark:text-[#4cc38a]" strokeWidth={1.6} />
            </div>
            <div className="text-2xl font-mono tabular-nums font-semibold text-[#171717] dark:text-[#e8ebf0]">
              {loading && !health ? "-" : health?.verified_funds_count ?? 0}
            </div>
            <div className="text-[11px] text-[#737373] dark:text-[#7b8696]">
              Sentetik kaynaksız gerçek TEFAS kayıtları
            </div>
          </div>

          <div className="p-4 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] space-y-2.5">
            <div className="flex items-center justify-between text-xs text-[#525252] dark:text-[#9aa4b2]">
              <span className="font-medium">Son Başarılı Koşu</span>
              <Activity className="w-4 h-4 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.6} />
            </div>
            <div className="text-sm font-mono tabular-nums font-semibold text-[#171717] dark:text-[#e8ebf0]">
              {health?.last_successful_pipeline_at
                ? formatAuditDateTimeTR(health.last_successful_pipeline_at)
                : "Henüz yok"}
            </div>
            <Link
              href="/admin/pipeline"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1d4ed8] dark:text-[#5b9cff] hover:underline"
            >
              <span>14 Adımlı Kontrol Odasına Git</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          <div className="p-4 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] space-y-2.5">
            <div className="flex items-center justify-between text-xs text-[#525252] dark:text-[#9aa4b2]">
              <span className="font-medium">Açık Karantina</span>
              <ShieldAlert
                className={`w-4 h-4 ${
                  (health?.open_quarantine_count ?? 0) > 0
                    ? "text-[#c2410c] dark:text-[#fb923c]"
                    : "text-[#737373]"
                }`}
                strokeWidth={1.6}
              />
            </div>
            <div
              className={`text-2xl font-mono tabular-nums font-semibold ${
                (health?.open_quarantine_count ?? 0) > 0
                  ? "text-[#c2410c] dark:text-[#fb923c]"
                  : "text-[#171717] dark:text-[#e8ebf0]"
              }`}
            >
              {loading && !health ? "-" : health?.open_quarantine_count ?? 0}
            </div>
            <Link
              href="/admin/quarantine"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#c2410c] dark:text-[#fb923c] hover:underline"
            >
              <span>Karantina Kutusunu Aç</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
        </section>

        {/* Hafta İçi Otomatik Zamanlayıcı Kartı */}
        <section className="rounded-2xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] overflow-hidden">
          <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-black/[0.06] dark:border-white/[0.06]">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#1d4ed8]/10 text-[#1d4ed8] dark:bg-[#5b9cff]/15 dark:text-[#5b9cff] flex items-center justify-center shrink-0">
                <CalendarClock className="w-5 h-5" strokeWidth={1.6} />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-[#171717] dark:text-[#e8ebf0]">
                    Hafta İçi Otomatik Zamanlayıcı (Pazartesi–Cuma)
                  </h2>
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-mono border ${
                      scheduler?.enabled
                        ? "bg-[#16794a]/10 text-[#16794a] border-[#16794a]/25 dark:bg-[#4cc38a]/12 dark:text-[#4cc38a] dark:border-[#4cc38a]/25"
                        : "bg-black/[0.05] text-[#525252] border-black/[0.1] dark:bg-white/[0.06] dark:text-[#9aa4b2] dark:border-white/[0.1]"
                    }`}
                  >
                    {scheduler?.enabled ? "AÇIK" : "KAPALI"}
                  </span>
                </div>
                <p className="text-xs text-[#525252] dark:text-[#9aa4b2]">
                  Pencereler:{" "}
                  <span className="font-mono font-semibold text-[#171717] dark:text-[#e8ebf0]">
                    {windowsText}
                  </span>{" "}
                  ({scheduler?.timezone || "Europe/Istanbul"}) · Aktif koşu varsa çakışma korumasıyla otomatik atlar.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleToggleScheduler()}
              disabled={toggling || !scheduler}
              className={`h-9 px-4 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors shrink-0 disabled:opacity-50 ${
                scheduler?.enabled
                  ? "border border-[#b42318]/35 bg-[#b42318]/[0.06] text-[#b42318] dark:text-[#f0706a] hover:bg-[#b42318]/[0.12]"
                  : "bg-[#16794a] hover:bg-[#11603b] text-white"
              }`}
            >
              {toggling ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Power className="w-3.5 h-3.5" />
              )}
              <span>{scheduler?.enabled ? "Zamanlayıcıyı Kapat" : "Zamanlayıcıyı Aç"}</span>
            </button>
          </div>

          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="p-3.5 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] space-y-1">
              <div className="text-[11px] text-[#737373] dark:text-[#7b8696]">
                Sonraki Çalışmaya Geri Sayım
              </div>
              <div className="text-xl font-mono tabular-nums font-semibold text-[#1d4ed8] dark:text-[#5b9cff]">
                {scheduler?.enabled
                  ? formatCountdown(scheduler.next_run_at, nowMs)
                  : "Duraklatıldı"}
              </div>
              <div className="text-[10.5px] font-mono text-[#737373] dark:text-[#7b8696]">
                {scheduler?.next_run_at
                  ? formatAuditDateTimeTR(scheduler.next_run_at)
                  : "-"}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] space-y-1">
              <div className="text-[11px] text-[#737373] dark:text-[#7b8696]">
                Son Tetiklenen Koşu
              </div>
              <div className="text-xs font-mono font-semibold text-[#171717] dark:text-[#e8ebf0] truncate">
                {scheduler?.last_run_id || "Henüz yok"}
              </div>
              <div className="text-[10.5px] font-mono text-[#737373] dark:text-[#7b8696]">
                {scheduler?.last_run_at
                  ? formatAuditDateTimeTR(scheduler.last_run_at)
                  : "-"}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] space-y-1">
              <div className="text-[11px] text-[#737373] dark:text-[#7b8696]">
                Son Durum / Pencere
              </div>
              <div className="text-xs font-mono font-semibold text-[#171717] dark:text-[#e8ebf0]">
                {scheduler?.last_status || "BEKLEMEDE"}
              </div>
              <div className="text-[10.5px] font-mono text-[#737373] dark:text-[#7b8696]">
                Pencere: {scheduler?.last_triggered_window || "-"} · Tetikleyici:{" "}
                {scheduler?.dispatcher || (scheduler?.running ? "AKTİF" : "PASİF")}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] space-y-1">
              <div className="text-[11px] text-[#737373] dark:text-[#7b8696]">
                Atlama Nedeni (Varsa)
              </div>
              <div className="text-xs text-[#404040] dark:text-[#cbd5e1] leading-snug">
                {scheduler?.last_skip_reason || "Kayıtlı atlama nedeni yok."}
              </div>
            </div>
          </div>
        </section>

        {/* İndeks Kontrol Listesi + Takip Edilen Tablolar */}
        <section className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* 5 Bileşik İndeks */}
          <div className="rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] overflow-hidden">
            <div className="px-4 py-3 border-b border-black/[0.06] dark:border-white/[0.06] bg-[#fafaf8] dark:bg-[#0b1018] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#171717] dark:text-[#e8ebf0]">
                <HardDrive className="w-4 h-4 text-[#1d4ed8] dark:text-[#5b9cff]" />
                <span>Bileşik İndeks Kontrol Listesi ({indexList.length})</span>
              </div>
              <span
                className={`text-[10.5px] font-mono px-2 py-0.5 rounded border ${
                  allIndexesOk
                    ? "bg-[#16794a]/10 text-[#16794a] border-[#16794a]/25 dark:text-[#4cc38a]"
                    : "bg-[#c2410c]/10 text-[#c2410c] border-[#c2410c]/30 dark:text-[#fb923c]"
                }`}
              >
                {allIndexesOk ? "TÜMÜ AKTİF" : "KONTROL GEREKLİ"}
              </span>
            </div>
            <ul className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
              {indexList.map((idx) => (
                <li
                  key={idx.name}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <code className="font-mono text-[11.5px] text-[#171717] dark:text-[#cbd5e1] truncate">
                    {idx.name}
                  </code>
                  {idx.ok ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#16794a] dark:text-[#4cc38a] shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      VAR
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#b42318] dark:text-[#f0706a] shrink-0">
                      <XCircle className="w-3.5 h-3.5" />
                      EKSİK
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {/* Takip Edilen Tablolar & Satır Sayıları */}
          <div className="rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] overflow-hidden">
            <div className="px-4 py-3 border-b border-black/[0.06] dark:border-white/[0.06] bg-[#fafaf8] dark:bg-[#0b1018] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#171717] dark:text-[#e8ebf0]">
                <Table2 className="w-4 h-4 text-[#1d4ed8] dark:text-[#5b9cff]" />
                <span>Takip Edilen Tablolar ({tableEntries.length})</span>
              </div>
              {health?.checked_at && (
                <span className="text-[10.5px] font-mono text-[#737373] dark:text-[#7b8696]">
                  {formatAuditDateTimeTR(health.checked_at)}
                </span>
              )}
            </div>
            <div className="overflow-x-auto max-h-[340px]" data-lenis-prevent>
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-[#f6f6f3] dark:bg-[#0b1018] border-b border-black/[0.06] dark:border-white/[0.06] text-[#525252] dark:text-[#9aa4b2]">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">Tablo</th>
                    <th className="px-4 py-2 text-center font-medium">Durum</th>
                    <th className="px-4 py-2 text-right font-medium">Satır</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.05]">
                  {tableEntries.length === 0 ? (
                    <tr>
                      <td
                        colSpan={3}
                        className="px-4 py-8 text-center text-[#737373] dark:text-[#7b8696]"
                      >
                        {loading ? "Yükleniyor..." : "Tablo verisi bulunamadı."}
                      </td>
                    </tr>
                  ) : (
                    tableEntries.map(([name, info]) => (
                      <tr key={name} className="hover:bg-[#fafaf8] dark:hover:bg-[#141c29]">
                        <td className="px-4 py-2 font-mono text-[11.5px] text-[#171717] dark:text-[#cbd5e1]">
                          {name}
                        </td>
                        <td className="px-4 py-2 text-center">
                          <span
                            className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                              info.exists
                                ? "bg-[#16794a]/10 text-[#16794a] border-[#16794a]/25 dark:text-[#4cc38a]"
                                : "bg-[#b42318]/10 text-[#b42318] border-[#b42318]/30 dark:text-[#f0706a]"
                            }`}
                          >
                            {info.exists ? "OK" : "YOK"}
                          </span>
                        </td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0]">
                          {info.row_count.toLocaleString("tr-TR")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    </AdminShell>
  );
}
