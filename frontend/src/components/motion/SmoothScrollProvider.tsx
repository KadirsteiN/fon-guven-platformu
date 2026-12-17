"use client";

import React, { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import Lenis from "lenis";
import { getGsap } from "./gsapClient";
import { prefersReducedMotion } from "./useReducedMotion";

/**
 * Global yumuşak kaydırma (Lenis) — GSAP ticker ile senkron.
 * - /admin rotasında ve prefers-reduced-motion ortamında devre dışı.
 * - İç kaydırmalı alanlar (data-lenis-prevent, overflow-y-auto, modal) Lenis'ten muaf.
 * - Rota değişiminde en üste anında döner ve ScrollTrigger yenilenir.
 */
export default function SmoothScrollProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const lenisRef = useRef<Lenis | null>(null);
  const disabled = pathname?.startsWith("/admin") ?? false;

  useEffect(() => {
    if (disabled || prefersReducedMotion()) return;

    const { gsap, ScrollTrigger } = getGsap();

    const lenis = new Lenis({
      lerp: 0.12,
      smoothWheel: true,
      autoRaf: false,
      prevent: (node: Element) =>
        !!node.closest(
          "[data-lenis-prevent], .overflow-y-auto, .overflow-auto, [role='dialog']"
        ),
    });
    lenisRef.current = lenis;

    lenis.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    let resizeTimer = 0;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && document.body) {
      ro = new ResizeObserver(() => {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => {
          lenis.resize();
          ScrollTrigger.refresh();
        }, 120);
      });
      ro.observe(document.body);
    }

    return () => {
      window.clearTimeout(resizeTimer);
      ro?.disconnect();
      gsap.ticker.remove(tick);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [disabled]);

  useEffect(() => {
    if (lenisRef.current) {
      lenisRef.current.scrollTo(0, { immediate: true });
    } else {
      window.scrollTo(0, 0);
    }
    const { ScrollTrigger } = getGsap();
    const id = window.requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => window.cancelAnimationFrame(id);
  }, [pathname]);

  return <>{children}</>;
}
