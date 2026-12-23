"use client";

import {
  ArrowRight,
  MessageSquareQuote,
  Package,
  PackageCheck,
  Star,
  TrendingUp,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { InfoPopover } from "@/components/ui/info-popover";
import { cn } from "@/lib/cn";
import {
  buildDetailHref,
  formatCompactRupiahId,
  formatDecimalId,
  formatIntegerId,
  formatPercentId,
  formatRupiahFull,
  formatSignedRupiah,
} from "../formatters";
import type {
  DashboardKpiGroups,
  DashboardPeriodFilter,
  DashboardPeriodMode,
} from "../types";
import { DASHBOARD_INFO_COPY } from "../types";

interface KpiOverviewRowProps {
  kpis: DashboardKpiGroups;
  filter: DashboardPeriodFilter;
}

function getComparisonPrefix(period: DashboardPeriodMode): string {
  if (period === "this_month") return "vs bulan lalu";
  if (period === "last_3_months") return "vs 3 bln lalu";
  if (period === "year") return "vs tahun lalu";
  if (period === "custom") return "vs periode lalu";
  return "";
}

function DeltaLine({
  period,
  deltaPct,
}: {
  period: DashboardPeriodMode;
  deltaPct: number | null;
}) {
  if (period === "all") {
    return <p className="mt-1 type-meta text-muted">Seluruh riwayat aktif</p>;
  }
  const prefix = getComparisonPrefix(period);
  if (deltaPct === null) {
    return (
      <p className="mt-1 type-meta text-muted tabular-nums">{prefix} –</p>
    );
  }
  const isPositive = deltaPct >= 0;
  return (
    <p
      className={cn(
        "mt-1 type-meta font-bold tabular-nums",
        isPositive ? "text-success" : "text-danger",
      )}
    >
      {prefix} {isPositive ? "↑" : "↓"} {formatPercentId(Math.abs(deltaPct))}
    </p>
  );
}

function MiniSparkBars({
  values,
  tone,
}: {
  values: number[];
  tone: "success" | "secondary";
}) {
  const max = Math.max(1, ...values);
  const colorClass = tone === "success" ? "bg-success" : "bg-secondary";
  return (
    <div
      aria-hidden="true"
      className="flex h-8 items-end gap-1 self-center shrink-0"
    >
      {values.slice(-4).map((val, idx) => {
        const pct = Math.max(22, Math.round((val / max) * 100));
        return (
          <span
            key={idx}
            style={{ height: `${pct}%` }}
            className={cn(
              "w-1.5 rounded-t-sm",
              colorClass,
              idx < values.slice(-4).length - 1 ? "opacity-55" : "opacity-100",
            )}
          />
        );
      })}
    </div>
  );
}

function MiniRatingRing({ rating }: { rating: number | null }) {
  const ratio = rating !== null ? Math.min(1, Math.max(0, rating / 5)) : 0;
  const radius = 14;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 36 36"
      className="size-9 shrink-0 -rotate-90"
    >
      <circle
        cx="18"
        cy="18"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        className="text-surface-subtle"
      />
      <circle
        cx="18"
        cy="18"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        strokeLinecap="round"
        className="text-secondary"
      />
    </svg>
  );
}

/**
 * Baris KPI Tetap: 2 Wadah Grup (Keuangan, Produk & Snackbox) + 1 Kartu Mandiri (Kepuasan).
 * Proporsi desktop 2fr : 2fr : 1fr, tanpa paragraf penjelasan di badan kartu.
 */
