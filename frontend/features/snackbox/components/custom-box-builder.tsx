"use client";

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

const CUSTOM_ITEMS_PAGE_SIZE = 16;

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
    <div className={cn(disabled && "opacity-60")}>
      <ul className="grid grid-cols-3 gap-x-2 gap-y-6 md:grid-cols-4 xl:grid-cols-8">
        {visibleItems.map((item) => {
          const quantity = selection[item.id] ?? 0;
          return (
            <li key={item.id} className="text-center">
              <div
                className={cn(
                  "relative rounded-2xl border-2 p-2 transition-colors duration-150",
                  quantity > 0 ? "border-secondary" : "border-primary",
                )}
              >
                {quantity > 0 && (
                  <span
                    aria-label={`${quantity} dipilih`}
                    className="absolute right-2 top-2 z-10 min-w-6 rounded-full bg-secondary px-1.5 py-0.5 type-meta font-bold tabular-nums text-cream"
                  >
                    {quantity}x
                  </span>
                )}
                <SafeImage
                  src={item.imageUrl}
                  alt=""
                  width={160}
                  height={160}
                  sizes="(min-width: 48rem) 15vw, 30vw"
                  className="aspect-square w-full rounded-xl object-cover"
                />
                <p className="mt-1 type-secondary">{item.name}</p>
              </div>

              <div className="mt-1 flex justify-center">
                <StepperButton
                  label={`Kurangi ${item.name}`}
                  symbol="−"
                  disabled={disabled || quantity === 0}
                  onClick={() => onAdjust(item.id, -1)}
                />

                <StepperButton
                  label={`Tambah ${item.name}`}
                  symbol="+"
                  disabled={disabled || isFull}
                  onClick={() => onAdjust(item.id, 1)}
                />
              </div>
            </li>
          );
        })}
      </ul>

      <p aria-live="polite" className="mt-4 text-right tabular-nums">
        Maksimal item per box: {total}/{MAX_ITEMS_PER_BOX}
      </p>

      <ClientPaginationBar
        ariaLabel="Navigasi halaman pilihan item custom snack box"
        currentPage={safePage}
        totalItems={items.length}
        pageSize={CUSTOM_ITEMS_PAGE_SIZE}
        itemLabel="item"
        onPageChange={setPage}
        className="mt-4"
      />
    </div>
  );
}

interface StepperButtonProps {
  label: string;
  symbol: string;
  disabled: boolean;
  onClick: () => void;
}

function StepperButton({
  label,
  symbol,
  disabled,
  onClick,
}: StepperButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="hit-target grid place-items-center disabled:cursor-not-allowed"
    >
      <span
        aria-hidden="true"
        className={cn(
          "grid size-6 place-items-center rounded-full font-bold transition-colors duration-150",
          disabled
            ? "bg-surface-subtle text-muted"
            : "bg-primary text-cream hover:bg-primary-hover",
        )}
      >
        {symbol}
      </span>
    </button>
  );
}
