import type { AuditSeverity } from "@/types/auditReports";

export const SEVERITY_BADGE_MAP: Record<AuditSeverity, string> = {
  CRITICAL:
    "bg-[#b42318]/10 text-[#b42318] border-[#b42318]/30 dark:bg-[#f0706a]/15 dark:text-[#f0706a] dark:border-[#f0706a]/30",
  HIGH:
    "bg-[#c2410c]/10 text-[#c2410c] border-[#c2410c]/30 dark:bg-[#fb923c]/15 dark:text-[#fb923c] dark:border-[#fb923c]/30",
  MEDIUM:
    "bg-[#a16207]/10 text-[#a16207] border-[#a16207]/30 dark:bg-[#facc15]/15 dark:text-[#facc15] dark:border-[#facc15]/30",
  LOW:
    "bg-[#1d4ed8]/10 text-[#1d4ed8] border-[#1d4ed8]/25 dark:bg-[#5b9cff]/15 dark:text-[#5b9cff] dark:border-[#5b9cff]/30",
  INFO:
    "bg-black/[0.05] text-[#525252] border-black/[0.1] dark:bg-white/[0.06] dark:text-[#9aa4b2] dark:border-white/[0.1]",
};

export function getClassificationBadgeClass(tag: string): string {
  switch (tag) {
    case "FALLBACK_SOURCE":
      return "bg-[#b42318]/12 text-[#b42318] border-[#b42318]/40 dark:bg-[#f0706a]/18 dark:text-[#f0706a] dark:border-[#f0706a]/40 font-semibold";
    case "STALE_DATE":
      return "bg-[#c2410c]/10 text-[#c2410c] border-[#c2410c]/35 dark:bg-[#fb923c]/15 dark:text-[#fb923c] dark:border-[#fb923c]/35 font-semibold";
    case "API_CACHE_DRIFT":
      return "bg-[#7e22ce]/10 text-[#7e22ce] border-[#7e22ce]/30 dark:bg-[#c084fc]/15 dark:text-[#c084fc] dark:border-[#c084fc]/30";
    case "PRICE_MISMATCH":
      return "bg-[#b42318]/10 text-[#b42318] border-[#b42318]/25 dark:bg-[#f0706a]/12 dark:text-[#f0706a] dark:border-[#f0706a]/25";
    case "MATH_BROKEN":
      return "bg-[#be123c]/10 text-[#be123c] border-[#be123c]/30 dark:bg-[#fb7185]/15 dark:text-[#fb7185] dark:border-[#fb7185]/30";
    case "PRECISION_LOSS":
      return "bg-[#a16207]/10 text-[#a16207] border-[#a16207]/25 dark:bg-[#facc15]/12 dark:text-[#facc15] dark:border-[#facc15]/25";
    case "SOURCE_BLOCKED":
      return "bg-[#525252]/10 text-[#404040] border-[#525252]/30 dark:bg-white/[0.08] dark:text-[#cbd5e1] dark:border-white/[0.15]";
    case "NOT_PUBLISHED_YET":
      return "bg-[#1d4ed8]/8 text-[#1d4ed8] border-[#1d4ed8]/20 dark:bg-[#5b9cff]/12 dark:text-[#5b9cff] dark:border-[#5b9cff]/25";
    case "OK":
      return "bg-[#16794a]/10 text-[#16794a] border-[#16794a]/25 dark:bg-[#4cc38a]/12 dark:text-[#4cc38a] dark:border-[#4cc38a]/25";
    default:
      return "bg-black/[0.05] text-[#525252] border-black/[0.1] dark:bg-white/[0.06] dark:text-[#9aa4b2] dark:border-white/[0.1]";
  }
}

export function getRunStatusBadge(status: string): {
  label: string;
  className: string;
} {
  switch (status) {
    case "COMPLETED":
      return {
        label: "COMPLETED",
        className:
          "bg-[#16794a]/10 text-[#16794a] border-[#16794a]/25 dark:bg-[#4cc38a]/12 dark:text-[#4cc38a] dark:border-[#4cc38a]/25",
      };
    case "ABORTED_SOURCE_UNAVAILABLE":
      return {
        label: "ABORTED_SOURCE_UNAVAILABLE",
        className:
          "bg-[#b42318]/10 text-[#b42318] border-[#b42318]/30 dark:bg-[#f0706a]/15 dark:text-[#f0706a] dark:border-[#f0706a]/30",
      };
    case "PAUSED_CIRCUIT_BREAKER":
      return {
        label: "PAUSED_CIRCUIT_BREAKER",
        className:
          "bg-[#c2410c]/10 text-[#c2410c] border-[#c2410c]/30 dark:bg-[#fb923c]/15 dark:text-[#fb923c] dark:border-[#fb923c]/30",
      };
    case "RUNNING":
      return {
        label: "RUNNING",
        className:
          "bg-[#1d4ed8]/10 text-[#1d4ed8] border-[#1d4ed8]/25 dark:bg-[#5b9cff]/15 dark:text-[#5b9cff] dark:border-[#5b9cff]/30",
      };
    default:
      return {
        label: status,
        className:
          "bg-black/[0.05] text-[#525252] border-black/[0.1] dark:bg-white/[0.06] dark:text-[#9aa4b2] dark:border-white/[0.1]",
      };
  }
}

export const ALL_CLASSIFICATIONS = [
  "FALLBACK_SOURCE",
  "STALE_DATE",
  "API_CACHE_DRIFT",
  "PRICE_MISMATCH",
  "PRECISION_LOSS",
  "MATH_BROKEN",
  "SOURCE_BLOCKED",
  "OK",
  "NOT_PUBLISHED_YET",
] as const;

export const ALL_SEVERITIES = [
  "CRITICAL",
  "HIGH",
  "MEDIUM",
  "LOW",
  "INFO",
] as const;
