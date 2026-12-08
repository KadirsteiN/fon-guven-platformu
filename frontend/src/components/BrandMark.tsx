"use client";

import React, { useEffect, useState } from "react";
import { API_BASE_URL, apiFetch } from "@/lib/api";
import { sanitizePublicText } from "@/lib/publicText";

export interface Branding {
  site_title: string;
  site_subtitle: string;
  site_logo_url: string;
}

const DEFAULT_BRANDING: Branding = {
  site_title: "Fon Güven",
  site_subtitle: "TEFAS fon analizi ve şeffaflık",
  site_logo_url: "",
};

/** Admin'den yönetilen marka ayarlarını okur (metinler kullanıcıya açık biçimde temizlenir). */
export function useBranding(): Branding {
  const [branding, setBranding] = useState<Branding>(DEFAULT_BRANDING);

  useEffect(() => {
    const load = () => {
      apiFetch<any>("/api/public/settings")
        .then((res) => {
          if (res && res.site_title) {
            setBranding({
              site_title: sanitizePublicText(res.site_title) || DEFAULT_BRANDING.site_title,
              site_subtitle:
                sanitizePublicText(res.site_subtitle) || DEFAULT_BRANDING.site_subtitle,
              site_logo_url: res.site_logo || res.site_logo_url || "",
            });
          }
        })
        .catch(() => {});
    };
    load();
    window.addEventListener("branding-updated", load);
    return () => window.removeEventListener("branding-updated", load);
  }, []);

  return branding;
}

/** Yüklenen logo korunur; yoksa düz (gradient'siz) kalkan işareti. */
export default function BrandMark({
  logoUrl,
  alt,
  size = 32,
}: {
  logoUrl?: string;
  alt: string;
  size?: number;
}) {
  const src = logoUrl
    ? logoUrl.startsWith("http") || logoUrl.startsWith("data:")
      ? logoUrl
      : `${API_BASE_URL}${logoUrl}`
    : "";

  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={alt}
        style={{ width: size, height: size }}
        className="rounded-lg object-contain bg-white dark:bg-[#101722] p-0.5 border border-black/[0.08] dark:border-white/[0.08] shrink-0"
      />
    );
  }

  return (
    <span
      style={{ width: size, height: size }}
      className="rounded-lg bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018] inline-flex items-center justify-center shrink-0"
      role="img"
      aria-label={alt}
    >
      <svg viewBox="0 0 24 24" width={size * 0.58} height={size * 0.58} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6L12 3Z" />
        <path d="m9 12 2.2 2.2L15.5 10" />
      </svg>
    </span>
  );
}
