"use client";

import React, { useRef } from "react";

interface SpotlightCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
  /** Işık rengi (rgb), çok düşük alfa ile kullanılır. */
  spotlightColor?: string;
}

/**
 * SpotlightCard (React Bits): imleci izleyen çok düşük yoğunluklu ışık.
 * CSS değişkenleriyle çalışır (React render tetiklemez), 1px kenar parıltısı + hafif iç ışık.
 * Dokunmatik cihazlarda hover olmadığından efekt görünmez.
 */
export default function SpotlightCard({
  children,
  className = "",
  spotlightColor = "91,156,255",
  ...rest
}: SpotlightCardProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || e.pointerType === "touch") return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--sx", `${e.clientX - r.left}px`);
    el.style.setProperty("--sy", `${e.clientY - r.top}px`);
    el.style.setProperty("--so", "1");
  };
  const onLeave = () => ref.current?.style.setProperty("--so", "0");

  return (
    <div
      ref={ref}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      className={`relative overflow-hidden ${className}`}
      style={{ ["--sc" as string]: spotlightColor }}
      {...rest}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-300"
        style={{
          opacity: "var(--so, 0)",
          background:
            "radial-gradient(260px circle at var(--sx, 50%) var(--sy, 50%), rgba(var(--sc),0.08), transparent 70%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-300"
        style={{
          opacity: "var(--so, 0)",
          padding: "1px",
          background:
            "radial-gradient(200px circle at var(--sx, 50%) var(--sy, 50%), rgba(var(--sc),0.45), transparent 70%)",
          WebkitMask:
            "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
          WebkitMaskComposite: "xor",
          mask: "linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)",
        }}
      />
      <div className="relative">{children}</div>
    </div>
  );
}
