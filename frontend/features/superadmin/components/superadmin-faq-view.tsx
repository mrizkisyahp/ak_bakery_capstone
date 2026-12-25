"use client";

import {
  CheckCircle2,
  HelpCircle,
  Info,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { VisibilitySwitch } from "@/components/ui/visibility-switch";
import { cn } from "@/lib/cn";
import { useSuperadminStore } from "../context/superadmin-store";
import { validateDuplicate, validateRequiredText } from "../lib/validators";
import type { ActionFeedback, FaqSyncStatus, SuperadminFaq } from "../types";
import {
  ConfirmActionDialog,
  FormModalDialog,
  SuperadminFeedbackBanner,
  type ConfirmActionConfig,
} from "./confirm-dialog";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";

const SYNC_LABELS: Record<FaqSyncStatus, string> = {
  SYNCED: "Tersinkron RAG",
  PENDING: "Menunggu Sinkron",
  FAILED: "Gagal Sinkron",
};

export function SuperadminFaqView() {
  const {
    faqs,
    createFaq,
    updateFaq,
    toggleFaqActive,
    deleteFaq,
    retryFaqSyncJob,
    processPendingSyncJobs,
  } = useSuperadminStore();

  const [statusFilter, setStatusFilter] = useState("all");
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [processingAll, setProcessingAll] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingFaq, setEditingFaq] = useState<SuperadminFaq | null>(null);
  const [form, setForm] = useState({ question: "", answer: "", isActive: true });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmActionConfig | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);

  const filtered = useMemo(() => {
    if (statusFilter === "active") return faqs.filter((f) => f.isActive);
    if (statusFilter === "inactive") return faqs.filter((f) => !f.isActive);
    return faqs;
  }, [faqs, statusFilter]);

  function openCreate() {
    setEditingFaq(null);
    setForm({ question: "", answer: "", isActive: true });
    setErrors({});
    setModalOpen(true);
  }

  function openEdit(faq: SuperadminFaq) {
    setEditingFaq(faq);
    setForm({
      question: faq.question,
      answer: faq.answer,
      isActive: faq.isActive,
    });
    setErrors({});
    setModalOpen(true);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errs: Record<string, string> = {};
    const qErr =
      validateRequiredText(form.question, "Pertanyaan", 8, 220) ??
      validateDuplicate(
        form.question,
        faqs.filter((f) => f.id !== editingFaq?.id).map((f) => f.question),
        "Pertanyaan FAQ",
      );
    if (qErr) errs.question = qErr;

    const aErr = validateRequiredText(form.answer, "Jawaban", 10, 600);
    if (aErr) errs.answer = aErr;

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    const payload = {
      question: form.question.trim(),
      answer: form.answer.trim(),
      isActive: form.isActive,
    };

    setModalOpen(false);
    setConfirmConfig({
      title: editingFaq ? "Simpan perubahan FAQ?" : "Tambahkan FAQ baru?",
      description:
        "Entri ini akan dijadwalkan untuk sinkronisasi ke basis pengetahuan chatbot pelanggan.",
      confirmLabel: editingFaq ? "Simpan Perubahan" : "Tambah FAQ",
      onBack: () => setModalOpen(true),
      changes: [
        {
          field: "Pertanyaan",
          before: editingFaq?.question ?? null,
          after: payload.question,
        },
        {
          field: "Status aktif",
          before: editingFaq ? (editingFaq.isActive ? "Aktif" : "Nonaktif") : null,
          after: payload.isActive ? "Aktif" : "Nonaktif",
        },
      ],
      onConfirm: async () => {
        const res = editingFaq
          ? await updateFaq(editingFaq.id, payload)
          : await createFaq(payload);
        setFeedback(res);
      },
    });
  }

  const columns: DataTableColumn<SuperadminFaq>[] = [
    {
      id: "question",
      header: "Pertanyaan & Jawaban",
      initialWidth: 380,
      minWidth: 260,
      sortValue: (f) => f.question,
      cell: (f) => (
        <div>
          <p className="font-bold text-ink">{f.question}</p>
          <p className="mt-1 type-secondary text-muted">{f.answer}</p>
        </div>
      ),
    },
    {
      id: "sync",
      header: "Status & Sinkron RAG",
      initialWidth: 215,
      sortValue: (f) => `${f.isActive ? "1" : "0"}-${f.syncStatus}`,
      cell: (f) => (
        <div className="flex flex-col items-start gap-2">
          <VisibilitySwitch
            checked={f.isActive}
            busy={busyToggleId === f.id}
            compact
            onLabel="Aktif"
            offLabel="Nonaktif"
            label={`${f.isActive ? "Nonaktifkan" : "Aktifkan"} FAQ`}
            onToggle={async () => {
              setBusyToggleId(f.id);
              try {
                setFeedback(await toggleFaqActive(f.id));
              } finally {
                setBusyToggleId(null);
              }
            }}
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 type-meta font-bold",
                f.syncStatus === "SYNCED"
                  ? "bg-surface-subtle text-success"
                  : f.syncStatus === "PENDING"
                    ? "bg-surface-warm text-ink"
                    : "bg-danger text-cream",
              )}
            >
              {SYNC_LABELS[f.syncStatus]}
            </span>

            {f.syncStatus !== "SYNCED" && (
              <Tooltip label="Coba ulang sinkronisasi FAQ ini ke AI RAG">
                <button
                  type="button"
                  disabled={retryingId === f.id}
                  onClick={async () => {
                    setRetryingId(f.id);
                    try {
                      setFeedback(
                        await retryFaqSyncJob(f.id, f.latestSyncJob?.id),
                      );
                    } finally {
                      setRetryingId(null);
                    }
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded-full border border-primary/40 bg-surface-card px-2.5 type-meta font-bold text-primary transition-colors duration-150 hover:bg-primary hover:text-cream disabled:opacity-50"
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={cn(
                      "size-3",
                      retryingId === f.id && "animate-spin",
                    )}
                  />
                  {retryingId === f.id ? "Menyinkronkan…" : "Retry"}
                </button>
              </Tooltip>
            )}
          </div>
          {f.latestSyncJob?.lastError && (
            <p className="type-meta text-danger">
              Error terakhir: {f.latestSyncJob.lastError}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 175,
      cell: (f) => (
        <div className="inline-flex items-center justify-end gap-1.5 md:flex-nowrap">
          <Tooltip label="Ubah pertanyaan & jawaban FAQ">
            <button
              type="button"
              onClick={() => openEdit(f)}
              aria-label="Ubah FAQ"
              className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-control border border-ink/30 bg-surface-card px-2.5 type-meta font-bold text-ink hover:bg-surface-subtle md:h-8 md:min-h-8"
            >
              <Pencil aria-hidden="true" className="size-3.5 shrink-0" />
              <span>Ubah</span>
            </button>
          </Tooltip>
          <Tooltip label="Hapus entri FAQ">
            <button
              type="button"
              onClick={() =>
                setConfirmConfig({
                  title: "Hapus entri FAQ ini?",
                  description:
                    "Entri akan dihapus dari daftar FAQ dan tidak lagi dijadikan rujukan chatbot.",
                  confirmLabel: "Hapus",
                  tone: "danger",
                  changes: [
                    { field: "FAQ", before: f.question, after: "Dihapus" },
                  ],
                  onConfirm: async () => setFeedback(await deleteFaq(f.id)),
                })
              }
              aria-label="Hapus FAQ"
              className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-control border border-danger/40 bg-surface-card px-2.5 type-meta font-bold text-danger hover:bg-danger hover:text-cream md:h-8 md:min-h-8"
            >
              <Trash2 aria-hidden="true" className="size-3.5 shrink-0" />
              <span>Hapus</span>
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
          <h1 className="type-heading text-ink">Kelola FAQ Chatbot</h1>
          <p className="mt-1 type-secondary text-muted">
            Kelola pertanyaan umum operasional, halal, daya tahan roti, dan
            prosedur pemesanan untuk basis pengetahuan chatbot (RAG).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Tooltip label="Proses manual seluruh antrean FAQ yang menunggu sinkron ke AI RAG">
            <button
              type="button"
              disabled={processingAll}
              onClick={async () => {
                setProcessingAll(true);
                try {
                  setFeedback(await processPendingSyncJobs());
                } finally {
                  setProcessingAll(false);
                }
              }}
              className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/40 bg-surface-card px-3.5 type-secondary font-bold text-ink hover:bg-surface-subtle disabled:opacity-60"
            >
              <RefreshCw
                aria-hidden="true"
                className={cn("size-4", processingAll && "animate-spin")}
              />
              {processingAll ? "Menyinkronkan…" : "Sinkronkan Antrean"}
            </button>
          </Tooltip>
          <button
            type="button"
            onClick={openCreate}
            className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
          >
            <Plus aria-hidden="true" className="size-4" />
            Tambah FAQ
          </button>
        </div>
      </div>

      {/* Pedoman SRS FQ-09 */}
      <aside className="flex items-center gap-2.5 rounded-panel border border-warning bg-surface-warm px-4 py-3 text-ink">
        <Info aria-hidden="true" className="size-4 shrink-0 text-primary" />
        <p className="type-secondary text-ink">
          <strong>Pedoman konten FAQ (FQ-09):</strong> Hindari menuliskan harga
          produk atau stok harian di FAQ agar tidak ganda dengan data Katalog
          Produk yang sudah otomatis dibaca sistem.
        </p>
      </aside>

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:gap-4">
        <div className="col-span-2 min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 sm:col-span-1 md:p-4">
          <p className="flex min-w-0 flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <HelpCircle
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span title="Total FAQ" className="min-w-0 max-w-full truncate">
              Total FAQ
            </span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {faqs.length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              FAQ
            </span>
          </p>
        </div>
        <div className="min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex min-w-0 flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <CheckCircle2
              aria-hidden="true"
              className="size-4 shrink-0 text-success"
            />
            <span title="Aktif di Chatbot" className="min-w-0 max-w-full truncate">
              Aktif di Chatbot
            </span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-success md:text-2xl">
            {faqs.filter((f) => f.isActive).length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              FAQ
            </span>
          </p>
        </div>
        <div className="min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex min-w-0 flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <RefreshCw
              aria-hidden="true"
              className="size-4 shrink-0 text-secondary"
            />
            <span title="Antrean Sinkron" className="min-w-0 max-w-full truncate">
              Antrean Sinkron
            </span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-primary md:text-2xl">
            {faqs.filter((f) => f.syncStatus === "PENDING").length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              FAQ
            </span>
          </p>
        </div>
      </div>

      <SuperadminDataTable
        rows={filtered}
        getRowId={(f) => f.id}
        columns={columns}
        caption="Daftar FAQ chatbot AK Bakery"
        searchPlaceholder="Cari pertanyaan atau kata kunci jawaban…"
        searchFilter={(f, q) =>
          f.question.toLowerCase().includes(q) ||
          f.answer.toLowerCase().includes(q)
        }
        hasActiveExternalFilters={statusFilter !== "all"}
        onResetExternalFilters={() => setStatusFilter("all")}
        rowHighlight={(f) => (!f.isActive ? "muted" : "default")}
        filterControls={
          <select
            aria-label="Filter status FAQ"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
          >
            <option value="all">Semua status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </select>
        }
      />

      <FormModalDialog
        open={modalOpen}
        title={editingFaq ? "Ubah FAQ" : "Tambah FAQ"}
        subtitle="Hindari mencantumkan harga satuan atau stok harian pada jawaban FAQ."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label className="block type-secondary font-bold text-ink">
              Pertanyaan <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={form.question}
              onChange={(e) => {
                setForm((f) => ({ ...f, question: e.target.value }));
                setErrors((err) => ({ ...err, question: "" }));
              }}
              placeholder="Contoh: Apakah AK Bakery menerima pesanan luar kota?"
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                errors.question ? "border-danger" : "border-ink/50",
              )}
            />
            {errors.question && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {errors.question}
              </p>
            )}
          </div>

          <div>
            <label className="block type-secondary font-bold text-ink">
              Jawaban <span className="text-danger">*</span>
            </label>
            <textarea
              rows={4}
              value={form.answer}
              onChange={(e) => {
                setForm((f) => ({ ...f, answer: e.target.value }));
                setErrors((err) => ({ ...err, answer: "" }));
              }}
              placeholder="Tuliskan jawaban resmi yang jelas dan ringkas…"
              className={cn(
                "mt-1 w-full rounded-control border bg-surface-card p-3 type-body text-ink",
                errors.answer ? "border-danger" : "border-ink/50",
              )}
            />
            {errors.answer && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {errors.answer}
              </p>
            )}
          </div>

          <label className="inline-flex items-center gap-2 type-secondary text-ink">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) =>
                setForm((f) => ({ ...f, isActive: e.target.checked }))
              }
              className="size-4 accent-primary"
            />
            Aktifkan segera di basis pengetahuan chatbot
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
              {editingFaq ? "Simpan Perubahan" : "Tambah FAQ"}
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
