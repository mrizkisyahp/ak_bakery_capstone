"use client";

import { AlertTriangle, Ban, CheckCircle2, RefreshCw, Truck } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Tabs } from "@/components/ui/tabs";
import { cn } from "@/lib/cn";
import { useSuperadminStore } from "../context/superadmin-store";
import { formatThousandsId, stripNonDigits } from "../lib/input-formatters";
import { validatePositiveInt } from "../lib/validators";
import type {
  ActionFeedback,
  DeliveryItemStatus,
  SuperadminStockDelivery,
} from "../types";
import {
  ConfirmActionDialog,
  FormModalDialog,
  SuperadminFeedbackBanner,
  type ConfirmActionConfig,
} from "./confirm-dialog";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";

const STATUS_LABELS: Record<DeliveryItemStatus, string> = {
  NEEDS_REVIEW: "Perlu Ditinjau (Selisih)",
  IN_TRANSIT: "Menunggu SPG",
  RECEIVED: "Diterima SPG",
  CANCELLED: "Dibatalkan",
};

export function SuperadminStockView() {
  const {
    todayKey,
    events,
    products,
    users,
    stockDeliveries,
    dispatchStock,
    reviseDiscrepancyDelivery,
    cancelPendingDelivery,
  } = useSuperadminStore();

  const [statusFilter, setStatusFilter] = useState("all");
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmActionConfig | null>(null);

  // Modal Kirim Stok
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [dispatchForm, setDispatchForm] = useState({
    eventId: events[0]?.id ?? "",
    periodId: events[0]?.periods[0]?.id ?? "",
    targetDate: todayKey,
    productId: products[0]?.id ?? "",
    dispatchedQty: "10",
    spgName:
      users.find((u) => u.role === "SPG" && u.isActive)?.fullName ??
      "Caitlin Aurelia",
    dispatchNote: "",
  });
  const [dispatchErrors, setDispatchErrors] = useState<Record<string, string>>(
    {},
  );

  // Modal Revisi Selisih (NEEDS_REVIEW -> IN_TRANSIT)
  const [revisingDelivery, setRevisingDelivery] =
    useState<SuperadminStockDelivery | null>(null);
  const [reviseQty, setReviseQty] = useState("");
  const [reviseNote, setReviseNote] = useState("");
  const [reviseError, setReviseError] = useState<string | null>(null);

  const activeSpgs = useMemo(
    () => users.filter((u) => u.role === "SPG" && u.isActive),
    [users],
  );

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === dispatchForm.eventId) ?? events[0],
    [events, dispatchForm.eventId],
  );

  const counts = useMemo(
    () => ({
      needsReview: stockDeliveries.filter((d) => d.status === "NEEDS_REVIEW")
        .length,
      inTransit: stockDeliveries.filter((d) => d.status === "IN_TRANSIT")
        .length,
      received: stockDeliveries.filter((d) => d.status === "RECEIVED").length,
    }),
    [stockDeliveries],
  );

  const monitorRows = useMemo(
    () =>
      stockDeliveries.filter(
        (d) => d.status === "NEEDS_REVIEW" || d.status === "IN_TRANSIT",
      ),
    [stockDeliveries],
  );

  const allRows = useMemo(() => {
    if (statusFilter === "all") return stockDeliveries;
    return stockDeliveries.filter((d) => d.status === statusFilter);
  }, [stockDeliveries, statusFilter]);

  function handleDispatchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const qtyRes = validatePositiveInt(
      stripNonDigits(dispatchForm.dispatchedQty),
      "Jumlah kirim",
      5000,
    );
    if (qtyRes.error) errs.dispatchedQty = qtyRes.error;
    if (!dispatchForm.eventId || !dispatchForm.periodId) {
      errs.eventId = "Pilih event dan periode tujuan.";
    }
    if (!dispatchForm.productId) errs.productId = "Pilih produk yang dikirim.";

    if (Object.keys(errs).length > 0 || qtyRes.value === null) {
      setDispatchErrors(errs);
      return;
    }

    const evt = events.find((x) => x.id === dispatchForm.eventId);
    const prod = products.find((x) => x.id === dispatchForm.productId);
    const payload = {
      eventId: dispatchForm.eventId,
      periodId: dispatchForm.periodId,
      targetDate: dispatchForm.targetDate,
      productId: dispatchForm.productId,
      dispatchedQty: qtyRes.value,
      spgName: dispatchForm.spgName,
      dispatchNote: dispatchForm.dispatchNote.trim() || "Pengiriman stok event.",
    };

    setDispatchOpen(false);
    setConfirmConfig({
      title: `Kirim ${payload.dispatchedQty} pcs ${prod?.name ?? "produk"}?`,
      description:
        "Kiriman akan masuk ke notifikasi SPG dan stok booth baru bertambah setelah SPG mengonfirmasi barang sampai.",
      confirmLabel: "Kirim Stok",
      onBack: () => setDispatchOpen(true),
      changes: [
        { field: "Event", before: null, after: evt?.name ?? "–" },
        { field: "Produk", before: null, after: prod?.name ?? "–" },
        { field: "Jumlah", before: null, after: `${payload.dispatchedQty} pcs` },
        { field: "SPG penerima", before: null, after: payload.spgName },
      ],
      onConfirm: async () => setFeedback(await dispatchStock(payload)),
    });
  }

  function handleReviseSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!revisingDelivery) return;
    const qtyRes = validatePositiveInt(
      stripNonDigits(reviseQty),
      "Jumlah revisi",
      5000,
    );
    if (qtyRes.error || qtyRes.value === null) {
      setReviseError(qtyRes.error ?? "Jumlah revisi tidak valid.");
      return;
    }

    const target = revisingDelivery;
    const nextQty = qtyRes.value;
    const note = reviseNote.trim();
    setRevisingDelivery(null);
    setConfirmConfig({
      title: `Revisi kiriman menjadi ${nextQty} pcs dan kirim ulang?`,
      description: `Status kiriman akan kembali ke "Menunggu SPG" agar ${target.spgName} dapat mengonfirmasi ulang jumlah terbaru.`,
      confirmLabel: "Simpan Perubahan",
      onBack: () => setRevisingDelivery(target),
      changes: [
        {
          field: "Jumlah dikirim",
          before: `${target.dispatchedQty} pcs`,
          after: `${nextQty} pcs`,
        },
        {
          field: "Status kiriman",
          before: "Perlu Ditinjau (Selisih)",
          after: "Menunggu SPG",
        },
      ],
      onConfirm: async () =>
        setFeedback(await reviseDiscrepancyDelivery(target.id, nextQty, note)),
    });
  }

  function requestCancel(delivery: SuperadminStockDelivery) {
    setConfirmConfig({
      title: `Batalkan kiriman ${delivery.dispatchedQty} pcs ${delivery.productName}?`,
      description:
        "Kiriman akan ditandai Dibatalkan dan hilang dari daftar tunggu konfirmasi SPG.",
      confirmLabel: "Batalkan (Void)",
      tone: "danger",
      requireReason: true,
      reasonLabel: "Alasan pembatalan kiriman",
      reasonPlaceholder: "Contoh: Salah pilih produk atau stok booth sudah cukup…",
      changes: [
        {
          field: "Status kiriman",
          before: STATUS_LABELS[delivery.status],
          after: "Dibatalkan",
        },
      ],
      onConfirm: async (reason) =>
        setFeedback(await cancelPendingDelivery(delivery.id, reason ?? "")),
    });
  }

  const columns: DataTableColumn<SuperadminStockDelivery>[] = [
    {
      id: "date",
      header: "Waktu Kirim",
      initialWidth: 120,
      sortValue: (d) => d.sentAt,
      cell: (d) => (
        <div className="tabular-nums">
          <p className="font-bold text-ink">{d.targetDate}</p>
          <p className="type-meta text-muted">{d.sentAt.slice(11, 16)} WIB</p>
        </div>
      ),
    },
    {
      id: "item",
      header: "Produk & Event",
      initialWidth: 280,
      minWidth: 220,
      sortValue: (d) => d.productName,
      cell: (d) => (
        <div>
          <p className="font-bold text-ink">{d.productName}</p>
          <p className="type-meta text-muted">
            {d.eventName} · SPG: {d.spgName}
          </p>
          {d.reviewNote && (
            <p className="mt-1 flex items-center gap-1.5 type-meta font-bold text-primary">
              <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
              <span>Laporan SPG: {d.reviewNote}</span>
            </p>
          )}
          {d.cancelReason && (
            <p className="mt-1 type-meta font-bold text-danger">
              Alasan batal: {d.cancelReason}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "qty",
      header: "Dikirim / Dilapor",
      align: "right",
      initialWidth: 145,
      sortValue: (d) => d.dispatchedQty,
      cell: (d) => (
        <div className="tabular-nums">
          <p className="font-bold text-ink">{d.dispatchedQty} pcs</p>
          <p className="type-meta text-muted">
            {d.reportedQty !== null ? `Fisik SPG: ${d.reportedQty} pcs` : "Belum dikonfirmasi"}
          </p>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      initialWidth: 165,
      sortValue: (d) => d.status,
      cell: (d) => (
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
            d.status === "NEEDS_REVIEW"
              ? "bg-warning text-ink"
              : d.status === "IN_TRANSIT"
                ? "bg-primary text-cream"
                : d.status === "RECEIVED"
                  ? "bg-secondary text-cream"
                  : "border border-danger/40 bg-surface-card text-danger",
          )}
        >
          {STATUS_LABELS[d.status]}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 215,
      cell: (d) => (
        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
          {d.status === "NEEDS_REVIEW" && (
            <button
              type="button"
              onClick={() => {
                setRevisingDelivery(d);
                setReviseQty(String(d.reportedQty ?? d.dispatchedQty));
                setReviseNote("");
                setReviseError(null);
              }}
              className="hit-target inline-flex items-center gap-1 rounded-control bg-primary px-3 type-meta font-bold text-cream hover:bg-primary-hover"
            >
              <RefreshCw aria-hidden="true" className="size-3.5" />
              Revisi &amp; Kirim Ulang
            </button>
          )}
          {(d.status === "NEEDS_REVIEW" || d.status === "IN_TRANSIT") && (
            <button
              type="button"
              onClick={() => requestCancel(d)}
              aria-label={`Batalkan kiriman ${d.productName}`}
              title="Batalkan kiriman"
              className="hit-target inline-flex items-center gap-1 rounded-control border border-danger/40 bg-surface-card px-2.5 type-meta font-bold text-danger hover:bg-danger hover:text-cream"
            >
              <Ban aria-hidden="true" className="size-3.5" />
              Batalkan
            </button>
          )}
          {(d.status === "RECEIVED" || d.status === "CANCELLED") && (
            <span className="type-meta text-muted">–</span>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="type-heading text-ink">Stok &amp; Konfirmasi SPG</h1>
          <p className="mt-1 type-secondary text-muted">
            Kirim stok ke event aktif, pantau status penerimaan SPG, dan
            selesaikan laporan selisih barang.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setDispatchErrors({});
            setDispatchOpen(true);
          }}
          className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
        >
          <Truck aria-hidden="true" className="size-4" />
          Kirim Stok
        </button>
      </div>

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      <div className="grid grid-cols-3 gap-2 md:gap-4">
        <div className="min-w-0 rounded-panel border border-warning bg-surface-warm p-3 md:p-4">
          <p className="flex min-w-0 flex-col items-start gap-1 type-meta font-bold text-ink md:flex-row md:items-center md:gap-1.5">
            <AlertTriangle
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span title="Selisih (Tinjau)" className="min-w-0 max-w-full truncate">
              Selisih (Tinjau)
            </span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-primary md:text-2xl">
            {counts.needsReview}{" "}
            <span className="type-meta font-normal text-ink/80 md:type-secondary">
              Kiriman
            </span>
          </p>
        </div>
        <div className="min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex min-w-0 flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Truck aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span title="Menunggu SPG" className="min-w-0 max-w-full truncate">
              Menunggu SPG
            </span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {counts.inTransit}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Kiriman
            </span>
          </p>
        </div>
        <div className="min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex min-w-0 flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <CheckCircle2
              aria-hidden="true"
              className="size-4 shrink-0 text-success"
            />
            <span title="Sudah Diterima" className="min-w-0 max-w-full truncate">
              Sudah Diterima
            </span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-success md:text-2xl">
            {counts.received}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Kiriman
            </span>
          </p>
        </div>
      </div>

      <Tabs
        label="Tampilan pengiriman stok"
        defaultTabId="monitor"
        variant="underline"
        onTabChange={() => setStatusFilter("all")}
        tabs={[
          {
            id: "monitor",
            label: `Perlu Ditinjau & Menunggu (${counts.needsReview + counts.inTransit})`,
            content: (
              <SuperadminDataTable
                rows={monitorRows}
                getRowId={(d) => d.id}
                columns={columns}
                defaultSortColumnId="date"
                defaultSortDirection="desc"
                caption="Tabel kiriman stok menunggu konfirmasi atau selisih"
                searchPlaceholder="Cari produk, event, atau nama SPG…"
                searchFilter={(d, q) =>
                  d.productName.toLowerCase().includes(q) ||
                  d.eventName.toLowerCase().includes(q) ||
                  d.spgName.toLowerCase().includes(q)
                }
                rowHighlight={(d) =>
                  d.status === "NEEDS_REVIEW" ? "warning" : "default"
                }
                emptyTitle="Tidak ada kiriman yang menunggu"
                emptyDescription="Semua pengiriman stok telah dikonfirmasi oleh SPG. Klik Kirim Stok untuk mengirim tambahan roti."
              />
            ),
          },
          {
            id: "all",
            label: `Semua Riwayat Kiriman (${stockDeliveries.length})`,
            content: (
              <SuperadminDataTable
                rows={allRows}
                getRowId={(d) => d.id}
                columns={columns}
                defaultSortColumnId="date"
                defaultSortDirection="desc"
                caption="Tabel seluruh riwayat pengiriman stok event"
                searchPlaceholder="Cari produk, event, atau nama SPG…"
                searchFilter={(d, q) =>
                  d.productName.toLowerCase().includes(q) ||
                  d.eventName.toLowerCase().includes(q) ||
                  d.spgName.toLowerCase().includes(q)
                }
                hasActiveExternalFilters={statusFilter !== "all"}
                onResetExternalFilters={() => setStatusFilter("all")}
                rowHighlight={(d) =>
                  d.status === "NEEDS_REVIEW"
                    ? "warning"
                    : d.status === "CANCELLED"
                      ? "danger"
                      : "default"
                }
                filterControls={
                  <select
                    aria-label="Filter status kiriman"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
                  >
                    <option value="all">Semua status</option>
                    <option value="NEEDS_REVIEW">Perlu Ditinjau (Selisih)</option>
                    <option value="IN_TRANSIT">Menunggu SPG</option>
                    <option value="RECEIVED">Diterima SPG</option>
                    <option value="CANCELLED">Dibatalkan</option>
                  </select>
                }
              />
            ),
          },
        ]}
      />

      {/* Modal Kirim Stok */}
      <FormModalDialog
        open={dispatchOpen}
        title="Kirim Stok ke Event"
        subtitle="Stok booth bertambah otomatis setelah SPG mengonfirmasi penerimaan barang."
        onClose={() => setDispatchOpen(false)}
      >
        <form onSubmit={handleDispatchSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Event tujuan <span className="text-danger">*</span>
              </label>
              <select
                value={dispatchForm.eventId}
                onChange={(e) => {
                  const nextEvt = events.find((x) => x.id === e.target.value);
                  setDispatchForm((f) => ({
                    ...f,
                    eventId: e.target.value,
                    periodId: nextEvt?.periods[0]?.id ?? "",
                  }));
                }}
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              >
                {events.map((evt) => (
                  <option key={evt.id} value={evt.id}>
                    {evt.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Periode event <span className="text-danger">*</span>
              </label>
              <select
                value={dispatchForm.periodId}
                onChange={(e) =>
                  setDispatchForm((f) => ({ ...f, periodId: e.target.value }))
                }
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              >
                {(selectedEvent?.periods ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.startsAt.slice(0, 10)} · {p.location.split(",")[0]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Produk <span className="text-danger">*</span>
              </label>
              <select
                value={dispatchForm.productId}
                onChange={(e) =>
                  setDispatchForm((f) => ({ ...f, productId: e.target.value }))
                }
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Jumlah dikirim (pcs) <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={dispatchForm.dispatchedQty}
                onChange={(e) => {
                  setDispatchForm((f) => ({
                    ...f,
                    dispatchedQty: formatThousandsId(e.target.value),
                  }));
                  setDispatchErrors((err) => ({ ...err, dispatchedQty: "" }));
                }}
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                  dispatchErrors.dispatchedQty ? "border-danger" : "border-ink/50",
                )}
              />
              {dispatchErrors.dispatchedQty && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {dispatchErrors.dispatchedQty}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                SPG penerima
              </label>
              <select
                value={dispatchForm.spgName}
                onChange={(e) =>
                  setDispatchForm((f) => ({ ...f, spgName: e.target.value }))
                }
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              >
                {activeSpgs.map((u) => (
                  <option key={u.id} value={u.fullName}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Tanggal target
              </label>
              <input
                type="date"
                value={dispatchForm.targetDate}
                onChange={(e) =>
                  setDispatchForm((f) => ({ ...f, targetDate: e.target.value }))
                }
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              />
            </div>
          </div>

          <div>
            <label className="block type-secondary font-bold text-ink">
              Catatan pengiriman
            </label>
            <input
              type="text"
              value={dispatchForm.dispatchNote}
              onChange={(e) =>
                setDispatchForm((f) => ({ ...f, dispatchNote: e.target.value }))
              }
              placeholder="Contoh: Batch 2 jam 11.00 WIB via kurir internal"
              className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
            />
          </div>

          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setDispatchOpen(false)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              Kirim Stok
            </button>
          </div>
        </form>
      </FormModalDialog>

      {/* Modal Revisi Selisih */}
      <FormModalDialog
        open={Boolean(revisingDelivery)}
        title="Revisi Selisih Kiriman"
        subtitle={
          revisingDelivery
            ? `${revisingDelivery.productName} · ${revisingDelivery.eventName}`
            : undefined
        }
        onClose={() => setRevisingDelivery(null)}
      >
        {revisingDelivery && (
          <form onSubmit={handleReviseSubmit} noValidate className="space-y-4">
            <div className="rounded-control border border-warning bg-surface-warm p-3.5 type-secondary text-ink">
              <p>
                <strong>Tercatat dikirim:</strong>{" "}
                {revisingDelivery.dispatchedQty} pcs ·{" "}
                <strong>Dilaporkan fisik oleh {revisingDelivery.spgName}:</strong>{" "}
                {revisingDelivery.reportedQty ?? "–"} pcs
              </p>
              {revisingDelivery.reviewNote && (
                <p className="mt-1 type-meta text-ink">
                  Catatan SPG: &ldquo;{revisingDelivery.reviewNote}&rdquo;
                </p>
              )}
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Jumlah revisi yang disepakati (pcs){" "}
                <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={reviseQty}
                onChange={(e) => {
                  setReviseQty(formatThousandsId(e.target.value));
                  setReviseError(null);
                }}
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                  reviseError ? "border-danger" : "border-ink/50",
                )}
              />
              {reviseError && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {reviseError}
                </p>
              )}
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Catatan revisi (opsional)
              </label>
              <input
                type="text"
                value={reviseNote}
                onChange={(e) => setReviseNote(e.target.value)}
                placeholder="Contoh: Disesuaikan dengan hitungan fisik 18 pcs."
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              />
            </div>

            <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
              <button
                type="button"
                onClick={() => setRevisingDelivery(null)}
                className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
              >
                Batal
              </button>
              <button
                type="submit"
                className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        )}
      </FormModalDialog>

      <ConfirmActionDialog
        config={confirmConfig}
        onClose={() => setConfirmConfig(null)}
      />
    </div>
  );
}
