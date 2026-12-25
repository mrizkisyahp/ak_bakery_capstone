"use client";

import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  History,
  Info,
  Package,
  PackageCheck,
  Search,
  Truck,
  X,
} from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { ExpandableFilterChips } from "@/components/ui/expandable-filter-chips";
import { ClientPaginationBar } from "@/components/ui/pagination-bar";
import { RubberBandContainer } from "@/components/ui/rubber-band";
import { SmoothExpand } from "@/components/ui/smooth-expand";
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
    className: "bg-surface-subtle text-ink",
  },
  REPLENISHMENT_RECEIVED: {
    label: "Tambahan Masuk",
    className: "bg-success text-cream",
  },
  SALE: {
    label: "Terjual",
    className: "bg-surface-warm text-ink",
  },
};

const STOCK_PAGE_SIZE = 12;
const HISTORY_PAGE_SIZE = 10;

export function SpgStockView() {
  const {
    todayKey,
    activeAssignment,
    dailyStocks,
    stockHistory,
    deliveries,
    pendingDeliveriesCount,
  } = useSpgStore();
  const baseId = useId();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("semua");
  const [stockPage, setStockPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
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
    let pendingFirstCount = 0;
    for (const stock of dailyStocks) {
      const confirmedTotal =
        stock.confirmedOpeningStock + stock.restockedReceived;
      const isPendingFirst =
        confirmedTotal === 0 &&
        (stock.inTransitQuantity > 0 || reviewProductIds.has(stock.productId));
      totalRemaining += stock.realTimeStock;
      totalConfirmedAllocation += confirmedTotal;
      if (isPendingFirst) {
        pendingFirstCount += 1;
        continue;
      }
      const ratio = confirmedTotal > 0 ? stock.realTimeStock / confirmedTotal : 0;
      if (stock.realTimeStock === 0 || ratio <= 0.2) {
        lowOrEmptyCount += 1;
      }
    }
    return {
      totalRemaining,
      totalConfirmedAllocation,
      lowOrEmptyCount,
      pendingFirstCount,
    };
  }, [dailyStocks, reviewProductIds]);

  const sortedHistory = useMemo(
    () =>
      stockHistory
        .filter(
          (entry) =>
            !(
              entry.action === "OPENING" &&
              entry.availableBefore === 0 &&
              entry.availableAfter === 0
            ),
        )
        .sort(
          (a, b) =>
            new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
        ),
    [stockHistory],
  );

  const safeStockPage = Math.min(
    stockPage,
    Math.max(1, Math.ceil(filteredStocks.length / STOCK_PAGE_SIZE)),
  );
  const paginatedStocks = useMemo(
    () =>
      filteredStocks.slice(
        (safeStockPage - 1) * STOCK_PAGE_SIZE,
        safeStockPage * STOCK_PAGE_SIZE,
      ),
    [filteredStocks, safeStockPage],
  );

  const safeHistoryPage = Math.min(
    historyPage,
    Math.max(1, Math.ceil(sortedHistory.length / HISTORY_PAGE_SIZE)),
  );
  const paginatedHistory = useMemo(
    () =>
      sortedHistory.slice(
        (safeHistoryPage - 1) * HISTORY_PAGE_SIZE,
        safeHistoryPage * HISTORY_PAGE_SIZE,
      ),
    [sortedHistory, safeHistoryPage],
  );

  const stockSubNav = (
    <nav
      aria-label="Navigasi menu stok booth"
      className="grid grid-cols-2 gap-2 rounded-panel border border-ink/12 bg-surface-card p-1.5"
    >
      <span
        aria-current="page"
        className="hit-target inline-flex items-center justify-center gap-2 rounded-control bg-primary px-3 type-secondary font-bold text-cream"
      >
        <Package aria-hidden="true" className="size-4 shrink-0" />
        <span>Stok Tersedia</span>
      </span>
      <Link
        href="/spg/notifikasi"
        className="hit-target inline-flex items-center justify-center gap-2 rounded-control px-3 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
      >
        <PackageCheck aria-hidden="true" className="size-4 shrink-0 text-primary" />
        <span>Terima Barang</span>
        {pendingDeliveriesCount > 0 && (
          <span className="rounded-full bg-danger px-2 py-0.5 text-[11px] font-bold tabular-nums text-cream">
            {pendingDeliveriesCount}
          </span>
        )}
      </Link>
    </nav>
  );

  if (!activeAssignment) {
    return (
      <div className="space-y-4">
        <h1 className="type-heading text-ink">Stok Booth</h1>
        {deliveries.length > 0 && stockSubNav}
        <EmptyState
          icon={<CalendarDays aria-hidden="true" className="size-8" />}
          title="Belum ada stok booth aktif hari ini"
          message="Daftar stok akan tampil otomatis saat Anda sedang bertugas pada jadwal event aktif."
          action={
            <Link
              href="/spg/jadwal"
              className="hit-target inline-flex items-center justify-center rounded-control bg-primary px-4 type-label text-cream transition-colors duration-150 hover:bg-primary-hover"
            >
              Lihat jadwal event
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {stockSubNav}

      {/* Banner aksi cepat saat ada kiriman masuk yang menunggu diterima */}
      {pendingDeliveriesCount > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-panel border-2 border-primary/35 bg-surface-warm px-4 py-3 text-ink"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-control bg-primary text-cream">
              <Truck aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="type-label text-ink">
                Ada {pendingDeliveriesCount} kiriman stok baru masuk
              </p>
              <p className="type-meta text-muted">
                Cek fisik lalu terima barang agar stok langsung masuk ke Kasir.
              </p>
            </div>
          </div>
          <Link
            href="/spg/notifikasi"
            className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover"
          >
            <span>Cek &amp; Terima</span>
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      )}

      {/* Header Event Aktif & 2 Kartu Ringkasan Stok yang Jelas */}
      <section aria-label="Ringkasan stok booth" className="space-y-4">
        <div className="rounded-panel bg-primary p-5 text-cream">
          <p className="type-meta text-cream/80">Stok Booth Hari Ini</p>
          <h1 className="mt-0.5 type-heading text-cream">
            Stok: {activeAssignment.eventName}
          </h1>
          <p className="mt-1 type-secondary text-cream/85">
            {formatDateLong(`${todayKey}T12:00:00+07:00`)}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex items-center gap-3.5 rounded-panel border border-ink/15 bg-surface-card p-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-control bg-surface-subtle text-primary">
              <Package aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="type-secondary text-muted">Sisa / Total Masuk</p>
              <p className="mt-0.5 type-heading text-ink tabular-nums">
                {stockSummary.totalRemaining} /{" "}
                {stockSummary.totalConfirmedAllocation}{" "}
                <span className="type-secondary font-normal text-muted">
                  pcs
                </span>
              </p>
            </div>
          </div>

          <div
            className={cn(
              "flex items-center gap-3.5 rounded-panel border-2 p-4",
              stockSummary.lowOrEmptyCount > 0
                ? "border-warning bg-surface-warm text-ink"
                : "border-ink/12 bg-surface-card text-ink",
            )}
          >
            <span
              className={cn(
                "grid size-11 shrink-0 place-items-center rounded-control",
                stockSummary.lowOrEmptyCount > 0
                  ? "bg-warning text-ink"
                  : "bg-success text-cream",
              )}
            >
              {stockSummary.lowOrEmptyCount > 0 ? (
                <AlertTriangle aria-hidden="true" className="size-5" />
              ) : (
                <PackageCheck aria-hidden="true" className="size-5" />
              )}
            </span>
            <div className="min-w-0">
              <p className="type-secondary font-bold text-ink">
                {stockSummary.lowOrEmptyCount > 0
                  ? "Perlu Perhatian"
                  : "Kondisi Stok"}
              </p>
              <p className="mt-0.5 type-heading text-ink tabular-nums">
                {stockSummary.lowOrEmptyCount > 0
                  ? `${stockSummary.lowOrEmptyCount} produk menipis/habis`
                  : stockSummary.pendingFirstCount > 0
                    ? `${stockSummary.pendingFirstCount} produk baru dalam perjalanan`
                    : "Semua stok aman"}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Filter Pencarian & Kategori */}
      <div className="space-y-3 rounded-panel border border-ink/12 bg-surface-card p-4">
        <div className="relative">
          <label htmlFor={`${baseId}-search`} className="sr-only">
            Cari nama produk di stok booth
          </label>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
          />
          <input
            id={`${baseId}-search`}
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setStockPage(1);
            }}
            placeholder="Cari nama produk…"
            className="hit-target w-full rounded-control border border-ink/50 bg-surface-card pl-10 pr-11 type-body text-ink placeholder:text-muted"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setStockPage(1);
              }}
              aria-label="Hapus pencarian"
              className="hit-target absolute right-0 top-1/2 inline-flex -translate-y-1/2 items-center justify-center rounded-control text-muted hover:text-ink"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          )}
        </div>

        {/* Mobile dropdown */}
        <div className="flex items-center justify-between gap-2 md:hidden">
          <label
            htmlFor={`${baseId}-category-select`}
            className="type-secondary text-muted"
          >
            Kategori
          </label>
          <select
            id={`${baseId}-category-select`}
            value={selectedCategory}
            onChange={(e) => {
              setSelectedCategory(e.target.value);
              setStockPage(1);
            }}
            className="hit-target rounded-full bg-primary px-4 type-secondary font-bold text-cream"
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
        <ExpandableFilterChips
          ariaLabel="Filter kategori stok"
          allValue="semua"
          allLabel="Semua"
          value={selectedCategory}
          onChange={(nextValue) => {
            setSelectedCategory(nextValue);
            setStockPage(1);
          }}
          options={categories.map((cat) => ({
            value: cat.slug,
            label: cat.label,
          }))}
          maxVisible={7}
          size="sm"
          className="hidden md:block"
        />
      </div>

      {/* Daftar Stok Produk */}
      {filteredStocks.length === 0 ? (
        <EmptyState
          title="Produk tidak ditemukan"
          message="Ubah kata kunci pencarian atau pilih kategori Semua."
        />
      ) : (
        <div className="space-y-4">
          <section
            aria-label="Daftar sisa stok produk"
            className="overflow-hidden rounded-panel border border-ink/12 bg-surface-card"
          >
            <ul className="divide-y divide-ink/12">
              {paginatedStocks.map((stock) => {
              const confirmedTotal =
                stock.confirmedOpeningStock + stock.restockedReceived;
              const isUnderReview = reviewProductIds.has(stock.productId);
              const isPendingFirst =
                confirmedTotal === 0 &&
                (stock.inTransitQuantity > 0 || isUnderReview);
              const ratio =
                confirmedTotal > 0 ? stock.realTimeStock / confirmedTotal : 0;
              const clampedRatio = Math.min(1, Math.max(0, ratio));
              const isEmpty = !isPendingFirst && stock.realTimeStock === 0;
              const isLow = !isPendingFirst && !isEmpty && ratio <= 0.2;
              const lastRestockTime = latestRestockTimeByProduct.get(
                stock.productId,
              );

              return (
                <li
                  key={stock.id}
                  className="flex flex-col gap-3 px-4 py-4 md:flex-row md:items-center md:justify-between md:px-5"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="type-label text-ink">
                        {stock.productName}
                      </h2>
                      {isPendingFirst && (
                        <span className="rounded-full bg-info px-2.5 py-0.5 type-meta font-bold text-cream">
                          Menunggu Konfirmasi
                        </span>
                      )}
                      {isEmpty && (
                        <span className="rounded-full bg-danger px-2.5 py-0.5 type-meta font-bold text-cream">
                          Habis
                        </span>
                      )}
                      {isLow && (
                        <span className="rounded-full bg-warning px-2.5 py-0.5 type-meta font-bold text-ink">
                          Menipis
                        </span>
                      )}
                    </div>

                    {/* Transparansi alokasi awal + penambahan stok (status §4.4) */}
                    <div className="flex flex-wrap items-center gap-2 type-meta text-muted">
                      {!isPendingFirst && (
                        <span className="tabular-nums">
                          Stok awal {stock.confirmedOpeningStock} pcs
                        </span>
                      )}

                      {stock.restockedReceived > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-success px-2.5 py-0.5 font-bold text-cream tabular-nums">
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
                          className="inline-flex items-center gap-1 rounded-full bg-info px-2.5 py-0.5 font-bold text-cream tabular-nums transition-colors duration-150 hover:bg-secondary-hover"
                        >
                          <Truck aria-hidden="true" className="size-3.5" />+
                          {stock.inTransitQuantity} pcs dalam perjalanan
                          <ArrowRight aria-hidden="true" className="size-3" />
                        </Link>
                      )}

                      {isUnderReview && (
                        <Link
                          href="/spg/notifikasi"
                          className="inline-flex items-center gap-1 rounded-full bg-warning px-2.5 py-0.5 font-bold text-ink transition-colors duration-150 hover:bg-surface-warm"
                        >
                          <AlertTriangle
                            aria-hidden="true"
                            className="size-3.5"
                          />
                          Selisih ditinjau Owner
                        </Link>
                      )}
                    </div>
                  </div>

                  {/* Sisa / Total + Progress bar (scaleX GPU-safe per DS §7.2) */}
                  <div className="flex shrink-0 items-center justify-between gap-3 md:flex-col md:items-end md:gap-1.5">
                    {isPendingFirst ? (
                      <p className="type-meta font-bold tabular-nums text-info">
                        +{stock.inTransitQuantity} pcs masuk (belum dikonfirmasi)
                      </p>
                    ) : (
                      <>
                        <p
                          className={cn(
                            "type-label tabular-nums",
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
                          className="h-2 w-28 overflow-hidden rounded-full bg-surface-subtle md:w-36"
                        >
                          <div
                            className={cn(
                              "h-full w-full origin-left rounded-full transition-transform duration-200 motion-reduce:transition-none",
                              isEmpty
                                ? "bg-danger"
                                : isLow
                                  ? "bg-warning"
                                  : "bg-success",
                            )}
                            style={{ transform: `scaleX(${clampedRatio})` }}
                          />
                        </div>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
            </ul>
          </section>

          <ClientPaginationBar
            ariaLabel="Navigasi halaman stok booth"
            currentPage={safeStockPage}
            totalItems={filteredStocks.length}
            pageSize={STOCK_PAGE_SIZE}
            itemLabel="produk"
            onPageChange={setStockPage}
          />
        </div>
      )}

      {/* Accordion Riwayat Pergerakan Stok Hari Ini */}
      <section className="overflow-hidden rounded-panel border border-ink/12 bg-surface-card">
        <button
          type="button"
          onClick={() => setIsHistoryOpen((prev) => !prev)}
          aria-expanded={isHistoryOpen}
          aria-controls={`${baseId}-history-panel`}
          className="hit-target flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors duration-150 hover:bg-surface md:px-5"
        >
          <span className="inline-flex items-center gap-2 type-label text-ink">
            <History aria-hidden="true" className="size-4 text-primary" />
            Riwayat stok hari ini
            <span className="rounded-full bg-surface-subtle px-2.5 py-0.5 type-meta font-bold text-ink tabular-nums">
              {sortedHistory.length} aktivitas
            </span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-5 text-muted transition-transform duration-200 motion-reduce:transition-none",
              isHistoryOpen && "rotate-180",
            )}
          />
        </button>

        <SmoothExpand open={isHistoryOpen} id={`${baseId}-history-panel`}>
          <RubberBandContainer
            axis="y"
            className="max-h-96 overflow-y-auto border-t border-dashed border-ink/25 bg-surface-subtle px-4 py-3 md:px-5"
          >
            {sortedHistory.length === 0 ? (
              <p className="py-3 type-secondary text-muted">
                Belum ada pergerakan stok yang tercatat hari ini.
              </p>
            ) : (
              <div className="space-y-3">
                <ol className="divide-y divide-ink/12">
                  {paginatedHistory.map((entry) => {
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
                              "rounded-full px-2.5 py-0.5 type-meta font-bold",
                              badge.className,
                            )}
                          >
                            {badge.label}
                          </span>
                          <span className="type-label text-ink">
                            {entry.productName}
                          </span>
                        </div>
                        <p className="type-meta text-muted">
                          {formatWibTime(entry.occurredAt)} · {entry.note}
                        </p>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <p
                          className={cn(
                            "type-label",
                            entry.delta > 0 ? "text-success" : "text-primary",
                          )}
                        >
                          {deltaLabel} pcs
                        </p>
                        <p className="type-meta text-muted">
                          {entry.availableBefore} → {entry.availableAfter} pcs
                        </p>
                      </div>
                    </li>
                  );
                })}
                </ol>

                <ClientPaginationBar
                  ariaLabel="Navigasi halaman riwayat pergerakan stok"
                  currentPage={safeHistoryPage}
                  totalItems={sortedHistory.length}
                  pageSize={HISTORY_PAGE_SIZE}
                  itemLabel="aktivitas"
                  onPageChange={setHistoryPage}
                />
              </div>
            )}
          </RubberBandContainer>
        </SmoothExpand>
      </section>

      {/* Banner Informasi Kontak Owner */}
      <aside
        aria-label="Informasi restock"
        className="flex items-center gap-3 rounded-panel border border-warning bg-surface-warm px-4 py-3.5 text-ink"
      >
        <Info
          aria-hidden="true"
          className="size-5 shrink-0 text-primary"
        />
        <p className="type-secondary text-ink">
          Hubungi Owner jika ada stok barang habis dan masih memungkinkan untuk
          restock.
        </p>
      </aside>
    </div>
  );
}
