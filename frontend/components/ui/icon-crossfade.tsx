"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

interface IconCrossfadeProps {
  /** Saat `true`, menampilkan `activeIcon`; saat `false`, menampilkan `inactiveIcon`. */
  active: boolean;
  activeIcon: ReactNode;
  inactiveIcon: ReactNode;
  className?: string;
}

/**
 * Pola "Crossfade Icon with Blur": kedua ikon bertumpuk (overlap dissolve tanpa jeda kosong)
 * dengan transisi `opacity + blur(3px) + scale` berdurasi 180ms agar pergantian status
 * terasa halus dan tidak mengejutkan secara kognitif.
 */
export function IconCrossfade({
  active,
  activeIcon,
  inactiveIcon,
  className,
}: IconCrossfadeProps) {
  return (
    <span
      aria-hidden="true"
      className={cn("relative inline-grid place-items-center", className)}
    >
      <span
        className={cn(
          "col-start-1 row-start-1 inline-flex items-center justify-center transition-[opacity,transform,filter] duration-200 ease-out motion-reduce:transition-none",
          active
            ? "scale-75 opacity-0 blur-[3px]"
            : "scale-100 opacity-100 blur-0",
        )}
      >
        {inactiveIcon}
      </span>
      <span
        className={cn(
          "col-start-1 row-start-1 inline-flex items-center justify-center transition-[opacity,transform,filter] duration-200 ease-out motion-reduce:transition-none",
          active
            ? "scale-100 opacity-100 blur-0"
            : "scale-75 opacity-0 blur-[3px]",
        )}
      >
        {activeIcon}
      </span>
    </span>
  );
}
