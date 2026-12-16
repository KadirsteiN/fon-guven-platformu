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
 * CountUp (React Bits): görünür alana girince bir kez sayar, tr-TR biçimi, tabular-nums.
 * Değer sonradan değişirse (veri geldiğinde) gecikmesiz yeni hedefe tween eder.
 * `immediate` verilirse scroll beklemeden anında sayar.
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

    if (reduced || !Number.isFinite(to) || duration <= 0) {
      currentRef.current = to;
      setDisplay(to);
      return;
    }

    let raf = 0;
    const run = () => {
      if (currentRef.current === to) {
        setDisplay(to);
        return;
      }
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
      { threshold: 0.05 }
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
