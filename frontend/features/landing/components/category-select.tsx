"use client";

import { useRouter } from "next/navigation";
import { useId, useMemo } from "react";
import { ExpandableFilterChips } from "@/components/ui/expandable-filter-chips";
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

  const chipOptions = useMemo(
    () => options.map((opt) => ({ value: opt.slug, label: opt.label })),
    [options],
  );

  function selectCategory(slug: string) {
    router.push(buildCategoryUrl(slug), { scroll: false });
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
          className="hit-target max-w-[70%] rounded-control bg-primary px-3 type-script text-cream [&_option]:bg-surface [&_option]:text-ink"
        >
          <option value={ALL_CATEGORY_SLUG}>Semua kategori</option>
          {options.map((option) => (
            <option key={option.slug} value={option.slug}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {/* Desktop (>=768px): 7 chip awal + tombol chevron untuk expand sisa chip di bawah */}
      <ExpandableFilterChips
        ariaLabel="Filter kategori produk"
        options={chipOptions}
        value={current}
        onChange={selectCategory}
        allValue={ALL_CATEGORY_SLUG}
        allLabel="Semua"
        maxVisible={7}
        className="hidden md:block"
      />
    </div>
  );
}
