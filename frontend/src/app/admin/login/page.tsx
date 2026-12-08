"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, ArrowRight, Lock } from "lucide-react";
import { apiFetch, setAdminToken } from "@/lib/api";
import BrandMark, { useBranding } from "@/components/BrandMark";
import ThemeToggle from "@/components/ThemeToggle";
import { btnPrimary } from "@/components/ui";

export default function AdminLoginPage() {
  const router = useRouter();
  const branding = useBranding();
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ status: string; token: string }>(
        "/api/admin/login",
        {
          method: "POST",
          body: JSON.stringify({ password }),
        }
      );
      if (res.token) {
        setAdminToken(res.token);
        router.push("/admin");
      }
    } catch (err: any) {
      setError(
        err.message?.replace("API Hatası (/api/admin/login): ", "") ||
          "Giriş doğrulanamadı."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between px-4 py-6">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-2 text-xs font-medium text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Platforma dön</span>
        </Link>
        <ThemeToggle variant="icon" />
      </header>

      <main className="w-full max-w-sm mx-auto my-auto py-8">
        <div className="p-7 rounded-2xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-6">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <BrandMark
                logoUrl={branding.site_logo_url}
                alt={branding.site_title}
                size={32}
              />
              <div>
                <div className="text-sm font-semibold text-[#171717] dark:text-[#e8ebf0]">
                  {branding.site_title}
                </div>
                <div className="text-xs font-mono text-[#737373] dark:text-[#7b8696]">
                  Yönetim paneli girişi
                </div>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-[#525252] dark:text-[#9aa4b2]">
              TEFAS veri havuzu, bülten ve sözlük yönetimi, araştırma istatistikleri ve sistem yedekleme araçlarına erişmek için yönetici parolanızı girin.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-[#b42318]/[0.06] border border-[#b42318]/30 text-xs text-[#b42318] dark:text-[#f0706a] flex items-start gap-2">
              <AlertCircle
                className="w-4 h-4 shrink-0 mt-0.5"
                strokeWidth={1.5}
              />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label
                htmlFor="admin-password"
                className="block text-xs font-medium text-[#525252] dark:text-[#9aa4b2] mb-1.5"
              >
                Yönetici parolası
              </label>
              <div className="relative">
                <Lock
                  className="w-4 h-4 text-[#737373] absolute left-3 top-3"
                  strokeWidth={1.5}
                />
                <input
                  id="admin-password"
                  type="password"
                  required
                  autoFocus
                  placeholder="••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-10 pl-9 pr-3.5 rounded-lg border border-black/[0.12] dark:border-white/[0.12] bg-[#f6f6f3] dark:bg-[#0b1018] text-sm text-[#171717] dark:text-[#e8ebf0] focus:outline-none focus:border-[#1d4ed8] dark:focus:border-[#5b9cff]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className={`${btnPrimary} w-full`}
            >
              <span>{loading ? "Doğrulanıyor" : "Yönetim paneline gir"}</span>
              <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </form>
        </div>
      </main>

      <div className="text-center text-[11px] font-mono text-[#737373] dark:text-[#7b8696]">
        Yetkisiz giriş denemeleri güvenlik kalkanı tarafından kaydedilir
      </div>
    </div>
  );
}
