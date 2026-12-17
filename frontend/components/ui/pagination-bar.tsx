import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { SealNumber } from "@/components/ui/seal-number";
import { cn } from "@/lib/cn";

export type PaginationSlot = number | "ellipsis";

/**
 * Menghasilkan maksimal 7 slot nomor halaman dengan ellipsis (`…`)
 * agar baris pagination tetap ringkas meski jumlah halaman > 10.
 * Contoh (total 11, aktif 6): [1, "ellipsis", 5, 6, 7, "ellipsis", 11]
 */
export function getPaginationSlots(
  currentPage: number,
  totalPages: number,
): PaginationSlot[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const clamped = Math.min(Math.max(1, currentPage), totalPages);

  if (clamped <= 4) {
    return [1, 2, 3, 4, 5, "ellipsis", totalPages];
  }

  if (clamped >= totalPages - 3) {
    return [
      1,
      "ellipsis",
      totalPages - 4,
      totalPages - 3,
      totalPages - 2,
      totalPages - 1,
      totalPages,
    ];
  }

  return [
    1,
    "ellipsis",
    clamped - 1,
    clamped,
    clamped + 1,
    "ellipsis",
    totalPages,
  ];
}

interface LinkPaginationBarProps {
  ariaLabel: string;
  currentPage: number;
  totalPages: number;
  buildHref: (page: number) => string;
  className?: string;
}

/**
 * Pagination berbasis `<Link>` (SSR/URL-synced) dengan stempel `SealNumber` khas AK Bakery,
 * tombol Sebelumnya/Berikutnya, dan ellipsis otomatis bila halaman > 7.
 */
export function LinkPaginationBar({
  ariaLabel,
  currentPage,
  totalPages,
  buildHref,
  className,
}: LinkPaginationBarProps) {
  if (totalPages <= 1) return null;

  const safeCurrent = Math.min(Math.max(1, currentPage), totalPages);
  const slots = getPaginationSlots(safeCurrent, totalPages);
  const hasPrev = safeCurrent > 1;
  const hasNext = safeCurrent < totalPages;

  return (
    <nav aria-label={ariaLabel} className={cn("mt-8", className)}>
      <div className="flex flex-wrap items-center justify-center gap-1">
        {hasPrev ? (
          <Link
            href={buildHref(safeCurrent - 1)}
            aria-label="Halaman sebelumnya"
            className="hit-target inline-flex items-center justify-center rounded-full border border-ink/20 bg-surface-card text-ink transition-colors duration-150 hover:border-primary hover:bg-surface-warm hover:text-primary"
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className="hit-target inline-flex cursor-not-allowed items-center justify-center rounded-full border border-ink/10 bg-surface-subtle/60 text-muted opacity-45"
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
          </span>
        )}

        <ul className="flex flex-wrap items-center justify-center gap-0.5 sm:gap-1">
          {slots.map((slot, idx) =>
            slot === "ellipsis" ? (
              <li
                key={`ellipsis-${idx}`}
                aria-hidden="true"
                className="grid size-9 place-items-center text-muted"
              >
                <MoreHorizontal className="size-4" />
              </li>
            ) : (
              <li key={slot}>
                <Link
                  href={buildHref(slot)}
                  aria-label={`Halaman ${slot}`}
                  aria-current={slot === safeCurrent ? "page" : undefined}
                  className="hit-target grid place-items-center"
                >
                  <SealNumber isActive={slot === safeCurrent}>
                    {slot}
                  </SealNumber>
                </Link>
              </li>
            ),
          )}
        </ul>

        {hasNext ? (
          <Link
            href={buildHref(safeCurrent + 1)}
            aria-label="Halaman berikutnya"
            className="hit-target inline-flex items-center justify-center rounded-full border border-ink/20 bg-surface-card text-ink transition-colors duration-150 hover:border-primary hover:bg-surface-warm hover:text-primary"
          >
            <ChevronRight aria-hidden="true" className="size-4" />
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className="hit-target inline-flex cursor-not-allowed items-center justify-center rounded-full border border-ink/10 bg-surface-subtle/60 text-muted opacity-45"
          >
            <ChevronRight aria-hidden="true" className="size-4" />
          </span>
        )}
      </div>

      <p className="mt-2 text-center type-meta tabular-nums text-muted">
        Halaman <strong className="text-ink">{safeCurrent}</strong> dari{" "}
        {totalPages}
      </p>
    </nav>
  );
}

