"use client";

import { Ban, CalendarDays, FileText, Plus, Receipt } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { cn } from "@/lib/cn";
import { formatRupiah } from "@/lib/format";
import { useSuperadminStore } from "../context/superadmin-store";
import { EXPENSE_CATEGORIES } from "../data/mock";
import { formatThousandsId, stripNonDigits } from "../lib/input-formatters";
import { validatePositiveInt, validateRequiredText } from "../lib/validators";
import type { ActionFeedback, SuperadminExpense } from "../types";
import {
  ConfirmActionDialog,
  FormModalDialog,
  SuperadminFeedbackBanner,
  type ConfirmActionConfig,
} from "./confirm-dialog";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";

export function SuperadminExpenseView() {
  const { todayKey, expenses, events, createExpense, voidExpense } =
    useSuperadminStore();

  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    dateKey: todayKey,
    category: EXPENSE_CATEGORIES[0] as string,
    amount: "",
    eventName: "",
    notes: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmActionConfig | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);

  const filtered = useMemo(() => {
    return expenses.filter((e) => {
      if (categoryFilter !== "all" && e.category !== categoryFilter) return false;
      if (statusFilter !== "all" && e.status !== statusFilter) return false;
      return true;
    });
  }, [expenses, categoryFilter, statusFilter]);

  const stats = useMemo(() => {
    const posted = expenses.filter((e) => e.status === "POSTED");
    const total = posted.reduce((s, e) => s + e.amount, 0);
    const eventLinked = posted
      .filter((e) => Boolean(e.eventName))
      .reduce((s, e) => s + e.amount, 0);
    return {
      total,
      eventLinked,
      postedCount: posted.length,
    };
  }, [expenses]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.dateKey) errs.dateKey = "Tanggal pengeluaran wajib diisi.";
    const amtRes = validatePositiveInt(
      stripNonDigits(form.amount),
      "Nominal pengeluaran",
      1_000_000_000,
    );
    if (amtRes.error) errs.amount = amtRes.error;
    const notesErr = validateRequiredText(form.notes, "Keterangan", 5, 280);
    if (notesErr) errs.notes = notesErr;

    if (Object.keys(errs).length > 0 || amtRes.value === null) {
      setErrors(errs);
      return;
    }

    const payload = {
      dateKey: form.dateKey,
      category: form.category,
      amount: amtRes.value,
      eventName: form.eventName || null,
      notes: form.notes.trim(),
    };

    setModalOpen(false);
    setConfirmConfig({
      title: `Catat pengeluaran ${formatRupiah(payload.amount)}?`,
      description:
        "Pengeluaran akan tercatat dalam laporan arus kas operasional AK Bakery.",
      confirmLabel: "Catat Pengeluaran",
      onBack: () => setModalOpen(true),
      changes: [
        { field: "Tanggal", before: null, after: payload.dateKey },
        { field: "Kategori", before: null, after: payload.category },
        { field: "Nominal", before: null, after: formatRupiah(payload.amount) },
        {
          field: "Event terkait",
          before: null,
          after: payload.eventName ?? "Umum (Non-event)",
        },
      ],
      onConfirm: async () => {
        const res = await createExpense(payload);
        setFeedback(res);
        if (res.ok) {
          setForm({
            dateKey: todayKey,
            category: EXPENSE_CATEGORIES[0],
            amount: "",
            eventName: "",
            notes: "",
          });
        }
      },
    });
  }

  function requestVoid(exp: SuperadminExpense) {
    setConfirmConfig({
      title: `Batalkan (Void) pengeluaran ${formatRupiah(exp.amount)}?`,
      description:
        "Catatan pengeluaran akan ditandai Void (tidak dihapus) dan dikeluarkan dari total pengeluaran aktif.",
      confirmLabel: "Batalkan (Void)",
      tone: "danger",
      requireReason: true,
      reasonLabel: "Alasan pembatalan (Void)",
      reasonPlaceholder: "Contoh: Tercatat ganda dengan nota sebelumnya…",
      changes: [
        { field: "Kategori", before: exp.category, after: exp.category },
        { field: "Status", before: "Aktif (Posted)", after: "Dibatalkan (Void)" },
      ],
      onConfirm: async (reason) => setFeedback(await voidExpense(exp.id, reason ?? "")),
    });
  }

  const columns: DataTableColumn<SuperadminExpense>[] = [
    {
      id: "dateKey",
      header: "Tanggal",
      initialWidth: 115,
      sortValue: (e) => e.recordedAt,
      cell: (e) => (
        <div className="tabular-nums">
          <p className="font-bold text-ink">{e.dateKey}</p>
          <p className="type-meta text-muted">{e.recordedAt.slice(11, 16)} WIB</p>
        </div>
      ),
    },
    {
      id: "category",
      header: "Kategori & Keterangan",
      initialWidth: 320,
      minWidth: 220,
      sortValue: (e) => e.category,
      cell: (e) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-surface-subtle px-2.5 py-0.5 type-meta font-bold text-ink">
              {e.category}
            </span>
            {e.eventName && (
              <span className="rounded-full bg-surface-warm px-2.5 py-0.5 type-meta font-bold text-ink">
                Event: {e.eventName}
              </span>
            )}
          </div>
          <p className="mt-1 type-secondary text-ink">{e.notes}</p>
          {e.voidReason && (
            <p className="mt-1 type-meta font-bold text-danger">
              Alasan Void: {e.voidReason}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "amount",
      header: "Nominal",
      align: "right",
      initialWidth: 145,
      sortValue: (e) => e.amount,
      cell: (e) => (
        <div>
          <p
            className={cn(
              "font-bold",
              e.status === "VOID" ? "text-muted line-through" : "text-ink",
            )}
          >
            {formatRupiah(e.amount)}
          </p>
          <p className="type-meta text-muted">{e.recordedBy}</p>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      initialWidth: 115,
      sortValue: (e) => e.status,
      cell: (e) => (
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
            e.status === "POSTED"
              ? "bg-secondary text-cream"
              : "border border-danger/40 bg-surface-card text-danger",
          )}
        >
          {e.status === "POSTED" ? "Aktif" : "Void"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 150,
      cell: (e) =>
        e.status === "POSTED" ? (
          <button
            type="button"
            onClick={() => requestVoid(e)}
            className="hit-target inline-flex items-center gap-1 rounded-control border border-danger/40 bg-surface-card px-3 type-meta font-bold text-danger transition-colors duration-150 hover:bg-danger hover:text-cream"
          >
            <Ban aria-hidden="true" className="size-3.5" />
            Batalkan (Void)
          </button>
        ) : (
          <span className="type-meta text-muted">–</span>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="type-heading text-ink">Pengeluaran Operasional</h1>
          <p className="mt-1 type-secondary text-muted">
            Catat biaya bahan baku, kemasan, sewa booth event, operasional SPG,
            dan pengiriman.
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
          Catat Pengeluaran
        </button>
      </div>

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      <div className="grid grid-cols-3 gap-2 md:gap-4">
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Receipt aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span>Total Pengeluaran</span>
          </p>
          <p className="mt-1.5 text-base font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {formatRupiah(stats.total)}
          </p>
        </div>
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <CalendarDays
              aria-hidden="true"
              className="size-4 shrink-0 text-secondary"
            />
            <span>Biaya Event</span>
          </p>
          <p className="mt-1.5 text-base font-bold leading-tight tabular-nums text-primary md:text-2xl">
            {formatRupiah(stats.eventLinked)}
          </p>
        </div>
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <FileText aria-hidden="true" className="size-4 shrink-0 text-ink" />
            <span>Catatan Aktif</span>
          </p>
          <p className="mt-1.5 text-base font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {stats.postedCount}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Nota
            </span>
          </p>
        </div>
      </div>

      <SuperadminDataTable
        rows={filtered}
        getRowId={(e) => e.id}
        columns={columns}
        defaultSortColumnId="dateKey"
        defaultSortDirection="desc"
        caption="Tabel pengeluaran operasional AK Bakery"
        searchPlaceholder="Cari kategori, keterangan, atau nama event…"
        searchFilter={(e, q) =>
          e.category.toLowerCase().includes(q) ||
          e.notes.toLowerCase().includes(q) ||
          (e.eventName?.toLowerCase().includes(q) ?? false)
        }
        hasActiveExternalFilters={
          categoryFilter !== "all" || statusFilter !== "all"
        }
        onResetExternalFilters={() => {
          setCategoryFilter("all");
          setStatusFilter("all");
        }}
        rowHighlight={(e) => (e.status === "VOID" ? "danger" : "default")}
        filterControls={
          <>
            <select
              aria-label="Filter kategori pengeluaran"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
            >
              <option value="all">Semua kategori</option>
              {EXPENSE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter status pengeluaran"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
            >
              <option value="all">Semua status</option>
              <option value="POSTED">Aktif</option>
              <option value="VOID">Dibatalkan (Void)</option>
            </select>
          </>
        }
      />

      <FormModalDialog
        open={modalOpen}
        title="Catat Pengeluaran"
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Tanggal <span className="text-danger">*</span>
              </label>
              <input
                type="date"
                value={form.dateKey}
                onChange={(e) =>
                  setForm((f) => ({ ...f, dateKey: e.target.value }))
                }
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              />
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Kategori <span className="text-danger">*</span>
              </label>
              <select
                value={form.category}
                onChange={(e) =>
                  setForm((f) => ({ ...f, category: e.target.value }))
                }
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              >
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Nominal (Rp) <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={form.amount}
                onChange={(e) => {
                  setForm((f) => ({
                    ...f,
                    amount: formatThousandsId(e.target.value),
                  }));
                  setErrors((err) => ({ ...err, amount: "" }));
                }}
                placeholder="450.000"
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                  errors.amount ? "border-danger" : "border-ink/50",
                )}
              />
              {errors.amount && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {errors.amount}
                </p>
              )}
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Event terkait (opsional)
              </label>
              <select
                value={form.eventName}
                onChange={(e) =>
                  setForm((f) => ({ ...f, eventName: e.target.value }))
                }
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              >
                <option value="">Umum (Non-event)</option>
                {events.map((evt) => (
                  <option key={evt.id} value={evt.name}>
                    {evt.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block type-secondary font-bold text-ink">
              Keterangan <span className="text-danger">*</span>
            </label>
            <textarea
              rows={3}
              value={form.notes}
              onChange={(e) => {
                setForm((f) => ({ ...f, notes: e.target.value }));
                setErrors((err) => ({ ...err, notes: "" }));
              }}
              placeholder="Contoh: Pembelian mentega Anchor 10 kg dan tepung Cakra…"
              className={cn(
                "mt-1 w-full rounded-control border bg-surface-card p-3 type-body text-ink",
                errors.notes ? "border-danger" : "border-ink/50",
              )}
            />
            {errors.notes && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {errors.notes}
              </p>
            )}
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
              Catat Pengeluaran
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
