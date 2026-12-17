"use client";

import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { ClientPaginationBar } from "@/components/ui/pagination-bar";
import { SafeImage } from "@/components/ui/safe-image";
import type { SnackItem } from "@/features/landing/types";
import { cn } from "@/lib/cn";
import {
  MAX_ITEMS_PER_BOX,
  countItems,
  type BoxSelection,
} from "../lib/custom-box";

interface CustomBoxBuilderProps {
  items: SnackItem[];
  selection: BoxSelection;
  disabled?: boolean;
  onAdjust: (itemId: string, delta: number) => void;
}

const CUSTOM_ITEMS_PAGE_SIZE = 12;

export function CustomBoxBuilder({
  items,
  selection,
  disabled = false,
  onAdjust,
}: CustomBoxBuilderProps) {
  const [page, setPage] = useState(1);
  const total = countItems(selection);
  const isFull = total >= MAX_ITEMS_PER_BOX;
  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(items.length / CUSTOM_ITEMS_PAGE_SIZE)),
  );
  const visibleItems = items.slice(
    (safePage - 1) * CUSTOM_ITEMS_PAGE_SIZE,
    safePage * CUSTOM_ITEMS_PAGE_SIZE,
  );

  return (
    <div className={cn("space-y-4", disabled && "opacity-60")}>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-ink/12 bg-surface-card px-3.5 py-2.5">
        <p className="type-meta text-muted sm:type-secondary">
          Pilih isian roti atau kue sesuai kebutuhan acara Anda.
        </p>
        <p
          aria-live="polite"
          className={cn(
            "rounded-full px-2.5 py-0.5 type-meta font-bold tabular-nums",
            isFull
              ? "bg-secondary text-cream"
              : "bg-surface-warm text-ink",
          )}
        >
          Terpilih: {total}/{MAX_ITEMS_PER_BOX} item
        </p>
      </div>

      <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3.5 md:grid-cols-4 xl:grid-cols-6">
        {visibleItems.map((item) => {
          const quantity = selection[item.id] ?? 0;
          return (
            <li key={item.id}>
              <article
                className={cn(
                  "flex h-full flex-col rounded-panel border-2 bg-surface-card p-2.5 transition-colors duration-150",
                  quantity > 0 ? "border-secondary bg-surface-warm/30" : "border-ink/12",
                )}
              >
                <div className="relative overflow-hidden rounded-control bg-surface-subtle">
                  {quantity > 0 && (
                    <span
                      aria-label={`${quantity} dipilih`}
                      className="absolute right-1.5 top-1.5 z-10 min-w-6 rounded-full bg-secondary px-1.5 py-0.5 text-center text-[11px] font-bold tabular-nums text-cream shadow-xs"
                    >
                      {quantity}x
                    </span>
                  )}
                  <SafeImage
                    src={item.imageUrl}
                    alt={item.name}
                    width={240}
                    height={180}
                    sizes="(min-width: 80rem) 14vw, (min-width: 48rem) 22vw, 45vw"
                    className="aspect-4/3 w-full object-cover"
                  />
                </div>

                <p
                  title={item.name}
                  className="mt-2 line-clamp-2 min-h-[2.25rem] text-center type-meta font-bold leading-snug text-ink sm:type-secondary"
                >
                  {item.name}
                </p>

                <div className="mt-auto flex items-center justify-between gap-1 pt-2">
                  <StepperButton
                    label={`Kurangi ${item.name}`}
                    variant="minus"
                    disabled={disabled || quantity === 0}
                    onClick={() => onAdjust(item.id, -1)}
                  />

                  <span className="min-w-6 text-center type-secondary font-bold tabular-nums text-ink">
                    {quantity}
                  </span>

                  <StepperButton
                    label={`Tambah ${item.name}`}
                    variant="plus"
                    disabled={disabled || isFull}
                    onClick={() => onAdjust(item.id, 1)}
                  />
                </div>
              </article>
            </li>
          );
        })}
      </ul>

      <ClientPaginationBar
        ariaLabel="Navigasi halaman pilihan item custom snack box"
        currentPage={safePage}
        totalItems={items.length}
        pageSize={CUSTOM_ITEMS_PAGE_SIZE}
        itemLabel="item"
        onPageChange={setPage}
      />
    </div>
  );
}

interface StepperButtonProps {
  label: string;
  variant: "minus" | "plus";
  disabled: boolean;
  onClick: () => void;
}

function StepperButton({
  label,
  variant,
  disabled,
  onClick,
}: StepperButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "hit-target inline-flex items-center justify-center rounded-full transition-colors duration-150 disabled:cursor-not-allowed",
        variant === "plus"
          ? disabled
            ? "bg-surface-subtle text-muted"
            : "bg-primary text-cream hover:bg-primary-hover"
          : disabled
            ? "border border-ink/12 bg-surface-subtle text-muted"
            : "border border-ink/40 bg-surface-card text-ink hover:bg-surface-subtle",
      )}
    >
      {variant === "plus" ? (
        <Plus aria-hidden="true" className="size-4" />
      ) : (
        <Minus aria-hidden="true" className="size-4" />
      )}
    </button>
  );
}