interface ClientPaginationBarProps {
  ariaLabel?: string;
  currentPage: number;
  totalItems: number;
  pageSize: number;
  itemLabel?: string;
  onPageChange: (nextPage: number) => void;
  className?: string;
}

/**
 * Pagination client-side untuk daftar panjang di panel Admin & SPG
 * dengan informasi rentang item, ellipsis maksimal 7 slot, dan target sentuh >= 44px.
 */
export function ClientPaginationBar({
  ariaLabel = "Navigasi halaman daftar",
  currentPage,
  totalItems,
  pageSize,
  itemLabel = "data",
  onPageChange,
  className,
}: ClientPaginationBarProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalPages <= 1) return null;

  const safeCurrent = Math.min(Math.max(1, currentPage), totalPages);
  const startItem = (safeCurrent - 1) * pageSize + 1;
  const endItem = Math.min(safeCurrent * pageSize, totalItems);
  const slots = getPaginationSlots(safeCurrent, totalPages);

  return (
    <nav
      aria-label={ariaLabel}
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-panel border border-ink/12 bg-surface-card px-4 py-2.5",
        className,
      )}
    >
      <p className="type-meta tabular-nums text-muted">
        Menampilkan{" "}
        <strong className="text-ink">
          {startItem}–{endItem}
        </strong>{" "}
        dari <strong className="text-ink">{totalItems}</strong> {itemLabel}
      </p>

      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          disabled={safeCurrent <= 1}
          onClick={() => onPageChange(Math.max(1, safeCurrent - 1))}
          aria-label="Halaman sebelumnya"
          className="hit-target grid place-items-center rounded-control border border-ink/20 bg-surface-card text-ink transition-colors duration-150 hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-45"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
        </button>

        {/* Mobile: ringkas Hal. X / Y; Tablet & Desktop: nomor halaman ber-ellipsis */}
        <span className="px-2 type-meta font-bold tabular-nums text-ink sm:hidden">
          {safeCurrent} / {totalPages}
        </span>

        <ul className="hidden items-center gap-1 sm:flex">
          {slots.map((slot, idx) =>
            slot === "ellipsis" ? (
              <li
                key={`ellipsis-${idx}`}
                aria-hidden="true"
                className="grid size-9 place-items-center text-muted"
              >
                <MoreHorizontal className="size-4" />
              </li>
            ) : (
              <li key={slot}>
                <button
                  type="button"
                  aria-label={`Halaman ${slot}`}
                  aria-current={slot === safeCurrent ? "page" : undefined}
                  onClick={() => onPageChange(slot)}
                  className={cn(
                    "hit-target grid place-items-center rounded-control px-2.5 type-meta font-bold tabular-nums transition-colors duration-150",
                    slot === safeCurrent
                      ? "bg-primary text-cream"
                      : "border border-ink/20 bg-surface-card text-ink hover:bg-surface-subtle",
                  )}
                >
                  {slot}
                </button>
              </li>
            ),
          )}
        </ul>

        <button
          type="button"
          disabled={safeCurrent >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, safeCurrent + 1))}
          aria-label="Halaman berikutnya"
          className="hit-target grid place-items-center rounded-control border border-ink/20 bg-surface-card text-ink transition-colors duration-150 hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-45"
        >
          <ChevronRight aria-hidden="true" className="size-4" />
        </button>
      </div>
    </nav>
  );
}
