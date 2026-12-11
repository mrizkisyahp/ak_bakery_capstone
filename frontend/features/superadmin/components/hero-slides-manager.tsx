"use client";

import {
  ArrowDown,
  ArrowUp,
  Database,
  Eye,
  EyeOff,
  Images,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { SafeImage } from "@/components/ui/safe-image";
import { cn } from "@/lib/cn";
import { env } from "@/lib/env";
import { validateDuplicate, validateRequiredText } from "../lib/validators";
import type { ActionFeedback, SuperadminHeroSlide } from "../types";
import {
  ConfirmActionDialog,
  FormModalDialog,
  SuperadminFeedbackBanner,
  type ConfirmActionConfig,
} from "./confirm-dialog";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";
import { ImageUploadField } from "./image-upload-field";

export interface HeroSlideFormInput {
  title: string;
  altText: string;
  imageUrl: string | null;
  isPublished: boolean;
}

interface HeroSlidesManagerProps {
  slides: SuperadminHeroSlide[];
  subtitle: string;
  extraNotice?: ReactNode;
  onCreate: (input: HeroSlideFormInput) => Promise<ActionFeedback> | ActionFeedback;
  onUpdate: (
    id: string,
    input: HeroSlideFormInput,
  ) => Promise<ActionFeedback> | ActionFeedback;
  onToggleVisibility: (id: string) => Promise<ActionFeedback> | ActionFeedback;
  onMove: (
    id: string,
    direction: "up" | "down",
  ) => Promise<ActionFeedback> | ActionFeedback;
  onDelete: (id: string) => Promise<ActionFeedback> | ActionFeedback;
}

export function HeroSlidesManager({
  slides,
  subtitle,
  extraNotice,
  onCreate,
  onUpdate,
  onToggleVisibility,
  onMove,
  onDelete,
}: HeroSlidesManagerProps) {
  const [statusFilter, setStatusFilter] = useState("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSlide, setEditingSlide] = useState<SuperadminHeroSlide | null>(
    null,
  );
  const [form, setForm] = useState<HeroSlideFormInput>({
    title: "",
    altText: "",
    imageUrl: null,
    isPublished: true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmActionConfig | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);

  const orderedSlides = useMemo(
    () => [...slides].sort((a, b) => a.sortOrder - b.sortOrder),
    [slides],
  );

  const filteredSlides = useMemo(() => {
    if (statusFilter === "published") {
      return orderedSlides.filter((s) => s.isPublished);
    }
    if (statusFilter === "hidden") {
      return orderedSlides.filter((s) => !s.isPublished);
    }
    return orderedSlides;
  }, [orderedSlides, statusFilter]);

  const counts = useMemo(
    () => ({
      total: slides.length,
      published: slides.filter((s) => s.isPublished).length,
      hidden: slides.filter((s) => !s.isPublished).length,
    }),
    [slides],
  );

  function openCreate() {
    setEditingSlide(null);
    setForm({
      title: "",
      altText: "",
      imageUrl: null,
      isPublished: true,
    });
    setErrors({});
    setModalOpen(true);
  }

  function openEdit(slide: SuperadminHeroSlide) {
    setEditingSlide(slide);
    setForm({
      title: slide.title,
      altText: slide.altText,
      imageUrl: slide.imageUrl,
      isPublished: slide.isPublished,
    });
    setErrors({});
    setModalOpen(true);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errs: Record<string, string> = {};

    const titleErr =
      validateRequiredText(form.title, "Judul poster", 3, 120) ??
      validateDuplicate(
        form.title,
        slides.filter((s) => s.id !== editingSlide?.id).map((s) => s.title),
        "Judul poster",
      );
    if (titleErr) errs.title = titleErr;

    const altErr = validateRequiredText(
      form.altText,
      "Teks alternatif (alt)",
      5,
      180,
    );
    if (altErr) errs.altText = altErr;

    if (!form.imageUrl && form.isPublished) {
      errs.imageUrl =
        "Unggah gambar poster terlebih dahulu jika ingin langsung ditampilkan di Hero Landing Page.";
    }

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    const payload: HeroSlideFormInput = {
      title: form.title.trim(),
      altText: form.altText.trim(),
      imageUrl: form.imageUrl,
      isPublished: form.isPublished,
    };

    setModalOpen(false);
    setConfirmConfig({
      title: editingSlide
        ? `Simpan perubahan poster "${payload.title}"?`
        : `Tambahkan poster hero "${payload.title}"?`,
      description:
        "Poster aktif akan tampil pada carousel Hero di bagian paling atas Landing Page.",
      confirmLabel: editingSlide ? "Simpan Perubahan" : "Tambah Poster",
      onBack: () => setModalOpen(true),
      changes: [
        {
          field: "Judul poster",
          before: editingSlide?.title ?? null,
          after: payload.title,
        },
        {
          field: "Visibilitas",
          before: editingSlide
            ? editingSlide.isPublished
              ? "Ditampilkan"
              : "Disembunyikan"
            : null,
          after: payload.isPublished ? "Ditampilkan" : "Disembunyikan",
        },
      ],
      onConfirm: async () => {
        const res = editingSlide
          ? await onUpdate(editingSlide.id, payload)
          : await onCreate(payload);
        setFeedback(res);
      },
    });
  }

  const columns: DataTableColumn<SuperadminHeroSlide>[] = [
    {
      id: "sortOrder",
      header: "Urutan",
      align: "center",
      initialWidth: 115,
      sortValue: (s) => s.sortOrder,
      cell: (s) => {
        const idx = orderedSlides.findIndex((item) => item.id === s.id);
        const isFirst = idx <= 0;
        const isLast = idx === orderedSlides.length - 1;
        return (
          <div className="inline-flex items-center gap-1">
            <span className="min-w-7 rounded-full bg-surface-subtle px-2 py-0.5 type-meta font-bold tabular-nums text-ink">
              #{s.sortOrder}
            </span>
            <button
              type="button"
              disabled={isFirst}
              onClick={async () => setFeedback(await onMove(s.id, "up"))}
              aria-label={`Naikkan urutan ${s.title}`}
              title="Naikkan urutan"
              className="grid size-8 place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ArrowUp aria-hidden="true" className="size-3.5" />
            </button>
            <button
              type="button"
              disabled={isLast}
              onClick={async () => setFeedback(await onMove(s.id, "down"))}
              aria-label={`Turunkan urutan ${s.title}`}
              title="Turunkan urutan"
              className="grid size-8 place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ArrowDown aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        );
      },
    },
    {
      id: "poster",
      header: "Poster & Teks Alt",
      initialWidth: 360,
      minWidth: 250,
      sortValue: (s) => s.title,
      cell: (s) => (
        <div className="flex items-center gap-3.5">
          <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-control border border-ink/15 bg-surface-subtle">
            <SafeImage
              src={s.imageUrl}
              alt={s.altText}
              fill
              sizes="96px"
              unoptimized={Boolean(s.imageUrl?.startsWith("data:"))}
              className="object-cover"
            />
          </div>
          <div className="min-w-0">
            <p className="font-bold text-ink">{s.title}</p>
            <p className="mt-0.5 type-meta text-muted">Alt: {s.altText}</p>
          </div>
        </div>
      ),
    },
    {
      id: "status",
      header: "Visibilitas",
      initialWidth: 140,
      sortValue: (s) => (s.isPublished ? "1" : "0"),
      cell: (s) => (
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
            s.isPublished
              ? "bg-secondary text-cream"
              : "border border-ink/25 bg-surface-subtle text-muted",
          )}
        >
          {s.isPublished ? "Ditampilkan" : "Disembunyikan"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 180,
      cell: (s) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() =>
              setConfirmConfig({
                title: `${s.isPublished ? "Sembunyikan" : "Tampilkan"} "${s.title}"?`,
                description: s.isPublished
                  ? "Poster tidak akan tampil di carousel Hero Landing Page sampai diaktifkan kembali."
                  : "Poster akan langsung tampil di carousel Hero Landing Page.",
                confirmLabel: s.isPublished ? "Sembunyikan" : "Tampilkan",
                changes: [
                  {
                    field: "Visibilitas Hero",
                    before: s.isPublished ? "Ditampilkan" : "Disembunyikan",
                    after: s.isPublished ? "Disembunyikan" : "Ditampilkan",
                  },
                ],
                onConfirm: async () =>
                  setFeedback(await onToggleVisibility(s.id)),
              })
            }
            aria-label={`${s.isPublished ? "Sembunyikan" : "Tampilkan"} ${s.title}`}
            title={s.isPublished ? "Sembunyikan" : "Tampilkan"}
            className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
          >
            {s.isPublished ? (
              <EyeOff aria-hidden="true" className="size-4" />
            ) : (
              <Eye aria-hidden="true" className="size-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => openEdit(s)}
            aria-label={`Ubah ${s.title}`}
            title="Ubah"
            className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
          >
            <Pencil aria-hidden="true" className="size-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              setConfirmConfig({
                title: `Hapus poster "${s.title}"?`,
                description:
                  "Poster akan dihapus dari daftar slide carousel Hero Landing Page.",
                confirmLabel: "Hapus",
                tone: "danger",
                changes: [
                  { field: "Poster Hero", before: s.title, after: "Dihapus" },
                ],
                onConfirm: async () => setFeedback(await onDelete(s.id)),
              })
            }
            aria-label={`Hapus ${s.title}`}
            title="Hapus"
            className="hit-target grid place-items-center rounded-control border border-danger/40 bg-surface-card text-danger hover:bg-danger hover:text-cream"
          >
            <Trash2 aria-hidden="true" className="size-4" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="type-heading text-ink">Poster Hero (Carousel)</h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-ink/25 bg-surface-card px-2.5 py-0.5 type-meta font-bold text-ink">
              <Database aria-hidden="true" className="size-3 text-primary" />
              {env.dataSource === "api"
                ? "Terhubung ke API · hero_slides"
                : "Mode Mock · Siap API hero_slides"}
            </span>
          </div>
          <p className="mt-1 type-secondary text-muted">{subtitle}</p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover"
        >
          <Plus aria-hidden="true" className="size-4" />
          Tambah Poster
        </button>
      </div>

      {/* Catatan status sumber data hero_slides */}
      {env.dataSource === "mock" && (
        <aside
          aria-label="Informasi mode data poster hero"
          className="flex items-center gap-2.5 rounded-panel border border-warning bg-surface-warm px-4 py-3 text-ink"
        >
          <Database
            aria-hidden="true"
            className="size-4 shrink-0 text-primary"
          />
          <p className="type-secondary text-ink">
            <strong>Mode Mock Aktif:</strong> Operasi CRUD, pengurutan slide,
            dan konversi WebP (maks. 5 MB) sedang berjalan secara lokal. Saat{" "}
            <code className="font-bold text-ink">
              NEXT_PUBLIC_DATA_SOURCE=api
            </code>{" "}
            diaktifkan, perubahan otomatis disimpan ke endpoint{" "}
            <code className="font-bold text-ink">
              PUT /api/v1/website-settings/hero_slides
            </code>
            .
          </p>
        </aside>
      )}

      {extraNotice}

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      {/* KPI 1 baris sejajar dengan ikon pembeda & sans-serif konsisten */}
      <div className="grid grid-cols-3 gap-2 md:gap-4">
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Images aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span>Total Poster</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {counts.total}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Slide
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
              Slide
            </span>
          </p>
        </div>
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <EyeOff aria-hidden="true" className="size-4 shrink-0 text-muted" />
            <span>Disembunyikan</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-muted md:text-2xl">
            {counts.hidden}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Slide
            </span>
          </p>
        </div>
      </div>

      <SuperadminDataTable
        rows={filteredSlides}
        getRowId={(s) => s.id}
        columns={columns}
        defaultSortColumnId="sortOrder"
        defaultSortDirection="asc"
        caption="Daftar poster carousel Hero Landing Page"
        searchPlaceholder="Cari judul poster atau teks alternatif…"
        searchFilter={(s, q) =>
          s.title.toLowerCase().includes(q) ||
          s.altText.toLowerCase().includes(q)
        }
        hasActiveExternalFilters={statusFilter !== "all"}
        onResetExternalFilters={() => setStatusFilter("all")}
        rowHighlight={(s) => (!s.isPublished ? "muted" : "default")}
        filterControls={
          <select
            aria-label="Filter visibilitas poster hero"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
          >
            <option value="all">Semua status</option>
            <option value="published">Ditampilkan</option>
            <option value="hidden">Disembunyikan</option>
          </select>
        }
        emptyTitle="Belum ada poster Hero"
        emptyDescription="Unggah poster promo pertama untuk ditampilkan pada carousel Hero di Landing Page."
        emptyAction={
          <button
            type="button"
            onClick={openCreate}
            className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
          >
            <Plus aria-hidden="true" className="size-4" />
            Tambah Poster
          </button>
        }
      />

      {/* Modal Tambah / Ubah Poster Hero */}
      <FormModalDialog
        open={modalOpen}
        title={editingSlide ? "Ubah Poster Hero" : "Tambah Poster Hero"}
        subtitle="Disarankan rasio landscape 16:9 agar tampil penuh tanpa terpotong di carousel Hero."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <ImageUploadField
            label="Gambar poster Hero"
            value={form.imageUrl}
            onChange={(url) => {
              setForm((f) => ({ ...f, imageUrl: url }));
              setErrors((err) => ({ ...err, imageUrl: "" }));
            }}
            helperText="Rasio ideal 16:9 (PNG, JPG, WebP · maks. 5 MB, otomatis dikonversi ke WebP)."
          />
          {errors.imageUrl && (
            <p role="alert" className="-mt-2 type-meta font-bold text-danger">
              {errors.imageUrl}
            </p>
          )}

          <div>
            <label className="block type-secondary font-bold text-ink">
              Judul poster (internal) <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={form.title}
              onChange={(e) => {
                setForm((f) => ({ ...f, title: e.target.value }));
                setErrors((err) => ({ ...err, title: "" }));
              }}
              placeholder="Contoh: Poster Promo Snack Box Ramadhan"
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                errors.title ? "border-danger" : "border-ink/50",
              )}
            />
            {errors.title && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {errors.title}
              </p>
            )}
          </div>

          <div>
            <label className="block type-secondary font-bold text-ink">
              Teks alternatif gambar (Alt / SEO){" "}
              <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={form.altText}
              onChange={(e) => {
                setForm((f) => ({ ...f, altText: e.target.value }));
                setErrors((err) => ({ ...err, altText: "" }));
              }}
              placeholder="Contoh: Poster promo paket snack box AK Bakery untuk acara kantor"
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                errors.altText ? "border-danger" : "border-ink/50",
              )}
            />
            {errors.altText && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {errors.altText}
              </p>
            )}
          </div>

          <label className="inline-flex items-center gap-2 type-secondary text-ink">
            <input
              type="checkbox"
              checked={form.isPublished}
              onChange={(e) =>
                setForm((f) => ({ ...f, isPublished: e.target.checked }))
              }
              className="size-4 accent-primary"
            />
            Tampilkan langsung pada carousel Hero Landing Page
          </label>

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
              {editingSlide ? "Simpan Perubahan" : "Tambah Poster"}
            </button>
          </div>
        </form>
      </FormModalDialog>

      <ConfirmActionDialog
        config={confirmConfig}
        onClose={() => setConfirmConfig(null)}
      />
    </div>
  );
}
