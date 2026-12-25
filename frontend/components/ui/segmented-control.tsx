"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

interface SegmentedControlProps<T extends string> {
  ariaLabel: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  size?: "sm" | "md";
  /**
   * Hierarki visual sesuai `visual-emphasis-and-hierarchy`:
   * - `primary`: merah maroon solid (khusus kontrol fokus utama bila berdiri sendiri)
   * - `accent`: kartu putih terangkat dengan aksen teks/ikon maroon (mode visual grafik)
   * - `neutral`: kartu putih terangkat netral (skala waktu / granularitas / batas peringkat)
   */
  tone?: "primary" | "accent" | "neutral";
  className?: string;
}

/**
 * Kontrol toggle terpadu sesuai keluarga komponen AK Bakery:
 * satu kontainer netral, tanpa perubahan ukuran box saat berpindah, mendukung ikon pendamping.
 */
export function SegmentedControl<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
  size = "sm",
  tone = "neutral",
  className,
}: SegmentedControlProps<T>) {
  const activeStyle =
    tone === "primary"
      ? "bg-primary text-cream shadow-xs"
      : tone === "accent"
        ? "bg-surface-card text-primary shadow-xs ring-1 ring-primary/25"
        : "bg-surface-card text-ink shadow-xs ring-1 ring-ink/12";

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex max-w-full items-center overflow-x-auto scrollbar-none rounded-control border border-ink/12 bg-surface-subtle p-0.5",
        className,
      )}
    >
      {options.map((opt) => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={isActive}
            onClick={() => onChange(opt.value)}
            className={cn(
              "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[calc(var(--radius-control)-2px)] font-bold transition-colors duration-150",
              size === "sm"
                ? "min-h-9 px-3 type-meta sm:min-h-8"
                : "hit-target px-3.5 type-secondary",
              isActive
                ? activeStyle
                : "text-muted hover:bg-surface-card/60 hover:text-ink",
            )}
          >
            {opt.icon && (
              <span
                aria-hidden="true"
                className="inline-flex shrink-0 items-center"
              >
                {opt.icon}
              </span>
            )}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
