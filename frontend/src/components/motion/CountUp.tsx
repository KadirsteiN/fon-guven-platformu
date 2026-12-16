"use client";

import React, { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "./useReducedMotion";

interface CountUpProps {
  /** Gerçek (API'den gelen) hedef değer. */
  to: number;
  from?: number;
  decimals?: number;
  /** ms */
  duration?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
  /** Sayfa açılışında görünürlük beklemeden anında saymaya başla. */
  immediate?: boolean;
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * CountUp (React Bits): beklemeden anında hedefe sayar, tr-TR biçimi, tabular-nums.
 * Değer sonradan değişirse (veri geldiğinde) gecikmesiz yeni hedefe tween eder.
 * reduced-motion'da doğrudan son değeri gösterir (0ms).
 */
export default function CountUp({
  to,
  from = 0,
  decimals = 0,
  duration = 450,
  prefix = "",
  suffix = "",
  className = "",
}: CountUpProps) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState<number>(reduced ? to : from);
  const currentRef = useRef(from);

  useEffect(() => {
    if (reduced || !Number.isFinite(to) || duration <= 0) {
      currentRef.current = to;
      setDisplay(to);
      return;
    }

    if (currentRef.current === to) {
      setDisplay(to);
      return;
    }

    let raf = 0;
    const start = performance.now();
    const origin = currentRef.current;

    const step = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const v = p >= 1 ? to : origin + (to - origin) * easeOut(p);
      currentRef.current = v;
      setDisplay(v);
      if (p < 1) {
        raf = requestAnimationFrame(step);
      }
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, duration, reduced]);

  const text = new Intl.NumberFormat("tr-TR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(display);

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {text}
      {suffix}
    </span>
  );
}
