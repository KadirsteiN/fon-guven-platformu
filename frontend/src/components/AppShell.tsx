"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  ShieldCheck,
  FileSearch,
  FileText,
  LineChart,
  Briefcase,
  Sun,
  Moon,
  Menu,
  X,
  CheckCircle2,
  RefreshCw,
  MessageSquare,
  BookOpen,
  GraduationCap,
  Megaphone,
  ArrowRight,
  Home,
} from "lucide-react";
import { API_BASE_URL, apiFetch, trackTelemetryEvent } from "@/lib/api";
import FloatingQuickPoll from "@/components/FloatingQuickPoll";

const NAV_ITEMS = [
  {
    href: "/",
    label: "Ana Sayfa (Genel Bakış)",
    icon: LayoutDashboard,
  },
  {
    href: "/survey",
    label: "Okuryazarlık Anketi & Test",
    icon: GraduationCap,
  },
  {
    href: "/evidence",
    label: "Fonlara Güven & Kanıt Merkezi",
    icon: ShieldCheck,
  },
  {
    href: "/transparency",
    label: "Fon Şeffaflık Kontrolü",
    icon: FileSearch,
  },
  {
    href: "/bulletins",
    label: "Fon Bültenleri & Raporlar",
    icon: FileText,
  },
  {
    href: "/analytics",
    label: "Fon Performans Analizi",
    icon: LineChart,
  },
  {
    href: "/baskets",
    label: "Sanal Sepet Laboratuvarı",
    icon: Briefcase,
  },
  {
    href: "/glossary",
    label: "Finansal Sözlük & SPK Rehberi",
    icon: BookOpen,
  },
  {
    href: "/contact",
    label: "İletişim & Geri Bildirim",
    icon: MessageSquare,
  },
];

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [darkMode, setDarkMode] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"landing" | "dashboard">("landing");
  const [branding, setBranding] = useState({
    site_title: "Fon Güven & Şeffaflık",
    site_subtitle: "TÜBİTAK 2209-A Araştırma Platformu",
    site_logo_url: "",
  });
  const [syncInfo, setSyncInfo] = useState<any>(null);
  const [announcement, setAnnouncement] = useState<any>({
    enabled: true,
    text: "TÜBİTAK 2209-A Finansal Okuryazarlık ve Fon Algı Araştırması yayında. Testi çözerek seviyenizi görüntüleyin.",
    badge: "TÜBİTAK 2209-A",
    bg_color: "indigo",
    link_url: "/survey",
  });
  const [announcementDismissed, setAnnouncementDismissed] = useState(false);

  const loadBrandingAndSync = () => {
    apiFetch<any>("/api/public/settings")
      .then((res) => {
        if (res && res.site_title) {
          setBranding({
            site_title: res.site_title || "Fon Güven & Şeffaflık",
            site_subtitle:
              res.site_subtitle || "TÜBİTAK 2209-A Araştırma Platformu",
            site_logo_url: res.site_logo || res.site_logo_url || "",
          });
        }
      })
      .catch(() => {});

    apiFetch<any>("/api/public/sync-status")
      .then((res) => setSyncInfo(res))
      .catch(() => {});

    apiFetch<any>("/api/announcement")
      .then((res) => {
        if (res) setAnnouncement(res);
      })
      .catch(() => {});
  };

  useEffect(() => {
    const saved = localStorage.getItem("theme");
    if (saved === "dark") {
      setDarkMode(true);
      document.documentElement.classList.add("dark");
    }
    loadBrandingAndSync();

    const handleBrandingEvent = () => loadBrandingAndSync();
    window.addEventListener("branding-updated", handleBrandingEvent);

    const handleViewModeEvent = (ev: Event) => {
      const customEv = ev as CustomEvent<"landing" | "dashboard">;
      if (customEv.detail === "landing" || customEv.detail === "dashboard") {
        setViewMode(customEv.detail);
        try {
          sessionStorage.setItem("fg_view_mode", customEv.detail);
        } catch {}
      }
    };
    window.addEventListener("set-view-mode", handleViewModeEvent);

    try {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get("view") === "dashboard") {
        setViewMode("dashboard");
        sessionStorage.setItem("fg_view_mode", "dashboard");
      } else if (sp.get("view") === "landing") {
        setViewMode("landing");
        sessionStorage.setItem("fg_view_mode", "landing");
      } else {
        const storedMode = sessionStorage.getItem("fg_view_mode");
        if (storedMode === "dashboard") {
          setViewMode("dashboard");
        }
      }
    } catch {}

    // Render Free Tier Uyku Önleyici (Keep-Alive: Her 10 dakikada bir /api/health ping)
    const keepAliveTimer = window.setInterval(() => {
      apiFetch<any>("/api/health").catch(() => {});
    }, 10 * 60 * 1000);

    return () => {
      window.removeEventListener("branding-updated", handleBrandingEvent);
      window.removeEventListener("set-view-mode", handleViewModeEvent);
      window.clearInterval(keepAliveTimer);
    };
  }, []);

  // BÖLÜM 3: Sayfa Görüntülenme (PAGE_VIEW) ve Sayfada Kalma Süresi (TIME_ON_PAGE) Telemetrisi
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
      if (document.visibilityState === "hidden") {
        flushDuration();
      }
    };

    window.addEventListener("beforeunload", flushDuration);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      flushDuration();
      window.removeEventListener("beforeunload", flushDuration);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [pathname]);

  const toggleTheme = () => {
    const next = !darkMode;
    setDarkMode(next);
    if (next) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("theme", "light");
    }
  };

  const resolvedLogoSrc = branding.site_logo_url
    ? branding.site_logo_url.startsWith("http") ||
      branding.site_logo_url.startsWith("data:")
      ? branding.site_logo_url
      : `${API_BASE_URL}${branding.site_logo_url}`
    : "";

  const returnToLanding = () => {
    setMobileOpen(false);
    setViewMode("landing");
    try {
      sessionStorage.setItem("fg_view_mode", "landing");
    } catch {}
    window.dispatchEvent(new CustomEvent("set-view-mode", { detail: "landing" }));
    if (pathname !== "/") {
      router.push("/?view=landing");
    }
  };

  const enterDashboard = () => {
    setMobileOpen(false);
    setViewMode("dashboard");
    try {
      sessionStorage.setItem("fg_view_mode", "dashboard");
    } catch {}
    window.dispatchEvent(new CustomEvent("set-view-mode", { detail: "dashboard" }));
  };

  // Kullanıcı "/" (Ana Sayfa) üzerinde ve "landing" (Tanıtım Vitrini) modundaysa Sol Menü (Sidebar) ve App Header gizlenir
  const isLandingFullscreen = pathname === "/" && viewMode === "landing";

  if (isLandingFullscreen) {
    return (
      <div className="min-h-screen bg-[#121316] text-[#ededed]">
        {children}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#fafafa] dark:bg-[#121316] text-[#171717] dark:text-[#ededed]">
      {/* Masaüstü Yan Menü (Sidebar) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[264px] border-r border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0f1013] shrink-0">
        <div className="p-4 border-b border-black/[0.08] dark:border-white/[0.08] space-y-3">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            {resolvedLogoSrc ? (
              <img
                src={resolvedLogoSrc}
                alt={branding.site_title}
                className="w-8 h-8 rounded-lg object-contain bg-[#f4f4f5] dark:bg-[#191a1e] p-0.5 border border-black/[0.08] dark:border-white/[0.08] shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-lg bg-[#171717] dark:bg-[#ededed] flex items-center justify-center text-white dark:text-[#121316] font-mono text-xs font-semibold shrink-0">
                FG
              </div>
            )}
            <div className="min-w-0">
              <div className="font-semibold text-sm leading-tight text-[#171717] dark:text-[#ededed] truncate">
                {branding.site_title}
              </div>
              <div className="text-xs text-[#737373] dark:text-[#85858b] truncate mt-0.5">
                {branding.site_subtitle}
              </div>
            </div>
          </Link>

          <button
            type="button"
            onClick={returnToLanding}
            className="w-full h-8 flex items-center justify-between px-3 rounded-lg bg-[#f4f4f5] dark:bg-[#191a1e] border border-black/[0.08] dark:border-white/[0.08] hover:bg-[#eaeaec] dark:hover:bg-[#232428] text-xs font-medium text-[#525252] dark:text-[#a1a1a6] hover:text-[#171717] dark:hover:text-[#ededed] transition-colors"
          >
            <span className="flex items-center gap-2">
              <Home className="w-4 h-4 text-[#737373] dark:text-[#85858b]" strokeWidth={1.5} />
              <span>Tanıtım ekranına dön</span>
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-[#737373] dark:text-[#85858b]" strokeWidth={1.5} />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          <div className="px-2.5 pt-1 pb-2 text-xs text-[#737373] dark:text-[#85858b]">
            Modüller
          </div>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || (item.href === "/" && pathname === "/dashboard");
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={enterDashboard}
                className={`relative h-9 flex items-center gap-2.5 px-2.5 rounded-lg text-[13.5px] transition-colors ${
                  active
                    ? "bg-[#171717]/[0.06] dark:bg-white/[0.08] text-[#171717] dark:text-[#ededed] font-medium"
                    : "text-[#525252] dark:text-[#a1a1a6] hover:bg-[#171717]/[0.04] dark:hover:bg-white/[0.04] hover:text-[#171717] dark:hover:text-[#ededed]"
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-[#1d4ed8] dark:bg-[#3b82f6]"
                  />
                )}
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active
                      ? "text-[#1d4ed8] dark:text-[#3b82f6]"
                      : "text-[#737373] dark:text-[#85858b]"
                  }`}
                  strokeWidth={1.5}
                />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-black/[0.08] dark:border-white/[0.08] space-y-2.5 text-xs">
          <button
            type="button"
            onClick={toggleTheme}
            className="w-full h-9 flex items-center justify-between px-3 rounded-lg border border-black/[0.08] dark:border-white/[0.08] bg-[#f4f4f5] dark:bg-[#191a1e] hover:bg-[#eaeaec] dark:hover:bg-[#232428] text-xs font-medium text-[#171717] dark:text-[#ededed] transition-colors"
            title="Açık / Koyu Tema Değiştir"
          >
            <span className="flex items-center gap-2">
              {darkMode ? (
                <>
                  <Sun className="w-4 h-4 text-[#85858b] shrink-0" strokeWidth={1.5} />
                  <span>Açık tema</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-[#737373] shrink-0" strokeWidth={1.5} />
                  <span>Koyu tema</span>
                </>
              )}
            </span>
            <span className="font-mono text-[11px] text-[#737373] dark:text-[#85858b]">
              {darkMode ? "Koyu" : "Açık"}
            </span>
          </button>

          <div className="p-3 rounded-xl bg-[#fafafa] dark:bg-[#16171b] border border-black/[0.08] dark:border-white/[0.08] space-y-1.5">
            <div className="flex items-center gap-1.5 font-medium text-[#171717] dark:text-[#ededed]">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16a34a] dark:text-[#4cc38a] shrink-0" strokeWidth={1.5} />
              <span>Gerçek veri ilkesi</span>
            </div>
            <p className="text-[11px] text-[#525252] dark:text-[#85858b] leading-relaxed">
              Fon fiyatları TEFAS/PostgreSQL kayıtlarından, hukuki atıflar 6362 sayılı SPKn ve SPK tebliğlerinden beslenir.
            </p>
            {syncInfo?.database_state?.latest_price_date && (
              <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#737373] dark:text-[#85858b]">
                <RefreshCw className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                <span>
                  {syncInfo.database_state.latest_price_date} · {syncInfo.database_state.tracked_funds_count} fon
                </span>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Mobil Çekmece Menü */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-[#0f1013] h-full flex flex-col z-10 p-4 border-r border-black/[0.08] dark:border-white/[0.08]">
            <div className="pb-3 border-b border-black/[0.08] dark:border-white/[0.08] space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-[#171717] dark:text-[#ededed]">
                  {branding.site_title}
                </span>
                <button
                  onClick={() => setMobileOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-[#f4f4f5] dark:hover:bg-[#191a1e] text-[#525252] dark:text-[#a1a1a6]"
                  aria-label="Menüyü kapat"
                >
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
              <button
                type="button"
                onClick={returnToLanding}
                className="w-full h-9 flex items-center justify-between px-3 rounded-lg bg-[#f4f4f5] dark:bg-[#191a1e] border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium text-[#525252] dark:text-[#a1a1a6]"
              >
                <span className="flex items-center gap-2">
                  <Home className="w-4 h-4" strokeWidth={1.5} />
                  <span>Tanıtım ekranına dön</span>
                </span>
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>
            <nav className="flex-1 py-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href || (item.href === "/" && pathname === "/dashboard");
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={enterDashboard}
                    className={`h-9 flex items-center gap-2.5 px-3 rounded-lg text-sm transition-colors ${
                      active
                        ? "bg-[#171717]/[0.06] dark:bg-white/[0.08] text-[#171717] dark:text-[#ededed] font-medium"
                        : "text-[#525252] dark:text-[#a1a1a6] hover:bg-[#f4f4f5] dark:hover:bg-[#191a1e]"
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? "text-[#1d4ed8] dark:text-[#3b82f6]" : "text-[#737373] dark:text-[#85858b]"
                      }`}
                      strokeWidth={1.5}
                    />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
            <div className="pt-3 border-t border-black/[0.08] dark:border-white/[0.08]">
              <button
                type="button"
                onClick={toggleTheme}
                className="w-full h-9 flex items-center justify-between px-3 rounded-lg border border-black/[0.08] dark:border-white/[0.08] bg-[#f4f4f5] dark:bg-[#191a1e] text-xs font-medium text-[#171717] dark:text-[#ededed]"
              >
                <span className="flex items-center gap-2">
                  {darkMode ? (
                    <>
                      <Sun className="w-4 h-4 text-[#85858b]" strokeWidth={1.5} />
                      <span>Açık tema</span>
                    </>
                  ) : (
                    <>
                      <Moon className="w-4 h-4 text-[#737373]" strokeWidth={1.5} />
                      <span>Koyu tema</span>
                    </>
                  )}
                </span>
                <span className="font-mono text-[11px] text-[#737373] dark:text-[#85858b]">
                  {darkMode ? "Koyu" : "Açık"}
                </span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Ana İçerik Alanı */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Canlı Duyuru & Bilgi Bandı (Admin Kontrollü) */}
        {announcement?.enabled && !announcementDismissed && (
          <div className="bg-[#17181c] dark:bg-[#191a1e] text-[#ededed] text-xs py-2 px-4 lg:px-6 flex items-center justify-between gap-3 border-b border-white/[0.08] z-40">
            <Link
              href={announcement.link_url || "/survey"}
              className="flex items-center gap-2.5 hover:text-white min-w-0 flex-1 transition-colors"
            >
              <span className="px-2 py-0.5 rounded bg-white/[0.1] text-[#ededed] font-mono text-[11px] shrink-0">
                {announcement.badge || "TÜBİTAK 2209-A"}
              </span>
              <span className="truncate text-[#d4d4d8]">
                {String(announcement.text || "").replace(/[🎓🚀✨📊💎]/g, "").trim()}
              </span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0 text-[#a1a1a6]" strokeWidth={1.5} />
            </Link>
            <button
              type="button"
              onClick={() => setAnnouncementDismissed(true)}
              className="p-1 rounded hover:bg-white/10 shrink-0 text-[#a1a1a6] hover:text-white transition-colors"
              title="Kapat"
              aria-label="Duyuruyu kapat"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
        )}

        {/* Üst Bilgi Çubuğu (Header) */}
        <header className="h-14 border-b border-black/[0.08] dark:border-white/[0.08] bg-white/95 dark:bg-[#121316]/95 backdrop-blur px-4 lg:px-6 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-black/[0.08] dark:border-white/[0.08] text-[#525252] dark:text-[#a1a1a6]"
              aria-label="Menüyü Aç"
            >
              <Menu className="w-4 h-4" strokeWidth={1.5} />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm font-semibold text-[#171717] dark:text-[#ededed] flex items-center gap-2 truncate">
                {resolvedLogoSrc && (
                  <img
                    src={resolvedLogoSrc}
                    alt={branding.site_title}
                    className="w-5 h-5 rounded object-contain lg:hidden shrink-0"
                  />
                )}
                <span className="truncate">{branding.site_title}</span>
                <span className="text-[#737373] dark:text-[#85858b] font-normal hidden md:inline">
                  · {branding.site_subtitle}
                </span>
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-1 rounded-md bg-[#f4f4f5] dark:bg-[#191a1e] text-[#525252] dark:text-[#a1a1a6] border border-black/[0.08] dark:border-white/[0.08]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#16a34a] dark:bg-[#4cc38a]" />
              SPKn Md. 52-53 · TEFAS
            </span>
          </div>
        </header>

        {/* Sayfa İçeriği */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>

        {/* Sağ Alt Yüzen Mini-Anket Widget'ı */}
        <FloatingQuickPoll />
      </div>
    </div>
  );
}
