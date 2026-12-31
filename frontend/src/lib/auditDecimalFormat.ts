import type { AuditFinding } from "@/types/auditReports";

const DECIMAL_TOKEN_RE = /^([+-]?)(\d+)(?:\.(\d+))?$/;

/**
 * Backend'den string olarak gelen Decimal değeri Number()/parseFloat() kullanmadan
 * Türkiye binlik/ondalık ayraçlarıyla (ör: 1345386699.35 -> 1.345.386.699,35) biçimlendirir.
 */
export function formatDecimalExact(
  raw: string | null | undefined,
  suffix = ""
): string {
  if (raw === null || raw === undefined) return "-";
  const trimmed = String(raw).trim();
  if (!trimmed) return "-";

  const match = DECIMAL_TOKEN_RE.exec(trimmed);
  if (!match) return `${trimmed}${suffix}`;

  const sign = match[1] === "-" ? "-" : "";
  const intPartRaw = match[2];
  const fracPart = match[3] || "";

  const groupedInt = intPartRaw.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const formatted = fracPart ? `${sign}${groupedInt},${fracPart}` : `${sign}${groupedInt}`;
  return `${formatted}${suffix}`;
}

/**
 * 6 hane küsurat kilidi: backend'den gelen `price_decimal` string'ini
 * Number()/parseFloat()/.toFixed() kullanmadan karakter karakter koruyarak biçimlendirir.
 * Örn: formatExactDecimalPrice("0.085306") -> "0,085306 TL"
 *      formatExactDecimalPrice("1.423250") -> "1,423250 TL"
 */
export function formatExactDecimalPrice(
  raw: string | null | undefined,
  currency = "TL"
): string {
  if (raw === null || raw === undefined) return "-";
  const trimmed = String(raw).trim();
  if (!trimmed) return "-";
  const match = DECIMAL_TOKEN_RE.exec(trimmed);
  if (!match) return currency ? `${trimmed} ${currency}` : trimmed;

  const sign = match[1] === "-" ? "-" : "";
  const groupedInt = match[2].replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const fracRaw = match[3] || "";
  const fracLocked =
    fracRaw.length >= 6 ? fracRaw.slice(0, 6) : fracRaw.padEnd(6, "0");
  const base = `${sign}${groupedInt},${fracLocked}`;
  return currency ? `${base} ${currency}` : base;
}

/**
 * Backend `pct_diff_percent` (ör: "4.0000%") veya `pct_diff` oranını (ör: "0.040000")
 * Number()/parseFloat() kullanmadan güvenli string kaydırma ile yüzde olarak gösterir.
 */
export function formatPercentExact(
  pctPercent: string | null | undefined,
  pctRatio: string | null | undefined,
  hasAbsDiff = true
): string {
  if (!hasAbsDiff && !pctPercent && !pctRatio) return "-";

  if (pctPercent && pctPercent.trim()) {
    const clean = pctPercent.trim().replace(/%$/, "").trim();
    const formatted = formatDecimalExact(clean);
    return formatted === "-" ? "-" : `%${formatted}`;
  }

  if (!pctRatio || !pctRatio.trim()) return "-";
  const match = DECIMAL_TOKEN_RE.exec(pctRatio.trim());
  if (!match) return pctRatio.trim();

  const sign = match[1] === "-" ? "-" : "";
  const intRaw = match[2];
  const fracRaw = match[3] || "";

  // Oranı 100 ile çarp: ondalık noktayı 2 hane sağa kaydır (tamamen string aritmetiğiyle).
  const paddedFrac = fracRaw.padEnd(6, "0");
  const movedInt = (intRaw + paddedFrac.slice(0, 2)).replace(/^0+(?=\d)/, "") || "0";
  const movedFrac = paddedFrac.slice(2, 6).padEnd(4, "0");
  const groupedInt = movedInt.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}%${groupedInt},${movedFrac}`;
}

export function formatAuditDateTimeTR(iso: string | null | undefined): string {
  if (!iso) return "-";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(dt);
}

export function formatWindowLabelTR(windowLabel: string): string {
  switch (windowLabel) {
    case "morning":
      return "Sabah";
    case "afternoon":
      return "Öğleden Sonra";
    case "manual":
      return "Manuel";
    default:
      return windowLabel;
  }
}

export function isFindingFixable(finding: AuditFinding): {
  fixable: boolean;
  reason?: string;
} {
  const tags = finding.classifications || [];
  if (tags.length === 1 && tags[0] === "OK") {
    return { fixable: false, reason: "Fon zaten 3 noktalı doğrulamada OK durumunda." };
  }
  if (tags.includes("SOURCE_BLOCKED")) {
    return {
      fixable: false,
      reason: "Bağımsız TEFAS kaynağı bloklu olduğu için güvenle düzeltilemez.",
    };
  }
  if (tags.length === 1 && tags[0] === "NOT_PUBLISHED_YET") {
    return {
      fixable: false,
      reason: "Hedef tarih TEFAS'ta henüz yayımlanmadığı için düzeltme uygulanamaz.",
    };
  }
  if (!finding.tefas_price || !finding.tefas_date) {
    return {
      fixable: false,
      reason: "Geçerli bağımsız TEFAS fiyat veya tarih kanıtı bulunmuyor.",
    };
  }
  return { fixable: true };
}
