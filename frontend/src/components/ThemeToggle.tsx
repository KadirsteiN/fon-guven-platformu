"use client";

import React, { useEffect, useState } from "react";
import { Sun, Moon } from "lucide-react";

/** Tema altyapısı değişmedi: `dark` sınıfı + localStorage "theme". */
export function useTheme() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  const toggle = () => {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("theme", next ? "dark" : "light");
    } catch {}
    setDark(next);
  };

  return { dark, toggle };
}

export default function ThemeToggle({
  variant = "row",
  className = "",
}: {
  variant?: "row" | "icon";
  className?: string;
}) {
  const { dark, toggle } = useTheme();
  const Icon = dark ? Sun : Moon;

  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={toggle}
        aria-label={dark ? "Açık temaya geç" : "Koyu temaya geç"}
        className={`h-9 w-9 inline-flex items-center justify-center rounded-lg border border-black/[0.1] dark:border-white/[0.1] text-[#525252] dark:text-[#9aa4b2] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors ${className}`}
      >
        <Icon className="w-4 h-4" strokeWidth={1.5} />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className={`w-full h-9 flex items-center justify-between px-3 rounded-lg border border-black/[0.08] dark:border-white/[0.08] bg-[#eeeeea] dark:bg-[#101722] hover:bg-[#e6e6e1] dark:hover:bg-[#151e2c] text-xs font-medium text-[#171717] dark:text-[#e8ebf0] transition-colors ${className}`}
    >
      <span className="flex items-center gap-2">
        <Icon className="w-4 h-4 text-[#737373] dark:text-[#7b8696]" strokeWidth={1.5} />
        <span>{dark ? "Açık tema" : "Koyu tema"}</span>
      </span>
      <span className="font-mono text-[11px] text-[#737373] dark:text-[#7b8696]">
        {dark ? "Koyu" : "Açık"}
      </span>
    </button>
  );
}
