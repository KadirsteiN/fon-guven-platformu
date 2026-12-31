"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import type { AuditFinding } from "@/types/auditReports";
import {
  formatDecimalExact,
  formatExactDecimalPrice,
  formatPercentExact,
} from "@/lib/auditDecimalFormat";
import {
  getClassificationBadgeClass,
  SEVERITY_BADGE_MAP,
} from "@/components/audit/auditBadges";

function JsonEvidenceBlock({
  title,
  data,
}: {
  title: string;
  data: Record<string, unknown> | null | undefined;
}) {
  const [copied, setCopied] = useState(false);
  const formatted = JSON.stringify(data ?? null, null, 2);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatted);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="rounded-xl border border-black/[0.08] dark:border-white/[0.08] overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2 bg-[#f6f6f3] dark:bg-[#0b1018] border-b border-black/[0.06] dark:border-white/[0.06]">
        <span className="text-xs font-mono font-medium text-[#171717] dark:text-[#e8ebf0]">
          {title}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border border-black/[0.1] dark:border-white/[0.1] bg-white dark:bg-[#101722] text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0] transition-colors"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-[#16794a] dark:text-[#4cc38a]" />
              <span>Kopyalandı</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>JSON Kopyala</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 text-[11px] leading-relaxed font-mono overflow-x-auto max-h-64 bg-white dark:bg-[#0f1621] text-[#171717] dark:text-[#cbd5e1]">
        {formatted}
      </pre>
    </div>
  );
}

export default function AuditEvidenceDrawer({
  finding,
  onClose,
}: {
  finding: AuditFinding | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!finding) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [finding, onClose]);

  if (!finding) return null;

  const pctDisplay = formatPercentExact(
    finding.pct_diff_percent,
    finding.pct_diff,
    Boolean(finding.abs_diff)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${finding.fund_code} ham kanıt detayı`}
    >
      <div
        data-lenis-prevent
        className="w-full max-w-2xl h-full bg-white dark:bg-[#101722] border-l border-black/[0.1] dark:border-white/[0.1] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-black/[0.08] dark:border-white/[0.08] bg-[#fafaf8] dark:bg-[#0b1018]">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-mono font-semibold text-[#171717] dark:text-[#e8ebf0]">
                {finding.fund_code}
              </h3>
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono border ${
                  SEVERITY_BADGE_MAP[finding.severity]
                }`}
              >
                {finding.severity}
              </span>
              {finding.classifications.map((tag) => (
                <span
                  key={tag}
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono border ${getClassificationBadgeClass(
                    tag
                  )}`}
                >
                  {tag}
                </span>
              ))}
            </div>
            {finding.tefas_fund_title && (
              <p className="text-xs text-[#525252] dark:text-[#9aa4b2] truncate">
                {finding.tefas_fund_title}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="p-1.5 rounded-lg border border-black/[0.08] dark:border-white/[0.08] text-[#525252] dark:text-[#9aa4b2] hover:bg-black/[0.05] dark:hover:bg-white/[0.06]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Teşhis Nedenleri */}
          <section className="space-y-2">
            <h4 className="text-xs font-semibold text-[#171717] dark:text-[#e8ebf0]">
              Teşhis Nedenleri
            </h4>
            {finding.reasons.length > 0 ? (
              <ul className="space-y-1.5 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-[#f6f6f3] dark:bg-[#0b1018] p-3.5 text-xs text-[#404040] dark:text-[#cbd5e1] list-disc list-inside">
                {finding.reasons.map((r, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {r}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                Ek neden kaydı bulunmuyor.
              </p>
            )}
          </section>

          {/* Kesin Decimal Metrik Özeti */}
          <section className="space-y-2">
            <h4 className="text-xs font-semibold text-[#171717] dark:text-[#e8ebf0]">
              Kesin Decimal Metrik Özeti
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {[
                {
                  label: "TEFAS Fiyat",
                  value: formatExactDecimalPrice(finding.tefas_price),
                  sub: finding.tefas_date || "-",
                },
                {
                  label: "DB Fiyat",
                  value: finding.db_price
                    ? formatExactDecimalPrice(finding.db_price)
                    : "Kayıt yok",
                  sub: finding.db_date || "-",
                },
                {
                  label: "API Fiyat",
                  value: finding.api_price
                    ? formatExactDecimalPrice(finding.api_price)
                    : "404 / Yok",
                  sub: finding.api_date || "-",
                },
                {
                  label: "Implied Fiyat (Değer/Pay)",
                  value: formatExactDecimalPrice(finding.implied_price),
                  sub: "total_value / unit_count",
                },
                {
                  label: "TEFAS Toplam Değer",
                  value: formatDecimalExact(finding.tefas_total_value, " TL"),
                  sub: finding.tefas_fund_type || "-",
                },
                {
                  label: "TEFAS Pay Sayısı",
                  value: formatDecimalExact(finding.tefas_unit_count),
                  sub: "tedPaySayisi",
                },
                {
                  label: "DB Pay Sayısı",
                  value: formatDecimalExact(finding.db_unit_count),
                  sub: "unit_count",
                },
                {
                  label: "DB Durumu",
                  value: finding.db_status || "-",
                  sub: "verification_status",
                },
                {
                  label: "Abs / Yüzde Fark",
                  value: formatExactDecimalPrice(finding.abs_diff),
                  sub: pctDisplay,
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="p-3 rounded-lg border border-black/[0.06] dark:border-white/[0.06] bg-[#fafaf8] dark:bg-[#0b1018] space-y-1 min-w-0"
                >
                  <div className="text-[11px] text-[#737373] dark:text-[#7b8696]">
                    {item.label}
                  </div>
                  <div className="text-xs font-mono tabular-nums font-medium text-[#171717] dark:text-[#e8ebf0] break-all">
                    {item.value}
                  </div>
                  <div className="text-[10.5px] font-mono text-[#737373] dark:text-[#7b8696] truncate">
                    {item.sub}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Ham Kanıt JSON Blokları */}
          <section className="space-y-3">
            <h4 className="text-xs font-semibold text-[#171717] dark:text-[#e8ebf0]">
              Ham Kanıt (raw_evidence)
            </h4>
            <JsonEvidenceBlock
              title="raw_evidence.tefas"
              data={finding.raw_evidence?.tefas}
            />
            <JsonEvidenceBlock
              title="raw_evidence.db"
              data={finding.raw_evidence?.db}
            />
            <JsonEvidenceBlock
              title="raw_evidence.api"
              data={finding.raw_evidence?.api}
            />
          </section>
        </div>
      </div>
    </div>
  );
}
