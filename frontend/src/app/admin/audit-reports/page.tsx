import React, { Suspense } from "react";
import AuditReportsView from "@/components/audit/AuditReportsView";

export const dynamic = "force-dynamic";

export default function AdminAuditReportsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 space-y-4">
          <div className="h-24 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] animate-pulse" />
          <div className="h-64 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] animate-pulse" />
        </div>
      }
    >
      <AuditReportsView />
    </Suspense>
  );
}
