"use client";

import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Info,
  Minus,
  Package,
  PackageCheck,
  Plus,
  ShoppingBag,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { ClientPaginationBar } from "@/components/ui/pagination-bar";
import { RubberBandContainer } from "@/components/ui/rubber-band";
import { SafeImage } from "@/components/ui/safe-image";
import { cn } from "@/lib/cn";
import { useSpgStore } from "../context/spg-store";
import { formatWibDateTimeShort, formatWibTime } from "../lib/format-spg";
import type { SpgDelivery } from "../types";

type DeliveryCardState = "IN_TRANSIT" | "NEEDS_REVIEW" | "RECEIVED";

const QUICK_DISCREPANCY_REASONS = [
  "Barang kurang dari surat jalan",
  "Kemasan rusak / penyok",
  "Varian produk tertukar",
  "Jumlah fisik lebih banyak",
] as const;

const DELIVERIES_PAGE_SIZE = 8;

function getDeliveryCardState(delivery: SpgDelivery): DeliveryCardState {
  if (delivery.items.some((item) => item.status === "IN_TRANSIT")) {
    return "IN_TRANSIT";
  }
  if (delivery.items.some((item) => item.status === "NEEDS_REVIEW")) {
    return "NEEDS_REVIEW";
  }
  return "RECEIVED";
}

function getStatusBadge(state: DeliveryCardState): {
  label: string;
  cardBorder: string;
  badgeClass: string;
} {
  switch (state) {
    case "IN_TRANSIT":
      return {
        label: "Perlu Diterima",
        cardBorder: "border-2 border-primary/35",
        badgeClass: "bg-primary text-cream",
      };
    case "NEEDS_REVIEW":
      return {
        label: "Menunggu Dicek Owner",
        cardBorder: "border-2 border-warning",
        badgeClass: "bg-warning text-ink",
      };
    case "RECEIVED":
      return {
        label: "Sudah Masuk Stok",
        cardBorder: "border border-ink/12",
        badgeClass: "bg-success text-cream",
      };
  }
}

function formatDiffBadge(sent: number, actual: number): {
  label: string;
  className: string;
  changed: boolean;
} {
  const diff = actual - sent;
  if (diff < 0) {
    return {
      label: `Kurang ${Math.abs(diff)} pcs`,
      className: "bg-danger text-cream",
      changed: true,
    };
  }
  if (diff > 0) {
    return {
      label: `Lebih ${diff} pcs`,
      className: "bg-info text-cream",
      changed: true,
    };
  }
  return {
    label: "Sesuai",
    className: "bg-surface-subtle text-muted",
    changed: false,
  };
}

