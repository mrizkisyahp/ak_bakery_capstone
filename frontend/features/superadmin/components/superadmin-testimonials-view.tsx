"use client";

import { Clock, Eye, EyeOff, Plus, Star, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { cn } from "@/lib/cn";
import { useSuperadminStore } from "../context/superadmin-store";
import { validateRequiredText } from "../lib/validators";
import type {
  ActionFeedback,
  FeedbackStatus,
  SuperadminTestimonial,
} from "../types";
import {
  ConfirmActionDialog,
  FormModalDialog,
  SuperadminFeedbackBanner,
  type ConfirmActionConfig,
} from "./confirm-dialog";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";

const STATUS_LABELS: Record<FeedbackStatus, string> = {
  PENDING: "Perlu Ditinjau",
  PUBLISHED: "Ditampilkan",
  HIDDEN: "Disembunyikan",
};

export function SuperadminTestimonialsView() {
  const {
    testimonials,
    createTestimonial,
    setTestimonialStatus,
    deleteTestimonial,
  } = useSuperadminStore();

  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    customerName: "",
    rating: "5",
    quote: "",
    sourceLabel: "WhatsApp Pelanggan",
    publicationStatus: "PUBLISHED" as FeedbackStatus,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmActionConfig | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);

  const filtered = useMemo(() => {
    if (statusFilter === "all") return testimonials;
    return testimonials.filter((t) => t.publicationStatus === statusFilter);
  }, [testimonials, statusFilter]);

  const counts = useMemo(
    () => ({
      pending: testimonials.filter((t) => t.publicationStatus === "PENDING")
        .length,
      published: testimonials.filter((t) => t.publicationStatus === "PUBLISHED")
        .length,
      hidden: testimonials.filter((t) => t.publicationStatus === "HIDDEN")
        .length,
    }),
    [testimonials],
  );

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errs: Record<string, string> = {};
    const nameErr = validateRequiredText(form.customerName, "Nama pelanggan", 2, 80);
    if (nameErr) errs.customerName = nameErr;
    const quoteErr = validateRequiredText(form.quote, "Isi ulasan", 8, 360);
    if (quoteErr) errs.quote = quoteErr;
    const sourceErr = validateRequiredText(form.sourceLabel, "Sumber ulasan", 2, 100);
    if (sourceErr) errs.sourceLabel = sourceErr;

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    const payload = {
      customerName: form.customerName.trim(),
      rating: Number(form.rating),
      quote: form.quote.trim(),
      sourceLabel: form.sourceLabel.trim(),
      publicationStatus: form.publicationStatus,
    };

    setModalOpen(false);
    setConfirmConfig({
      title: `Tambahkan testimoni dari "${payload.customerName}"?`,
      description:
        payload.publicationStatus === "PUBLISHED"
          ? "Ulasan akan langsung tampil di bagian testimoni Landing Page."
          : "Ulasan akan tersimpan dengan status pilihan Anda.",
      confirmLabel: "Tambah Testimoni",
      onBack: () => setModalOpen(true),
      changes: [
        { field: "Pelanggan", before: null, after: payload.customerName },
        { field: "Rating", before: null, after: `${payload.rating} / 5` },
        {
          field: "Status publikasi",
          before: null,
          after: STATUS_LABELS[payload.publicationStatus],
        },
      ],
      onConfirm: async () => {
        setFeedback(await createTestimonial(payload));
        setForm({
          customerName: "",
          rating: "5",
          quote: "",
          sourceLabel: "WhatsApp Pelanggan",
          publicationStatus: "PUBLISHED",
        });
      },
    });
  }

  function requestStatusChange(item: SuperadminTestimonial, next: FeedbackStatus) {
    setConfirmConfig({
      title: `${next === "PUBLISHED" ? "Tampilkan" : "Sembunyikan"} ulasan "${item.customerName}"?`,
      description:
        next === "PUBLISHED"
          ? "Ulasan pelanggan ini akan tampil di Landing Page publik."
          : "Ulasan akan disembunyikan dari Landing Page publik.",
      confirmLabel: next === "PUBLISHED" ? "Tampilkan" : "Sembunyikan",
      changes: [
        {
          field: "Status publikasi",
          before: STATUS_LABELS[item.publicationStatus],
          after: STATUS_LABELS[next],
        },
      ],
      onConfirm: async () =>
        setFeedback(await setTestimonialStatus(item.id, next)),
    });
  }

  const columns: DataTableColumn<SuperadminTestimonial>[] = [
    {
      id: "customer",
      header: "Pelanggan & Ulasan",
      initialWidth: 340,
      minWidth: 240,
      sortValue: (t) => t.customerName,
      cell: (t) => (
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-ink">{t.customerName}</span>
            <span className="inline-flex items-center gap-0.5 type-meta font-bold tabular-nums text-ink">
              <Star aria-hidden="true" className="size-3.5 fill-warning text-warning" />
              {t.rating}/5
            </span>
          </div>
          <p className="mt-1 type-secondary text-ink">&ldquo;{t.quote}&rdquo;</p>
          <p className="mt-1 type-meta text-muted">
            {t.sourceLabel}
            {t.moderatedBy ? ` · Ditinjau oleh ${t.moderatedBy}` : ""}
          </p>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      initialWidth: 145,
      sortValue: (t) => t.publicationStatus,
      cell: (t) => (
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
            t.publicationStatus === "PUBLISHED"
              ? "bg-secondary text-cream"
              : t.publicationStatus === "PENDING"
                ? "bg-warning text-ink"
                : "border border-ink/25 bg-surface-subtle text-muted",
          )}
        >
          {STATUS_LABELS[t.publicationStatus]}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 210,
      cell: (t) => (
        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
          {t.publicationStatus !== "PUBLISHED" && (
            <button
              type="button"
              onClick={() => requestStatusChange(t, "PUBLISHED")}
              className="hit-target inline-flex items-center gap-1 rounded-control bg-primary px-3 type-meta font-bold text-cream hover:bg-primary-hover"
            >
              <Eye aria-hidden="true" className="size-3.5" />
              Tampilkan
            </button>
          )}
          {t.publicationStatus !== "HIDDEN" && (
            <button
              type="button"
              onClick={() => requestStatusChange(t, "HIDDEN")}
              className="hit-target inline-flex items-center gap-1 rounded-control border border-ink/40 bg-surface-card px-3 type-meta font-bold text-ink hover:bg-surface-subtle"
            >
              <EyeOff aria-hidden="true" className="size-3.5" />
              Sembunyikan
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              setConfirmConfig({
                title: `Hapus ulasan "${t.customerName}"?`,
                description: "Ulasan akan dihapus dari daftar testimoni.",
                confirmLabel: "Hapus",
                tone: "danger",
                changes: [
                  { field: "Ulasan", before: t.customerName, after: "Dihapus" },
                ],
                onConfirm: async () =>
                  setFeedback(await deleteTestimonial(t.id)),
              })
            }
            aria-label={`Hapus ulasan ${t.customerName}`}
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
          <h1 className="type-heading text-ink">Kelola Testimoni</h1>
          <p className="mt-1 type-secondary text-muted">
            Tinjau ulasan masuk dari QR Event, tambahkan testimoni pelanggan
            WhatsApp, dan tentukan mana yang ditampilkan.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setErrors({});
            setModalOpen(true);
          }}
          className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
        >
          <Plus aria-hidden="true" className="size-4" />
          Tambah Testimoni
        </button>
      </div>

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      <div className="grid grid-cols-3 gap-2 md:gap-4">
        <div className="rounded-panel border border-warning bg-surface-warm p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-ink md:flex-row md:items-center md:gap-1.5">
            <Clock aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span>Perlu Ditinjau</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-primary md:text-2xl">
            {counts.pending}{" "}
            <span className="type-meta font-normal text-ink/80 md:type-secondary">
              Ulasan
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
              Ulasan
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
              Ulasan
            </span>
          </p>
        </div>
      </div>

      <SuperadminDataTable
        rows={filtered}
        getRowId={(t) => t.id}
        columns={columns}
        caption="Daftar testimoni pelanggan AK Bakery"
        searchPlaceholder="Cari nama pelanggan atau isi ulasan…"
        searchFilter={(t, q) =>
          t.customerName.toLowerCase().includes(q) ||
          t.quote.toLowerCase().includes(q) ||
          t.sourceLabel.toLowerCase().includes(q)
        }
        hasActiveExternalFilters={statusFilter !== "all"}
        onResetExternalFilters={() => setStatusFilter("all")}
        rowHighlight={(t) =>
          t.publicationStatus === "PENDING"
            ? "warning"
            : t.publicationStatus === "HIDDEN"
              ? "muted"
              : "default"
        }
        filterControls={
          <select
            aria-label="Filter status ulasan"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
          >
            <option value="all">Semua status</option>
            <option value="PENDING">Perlu Ditinjau</option>
            <option value="PUBLISHED">Ditampilkan</option>
            <option value="HIDDEN">Disembunyikan</option>
          </select>
        }
      />

      <FormModalDialog
        open={modalOpen}
        title="Tambah Testimoni"
        subtitle="Catat testimoni pelanggan dari WhatsApp atau event secara manual."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Nama pelanggan <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                value={form.customerName}
                onChange={(e) => {
                  setForm((f) => ({ ...f, customerName: e.target.value }));
                  setErrors((err) => ({ ...err, customerName: "" }));
                }}
                placeholder="Contoh: Ibu Kartini · Bank Mandiri"
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                  errors.customerName ? "border-danger" : "border-ink/50",
                )}
              />
              {errors.customerName && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {errors.customerName}
                </p>
              )}
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Rating
              </label>
              <select
                value={form.rating}
                onChange={(e) =>
                  setForm((f) => ({ ...f, rating: e.target.value }))
                }
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              >
                <option value="5">5 Bintang (Sangat Puas)</option>
                <option value="4">4 Bintang (Puas)</option>
                <option value="3">3 Bintang (Cukup)</option>
                <option value="2">2 Bintang</option>
                <option value="1">1 Bintang</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block type-secondary font-bold text-ink">
              Sumber ulasan <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={form.sourceLabel}
              onChange={(e) => {
                setForm((f) => ({ ...f, sourceLabel: e.target.value }));
                setErrors((err) => ({ ...err, sourceLabel: "" }));
              }}
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                errors.sourceLabel ? "border-danger" : "border-ink/50",
              )}
            />
            {errors.sourceLabel && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {errors.sourceLabel}
              </p>
            )}
          </div>

          <div>
            <label className="block type-secondary font-bold text-ink">
              Isi testimoni <span className="text-danger">*</span>
            </label>
            <textarea
              rows={3}
              value={form.quote}
              onChange={(e) => {
                setForm((f) => ({ ...f, quote: e.target.value }));
                setErrors((err) => ({ ...err, quote: "" }));
              }}
              placeholder="Tuliskan kutipan ulasan pelanggan…"
              className={cn(
                "mt-1 w-full rounded-control border bg-surface-card p-3 type-body text-ink",
                errors.quote ? "border-danger" : "border-ink/50",
              )}
            />
            {errors.quote && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {errors.quote}
              </p>
            )}
          </div>

          <div>
            <label className="block type-secondary font-bold text-ink">
              Status awal
            </label>
            <select
              value={form.publicationStatus}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  publicationStatus: e.target.value as FeedbackStatus,
                }))
              }
              className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
            >
              <option value="PUBLISHED">Langsung Ditampilkan</option>
              <option value="PENDING">Simpan sebagai Perlu Ditinjau</option>
              <option value="HIDDEN">Disembunyikan</option>
            </select>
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
              Tambah Testimoni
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
