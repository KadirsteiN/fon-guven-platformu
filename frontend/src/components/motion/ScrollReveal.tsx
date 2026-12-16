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
  stagger = 0.04,
  y = 12,
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    // Mobilde icerik ilk andan itibaren gorunur olsun, agir scroll animasyonu beklemesi yapilmasin
    if (typeof window !== "undefined" && window.innerWidth < 768) return;
    const { gsap } = getGsap();

    const ctx = gsap.context(() => {
      const items = el.querySelectorAll<HTMLElement>("[data-reveal]");
      const targets: Element[] = items.length ? Array.from(items) : [el];
      gsap.set(targets, { opacity: 0, y });
      gsap.to(targets, {
        opacity: 1,
        y: 0,
        duration: 0.35,
        ease: "power3.out",
        stagger,
        scrollTrigger: {
          trigger: el,
          start: "top 95%",
          once: true,
        },
      });
    }, el);

    return () => ctx.revert();
  }, [stagger, y]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
