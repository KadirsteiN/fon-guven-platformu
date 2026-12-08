"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Compass,
  LineChart,
  Briefcase,
  ShieldCheck,
  BookOpen,
  Gauge,
  Wallet,
  Route as RouteIcon,
  Bot,
  Mail,
  Lock,
  Menu,
  X,
  RefreshCw,
  ArrowRight,
  Home,
} from "lucide-react";
import { apiFetch, trackTelemetryEvent } from "@/lib/api";
import { sanitizePublicText } from "@/lib/publicText";
import FloatingQuickPoll from "@/components/FloatingQuickPoll";
import ThemeToggle from "@/components/ThemeToggle";
import BrandMark, { useBranding } from "@/components/BrandMark";

type NavSection = {
  href: string;
  label: string;
  icon: React.ElementType;
  /** Bu bölümün aktif sayılacağı yol önekleri */
  match: string[];
};

/** Ana navigasyon: 6 bölüm */
const SECTIONS: NavSection[] = [
  { href: "/dashboard", label: "Genel Bakış", icon: LayoutDashboard, match: ["/dashboard"] },
  { href: "/funds", label: "Fonları Keşfet", icon: Compass, match: ["/funds"] },
  { href: "/analytics", label: "Fon Analizi", icon: LineChart, match: ["/analytics"] },
  { href: "/baskets", label: "Portföyüm", icon: Briefcase, match: ["/baskets"] },
  { href: "/transparency", label: "Güven Merkezi", icon: ShieldCheck, match: ["/transparency", "/evidence"] },
  { href: "/bulletins", label: "Bilgi Merkezi", icon: BookOpen, match: ["/bulletins", "/glossary", "/survey"] },
];

/** Kişisel araçlar: ana menüyü kalabalıklaştırmayan kompakt grup */
const PERSONAL_TOOLS = [
  { href: "/survey?tab=risk", path: "/survey", tab: "risk", label: "Risk Profilim", icon: Gauge },
  { href: "/finance", path: "/finance", label: "Kişisel Finans", icon: Wallet },
  { href: "/scenarios", path: "/scenarios", label: "Finansal Senaryolar", icon: RouteIcon },
  { href: "/assistant", path: "/assistant", label: "Karar Asistanı", icon: Bot },
];

const rowBase =
  "relative h-9 flex items-center gap-2.5 px-2.5 rounded-lg text-[13.5px] transition-colors";
const rowActive =
  "bg-[#171717]/[0.06] dark:bg-white/[0.07] text-[#171717] dark:text-[#e8ebf0] font-medium";
