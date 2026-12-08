"use client";

import React, { useEffect, useRef } from "react";
import { useReducedMotion } from "./useReducedMotion";

interface AnimatedListProps<T> {
  items: T[];
  keyOf: (item: T, index: number) => string | number;
  renderItem: (item: T, index: number) => React.ReactNode;
  className?: string;
  itemClassName?: string;
}

/**
 * AnimatedList (React Bits fikrinden, okumayı bozmayan sürüm):
 * her satır görünür olduğunda kısa bir fade + 8px yükselme ile girer (CSS transition).
 * Odak/okuma deneyimi korunur: ölçek veya zıplama yok, reduced-motion'da animasyon yok.
 */
export default function AnimatedList<T>({
  items,
  keyOf,
  renderItem,
  className = "",
  itemClassName = "",
}: AnimatedListProps<T>) {
  const reduced = useReducedMotion();
  const rootRef = useRef<HTMLUListElement | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll<HTMLElement>("[data-al]"));
    if (reduced) {
      nodes.forEach((n) => n.classList.add("is-in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            (entry.target as HTMLElement).classList.add("is-in");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -4% 0px" }
    );
    nodes.forEach((n, i) => {
      n.style.transitionDelay = `${Math.min(i, 8) * 40}ms`;
      io.observe(n);
    });
    return () => io.disconnect();
  }, [items, reduced]);

  return (
    <ul ref={rootRef} className={className}>
      {items.map((item, i) => (
        <li
          key={keyOf(item, i)}
          data-al
          className={`fg-al-item ${itemClassName}`}
        >
          {renderItem(item, i)}
        </li>
      ))}
    </ul>
  );
}
