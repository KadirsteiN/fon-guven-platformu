"use client";

import React, { useMemo } from "react";
import { useReducedMotion } from "./useReducedMotion";

interface BlurTextProps {
  text: string;
  className?: string;
  /** Kelime başına gecikme (ms). Küçük tutulur: LCP dostu. */
  delay?: number;
  as?: "h1" | "h2" | "h3" | "p" | "span";
}

/**
 * BlurText (React Bits fikrinden): kelime kelime blur'dan netliğe geçiş.
 * Saf CSS animasyonu (GSAP ile aynı DOM'u paylaşmaz); toplam süre ~600ms'yi geçmez.
 * Metin SSR'da DOM'da bulunur (SEO/LCP), prefers-reduced-motion'da animasyon yok.
 */
export default function BlurText({
  text,
  className = "",
  delay = 25,
  as = "h1",
}: BlurTextProps) {
  const reduced = useReducedMotion();
  const words = useMemo(() => text.split(" "), [text]);
  const Tag = as as React.ElementType;

  return (
    <Tag
      className={`break-words [overflow-wrap:anywhere] [text-wrap:balance] ${className}`}
      aria-label={text}
    >
      {words.map((word, i) => (
        <React.Fragment key={`${word}-${i}`}>
          <span
            aria-hidden="true"
            className={
              reduced
                ? "inline-block max-w-full break-words"
                : "inline-block max-w-full break-words fg-blur-word"
            }
            style={reduced ? undefined : { animationDelay: `${i * delay}ms` }}
          >
            {word}
          </span>
          {i < words.length - 1 ? " " : ""}
        </React.Fragment>
      ))}
    </Tag>
  );
}
