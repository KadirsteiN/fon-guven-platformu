"use client";

import React, { useEffect, useState } from "react";
import { ShieldCheck, Loader2 } from "lucide-react";
import { API_BASE_URL, apiFetch } from "@/lib/api";

interface SplashSettingsResponse {
  splash_enabled: boolean;
  splash_duration_ms: number;
  splash_quotes: string[];
  site_title?: string;
  site_subtitle?: string;
  site_logo_url?: string;
}

const DEFAULT_FALLBACK_QUOTES: string[] = [
  "Finansta en değerli sermaye doğru ve doğrulanabilir bilgidir.",
  "Yatırımlarınızı sloganlara değil, resmi kanıtlara dayandırın.",
  "Şeffaflık güveni, bilinçli çeşitlendirme ise geleceği korur.",
  "Geçmiş getiri bir teminat değildir; ancak finansal okuryazarlık kalıcı bir güçtür.",
  "Büyük birikimler, küçük ve disiplinli adımlarla inşa edilir.",
];

export default function SplashScreen() {
  const [shouldRender, setShouldRender] = useState<boolean>(true);
  const [fadingOut, setFadingOut] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(12);

  const [siteTitle, setSiteTitle] = useState<string>("Fon Güven & Şeffaflık");
  const [siteSubtitle, setSiteSubtitle] = useState<string>(
    "TÜBİTAK 2209-A Araştırma Platformu"
  );
  const [siteLogoUrl, setSiteLogoUrl] = useState<string>("");
  const [selectedQuote, setSelectedQuote] = useState<string>(
    DEFAULT_FALLBACK_QUOTES[0]
  );

  useEffect(() => {
    // İlk açılışta rastgele bir varsayılan söz seç
    const initialIdx = Math.floor(
      Math.random() * DEFAULT_FALLBACK_QUOTES.length
    );
    setSelectedQuote(DEFAULT_FALLBACK_QUOTES[initialIdx]);

    let fadeTimer: ReturnType<typeof setTimeout> | null = null;
    let unmountTimer: ReturnType<typeof setTimeout> | null = null;
    let progressInterval: ReturnType<typeof setInterval> | null = null;

    const runSplash = async () => {
      let durationMs = 2200;
      let enabled = true;

      try {
        const data = await apiFetch<SplashSettingsResponse>(
          "/api/public/splash-settings"
        );
        enabled = data.splash_enabled !== false;
        durationMs =
          typeof data.splash_duration_ms === "number" &&
          data.splash_duration_ms >= 500
            ? data.splash_duration_ms
            : 2200;

        if (data.site_title) setSiteTitle(data.site_title);
        if (data.site_subtitle) setSiteSubtitle(data.site_subtitle);
        if (data.site_logo_url !== undefined)
          setSiteLogoUrl(data.site_logo_url || "");

        if (Array.isArray(data.splash_quotes) && data.splash_quotes.length > 0) {
          const randomIndex = Math.floor(
            Math.random() * data.splash_quotes.length
          );
          setSelectedQuote(data.splash_quotes[randomIndex]);
        }
      } catch {
        // Backend erişilemezse varsayılanlarla devam et
      }

      if (!enabled) {
        setShouldRender(false);
        return;
      }

      setShouldRender(true);
      setFadingOut(false);
      setProgress(18);

      const stepMs = Math.max(40, Math.floor(durationMs / 22));
      progressInterval = setInterval(() => {
        setProgress((prev) => (prev < 96 ? prev + 4 : 100));
      }, stepMs);

      fadeTimer = setTimeout(() => {
        setProgress(100);
        setFadingOut(true);
      }, durationMs);

      unmountTimer = setTimeout(() => {
        setShouldRender(false);
      }, durationMs + 700);
    };

    runSplash();

    const handlePreview = () => {
      if (fadeTimer) clearTimeout(fadeTimer);
      if (unmountTimer) clearTimeout(unmountTimer);
      if (progressInterval) clearInterval(progressInterval);
      runSplash();
    };

    window.addEventListener("preview-splash-screen", handlePreview);

    return () => {
      if (fadeTimer) clearTimeout(fadeTimer);
      if (unmountTimer) clearTimeout(unmountTimer);
      if (progressInterval) clearInterval(progressInterval);
      window.removeEventListener("preview-splash-screen", handlePreview);
    };
  }, []);

  if (!shouldRender) {
    return null;
  }

  const resolvedLogoUrl = siteLogoUrl
    ? siteLogoUrl.startsWith("http")
      ? siteLogoUrl
      : `${API_BASE_URL}${siteLogoUrl}`
    : "";

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-between px-6 py-12 select-none bg-[#fafafa] dark:bg-[#121316] transition-opacity duration-500 ${
        fadingOut ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
    >
      {/* Üst Kurumsal Bilgi */}
      <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white dark:bg-[#191a1e] border border-black/[0.08] dark:border-white/[0.08]">
        <ShieldCheck className="w-4 h-4 text-[#1d4ed8] dark:text-[#3b82f6]" strokeWidth={1.5} />
        <span className="text-xs font-mono text-[#525252] dark:text-[#a1a1a6]">
          SPK · TEFAS · KAP doğrulamalı mimari
        </span>
      </div>

      {/* Merkez Amblem, Başlık ve İlke Metni */}
      <div className="max-w-xl w-full flex flex-col items-center text-center my-auto space-y-6">
        <div className="w-16 h-16 rounded-2xl bg-[#171717] dark:bg-[#ededed] border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center overflow-hidden">
          {resolvedLogoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={resolvedLogoUrl}
              alt={siteTitle}
              className="w-full h-full object-contain p-2 bg-white dark:bg-[#191a1e]"
            />
          ) : (
            <span className="text-xl font-mono font-semibold text-white dark:text-[#121316]">
              FG
            </span>
          )}
        </div>

        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#ededed]">
            {siteTitle}
          </h1>
          <p className="text-sm text-[#525252] dark:text-[#a1a1a6]">
            {siteSubtitle}
          </p>
        </div>

        <div className="w-full px-6 py-5 rounded-xl bg-white dark:bg-[#191a1e] border border-black/[0.08] dark:border-white/[0.08] text-left border-l-2 border-l-[#1d4ed8] dark:border-l-[#3b82f6]">
          <div className="text-xs font-mono text-[#737373] dark:text-[#85858b] mb-2">
            Finansal okuryazarlık ilkesi
          </div>
          <blockquote className="text-sm sm:text-base text-[#171717] dark:text-[#ededed] leading-relaxed">
            “{selectedQuote}”
          </blockquote>
        </div>
      </div>

      {/* Alt Yüklenme Göstergesi */}
      <div className="w-full max-w-sm flex flex-col items-center space-y-2.5">
        <div className="w-full h-1 rounded-full bg-black/[0.08] dark:bg-white/[0.08] overflow-hidden">
          <div
            className="h-full bg-[#1d4ed8] dark:bg-[#3b82f6] transition-transform duration-200 origin-left"
            style={{ transform: `scaleX(${Math.min(100, Math.max(10, progress)) / 100})` }}
          />
        </div>
        <div className="flex items-center justify-center gap-2 text-xs text-[#737373] dark:text-[#85858b]">
          <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
          <span>Finansal veriler doğrulanıyor</span>
        </div>
      </div>
    </div>
  );
}
