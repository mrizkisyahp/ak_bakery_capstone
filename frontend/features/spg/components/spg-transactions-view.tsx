"use client";

import { CalendarClock, ChevronDown, ReceiptText } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { ClientPaginationBar } from "@/components/ui/pagination-bar";
import { RubberBandContainer } from "@/components/ui/rubber-band";
import { SmoothExpand } from "@/components/ui/smooth-expand";
import { cn } from "@/lib/cn";
import { enumEntries } from "@/lib/domain-labels";
import { formatRupiah } from "@/lib/format";
import { useSpgStore } from "../context/spg-store";
import {
  PAYMENT_LABELS,
  buildAssignmentDays,
  formatWibDateTimeShort,
} from "../lib/format-spg";
import type { PaymentMethod, SpgSale } from "../types";

const TRANSACTIONS_PAGE_SIZE = 10;

export function SpgTransactionsView() {
  const { todayKey, activeAssignment, sales } = useSpgStore();

  const eventDays = useMemo(
    () =>
      activeAssignment ? buildAssignmentDays(activeAssignment, todayKey) : [],
    [activeAssignment, todayKey],
  );

  const defaultDateKey = useMemo(() => {
    const todayMatch = eventDays.find((d) => d.dateKey === todayKey);
    return todayMatch?.dateKey ?? eventDays[0]?.dateKey ?? todayKey;
  }, [eventDays, todayKey]);

  const [selectedDateKey, setSelectedDateKey] = useState(defaultDateKey);
  const [paymentFilter, setPaymentFilter] = useState<"ALL" | PaymentMethod>(
    "ALL",
  );
  const [page, setPage] = useState(1);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  if (!activeAssignment) {
    return (
      <div className="space-y-4">
        <h1 className="type-heading text-ink">Riwayat Transaksi</h1>
        <EmptyState
          icon={<CalendarClock aria-hidden="true" className="size-8" />}
          title="Belum ada event aktif"
          message="Anda belum memiliki event aktif yang ditugaskan saat ini."
        />
      </div>
    );
  }

  const activeDay =
    eventDays.find((day) => day.dateKey === selectedDateKey) ?? eventDays[0];

  const daySales = sales
    .filter(
      (sale) =>
        sale.periodId === activeAssignment.periodId &&
        sale.transactionDate === activeDay.dateKey &&
        (paymentFilter === "ALL" || sale.paymentMethod === paymentFilter),
    )
    .sort(
      (a, b) =>
        new Date(b.transactionAt).getTime() -
        new Date(a.transactionAt).getTime(),
    );

  const totalRevenue = daySales.reduce((sum, s) => sum + s.totalAmount, 0);
  const totalItems = daySales.reduce((sum, s) => sum + s.totalQuantity, 0);

  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(daySales.length / TRANSACTIONS_PAGE_SIZE)),
  );
  const paginatedSales = daySales.slice(
    (safePage - 1) * TRANSACTIONS_PAGE_SIZE,
    safePage * TRANSACTIONS_PAGE_SIZE,
  );

  const dayStatusMeta =
    activeDay.status === "past"
      ? {
          label: "Rekap Hari Selesai",
          badgeClass: "bg-success text-cream",
        }
      : activeDay.status === "today"
        ? {
            label: "Berjalan Hari Ini",
            badgeClass: "bg-info text-cream",
          }
        : {
            label: "Belum Dimulai",
            badgeClass: "bg-surface-subtle text-muted",
          };

  function toggleCard(saleId: string) {
    setExpandedIds((prev) => ({ ...prev, [saleId]: !prev[saleId] }));
  }

  return (
    <div className="space-y-6">
      {/* Header Event Aktif */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="type-heading text-ink">Riwayat Transaksi</h1>
          <p className="mt-1.5 inline-flex items-center gap-2 rounded-full bg-primary px-3.5 py-1 type-secondary font-bold text-cream">
            <span
              aria-hidden="true"
              className="size-2 rounded-full bg-warning"
            />
            {activeAssignment.eventName}
          </p>
        </div>
      </div>

      {/* Strip tanggal selama periode event */}
      <div
        role="group"
        aria-label="Pilih tanggal transaksi event"
        className="flex gap-2 overflow-x-auto pb-1 scrollbar-none md:grid md:grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] md:overflow-visible"
      >
        {eventDays.map((day) => {
          const isSelected = day.dateKey === activeDay.dateKey;
          const count = sales.filter(
            (s) =>
              s.periodId === activeAssignment.periodId &&
              s.transactionDate === day.dateKey,
          ).length;

          return (
            <button
              key={day.dateKey}
              type="button"
              aria-pressed={isSelected}
              aria-label={`${day.fullLabel}, ${count} transaksi`}
              onClick={() => {
                setSelectedDateKey(day.dateKey);
                setPage(1);
              }}
              className={cn(
                "hit-target flex min-w-20 shrink-0 flex-col items-center justify-center rounded-control border px-3 py-2 text-center transition-colors duration-150 md:min-w-0",
                isSelected
                  ? "border-primary bg-primary text-cream"
                  : "border-ink/12 bg-surface-card text-ink hover:bg-surface-subtle",
              )}
            >
              <span className="type-label tabular-nums">
                {day.dayMonthLabel}
              </span>
              <span
                className={cn(
                  "type-meta",
                  isSelected ? "text-cream/85" : "text-muted",
                )}
              >
                {day.status === "today" ? "Hari ini" : day.weekdayLabel}
              </span>
            </button>
          );
        })}
      </div>

      {/* Ringkasan Harian (Total Pendapatan + Total Item Terjual + Status Hari) */}
      <section
        aria-label="Ringkasan transaksi harian"
        className="rounded-panel border border-ink/12 bg-surface-card p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="type-label text-ink">{activeDay.fullLabel}</p>
          <span
            className={cn(
              "rounded-full px-3 py-1 type-meta font-bold",
              dayStatusMeta.badgeClass,
            )}
          >
            {dayStatusMeta.label}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3 border-t border-ink/12 pt-4">
          <div>
            <p className="type-meta text-muted">Total Pendapatan</p>
            <p className="mt-1 type-heading tabular-nums text-primary">
              {formatRupiah(totalRevenue)}
            </p>
          </div>
          <div>
            <p className="type-meta text-muted">Item Terjual</p>
            <p className="mt-1 type-heading tabular-nums text-ink">
              {totalItems} pcs
            </p>
          </div>
          <div>
            <p className="type-meta text-muted">Transaksi</p>
            <p className="mt-1 type-heading tabular-nums text-ink">
              {daySales.length}
            </p>
          </div>
        </div>

        {/* Filter metode bayar 1-tap untuk memudahkan rekap tutup shift SPG */}
        <div
          role="group"
          aria-label="Filter metode pembayaran"
          className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-ink/10 pt-3"
        >
          <button
            type="button"
            aria-pressed={paymentFilter === "ALL"}
            onClick={() => {
              setPaymentFilter("ALL");
              setPage(1);
            }}
            className={cn(
              "hit-target rounded-full border px-3 type-meta font-bold transition-colors duration-150",
              paymentFilter === "ALL"
                ? "border-primary bg-primary text-cream"
                : "border-ink/20 bg-surface-card text-ink hover:bg-surface-subtle",
            )}
          >
            Semua Metode
          </button>
          {enumEntries(PAYMENT_LABELS).map(([method, label]) => (
            <button
              key={method}
              type="button"
              aria-pressed={paymentFilter === method}
              onClick={() => {
                setPaymentFilter(method);
                setPage(1);
              }}
              className={cn(
                "hit-target rounded-full border px-3 type-meta font-bold transition-colors duration-150",
                paymentFilter === method
                  ? "border-primary bg-primary text-cream"
                  : "border-ink/20 bg-surface-card text-ink hover:bg-surface-subtle",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Daftar Kartu Transaksi (Unified Accordion Card — Surface B) */}
      {activeDay.status === "future" ? (
        <EmptyState
          icon={<CalendarClock aria-hidden="true" className="size-8" />}
          title="Hari event belum dimulai"
          message="Transaksi untuk tanggal ini akan tercatat saat jadwal hari tersebut berjalan."
        />
      ) : daySales.length === 0 ? (
        <EmptyState
          icon={<ReceiptText aria-hidden="true" className="size-8" />}
          title={
            paymentFilter === "ALL"
              ? "Belum ada transaksi"
              : `Belum ada transaksi ${PAYMENT_LABELS[paymentFilter]}`
          }
          message={
            paymentFilter === "ALL"
              ? "Belum ada transaksi yang tercatat pada tanggal ini."
              : "Coba pilih metode pembayaran lain atau kembali ke Semua Metode."
          }
          action={
            paymentFilter !== "ALL" ? (
              <button
                type="button"
                onClick={() => {
                  setPaymentFilter("ALL");
                  setPage(1);
                }}
                className="hit-target rounded-control border border-ink/40 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
              >
                Tampilkan Semua Metode
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          <RubberBandContainer axis="y">
            <ul className="space-y-4 xl:grid xl:grid-cols-2 xl:items-start xl:gap-5 xl:space-y-0">
              {paginatedSales.map((sale) => (
                <TransactionDetailCard
                  key={sale.id}
                  sale={sale}
                  isExpanded={Boolean(expandedIds[sale.id])}
                  onToggle={() => toggleCard(sale.id)}
                />
              ))}
            </ul>
          </RubberBandContainer>

          <ClientPaginationBar
            ariaLabel="Navigasi halaman riwayat transaksi SPG"
            currentPage={safePage}
            totalItems={daySales.length}
            pageSize={TRANSACTIONS_PAGE_SIZE}
            itemLabel="transaksi"
            onPageChange={setPage}
          />
        </div>
      )}
    </div>
  );
}

interface TransactionDetailCardProps {
  sale: SpgSale;
  isExpanded: boolean;
  onToggle: () => void;
}

function TransactionDetailCard({
  sale,
  isExpanded,
  onToggle,
}: TransactionDetailCardProps) {
  const detailsId = useId();
  const displayCustomer = sale.customerName ?? "Pembeli Booth";

  return (
    <li>
      <article className="overflow-hidden rounded-panel border border-ink/15 bg-surface-card">
        <button
          type="button"
          aria-expanded={isExpanded}
          aria-controls={detailsId}
          onClick={onToggle}
          className="hit-target flex w-full flex-col gap-3 p-5 text-left transition-colors duration-150 hover:bg-surface"
        >
          <div className="flex w-full items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="type-heading text-ink">
                {displayCustomer}
                {sale.customerWhatsapp && (
                  <span className="ml-2 type-secondary font-normal tabular-nums text-muted">
                    ({sale.customerWhatsapp})
                  </span>
                )}
              </h2>
              <p className="mt-1 type-meta text-muted">
                {formatWibDateTimeShort(sale.transactionAt)}
              </p>
            </div>

            <div className="shrink-0 text-right">
              <p className="type-heading tabular-nums text-primary">
                {formatRupiah(sale.totalAmount)}
              </p>
              <span className="mt-1 inline-block rounded-full bg-surface-subtle px-2.5 py-0.5 type-meta font-bold text-ink">
                {PAYMENT_LABELS[sale.paymentMethod]}
              </span>
            </div>
          </div>

          <div className="flex w-full items-center justify-between gap-2 border-t border-ink/12 pt-3">
            <span className="type-secondary text-muted">
              Total:{" "}
              <strong className="font-bold tabular-nums text-ink">
                {sale.totalQuantity} Item
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5 type-secondary font-bold text-primary">
              {isExpanded ? "Tutup detail" : "Lihat detail"}
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-4 transition-transform duration-200 motion-reduce:transition-none",
                  isExpanded && "rotate-180",
                )}
              />
            </span>
          </div>
        </button>

        <SmoothExpand open={isExpanded} id={detailsId}>
          <div className="border-t border-dashed border-ink/25 bg-surface-subtle px-5 py-4">
            <p className="mb-2.5 type-meta font-bold text-muted">
              Rincian item dibeli
            </p>
            <ul className="space-y-2.5">
              {sale.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-baseline justify-between gap-3 type-secondary"
                >
                  <span className="font-bold text-ink">{item.productName}</span>
                  <span className="shrink-0 tabular-nums text-muted">
                    {item.quantity} × {formatRupiah(item.unitPrice)} ={" "}
                    <strong className="font-bold text-ink">
                      {formatRupiah(item.subtotal)}
                    </strong>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </SmoothExpand>
      </article>
    </li>
  );
}
