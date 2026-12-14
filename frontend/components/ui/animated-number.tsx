"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";

interface AnimatedNumberProps {
  value: number;
  format: (val: number) => string;
  durationMs?: number;
  className?: string;
}

/**
 * Animasi hitung angka halus (count-up) khusus untuk angka ringkasan KPI utama.
 * - Saat pertama tampil: menghitung dari 0 → nilai target dalam ~460ms (easeOutCubic).
 * - Saat nilai berubah (mis. ganti filter periode): bertransisi mulus dari nilai lama → baru.
 * - SSR-safe (tanpa hydration mismatch), selalu `tabular-nums`, dan menghormati `prefers-reduced-motion`.
 */
export function AnimatedNumber({
  value,
  format,
  durationMs = 460,
  className,
}: AnimatedNumberProps) {
  const [displayValue, setDisplayValue] = useState<number>(value);
  const hasMountedRef = useRef(false);
  const currentRef = useRef<number>(value);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const from = hasMountedRef.current ? currentRef.current : 0;
    hasMountedRef.current = true;

    if (prefersReduced || from === value) {
      const raf = window.requestAnimationFrame(() => {
        currentRef.current = value;
        setDisplayValue(value);
      });
      return () => window.cancelAnimationFrame(raf);
    }

    let rafId = 0;
    let startTime: number | null = null;
    const delta = value - from;

    const step = (timestamp: number) => {
      if (startTime === null) startTime = timestamp;
      const elapsed = timestamp - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // easeOutCubic — cepat di awal, mendarat lembut dan presisi
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = progress >= 1 ? value : from + delta * eased;

      currentRef.current = next;
      setDisplayValue(next);

      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [value, durationMs]);

  return (
    <span className={cn("tabular-nums", className)}>
      {format(displayValue)}
    </span>
  );
}
