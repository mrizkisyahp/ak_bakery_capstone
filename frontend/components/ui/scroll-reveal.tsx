"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

interface ScrollRevealProps {
  children: ReactNode;
  delayMs?: number;
  className?: string;
}

/**
 * Animasi masuk ringan satu kali saat section memasuki viewport (`opacity` + `translateY(12px)`).
 * Aman untuk SSR (tidak menyembunyikan konten permanen jika JS lambat),
 * satu kurva easing seragam, dan langsung tampil tanpa gerak saat `prefers-reduced-motion: reduce`.
 */
export function ScrollReveal({
  children,
  delayMs = 0,
  className,
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"idle" | "hidden" | "visible">("idle");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (prefersReduced || typeof IntersectionObserver === "undefined") {
      return;
    }

    // Jika elemen sudah berada di dalam viewport saat muat awal, biarkan langsung terlihat
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.92) {
      return;
    }

    let revealed = false;
    const hideRaf = window.requestAnimationFrame(() => {
      if (!revealed) setState("hidden");
    });

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          revealed = true;
          setState("visible");
          observer.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: "0px 0px -40px 0px" },
    );

    observer.observe(el);
    return () => {
      window.cancelAnimationFrame(hideRaf);
      observer.disconnect();
    };
  }, []);

  return (
    <div
      ref={ref}
      style={
        delayMs > 0 && state === "visible"
          ? { transitionDelay: `${delayMs}ms` }
          : undefined
      }
      className={cn(
        "motion-safe:transition-[opacity,transform] motion-safe:duration-500 motion-safe:ease-out",
        state === "hidden" && "motion-safe:translate-y-3 motion-safe:opacity-0",
        state !== "hidden" && "translate-y-0 opacity-100",
        className,
      )}
    >
      {children}
    </div>
  );
}
