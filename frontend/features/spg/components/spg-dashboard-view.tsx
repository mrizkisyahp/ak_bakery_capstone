"use client";

import {
  Bell,
  CalendarDays,
  PackageOpen,
  ReceiptText,
} from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { SafeImage } from "@/components/ui/safe-image";
import { cn } from "@/lib/cn";
import { formatRupiah } from "@/lib/format";
import { useSpgStore } from "../context/spg-store";
import {
  PAYMENT_LABELS,
  formatEventDateRangeShort,
  formatWibDateTimeShort,
} from "../lib/format-spg";

type DashboardTab = "riwayat" | "produk";
type SortOrder = "terbaru" | "terlama";

export function SpgDashboardView() {
  const {
    todayKey,
    profile,
    activeAssignment,
    assignments,
    sales,
    pendingDeliveriesCount,
  } = useSpgStore();

  const tabBaseId = useId();
  const [activeTab, setActiveTab] = useState<DashboardTab>("riwayat");
  const [sortOrder, setSortOrder] = useState<SortOrder>("terbaru");

  const todaySales = useMemo(() => {
    if (!activeAssignment) return [];
    const list = sales.filter(
      (sale) =>
        sale.periodId === activeAssignment.periodId &&
        sale.transactionDate === todayKey,
    );
    return [...list].sort((a, b) => {
      const diff =
        new Date(b.transactionAt).getTime() -
        new Date(a.transactionAt).getTime();
      return sortOrder === "terbaru" ? diff : -diff;
    });
  }, [activeAssignment, sales, todayKey, sortOrder]);

  const totalPcsToday = useMemo(
    () => todaySales.reduce((sum, sale) => sum + sale.totalQuantity, 0),
    [todaySales],
  );
  const totalRevenueToday = useMemo(
    () => todaySales.reduce((sum, sale) => sum + sale.totalAmount, 0),
    [todaySales],
  );

  const productsSoldToday = useMemo(() => {
    const map = new Map<
      string,
      {
        productId: string;
        productName: string;
        imageUrl: string | null;
        quantity: number;
        revenue: number;
      }
    >();
    for (const sale of todaySales) {
      for (const item of sale.items) {
        const current = map.get(item.productId);
        if (current) {
          current.quantity += item.quantity;
          current.revenue += item.subtotal;
        } else {
          map.set(item.productId, {
            productId: item.productId,
            productName: item.productName,
            imageUrl: item.imageUrl,
            quantity: item.quantity,
            revenue: item.subtotal,
          });
        }
      }
    }
    return [...map.values()].sort((a, b) => b.quantity - a.quantity);
  }, [todaySales]);

  const nextUpcoming = useMemo(
    () =>
      assignments.find(
        (item) => !item.isActiveNow && item.startsAt.slice(0, 10) > todayKey,
      ) ?? null,
    [assignments, todayKey],
  );

  return (
    <div className="space-y-6">
      {/* Banner pengingat bila ada pengiriman stok pending dari Owner */}
      {pendingDeliveriesCount > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-warning bg-surface-warm/70 px-4 py-3 text-ink"
        >
          <p className="inline-flex items-center gap-2 type-secondary font-bold">
            <Bell aria-hidden="true" className="size-4 shrink-0 text-primary" />
            Ada {pendingDeliveriesCount} pengiriman stok dari Owner menunggu
            konfirmasi Anda.
          </p>
          <Link
            href="/spg/notifikasi"
            className="hit-target inline-flex items-center rounded-control bg-primary px-3.5 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover"
          >
            Konfirmasi sekarang
          </Link>
        </div>
      )}

      {/* Header Event Aktif + 2 KPI Hari Ini */}
      <section
        aria-label="Ringkasan hari ini"
        className="grid gap-4 xl:grid-cols-[1.35fr_1fr_1fr]"
      >
        {activeAssignment ? (
          <div className="rounded-panel bg-primary p-5 text-cream">
            <h1 className="type-heading text-cream">{profile.fullName}</h1>
            <p className="mt-2 inline-flex items-center gap-2 type-body font-bold text-cream">
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full bg-warning"
              />
              <span>{activeAssignment.eventName}</span>
            </p>
            <p className="mt-1 type-secondary text-cream/85">
              {formatEventDateRangeShort(
                activeAssignment.startsAt,
                activeAssignment.endsAt,
              )}
            </p>
          </div>
        ) : (
          <div className="rounded-panel border border-ink/15 bg-surface-card p-5">
            <h1 className="type-heading text-ink">{profile.fullName}</h1>
            <p className="mt-1 type-secondary font-bold text-muted">
              Tidak ada event aktif hari ini
            </p>
            {nextUpcoming ? (
              <p className="mt-2 inline-flex items-center gap-1.5 type-meta text-muted">
                <CalendarDays aria-hidden="true" className="size-4 shrink-0" />
                Jadwal berikutnya: {nextUpcoming.eventName} (
                {formatEventDateRangeShort(
                  nextUpcoming.startsAt,
                  nextUpcoming.endsAt,
                )}
                )
              </p>
            ) : (
              <p className="mt-2 type-meta text-muted">
                Belum ditugaskan ke event mana pun.
              </p>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-4 xl:col-span-2">
          <div className="rounded-panel bg-primary p-5 text-cream">
            <p className="type-secondary text-cream/85">Jumlah Terjual</p>
            <p className="mt-2 text-3xl font-bold tabular-nums leading-tight text-cream">
              {totalPcsToday}{" "}
              <span className="text-base font-normal text-cream/85">pcs</span>
            </p>
            <p className="mt-1 type-meta text-cream/75">Hari ini</p>
          </div>

          <div className="rounded-panel bg-primary p-5 text-cream">
            <p className="type-secondary text-cream/85">Jumlah Pendapatan</p>
            <p className="mt-2 break-words text-2xl font-bold tabular-nums leading-tight text-cream md:text-3xl">
              {formatRupiah(totalRevenueToday)}
            </p>
            <p className="mt-1 type-meta text-cream/75">
              {todaySales.length} transaksi hari ini
            </p>
          </div>
        </div>
      </section>

      {/* Tabs Riwayat Transaksi & Produk Terjual */}
      <section
        aria-label="Detail penjualan hari ini"
        className="rounded-panel border border-ink/12 bg-surface-card p-4 md:p-6"
      >
        <div
          role="tablist"
          aria-label="Tampilan ringkasan penjualan"
          className="flex gap-6 border-b border-ink/12"
        >
          {(
            [
              { id: "riwayat", label: "Riwayat Transaksi" },
              { id: "produk", label: "Produk Terjual" },
            ] as const
          ).map((tab) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`${tabBaseId}-${tab.id}-tab`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`${tabBaseId}-${tab.id}-panel`}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "hit-target relative pb-2.5 type-label transition-colors duration-150",
                  isSelected
                    ? "text-ink"
                    : "text-muted hover:text-ink",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Panel 1: Riwayat Transaksi Hari Ini */}
        <div
          id={`${tabBaseId}-riwayat-panel`}
          role="tabpanel"
          aria-labelledby={`${tabBaseId}-riwayat-tab`}
          hidden={activeTab !== "riwayat"}
          className="mt-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="type-heading">Riwayat transaksi hari ini</h2>

            <div
              role="group"
              aria-label="Urutkan transaksi"
              className="flex items-center gap-2"
            >
              {(
                [
                  { id: "terlama", label: "Terlama" },
                  { id: "terbaru", label: "Terbaru" },
                ] as const
              ).map((opt) => {
                const active = sortOrder === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSortOrder(opt.id)}
                    className={cn(
                      "hit-target rounded-full px-4 type-secondary font-bold transition-colors duration-150",
                      active
                        ? "bg-warning text-ink"
                        : "bg-surface-subtle text-ink hover:bg-surface-warm",
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {todaySales.length === 0 ? (
            <div className="mt-4 flex flex-col items-center justify-center rounded-panel bg-primary px-6 py-10 text-center text-cream">
              <ReceiptText
                aria-hidden="true"
                className="size-9 text-cream/80"
              />
              <p className="mt-3 type-label text-cream">
                Belum ada transaksi hari ini
              </p>
              {activeAssignment && (
                <Link
                  href="/spg/penjualan"
                  className="hit-target mt-4 inline-flex items-center rounded-control bg-warning px-4 type-secondary font-bold text-ink transition-opacity duration-150 hover:opacity-90"
                >
                  Catat transaksi pertama
                </Link>
              )}
            </div>
          ) : (
            <div className="mt-4 overflow-hidden rounded-panel bg-primary text-cream">
              <ul className="divide-y divide-cream/20">
                {todaySales.map((sale) => {
                  const summaryText = sale.items
                    .map((item) => `${item.quantity} ${item.productName}`)
                    .join(", ");
                  return (
                    <li
                      key={sale.id}
                      className="flex items-start justify-between gap-4 px-5 py-4"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 type-label text-cream">
                          {summaryText}
                        </p>
                        <p className="mt-1 type-meta text-cream/80">
                          {formatWibDateTimeShort(sale.transactionAt)}
                          {sale.customerName ? ` · ${sale.customerName}` : ""}
                        </p>
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="type-label tabular-nums text-cream">
                          {formatRupiah(sale.totalAmount)}
                        </p>
                        <p className="mt-0.5 type-meta text-cream/80">
                          {PAYMENT_LABELS[sale.paymentMethod]}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="border-t border-cream/20 px-5 py-3 text-right">
                <Link
                  href="/spg/transaksi"
                  className="type-secondary font-bold text-cream underline underline-offset-4 hover:opacity-85"
                >
                  Lihat seluruh riwayat & detail transaksi
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Panel 2: Produk Terjual Hari Ini */}
        <div
          id={`${tabBaseId}-produk-panel`}
          role="tabpanel"
          aria-labelledby={`${tabBaseId}-produk-tab`}
          hidden={activeTab !== "produk"}
          className="mt-5"
        >
          <h2 className="type-heading">Produk terjual hari ini</h2>

          {productsSoldToday.length === 0 ? (
            <div className="mt-4 flex flex-col items-center justify-center rounded-panel border border-ink/12 bg-surface-app px-6 py-10 text-center">
              <PackageOpen aria-hidden="true" className="size-9 text-muted" />
              <p className="mt-3 type-secondary font-bold text-muted">
                Belum ada produk yang terjual hari ini
              </p>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-ink/10">
              {productsSoldToday.map((item) => (
                <li
                  key={item.productId}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <SafeImage
                      src={item.imageUrl}
                      alt=""
                      width={96}
                      height={96}
                      sizes="48px"
                      className="size-12 shrink-0 rounded-full border border-ink/12 object-cover"
                    />
                    <div className="min-w-0">
                      <p className="truncate type-label text-ink">
                        {item.productName}
                      </p>
                      <p className="type-meta tabular-nums text-muted">
                        {formatRupiah(item.revenue)}
                      </p>
                    </div>
                  </div>

                  <span className="shrink-0 rounded-full bg-surface-subtle px-3 py-1 type-label tabular-nums text-ink">
                    {item.quantity} pcs
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
