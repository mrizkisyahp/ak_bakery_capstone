"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

interface SmoothExpandProps {
  open: boolean;
  id?: string;
  children: ReactNode;
  className?: string;
  innerClassName?: string;
}

/**
 * Pola "Expand the Same Element" berbasis CSS Grid row interpolation (0fr -> 1fr)
 * sehingga konten terungkap secara kontinu di dalam elemen yang sama tanpa
 * patahan mendadak yang memecah fokus pengguna.
 */
export function SmoothExpand({
  open,
  id,
  children,
  className,
  innerClassName,
}: SmoothExpandProps) {
  return (
    <div
      id={id}
      aria-hidden={!open}
      inert={!open ? true : undefined}
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-250 ease-out motion-reduce:transition-none",
        open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        className,
      )}
    >
      <div className={cn("min-h-0 overflow-hidden", innerClassName)}>
        {children}
      </div>
    </div>
  );
}
