"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import type { QuarantineItem } from "@/types/pipeline";
import {
  fetchQuarantineItems,
  PipelineApiError,
  resolveQuarantineItem,
} from "@/lib/pipelineApi";
import {
  formatAuditDateTimeTR,
  formatExactDecimalPrice,
} from "@/lib/auditDecimalFormat";

type QuarantineFilter = "OPEN" | "APPROVED" | "REJECTED";

const FILTER_OPTIONS: Array<{ value: QuarantineFilter; label: string }> = [
  { value: "OPEN", label: "OPEN (Açık)" },
  { value: "APPROVED", label: "APPROVED (Onaylanan)" },
  { value: "REJECTED", label: "REJECTED (Reddedilen)" },
];

function severityBadgeClass(severity: string): string {
  switch (severity) {
    case "CRITICAL":
      return "border-[#b42318]/35 text-[#b42318] dark:text-[#f0706a] bg-[#b42318]/[0.08]";
    case "HIGH":
      return "border-[#c2410c]/35 text-[#c2410c] dark:text-[#fb923c] bg-[#c2410c]/[0.08]";
    case "MEDIUM":
      return "border-[#a16207]/35 text-[#a16207] dark:text-[#facc15] bg-[#a16207]/[0.08]";
    default:
      return "border-black/[0.12] text-[#525252] dark:border-white/[0.12] dark:text-[#9aa4b2] bg-black/[0.04] dark:bg-white/[0.06]";
  }
}

