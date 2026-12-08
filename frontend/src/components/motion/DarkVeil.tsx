"use client";

import React, { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "./useReducedMotion";

interface DarkVeilProps {
  /** 0–1 arası genel yoğunluk. Varsayılan düşük tutulur. */
  opacity?: number;
  className?: string;
}

/**
 * DarkVeil (React Bits fikrinden uyarlanmış, WebGL/ogl bağımlılığı olmayan hafif canvas sürümü).
 * - Yalnızca koyu temada ve masaüstü genişliğinde çizer.
 * - Açık tema, mobil, prefers-reduced-motion veya ekran dışında: durur / hafif statik katman.
 * - Düşük çözünürlük (0.5x) ve ~30 fps ile çizilir; yalnızca canvas, DOM'a dokunmaz.
 */
export default function DarkVeil({ opacity = 0.55, className = "" }: DarkVeilProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const reduced = useReducedMotion();
  const [isDark, setIsDark] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const readTheme = () => setIsDark(root.classList.contains("dark"));
    readTheme();
    const mo = new MutationObserver(readTheme);
    mo.observe(root, { attributes: true, attributeFilter: ["class"] });

    const mq = window.matchMedia("(min-width: 768px)");
    const readWidth = () => setIsDesktop(mq.matches);
    readWidth();
    mq.addEventListener("change", readWidth);

    return () => {
      mo.disconnect();
      mq.removeEventListener("change", readWidth);
    };
  }, []);

  const active = isDark && isDesktop && !reduced;

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!active || !canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let visible = true;
    let last = 0;
    let w = 0;
    let h = 0;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      w = Math.max(2, Math.floor(rect.width * 0.5));
      h = Math.max(2, Math.floor(rect.height * 0.5));
      canvas.width = w;
      canvas.height = h;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const io = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (visible && !raf) raf = requestAnimationFrame(draw);
      },
      { threshold: 0 }
    );
    io.observe(wrap);

    // Yavaş sürüklenen üç yumuşak ışık kütlesi (lacivert, çelik mavisi, soluk turkuaz)
    const blobs = [
      { x: 0.2, y: 0.3, r: 0.55, sx: 0.00007, sy: 0.00005, c: "36,78,140" },
      { x: 0.75, y: 0.2, r: 0.5, sx: 0.00005, sy: 0.00008, c: "30,64,120" },
      { x: 0.55, y: 0.85, r: 0.45, sx: 0.00009, sy: 0.00006, c: "20,110,120" },
    ];

    function draw(t: number) {
      raf = 0;
      if (!visible || document.hidden) return;
      if (t - last >= 33) {
        last = t;
        ctx!.clearRect(0, 0, w, h);
        ctx!.globalCompositeOperation = "lighter";
        blobs.forEach((b, i) => {
          const px = (b.x + Math.sin(t * b.sx + i * 2) * 0.18) * w;
          const py = (b.y + Math.cos(t * b.sy + i * 3) * 0.16) * h;
          const rad = b.r * Math.max(w, h);
          const g = ctx!.createRadialGradient(px, py, 0, px, py, rad);
          g.addColorStop(0, `rgba(${b.c},0.34)`);
          g.addColorStop(1, `rgba(${b.c},0)`);
          ctx!.fillStyle = g;
          ctx!.fillRect(0, 0, w, h);
        });
        ctx!.globalCompositeOperation = "source-over";
      }
      raf = requestAnimationFrame(draw);
    }
    raf = requestAnimationFrame(draw);

    const onVisibility = () => {
      if (!document.hidden && visible && !raf) raf = requestAnimationFrame(draw);
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [active]);

  return (
    <div
      ref={wrapRef}
      aria-hidden="true"
      className={`absolute inset-0 overflow-hidden pointer-events-none ${className}`}
    >
      {/* Hafif statik katman: nötr ton geçişi (canvas kapalıyken de kalır) */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#0d1522] to-[#0b1018] opacity-70 dark:opacity-100" />
      {active && (
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full"
          style={{ opacity }}
        />
      )}
    </div>
  );
}
