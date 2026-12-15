"use client";

import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Info,
  PackageCheck,
  X,
} from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { ClientPaginationBar } from "@/components/ui/pagination-bar";
import { RubberBandContainer } from "@/components/ui/rubber-band";
import { cn } from "@/lib/cn";
import { useSpgStore } from "../context/spg-store";
import { formatWibTime } from "../lib/format-spg";
import type { DeliveryStatus, SpgDelivery } from "../types";

type DeliveryCardState = "IN_TRANSIT" | "NEEDS_REVIEW" | "RECEIVED";

function getDeliveryCardState(delivery: SpgDelivery): DeliveryCardState {
  if (delivery.items.some((item) => item.status === "IN_TRANSIT")) {
    return "IN_TRANSIT";
  }
  if (delivery.items.some((item) => item.status === "NEEDS_REVIEW")) {
    return "NEEDS_REVIEW";
  }
  return "RECEIVED";
}

function getStatusPresentation(state: DeliveryCardState): {
  label: string;
  cardClass: string;
  badgeClass: string;
  isDark: boolean;
} {
  switch (state) {
    case "IN_TRANSIT":
      return {
        label: "Menunggu Konfirmasi",
        cardClass: "bg-primary text-cream",
        badgeClass: "bg-surface-warm text-ink",
        isDark: true,
      };
    case "NEEDS_REVIEW":
      return {
        label: "Perlu Tinjauan Owner",
        cardClass: "border-2 border-warning bg-surface-warm text-ink",
        badgeClass: "bg-warning text-ink",
        isDark: false,
      };
    case "RECEIVED":
      return {
        label: "Sudah Diterima",
        cardClass: "bg-secondary text-cream",
        badgeClass: "bg-surface-card text-secondary",
        isDark: true,
      };
  }
}

const DELIVERIES_PAGE_SIZE = 8;

const DELIVERY_STATE_PRIORITY: Record<DeliveryCardState, number> = {
  IN_TRANSIT: 0,
  NEEDS_REVIEW: 1,
  RECEIVED: 2,
};

