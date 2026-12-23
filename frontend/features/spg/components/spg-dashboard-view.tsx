"use client";

import {
  ArrowRight,
  Bell,
  CalendarDays,
  PackageOpen,
  ReceiptText,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { ClientPaginationBar } from "@/components/ui/pagination-bar";
import { SafeImage } from "@/components/ui/safe-image";
import { Tabs, type TabItem } from "@/components/ui/tabs";
import { cn } from "@/lib/cn";
import { formatRupiah } from "@/lib/format";
import { useSpgStore } from "../context/spg-store";
import {
  PAYMENT_LABELS,
  formatEventDateRangeShort,
  formatWibDateTimeShort,
} from "../lib/format-spg";

type SortOrder = "terbaru" | "terlama";

const DASHBOARD_SALES_PAGE_SIZE = 8;
const DASHBOARD_SOLD_PAGE_SIZE = 10;

export function SpgDashboardView() {
  const {
    todayKey,
    profile,
    activeAssignment,
    assignments,
    sales,
    pendingDeliveriesCount,
  } = useSpgStore();

  const [sortOrder, setSortOrder] = useState<SortOrder>("terbaru");
  const [salesPage, setSalesPage] = useState(1);
  const [soldPage, setSoldPage] = useState(1);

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

  const safeSalesPage = Math.min(
    salesPage,
    Math.max(1, Math.ceil(todaySales.length / DASHBOARD_SALES_PAGE_SIZE)),
  );
  const paginatedTodaySales = useMemo(
    () =>
      todaySales.slice(
        (safeSalesPage - 1) * DASHBOARD_SALES_PAGE_SIZE,
        safeSalesPage * DASHBOARD_SALES_PAGE_SIZE,
      ),
    [todaySales, safeSalesPage],
  );

  const safeSoldPage = Math.min(
    soldPage,
    Math.max(1, Math.ceil(productsSoldToday.length / DASHBOARD_SOLD_PAGE_SIZE)),
  );
  const paginatedSoldProducts = useMemo(
    () =>
      productsSoldToday.slice(
        (safeSoldPage - 1) * DASHBOARD_SOLD_PAGE_SIZE,
        safeSoldPage * DASHBOARD_SOLD_PAGE_SIZE,
      ),
    [productsSoldToday, safeSoldPage],
  );

  const dashboardTabs: TabItem[] = [
    {
      id: "riwayat",
      label: "Riwayat Transaksi",
      content: (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="type-heading text-ink">Riwayat transaksi hari ini</h2>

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
                    onClick={() => {
                      setSortOrder(opt.id);
                      setSalesPage(1);
                    }}
                    className={cn(
                      "hit-target rounded-full px-4 type-secondary font-bold transition-colors duration-150",
                      active
                        ? "bg-primary text-cream"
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
            <div className="mt-4">
              <EmptyState
                icon={<ReceiptText aria-hidden="true" className="size-8" />}
                title="Belum ada transaksi hari ini"
                message="Setiap penjualan yang Anda catat lewat POS akan langsung tampil di sini."
                action={
                  activeAssignment ? (
                    <Link
                      href="/spg/penjualan"
                      className="hit-target inline-flex items-center rounded-control bg-primary px-4 type-label text-cream transition-colors duration-150 hover:bg-primary-hover"
                    >
                      Catat transaksi pertama
                    </Link>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="overflow-hidden rounded-panel border border-ink/12 bg-surface-card">
                <ul className="divide-y divide-ink/12">
                  {paginatedTodaySales.map((sale) => {
                  const summaryText = sale.items
                    .map((item) => `${item.quantity} ${item.productName}`)
                    .join(", ");
                  return (
                    <li
                      key={sale.id}
                      className="flex items-start justify-between gap-4 px-4 py-3.5 md:px-5"
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          title={summaryText}
                          className="line-clamp-2 type-label text-ink"
                        >
                          {summaryText}
                        </p>
                        <p className="mt-1 type-meta text-muted">
                          {formatWibDateTimeShort(sale.transactionAt)}
                          {sale.customerName ? ` · ${sale.customerName}` : ""}
                        </p>
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="type-label tabular-nums text-primary">
                          {formatRupiah(sale.totalAmount)}
                        </p>
                        <span className="mt-1 inline-block rounded-full bg-surface-subtle px-2.5 py-0.5 type-meta font-bold text-ink">
                          {PAYMENT_LABELS[sale.paymentMethod]}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="flex justify-end border-t border-ink/12 bg-surface-card px-4 py-2.5 md:px-5">
                <Link
                  href="/spg/transaksi"
                  className="hit-target inline-flex items-center gap-1.5 rounded-control px-3 type-secondary font-bold text-primary transition-colors duration-150 hover:bg-surface-subtle hover:text-primary-hover"
                >
                  Lihat seluruh riwayat & detail transaksi
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
              </div>
              </div>

              <ClientPaginationBar
                ariaLabel="Navigasi halaman transaksi hari ini"
                currentPage={safeSalesPage}
                totalItems={todaySales.length}
                pageSize={DASHBOARD_SALES_PAGE_SIZE}
                itemLabel="transaksi"
                onPageChange={setSalesPage}
              />
            </div>
          )}
        </div>
      ),
    },
    {
      id: "produk",
      label: "Produk Terjual",
      content: (
        <div>
          <h2 className="type-heading text-ink">Produk terjual hari ini</h2>

          {productsSoldToday.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                icon={<PackageOpen aria-hidden="true" className="size-8" />}
                title="Belum ada produk terjual hari ini"
                message="Rekap jumlah produk yang laku di booth hari ini akan dihitung otomatis."
              />
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <ul className="divide-y divide-ink/12">
                {paginatedSoldProducts.map((item) => (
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
                      <p
                        title={item.productName}
                        className="truncate type-label text-ink"
                      >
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

              <ClientPaginationBar
                ariaLabel="Navigasi halaman produk terjual hari ini"
                currentPage={safeSoldPage}
                totalItems={productsSoldToday.length}
                pageSize={DASHBOARD_SOLD_PAGE_SIZE}
                itemLabel="produk"
                onPageChange={setSoldPage}
              />
            </div>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Banner pengingat bila ada pengiriman stok pending dari Owner */}
      {pendingDeliveriesCount > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-warning bg-surface-warm px-4 py-3 text-ink"
        >
          <p className="inline-flex items-center gap-2 type-secondary font-bold text-ink">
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

      {/* Header Event Aktif (Jangkar Maroon) + 2 KPI Hari Ini (Calm Surface B) */}
      <section
        aria-label="Ringkasan hari ini"
        className="grid gap-4 xl:grid-cols-[1.35fr_1fr_1fr]"
      >
        {activeAssignment ? (
          <div className="rounded-panel bg-primary p-5 text-cream">
            <p className="type-meta text-cream/80">Bertugas hari ini</p>
            <h1 className="mt-0.5 type-heading text-cream">
              {profile.fullName}
            </h1>
            <p className="mt-2 inline-flex items-center gap-2 type-label text-cream">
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
          <div className="rounded-panel border border-ink/12 bg-surface-card p-5">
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
          <div className="rounded-panel border border-ink/12 bg-surface-card p-5">
            <p className="type-secondary text-muted">Jumlah Terjual</p>
            <p className="mt-2 text-3xl font-bold tabular-nums leading-tight text-ink">
              <AnimatedNumber
                value={totalPcsToday}
                format={(v) => Math.round(v).toLocaleString("id-ID")}
              />{" "}
              <span className="text-base font-normal text-muted">pcs</span>
            </p>
            <p className="mt-1 type-meta text-muted">Hari ini</p>
          </div>

          <div className="rounded-panel border border-ink/12 bg-surface-card p-5">
            <p className="type-secondary text-muted">Jumlah Pendapatan</p>
            <p className="mt-2 break-words text-2xl font-bold tabular-nums leading-tight text-primary md:text-3xl">
              <AnimatedNumber
                value={totalRevenueToday}
                format={(v) => formatRupiah(Math.round(v))}
              />
            </p>
            <p className="mt-1 type-meta text-muted">
              {todaySales.length} transaksi hari ini
            </p>
          </div>
        </div>
      </section>

      {/* Tabs Riwayat Transaksi & Produk Terjual (komponen bersama) */}
      <section
        aria-label="Detail penjualan hari ini"
        className="rounded-panel border border-ink/12 bg-surface-card p-4 md:p-6"
      >
        <Tabs
          label="Tampilan ringkasan penjualan"
          tabs={dashboardTabs}
          defaultTabId="riwayat"
          variant="underline"
        />
      </section>
    </div>
  );
}
