"use client";

import { Eye, EyeOff, Package, Search, Star, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { SafeImage } from "@/components/ui/safe-image";
import { cn } from "@/lib/cn";
import { formatRupiah } from "@/lib/format";
import { useAdminStore } from "../context/admin-store";
import type { AdminProductItem } from "../types";
import {
  AdminFeedbackBanner,
  AdminOwnerApprovalNote,
  VisibilitySwitch,
} from "./admin-ui";

type StatusFilter = "semua" | "tampil" | "sembunyi";

export function AdminProductsView() {
  const { products, toggleProductVisibility } = useAdminStore();
  const baseId = useId();
  const confirmDialogRef = useRef<HTMLDialogElement>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("semua");
  const [categoryFilter, setCategoryFilter] = useState<string>("semua");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    message: string;
    lastToggledId: string | null;
  } | null>(null);
  const [pendingHideProduct, setPendingHideProduct] =
    useState<AdminProductItem | null>(null);

  useEffect(() => {
    const dialog = confirmDialogRef.current;
    if (!dialog) return;
    if (pendingHideProduct && !dialog.open) {
      dialog.showModal();
    } else if (!pendingHideProduct && dialog.open) {
      dialog.close();
    }
  }, [pendingHideProduct]);

  const categories = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      if (!map.has(p.categorySlug)) {
        map.set(p.categorySlug, p.categoryLabel);
      }
    }
    return [...map.entries()].map(([slug, label]) => ({ slug, label }));
  }, [products]);

  const publishedCount = useMemo(
    () => products.filter((p) => p.isPublished).length,
    [products],
  );
  const hiddenCount = products.length - publishedCount;

  const hasActiveFilter =
    searchQuery.trim().length > 0 ||
    statusFilter !== "semua" ||
    categoryFilter !== "semua";

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((product) => {
      if (statusFilter === "tampil" && !product.isPublished) return false;
      if (statusFilter === "sembunyi" && product.isPublished) return false;
      if (categoryFilter !== "semua" && product.categorySlug !== categoryFilter) {
        return false;
      }
      if (q && !product.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [products, searchQuery, statusFilter, categoryFilter]);

  function resetFilters() {
    setSearchQuery("");
    setStatusFilter("semua");
    setCategoryFilter("semua");
  }

  async function executeToggle(productId: string, allowUndo = true) {
    setBusyId(productId);
    const res = await toggleProductVisibility(productId);
    setBusyId(null);
    setFeedback({
      message: res.message,
      lastToggledId: allowUndo && res.ok ? productId : null,
    });
  }

  function handleRequestToggle(product: AdminProductItem) {
    if (product.isPublished && product.isBestSeller) {
      setPendingHideProduct(product);
      return;
    }
    void executeToggle(product.id, true);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="type-heading text-ink">Visibilitas Produk</h1>
        <p className="mt-1 type-secondary text-muted">
          Atur produk mana saja yang ditampilkan atau disembunyikan pada katalog
          Landing Page.
        </p>
      </div>

      {/* Ringkasan KPI 1 baris sejajar di mobile maupun desktop */}
      <section
        aria-label="Ringkasan visibilitas produk"
        className="grid grid-cols-3 gap-2 md:gap-4"
      >
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Package aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span>Total</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight text-ink tabular-nums md:type-heading">
            {products.length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Produk
            </span>
          </p>
        </div>

        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Eye aria-hidden="true" className="size-4 shrink-0 text-success" />
            <span>Ditampilkan</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight text-success tabular-nums md:type-heading">
            {publishedCount}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Produk
            </span>
          </p>
        </div>

        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <EyeOff aria-hidden="true" className="size-4 shrink-0 text-muted" />
            <span>Sembunyi</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight text-ink tabular-nums md:type-heading">
            {hiddenCount}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Produk
            </span>
          </p>
        </div>
      </section>

      <AdminFeedbackBanner
        message={feedback?.message ?? null}
        onDismiss={() => setFeedback(null)}
        undoBusy={busyId !== null}
        onUndo={
          feedback?.lastToggledId
            ? () => {
                const targetId = feedback.lastToggledId;
                if (targetId) void executeToggle(targetId, false);
              }
            : undefined
        }
      />

      {/* Toolbar Pencarian & Filter */}
      <div className="space-y-3 rounded-panel border border-ink/15 bg-surface-card p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1">
            <label htmlFor={`${baseId}-search`} className="sr-only">
              Cari nama produk
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
            />
            <input
              id={`${baseId}-search`}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama produk…"
              className="hit-target w-full rounded-control border border-ink/50 bg-surface-card pl-10 pr-11 type-body text-ink placeholder:text-muted"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Hapus pencarian"
                className="hit-target absolute right-0 top-1/2 inline-flex -translate-y-1/2 items-center justify-center rounded-control text-muted hover:text-ink"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Filter status visibilitas produk"
            className="flex flex-wrap gap-2"
          >
            {(
              [
                { id: "semua", label: "Semua" },
                { id: "tampil", label: "Ditampilkan" },
                { id: "sembunyi", label: "Disembunyikan" },
              ] as const
            ).map((opt) => {
              const active = statusFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(opt.id)}
                  className={cn(
                    "hit-target rounded-full px-4 type-secondary font-bold transition-colors duration-150",
                    active
                      ? "bg-primary text-cream"
                      : "bg-surface-subtle text-ink hover:bg-surface-warm",
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Filter kategori */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/12 pt-3 md:justify-start">
          <span className="type-meta font-bold text-muted">Kategori:</span>

          <select
            aria-label="Filter kategori produk"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="hit-target rounded-full bg-secondary px-4 type-secondary font-bold text-cream md:hidden"
          >
            <option value="semua">Semua kategori</option>
            {categories.map((cat) => (
              <option key={cat.slug} value={cat.slug}>
                {cat.label}
              </option>
            ))}
          </select>

          <div
            role="group"
            aria-label="Filter kategori produk"
            className="hidden flex-wrap gap-2 md:flex"
          >
            <button
              type="button"
              aria-pressed={categoryFilter === "semua"}
              onClick={() => setCategoryFilter("semua")}
              className={cn(
                "hit-target rounded-full px-3.5 type-meta font-bold transition-colors duration-150",
                categoryFilter === "semua"
                  ? "bg-secondary text-cream"
                  : "bg-surface-subtle text-ink hover:bg-surface-warm",
              )}
            >
              Semua
            </button>
            {categories.map((cat) => {
              const active = categoryFilter === cat.slug;
              return (
                <button
                  key={cat.slug}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    setCategoryFilter(active ? "semua" : cat.slug)
                  }
                  className={cn(
                    "hit-target rounded-full px-3.5 type-meta font-bold transition-colors duration-150",
                    active
                      ? "bg-secondary text-cream"
                      : "bg-surface-subtle text-ink hover:bg-surface-warm",
                  )}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Indikator jumlah hasil saat filter aktif */}
        {hasActiveFilter && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/12 pt-2.5 type-meta text-muted">
            <span className="tabular-nums">
              Menampilkan{" "}
              <strong className="text-ink">{filteredProducts.length}</strong>{" "}
              dari {products.length} produk
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="font-bold text-primary underline underline-offset-4 hover:text-primary-hover"
            >
              Reset filter
            </button>
          </div>
        )}
      </div>

      {/* Daftar Produk */}
      {filteredProducts.length === 0 ? (
        <EmptyState
          title="Tidak ada produk yang cocok"
          message="Ubah kata kunci pencarian atau setel ulang filter status dan kategori."
          action={
            <button
              type="button"
              onClick={resetFilters}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Reset filter
            </button>
          }
        />
      ) : (
        <section
          aria-label="Daftar produk Landing Page"
          className="overflow-hidden rounded-panel border border-ink/15 bg-surface-card"
        >
          <ul className="divide-y divide-ink/12">
            {filteredProducts.map((product) => (
              <li
                key={product.id}
                className={cn(
                  "flex flex-col gap-3 px-4 py-3.5 transition-colors duration-150 md:flex-row md:items-center md:justify-between md:px-5",
                  product.isPublished
                    ? "bg-surface-card hover:bg-surface"
                    : "bg-surface-subtle hover:bg-surface",
                )}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <SafeImage
                    src={product.imageUrl}
                    alt={product.name}
                    width={96}
                    height={96}
                    sizes="56px"
                    className={cn(
                      "size-14 shrink-0 rounded-control border border-ink/12 object-cover",
                      !product.isPublished && "opacity-75",
                    )}
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2
                        className={cn(
                          "type-label",
                          product.isPublished ? "text-ink" : "text-muted",
                        )}
                      >
                        {product.name}
                      </h2>
                      {product.isBestSeller && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-warning bg-surface-warm px-2.5 py-0.5 type-meta font-bold text-ink">
                          <Star
                            aria-hidden="true"
                            className="size-3 fill-warning text-warning"
                          />
                          Terlaris
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 type-secondary text-muted tabular-nums">
                      {product.categoryLabel} · {formatRupiah(product.unitPrice)}
                    </p>
                  </div>
                </div>

                <div className="flex justify-end">
                  <VisibilitySwitch
                    checked={product.isPublished}
                    busy={busyId === product.id}
                    label={`Ubah visibilitas ${product.name}`}
                    onToggle={() => handleRequestToggle(product)}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <AdminOwnerApprovalNote />

      {/* Konfirmasi pengamanan bila menyembunyikan produk Terlaris */}
      <dialog
        ref={confirmDialogRef}
        aria-labelledby={`${baseId}-hide-title`}
        onCancel={(event) => {
          event.preventDefault();
          setPendingHideProduct(null);
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-panel border border-ink/15 bg-surface-card p-5 text-ink shadow-[0_8px_24px_rgb(0_0_0/0.12)] backdrop:bg-ink/50"
      >
        <h2 id={`${baseId}-hide-title`} className="type-heading text-ink">
          Sembunyikan produk Terlaris?
        </h2>
        <p className="mt-2 type-secondary text-muted">
          <strong className="text-ink">{pendingHideProduct?.name}</strong>{" "}
          sedang ditandai Terlaris oleh Owner di Landing Page. Menyembunyikannya
          akan menghilangkan produk ini dari tampilan publik.
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={() => setPendingHideProduct(null)}
            className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-label text-ink hover:bg-surface-subtle"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => {
              const target = pendingHideProduct;
              setPendingHideProduct(null);
              if (target) void executeToggle(target.id, true);
            }}
            className="hit-target rounded-control bg-primary px-4 type-label text-cream hover:bg-primary-hover"
          >
            Ya, sembunyikan
          </button>
        </div>
      </dialog>
    </div>
  );
}
