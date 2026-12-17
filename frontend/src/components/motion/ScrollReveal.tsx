"use client";

import React, { useEffect, useRef } from "react";
import { prefersReducedMotion } from "./useReducedMotion";

interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
  /** İçindeki `[data-reveal]` öğeleri arasındaki kademe gecikmesi (saniye). */
  stagger?: number;
  /** Geriye dönük uyumluluk için tutulur; dikey hareket CSS (.fg-sr-item) ile yönetilir. */
  y?: number;
}

/**
 * ScrollReveal: Saf CSS transition + native IntersectionObserver ile güvenilir kaydırma efekti.
 * - Asenkron veri yüklemeleri ve Lenis yumuşak kaydırma ile koordinat kayması yaşamaz.
 * - Masaüstü ve mobilde aynı akıcı 720ms cubic-bezier(0.22, 1, 0.36, 1) süzülme efektini verir.
 * - prefers-reduced-motion'da hiçbir şey gizlenmez.
 */
export default function ScrollReveal({
  children,
  className = "",
  stagger = 0.09,
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;

    const items = el.querySelectorAll<HTMLElement>("[data-reveal]");
    const targets: HTMLElement[] = items.length ? Array.from(items) : [el];
    const hiddenTargets: HTMLElement[] = [];

    for (const node of targets) {
      const rect = node.getBoundingClientRect();
      // Sayfa ortasında yenilendiyse üstte kalan öğeleri gizleme
      if (rect.bottom < 0) {
        node.classList.remove("fg-sr-item");
        node.classList.add("is-visible");
        continue;
      }
      node.classList.add("fg-sr-item");
      node.classList.remove("is-visible");
      hiddenTargets.push(node);
    }

    if (!hiddenTargets.length) return;

    const staggerMs = Math.round(stagger * 1000);
    const revealNodes = (nodes: HTMLElement[]) => {
      nodes.forEach((node, idx) => {
        if (node.classList.contains("is-visible")) return;
        const delay = Math.min(idx * staggerMs, 360);
        node.style.transitionDelay = `${delay}ms`;
        window.requestAnimationFrame(() => {
          node.classList.add("is-visible");
        });
      });
    };

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          const entering = entries
            .filter((e) => e.isIntersecting)
            .map((e) => e.target as HTMLElement);
          if (entering.length) {
            revealNodes(entering);
            for (const node of entering) io?.unobserve(node);
          }
        },
        {
          threshold: 0.08,
          rootMargin: "0px 0px -60px 0px",
        }
      );
      for (const node of hiddenTargets) io.observe(node);
    } else {
      revealNodes(hiddenTargets);
    }

    // Hızlı kaydırma veya anchor (#) atlaması için pasif güvenlik kontrolü
    const onScrollSafety = () => {
      const vh = window.innerHeight || 800;
      const ready: HTMLElement[] = [];
      for (const node of hiddenTargets) {
        if (node.classList.contains("is-visible")) continue;
        const rect = node.getBoundingClientRect();
        if (rect.top < vh - 40) {
          ready.push(node);
          io?.unobserve(node);
        }
      }
      if (ready.length) revealNodes(ready);
    };

    // İlk açılışta halihazırda ekranda olan öğeleri bir kare sonra yumuşakça aç
    const initTimer = window.setTimeout(onScrollSafety, 60);
    window.addEventListener("scroll", onScrollSafety, { passive: true });

    return () => {
      window.clearTimeout(initTimer);
      window.removeEventListener("scroll", onScrollSafety);
      io?.disconnect();
    };
  }, [stagger]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
