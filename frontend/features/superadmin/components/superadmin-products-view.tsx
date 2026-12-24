"use client";

import {
  ArrowUpRight,
  Eye,
  History,
  Images,
  Package,
  Pencil,
  Plus,
  Star,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { ExpandableFilterChips } from "@/components/ui/expandable-filter-chips";
import { SafeImage } from "@/components/ui/safe-image";
import { Tooltip } from "@/components/ui/tooltip";
import { VisibilitySwitch } from "@/components/ui/visibility-switch";
import { formatWibDateTimeShort } from "@/features/spg/lib/format-spg";
import { cn } from "@/lib/cn";
import { env } from "@/lib/env";
import { formatCategoryLabel, formatRupiah } from "@/lib/format";
import {
  useSuperadminStore,
  type CreateProductInput,
} from "../context/superadmin-store";
import { PRODUCT_CATEGORY_OPTIONS } from "../data/mock";
import {
  formatThousandsId,
  parseFormattedNumber,
  stripNonDigits,
} from "../lib/input-formatters";
import {
  validateDuplicate,
  validateNonNegativeInt,
  validatePositiveInt,
  validateRequiredText,
} from "../lib/validators";
import type {
  ActionFeedback,
  AuditDiffItem,
  ProductPriceHistoryItem,
  SuperadminProduct,
} from "../types";
import {
  ConfirmActionDialog,
  FormModalDialog,
  SuperadminFeedbackBanner,
  type ConfirmActionConfig,
} from "./confirm-dialog";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";
import { EntityGalleryModal } from "./entity-gallery-modal";
import { ImageUploadField } from "./image-upload-field";

interface ProductFormState {
  name: string;
  categorySlug: string;
  unitPrice: string;
  hpp: string;
  composition: string;
  description: string;
  imageUrl: string | null;
  isAvailable: boolean;
  isPublished: boolean;
  canSellIndividually: boolean;
}

const EMPTY_FORM: ProductFormState = {
  name: "",
  categorySlug: "",
  unitPrice: "",
  hpp: "",
  composition: "",
  description: "",
  imageUrl: null,
  isAvailable: true,
  isPublished: true,
  canSellIndividually: true,
};

export function SuperadminProductsView() {
  const {
    products,
    productCategories,
    createProduct,
    updateProduct,
    toggleProductVisibility,
    deleteProduct,
    loadProductPriceHistories,
  } = useSuperadminStore();

  const [galleryTarget, setGalleryTarget] = useState<SuperadminProduct | null>(
    null,
  );
  const [priceHistoryTarget, setPriceHistoryTarget] =
    useState<SuperadminProduct | null>(null);
  const [priceHistories, setPriceHistories] = useState<
    ProductPriceHistoryItem[]
  >([]);
  const [priceHistoryLoading, setPriceHistoryLoading] = useState(false);

  async function openPriceHistory(product: SuperadminProduct) {
    setPriceHistoryTarget(product);
    setPriceHistories([]);
    setPriceHistoryLoading(true);
    try {
      const list = await loadProductPriceHistories(product.id);
      setPriceHistories(list);
    } finally {
      setPriceHistoryLoading(false);
    }
  }

  const [categoryFilter, setCategoryFilter] = useState("all");
  const [visibilityFilter, setVisibilityFilter] = useState("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] =
    useState<SuperadminProduct | null>(null);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmActionConfig | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);

  const dynamicCategories = useMemo(() => {
    const map = new Map<string, string>();
    // Prioritaskan kategori resmi dari backend (API mode) agar tidak tercampur dengan daftar mock
    for (const c of productCategories) {
      map.set(c.id, formatCategoryLabel(c.name));
    }
    for (const p of products) {
      if (!map.has(p.categorySlug)) {
        map.set(p.categorySlug, formatCategoryLabel(p.categoryLabel));
      }
    }
    // Fallback ke opsi mock hanya di mode mock bila belum ada kategori
    if (map.size === 0 && env.dataSource === "mock") {
      for (const c of PRODUCT_CATEGORY_OPTIONS) {
        map.set(c.slug, c.label);
      }
    }
    return [...map.entries()].map(([value, label]) => ({ value, label }));
  }, [productCategories, products]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (categoryFilter !== "all" && p.categorySlug !== categoryFilter) {
        return false;
      }
      if (visibilityFilter === "published" && !p.isPublished) return false;
      if (visibilityFilter === "hidden" && p.isPublished) return false;
      return true;
    });
  }, [products, categoryFilter, visibilityFilter]);

  const counts = useMemo(() => {
    const published = products.filter((p) => p.isPublished).length;
    const bestSellers = products.filter((p) => p.isBestSeller).length;
    return { total: products.length, published, bestSellers };
  }, [products]);

  function openCreateModal() {
    setEditingProduct(null);
    setForm({
      ...EMPTY_FORM,
      categorySlug: dynamicCategories[0]?.value ?? "",
    });
    setErrors({});
    setModalOpen(true);
  }

  function openEditModal(product: SuperadminProduct) {
    setEditingProduct(product);
    setForm({
      name: product.name,
      categorySlug: product.categorySlug,
      unitPrice: formatThousandsId(product.unitPrice),
      hpp: formatThousandsId(product.hpp),
      composition: product.composition,
      description: product.description,
      imageUrl: product.imageUrl,
      isAvailable: product.isAvailable,
      isPublished: product.isPublished,
      canSellIndividually: true,
    });
    setErrors({});
    setModalOpen(true);
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};

    const nameErr =
      validateRequiredText(form.name, "Nama produk", 2, 100) ??
      validateDuplicate(
        form.name,
        products
          .filter((p) => p.id !== editingProduct?.id)
          .map((p) => p.name),
        "Nama produk",
      );
    if (nameErr) nextErrors.name = nameErr;

    const priceRes = validatePositiveInt(
      stripNonDigits(form.unitPrice),
      "Harga jual",
      10_000_000,
    );
    if (priceRes.error) nextErrors.unitPrice = priceRes.error;

    const hppRes = validateNonNegativeInt(
      stripNonDigits(form.hpp),
      "HPP (biaya pokok)",
    );
    if (hppRes.error) nextErrors.hpp = hppRes.error;

    const compErr = validateRequiredText(form.composition, "Komposisi", 3, 240);
    if (compErr) nextErrors.composition = compErr;

    const descErr = validateRequiredText(form.description, "Deskripsi singkat", 5, 320);
    if (descErr) nextErrors.description = descErr;

    const catOpt = dynamicCategories.find(
      (c) => c.value === form.categorySlug,
    ) ?? dynamicCategories[0];
    if (!catOpt) {
      nextErrors.categorySlug =
        "Tambahkan kategori produk terlebih dahulu di Master Referensi.";
    }

    if (
      Object.keys(nextErrors).length > 0 ||
      priceRes.value === null ||
      hppRes.value === null ||
      !catOpt
    ) {
      setErrors(nextErrors);
      return;
    }

    const payload: CreateProductInput = {
      name: form.name.trim(),
      categorySlug: catOpt.value,
      categoryLabel: catOpt.label,
      unitPrice: priceRes.value,
      hpp: hppRes.value,
      composition: form.composition.trim(),
      description: form.description.trim(),
      imageUrl: form.imageUrl,
      isAvailable: form.isAvailable,
      isPublished: form.isPublished,
      canSellIndividually: form.canSellIndividually,
    };

    const changes: AuditDiffItem[] = editingProduct
      ? [
          { field: "Nama produk", before: editingProduct.name, after: payload.name },
          {
            field: "Harga jual",
            before: formatRupiah(editingProduct.unitPrice),
            after: formatRupiah(payload.unitPrice),
          },
          {
            field: "HPP",
            before: formatRupiah(editingProduct.hpp),
            after: formatRupiah(payload.hpp),
          },
          {
            field: "Visibilitas",
            before: editingProduct.isPublished ? "Ditampilkan" : "Disembunyikan",
            after: payload.isPublished ? "Ditampilkan" : "Disembunyikan",
          },
          ...(!payload.canSellIndividually
            ? [
                {
                  field: "Tujuan penjualan",
                  before: "Produk Katalog Satuan",
                  after: "Khusus Isian Snack Box",
                },
              ]
            : []),
        ]
      : [
          { field: "Nama produk", before: null, after: payload.name },
          { field: "Kategori", before: null, after: payload.categoryLabel },
          {
            field: "Tujuan penjualan",
            before: null,
            after: payload.canSellIndividually
              ? "Produk Katalog Satuan"
              : "Khusus Isian Snack Box",
          },
          { field: "Harga jual", before: null, after: formatRupiah(payload.unitPrice) },
          { field: "HPP", before: null, after: formatRupiah(payload.hpp) },
        ];

    setModalOpen(false);
    setConfirmConfig({
      title: editingProduct
        ? `Simpan perubahan produk "${payload.name}"?`
        : `Tambahkan produk "${payload.name}"?`,
      description: editingProduct
        ? "Perubahan harga, HPP, atau visibilitas akan segera berlaku pada katalog dan pencatatan."
        : "Produk baru akan masuk ke daftar master katalog AK Bakery.",
      confirmLabel: editingProduct ? "Simpan Perubahan" : "Tambah Produk",
      onBack: () => setModalOpen(true),
      changes,
      onConfirm: async () => {
        const res = editingProduct
          ? await updateProduct(editingProduct.id, payload)
          : await createProduct(payload);
        setFeedback(res);
      },
    });
  }

  async function handleInstantToggleVisibility(product: SuperadminProduct) {
    setBusyToggleId(product.id);
    try {
      setFeedback(await toggleProductVisibility(product.id));
    } finally {
      setBusyToggleId(null);
    }
  }

  function requestDelete(product: SuperadminProduct) {
    setConfirmConfig({
      title: `Hapus produk "${product.name}"?`,
      description:
        "Produk akan dihapus dari katalog aktif (soft delete). Riwayat transaksi yang sudah tercatat tetap terjaga.",
      confirmLabel: "Hapus",
      tone: "danger",
      changes: [
        { field: "Produk", before: product.name, after: "Dihapus dari katalog aktif" },
      ],
      onConfirm: async () => setFeedback(await deleteProduct(product.id)),
    });
  }

  const hasPriceInput = stripNonDigits(form.unitPrice).length > 0;
  const hasHppInput = stripNonDigits(form.hpp).length > 0;
  const liveMargin =
    hasPriceInput && hasHppInput
      ? parseFormattedNumber(form.unitPrice) - parseFormattedNumber(form.hpp)
      : null;

  const columns: DataTableColumn<SuperadminProduct>[] = [
    {
      id: "name",
      header: "Produk",
      initialWidth: 260,
      minWidth: 200,
      sortValue: (p) => p.name,
      cell: (p) => (
        <div className="flex items-center gap-3">
          <div className="relative size-11 shrink-0 overflow-hidden rounded-control border border-ink/15 bg-surface-subtle">
            <SafeImage
              src={p.imageUrl}
              alt={p.name}
              fill
              sizes="44px"
              unoptimized={Boolean(p.imageUrl?.startsWith("data:"))}
              className="object-cover"
            />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p title={p.name} className="truncate font-bold text-ink">
                {p.name}
              </p>
              {p.isBestSeller && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-surface-warm px-2 py-0.5 type-meta font-bold text-ink">
                  <Star aria-hidden="true" className="size-3 fill-warning text-warning" />
                  Terlaris
                </span>
              )}
            </div>
            <p title={p.categoryLabel} className="truncate type-meta text-muted">
              {p.categoryLabel}
            </p>
          </div>
        </div>
      ),
    },
    {
      id: "unitPrice",
      header: "Harga Jual",
      align: "right",
      initialWidth: 125,
      sortValue: (p) => p.unitPrice,
      cell: (p) => <span className="font-bold">{formatRupiah(p.unitPrice)}</span>,
    },
    {
      id: "hpp",
      header: "HPP",
      align: "right",
      initialWidth: 115,
      sortValue: (p) => p.hpp,
      cell: (p) => <span className="text-muted">{formatRupiah(p.hpp)}</span>,
    },
    {
      id: "margin",
      header: "Est. Margin",
      align: "right",
      initialWidth: 130,
      sortValue: (p) => p.unitPrice - p.hpp,
      cell: (p) => {
        const margin = p.unitPrice - p.hpp;
        return (
          <span
            className={cn(
              "font-bold",
              margin < 0 ? "text-danger" : "text-success",
            )}
          >
            {formatRupiah(margin)}
          </span>
        );
      },
    },
    {
      id: "status",
      header: "Visibilitas",
      initialWidth: 175,
      sortValue: (p) => (p.isPublished ? "1" : "0"),
      cell: (p) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <VisibilitySwitch
            checked={p.isPublished}
            busy={busyToggleId === p.id}
            compact
            label={`${p.isPublished ? "Sembunyikan" : "Tampilkan"} ${p.name}`}
            onToggle={() => void handleInstantToggleVisibility(p)}
          />
          {!p.isAvailable && (
            <span className="rounded-full bg-surface-warm px-2.5 py-0.5 type-meta font-bold text-ink">
              Habis
            </span>
          )}
        </div>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 195,
      minWidth: 180,
      cell: (p) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <Tooltip label="Galeri multi-foto produk">
            <button
              type="button"
              onClick={() => setGalleryTarget(p)}
              aria-label={`Kelola galeri foto ${p.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink transition-colors duration-150 hover:bg-surface-subtle"
            >
              <Images aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label="Riwayat perubahan harga & HPP">
            <button
              type="button"
              onClick={() => void openPriceHistory(p)}
              aria-label={`Riwayat harga ${p.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink transition-colors duration-150 hover:bg-surface-subtle"
            >
              <History aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label="Ubah produk">
            <button
              type="button"
              onClick={() => openEditModal(p)}
              aria-label={`Ubah ${p.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink transition-colors duration-150 hover:bg-surface-subtle"
            >
              <Pencil aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label="Hapus produk">
            <button
              type="button"
              onClick={() => requestDelete(p)}
              aria-label={`Hapus ${p.name}`}
              className="hit-target grid place-items-center rounded-control border border-danger/40 bg-surface-card text-danger transition-colors duration-150 hover:bg-danger hover:text-cream"
            >
              <Trash2 aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="type-heading text-ink">Kelola Produk</h1>
          <p className="mt-1 type-secondary text-muted">
            Atur katalog roti, harga jual, HPP, dan visibilitas Landing Page.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover"
        >
          <Plus aria-hidden="true" className="size-4" />
          Tambah Produk
        </button>
      </div>

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      {/* Ringkasan 1 baris (mobile & desktop) dengan ikon pembeda & sans-serif konsisten */}
      <div className="grid grid-cols-3 gap-2 md:gap-4">
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Package aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span>Total Katalog</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {counts.total}{" "}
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
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-success md:text-2xl">
            {counts.published}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Produk
            </span>
          </p>
        </div>
        <Tooltip label="Dihitung otomatis dari 4 produk paling banyak terjual dalam 90 hari terakhir.">
          <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
            <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
              <Star aria-hidden="true" className="size-4 shrink-0 text-warning" />
              <span>Terlaris (90 hari)</span>
            </p>
            <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-primary md:text-2xl">
              {counts.bestSellers}{" "}
              <span className="type-meta font-normal text-muted md:type-secondary">
                Produk
              </span>
            </p>
          </div>
        </Tooltip>
      </div>

      {/* Filter Kategori Berbentuk Chip Expandable (7 awal + expand mengalir penuh) */}
      <div className="rounded-panel border border-ink/15 bg-surface-card p-3.5 md:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 md:flex-col md:items-start md:gap-2.5">
          <div className="flex w-full items-center justify-between gap-2">
            <span className="type-meta font-bold text-muted">Kategori:</span>
            <Link
              href="/superadmin/referensi?tab=produk"
              className="inline-flex items-center gap-1 type-meta font-bold text-primary underline-offset-4 hover:text-primary-hover hover:underline"
            >
              <span>Atur Kategori Produk</span>
              <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
            </Link>
          </div>
          <select
            aria-label="Filter kategori produk"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink md:hidden"
          >
            <option value="all">Semua kategori</option>
            {dynamicCategories.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          <ExpandableFilterChips
            ariaLabel="Filter kategori produk"
            options={dynamicCategories}
            value={categoryFilter}
            onChange={setCategoryFilter}
            allValue="all"
            allLabel="Semua"
            maxVisible={7}
            size="sm"
            className="hidden md:block"
          />
        </div>
      </div>

      <SuperadminDataTable
        rows={filteredProducts}
        getRowId={(p) => p.id}
        columns={columns}
        caption="Daftar master produk AK Bakery"
        searchPlaceholder="Cari nama produk atau kategori…"
        searchFilter={(p, q) =>
          p.name.toLowerCase().includes(q) ||
          p.categoryLabel.toLowerCase().includes(q)
        }
        hasActiveExternalFilters={
          categoryFilter !== "all" || visibilityFilter !== "all"
        }
        onResetExternalFilters={() => {
          setCategoryFilter("all");
          setVisibilityFilter("all");
        }}
        rowHighlight={(p) => (!p.isPublished ? "muted" : "default")}
        filterControls={
          <select
            aria-label="Filter visibilitas produk"
            value={visibilityFilter}
            onChange={(e) => setVisibilityFilter(e.target.value)}
            className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
          >
            <option value="all">Semua visibilitas</option>
            <option value="published">Ditampilkan</option>
            <option value="hidden">Disembunyikan</option>
          </select>
        }
        emptyTitle="Belum ada produk di katalog"
        emptyDescription="Tambahkan produk pertama untuk mulai menampilkannya di Landing Page dan mencatat penjualan."
        emptyAction={
          <button
            type="button"
            onClick={openCreateModal}
            className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
          >
            <Plus aria-hidden="true" className="size-4" />
            Tambah Produk
          </button>
        }
      />

      {/* Modal Tambah / Ubah Produk */}
      <FormModalDialog
        open={modalOpen}
        title={editingProduct ? "Ubah Produk" : "Tambah Produk"}
        subtitle="Semua kolom bertanda * wajib diisi dan divalidasi sebelum konfirmasi."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleFormSubmit} noValidate className="space-y-4">
          <ImageUploadField
            label="Foto produk"
            value={form.imageUrl}
            onChange={(url) => setForm((f) => ({ ...f, imageUrl: url }))}
            helperText="Disarankan rasio 4:3 atau 1:1 (PNG, JPG, WebP · maks. 5 MB, otomatis dikonversi ke WebP)."
          />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Nama produk <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => {
                  setForm((f) => ({ ...f, name: e.target.value }));
                  setErrors((err) => ({ ...err, name: "" }));
                }}
                placeholder="Contoh: Matcha Cream Salt Bread"
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                  errors.name ? "border-danger" : "border-ink/50",
                )}
              />
              {errors.name && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {errors.name}
                </p>
              )}
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Kategori <span className="text-danger">*</span>
              </label>
              <select
                value={form.categorySlug}
                onChange={(e) =>
                  setForm((f) => ({ ...f, categorySlug: e.target.value }))
                }
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              >
                {dynamicCategories.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Harga jual (Rp) <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={form.unitPrice}
                onChange={(e) => {
                  setForm((f) => ({
                    ...f,
                    unitPrice: formatThousandsId(e.target.value),
                  }));
                  setErrors((err) => ({ ...err, unitPrice: "" }));
                }}
                placeholder="16.000"
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                  errors.unitPrice ? "border-danger" : "border-ink/50",
                )}
              />
              {errors.unitPrice && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {errors.unitPrice}
                </p>
              )}
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                HPP / biaya pokok (Rp) <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={form.hpp}
                onChange={(e) => {
                  setForm((f) => ({
                    ...f,
                    hpp: formatThousandsId(e.target.value),
                  }));
                  setErrors((err) => ({ ...err, hpp: "" }));
                }}
                placeholder="8.500"
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                  errors.hpp ? "border-danger" : "border-ink/50",
                )}
              />
              {errors.hpp && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {errors.hpp}
                </p>
              )}
            </div>
          </div>

          {liveMargin !== null && (
            <p
              className={cn(
                "rounded-control px-3 py-2 type-meta font-bold tabular-nums",
                liveMargin < 0
                  ? "border border-warning bg-surface-warm text-ink"
                  : "bg-surface-subtle text-ink",
              )}
            >
              Estimasi margin kotor per pcs: {formatRupiah(liveMargin)}
              {liveMargin < 0
                ? " — Perhatian: harga jual lebih rendah dari HPP."
                : ""}
            </p>
          )}

          <div>
            <label className="block type-secondary font-bold text-ink">
              Komposisi <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={form.composition}
              onChange={(e) => {
                setForm((f) => ({ ...f, composition: e.target.value }));
                setErrors((err) => ({ ...err, composition: "" }));
              }}
              placeholder="Contoh: Tepung protein tinggi, butter salted, dark chocolate"
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                errors.composition ? "border-danger" : "border-ink/50",
              )}
            />
            {errors.composition && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {errors.composition}
              </p>
            )}
          </div>

          <div>
            <label className="block type-secondary font-bold text-ink">
              Deskripsi singkat <span className="text-danger">*</span>
            </label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => {
                setForm((f) => ({ ...f, description: e.target.value }));
                setErrors((err) => ({ ...err, description: "" }));
              }}
              placeholder="Deskripsi produk yang tampil di detail katalog…"
              className={cn(
                "mt-1 w-full rounded-control border bg-surface-card p-3 type-body text-ink",
                errors.description ? "border-danger" : "border-ink/50",
              )}
            />
            {errors.description && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {errors.description}
              </p>
            )}
          </div>

          <div className="space-y-2 rounded-control border border-ink/12 bg-surface-subtle p-3">
            <p className="type-secondary font-bold text-ink">
              Tujuan penjualan produk
            </p>
            <div
              role="group"
              aria-label="Pilih tujuan penjualan produk"
              className="grid grid-cols-1 gap-2 sm:grid-cols-2"
            >
              <button
                type="button"
                aria-pressed={form.canSellIndividually}
                onClick={() =>
                  setForm((f) => ({ ...f, canSellIndividually: true }))
                }
                className={cn(
                  "hit-target rounded-control border p-2.5 text-left transition-colors duration-150",
                  form.canSellIndividually
                    ? "border-primary bg-primary/8 text-ink ring-1 ring-primary/35"
                    : "border-ink/20 bg-surface-card text-muted hover:bg-surface-warm",
                )}
              >
                <span className="block type-secondary font-bold text-ink">
                  Produk Katalog Satuan
                </span>
                <span className="mt-0.5 block type-meta text-muted">
                  Tampil di Katalog Landing Page &amp; POS SPG.
                </span>
              </button>

              <button
                type="button"
                aria-pressed={!form.canSellIndividually}
                onClick={() =>
                  setForm((f) => ({ ...f, canSellIndividually: false }))
                }
                className={cn(
                  "hit-target rounded-control border p-2.5 text-left transition-colors duration-150",
                  !form.canSellIndividually
                    ? "border-primary bg-primary/8 text-ink ring-1 ring-primary/35"
                    : "border-ink/20 bg-surface-card text-muted hover:bg-surface-warm",
                )}
              >
                <span className="block type-secondary font-bold text-ink">
                  Khusus Isian Snack Box
                </span>
                <span className="mt-0.5 block type-meta text-muted">
                  Otomatis masuk daftar Isian Custom Snack Box di Landing Page.
                </span>
              </button>
            </div>
            {!form.canSellIndividually && (
              <p className="type-meta font-bold text-primary">
                Setelah disimpan, item ini akan dikelola di menu Snack Box →
                Isian Custom dan tidak tampil di katalog roti satuan.
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-4 rounded-control border border-ink/12 bg-surface-subtle p-3">
            <label className="inline-flex items-center gap-2 type-secondary text-ink">
              <input
                type="checkbox"
                checked={form.isAvailable}
                onChange={(e) =>
                  setForm((f) => ({ ...f, isAvailable: e.target.checked }))
                }
                className="size-4 accent-primary"
              />
              Stok tersedia
            </label>
            <label className="inline-flex items-center gap-2 type-secondary text-ink">
              <input
                type="checkbox"
                checked={form.isPublished}
                onChange={(e) =>
                  setForm((f) => ({ ...f, isPublished: e.target.checked }))
                }
                className="size-4 accent-primary"
              />
              Tampilkan di Landing Page
            </label>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              {editingProduct ? "Simpan Perubahan" : "Tambah Produk"}
            </button>
          </div>
        </form>
      </FormModalDialog>

      <EntityGalleryModal
        open={Boolean(galleryTarget)}
        entity="products"
        entityId={galleryTarget?.id ?? null}
        entityName={galleryTarget?.name ?? ""}
        onClose={() => setGalleryTarget(null)}
        onFeedback={setFeedback}
      />

      {/* Modal Riwayat Perubahan Harga & HPP */}
      <FormModalDialog
        open={Boolean(priceHistoryTarget)}
        title="Riwayat Harga & HPP Produk"
        subtitle={
          priceHistoryTarget
            ? `${priceHistoryTarget.name} · Saat ini ${formatRupiah(priceHistoryTarget.unitPrice)} (HPP ${formatRupiah(priceHistoryTarget.hpp)})`
            : undefined
        }
        maxWidthClass="w-[min(42rem,calc(100vw-2rem))]"
        onClose={() => setPriceHistoryTarget(null)}
      >
        <div className="space-y-3">
          {priceHistoryLoading ? (
            <div className="space-y-2">
              <div className="h-14 animate-pulse rounded-control bg-surface-subtle" />
              <div className="h-14 animate-pulse rounded-control bg-surface-subtle" />
            </div>
          ) : priceHistories.length === 0 ? (
            <p className="rounded-control bg-surface-subtle p-4 text-center type-secondary text-muted">
              Belum ada riwayat perubahan harga untuk produk ini.
            </p>
          ) : (
            <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
              {priceHistories.map((h, idx) => {
                const margin = h.retailPrice - h.hpp;
                const marginPct =
                  h.retailPrice > 0
                    ? Math.round((margin / h.retailPrice) * 100)
                    : 0;
                return (
                  <div
                    key={h.id}
                    className={cn(
                      "rounded-control border p-3",
                      idx === 0
                        ? "border-primary/30 bg-surface-warm/60"
                        : "border-ink/12 bg-surface-subtle",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="type-meta font-bold text-primary">
                        {idx === 0 ? "Harga Aktif Saat Ini" : `Riwayat #${priceHistories.length - idx}`}
                      </span>
                      <span className="type-meta tabular-nums text-muted">
                        Berlaku {formatWibDateTimeShort(h.effectiveAt)}
                        {h.changedByUsername ? ` · @${h.changedByUsername}` : ""}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-4 type-secondary tabular-nums">
                      <span>
                        Harga Jual: <strong>{formatRupiah(h.retailPrice)}</strong>
                      </span>
                      <span>
                        HPP: <strong>{formatRupiah(h.hpp)}</strong>
                      </span>
                      <span className="text-success">
                        Margin: <strong>{formatRupiah(margin)}</strong> ({marginPct}%)
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex justify-end border-t border-ink/12 pt-3">
            <button
              type="button"
              onClick={() => setPriceHistoryTarget(null)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Tutup
            </button>
          </div>
        </div>
      </FormModalDialog>

      <ConfirmActionDialog
        config={confirmConfig}
        onClose={() => setConfirmConfig(null)}
      />
    </div>
  );
}
