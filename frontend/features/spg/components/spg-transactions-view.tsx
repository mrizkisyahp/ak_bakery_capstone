"use client";

import { ArrowDown, ArrowUp, CalendarClock, ReceiptText } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { cn } from "@/lib/cn";
import { formatRupiah } from "@/lib/format";
import { useSpgStore } from "../context/spg-store";
import {
  PAYMENT_LABELS,
  buildAssignmentDays,
  formatWibDateTimeShort,
} from "../lib/format-spg";
import type { SpgSale } from "../types";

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
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  if (!activeAssignment) {
    return (
      <div className="space-y-4">
        <h1 className="type-heading">Riwayat Transaksi</h1>
        <EmptyState message="Anda belum memiliki event aktif yang ditugaskan saat ini." />
      </div>
    );
  }

  const activeDay =
    eventDays.find((day) => day.dateKey === selectedDateKey) ?? eventDays[0];

  const daySales = sales
    .filter(
      (sale) =>
        sale.periodId === activeAssignment.periodId &&
        sale.transactionDate === activeDay.dateKey,
    )
    .sort(
      (a, b) =>
        new Date(b.transactionAt).getTime() -
        new Date(a.transactionAt).getTime(),
    );

  const totalRevenue = daySales.reduce((sum, s) => sum + s.totalAmount, 0);
  const totalItems = daySales.reduce((sum, s) => sum + s.totalQuantity, 0);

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
          <h1 className="type-heading">Riwayat Transaksi</h1>
          <p className="mt-1 inline-flex items-center gap-2 rounded-full bg-primary px-3.5 py-1 type-secondary font-bold text-cream">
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
              onClick={() => setSelectedDateKey(day.dateKey)}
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

        <div className="mt-4 grid grid-cols-3 gap-3 border-t border-ink/10 pt-4">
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
      </section>

      {/* Daftar Kartu Transaksi */}
      {activeDay.status === "future" ? (
        <div className="flex flex-col items-center rounded-panel border border-ink/12 bg-surface-card px-6 py-10 text-center">
          <CalendarClock aria-hidden="true" className="size-8 text-muted" />
          <p className="mt-3 type-secondary font-bold text-muted">
            Event pada hari ini belum dimulai.
          </p>
        </div>
      ) : daySales.length === 0 ? (
        <div className="flex flex-col items-center rounded-panel border border-ink/12 bg-surface-card px-6 py-10 text-center">
          <ReceiptText aria-hidden="true" className="size-8 text-muted" />
          <p className="mt-3 type-secondary font-bold text-muted">
            Belum ada transaksi tercatat pada tanggal ini.
          </p>
        </div>
      ) : (
        <ul className="space-y-4 xl:grid xl:grid-cols-2 xl:items-start xl:gap-5 xl:space-y-0">
          {daySales.map((sale) => (
            <TransactionDetailCard
              key={sale.id}
              sale={sale}
              isExpanded={Boolean(expandedIds[sale.id])}
              onToggle={() => toggleCard(sale.id)}
            />
          ))}
        </ul>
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
      <article>
        <div className="rounded-panel rounded-br-none bg-primary p-5 text-cream">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="type-heading text-cream">
                {displayCustomer}
                {sale.customerWhatsapp && (
                  <span className="ml-2 type-secondary font-normal tabular-nums text-cream/80">
                    ({sale.customerWhatsapp})
                  </span>
                )}
              </h2>
              <p className="mt-1 type-meta text-cream/80">
                {formatWibDateTimeShort(sale.transactionAt)}
              </p>
            </div>

            <div className="shrink-0 text-right">
              <p className="type-heading tabular-nums text-cream">
                {formatRupiah(sale.totalAmount)}
              </p>
              <span className="mt-1 inline-block rounded-full bg-cream/15 px-2.5 py-0.5 type-meta font-bold text-cream">
                {PAYMENT_LABELS[sale.paymentMethod]}
              </span>
            </div>
          </div>

          <p className="mt-3 type-secondary text-cream/90">
            Total:{" "}
            <strong className="font-bold tabular-nums text-cream">
              {sale.totalQuantity} Item
            </strong>
          </p>

          {isExpanded && (
            <div
              id={detailsId}
              className="mt-4 border-t border-cream/25 pt-4"
            >
              <ul className="space-y-2.5">
                {sale.items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-baseline justify-between gap-3 type-secondary"
                  >
                    <span className="font-bold text-cream">
                      {item.productName}
                    </span>
                    <span className="shrink-0 tabular-nums text-cream/90">
                      {item.quantity} × {formatRupiah(item.unitPrice)} ={" "}
                      <strong className="font-bold text-cream">
                        {formatRupiah(item.subtotal)}
                      </strong>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            aria-expanded={isExpanded}
            aria-controls={detailsId}
            onClick={onToggle}
            className="hit-target -mt-px inline-flex items-center gap-1.5 rounded-b-panel bg-primary px-4 py-1.5 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-secondary"
          >
            {isExpanded ? (
              <>
                Tutup detail
                <ArrowUp aria-hidden="true" className="size-4" />
              </>
            ) : (
              <>
                Lihat detail
                <ArrowDown aria-hidden="true" className="size-4" />
              </>
            )}
          </button>
        </div>
      </article>
    </li>
  );
}
