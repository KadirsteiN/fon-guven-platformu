"use client";

import React, { useEffect, useRef } from "react";
import { getGsap } from "./gsapClient";
import { prefersReducedMotion } from "./useReducedMotion";

interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
  /** İçindeki `[data-reveal]` öğeleri sırayla gösterilir; yoksa kapsayıcı tek parça gösterilir. */
  stagger?: number;
  /** Başlangıç Y kayması (px). Yalnızca transform + opacity animasyonlanır. */
  y?: number;
}

/**
 * ScrollReveal: GSAP ScrollTrigger ile bölüm girişi (fade + hafif yükselme).
 * - gsap.context + ctx.revert() ile sızıntı yok.
 * - Sadece transform/opacity; reduced-motion'da hiçbir şey yapmaz (içerik hep görünür).
 * - Aynı öğe başka bir animasyon motoru tarafından kontrol edilmemelidir.
 */
export default function ScrollReveal({
  children,
  className = "",
  stagger = 0.07,
  y = 12,
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    const { gsap, ScrollTrigger } = getGsap();

    let io: IntersectionObserver | null = null;
    const revealed = new WeakSet<Element>();

    const ctx = gsap.context(() => {
      const items = el.querySelectorAll<HTMLElement>("[data-reveal]");
      const targets: Element[] = items.length ? Array.from(items) : [el];
      const vh = window.innerHeight || 800;

      const inView: Element[] = [];
      const below: Element[] = [];

      for (const node of targets) {
        const rect = node.getBoundingClientRect();
        if (rect.bottom < 0) {
          // Zaten üstte kalmış öğe: görünür kalsın
          revealed.add(node);
        } else if (rect.top < vh * 0.92) {
          inView.push(node);
        } else {
          below.push(node);
        }
      }

      const revealBatch = (batch: Element[], dur = 0.65) => {
        const pending = batch.filter((n) => !revealed.has(n));
        if (!pending.length) return;
        for (const n of pending) revealed.add(n);
        gsap.to(pending, {
          opacity: 1,
          y: 0,
          duration: dur,
          ease: "power2.out",
          stagger,
          overwrite: "auto",
          clearProps: "transform",
        });
      };

      if (inView.length) {
        gsap.set(inView, { opacity: 0, y });
        revealBatch(inView, 0.55);
      }

      if (below.length) {
        gsap.set(below, { opacity: 0, y });

        ScrollTrigger.batch(below, {
          start: "top 90%",
          once: true,
          onEnter: (batch) => revealBatch(batch),
          onEnterBack: (batch) => revealBatch(batch),
        });

        // Hızlı kaydırma veya sayfa ortasına atlamada öğelerin takılmasını önleyen güvenlik gözlemcisi
        if (typeof IntersectionObserver !== "undefined") {
          io = new IntersectionObserver(
            (entries) => {
              const hit = entries
                .filter((e) => e.isIntersecting && !revealed.has(e.target))
                .map((e) => e.target);
              if (hit.length) {
                revealBatch(hit);
                for (const h of hit) io?.unobserve(h);
              }
            },
            { threshold: 0.01, rootMargin: "0px 0px -4% 0px" }
          );
          for (const node of below) io.observe(node);
        }
      }
    }, el);

    return () => {
      io?.disconnect();
      ctx.revert();
    };
  }, [stagger, y]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
