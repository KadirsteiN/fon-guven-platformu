"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  BarChart3,
  BookOpen,
  Compass,
  FlaskConical,
  HeartPulse,
  Inbox,
  Lock,
  LogOut,
  Menu,
  Scale,
  Settings,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { clearAdminToken } from "@/lib/api";
import BrandMark, { useBranding } from "@/components/BrandMark";
import ThemeToggle from "@/components/ThemeToggle";

interface AdminNavItem {
  href: string;
  label: string;
  icon: React.ElementType;
  exact?: boolean;
}

const OPERATIONS_NAV: AdminNavItem[] = [
  {
    href: "/admin",
    label: "Sistem Sağlığı & Zamanlayıcı",
    icon: HeartPulse,
    exact: true,
  },
  {
    href: "/admin/pipeline",
    label: "14 Adımlı Kontrol Odası",
    icon: Activity,
  },
  {
    href: "/admin/quarantine",
    label: "Karantina Kutusu",
    icon: ShieldAlert,
  },
  {
    href: "/admin/audit-reports",
    label: "TEFAS Denetim Raporları",
    icon: ShieldCheck,
  },
];

const PLATFORM_NAV: AdminNavItem[] = [
  { href: "/admin/funds", label: "Fon Havuzu", icon: Compass },
  { href: "/admin/bulletins", label: "Bültenler", icon: BookOpen },
  { href: "/admin/research", label: "Araştırma & Anket", icon: FlaskConical },
  { href: "/admin/inbox", label: "Gelen Kutusu", icon: Inbox },
  { href: "/admin/settings", label: "Site Ayarları", icon: Settings },
  { href: "/admin/legal", label: "Yasal & SPK", icon: Scale },
  { href: "/admin/telemetry", label: "Telemetri", icon: BarChart3 },
];

