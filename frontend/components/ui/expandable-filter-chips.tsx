"use client";

import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { SmoothExpand } from "@/components/ui/smooth-expand";
import { cn } from "@/lib/cn";

export interface FilterChipOption {
  value: string;
  label: string;
  count?: number;
}

interface ExpandableFilterChipsProps {
  ariaLabel: string;
  options: FilterChipOption[];
  value: string;
  onChange: (nextValue: string) => void;
  allValue?: string;
  allLabel?: string;
  allCount?: number;
  maxVisible?: number;
  toggleable?: boolean;
  size?: "md" | "sm";
  className?: string;
}

/**
 * Daftar filter chip yang menampilkan maksimal N chip awal (default 7).
 * Bila jumlah kategori melebihi batas, tombol chevron akan mengekspansi sisa chip
 * tepat di bawahnya (bukan dropdown mengambang).
 */
export function ExpandableFilterChips({
  ariaLabel,
  options,
  value,
  onChange,
  allValue = "all",
  allLabel = "Semua",
  allCount,
  maxVisible = 7,
  toggleable = true,
  size = "md",
  className,
}: ExpandableFilterChipsProps) {
  const [expanded, setExpanded] = useState(false);

  // Termasuk chip "Semua", total chip yang tampil di awal adalah maxVisible (default 7).
  const categoryLimit = Math.max(1, maxVisible - 1);
  const hasOverflow = options.length > categoryLimit;
  const activeInOverflow = useMemo(
    () =>
      hasOverflow &&
      options.slice(categoryLimit).some((opt) => opt.value === value),
    [hasOverflow, options, categoryLimit, value],
  );

  const isExpanded = expanded || activeInOverflow;
  const primaryOptions = options.slice(0, categoryLimit);
  const overflowOptions = hasOverflow ? options.slice(categoryLimit) : [];
  const hiddenCount = overflowOptions.length;

  const chipPadding =
    size === "sm" ? "px-3.5 type-meta font-bold" : "px-4 type-label";

  function handleChipClick(optionValue: string) {
    if (toggleable && optionValue === value) {
      onChange(allValue);
      return;
    }
    onChange(optionValue);
  }

  function renderChip(option: FilterChipOption) {
    const isSelected = value === option.value;
    return (
      <button
        key={option.value}
        type="button"
        aria-pressed={isSelected}
        onClick={() => handleChipClick(option.value)}
        className={cn(
          "hit-target rounded-full transition-colors duration-150",
          chipPadding,
          isSelected
            ? "bg-primary text-cream"
            : "border border-ink/15 bg-surface-subtle text-ink hover:bg-surface-warm",
        )}
      >
        {option.label}
        {option.count !== undefined && (
          <span className="ml-1 opacity-80 tabular-nums">({option.count})</span>
        )}
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn("flex-col space-y-2", className)}
    >
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={value === allValue}
          onClick={() => onChange(allValue)}
          className={cn(
            "hit-target rounded-full transition-colors duration-150",
            chipPadding,
            value === allValue
              ? "bg-primary text-cream"
              : "border border-ink/15 bg-surface-subtle text-ink hover:bg-surface-warm",
          )}
        >
          {allLabel}
          {allCount !== undefined && (
            <span className="ml-1 opacity-80 tabular-nums">({allCount})</span>
          )}
        </button>

        {primaryOptions.map(renderChip)}

        {hasOverflow && (
          <button
            type="button"
            aria-expanded={isExpanded}
            onClick={() => setExpanded((prev) => !prev)}
            aria-label={
              isExpanded
                ? "Tampilkan lebih sedikit kategori"
                : `Tampilkan ${hiddenCount} kategori lainnya`
            }
            title={
              isExpanded
                ? "Sembunyikan kategori tambahan"
                : `Lihat ${hiddenCount} kategori lainnya`
            }
            className={cn(
              "hit-target inline-flex items-center gap-1 rounded-full border border-ink/25 bg-surface-card text-ink transition-colors duration-150 hover:border-primary hover:bg-surface-warm hover:text-primary",
              chipPadding,
            )}
          >
            <span>{isExpanded ? "Ringkas" : `+${hiddenCount}`}</span>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-4 transition-transform duration-200",
                isExpanded && "rotate-180",
              )}
            />
          </button>
        )}
      </div>

      {hasOverflow && (
        <SmoothExpand open={isExpanded}>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {overflowOptions.map(renderChip)}
          </div>
        </SmoothExpand>
      )}
    </div>
  );
}
