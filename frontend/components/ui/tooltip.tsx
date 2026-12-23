"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

interface TooltipProps {
  label: string;
  side?: "top" | "bottom";
  align?: "left" | "center" | "right";
  /** Aktifkan pembungkusan teks untuk caption atau deskripsi panjang agar tidak terpotong layar */
  multiline?: boolean;
  children: ReactNode;
  className?: string;
}

/**
 * Tooltip ringan berbasis CSS hover & focus-within (tanpa overhead portal JS)
 * untuk memperjelas aksi tombol ikon, menu compact, dan teks terpotong (truncate / line-clamp).
 */
export function Tooltip({
  label,
  side = "top",
  align = "center",
  multiline = false,
  children,
  className,
}: TooltipProps) {
  return (
    <span className={cn("group/tip relative inline-flex", className)}>
      {children}
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none absolute z-40 rounded-control bg-ink px-2.5 py-1.5 text-xs font-bold text-cream opacity-0 shadow-md transition-opacity duration-150 group-hover/tip:opacity-100 group-focus-within/tip:opacity-100",
          multiline
            ? "w-max max-w-[min(20rem,calc(100vw-3rem))] whitespace-normal text-left leading-snug"
            : "whitespace-nowrap",
          align === "left"
            ? "left-0"
            : align === "right"
              ? "right-0"
              : "left-1/2 -translate-x-1/2",
          side === "top" ? "bottom-full mb-1.5" : "top-full mt-1.5",
        )}
      >
        {label}
      </span>
    </span>
  );
}
