"use client";

import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, X } from "lucide-react";
import type {
  ApplyFixesDryRunResponse,
  ApplyFixesLiveResponse,
} from "@/types/auditReports";
import { formatExactDecimalPrice } from "@/lib/auditDecimalFormat";

export type FixModalMode = "dry_run" | "confirm" | "result";

export default function AuditFixModal({
  open,
  mode,
  selectedCodes,
  dryRunData,
  liveResult,
  loading,
  error,
  onClose,
  onProceedToConfirm,
  onConfirmExecute,
}: {
  open: boolean;
  mode: FixModalMode;
  selectedCodes: string[];
  dryRunData: ApplyFixesDryRunResponse | null;
  liveResult: ApplyFixesLiveResponse | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onProceedToConfirm: () => void;
  onConfirmExecute: (reviewedBy: string) => void;
}) {
  const [reviewedBy, setReviewedBy] = useState("admin");

  if (!open) return null;

  const targetCount = dryRunData ? dryRunData.planned_count : selectedCodes.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
      onClick={loading ? undefined : onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Kontrollü düzeltme işlemi"
    >
      <div
        data-lenis-prevent
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl border border-black/[0.1] dark:border-white/[0.1] bg-white dark:bg-[#101722] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-black/[0.08] dark:border-white/[0.08] bg-[#fafaf8] dark:bg-[#0b1018]">
          <h3 className="text-sm sm:text-base font-semibold text-[#171717] dark:text-[#e8ebf0]">
            {mode === "dry_run"
              ? "Düzeltme Önizlemesi (Dry-Run)"
              : mode === "confirm"
              ? "Düzeltme Onayı"
              : "Düzeltme Sonucu"}
          </h3>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Kapat"
            className="p-1.5 rounded-lg border border-black/[0.08] dark:border-white/[0.08] text-[#525252] dark:text-[#9aa4b2] hover:bg-black/[0.05] dark:hover:bg-white/[0.06] disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-lg border border-[#b42318]/30 bg-[#b42318]/[0.06] text-xs text-[#b42318] dark:text-[#f0706a] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {loading && (
            <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-[#525252] dark:text-[#9aa4b2]">
              <Loader2 className="w-5 h-5 animate-spin text-[#1d4ed8] dark:text-[#5b9cff]" />
              <span>
                {mode === "dry_run"
                  ? "Dry-run önizlemesi hesaplanıyor..."
                  : "Seçili fonlar reconciliation_store hattından güncelleniyor..."}
              </span>
            </div>
          )}

          {!loading && mode === "dry_run" && dryRunData && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                  <div className="text-[11px] text-[#737373] dark:text-[#7b8696]">
                    Planlanan Güncelleme
                  </div>
                  <div className="text-xl font-mono tabular-nums font-semibold text-[#1d4ed8] dark:text-[#5b9cff]">
                    {dryRunData.planned_count}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                  <div className="text-[11px] text-[#737373] dark:text-[#7b8696]">
                    Atlanan
                  </div>
                  <div className="text-xl font-mono tabular-nums font-semibold text-[#525252] dark:text-[#9aa4b2]">
                    {dryRunData.skipped_count}
                  </div>
                </div>
              </div>

              {dryRunData.planned_fixes.length > 0 && (
                <div className="rounded-xl border border-black/[0.08] dark:border-white/[0.08] overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-[#f6f6f3] dark:bg-[#0b1018] text-[#525252] dark:text-[#9aa4b2]">
                      <tr>
                        <th className="text-left px-3 py-2 font-medium">Fon</th>
                        <th className="text-right px-3 py-2 font-medium">
                          Eski DB (Tarih)
                        </th>
                        <th className="text-right px-3 py-2 font-medium">
                          Yeni TEFAS (Tarih)
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                      {dryRunData.planned_fixes.map((item) => (
                        <tr key={item.fund_code}>
                          <td className="px-3 py-2 font-mono font-semibold text-[#171717] dark:text-[#e8ebf0]">
                            {item.fund_code}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#737373] dark:text-[#7b8696]">
                            {item.previous_db_price
                              ? `${formatExactDecimalPrice(item.previous_db_price)} (${item.previous_db_date || "-"})`
                              : "Kayıt yok"}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#16794a] dark:text-[#4cc38a] font-medium">
                            {formatExactDecimalPrice(item.price)} ({item.date})
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {dryRunData.skipped.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[#525252] dark:text-[#9aa4b2]">
                    Atlanan Fonlar
                  </div>
                  <ul className="space-y-1 rounded-xl border border-black/[0.06] dark:border-white/[0.06] bg-[#fafaf8] dark:bg-[#0b1018] p-3 text-xs text-[#525252] dark:text-[#9aa4b2]">
                    {dryRunData.skipped.map((sk) => (
                      <li key={sk.fund_code}>
                        <span className="font-mono font-semibold text-[#171717] dark:text-[#e8ebf0]">
                          {sk.fund_code}
                        </span>
                        : {sk.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {!loading && mode === "confirm" && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-[#c2410c]/35 bg-[#c2410c]/[0.06] text-xs text-[#9a3412] dark:text-[#fdba74] flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    Bu işlem seçili {targetCount} fon için fund_prices ve audit log
                    hattına yazma yapacak.
                  </p>
                  <p>
                    Güncellemeler doğrudan üzerine yazılmaz; mevcut mutabakat ve
                    denetim kaydı (`reconciliation_store`) hattından geçirilir.
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[#525252] dark:text-[#9aa4b2]">
                  Seçili Fonlar ({selectedCodes.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selectedCodes.map((code) => (
                    <span
                      key={code}
                      className="px-2 py-0.5 rounded-md text-xs font-mono border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-[#171717] dark:text-[#e8ebf0]"
                    >
                      {code}
                    </span>
                  ))}
                </div>
              </div>

              {dryRunData && dryRunData.planned_fixes.length > 0 && (
                <div className="p-3 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-[#fafaf8] dark:bg-[#0b1018] text-xs text-[#525252] dark:text-[#9aa4b2] space-y-1">
                  <div className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                    Önizleme Özeti (Dry-Run)
                  </div>
                  <div>
                    Planlanan: <span className="font-mono">{dryRunData.planned_count}</span> ·
                    Atlanan: <span className="font-mono">{dryRunData.skipped_count}</span>
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="audit-reviewed-by"
                  className="block text-xs font-medium text-[#525252] dark:text-[#9aa4b2] mb-1.5"
                >
                  Onaylayan (reviewed_by)
                </label>
                <input
                  id="audit-reviewed-by"
                  type="text"
                  value={reviewedBy}
                  onChange={(e) => setReviewedBy(e.target.value)}
                  maxLength={80}
                  className="w-full h-9 px-3 rounded-lg border border-black/[0.12] dark:border-white/[0.12] bg-[#f6f6f3] dark:bg-[#0b1018] text-xs font-mono text-[#171717] dark:text-[#e8ebf0] focus:outline-none focus:border-[#1d4ed8] dark:focus:border-[#5b9cff]"
                />
              </div>
            </div>
          )}

          {!loading && mode === "result" && liveResult && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-[#16794a]/30 bg-[#16794a]/[0.06] text-xs text-[#16794a] dark:text-[#4cc38a] flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    Kontrollü düzeltme işlemi tamamlandı.
                  </p>
                  {liveResult.fix_run_id && (
                    <p className="font-mono text-[11px]">
                      run_id: {liveResult.fix_run_id}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                  <div className="text-[11px] text-[#737373] dark:text-[#7b8696]">
                    Gönderilen
                  </div>
                  <div className="text-lg font-mono tabular-nums font-semibold text-[#171717] dark:text-[#e8ebf0]">
                    {liveResult.applied_count}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                  <div className="text-[11px] text-[#737373] dark:text-[#7b8696]">
                    VERIFIED
                  </div>
                  <div className="text-lg font-mono tabular-nums font-semibold text-[#16794a] dark:text-[#4cc38a]">
                    {liveResult.ingest_result?.verified_count ?? 0}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                  <div className="text-[11px] text-[#737373] dark:text-[#7b8696]">
                    QUARANTINED
                  </div>
                  <div className="text-lg font-mono tabular-nums font-semibold text-[#c2410c] dark:text-[#fb923c]">
                    {liveResult.ingest_result?.quarantined_count ?? 0}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                  <div className="text-[11px] text-[#737373] dark:text-[#7b8696]">
                    REJECTED
                  </div>
                  <div className="text-lg font-mono tabular-nums font-semibold text-[#b42318] dark:text-[#f0706a]">
                    {liveResult.ingest_result?.rejected_count ?? 0}
                  </div>
                </div>
              </div>

              {liveResult.skipped.length > 0 && (
                <ul className="space-y-1 rounded-xl border border-black/[0.06] dark:border-white/[0.06] bg-[#fafaf8] dark:bg-[#0b1018] p-3 text-xs text-[#525252] dark:text-[#9aa4b2]">
                  {liveResult.skipped.map((sk) => (
                    <li key={sk.fund_code}>
                      <span className="font-mono font-semibold text-[#171717] dark:text-[#e8ebf0]">
                        {sk.fund_code}
                      </span>
                      : {sk.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-black/[0.08] dark:border-white/[0.08] bg-[#fafaf8] dark:bg-[#0b1018]">
          {mode === "dry_run" && (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={loading}
                className="h-9 px-3.5 rounded-lg border border-black/[0.12] dark:border-white/[0.12] text-xs font-medium text-[#525252] dark:text-[#9aa4b2] hover:bg-black/[0.04] dark:hover:bg-white/[0.05] disabled:opacity-50"
              >
                Kapat
              </button>
              <button
                type="button"
                disabled={loading || !dryRunData || dryRunData.planned_count === 0}
                onClick={onProceedToConfirm}
                className="h-9 px-4 rounded-lg bg-[#c2410c] hover:bg-[#9a3412] text-white text-xs font-medium disabled:opacity-40 transition-colors"
              >
                Onay Adımına Geç
              </button>
            </>
          )}
          {mode === "confirm" && (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={loading}
                className="h-9 px-3.5 rounded-lg border border-black/[0.12] dark:border-white/[0.12] text-xs font-medium text-[#525252] dark:text-[#9aa4b2] hover:bg-black/[0.04] dark:hover:bg-white/[0.05] disabled:opacity-50"
              >
                İptal
              </button>
              <button
                type="button"
                disabled={loading || selectedCodes.length === 0}
                onClick={() => onConfirmExecute(reviewedBy.trim() || "admin")}
                className="h-9 px-4 rounded-lg bg-[#b42318] hover:bg-[#912018] text-white text-xs font-medium disabled:opacity-40 transition-colors"
              >
                Evet, Onayla ve Düzelt
              </button>
            </>
          )}
          {mode === "result" && (
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-medium transition-colors"
            >
              Kapat ve Yenile
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