export function SpgNotificationsView() {
  const {
    todayKey,
    deliveries,
    confirmDeliveryReceived,
    reportDeliveryDiscrepancy,
  } = useSpgStore();
  const baseId = useId();

  const [page, setPage] = useState(1);
  const [busyDeliveryId, setBusyDeliveryId] = useState<string | null>(null);
  const [reportingDeliveryId, setReportingDeliveryId] = useState<string | null>(
    null,
  );
  const [reportedQuantities, setReportedQuantities] = useState<
    Record<string, string>
  >({});
  const [reviewNote, setReviewNote] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: "success" | "warning";
    message: string;
  } | null>(null);

  const sortedDeliveries = useMemo(
    () =>
      [...deliveries].sort((a, b) => {
        const prioDiff =
          DELIVERY_STATE_PRIORITY[getDeliveryCardState(a)] -
          DELIVERY_STATE_PRIORITY[getDeliveryCardState(b)];
        if (prioDiff !== 0) return prioDiff;
        return new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime();
      }),
    [deliveries],
  );

  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(sortedDeliveries.length / DELIVERIES_PAGE_SIZE)),
  );
  const paginatedDeliveries = useMemo(
    () =>
      sortedDeliveries.slice(
        (safePage - 1) * DELIVERIES_PAGE_SIZE,
        safePage * DELIVERIES_PAGE_SIZE,
      ),
    [sortedDeliveries, safePage],
  );

  function openReportForm(delivery: SpgDelivery) {
    const initialMap: Record<string, string> = {};
    for (const item of delivery.items) {
      initialMap[item.id] = String(item.quantity);
    }
    setReportedQuantities(initialMap);
    setReviewNote("");
    setFormError(null);
    setReportingDeliveryId(delivery.id);
  }

  function closeReportForm() {
    setReportingDeliveryId(null);
    setFormError(null);
    setReviewNote("");
  }

  async function handleConfirmReceived(deliveryId: string) {
    setBusyDeliveryId(deliveryId);
    setBanner(null);
    const result = await confirmDeliveryReceived(deliveryId);
    setBusyDeliveryId(null);

    if (result.ok) {
      if (reportingDeliveryId === deliveryId) {
        closeReportForm();
      }
      setBanner({ type: "success", message: result.message });
    } else {
      setBanner({ type: "warning", message: result.message });
    }
  }

  async function handleSubmitDiscrepancy(delivery: SpgDelivery) {
    const trimmed = reviewNote.trim();
    if (!trimmed) {
      setFormError(
        "Tuliskan catatan ketidaksesuaian agar Owner dapat meninjau.",
      );
      return;
    }

    const itemReports = delivery.items
      .filter((item) => item.status === "IN_TRANSIT")
      .map((item) => {
        const parsed = Number.parseInt(
          reportedQuantities[item.id] ?? String(item.quantity),
          10,
        );
        return {
          itemId: item.id,
          reportedQuantity: Number.isNaN(parsed) || parsed < 0 ? 0 : parsed,
        };
      });

    setBusyDeliveryId(delivery.id);
    setFormError(null);
    setBanner(null);

    const result = await reportDeliveryDiscrepancy({
      deliveryId: delivery.id,
      itemReports,
      reviewNote: trimmed,
    });

    setBusyDeliveryId(null);

    if (!result.ok) {
      setFormError(result.message);
      return;
    }

    closeReportForm();
    setBanner({ type: "warning", message: result.message });
  }

  return (
    <div className="space-y-5">
      {/* Header & Back link (hanya tampil di mobile karena desktop sudah memakai sidebar) */}
      <div>
        <Link
          href="/spg"
          className="inline-flex items-center gap-1.5 type-secondary font-bold text-primary hover:underline md:hidden"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Dashboard
        </Link>
        <h1 className="mt-1 type-heading text-ink md:mt-0">Konfirmasi Stok</h1>
        <p className="mt-1 type-secondary text-muted">
          Konfirmasi tambahan stok dari Owner saat barang fisik sudah tiba di
          booth, atau laporkan bila jumlah tidak sesuai.
        </p>
      </div>

      {/* Feedback banner (tanpa border-l-4) */}
      {banner && (
        <div
          role="status"
          className={cn(
            "flex items-center justify-between gap-3 rounded-panel border-2 px-4 py-3",
            banner.type === "success"
              ? "border-success bg-surface-card text-ink"
              : "border-warning bg-surface-warm text-ink",
          )}
        >
          <p className="inline-flex items-center gap-2 type-secondary font-bold text-ink">
            {banner.type === "success" ? (
              <CheckCircle2
                aria-hidden="true"
                className="size-4 shrink-0 text-success"
              />
            ) : (
              <AlertTriangle
                aria-hidden="true"
                className="size-4 shrink-0 text-primary"
              />
            )}
            <span>{banner.message}</span>
          </p>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Tutup pemberitahuan"
            className="hit-target inline-flex shrink-0 items-center justify-center rounded-control text-muted hover:bg-surface-subtle hover:text-ink"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      )}

      {/* Daftar Pengiriman bergaya AK Bakery: maroon (pending), teal (diterima), butter+gold (selisih) */}
      {sortedDeliveries.length === 0 ? (
        <EmptyState
          icon={<PackageCheck aria-hidden="true" className="size-8" />}
          title="Belum ada kiriman stok hari ini"
          message="Jika Owner mengirimkan tambahan stok ke booth, pemberitahuan akan muncul di sini untuk Anda konfirmasi."
        />
      ) : (
        <div className="space-y-4">
          <RubberBandContainer axis="y">
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {paginatedDeliveries.map((delivery) => {
            const cardState = getDeliveryCardState(delivery);
            const statusStyle = getStatusPresentation(cardState);
            const totalSent = delivery.items.reduce(
              (sum, item) => sum + item.quantity,
              0,
            );
            const isBusy = busyDeliveryId === delivery.id;
            const isReporting = reportingDeliveryId === delivery.id;
            const reviewNoteDisplay = delivery.items.find(
              (item) => item.reviewNote,
            )?.reviewNote;

            return (
              <article
                key={delivery.id}
                className={cn(
                  "flex flex-col gap-4 rounded-panel p-5",
                  statusStyle.cardClass,
                )}
              >
                {/* Header kartu pengiriman */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1.5">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 type-meta font-bold",
                        statusStyle.badgeClass,
                      )}
                    >
                      {cardState === "IN_TRANSIT" && (
                        <Clock aria-hidden="true" className="size-3.5" />
                      )}
                      {cardState === "NEEDS_REVIEW" && (
                        <AlertTriangle aria-hidden="true" className="size-3.5" />
                      )}
                      {cardState === "RECEIVED" && (
                        <CheckCircle2 aria-hidden="true" className="size-3.5" />
                      )}
                      {statusStyle.label}
                    </span>
                    <h2
                      className={cn(
                        "type-heading",
                        statusStyle.isDark ? "text-cream" : "text-ink",
                      )}
                    >
                      {delivery.sentByName} Mengirim Barang
                    </h2>
                  </div>

                  <time
                    dateTime={delivery.sentAt}
                    className={cn(
                      "type-secondary font-bold tabular-nums",
                      statusStyle.isDark ? "text-cream/85" : "text-muted",
                    )}
                  >
                    {formatWibTime(delivery.sentAt)}
                  </time>
                </div>

                {delivery.dispatchNote && (
                  <p
                    className={cn(
                      "rounded-control px-3 py-2 type-secondary",
                      cardState === "IN_TRANSIT"
                        ? "border border-cream/25 bg-maroon-deep text-cream"
                        : cardState === "RECEIVED"
                          ? "border border-cream/25 bg-secondary-hover text-cream"
                          : "border border-ink/12 bg-surface-card text-ink",
                    )}
                  >
                    Catatan pengiriman:{" "}
                    <strong className="font-bold">
                      {delivery.dispatchNote}
                    </strong>
                  </p>
                )}

                {/* Daftar item kiriman */}
                <ul
                  className={cn(
                    "space-y-2 border-y py-3",
                    statusStyle.isDark
                      ? "border-cream/25"
                      : "border-ink/15",
                  )}
                >
                  {delivery.items.map((item) => {
                    const status: DeliveryStatus = item.status;
                    return (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-baseline justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p
                            className={cn(
                              "type-label",
                              statusStyle.isDark ? "text-cream" : "text-ink",
                            )}
                          >
                            {item.productName}
                          </p>
                          {status === "NEEDS_REVIEW" &&
                            item.reportedQuantity !== null && (
                              <p className="type-meta font-bold text-primary tabular-nums">
                                Dilaporkan aktual: {item.reportedQuantity} pcs
                              </p>
                            )}
                        </div>
                        <span
                          className={cn(
                            "shrink-0 type-label tabular-nums",
                            statusStyle.isDark ? "text-cream" : "text-ink",
                          )}
                        >
                          {item.quantity} pcs
                        </span>
                      </li>
                    );
                  })}
                </ul>

                {/* Total */}
                <div className="flex items-center justify-between">
                  <span
                    className={cn(
                      "type-label",
                      statusStyle.isDark ? "text-cream" : "text-ink",
                    )}
                  >
                    Total
                  </span>
                  <span
                    className={cn(
                      "type-heading tabular-nums",
                      statusStyle.isDark ? "text-cream" : "text-primary",
                    )}
                  >
                    {totalSent} pcs
                  </span>
                </div>

                {/* Catatan bila status NEEDS_REVIEW */}
                {cardState === "NEEDS_REVIEW" && (
                  <div className="rounded-control border border-ink/15 bg-surface-card px-3.5 py-3 text-ink">
                    {reviewNoteDisplay && (
                      <p className="type-secondary text-ink">
                        <strong>Laporan Anda:</strong> {reviewNoteDisplay}
                      </p>
                    )}
                    <p className="mt-1 type-meta text-muted">
                      Stok booth belum ditambahkan hingga Owner menyelesaikan
                      peninjauan.
                    </p>
                  </div>
                )}

                {/* Aksi untuk kiriman IN_TRANSIT */}
                {cardState === "IN_TRANSIT" && (() => {
                  const hasNonTodayStock = delivery.items.some(
                    (item) =>
                      item.status === "IN_TRANSIT" &&
                      Boolean(item.stockDate) &&
                      item.stockDate !== todayKey,
                  );

                  if (hasNonTodayStock) {
                    return (
                      <div className="rounded-control border border-ink/15 bg-surface-card px-3.5 py-3 text-ink">
                        <p className="type-secondary font-bold text-ink">
                          Konfirmasi baca-saja (bukan tanggal hari ini)
                        </p>
                        <p className="mt-1 type-meta text-muted">
                          SPG hanya dapat mengonfirmasi kiriman stok untuk
                          tanggal hari ini (WIB). Hubungi Owner untuk
                          penyelesaian kiriman historis atau terjadwal.
                        </p>
                      </div>
                    );
                  }

                  return (
                    <div className="space-y-3 pt-1">
                      {!isReporting ? (
                        <div className="flex flex-col gap-2 md:flex-row">
                          <ConfirmPulseButton
                            type="button"
                            pulseTone="warning"
                            onClick={() => handleConfirmReceived(delivery.id)}
                            disabled={isBusy}
                            aria-busy={isBusy}
                            className="hit-target flex-1 rounded-control bg-surface-warm px-4 py-2.5 type-label text-ink transition-colors duration-150 hover:bg-warning disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted"
                          >
                            {isBusy ? "Mengonfirmasi…" : "Konfirmasi Sesuai"}
                          </ConfirmPulseButton>
                          <button
                            type="button"
                            onClick={() => openReportForm(delivery)}
                            disabled={isBusy}
                            className="hit-target rounded-control border border-cream/60 px-4 py-2.5 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-cream disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Lapor Selisih
                          </button>
                        </div>
                      ) : (
                        /* Panel form Lapor Selisih berlatar putih solid kontras tajam di dalam kartu maroon */
                        <div className="space-y-3 rounded-control border border-ink/15 bg-surface-card p-4 text-ink">
                          <div className="flex items-center justify-between gap-2 border-b border-ink/12 pb-2.5">
                            <h3 className="type-label text-ink">
                              Laporkan Jumlah Aktual
                          </h3>
                          <button
                            type="button"
                            onClick={closeReportForm}
                            aria-label="Batal lapor selisih"
                            className="hit-target inline-flex items-center justify-center rounded-control text-muted hover:bg-surface-subtle hover:text-ink"
                          >
                            <X aria-hidden="true" className="size-4" />
                          </button>
                        </div>

                        <div className="space-y-2.5">
                          {delivery.items
                            .filter((item) => item.status === "IN_TRANSIT")
                            .map((item) => {
                              const inputId = `${baseId}-qty-${item.id}`;
                              return (
                                <div
                                  key={item.id}
                                  className="flex items-center justify-between gap-3"
                                >
                                  <label
                                    htmlFor={inputId}
                                    className="min-w-0 flex-1 type-secondary font-bold text-ink"
                                  >
                                    {item.productName}{" "}
                                    <span className="font-normal text-muted tabular-nums">
                                      (kirim {item.quantity})
                                    </span>
                                  </label>
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      id={inputId}
                                      type="text"
                                      inputMode="numeric"
                                      value={
                                        reportedQuantities[item.id] ??
                                        String(item.quantity)
                                      }
                                      onChange={(e) => {
                                        const cleaned = e.target.value.replace(
                                          /\D/g,
                                          "",
                                        );
                                        setReportedQuantities((prev) => ({
                                          ...prev,
                                          [item.id]: cleaned,
                                        }));
                                      }}
                                      className="hit-target w-20 rounded-control border border-ink/50 bg-surface-card px-2.5 text-right type-body font-bold text-ink tabular-nums"
                                    />
                                    <span className="type-meta text-muted">
                                      pcs
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                        </div>

                        <div>
                          <label
                            htmlFor={`${baseId}-note-${delivery.id}`}
                            className="mb-1 block type-secondary font-bold text-ink"
                          >
                            Catatan ketidaksesuaian{" "}
                            <span className="text-danger">*</span>
                          </label>
                          <textarea
                            id={`${baseId}-note-${delivery.id}`}
                            rows={2}
                            value={reviewNote}
                            onChange={(e) => {
                              setReviewNote(e.target.value);
                              if (formError) setFormError(null);
                            }}
                            placeholder="Contoh: Double Choco yang sampai hanya 7 pcs, kurang 2 pcs."
                            className="w-full rounded-control border border-ink/50 bg-surface-card p-2.5 type-body text-ink placeholder:text-muted"
                          />
                        </div>

                        {formError && (
                          <p
                            role="alert"
                            className="rounded-control border border-danger bg-surface-card px-3 py-2 type-secondary font-bold text-danger"
                          >
                            {formError}
                          </p>
                        )}

                        <div className="flex flex-col gap-2 md:flex-row md:justify-end">
                          <button
                            type="button"
                            onClick={closeReportForm}
                            disabled={isBusy}
                            className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSubmitDiscrepancy(delivery)}
                            disabled={isBusy}
                            aria-busy={isBusy}
                            className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted"
                          >
                            {isBusy
                              ? "Mengirim laporan…"
                              : "Kirim Laporan ke Owner"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                  );
                })()}
              </article>
            );
          })}
            </div>
          </RubberBandContainer>

          <ClientPaginationBar
            ariaLabel="Navigasi halaman kiriman stok SPG"
            currentPage={safePage}
            totalItems={sortedDeliveries.length}
            pageSize={DELIVERIES_PAGE_SIZE}
            itemLabel="kiriman"
            onPageChange={setPage}
          />
        </div>
      )}

      {/* Banner bantuan kontak Owner */}
      <aside
        aria-label="Informasi ketidaksesuaian kiriman"
        className="flex items-center gap-3 rounded-panel border border-warning bg-surface-warm px-4 py-3.5 text-ink"
      >
        <Info
          aria-hidden="true"
          className="size-5 shrink-0 text-primary"
        />
        <p className="type-secondary text-ink">
          Menemukan ketidaksesuaian barang yang dikirimkan? Hubungi Owner segera
          untuk ditindaklanjuti.
        </p>
      </aside>
    </div>
  );
}