export default function AdminShell({
  title,
  subtitle,
  actions,
  authError,
  openQuarantineCount,
  children,
}: {
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  authError?: string | null;
  openQuarantineCount?: number | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname() || "/admin";
  const router = useRouter();
  const branding = useBranding();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const isActive = (item: AdminNavItem) => {
    if (item.exact) return pathname === item.href;
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  };

  const handleLogout = () => {
    clearAdminToken();
    router.push("/admin/login");
  };

  const derivedTitle =
    title ||
    OPERATIONS_NAV.find((n) => isActive(n))?.label ||
    PLATFORM_NAV.find((n) => isActive(n))?.label ||
    "Operasyon Merkezi";

  const renderNavItem = (item: AdminNavItem, compact = false) => {
    const active = isActive(item);
    const Icon = item.icon;
    const isQuarantine = item.href === "/admin/quarantine";

    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={`relative flex items-center justify-between gap-2 rounded-lg transition-colors ${
          compact ? "h-8 px-2.5 text-[12.5px]" : "h-9 px-2.5 text-[13px]"
        } ${
          active
            ? "bg-[#171717]/[0.07] dark:bg-white/[0.09] text-[#171717] dark:text-[#e8ebf0] font-semibold"
            : "text-[#525252] dark:text-[#9aa4b2] hover:bg-[#171717]/[0.04] dark:hover:bg-white/[0.04] hover:text-[#171717] dark:hover:text-[#e8ebf0]"
        }`}
      >
        {active && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-r bg-[#1d4ed8] dark:bg-[#5b9cff]"
          />
        )}
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon
            className={`shrink-0 ${compact ? "w-3.5 h-3.5" : "w-4 h-4"} ${
              active
                ? "text-[#1d4ed8] dark:text-[#5b9cff]"
                : "text-[#737373] dark:text-[#7b8696]"
            }`}
            strokeWidth={1.6}
          />
          <span className="truncate">{item.label}</span>
        </span>
        {isQuarantine &&
          typeof openQuarantineCount === "number" &&
          openQuarantineCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums font-semibold bg-[#c2410c] text-white shrink-0">
              {openQuarantineCount}
            </span>
          )}
      </Link>
    );
  };

  const SidebarContent = (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-black/[0.08] dark:border-white/[0.08] space-y-3">
        <Link href="/admin" className="flex items-center gap-2.5 min-w-0">
          <BrandMark
            logoUrl={branding.site_logo_url}
            alt={branding.site_title}
            size={32}
          />
          <div className="min-w-0">
            <div className="text-sm font-semibold leading-tight text-[#171717] dark:text-[#e8ebf0] truncate">
              {branding.site_title}
            </div>
            <div className="text-[11px] font-mono text-[#1d4ed8] dark:text-[#5b9cff] truncate mt-0.5">
              Operasyon Merkezi
            </div>
          </div>
        </Link>
        <Link
          href="/dashboard"
          className="w-full h-8 flex items-center justify-between px-2.5 rounded-lg bg-[#f6f6f3] dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] hover:bg-[#ecece7] dark:hover:bg-[#162030] text-xs font-medium text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0] transition-colors"
        >
          <span className="flex items-center gap-2">
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.6} />
            <span>Platforma Dön</span>
          </span>
          <span className="text-[10px] font-mono text-[#737373] dark:text-[#7b8696]">
            /dashboard
          </span>
        </Link>
      </div>

      <nav
        data-lenis-prevent
        aria-label="Yönetim navigasyonu"
        className="flex-1 overflow-y-auto overscroll-contain p-3 space-y-5"
      >
        <div className="space-y-1">
          <div className="px-2.5 pb-1 text-[11px] font-semibold text-[#737373] dark:text-[#7b8696]">
            Operasyon Merkezi
          </div>
          <div className="space-y-0.5">
            {OPERATIONS_NAV.map((item) => renderNavItem(item, false))}
          </div>
        </div>

        <div className="space-y-1 pt-3 border-t border-black/[0.06] dark:border-white/[0.06]">
          <div className="px-2.5 pb-1 text-[11px] font-semibold text-[#737373] dark:text-[#7b8696]">
            Platform Yönetimi
          </div>
          <div className="space-y-0.5">
            {PLATFORM_NAV.map((item) => renderNavItem(item, true))}
          </div>
        </div>
      </nav>

      <div className="p-3 border-t border-black/[0.08] dark:border-white/[0.08] space-y-2">
        <ThemeToggle />
        <button
          type="button"
          onClick={handleLogout}
          className="w-full h-9 px-3 rounded-lg border border-[#b42318]/25 bg-[#b42318]/[0.04] hover:bg-[#b42318]/[0.09] text-xs font-medium text-[#b42318] dark:text-[#f0706a] inline-flex items-center justify-center gap-2 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" strokeWidth={1.6} />
          <span>Oturumu Kapat</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#f6f6f3] dark:bg-[#0b1018] text-[#171717] dark:text-[#e8ebf0]">
      {/* Masaüstü Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[268px] lg:sticky lg:top-0 lg:h-screen border-r border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#080c13] shrink-0">
        {SidebarContent}
      </aside>

      {/* Mobil Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Yönetim menüsü"
        >
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] h-full bg-white dark:bg-[#080c13] border-r border-black/[0.08] dark:border-white/[0.08] z-10 flex flex-col">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Menüyü kapat"
              className="absolute right-3 top-3 p-1.5 rounded-lg border border-black/[0.08] dark:border-white/[0.08] text-[#525252] dark:text-[#9aa4b2] bg-white dark:bg-[#101722] z-10"
            >
              <X className="w-4 h-4" />
            </button>
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Ana Alan */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 sticky top-0 z-30 border-b border-black/[0.08] dark:border-white/[0.08] bg-[#f6f6f3]/92 dark:bg-[#0b1018]/92 backdrop-blur px-4 lg:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Menüyü aç"
              className="lg:hidden h-9 w-9 inline-flex items-center justify-center rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-white dark:bg-[#101722] text-[#525252] dark:text-[#9aa4b2]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm font-semibold text-[#171717] dark:text-[#e8ebf0] truncate">
                {derivedTitle}
              </h1>
              {subtitle && (
                <p className="hidden sm:block text-[11px] text-[#737373] dark:text-[#7b8696] truncate">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {actions}
            {typeof openQuarantineCount === "number" &&
              openQuarantineCount > 0 &&
              pathname !== "/admin/quarantine" && (
                <Link
                  href="/admin/quarantine"
                  className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[#c2410c]/35 bg-[#c2410c]/[0.08] text-[11px] font-medium text-[#c2410c] dark:text-[#fb923c] hover:bg-[#c2410c]/[0.14] transition-colors"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span className="font-mono tabular-nums">
                    {openQuarantineCount} Karantina
                  </span>
                </Link>
              )}
            <Link
              href="/dashboard"
              className="hidden md:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-white dark:bg-[#101722] text-[11px] font-medium text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0] transition-colors"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Platforma Dön</span>
            </Link>
            <div className="hidden sm:block">
              <ThemeToggle variant="icon" className="h-8 w-8" />
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Oturumu Kapat"
              aria-label="Oturumu Kapat"
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#b42318]/25 text-[#b42318] dark:text-[#f0706a] hover:bg-[#b42318]/[0.08] transition-colors lg:hidden"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1600px] mx-auto p-4 sm:p-6 lg:p-7 min-w-0">
          {authError ? (
            <div className="max-w-lg mx-auto mt-10 p-6 rounded-2xl border border-[#b42318]/30 bg-white dark:bg-[#101722] space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#b42318]/10 text-[#b42318] dark:text-[#f0706a] flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-[#171717] dark:text-[#e8ebf0]">
                    Yönetici Oturumu Gerekli
                  </h2>
                  <p className="text-xs leading-relaxed text-[#525252] dark:text-[#9aa4b2]">
                    {authError}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <Link
                  href="/admin/login"
                  className="inline-flex items-center h-9 px-4 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-medium transition-colors"
                >
                  Admin Girişine Git
                </Link>
                <Link
                  href="/dashboard"
                  className="inline-flex items-center h-9 px-4 rounded-lg border border-black/[0.12] dark:border-white/[0.12] text-xs font-medium text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0]"
                >
                  Platforma Dön
                </Link>
              </div>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