const rowIdle =
  "text-[#525252] dark:text-[#9aa4b2] hover:bg-[#171717]/[0.04] dark:hover:bg-white/[0.04] hover:text-[#171717] dark:hover:text-[#e8ebf0]";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const branding = useBranding();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [syncInfo, setSyncInfo] = useState<any>(null);
  const [announcement, setAnnouncement] = useState<any>({
    enabled: true,
    text: "Yatırımcı araştırmasına katılın: finansal okuryazarlık anketi ve SPK 1-7 risk profili testi.",
    badge: "Yatırımcı Araştırması",
    bg_color: "indigo",
    link_url: "/survey",
  });
  const [announcementDismissed, setAnnouncementDismissed] = useState(false);

  useEffect(() => {
    apiFetch<any>("/api/public/sync-status")
      .then((res) => setSyncInfo(res))
      .catch(() => {});
    apiFetch<any>("/api/announcement")
      .then((res) => {
        if (res) setAnnouncement(res);
      })
      .catch(() => {});

    // Render uyku önleyici: 10 dakikada bir /api/health
    const keepAliveTimer = window.setInterval(() => {
      apiFetch<any>("/api/health").catch(() => {});
    }, 10 * 60 * 1000);
    return () => window.clearInterval(keepAliveTimer);
  }, []);

  // Rota değişince mobil menüyü kapat; ?tab bilgisi için arama dizesini oku
  useEffect(() => {
    setMobileOpen(false);
    setSearch(window.location.search);
  }, [pathname]);

  // Sayfa görüntülenme (PAGE_VIEW) ve sayfada kalma süresi (TIME_ON_PAGE) telemetrisi
  useEffect(() => {
    if (!pathname || pathname.startsWith("/admin")) return;

    const moduleName = pathname === "/" ? "home" : pathname.replace(/^\//, "");
    const enteredAt = Date.now();
    let reportedDurationSec = 0;

    trackTelemetryEvent({
      event_type: "PAGE_VIEW",
      module_name: moduleName,
      duration_seconds: 0,
    });

    const flushDuration = () => {
      const elapsedSec = Math.round((Date.now() - enteredAt) / 1000);
      const deltaSec = elapsedSec - reportedDurationSec;
      if (deltaSec >= 3 && deltaSec <= 1800) {
        reportedDurationSec = elapsedSec;
        trackTelemetryEvent({
          event_type: "TIME_ON_PAGE",
          module_name: moduleName,
          duration_seconds: deltaSec,
        });
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushDuration();
    };

    window.addEventListener("beforeunload", flushDuration);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      flushDuration();
      window.removeEventListener("beforeunload", flushDuration);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [pathname]);

  // Landing (/) ve admin girişi tam ekran: kabuk (yan menü / üst bar) yok
  const isLanding = pathname === "/";
  const isAdminLogin = pathname === "/admin/login";
  const isAdmin = pathname.startsWith("/admin");

  if (isLanding || isAdminLogin) {
    return (
      <div className="min-h-screen bg-[#f6f6f3] dark:bg-[#0b1018] text-[#171717] dark:text-[#e8ebf0]">
        {children}
      </div>
    );
  }

  const isRiskTab = pathname === "/survey" && search.includes("tab=risk");

  const sectionActive = (s: NavSection) => {
    if (isRiskTab) return false;
    return s.match.some((m) => pathname === m || pathname.startsWith(`${m}/`));
  };
  const toolActive = (t: (typeof PERSONAL_TOOLS)[number]) => {
    if (t.tab) return isRiskTab;
    return pathname === t.path;
  };

  const currentLabel =
    (isAdmin && "Yönetim paneli") ||
    (isRiskTab && "Risk Profilim") ||
    PERSONAL_TOOLS.find((t) => !t.tab && pathname === t.path)?.label ||
    SECTIONS.find((s) => sectionActive(s))?.label ||
    (pathname.startsWith("/contact") ? "İletişim" : "Fon Güven");

  const NavLink = ({
    href,
    label,
    icon: Icon,
    active,
  }: {
    href: string;
    label: string;
    icon: React.ElementType;
    active: boolean;
  }) => (
    <Link
      href={href}
      onClick={() => {
        window.setTimeout(() => {
          setSearch(window.location.search);
          window.dispatchEvent(new Event("fg:nav"));
        }, 0);
      }}
      aria-current={active ? "page" : undefined}
      className={`${rowBase} ${active ? rowActive : rowIdle}`}
    >
      {active && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-[#1d4ed8] dark:bg-[#5b9cff]"
        />
      )}
      <Icon
        className={`w-4 h-4 shrink-0 ${
          active ? "text-[#1d4ed8] dark:text-[#5b9cff]" : "text-[#737373] dark:text-[#7b8696]"
        }`}
        strokeWidth={1.5}
      />
      <span className="truncate">{label}</span>
    </Link>
  );

  const SidebarBody = (
    <>
      <div className="p-4 border-b border-black/[0.08] dark:border-white/[0.08] space-y-3">
        <Link href="/dashboard" className="flex items-center gap-2.5">
          <BrandMark logoUrl={branding.site_logo_url} alt={branding.site_title} size={32} />
          <div className="min-w-0">
            <div className="font-semibold text-sm leading-tight text-[#171717] dark:text-[#e8ebf0] truncate">
              {branding.site_title}
            </div>
            <div className="text-xs text-[#737373] dark:text-[#7b8696] truncate mt-0.5">
              {branding.site_subtitle}
            </div>
          </div>
        </Link>
        <Link
          href="/"
          className="w-full h-8 flex items-center justify-between px-3 rounded-lg bg-[#eeeeea] dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] hover:bg-[#e6e6e1] dark:hover:bg-[#151e2c] text-xs font-medium text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0] transition-colors"
        >
          <span className="flex items-center gap-2">
            <Home className="w-4 h-4 text-[#737373] dark:text-[#7b8696]" strokeWidth={1.5} />
            <span>Tanıtım sayfası</span>
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-[#737373] dark:text-[#7b8696]" strokeWidth={1.5} />
        </Link>
      </div>

      <nav
        data-lenis-prevent
        className="flex-1 p-3 overflow-y-auto overscroll-contain"
        aria-label="Ana navigasyon"
      >
        <div className="px-2.5 pb-2 text-xs text-[#737373] dark:text-[#7b8696]">Platform</div>
        <div className="space-y-0.5">
          {SECTIONS.map((s) => (
            <NavLink key={s.href} href={s.href} label={s.label} icon={s.icon} active={sectionActive(s)} />
          ))}
        </div>

        <div className="px-2.5 pt-6 pb-2 text-xs text-[#737373] dark:text-[#7b8696]">
          Kişisel araçlar
        </div>
        <div className="space-y-0.5">
          {PERSONAL_TOOLS.map((t) => (
            <NavLink key={t.href} href={t.href} label={t.label} icon={t.icon} active={toolActive(t)} />
          ))}
        </div>
      </nav>

      <div className="p-3 border-t border-black/[0.08] dark:border-white/[0.08] space-y-2">
        <div className="space-y-0.5">
          <NavLink href="/contact" label="İletişim" icon={Mail} active={pathname.startsWith("/contact")} />
          <NavLink href="/admin" label="Yönetim paneli" icon={Lock} active={isAdmin} />
        </div>
        <ThemeToggle />
        {syncInfo?.database_state?.latest_price_date && (
          <div className="px-1 pt-1 flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#737373] dark:text-[#7b8696]">
            <RefreshCw className="w-3 h-3 shrink-0" strokeWidth={1.5} />
            <span>
              TEFAS · {syncInfo.database_state.latest_price_date} · {syncInfo.database_state.tracked_funds_count} fon
            </span>
          </div>
        )}
      </div>
    </>
  );

  return (
    <div className="min-h-screen flex bg-[#f6f6f3] dark:bg-[#0b1018] text-[#171717] dark:text-[#e8ebf0]">
      {/* Masaüstü yan menü */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[264px] lg:sticky lg:top-0 lg:h-screen border-r border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#080c13] shrink-0">
        {SidebarBody}
      </aside>

      {/* Mobil çekmece */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true" aria-label="Menü">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside
            data-lenis-prevent
            className="relative w-72 max-w-[85vw] bg-white dark:bg-[#080c13] h-full flex flex-col z-10 border-r border-black/[0.08] dark:border-white/[0.08]"
          >
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3 p-1.5 rounded-lg hover:bg-[#eeeeea] dark:hover:bg-[#101722] text-[#525252] dark:text-[#9aa4b2] z-10"
              aria-label="Menüyü kapat"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
            {SidebarBody}
          </aside>
        </div>
      )}

      {/* Ana içerik */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Duyuru bandı (Admin kontrollü) */}
        {announcement?.enabled && !announcementDismissed && !isAdmin && (
          <div className="bg-[#101722] text-[#e8ebf0] text-xs py-2 px-4 lg:px-6 flex items-center justify-between gap-3 border-b border-white/[0.08] z-40">
            <Link
              href={announcement.link_url || "/survey"}
              className="flex items-center gap-2.5 hover:text-white min-w-0 flex-1 transition-colors"
            >
              <span className="px-2 py-0.5 rounded bg-white/[0.1] text-[#e8ebf0] font-mono text-[11px] shrink-0">
                {sanitizePublicText(announcement.badge || "Yatırımcı Araştırması")}
              </span>
              <span className="truncate text-[#c9d1dc]">
                {sanitizePublicText(announcement.text).replace(/[🎓🚀✨📊💎]/g, "").trim()}
              </span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0 text-[#9aa4b2]" strokeWidth={1.5} />
            </Link>
            <button
              type="button"
              onClick={() => setAnnouncementDismissed(true)}
              className="p-1 rounded hover:bg-white/10 shrink-0 text-[#9aa4b2] hover:text-white transition-colors"
              title="Kapat"
              aria-label="Duyuruyu kapat"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
        )}

        {/* Üst bar */}
        <header className="h-14 border-b border-black/[0.08] dark:border-white/[0.08] bg-[#f6f6f3]/90 dark:bg-[#0b1018]/90 backdrop-blur px-4 lg:px-6 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-black/[0.08] dark:border-white/[0.08] text-[#525252] dark:text-[#9aa4b2]"
              aria-label="Menüyü aç"
            >
              <Menu className="w-4 h-4" strokeWidth={1.5} />
            </button>
            <h1 className="text-sm font-semibold text-[#171717] dark:text-[#e8ebf0] truncate">
              {currentLabel}
            </h1>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {syncInfo?.database_state?.latest_price_date && (
              <span className="hidden md:inline-flex items-center gap-1.5 text-xs font-mono tabular-nums px-2.5 py-1 rounded-md bg-[#eeeeea] dark:bg-[#101722] text-[#525252] dark:text-[#9aa4b2] border border-black/[0.08] dark:border-white/[0.08]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#16794a] dark:bg-[#4cc38a]" />
                Son veri {syncInfo.database_state.latest_price_date}
              </span>
            )}
          </div>
        </header>

        <main
          className={`flex-1 p-4 sm:p-6 lg:p-8 w-full mx-auto ${
            isAdmin ? "max-w-[1600px]" : "max-w-[1440px]"
          }`}
        >
          {children}
        </main>

        {!isAdmin && <FloatingQuickPoll />}
      </div>
    </div>
  );
}