export default function QuarantineInboxView() {
  const [statusFilter, setStatusFilter] = useState<QuarantineFilter>("OPEN");
  const [items, setItems] = useState<QuarantineItem[]>([]);
  const [openCount, setOpenCount] = useState<number>(0);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const [confirmApproveItem, setConfirmApproveItem] =
    useState<QuarantineItem | null>(null);
  const [reviewNote, setReviewNote] = useState<string>("");
  const [resolvingId, setResolvingId] = useState<number | null>(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const loadItems = useCallback(async (filter: QuarantineFilter) => {
    setLoading(true);
    setAuthError(null);
    setErrorMsg(null);
    try {
      const [res, openRes] = await Promise.all([
        fetchQuarantineItems({ status: filter, limit: 200 }),
        filter === "OPEN"
          ? Promise.resolve(null)
          : fetchQuarantineItems({ status: "OPEN", limit: 200 }),
      ]);
      setItems(res.items);
      setOpenCount(filter === "OPEN" ? res.count : openRes?.count ?? 0);
    } catch (err) {
      if (err instanceof PipelineApiError && err.isAuthError) {
        setAuthError(err.message);
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Karantina kayıtları yüklenemedi."
        );
      }
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadItems(statusFilter);
  }, [statusFilter, loadItems]);

  const handleResolve = async (
    item: QuarantineItem,
    action: "APPROVE" | "REJECT",
    noteOverride?: string
  ) => {
    setResolvingId(item.id);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await resolveQuarantineItem(item.id, {
        action,
        reviewed_by: "admin",
        review_note:
          noteOverride ||
          (action === "APPROVE"
            ? "Karantina Kutusu üzerinden manuel onaylandı."
            : "Karantina Kutusu üzerinden reddedildi."),
      });
      setConfirmApproveItem(null);
      setReviewNote("");
      setNoticeMsg(
        action === "APPROVE"
          ? `${item.fund_code} (${item.date || "-"}) onaylandı ve canlı veritabanına yayınlandı.`
          : `${item.fund_code} (${item.date || "-"}) reddedildi.`
      );
      await loadItems(statusFilter);
    } catch (err) {
      if (err instanceof PipelineApiError && err.isAuthError) {
        setConfirmApproveItem(null);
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

  return (
    <AdminShell
      title="Karantina Kutusu"
      subtitle="Doğrulama kapılarında durdurulan kayıtların 6 haneli yan yana kıyası ve manuel onay/red yönetimi."
      authError={authError}
      openQuarantineCount={openCount}
      actions={
        <button
          type="button"
          onClick={() => void loadItems(statusFilter)}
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

        {/* Filtre Hapları */}
        <section className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex p-1 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] gap-1">
            {FILTER_OPTIONS.map((opt) => {
              const active = statusFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setStatusFilter(opt.value);
                    setExpandedId(null);
                  }}
                  className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                    active
                      ? opt.value === "OPEN"
                        ? "bg-[#c2410c] text-white"
                        : opt.value === "APPROVED"
                        ? "bg-[#16794a] text-white"
                        : "bg-[#171717] text-white dark:bg-[#e8ebf0] dark:text-[#0b1018]"
                      : "text-[#525252] dark:text-[#9aa4b2] hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
                  }`}
                >
                  <span>{opt.label}</span>
                  {opt.value === "OPEN" && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
                        active
                          ? "bg-white/25"
                          : "bg-black/[0.07] dark:bg-white/[0.1]"
                      }`}
                    >
                      {openCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="text-xs font-mono tabular-nums text-[#737373] dark:text-[#7b8696]">
            Listelenen: {items.length} kayıt
          </div>
        </section>

        {/* Karantina Tablosu */}
        <section className="rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] overflow-hidden">
          <div className="overflow-x-auto" data-lenis-prevent>
            <table className="w-full text-xs">
              <thead className="bg-[#f6f6f3] dark:bg-[#0b1018] border-b border-black/[0.08] dark:border-white/[0.08] text-[#525252] dark:text-[#9aa4b2]">
                <tr>
                  <th className="w-9 px-2.5 py-3" aria-label="Kanıt aç" />
                  <th className="px-3 py-3 text-left font-medium">Fon / Tarih</th>
                  <th className="px-3 py-3 text-left font-medium">Kapı / Önem</th>
                  <th className="px-3 py-3 text-left font-medium">Neden</th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                    TEFAS
                  </th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                    DB
                  </th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                    2. Kanal
                  </th>
                  <th className="px-3 py-3 text-center font-medium">
                    {statusFilter === "OPEN" ? "İşlem" : "Durum / Tarih"}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                {loading ? (
                  [0, 1, 2].map((i) => (
                    <tr key={i}>
                      <td colSpan={8} className="px-4 py-4">
                        <div className="h-5 rounded bg-black/[0.05] dark:bg-white/[0.06] animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center">
                      <div className="inline-flex flex-col items-center gap-2 text-[#737373] dark:text-[#7b8696]">
                        <ShieldAlert className="w-7 h-7 opacity-40" />
                        <span className="text-xs font-medium text-[#171717] dark:text-[#e8ebf0]">
                          {statusFilter === "OPEN"
                            ? "Açık karantina kaydı bulunmuyor."
                            : `${statusFilter} durumunda kayıt bulunamadı.`}
                        </span>
                        <span className="text-[11px]">
                          14 adımlı doğrulama kapılarından geçemeyen satırlar burada listelenir.
                        </span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  items.map((item) => {
                    const isExpanded = expandedId === item.id;
                    return (
                      <React.Fragment key={item.id}>
                        <tr className="hover:bg-[#fafaf8] dark:hover:bg-[#141c29] transition-colors">
                          <td className="px-2.5 py-2.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedId(isExpanded ? null : item.id)
                              }
                              aria-label="Ham kanıt JSON göster"
                              className="p-1 rounded hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-[#737373]"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </td>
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
                            <span
                              className={`inline-flex mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono border ${severityBadgeClass(
                                item.severity
                              )}`}
                            >
                              {item.severity}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 max-w-[300px] text-[#404040] dark:text-[#cbd5e1] leading-relaxed">
                            {item.reason}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap font-medium text-[#171717] dark:text-[#e8ebf0]">
                            {formatExactDecimalPrice(item.tefas_price_decimal)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#737373] dark:text-[#7b8696]">
                            {formatExactDecimalPrice(
                              item.existing_db_price_decimal
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#1d4ed8] dark:text-[#5b9cff]">
                            {formatExactDecimalPrice(
                              item.secondary_price_decimal
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            {statusFilter === "OPEN" ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={resolvingId === item.id}
                                  onClick={() => {
                                    setReviewNote("");
                                    setConfirmApproveItem(item);
                                  }}
                                  className="h-7 px-2.5 rounded-md bg-[#16794a] hover:bg-[#11603b] text-white text-[11px] font-medium disabled:opacity-40"
                                >
                                  Onayla ve Yayınla
                                </button>
                                <button
                                  type="button"
                                  disabled={resolvingId === item.id}
                                  onClick={() =>
                                    void handleResolve(item, "REJECT")
                                  }
                                  className="h-7 px-2.5 rounded-md border border-[#b42318]/30 text-[#b42318] dark:text-[#f0706a] hover:bg-[#b42318]/10 text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-40"
                                >
                                  <XCircle className="w-3 h-3" />
                                  <span>Reddet</span>
                                </button>
                              </div>
                            ) : (
                              <div className="space-y-0.5 text-[10.5px] font-mono">
                                <div className="font-semibold text-[#171717] dark:text-[#e8ebf0]">
                                  {item.resolution_status}
                                </div>
                                <div className="text-[#737373] dark:text-[#7b8696]">
                                  {formatAuditDateTimeTR(item.resolved_at)}
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-[#fafaf8] dark:bg-[#0b1018]">
                            <td colSpan={8} className="px-5 py-3 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#737373] dark:text-[#7b8696]">
                                <span>
                                  Kayıt #{item.id} · run_id: {item.run_id}
                                </span>
                                <span>
                                  Oluşturulma:{" "}
                                  {formatAuditDateTimeTR(item.created_at)}
                                </span>
                              </div>
                              <pre
                                data-lenis-prevent
                                className="p-3 rounded-lg border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] text-[11px] font-mono tabular-nums overflow-x-auto max-h-64 text-[#171717] dark:text-[#cbd5e1]"
                              >
                                {JSON.stringify(item.evidence || {}, null, 2)}
                              </pre>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Açık Onay Modalı */}
        {confirmApproveItem && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
            onClick={() =>
              resolvingId === null && setConfirmApproveItem(null)
            }
            role="dialog"
            aria-modal="true"
            aria-label="Karantina onay penceresi"
          >
            <div
              className="w-full max-w-md rounded-2xl border border-black/[0.1] dark:border-white/[0.1] bg-white dark:bg-[#101722] p-5 space-y-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-2.5 text-[#c2410c] dark:text-[#fb923c]">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-[#171717] dark:text-[#e8ebf0]">
                    Karantina Kaydını Onayla ve Yayınla
                  </h3>
                  <p className="text-xs leading-relaxed text-[#525252] dark:text-[#9aa4b2]">
                    <span className="font-mono font-semibold text-[#171717] dark:text-[#e8ebf0]">
                      {confirmApproveItem.fund_code} (
                      {confirmApproveItem.date || "-"})
                    </span>{" "}
                    için{" "}
                    <span className="font-mono tabular-nums font-semibold text-[#171717] dark:text-[#e8ebf0]">
                      {formatExactDecimalPrice(
                        confirmApproveItem.tefas_price_decimal
                      )}
                    </span>{" "}
                    değeri canlı{" "}
                    <code className="font-mono">fund_prices</code> tablosuna ve
                    denetim günlüğüne yazılacak.
                  </p>
                </div>
              </div>

              <div>
                <label
                  htmlFor="quarantine-review-note"
                  className="block text-xs font-medium text-[#525252] dark:text-[#9aa4b2] mb-1.5"
                >
                  İnceleme Notu (opsiyonel)
                </label>
                <input
                  id="quarantine-review-note"
                  type="text"
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Örn: KAP bülteniyle doğrulandı."
                  className="w-full h-9 px-3 rounded-lg border border-black/[0.12] dark:border-white/[0.12] bg-[#f6f6f3] dark:bg-[#0b1018] text-xs text-[#171717] dark:text-[#e8ebf0] focus:outline-none focus:border-[#1d4ed8] dark:focus:border-[#5b9cff]"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={resolvingId !== null}
                  onClick={() => setConfirmApproveItem(null)}
                  className="h-9 px-3.5 rounded-lg border border-black/[0.12] dark:border-white/[0.12] text-xs font-medium text-[#525252] dark:text-[#9aa4b2]"
                >
                  İptal
                </button>
                <button
                  type="button"
                  disabled={resolvingId === confirmApproveItem.id}
                  onClick={() =>
                    void handleResolve(
                      confirmApproveItem,
                      "APPROVE",
                      reviewNote.trim() || undefined
                    )
                  }
                  className="h-9 px-4 rounded-lg bg-[#16794a] hover:bg-[#11603b] text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  {resolvingId === confirmApproveItem.id && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>Evet, Onayla ve Yayınla</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AdminShell>
  );
}
