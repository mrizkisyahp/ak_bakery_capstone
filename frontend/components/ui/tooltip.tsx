"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

interface TooltipProps {
  label: string;
  side?: "top" | "bottom";
  children: ReactNode;
  className?: string;
}

/**
 * Tooltip ringan berbasis CSS hover & focus-within (tanpa overhead portal JS)
 * untuk memperjelas aksi tombol ikon dan menu yang compact.
 */
export function Tooltip({
  label,
  side = "top",
  children,
  className,
}: TooltipProps) {
  return (
    <span className={cn("group/tip relative inline-flex", className)}>
      {children}
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none absolute left-1/2 z-40 -translate-x-1/2 whitespace-nowrap rounded-control bg-ink px-2.5 py-1 text-xs font-bold text-cream opacity-0 shadow-md transition-opacity duration-150 group-hover/tip:opacity-100 group-focus-within/tip:opacity-100",
          side === "top" ? "bottom-full mb-1.5" : "top-full mt-1.5",
        )}
      >
        {label}
      </span>
    </span>
  );
}
