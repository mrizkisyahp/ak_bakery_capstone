"use client";

import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  History,
  Info,
  PackageCheck,
  Search,
  Truck,
  X,
} from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { formatDateLong } from "@/lib/format";
import { useSpgStore } from "../context/spg-store";
import { formatWibTime } from "../lib/format-spg";
import type { StockHistoryAction } from "../types";

const HISTORY_BADGE_MAP: Record<
  StockHistoryAction,
  { label: string; className: string }
> = {
  OPENING: {
    label: "Stok Awal",
    className: "bg-surface-warm text-ink border border-ink/15",
  },
  REPLENISHMENT_RECEIVED: {
    label: "Tambahan Masuk",
    className: "bg-secondary/15 text-secondary border border-secondary/30",
  },
  SALE: {
    label: "Terjual",
    className: "bg-primary/10 text-primary border border-primary/20",
  },
};

export function SpgStockView() {
  const {
    todayKey,
    activeAssignment,
    dailyStocks,
    stockHistory,
    deliveries,
  } = useSpgStore();
  const baseId = useId();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("semua");
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const stock of dailyStocks) {
      if (!seen.has(stock.categorySlug)) {
        seen.set(stock.categorySlug, stock.categoryLabel);
      }
    }
    return [...seen.entries()].map(([slug, label]) => ({ slug, label }));
  }, [dailyStocks]);

  const filteredStocks = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return dailyStocks.filter((stock) => {
      if (
        selectedCategory !== "semua" &&
        stock.categorySlug !== selectedCategory
      ) {
        return false;
      }
      if (query && !stock.productName.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });
  }, [dailyStocks, searchQuery, selectedCategory]);

  const latestRestockTimeByProduct = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of stockHistory) {
      if (
        entry.action === "REPLENISHMENT_RECEIVED" &&
        !map.has(entry.productId)
      ) {
        map.set(entry.productId, formatWibTime(entry.occurredAt));
      }
    }
    return map;
  }, [stockHistory]);

  const reviewProductIds = useMemo(() => {
    const ids = new Set<string>();
    for (const delivery of deliveries) {
      for (const item of delivery.items) {
        if (item.status === "NEEDS_REVIEW") {
          ids.add(item.productId);
        }
      }
    }
    return ids;
  }, [deliveries]);

  const stockSummary = useMemo(() => {
    let totalRemaining = 0;
    let totalConfirmedAllocation = 0;
    let lowOrEmptyCount = 0;
    for (const stock of dailyStocks) {
      const confirmedTotal =
        stock.confirmedOpeningStock + stock.restockedReceived;
      totalRemaining += stock.realTimeStock;
      totalConfirmedAllocation += confirmedTotal;
      const ratio = confirmedTotal > 0 ? stock.realTimeStock / confirmedTotal : 0;
      if (stock.realTimeStock === 0 || ratio <= 0.2) {
        lowOrEmptyCount += 1;
      }
    }
    return { totalRemaining, totalConfirmedAllocation, lowOrEmptyCount };
  }, [dailyStocks]);

  const sortedHistory = useMemo(
    () =>
      [...stockHistory].sort(
        (a, b) =>
          new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
      ),
    [stockHistory],
  );

  if (!activeAssignment) {
    return (
      <section className="rounded-panel border border-ink/15 bg-surface-card p-6 text-center">
        <CalendarDays
          aria-hidden="true"
          className="mx-auto mb-3 size-8 text-ink-subtle"
        />
        <h1 className="type-card-title text-ink">
          Belum ada stok booth aktif hari ini
        </h1>
        <p className="mt-1 type-body text-ink-muted">
          Daftar stok akan tampil otomatis saat Anda sedang bertugas pada jadwal
          event aktif.
        </p>
        <Link
          href="/spg/jadwal"
          className="hit-target mt-4 inline-flex items-center justify-center rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
        >
          Lihat jadwal event
        </Link>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Event & Tanggal Hari Ini */}
      <section className="rounded-panel bg-primary p-5 text-cream shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="type-caption text-cream/80">Stok Booth Hari Ini</p>
            <h1 className="mt-0.5 type-section-title text-cream">
              Stok: {activeAssignment.eventName}
            </h1>
            <p className="mt-1 type-secondary text-cream/85">
              {formatDateLong(`${todayKey}T12:00:00+07:00`)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="rounded-control bg-cream/15 px-3 py-2 text-right">
              <p className="type-caption text-cream/80">Sisa / Total Masuk</p>
              <p className="type-body font-bold text-cream tabular-nums">
                {stockSummary.totalRemaining} /{" "}
                {stockSummary.totalConfirmedAllocation} pcs
              </p>
            </div>
            {stockSummary.lowOrEmptyCount > 0 && (
              <div className="rounded-control bg-warning px-3 py-2 text-right text-ink">
                <p className="type-caption font-bold text-ink/80">
                  Perlu Perhatian
                </p>
                <p className="type-body font-bold text-ink tabular-nums">
                  {stockSummary.lowOrEmptyCount} produk menipis/habis
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Filter Pencarian & Kategori */}
      <div className="space-y-3 rounded-panel border border-ink/10 bg-surface-card p-3.5 sm:p-4">
        <div className="relative">
          <label htmlFor={`${baseId}-search`} className="sr-only">
            Cari nama produk di stok booth
          </label>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-subtle"
          />
          <input
            id={`${baseId}-search`}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama produk…"
            className="hit-target w-full rounded-control border border-ink/15 bg-surface-app pl-10 pr-10 type-body text-ink placeholder:text-ink-subtle"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Hapus pencarian"
              className="absolute right-2 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-ink-subtle hover:bg-surface-warm/60 hover:text-ink"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          )}
        </div>

        {/* Mobile dropdown */}
        <div className="flex items-center justify-between gap-2 md:hidden">
          <label
            htmlFor={`${baseId}-category-select`}
            className="type-secondary text-ink-muted"
          >
            Kategori
          </label>
          <select
            id={`${baseId}-category-select`}
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="hit-target rounded-pill bg-primary px-4 type-secondary font-bold text-cream"
          >
            <option value="semua">Semua</option>
            {categories.map((cat) => (
              <option key={cat.slug} value={cat.slug}>
                {cat.label}
              </option>
            ))}
          </select>
        </div>

        {/* Tablet/Desktop chips */}
        <div
          role="group"
          aria-label="Filter kategori stok"
          className="hidden flex-wrap gap-2 md:flex"
        >
          <button
            type="button"
            aria-pressed={selectedCategory === "semua"}
            onClick={() => setSelectedCategory("semua")}
            className={cn(
              "rounded-pill border px-3.5 py-1.5 type-secondary font-bold transition-colors duration-150",
              selectedCategory === "semua"
                ? "border-primary bg-primary text-cream"
                : "border-ink/15 bg-surface-app text-ink hover:bg-surface-warm/50",
            )}
          >
            Semua
          </button>
          {categories.map((cat) => {
            const isActive = selectedCategory === cat.slug;
            return (
              <button
                key={cat.slug}
                type="button"
                aria-pressed={isActive}
                onClick={() =>
                  setSelectedCategory(isActive ? "semua" : cat.slug)
                }
                className={cn(
                  "rounded-pill border px-3.5 py-1.5 type-secondary font-bold transition-colors duration-150",
                  isActive
                    ? "border-primary bg-primary text-cream"
                    : "border-ink/15 bg-surface-app text-ink hover:bg-surface-warm/50",
                )}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Daftar Stok Produk */}
      <section
        aria-label="Daftar sisa stok produk"
        className="overflow-hidden rounded-panel border border-ink/10 bg-surface-card"
      >
        {filteredStocks.length === 0 ? (
          <div className="p-8 text-center">
            <p className="type-body font-bold text-ink">
              Produk tidak ditemukan
            </p>
            <p className="mt-1 type-secondary text-ink-muted">
              Ubah kata kunci pencarian atau pilih kategori Semua.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-ink/10">
            {filteredStocks.map((stock) => {
              const confirmedTotal =
                stock.confirmedOpeningStock + stock.restockedReceived;
              const ratio =
                confirmedTotal > 0 ? stock.realTimeStock / confirmedTotal : 0;
              const progressPct = Math.min(100, Math.max(0, ratio * 100));
              const isEmpty = stock.realTimeStock === 0;
              const isLow = !isEmpty && ratio <= 0.2;
              const lastRestockTime = latestRestockTimeByProduct.get(
                stock.productId,
              );
              const isUnderReview = reviewProductIds.has(stock.productId);

              return (
                <li
                  key={stock.id}
                  className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="type-body font-bold text-ink">
                        {stock.productName}
                      </h2>
                      {isEmpty && (
                        <span className="rounded-pill bg-danger px-2 py-0.5 text-xs font-bold text-cream">
                          Habis
                        </span>
                      )}
                      {isLow && (
                        <span className="rounded-pill bg-warning px-2 py-0.5 text-xs font-bold text-ink">
                          Menipis
                        </span>
                      )}
                    </div>

                    {/* Transparansi alokasi awal + penambahan stok */}
                    <div className="flex flex-wrap items-center gap-1.5 type-caption text-ink-muted">
                      <span className="tabular-nums">
                        Stok awal {stock.confirmedOpeningStock} pcs
                      </span>

                      {stock.restockedReceived > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-pill bg-secondary/12 px-2 py-0.5 font-bold text-secondary tabular-nums">
                          <PackageCheck
                            aria-hidden="true"
                            className="size-3.5"
                          />
                          +{stock.restockedReceived} pcs masuk
                          {lastRestockTime ? ` · ${lastRestockTime}` : ""}
                        </span>
                      )}

                      {stock.inTransitQuantity > 0 && (
                        <Link
                          href="/spg/notifikasi"
                          className="inline-flex items-center gap-1 rounded-pill bg-warning/35 px-2.5 py-0.5 font-bold text-ink transition-colors duration-150 hover:bg-warning/55 tabular-nums"
                        >
                          <Truck aria-hidden="true" className="size-3.5" />+
                          {stock.inTransitQuantity} pcs dalam perjalanan
                          <ArrowRight aria-hidden="true" className="size-3" />
                        </Link>
                      )}

                      {isUnderReview && (
                        <Link
                          href="/spg/notifikasi"
                          className="inline-flex items-center gap-1 rounded-pill border border-warning bg-surface-warm/70 px-2.5 py-0.5 font-bold text-ink hover:bg-surface-warm"
                        >
                          <AlertTriangle
                            aria-hidden="true"
                            className="size-3.5 text-primary"
                          />
                          Selisih ditinjau Owner
                        </Link>
                      )}
                    </div>
                  </div>

                  {/* Sisa / Total + Progress bar */}
                  <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end sm:gap-1.5">
                    <p
                      className={cn(
                        "type-body font-bold tabular-nums",
                        isEmpty ? "text-danger" : "text-ink",
                      )}
                    >
                      {stock.realTimeStock}/{confirmedTotal} pcs
                    </p>
                    <div
                      role="progressbar"
                      aria-label={`Sisa stok ${stock.productName}`}
                      aria-valuenow={stock.realTimeStock}
                      aria-valuemin={0}
                      aria-valuemax={confirmedTotal}
                      className="h-2 w-28 overflow-hidden rounded-pill bg-ink/10 sm:w-36"
                    >
                      <div
                        className={cn(
                          "h-full rounded-pill transition-[width] duration-200",
                          isEmpty
                            ? "bg-danger"
                            : isLow
                              ? "bg-warning"
                              : "bg-secondary",
                        )}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Accordion Riwayat Pergerakan Stok Hari Ini */}
      <section className="overflow-hidden rounded-panel border border-ink/10 bg-surface-card">
        <button
          type="button"
          onClick={() => setIsHistoryOpen((prev) => !prev)}
          aria-expanded={isHistoryOpen}
          aria-controls={`${baseId}-history-panel`}
          className="hit-target flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors duration-150 hover:bg-surface-app sm:px-5"
        >
          <span className="inline-flex items-center gap-2 type-body font-bold text-ink">
            <History aria-hidden="true" className="size-4 text-primary" />
            Riwayat stok hari ini
            <span className="rounded-pill bg-surface-app px-2 py-0.5 type-caption font-bold text-ink-muted tabular-nums">
              {sortedHistory.length} aktivitas
            </span>
          </span>
          {isHistoryOpen ? (
            <ChevronUp aria-hidden="true" className="size-5 text-ink-muted" />
          ) : (
            <ChevronDown aria-hidden="true" className="size-5 text-ink-muted" />
          )}
        </button>

        {isHistoryOpen && (
          <div
            id={`${baseId}-history-panel`}
            className="border-t border-ink/10 px-4 py-3 sm:px-5"
          >
            {sortedHistory.length === 0 ? (
              <p className="py-3 type-secondary text-ink-muted">
                Belum ada pergerakan stok yang tercatat hari ini.
              </p>
            ) : (
              <ol className="divide-y divide-ink/10">
                {sortedHistory.map((entry) => {
                  const badge = HISTORY_BADGE_MAP[entry.action];
                  const deltaLabel =
                    entry.delta > 0 ? `+${entry.delta}` : `${entry.delta}`;
                  return (
                    <li
                      key={entry.id}
                      className="flex flex-wrap items-start justify-between gap-2 py-3 first:pt-1 last:pb-1"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              "rounded-pill px-2 py-0.5 text-xs font-bold",
                              badge.className,
                            )}
                          >
                            {badge.label}
                          </span>
                          <span className="type-body font-bold text-ink">
                            {entry.productName}
                          </span>
                        </div>
                        <p className="type-caption text-ink-muted">
                          {formatWibTime(entry.occurredAt)} · {entry.note}
                        </p>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <p
                          className={cn(
                            "type-body font-bold",
                            entry.delta > 0 ? "text-secondary" : "text-primary",
                          )}
                        >
                          {deltaLabel} pcs
                        </p>
                        <p className="type-caption text-ink-subtle">
                          {entry.availableBefore} → {entry.availableAfter} pcs
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
      </section>

      {/* Banner Informasi Kontak Owner */}
      <aside
        aria-label="Informasi restock"
        className="flex items-start gap-3 rounded-panel border border-warning bg-surface-warm/70 px-4 py-3.5 text-ink"
      >
        <Info
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 text-primary"
        />
        <p className="type-secondary text-ink">
          Hubungi Owner jika ada stok barang habis dan masih memungkinkan untuk
          restock.
        </p>
      </aside>
    </div>
  );
}
