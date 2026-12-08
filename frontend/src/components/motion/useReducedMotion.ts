"use client";

import { useEffect, useState } from "react";

/**
 * prefers-reduced-motion durumunu izler. SSR'da `false` döner (hydration uyumu),
 * istemcide ilk effect'te gerçek değere geçer.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  return reduced;
}

/** Bileşen dışı (effect içi) senkron kontrol için. */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