export function SpgNotificationsView() {
  const {
    todayKey,
    activeAssignment,
    dailyStocks,
    deliveries,
    pendingDeliveriesCount,
    confirmDeliveryReceived,
    reportDeliveryDiscrepancy,
  } = useSpgStore();
  const baseId = useId();

  const [activeTab, setActiveTab] = useState<DeliveryCardState>("IN_TRANSIT");
  const [page, setPage] = useState(1);
  const [busyDeliveryId, setBusyDeliveryId] = useState<string | null>(null);
  const [checkedItemIds, setCheckedItemIds] = useState<Record<string, boolean>>(
    {},
  );
  const [confirmingDelivery, setConfirmingDelivery] =
    useState<SpgDelivery | null>(null);
  const [reportingDeliveryId, setReportingDeliveryId] = useState<string | null>(
    null,
  );
  const [reportedQuantities, setReportedQuantities] = useState<
    Record<string, number>
  >({});
  const [reviewNote, setReviewNote] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: "success" | "warning";
    message: string;
    showPosCta?: boolean;
  } | null>(null);

  useEffect(() => {
    if (!confirmingDelivery) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busyDeliveryId) {
        setConfirmingDelivery(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmingDelivery, busyDeliveryId]);

  const imageByProductId = useMemo(
    () =>
      new Map(
        dailyStocks.map((stock) => [stock.productId, stock.imageUrl] as const),
      ),
    [dailyStocks],
  );

  const groupedDeliveries = useMemo(() => {
    const groups: Record<DeliveryCardState, SpgDelivery[]> = {
      IN_TRANSIT: [],
      NEEDS_REVIEW: [],
      RECEIVED: [],
    };
    const sorted = [...deliveries].sort(
      (a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime(),
    );
    for (const delivery of sorted) {
      groups[getDeliveryCardState(delivery)].push(delivery);
    }
    return groups;
  }, [deliveries]);

  const activeList = groupedDeliveries[activeTab];
  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(activeList.length / DELIVERIES_PAGE_SIZE)),
  );
  const paginatedDeliveries = useMemo(
    () =>
      activeList.slice(
        (safePage - 1) * DELIVERIES_PAGE_SIZE,
        safePage * DELIVERIES_PAGE_SIZE,
      ),
    [activeList, safePage],
  );

  function toggleItemChecked(itemId: string) {
    setCheckedItemIds((prev) => ({ ...prev, [itemId]: !prev[itemId] }));
  }

  function openReportForm(delivery: SpgDelivery) {
    const initialMap: Record<string, number> = {};
    for (const item of delivery.items) {
      initialMap[item.id] = item.quantity;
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

  function adjustReportedQty(itemId: string, delta: number) {
    setReportedQuantities((prev) => {
      const current = prev[itemId] ?? 0;
      return { ...prev, [itemId]: Math.max(0, current + delta) };
    });
  }

  function applyQuickReason(reason: string) {
    setFormError(null);
    setReviewNote((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return reason;
      if (trimmed.toLowerCase().includes(reason.toLowerCase())) {
        return trimmed;
      }
      return `${trimmed}. ${reason}`;
    });
  }

  async function executeConfirmReceived(delivery: SpgDelivery) {
    setBusyDeliveryId(delivery.id);
    setBanner(null);
    const totalAdded = delivery.items
      .filter((item) => item.status === "IN_TRANSIT")
      .reduce((sum, item) => sum + item.quantity, 0);

    const result = await confirmDeliveryReceived(delivery.id);
    setBusyDeliveryId(null);
    setConfirmingDelivery(null);

    if (result.ok) {
      if (reportingDeliveryId === delivery.id) {
        closeReportForm();
      }
      setBanner({
        type: "success",
        message: `Stok +${totalAdded} pcs sudah diterima dan langsung masuk ke Kasir.`,
        showPosCta: true,
      });
    } else {
      setBanner({ type: "warning", message: result.message });
    }
  }

  async function handleSubmitDiscrepancy(delivery: SpgDelivery) {
    const trimmed = reviewNote.trim();
    if (!trimmed) {
      setFormError(
        "Pilih alasan cepat atau tulis catatan singkat agar Owner bisa langsung menindaklanjuti.",
      );
      return;
    }

    const itemReports = delivery.items
      .filter((item) => item.status === "IN_TRANSIT")
      .map((item) => ({
        itemId: item.id,
        reportedQuantity: Math.max(
          0,
          reportedQuantities[item.id] ?? item.quantity,
        ),
      }));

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
    setBanner({
      type: "warning",
      message:
        "Laporan selisih sudah dikirim ke Owner. Stok belum masuk ke Kasir sebelum disetujui Owner.",
    });
  }

  const filterTabs: Array<{
    id: DeliveryCardState;
    label: string;
    count: number;
  }> = [
    {
      id: "IN_TRANSIT",
      label: "Perlu Dicek",
      count: groupedDeliveries.IN_TRANSIT.length,
    },
    {
      id: "NEEDS_REVIEW",
      label: "Selisih",
      count: groupedDeliveries.NEEDS_REVIEW.length,
    },
    {
      id: "RECEIVED",
      label: "Riwayat",
      count: groupedDeliveries.RECEIVED.length,
    },
  ];

  const confirmingStats = useMemo(() => {
    if (!confirmingDelivery) return null;
    const pendingItems = confirmingDelivery.items.filter(
      (item) => item.status === "IN_TRANSIT",
    );
    const totalPcs = pendingItems.reduce((sum, item) => sum + item.quantity, 0);
    const checkedCount = pendingItems.filter(
      (item) => checkedItemIds[item.id],
    ).length;
    return {
      productCount: pendingItems.length,
      totalPcs,
      checkedCount,
    };
  }, [confirmingDelivery, checkedItemIds]);

  return (
    <div className="space-y-5">
      {/* Sub-navigasi terpadu Stok Booth <-> Terima Barang (pola POS / Kasir Pintar) */}
      <nav
        aria-label="Navigasi menu stok booth"
        className="grid grid-cols-2 gap-2 rounded-panel border border-ink/12 bg-surface-card p-1.5"
      >
        <Link
          href="/spg/stok"
          className="hit-target inline-flex items-center justify-center gap-2 rounded-control px-3 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
        >
          <Package aria-hidden="true" className="size-4 shrink-0 text-primary" />
          <span>Stok Tersedia</span>
        </Link>
        <span
          aria-current="page"
          className="hit-target inline-flex items-center justify-center gap-2 rounded-control bg-primary px-3 type-secondary font-bold text-cream"
        >
          <PackageCheck aria-hidden="true" className="size-4 shrink-0" />
          <span>Terima Barang</span>
          {pendingDeliveriesCount > 0 && (
            <span className="rounded-full bg-warning px-2 py-0.5 text-[11px] font-bold tabular-nums text-ink">
              {pendingDeliveriesCount}
            </span>
          )}
        </span>
      </nav>

      {/* Header singkat bahasa lapangan */}
      <div>
        <h1 className="type-heading text-ink">Terima Barang</h1>
        <p className="mt-1 type-secondary text-muted">
          Hitung fisik kiriman yang datang, lalu tekan{" "}
          <strong className="text-ink">Terima Sesuai</strong> agar stok langsung
          siap dijual di Kasir.
        </p>
      </div>

      {/* Feedback banner + CTA langsung ke Kasir POS (Closing the Loop) */}
      {banner && (
        <div
          role="status"
          className={cn(
            "flex flex-col gap-3 rounded-panel border-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between",
            banner.type === "success"
              ? "border-success bg-surface-card text-ink"
              : "border-warning bg-surface-warm text-ink",
          )}
        >
          <div className="flex min-w-0 items-start gap-2.5">
            {banner.type === "success" ? (
              <CheckCircle2
                aria-hidden="true"
                className="mt-0.5 size-5 shrink-0 text-success"
              />
            ) : (
              <AlertTriangle
                aria-hidden="true"
                className="mt-0.5 size-5 shrink-0 text-primary"
              />
            )}
            <p className="type-secondary font-bold text-ink">{banner.message}</p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {banner.showPosCta && activeAssignment && (
              <Link
                href="/spg/penjualan"
                className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-3.5 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover"
              >
                <ShoppingBag aria-hidden="true" className="size-4" />
                <span>Buka Kasir</span>
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            )}
            {banner.showPosCta && (
              <Link
                href="/spg/stok"
                className="hit-target inline-flex items-center rounded-control border border-ink/25 bg-surface-card px-3 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
              >
                Lihat Stok
              </Link>
            )}
            <button
              type="button"
              onClick={() => setBanner(null)}
              aria-label="Tutup pemberitahuan"
              className="hit-target inline-flex items-center justify-center rounded-control text-muted hover:bg-surface-subtle hover:text-ink"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* Tab Filter Status (fokus tugas aktif di "Perlu Dicek") */}
      <div
        role="tablist"
        aria-label="Filter status kiriman stok"
        className="flex flex-wrap items-center gap-2"
      >
        {filterTabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                setActiveTab(tab.id);
                setPage(1);
                if (reportingDeliveryId) closeReportForm();
              }}
              className={cn(
                "hit-target inline-flex items-center gap-2 rounded-full px-4 type-secondary font-bold transition-colors duration-150",
                isActive
                  ? "bg-primary text-cream"
                  : "border border-ink/15 bg-surface-card text-ink hover:bg-surface-subtle",
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums",
                  isActive
                    ? "bg-cream/20 text-cream"
                    : tab.id === "IN_TRANSIT" && tab.count > 0
                      ? "bg-danger text-cream"
                      : tab.id === "NEEDS_REVIEW" && tab.count > 0
                        ? "bg-warning text-ink"
                        : "bg-surface-subtle text-muted",
                )}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Konten Daftar Surat Jalan / Kiriman */}
      {activeList.length === 0 ? (
        activeTab === "IN_TRANSIT" ? (
          <EmptyState
            icon={<CheckCircle2 aria-hidden="true" className="size-8 text-success" />}
            title="Semua kiriman stok sudah beres"
            message="Tidak ada kiriman yang menunggu dicek. Stok terbaru sudah siap dijual di Kasir."
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                {activeAssignment && (
                  <Link
                    href="/spg/penjualan"
                    className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-label text-cream transition-colors duration-150 hover:bg-primary-hover"
                  >
                    <ShoppingBag aria-hidden="true" className="size-4" />
                    <span>Buka Kasir POS</span>
                  </Link>
                )}
                {groupedDeliveries.RECEIVED.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("RECEIVED");
                      setPage(1);
                    }}
                    className="hit-target inline-flex items-center rounded-control border border-ink/25 bg-surface-card px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
                  >
                    Lihat Riwayat ({groupedDeliveries.RECEIVED.length})
                  </button>
                )}
              </div>
            }
          />
        ) : activeTab === "NEEDS_REVIEW" ? (
          <EmptyState
            icon={<PackageCheck aria-hidden="true" className="size-8" />}
            title="Tidak ada laporan selisih"
            message="Semua kiriman yang Anda cek sudah sesuai dengan jumlah fisik di booth."
          />
        ) : (
          <EmptyState
            icon={<PackageCheck aria-hidden="true" className="size-8" />}
            title="Belum ada riwayat penerimaan"
            message="Kiriman stok yang sudah Anda konfirmasi akan tercatat rapi di sini."
          />
        )
      ) : (
        <div className="space-y-4">
          <RubberBandContainer axis="y">
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {paginatedDeliveries.map((delivery) => {
                const cardState = getDeliveryCardState(delivery);
                const statusMeta = getStatusBadge(cardState);
                const totalSent = delivery.items.reduce(
                  (sum, item) => sum + item.quantity,
                  0,
                );
                const pendingItems = delivery.items.filter(
                  (item) => item.status === "IN_TRANSIT",
                );
                const hasNonTodayStock = pendingItems.some(
                  (item) =>
                    Boolean(item.stockDate) && item.stockDate !== todayKey,
                );
                const isActionableToday =
                  cardState === "IN_TRANSIT" && !hasNonTodayStock;
                const isBusy = busyDeliveryId === delivery.id;
                const isReporting = reportingDeliveryId === delivery.id;
                const reviewNoteDisplay = delivery.items.find(
                  (item) => item.reviewNote,
                )?.reviewNote;
                const checkedCount = pendingItems.filter(
                  (item) => checkedItemIds[item.id],
                ).length;
                const sentDateKey = delivery.sentAt.slice(0, 10);
                const sentTimeLabel =
                  sentDateKey === todayKey
                    ? formatWibTime(delivery.sentAt)
                    : formatWibDateTimeShort(delivery.sentAt);

                return (
                  <article
                    key={delivery.id}
                    className={cn(
                      "flex flex-col gap-4 rounded-panel bg-surface-card p-4 text-ink sm:p-5",
                      statusMeta.cardBorder,
                    )}
                  >
                    {/* Header Surat Jalan: Badge Status + Jam + Pengirim */}
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-ink/12 pb-3">
                      <div className="min-w-0 space-y-1">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 type-meta font-bold",
                            statusMeta.badgeClass,
                          )}
                        >
                          {cardState === "IN_TRANSIT" && (
                            <Clock aria-hidden="true" className="size-3.5" />
                          )}
                          {cardState === "NEEDS_REVIEW" && (
                            <AlertTriangle
                              aria-hidden="true"
                              className="size-3.5"
                            />
                          )}
                          {cardState === "RECEIVED" && (
                            <CheckCircle2
                              aria-hidden="true"
                              className="size-3.5"
                            />
                          )}
                          {statusMeta.label}
                        </span>
                        <h2 className="type-heading text-ink">
                          Kiriman Stok Masuk
                        </h2>
                        <p className="type-meta text-muted">
                          Dikirim oleh{" "}
                          <strong className="text-ink">
                            {delivery.sentByName}
                          </strong>
                        </p>
                      </div>

                      <div className="shrink-0 text-right">
                        <time
                          dateTime={delivery.sentAt}
                          className="inline-block rounded-control bg-surface-subtle px-2.5 py-1 type-meta font-bold tabular-nums text-ink"
                        >
                          {sentTimeLabel}
                        </time>
                      </div>
                    </div>

                    {/* Catatan Pengirim */}
                    {delivery.dispatchNote && (
                      <p className="rounded-control border border-ink/10 bg-surface-subtle px-3 py-2 type-secondary text-ink">
                        <span className="text-muted">Catatan:</span>{" "}
                        <strong className="font-semibold text-ink">
                          {delivery.dispatchNote}
                        </strong>
                      </p>
                    )}

                    {/* Konten Utama: Daftar Barang (Mode Normal / Mode Lapor Selisih) */}
                    {!isReporting ? (
                      <>
                        {isActionableToday && (
                          <div className="flex items-center justify-between gap-2">
                            <p className="type-meta text-muted">
                              Tap item saat menghitung fisik (opsional)
                            </p>
                            <span
                              className={cn(
                                "rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums",
                                checkedCount === pendingItems.length
                                  ? "bg-success text-cream"
                                  : "bg-surface-subtle text-ink",
                              )}
                            >
                              {checkedCount}/{pendingItems.length} dicek
                            </span>
                          </div>
                        )}

                        <ul className="divide-y divide-ink/10 rounded-control border border-ink/12 bg-surface">
                          {delivery.items.map((item) => {
                            const imageUrl =
                              imageByProductId.get(item.productId) ?? null;
                            const isChecked = Boolean(checkedItemIds[item.id]);
                            const diffInfo =
                              item.status === "NEEDS_REVIEW" &&
                              item.reportedQuantity !== null
                                ? formatDiffBadge(
                                    item.quantity,
                                    item.reportedQuantity,
                                  )
                                : null;

                            if (isActionableToday) {
                              return (
                                <li key={item.id}>
                                  <button
                                    type="button"
                                    role="checkbox"
                                    aria-checked={isChecked}
                                    onClick={() => toggleItemChecked(item.id)}
                                    className={cn(
                                      "flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors duration-150",
                                      isChecked
                                        ? "bg-success/10"
                                        : "hover:bg-surface-subtle",
                                    )}
                                  >
                                    <span
                                      aria-hidden="true"
                                      className={cn(
                                        "grid size-6 shrink-0 place-items-center rounded-full border-2 transition-colors duration-150",
                                        isChecked
                                          ? "border-success bg-success text-cream"
                                          : "border-ink/30 bg-surface-card text-transparent",
                                      )}
                                    >
                                      <Check className="size-3.5 stroke-[3]" />
                                    </span>

                                    <SafeImage
                                      src={imageUrl}
                                      alt=""
                                      width={88}
                                      height={88}
                                      sizes="44px"
                                      className="size-11 shrink-0 rounded-control border border-ink/12 object-cover"
                                    />

                                    <div className="min-w-0 flex-1">
                                      <p className="truncate type-label text-ink">
                                        {item.productName}
                                      </p>
                                      <p className="type-meta text-muted">
                                        {isChecked
                                          ? "Sudah dihitung"
                                          : "Belum ditandai"}
                                      </p>
                                    </div>

                                    <span className="shrink-0 rounded-control bg-surface-card px-2.5 py-1 type-label tabular-nums text-ink ring-1 ring-ink/12">
                                      {item.quantity} pcs
                                    </span>
                                  </button>
                                </li>
                              );
                            }

                            return (
                              <li
                                key={item.id}
                                className="flex items-center gap-3 px-3 py-2.5"
                              >
                                <SafeImage
                                  src={imageUrl}
                                  alt=""
                                  width={88}
                                  height={88}
                                  sizes="44px"
                                  className="size-11 shrink-0 rounded-control border border-ink/12 object-cover"
                                />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate type-label text-ink">
                                    {item.productName}
                                  </p>
                                  {item.status === "NEEDS_REVIEW" &&
                                    item.reportedQuantity !== null && (
                                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                                        <span className="type-meta font-semibold tabular-nums text-ink">
                                          Fisik: {item.reportedQuantity} pcs
                                        </span>
                                        {diffInfo && diffInfo.changed && (
                                          <span
                                            className={cn(
                                              "rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums",
                                              diffInfo.className,
                                            )}
                                          >
                                            {diffInfo.label}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                </div>
                                <span className="shrink-0 type-label tabular-nums text-ink">
                                  {item.quantity} pcs
                                </span>
                              </li>
                            );
                          })}
                        </ul>

                        {/* Total ala Struk */}
                        <div className="flex items-center justify-between border-t border-dashed border-ink/20 pt-3">
                          <span className="type-secondary font-bold text-muted">
                            Total ({delivery.items.length} produk)
                          </span>
                          <span className="type-heading tabular-nums text-primary">
                            {totalSent} pcs
                          </span>
                        </div>

                        {/* Info Status NEEDS_REVIEW */}
                        {cardState === "NEEDS_REVIEW" && (
                          <div className="rounded-control border border-warning bg-surface-warm px-3.5 py-3 text-ink">
                            {reviewNoteDisplay && (
                              <p className="type-secondary text-ink">
                                <strong>Laporan Anda:</strong>{" "}
                                {reviewNoteDisplay}
                              </p>
                            )}
                            <p className="mt-1 type-meta text-muted">
                              Stok belum masuk ke Kasir sampai Owner menyetujui
                              atau merevisi jumlah ini.
                            </p>
                          </div>
                        )}

                        {/* Aksi untuk kiriman IN_TRANSIT */}
                        {cardState === "IN_TRANSIT" &&
                          (hasNonTodayStock ? (
                            <div className="rounded-control border border-ink/15 bg-surface-subtle px-3.5 py-3 text-ink">
                              <p className="type-secondary font-bold text-ink">
                                Kiriman bukan untuk hari ini
                              </p>
                              <p className="mt-1 type-meta text-muted">
                                Anda hanya bisa mengonfirmasi kiriman tanggal
                                hari ini. Hubungi Owner jika perlu penyesuaian.
                              </p>
                            </div>
                          ) : (
                            <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                              <button
                                type="button"
                                onClick={() => setConfirmingDelivery(delivery)}
                                disabled={isBusy}
                                className="hit-target inline-flex flex-1 items-center justify-center gap-2 rounded-control bg-primary px-4 py-2.5 type-label text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted"
                              >
                                <PackageCheck
                                  aria-hidden="true"
                                  className="size-4 shrink-0"
                                />
                                <span>
                                  {isBusy
                                    ? "Memproses…"
                                    : `Terima Sesuai (${totalSent} pcs)`}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openReportForm(delivery)}
                                disabled={isBusy}
                                className="hit-target inline-flex items-center justify-center gap-1.5 rounded-control border border-ink/30 bg-surface-card px-4 py-2.5 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                <AlertTriangle
                                  aria-hidden="true"
                                  className="size-4 shrink-0 text-primary"
                                />
                                <span>Lapor Selisih</span>
                              </button>
                            </div>
                          ))}
                      </>
                    ) : (
                      /* Panel Form Lapor Selisih ala Kasir: Stepper - / + & Chip Alasan Cepat */
                      <div className="space-y-4 rounded-control border border-ink/15 bg-surface-subtle/60 p-3.5 sm:p-4">
                        <div className="flex items-center justify-between gap-2 border-b border-ink/12 pb-2.5">
                          <div>
                            <h3 className="type-label text-ink">
                              Sesuaikan Jumlah Fisik Diterima
                            </h3>
                            <p className="type-meta text-muted">
                              Tekan − / + pada produk yang jumlahnya berbeda.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={closeReportForm}
                            aria-label="Tutup form lapor selisih"
                            className="hit-target inline-flex items-center justify-center rounded-control text-muted hover:bg-surface-card hover:text-ink"
                          >
                            <X aria-hidden="true" className="size-4" />
                          </button>
                        </div>

                        <div className="space-y-2.5">
                          {pendingItems.map((item) => {
                            const imageUrl =
                              imageByProductId.get(item.productId) ?? null;
                            const actualQty =
                              reportedQuantities[item.id] ?? item.quantity;
                            const diff = formatDiffBadge(
                              item.quantity,
                              actualQty,
                            );
                            const inputId = `${baseId}-qty-${item.id}`;

                            return (
                              <div
                                key={item.id}
                                className={cn(
                                  "flex flex-col gap-2.5 rounded-control border p-3 transition-colors sm:flex-row sm:items-center sm:justify-between",
                                  diff.changed
                                    ? "border-warning bg-surface-warm"
                                    : "border-ink/12 bg-surface-card",
                                )}
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <SafeImage
                                    src={imageUrl}
                                    alt=""
                                    width={80}
                                    height={80}
                                    sizes="40px"
                                    className="size-10 shrink-0 rounded-control border border-ink/12 object-cover"
                                  />
                                  <div className="min-w-0">
                                    <label
                                      htmlFor={inputId}
                                      className="block truncate type-secondary font-bold text-ink"
                                    >
                                      {item.productName}
                                    </label>
                                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                                      <span className="type-meta tabular-nums text-muted">
                                        Kirim: {item.quantity} pcs
                                      </span>
                                      <span
                                        className={cn(
                                          "rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums",
                                          diff.className,
                                        )}
                                      >
                                        {diff.label}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                {/* Stepper - / angka / + ukuran jempol kasir */}
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      adjustReportedQty(item.id, -1)
                                    }
                                    disabled={actualQty <= 0}
                                    aria-label={`Kurangi jumlah ${item.productName}`}
                                    className="hit-target grid size-11 shrink-0 place-items-center rounded-control border border-ink/25 bg-surface-card text-ink transition-colors hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-40"
                                  >
                                    <Minus
                                      aria-hidden="true"
                                      className="size-4"
                                    />
                                  </button>
                                  <input
                                    id={inputId}
                                    type="text"
                                    inputMode="numeric"
                                    value={String(actualQty)}
                                    onChange={(e) => {
                                      const cleaned = e.target.value.replace(
                                        /\D/g,
                                        "",
                                      );
                                      const parsed =
                                        cleaned === ""
                                          ? 0
                                          : Number.parseInt(cleaned, 10);
                                      setReportedQuantities((prev) => ({
                                        ...prev,
                                        [item.id]: Number.isNaN(parsed)
                                          ? 0
                                          : parsed,
                                      }));
                                    }}
                                    className="hit-target w-14 rounded-control border border-ink/35 bg-surface-card px-1.5 text-center type-label tabular-nums text-ink"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      adjustReportedQty(item.id, 1)
                                    }
                                    aria-label={`Tambah jumlah ${item.productName}`}
                                    className="hit-target grid size-11 shrink-0 place-items-center rounded-control border border-ink/25 bg-surface-card text-ink transition-colors hover:bg-surface-subtle"
                                  >
                                    <Plus
                                      aria-hidden="true"
                                      className="size-4"
                                    />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* Chip Alasan Cepat 1-tap */}
                        <div className="space-y-2">
                          <p className="type-meta font-bold text-ink">
                            Pilih alasan cepat:
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {QUICK_DISCREPANCY_REASONS.map((reason) => {
                              const active = reviewNote
                                .toLowerCase()
                                .includes(reason.toLowerCase());
                              return (
                                <button
                                  key={reason}
                                  type="button"
                                  onClick={() => applyQuickReason(reason)}
                                  className={cn(
                                    "rounded-full border px-3 py-1.5 type-meta font-bold transition-colors duration-150",
                                    active
                                      ? "border-primary bg-primary text-cream"
                                      : "border-ink/20 bg-surface-card text-ink hover:bg-surface-warm",
                                  )}
                                >
                                  {reason}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor={`${baseId}-note-${delivery.id}`}
                            className="mb-1 block type-secondary font-bold text-ink"
                          >
                            Catatan untuk Owner{" "}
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
                            placeholder="Contoh: Double Choco kurang 2 pcs saat dihitung di meja booth."
                            className="w-full rounded-control border border-ink/35 bg-surface-card p-2.5 type-body text-ink placeholder:text-muted"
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

                        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                          <button
                            type="button"
                            onClick={closeReportForm}
                            disabled={isBusy}
                            className="hit-target rounded-control border border-ink/30 bg-surface-card px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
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
                  </article>
                );
              })}
            </div>
          </RubberBandContainer>

          <ClientPaginationBar
            ariaLabel="Navigasi halaman kiriman stok SPG"
            currentPage={safePage}
            totalItems={activeList.length}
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
        <Info aria-hidden="true" className="size-5 shrink-0 text-primary" />
        <p className="type-secondary text-ink">
          Ada kendala barang rusak atau salah kirim? Gunakan{" "}
          <strong className="text-ink">Lapor Selisih</strong> atau hubungi Owner
          langsung.
        </p>
      </aside>

      {/* Dialog Konfirmasi 1-Langkah (mencegah SPG salah pencet sebelum cek fisik) */}
      {confirmingDelivery && confirmingStats && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${baseId}-confirm-title`}
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-3 sm:items-center sm:p-4"
          onClick={() => {
            if (!busyDeliveryId) setConfirmingDelivery(null);
          }}
        >
          <div
            className="w-full max-w-md space-y-4 rounded-panel border border-ink/15 bg-surface-card p-5 text-ink shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-control bg-surface-warm text-primary">
                  <PackageCheck aria-hidden="true" className="size-5" />
                </span>
                <div>
                  <h2
                    id={`${baseId}-confirm-title`}
                    className="type-heading text-ink"
                  >
                    Terima Kiriman Stok?
                  </h2>
                  <p className="type-meta text-muted">
                    {confirmingStats.productCount} produk ·{" "}
                    <strong className="tabular-nums text-ink">
                      {confirmingStats.totalPcs} pcs
                    </strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={Boolean(busyDeliveryId)}
                onClick={() => setConfirmingDelivery(null)}
                aria-label="Tutup dialog konfirmasi"
                className="hit-target inline-flex items-center justify-center rounded-control text-muted hover:bg-surface-subtle hover:text-ink"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>

            <p className="type-secondary text-ink">
              Pastikan jumlah fisik{" "}
              <strong className="tabular-nums">
                {confirmingStats.totalPcs} pcs
              </strong>{" "}
              sudah sesuai. Setelah diterima, stok akan langsung masuk dan siap
              dijual di Kasir POS.
            </p>

            {confirmingStats.productCount > 1 &&
              confirmingStats.checkedCount < confirmingStats.productCount && (
                <p className="rounded-control border border-warning bg-surface-warm px-3 py-2 type-meta text-ink">
                  Catatan: Anda baru menandai{" "}
                  <strong className="tabular-nums">
                    {confirmingStats.checkedCount} dari{" "}
                    {confirmingStats.productCount} produk
                  </strong>{" "}
                  pada ceklis hitung. Tetap lanjut jika fisik sudah yakin sesuai.
                </p>
              )}

            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={Boolean(busyDeliveryId)}
                onClick={() => setConfirmingDelivery(null)}
                className="hit-target rounded-control border border-ink/30 bg-surface-card px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
              >
                Cek Lagi
              </button>
              <ConfirmPulseButton
                type="button"
                pulseTone="warning"
                disabled={Boolean(busyDeliveryId)}
                aria-busy={Boolean(busyDeliveryId)}
                onClick={() => void executeConfirmReceived(confirmingDelivery)}
                className="hit-target rounded-control bg-primary px-4 type-label text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted"
              >
                {busyDeliveryId
                  ? "Memasukkan stok…"
                  : "Ya, Masukkan ke Stok"}
              </ConfirmPulseButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