export function KpiOverviewRow({ kpis, filter }: KpiOverviewRowProps) {
  const { cashflow, operatingProfit } = kpis.finance;
  const { productVolume, snackboxVolume } = kpis.productAndSnackbox;
  const satisfaction = kpis.customerSatisfaction;

  const cashHref = buildDetailHref("/superadmin/keuangan/pemasukan", filter);
  const profitHref = buildDetailHref("/superadmin/keuangan/pengeluaran", filter);
  const productHref = buildDetailHref("/superadmin/produk", filter);
  const snackboxHref = buildDetailHref("/superadmin/snackbox", filter);
  const feedbackHref = buildDetailHref("/superadmin/testimoni", filter);

  const compPrefix = getComparisonPrefix(filter.period);
  const totalBar = Math.max(
    1,
    cashflow.expenseShareRatio.cogs +
      cashflow.expenseShareRatio.operating +
      cashflow.expenseShareRatio.pettyCash +
      cashflow.expenseShareRatio.netPositive,
  );

  return (
    <section
      aria-label="Ringkasan KPI Utama"
      className="grid grid-cols-1 gap-3.5 xl:grid-cols-5"
    >
      {/* GRUP 1: KEUANGAN (Arus Kas | Estimasi Laba Usaha) */}
      <div className="grid grid-cols-1 divide-y divide-ink/10 rounded-panel border border-ink/12 bg-surface-card sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:col-span-2">
        {/* Sub-kartu 1A: Arus Kas */}
        <article className="flex min-w-0 flex-col justify-between p-4">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center justify-between gap-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <Wallet
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-primary"
                />
                <h2
                  title="Arus Kas"
                  className="min-w-0 truncate type-meta font-bold leading-snug text-muted"
                >
                  Arus Kas
                </h2>
              </div>
              <InfoPopover
                title={DASHBOARD_INFO_COPY.kpiCashflow.title}
                description={DASHBOARD_INFO_COPY.kpiCashflow.description}
              />
            </div>

            <p
              className={cn(
                "mt-1.5 font-sans text-xl font-bold tracking-tight tabular-nums",
                cashflow.netCashflow >= 0 ? "text-success" : "text-danger",
              )}
            >
              <AnimatedNumber
                value={cashflow.netCashflow}
                format={formatSignedRupiah}
              />
            </p>

            <DeltaLine
              period={filter.period}
              deltaPct={cashflow.netCashflowDeltaPct}
            />

            <p className="mt-1.5 type-meta text-muted tabular-nums">
              Masuk {formatCompactRupiahId(cashflow.totalIncome)} · Keluar{" "}
              {formatCompactRupiahId(cashflow.totalExpense)}
            </p>

            {/* Strip komposisi arus kas ringkas */}
            <div
              aria-hidden="true"
              className="mt-2.5 flex h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle"
            >
              <span
                style={{
                  width: `${(cashflow.expenseShareRatio.cogs / totalBar) * 100}%`,
                }}
                className="bg-primary"
              />
              <span
                style={{
                  width: `${(cashflow.expenseShareRatio.operating / totalBar) * 100}%`,
                }}
                className="bg-secondary"
              />
              <span
                style={{
                  width: `${(cashflow.expenseShareRatio.pettyCash / totalBar) * 100}%`,
                }}
                className="bg-warning"
              />
              <span
                style={{
                  width: `${(cashflow.expenseShareRatio.netPositive / totalBar) * 100}%`,
                }}
                className="bg-success"
              />
            </div>
          </div>

          <Link
            href={cashHref}
            className="mt-3.5 inline-flex items-center justify-between border-t border-ink/10 pt-2.5 type-meta font-bold text-ink transition-colors duration-150 hover:text-primary"
          >
            <span>Lihat Detail</span>
            <ArrowRight aria-hidden="true" className="size-3.5 text-primary" />
          </Link>
        </article>

        {/* Sub-kartu 1B: Estimasi Laba Usaha */}
        <article className="flex min-w-0 flex-col justify-between p-4">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center justify-between gap-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <TrendingUp
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-success"
                />
                <h2
                  title="Estimasi Laba Usaha"
                  className="min-w-0 truncate type-meta font-bold leading-snug text-muted"
                >
                  Estimasi Laba Usaha
                </h2>
              </div>
              <InfoPopover
                title={DASHBOARD_INFO_COPY.kpiOperatingProfit.title}
                description={
                  DASHBOARD_INFO_COPY.kpiOperatingProfit.description
                }
              />
            </div>

            <div className="mt-1.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p
                  className={cn(
                    "font-sans text-xl font-bold tracking-tight tabular-nums",
                    operatingProfit.estimatedOperatingProfit >= 0
                      ? "text-ink"
                      : "text-danger",
                  )}
                >
                  <AnimatedNumber
                    value={operatingProfit.estimatedOperatingProfit}
                    format={formatRupiahFull}
                  />
                </p>

                <DeltaLine
                  period={filter.period}
                  deltaPct={operatingProfit.operatingProfitDeltaPct}
                />
              </div>

              <MiniSparkBars
                values={operatingProfit.miniBars}
                tone="success"
              />
            </div>

            <p className="mt-1.5 type-meta text-muted tabular-nums">
              Laba Kotor{" "}
              {formatCompactRupiahId(operatingProfit.estimatedGrossProfit)} (
              {formatPercentId(operatingProfit.grossMarginPct)})
            </p>
          </div>

          <Link
            href={profitHref}
            className="mt-3.5 inline-flex items-center justify-between border-t border-ink/10 pt-2.5 type-meta font-bold text-ink transition-colors duration-150 hover:text-primary"
          >
            <span>Lihat Detail</span>
            <ArrowRight aria-hidden="true" className="size-3.5 text-primary" />
          </Link>
        </article>
      </div>

      {/* GRUP 2: PRODUK & SNACKBOX (Produk Terjual | Paket Snackbox) */}
      <div className="grid grid-cols-1 divide-y divide-ink/10 rounded-panel border border-ink/12 bg-surface-card sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:col-span-2">
        {/* Sub-kartu 2A: Produk Terjual */}
        <article className="flex min-w-0 flex-col justify-between p-4">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center justify-between gap-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <Package
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-primary"
                />
                <h2
                  title="Produk Terjual"
                  className="min-w-0 truncate type-meta font-bold leading-snug text-muted"
                >
                  Produk Terjual
                </h2>
              </div>
              <InfoPopover
                title={DASHBOARD_INFO_COPY.kpiProductVolume.title}
                description={DASHBOARD_INFO_COPY.kpiProductVolume.description}
              />
            </div>

            <p className="mt-1.5 font-sans text-xl font-bold tracking-tight text-ink tabular-nums">
              <AnimatedNumber
                value={productVolume.totalRealUnits}
                format={formatIntegerId}
              />{" "}
              pcs
            </p>

            <DeltaLine
              period={filter.period}
              deltaPct={productVolume.deltaPct}
            />

            <p
              title={
                productVolume.topProduct
                  ? `#1 ${productVolume.topProduct.productName}`
                  : undefined
              }
              className="mt-1.5 truncate type-meta text-muted"
            >
              {productVolume.topProduct
                ? `#1 ${productVolume.topProduct.productName}`
                : "–"}
            </p>
          </div>

          <Link
            href={productHref}
            className="mt-3.5 inline-flex items-center justify-between border-t border-ink/10 pt-2.5 type-meta font-bold text-ink transition-colors duration-150 hover:text-primary"
          >
            <span>Lihat Detail</span>
            <ArrowRight aria-hidden="true" className="size-3.5 text-primary" />
          </Link>
        </article>

        {/* Sub-kartu 2B: Paket Snackbox */}
        <article className="flex min-w-0 flex-col justify-between p-4">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center justify-between gap-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <PackageCheck
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-secondary"
                />
                <h2
                  title="Paket Snackbox"
                  className="min-w-0 truncate type-meta font-bold leading-snug text-muted"
                >
                  Paket Snackbox
                </h2>
              </div>
              <InfoPopover
                title={DASHBOARD_INFO_COPY.kpiSnackboxVolume.title}
                description={
                  DASHBOARD_INFO_COPY.kpiSnackboxVolume.description
                }
              />
            </div>

            <div className="mt-1.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-sans text-xl font-bold tracking-tight text-ink tabular-nums">
                  <AnimatedNumber
                    value={snackboxVolume.totalPackagesSold}
                    format={formatIntegerId}
                  />{" "}
                  paket
                </p>

                <DeltaLine
                  period={filter.period}
                  deltaPct={snackboxVolume.deltaPct}
                />
              </div>

              <MiniSparkBars
                values={snackboxVolume.miniBars}
                tone="secondary"
              />
            </div>

            <p
              title={
                snackboxVolume.topSnackbox
                  ? `#1 ${snackboxVolume.topSnackbox.snackboxName}`
                  : undefined
              }
              className="mt-1.5 truncate type-meta text-muted"
            >
              {snackboxVolume.topSnackbox
                ? `#1 ${snackboxVolume.topSnackbox.snackboxName}`
                : "–"}
            </p>
          </div>

          <Link
            href={snackboxHref}
            className="mt-3.5 inline-flex items-center justify-between border-t border-ink/10 pt-2.5 type-meta font-bold text-ink transition-colors duration-150 hover:text-primary"
          >
            <span>Lihat Detail</span>
            <ArrowRight aria-hidden="true" className="size-3.5 text-primary" />
          </Link>
        </article>
      </div>

      {/* KARTU 3 MANDIRI: KEPUASAN PELANGGAN */}
      <article className="flex min-w-0 flex-col justify-between rounded-panel border border-ink/12 bg-surface-card p-4 xl:col-span-1">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center justify-between gap-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <MessageSquareQuote
                aria-hidden="true"
                className="size-3.5 shrink-0 text-warning"
              />
              <h2
                title="Kepuasan Pelanggan"
                className="min-w-0 truncate type-meta font-bold leading-snug text-muted"
              >
                Kepuasan Pelanggan
              </h2>
            </div>
            <InfoPopover
              align="right"
              title={DASHBOARD_INFO_COPY.kpiSatisfaction.title}
              description={DASHBOARD_INFO_COPY.kpiSatisfaction.description}
            />
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="inline-flex items-center gap-1.5 font-sans text-xl font-bold tracking-tight text-ink tabular-nums">
                {satisfaction.averageRating !== null ? (
                  <>
                    <span>
                      <AnimatedNumber
                        value={satisfaction.averageRating}
                        format={(v) => formatDecimalId(v, 1)}
                      />{" "}
                      / 5,0
                    </span>
                    <Star
                      aria-hidden="true"
                      className="size-4 fill-ink text-ink"
                    />
                  </>
                ) : (
                  <span>–</span>
                )}
              </p>

              {filter.period === "all" ? (
                <p className="mt-1 type-meta text-muted">Seluruh ulasan aktif</p>
              ) : satisfaction.deltaPoints === null ? (
                <p className="mt-1 type-meta text-muted tabular-nums">
                  {compPrefix} –
                </p>
              ) : (
                <p
                  className={cn(
                    "mt-1 type-meta font-bold tabular-nums",
                    satisfaction.deltaPoints >= 0 ? "text-success" : "text-danger",
                  )}
                >
                  {compPrefix}{" "}
                  {satisfaction.deltaPoints >= 0 ? "+" : ""}
                  {formatDecimalId(satisfaction.deltaPoints)} poin
                </p>
              )}
            </div>

            <MiniRatingRing rating={satisfaction.averageRating} />
          </div>

          <p
            className={cn(
              "mt-1.5 type-meta tabular-nums",
              satisfaction.lowRatingCount > 0
                ? "font-bold text-danger"
                : "text-muted",
            )}
          >
            {satisfaction.totalReviews > 0
              ? satisfaction.lowRatingCount > 0
                ? `${formatIntegerId(satisfaction.totalReviews)} ulasan · ${satisfaction.lowRatingCount} perlu perhatian`
                : `${formatIntegerId(satisfaction.totalReviews)} ulasan aktif`
              : "Belum ada ulasan"}
          </p>
        </div>

        <Link
          href={feedbackHref}
          className="mt-3.5 inline-flex items-center justify-between border-t border-ink/10 pt-2.5 type-meta font-bold text-ink transition-colors duration-150 hover:text-primary"
        >
          <span>Lihat Detail</span>
          <ArrowRight aria-hidden="true" className="size-3.5 text-primary" />
        </Link>
      </article>
    </section>
  );
}
