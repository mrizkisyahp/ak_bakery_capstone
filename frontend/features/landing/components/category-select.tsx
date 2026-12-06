"use client";

import { useRouter } from "next/navigation";
import { useId } from "react";
import { cn } from "@/lib/cn";
import { ALL_CATEGORY_SLUG } from "../constants";
import type { ProductCategory } from "../types";

interface CategorySelectProps {
  current: string;
  options: ProductCategory[];
}

function buildCategoryUrl(slug: string): string {
  if (slug === ALL_CATEGORY_SLUG) return "/#katalog";
  return `/?kategori=${encodeURIComponent(slug)}#katalog`;
}

export function CategorySelect({ current, options }: CategorySelectProps) {
  const router = useRouter();
  const selectId = useId();

  function selectCategory(slug: string) {
    router.push(buildCategoryUrl(slug), { scroll: false });
  }

  function toggleChip(slug: string) {
    const next = slug === current ? ALL_CATEGORY_SLUG : slug;
    selectCategory(next);
  }

  return (
    <div>
      {/* Mobile (<768px): dropdown ringkas agar hemat ruang vertikal */}
      <div className="flex items-center justify-between gap-3 md:hidden">
        <label htmlFor={selectId} className="type-script shrink-0">
          Kategori:
        </label>

        <select
          id={selectId}
          value={current}
          onChange={(event) => selectCategory(event.target.value)}
          className="hit-target rounded-control bg-primary px-3 type-script text-cream [&_option]:bg-surface [&_option]:text-ink"
        >
          <option value={ALL_CATEGORY_SLUG}>Semua kategori</option>
          {options.map((option) => (
            <option key={option.slug} value={option.slug}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {/* Desktop (>=768px): filter chip satu klik, klik ulang untuk reset ke Semua */}
      <div
        role="group"
        aria-label="Filter kategori produk"
        className="hidden md:flex md:flex-wrap md:items-center md:gap-2"
      >
        <button
          type="button"
          aria-pressed={current === ALL_CATEGORY_SLUG}
          onClick={() => selectCategory(ALL_CATEGORY_SLUG)}
          className={cn(
            "hit-target rounded-full px-4 type-label transition-colors duration-150 motion-safe:active:scale-[0.98]",
            current === ALL_CATEGORY_SLUG
              ? "bg-primary text-cream"
              : "border border-ink/15 bg-surface-subtle text-ink hover:bg-surface-warm",
          )}
        >
          Semua
        </button>

        {options.map((option) => {
          const isSelected = current === option.slug;
          return (
            <button
              key={option.slug}
              type="button"
              aria-pressed={isSelected}
              onClick={() => toggleChip(option.slug)}
              className={cn(
                "hit-target rounded-full px-4 type-label transition-colors duration-150 motion-safe:active:scale-[0.98]",
                isSelected
                  ? "bg-primary text-cream"
                  : "border border-ink/15 bg-surface-subtle text-ink hover:bg-surface-warm",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
