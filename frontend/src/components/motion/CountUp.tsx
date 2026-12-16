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
 * CountUp (React Bits): görünür olunca bir kez sayar (`once`), tr-TR biçimi, tabular-nums.
 * Değer sonradan değişirse (veri geldiğinde) yeniden hedefe tween eder.
 * reduced-motion'da doğrudan son değeri gösterir.
 */
export default function CountUp({
  to,
  from = 0,
  decimals = 0,
  duration = 1100,
  prefix = "",
  suffix = "",
  className = "",
  immediate = false,
}: CountUpProps) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState<number>(reduced ? to : from);
  const startedRef = useRef(false);
  const currentRef = useRef(from);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced || !Number.isFinite(to)) {
      setDisplay(to);
      currentRef.current = to;
      return;
    }

    let raf = 0;
    const run = () => {
      const start = performance.now();
      const origin = currentRef.current;
      const step = (now: number) => {
        const p = Math.min(1, (now - start) / duration);
        const v = origin + (to - origin) * easeOut(p);
        currentRef.current = v;
        setDisplay(v);
        if (p < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };

    if (startedRef.current || immediate) {
      startedRef.current = true;
      run();
      return () => cancelAnimationFrame(raf);
    }

    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          startedRef.current = true;
          io.disconnect();
          run();
        }
      },
      { threshold: 0.2 }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [to, duration, reduced, immediate]);

  const text = new Intl.NumberFormat("tr-TR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(display);

  return (
    <span ref={ref} className={`tabular-nums ${className}`}>
      {prefix}
      {text}
      {suffix}
    </span>
  );
}
