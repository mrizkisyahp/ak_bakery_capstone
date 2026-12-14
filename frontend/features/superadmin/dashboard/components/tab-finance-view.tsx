"use client";

import type { EChartsCoreOption } from "echarts/core";
import {
  ArrowRight,
  BarChart3,
  PieChart,
  Receipt,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { EChartsBox, type EChartsClickEvent } from "@/components/ui/echarts-box";
import { InfoPopover } from "@/components/ui/info-popover";
import { RubberBandContainer } from "@/components/ui/rubber-band";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { cn } from "@/lib/cn";
import { env } from "@/lib/env";
import {
  fetchFinanceExpenseDrilldown,
  fetchFinanceIncomeDrilldown,
} from "../api";
import {
  buildDetailHref,
  DASHBOARD_CHART_COLORS,
  formatCompactRupiahAxis,
  formatCompactRupiahId,
  formatDateShortId,
  formatPercentId,
  formatRupiahFull,
  formatSignedRupiah,
} from "../formatters";
import {
  getMockFinanceExpenseDrilldown,
  getMockFinanceIncomeDrilldown,
} from "../mock-engine";
import type {
  ChannelKind,
  DashboardOverviewData,
  DashboardPeriodFilter,
  ExpenseScopeType,
  ExpenseTreatment,
  FinanceExpenseDrilldown,
  FinanceIncomeDrilldown,
  TrendGranularity,
} from "../types";
import {
  DASHBOARD_INFO_COPY,
  EXPENSE_SCOPE_LABELS,
  EXPENSE_TREATMENT_LABELS,
  PAYMENT_METHOD_LABELS,
} from "../types";

interface TabFinanceViewProps {
  overview: DashboardOverviewData;
  filter: DashboardPeriodFilter;
  granularity: TrendGranularity;
  todayKey: string;
  onGranularityChange: (next: TrendGranularity) => void;
}

const SLICE_PALETTE = [
  DASHBOARD_CHART_COLORS.primary,
  DASHBOARD_CHART_COLORS.secondary,
  DASHBOARD_CHART_COLORS.warning,
  DASHBOARD_CHART_COLORS.success,
  DASHBOARD_CHART_COLORS.slate,
] as const;

const TREATMENT_COLOR: Record<ExpenseTreatment, string> = {
  COGS_PURCHASE: DASHBOARD_CHART_COLORS.primary,
  OPERATING_EXPENSE: DASHBOARD_CHART_COLORS.secondary,
  OWNER_DRAW_OR_PETTY_CASH: DASHBOARD_CHART_COLORS.warning,
  UNCLASSIFIED: DASHBOARD_CHART_COLORS.neutralBar,
};

const SCOPE_BAR_COLORS = [
  "bg-primary",
  "bg-secondary",
  "bg-warning",
  "bg-success",
  "bg-muted",
] as const;

export function TabFinanceView({
  overview,
  filter,
  granularity,
  todayKey,
  onGranularityChange,
}: TabFinanceViewProps) {
  const [trendView, setTrendView] = useState<"line" | "bar">("line");
  const [selectedChannelKind, setSelectedChannelKind] =
    useState<ChannelKind>("CONSIGNMENT");
  const [selectedExpCatId, setSelectedExpCatId] = useState<string>("ALL");
  const [selectedExpScope, setSelectedExpScope] =
    useState<ExpenseScopeType>("ALL");

  const incomeDetailHref = buildDetailHref(
    "/superadmin/keuangan/pemasukan",
    filter,
  );
  const expenseDetailHref = buildDetailHref(
    "/superadmin/keuangan/pengeluaran",
    filter,
  );

  // Drill-Down #1A & #1B (mewarisi Filter Periode Global, live API / mock fallback)
  const [incomeDrilldown, setIncomeDrilldown] =
    useState<FinanceIncomeDrilldown>(() =>
      env.dataSource === "mock"
        ? getMockFinanceIncomeDrilldown(filter, "CONSIGNMENT", todayKey)
        : { section: "income", channelKind: "CONSIGNMENT", items: [] },
    );
  const [expenseDrilldown, setExpenseDrilldown] =
    useState<FinanceExpenseDrilldown>(() =>
      env.dataSource === "mock"
        ? getMockFinanceExpenseDrilldown(filter, "ALL", "ALL", todayKey)
        : {
            section: "expense",
            scopeBreakdown: [],
            paymentSummary: [],
            topTransactions: [],
          },
    );

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetchFinanceIncomeDrilldown(
          filter,
          selectedChannelKind,
          todayKey,
        );
        if (!cancelled) setIncomeDrilldown(res);
      } catch {
        if (!cancelled) {
          setIncomeDrilldown({
            section: "income",
            channelKind: selectedChannelKind,
            items: [],
          });
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [filter, selectedChannelKind, todayKey]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetchFinanceExpenseDrilldown(
          filter,
          selectedExpCatId,
          selectedExpScope,
          todayKey,
        );
        if (!cancelled) setExpenseDrilldown(res);
      } catch {
        if (!cancelled) {
          setExpenseDrilldown({
            section: "expense",
            scopeBreakdown: [],
            paymentSummary: [],
            topTransactions: [],
          });
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [filter, selectedExpCatId, selectedExpScope, todayKey]);

  // Chart #1: Tren Pemasukan vs Pengeluaran (Line / Bar)
  const trendOption = useMemo<EChartsCoreOption>(() => {
    const series = overview.incomeExpenseTrend.series;
    const labels = series.map((s) => s.label);
    const incomeVals = series.map((s) => s.income);
    const expenseVals = series.map((s) => s.expense);

    return {
      tooltip: {
        trigger: "axis",
        backgroundColor: DASHBOARD_CHART_COLORS.tooltipBg,
        borderColor: DASHBOARD_CHART_COLORS.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: DASHBOARD_CHART_COLORS.ink, fontSize: 12 },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          const idx =
            typeof list[0]?.dataIndex === "number" ? list[0].dataIndex : -1;
          const pt = series[idx];
          if (!pt) return "";
          const diffColor =
            pt.netCashflow >= 0
              ? DASHBOARD_CHART_COLORS.success
              : DASHBOARD_CHART_COLORS.danger;
          return [
            `<div style="font-weight:700;margin-bottom:4px">${pt.label}</div>`,
            `<div style="color:${DASHBOARD_CHART_COLORS.primary};font-weight:700">● Masuk: ${formatRupiahFull(pt.income)}</div>`,
            `<div style="color:${DASHBOARD_CHART_COLORS.secondary};font-weight:700">● Keluar: ${formatRupiahFull(pt.expense)}</div>`,
            `<div style="color:${diffColor};font-weight:700;margin-top:3px;border-top:1px solid rgba(31,28,24,0.1);padding-top:3px">Selisih: ${formatSignedRupiah(pt.netCashflow)}</div>`,
          ].join("");
        },
      },
      grid: { left: 52, right: 16, top: 18, bottom: 28 },
      xAxis: {
        type: "category",
        data: labels,
        boundaryGap: trendView === "bar",
        axisLine: { lineStyle: { color: DASHBOARD_CHART_COLORS.gridLine } },
        axisTick: { show: false },
        axisLabel: { color: DASHBOARD_CHART_COLORS.muted, fontSize: 11 },
      },
      yAxis: {
        type: "value",
        splitNumber: 4,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: {
          lineStyle: {
            color: DASHBOARD_CHART_COLORS.gridLine,
            type: "dashed",
          },
        },
        axisLabel: {
          color: DASHBOARD_CHART_COLORS.muted,
          fontSize: 11,
          formatter: (val: number) => formatCompactRupiahAxis(val),
        },
      },
      series: [
        {
          name: "Pemasukan",
          type: trendView,
          smooth: trendView === "line" ? 0.25 : false,
          symbol: "circle",
          symbolSize: 6,
          barMaxWidth: 22,
          itemStyle: {
            color: DASHBOARD_CHART_COLORS.primary,
            borderRadius: trendView === "bar" ? [4, 4, 0, 0] : 0,
          },
          lineStyle: { width: 2.5, color: DASHBOARD_CHART_COLORS.primary },
          areaStyle:
            trendView === "line"
              ? { color: "rgba(154, 29, 34, 0.08)" }
              : undefined,
          data: incomeVals,
        },
        {
          name: "Pengeluaran Total",
          type: trendView,
          smooth: trendView === "line" ? 0.25 : false,
          symbol: "circle",
          symbolSize: 6,
          barMaxWidth: 22,
          itemStyle: {
            color: DASHBOARD_CHART_COLORS.secondary,
            borderRadius: trendView === "bar" ? [4, 4, 0, 0] : 0,
          },
          lineStyle: { width: 2.5, color: DASHBOARD_CHART_COLORS.secondary },
          data: expenseVals,
        },
      ],
    };
  }, [overview.incomeExpenseTrend.series, trendView]);

  // Chart #2: Donut Porsi Omzet per Kanal (Top 4 + Lainnya)
  const channelDonutOption = useMemo<EChartsCoreOption>(() => {
    const slices = overview.channelRevenueShare.slices;
    return {
      tooltip: {
        trigger: "item",
        backgroundColor: DASHBOARD_CHART_COLORS.tooltipBg,
        borderColor: DASHBOARD_CHART_COLORS.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: DASHBOARD_CHART_COLORS.ink, fontSize: 12 },
        formatter: (params: unknown) => {
          const rec = params as { dataIndex?: number };
          const s =
            typeof rec.dataIndex === "number" ? slices[rec.dataIndex] : null;
          if (!s) return "";
          return [
            `<div style="font-weight:700;margin-bottom:4px">${s.label} (${formatPercentId(s.sharePct)})</div>`,
            `<div>Omzet: <strong>${formatRupiahFull(s.revenue)}</strong></div>`,
            `<div>Est. Laba Kotor: <strong>${formatRupiahFull(s.grossProfit)}</strong> (${formatPercentId(s.grossMarginPct)})</div>`,
            `<div>Transaksi Aktif: <strong>${s.txCount} transaksi</strong></div>`,
          ].join("");
        },
      },
      series: [
        {
          name: "Porsi Omzet",
          type: "pie",
          radius: ["56%", "86%"],
          center: ["50%", "50%"],
          avoidLabelOverlap: false,
          itemStyle: {
            borderColor: "#ffffff",
            borderWidth: 2,
          },
          label: { show: false },
          emphasis: { scale: true, scaleSize: 4 },
          data: slices.map((s, idx) => ({
            value: s.revenue,
            name: s.label,
            itemStyle: {
              color: s.isOthers
                ? DASHBOARD_CHART_COLORS.slate
                : SLICE_PALETTE[idx % SLICE_PALETTE.length],
            },
          })),
        },
      ],
    };
  }, [overview.channelRevenueShare.slices]);

  function handleDonutClick(params: EChartsClickEvent) {
    if (typeof params.dataIndex !== "number") return;
    const slice = overview.channelRevenueShare.slices[params.dataIndex];
    if (!slice || slice.isOthers || !slice.channelKind) return;
    setSelectedChannelKind(slice.channelKind);
  }

  const maxIncomeDrill = Math.max(
    1,
    ...incomeDrilldown.items.map((item) => item.revenue),
  );
  const maxExpenseCat = Math.max(
    1,
    ...overview.topExpenseCategories.items.map((item) => item.amount),
  );

  return (
    <div className="space-y-5">
      {/* CHART #1: TREN PEMASUKAN VS PENGELUARAN (Full Width) */}
      <section className="rounded-panel border border-ink/12 bg-surface-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp
                aria-hidden="true"
                className="size-4 shrink-0 text-primary"
              />
              <h2 className="type-heading text-ink">
                Tren Pemasukan vs Pengeluaran
              </h2>
              <InfoPopover
                title={DASHBOARD_INFO_COPY.chartTrend.title}
                description={DASHBOARD_INFO_COPY.chartTrend.description}
              />
            </div>
            <p className="mt-0.5 type-meta text-muted">
              Perbandingan uang masuk dari penjualan dan total uang keluar.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <SegmentedControl
              ariaLabel="Mode tampilan grafik tren"
              tone="accent"
              value={trendView}
              onChange={setTrendView}
              options={[
                {
                  value: "line",
                  label: "Line Chart",
                  icon: <TrendingUp className="size-3.5" />,
                },
                {
                  value: "bar",
                  label: "Bar Chart",
                  icon: <BarChart3 className="size-3.5" />,
                },
              ]}
            />
            <SegmentedControl
              ariaLabel="Rentang bucket tren"
              tone="neutral"
              value={granularity}
              onChange={onGranularityChange}
              options={[
                { value: "day", label: "Per Hari" },
                { value: "week", label: "Per Pekan" },
                { value: "month", label: "Per Bulan" },
              ]}
            />
          </div>
        </div>

        {/* Legend ringkas inline */}
        <div className="mt-3 flex flex-wrap items-center gap-4 type-meta font-bold tabular-nums">
          <span className="inline-flex items-center gap-1.5 text-primary">
            <span className="size-2.5 rounded-full bg-primary" aria-hidden="true" />
            Pemasukan ({formatCompactRupiahId(overview.incomeExpenseTrend.totalIncome)})
          </span>
          <span className="inline-flex items-center gap-1.5 text-secondary">
            <span className="size-2.5 rounded-full bg-secondary" aria-hidden="true" />
            Pengeluaran Total (
            {formatCompactRupiahId(overview.incomeExpenseTrend.totalExpense)})
          </span>
        </div>

        {overview.incomeExpenseTrend.series.length === 0 ? (
          <p className="py-12 text-center type-secondary text-muted">
            Belum ada transaksi tercatat pada periode ini.
          </p>
        ) : (
          <div className="mt-2">
            <EChartsBox
              option={trendOption}
              ariaLabel="Grafik tren pemasukan dibandingkan total pengeluaran"
              heightClass="h-64 sm:h-72"
            />
          </div>
        )}
      </section>

      {/* GRUP PEMASUKAN: CHART #2 + DRILL-DOWN #1A */}
      <section className="rounded-panel border border-ink/12 bg-surface-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink/10 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <PieChart
                aria-hidden="true"
                className="size-4 shrink-0 text-primary"
              />
              <h2 className="type-heading text-ink">
                Pemasukan & Komposisi Kanal
              </h2>
              <InfoPopover
                title={DASHBOARD_INFO_COPY.groupIncomeChannel.title}
                description={DASHBOARD_INFO_COPY.groupIncomeChannel.description}
              />
            </div>
            <p className="mt-0.5 type-meta text-muted">
              Kontribusi omzet per kanal utama beserta rincian performa sub-kanal dan lokasi.
            </p>
          </div>

          <Link
            href={incomeDetailHref}
            className="inline-flex items-center gap-1.5 type-meta font-bold text-primary transition-colors duration-150 hover:text-primary-hover"
          >
            <span>Lihat Detail Pemasukan</span>
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-2 lg:divide-x lg:divide-ink/10">
          {/* Sisi Kiri: Chart #2 Donut */}
          <div className="min-w-0">
            <h3 className="type-secondary font-bold text-ink">
              Porsi Omzet per Kanal (%)
            </h3>

            {overview.channelRevenueShare.slices.length === 0 ? (
              <p className="py-10 text-center type-secondary text-muted">
                Belum ada pemasukan tercatat pada periode ini.
              </p>
            ) : (
              <div className="mt-3 flex flex-col items-center gap-5 sm:flex-row">
                <div className="relative size-44 shrink-0">
                  <EChartsBox
                    option={channelDonutOption}
                    ariaLabel="Donut chart porsi omzet per kanal"
                    heightClass="h-44"
                    onChartClick={handleDonutClick}
                  />
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-sans text-sm font-bold text-ink tabular-nums">
                      {formatCompactRupiahId(
                        overview.channelRevenueShare.totalRevenue,
                      )}
                    </span>
                    <span className="type-meta text-muted">Total Omzet</span>
                  </div>
                </div>

                <ul className="w-full flex-1 space-y-2">
                  {overview.channelRevenueShare.slices.map((slice, idx) => {
                    const color = slice.isOthers
                      ? DASHBOARD_CHART_COLORS.slate
                      : SLICE_PALETTE[idx % SLICE_PALETTE.length];
                    const isSynced =
                      !slice.isOthers &&
                      slice.channelKind === selectedChannelKind;
                    return (
                      <li key={slice.channelKey}>
                        <button
                          type="button"
                          disabled={slice.isOthers || !slice.channelKind}
                          onClick={() => {
                            if (slice.channelKind) {
                              setSelectedChannelKind(slice.channelKind);
                            }
                          }}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded-control px-2 py-1.5 text-left type-meta transition-colors duration-150",
                            slice.isOthers
                              ? "cursor-default"
                              : isSynced
                                ? "bg-surface-warm font-bold text-ink"
                                : "hover:bg-surface-subtle",
                          )}
                        >
                          <span className="inline-flex min-w-0 items-center gap-2">
                            <span
                              style={{ backgroundColor: color }}
                              className="size-2.5 shrink-0 rounded-full"
                              aria-hidden="true"
                            />
                            <span className="truncate font-bold text-ink">
                              {slice.label}
                            </span>
                          </span>
                          <span className="shrink-0 text-muted tabular-nums">
                            {formatCompactRupiahId(slice.revenue)} ·{" "}
                            <strong className="text-ink">
                              {formatPercentId(slice.sharePct, 0)}
                            </strong>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>

          {/* Sisi Kanan: Drill-Down #1A */}
          <div className="min-w-0 lg:pl-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="type-secondary font-bold text-ink">
                Rincian Pemasukan per Sub-Kanal
              </h3>

              <label className="inline-flex items-center gap-1.5">
                <span className="sr-only">Pilih kanal pemasukan</span>
                <select
                  value={selectedChannelKind}
                  onChange={(e) =>
                    setSelectedChannelKind(e.target.value as ChannelKind)
                  }
                  className="h-9 rounded-control border border-ink/20 bg-surface-card px-2.5 type-meta font-bold text-ink"
                >
                  <option value="CONSIGNMENT">Kanal: Konsinyasi</option>
                  <option value="EVENT">Kanal: Event / Bazar</option>
                  <option value="ONLINE">Kanal: Online</option>
                  <option value="DIRECT">Kanal: Direct / WA & B2B</option>
                </select>
              </label>
            </div>

            {incomeDrilldown.items.length === 0 ? (
              <p className="py-10 text-center type-secondary text-muted">
                Belum ada penjualan pada kanal ini di periode terpilih.
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {incomeDrilldown.items.map((item, idx) => {
                  const pct = Math.max(
                    8,
                    Math.round((item.revenue / maxIncomeDrill) * 100),
                  );
                  const barTone =
                    idx === 0
                      ? "bg-primary"
                      : idx <= 2
                        ? "bg-secondary"
                        : "bg-muted";
                  return (
                    <li
                      key={`${item.label}-${item.sublabel}`}
                      className="space-y-1"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2 type-meta">
                        <span className="font-bold text-ink">
                          {item.label}
                          {item.sublabel && (
                            <span className="ml-1.5 font-normal text-muted">
                              · {item.sublabel}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 font-bold text-ink tabular-nums">
                          {formatCompactRupiahId(item.revenue)}{" "}
                          <span className="font-normal text-muted">
                            · Margin {formatPercentId(item.grossMarginPct)}
                          </span>
                        </span>
                      </div>

                      <div className="h-3 w-full overflow-hidden rounded-full bg-surface-subtle">
                        <div
                          style={{ width: `${pct}%` }}
                          className={cn("h-full rounded-full", barTone)}
                        />
                      </div>

                      {item.avgDailyRevenue !== null && item.activeDays !== null && (
                        <p className="type-meta text-muted tabular-nums">
                          Rata-rata {formatCompactRupiahId(item.avgDailyRevenue)}
                          /hari ({item.activeDays} hari aktif)
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* GRUP PENGELUARAN: CHART #3 + DRILL-DOWN #1B */}
      <section className="rounded-panel border border-ink/12 bg-surface-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink/10 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <Receipt
                aria-hidden="true"
                className="size-4 shrink-0 text-secondary"
              />
              <h2 className="type-heading text-ink">
                Pengeluaran & Lingkup Biaya
              </h2>
              <InfoPopover
                title={DASHBOARD_INFO_COPY.groupExpenseScope.title}
                description={DASHBOARD_INFO_COPY.groupExpenseScope.description}
              />
            </div>
            <p className="mt-0.5 type-meta text-muted">
              Lima pos pengeluaran terbesar beserta alokasi lingkup biaya dan transaksi utamanya.
            </p>
          </div>

          <Link
            href={expenseDetailHref}
            className="inline-flex items-center gap-1.5 type-meta font-bold text-primary transition-colors duration-150 hover:text-primary-hover"
          >
            <span>Lihat Detail Pengeluaran</span>
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-2 lg:divide-x lg:divide-ink/10">
          {/* Sisi Kiri: Chart #3 Top 5 Kategori Pengeluaran */}
          <div className="min-w-0">
            <h3 className="type-secondary font-bold text-ink">
              Top 5 Kategori Pengeluaran Terbesar
            </h3>

            {/* Legend klasifikasi akuntansi */}
            <div className="mt-2 flex flex-wrap items-center gap-3 type-meta text-muted">
              {(
                [
                  "COGS_PURCHASE",
                  "OPERATING_EXPENSE",
                  "OWNER_DRAW_OR_PETTY_CASH",
                  "UNCLASSIFIED",
                ] as const
              ).map((tr) => (
                <span key={tr} className="inline-flex items-center gap-1.5">
                  <span
                    style={{ backgroundColor: TREATMENT_COLOR[tr] }}
                    className="size-2 rounded-full"
                    aria-hidden="true"
                  />
                  <span>{EXPENSE_TREATMENT_LABELS[tr]}</span>
                </span>
              ))}
            </div>

            {overview.topExpenseCategories.items.length === 0 ? (
              <p className="py-10 text-center type-secondary text-muted">
                Belum ada pengeluaran tercatat pada periode ini.
              </p>
            ) : (
              <ul className="mt-4 space-y-2.5">
                {overview.topExpenseCategories.items.map((cat) => {
                  const pct = Math.max(
                    10,
                    Math.round((cat.amount / maxExpenseCat) * 100),
                  );
                  const isActive = selectedExpCatId === cat.categoryId;
                  return (
                    <li key={cat.categoryId}>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedExpCatId((prev) =>
                            prev === cat.categoryId ? "ALL" : cat.categoryId,
                          )
                        }
                        title={`${cat.categoryName}: ${cat.txCount} transaksi · rata-rata ${formatRupiahFull(cat.avgPerTx)}/transaksi`}
                        className={cn(
                          "w-full rounded-control p-2 text-left transition-colors duration-150",
                          isActive
                            ? "bg-surface-warm"
                            : "hover:bg-surface-subtle/60",
                        )}
                      >
                        <div className="flex items-baseline justify-between gap-2 type-meta">
                          <span className="font-bold text-ink">
                            {cat.categoryName}
                          </span>
                          <span className="shrink-0 font-bold text-ink tabular-nums">
                            {formatCompactRupiahId(cat.amount)}{" "}
                            <span className="font-normal text-muted">
                              · {formatPercentId(cat.sharePct, 0)} (
                              {cat.txCount} trx)
                            </span>
                          </span>
                        </div>
                        <div className="mt-1.5 h-3 w-full overflow-hidden rounded-full bg-surface-subtle">
                          <div
                            style={{
                              width: `${pct}%`,
                              backgroundColor:
                                TREATMENT_COLOR[cat.reportTreatment],
                            }}
                            className="h-full rounded-full"
                          />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Sisi Kanan: Drill-Down #1B */}
          <div className="min-w-0 lg:pl-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="type-secondary font-bold text-ink">
                Rincian Pengeluaran & Lingkup
              </h3>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter kategori pengeluaran"
                  value={selectedExpCatId}
                  onChange={(e) => setSelectedExpCatId(e.target.value)}
                  className="h-9 rounded-control border border-ink/20 bg-surface-card px-2.5 type-meta font-bold text-ink"
                >
                  <option value="ALL">Kategori: Semua</option>
                  {overview.drilldownOptions.expenseCategories.map((c) => (
                    <option key={c.categoryId} value={c.categoryId}>
                      {c.categoryName}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter lingkup biaya"
                  value={selectedExpScope}
                  onChange={(e) =>
                    setSelectedExpScope(e.target.value as ExpenseScopeType)
                  }
                  className="h-9 rounded-control border border-ink/20 bg-surface-card px-2.5 type-meta font-bold text-ink"
                >
                  {(
                    ["ALL", "GENERAL", "EVENT", "CONSIGNMENT"] as const
                  ).map((sc) => (
                    <option key={sc} value={sc}>
                      {sc === "ALL" ? "Lingkup: Semua" : EXPENSE_SCOPE_LABELS[sc]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {expenseDrilldown.topTransactions.length === 0 ? (
              <p className="py-10 text-center type-secondary text-muted">
                Belum ada pengeluaran dengan kriteria filter ini.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {/* Stacked bar alokasi lingkup */}
                <div
                  aria-hidden="true"
                  className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-subtle"
                >
                  {expenseDrilldown.scopeBreakdown.map((sc, idx) => (
                    <span
                      key={sc.scopeType}
                      style={{ width: `${Math.max(4, sc.sharePct)}%` }}
                      className={SCOPE_BAR_COLORS[idx % SCOPE_BAR_COLORS.length]}
                    />
                  ))}
                </div>

                {/* Ringkasan teks lingkup + metode bayar */}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 type-meta text-muted tabular-nums">
                  {expenseDrilldown.scopeBreakdown.map((sc) => (
                    <span key={sc.scopeType}>
                      {sc.scopeLabel}{" "}
                      <strong className="text-ink">
                        {formatPercentId(sc.sharePct)}
                      </strong>
                    </span>
                  ))}
                  {expenseDrilldown.paymentSummary.length > 0 && (
                    <>
                      <span aria-hidden="true">|</span>
                      {expenseDrilldown.paymentSummary.map((p) => (
                        <span key={p.paymentMethod}>
                          {PAYMENT_METHOD_LABELS[p.paymentMethod]}{" "}
                          {formatPercentId(p.sharePct, 0)}
                        </span>
                      ))}
                    </>
                  )}
                </div>

                {/* Tabel transaksi terbesar */}
                <RubberBandContainer
                  axis="y"
                  className="max-h-60 overflow-y-auto rounded-control border border-ink/10"
                >
                  <table className="w-full border-collapse text-left type-meta">
                    <thead className="sticky top-0 bg-surface-subtle text-muted">
                      <tr>
                        <th className="px-3 py-2 font-bold">Tgl</th>
                        <th className="px-3 py-2 font-bold">Keterangan</th>
                        <th className="px-3 py-2 font-bold">Metode</th>
                        <th className="px-3 py-2 text-right font-bold">
                          Nominal
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink/8 bg-surface-card">
                      {expenseDrilldown.topTransactions.map((tx) => (
                        <tr
                          key={tx.expenseId}
                          className="hover:bg-surface-app/70"
                        >
                          <td className="whitespace-nowrap px-3 py-2 text-muted tabular-nums">
                            {formatDateShortId(tx.transactionDate)}
                          </td>
                          <td className="px-3 py-2 font-bold text-ink">
                            {tx.description}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-muted">
                            {PAYMENT_METHOD_LABELS[tx.paymentMethod]}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-bold text-ink tabular-nums">
                            {formatRupiahFull(tx.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </RubberBandContainer>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
