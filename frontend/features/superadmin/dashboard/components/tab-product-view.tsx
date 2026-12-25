"use client";

import type { EChartsCoreOption } from "echarts/core";
import {
  ArrowRight,
  BarChart3,
  Package,
  PackageCheck,
  Tag,
  Trophy,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { EChartsBox } from "@/components/ui/echarts-box";
import { InfoPopover } from "@/components/ui/info-popover";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { cn } from "@/lib/cn";
import { buildDynamicEnumOptions } from "@/lib/domain-labels";
import { env } from "@/lib/env";
import {
  fetchPriceHistoryDrilldown,
  fetchProductsDrilldown,
} from "../api";
import {
  buildDetailHref,
  DASHBOARD_CHART_COLORS,
  formatCompactRupiahId,
  formatDateShortId,
  formatIntegerId,
  formatPercentId,
  formatRupiahFull,
} from "../formatters";
import { getMockProductDrilldown } from "../mock-engine";
import type {
  ChannelKind,
  DashboardOverviewData,
  DashboardPeriodFilter,
  ParetoTier,
  PriceHistoryDrilldownData,
  ProductDrilldownData,
} from "../types";
import { CHANNEL_KIND_LABELS, DASHBOARD_INFO_COPY } from "../types";
import { PriceHistoryDrawer } from "./price-history-drawer";

interface TabProductViewProps {
  overview: DashboardOverviewData;
  filter: DashboardPeriodFilter;
  todayKey: string;
}

const PARETO_COLOR: Record<ParetoTier, string> = {
  TOP_CORE: DASHBOARD_CHART_COLORS.primary,
  CORE_80: DASHBOARD_CHART_COLORS.secondary,
  TAIL: DASHBOARD_CHART_COLORS.neutralBar,
};

const SNACKBOX_BAR_COLORS = [
  "bg-primary",
  "bg-secondary",
  "bg-secondary",
  "bg-warning",
  "bg-muted",
] as const;

export function TabProductView({
  overview,
  filter,
  todayKey,
}: TabProductViewProps) {
  const [chart4Mode, setChart4Mode] = useState<"product" | "snackbox">(
    "product",
  );
  const [selectedPriceProductId, setSelectedPriceProductId] = useState<
    string | null
  >(null);

  // Drill-Down #2A cascading filters (Default Konsinyasi -> Semua Cabang -> Semua Kategori -> Top 10)
  const [ddChannel, setDdChannel] = useState<"ALL" | ChannelKind>("CONSIGNMENT");
  const [ddLocation, setDdLocation] = useState<string>("ALL");
  const [ddCategory, setDdCategory] = useState<string>("ALL");
  const [ddLimit, setDdLimit] = useState<"5" | "10">("10");

  const productHref = buildDetailHref("/superadmin/produk", filter);
  const snackboxHref = buildDetailHref("/superadmin/snackbox", filter);
  const priceHistoryHref = buildDetailHref("/superadmin/produk", filter, {
    tab: "riwayat-harga",
  });

  const [priceDrawerData, setPriceDrawerData] =
    useState<PriceHistoryDrilldownData | null>(null);

  const [productDrilldown, setProductDrilldown] =
    useState<ProductDrilldownData>(() =>
      env.dataSource === "mock"
        ? getMockProductDrilldown(
            filter,
            {
              channelKind: "CONSIGNMENT",
              locationKey: "ALL",
              categoryId: "ALL",
              limit: 10,
            },
            todayKey,
          )
        : { totalScopeUnits: 0, items: [] },
    );

  useEffect(() => {
    let cancelled = false;
    async function loadDrawer() {
      if (!selectedPriceProductId) {
        setPriceDrawerData(null);
        return;
      }
      try {
        const res = await fetchPriceHistoryDrilldown(
          filter,
          selectedPriceProductId,
          todayKey,
        );
        if (!cancelled) setPriceDrawerData(res);
      } catch {
        if (!cancelled) setPriceDrawerData(null);
      }
    }
    void loadDrawer();
    return () => {
      cancelled = true;
    };
  }, [filter, selectedPriceProductId, todayKey]);

  useEffect(() => {
    let cancelled = false;
    async function loadProducts() {
      try {
        const res = await fetchProductsDrilldown(
          filter,
          {
            channelKind: ddChannel,
            locationKey: ddLocation,
            categoryId: ddCategory,
            limit: ddLimit === "5" ? 5 : 10,
          },
          todayKey,
        );
        if (!cancelled) setProductDrilldown(res);
      } catch {
        if (!cancelled) setProductDrilldown({ totalScopeUnits: 0, items: [] });
      }
    }
    void loadProducts();
    return () => {
      cancelled = true;
    };
  }, [filter, ddChannel, ddLocation, ddCategory, ddLimit, todayKey]);

  // Opsi dropdown lokasi dinamis sesuai Kanal terpilih
  const locationOptions = useMemo(() => {
    if (ddChannel === "CONSIGNMENT") {
      return {
        allLabel: "Cabang: Semua Cabang",
        options: overview.drilldownOptions.consignmentBranches.map((b) => ({
          value: b.branchId,
          label: `${b.branchName} (${b.branchCity})`,
        })),
      };
    }
    if (ddChannel === "EVENT") {
      return {
        allLabel: "Event: Semua Event",
        options: overview.drilldownOptions.eventPeriods.map((ep) => ({
          value: ep.periodId,
          label: `${ep.eventName} · ${ep.periodLocation}`,
        })),
      };
    }
    if (ddChannel === "ONLINE") {
      return {
        allLabel: "Platform: Semua Online",
        options: overview.drilldownOptions.onlineDirectChannels
          .filter((c) => c.channelKind === "ONLINE")
          .map((c) => ({ value: c.channelName, label: c.channelName })),
      };
    }
    if (ddChannel === "DIRECT") {
      return {
        allLabel: "Saluran: Semua Direct",
        options: overview.drilldownOptions.onlineDirectChannels
          .filter((c) => c.channelKind === "DIRECT")
          .map((c) => ({ value: c.channelName, label: c.channelName })),
      };
    }
    return null;
  }, [ddChannel, overview.drilldownOptions]);

  // Chart #4 Mode Produk: Pareto Kuantitas Produk (Batas 80%, tooltip MURNI kuantitas!)
  const paretoOption = useMemo<EChartsCoreOption>(() => {
    const items = overview.productPareto.items;
    return {
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: DASHBOARD_CHART_COLORS.tooltipBg,
        borderColor: DASHBOARD_CHART_COLORS.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: DASHBOARD_CHART_COLORS.ink, fontSize: 12 },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          const idx =
            typeof list[0]?.dataIndex === "number" ? list[0].dataIndex : -1;
          const item = items[idx];
          if (!item) return "";
          return [
            `<div style="font-weight:700;margin-bottom:4px">#${item.rank} ${item.productName}</div>`,
            `<div>Total Unit Riil: <strong>${formatIntegerId(item.realUnits)} pcs</strong> (${formatPercentId(item.sharePct)})</div>`,
            `<div>Kumulatif: <strong>${formatPercentId(item.cumPct)}</strong></div>`,
            `<div style="margin-top:3px;border-top:1px solid rgba(31,28,24,0.1);padding-top:3px;color:${DASHBOARD_CHART_COLORS.muted}">Satuan: ${formatIntegerId(item.standaloneUnits)} pcs · Isi Snackbox: ${formatIntegerId(item.snackboxComponentUnits)} pcs</div>`,
          ].join("");
        },
      },
      grid: { left: 44, right: 44, top: 26, bottom: 38 },
      xAxis: {
        type: "category",
        data: items.map((i) => i.shortName),
        axisLine: { lineStyle: { color: DASHBOARD_CHART_COLORS.gridLine } },
        axisTick: { show: false },
        axisLabel: {
          color: DASHBOARD_CHART_COLORS.muted,
          fontSize: 11,
          interval: 0,
          rotate: items.length > 7 ? 20 : 0,
        },
      },
      yAxis: [
        {
          type: "value",
          splitNumber: 3,
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: {
            lineStyle: {
              color: DASHBOARD_CHART_COLORS.gridLine,
              type: "dashed",
            },
          },
          axisLabel: { color: DASHBOARD_CHART_COLORS.muted, fontSize: 11 },
        },
        {
          type: "value",
          min: 0,
          max: 100,
          interval: 50,
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: {
            color: DASHBOARD_CHART_COLORS.muted,
            fontSize: 11,
            formatter: "{value}%",
          },
        },
      ],
      series: [
        {
          name: "Unit Riil",
          type: "bar",
          yAxisIndex: 0,
          barMaxWidth: 32,
          data: items.map((item) => ({
            value: item.realUnits,
            itemStyle: {
              color: PARETO_COLOR[item.tier],
              borderRadius: [4, 4, 0, 0],
            },
          })),
        },
        {
          name: "Kumulatif %",
          type: "line",
          yAxisIndex: 1,
          smooth: false,
          symbol: "circle",
          symbolSize: 8,
          z: 5,
          itemStyle: {
            color: "#ffffff",
            borderColor: "#b45309",
            borderWidth: 2.5,
          },
          lineStyle: {
            width: 3,
            color: "#f59e0b",
            shadowColor: "rgba(255, 255, 255, 0.95)",
            shadowBlur: 4,
          },
          data: items.map((i) => i.cumPct),
          markLine: {
            silent: true,
            symbol: "none",
            z: 4,
            lineStyle: {
              color: DASHBOARD_CHART_COLORS.muted,
              type: "dashed",
              width: 1.5,
            },
            label: {
              formatter: "Batas 80%",
              color: DASHBOARD_CHART_COLORS.ink,
              backgroundColor: DASHBOARD_CHART_COLORS.surfaceWarm,
              borderColor: DASHBOARD_CHART_COLORS.warning,
              borderWidth: 1,
              borderRadius: 4,
              padding: [2, 6],
              fontWeight: 700,
              fontSize: 11,
            },
            data: [{ yAxis: 80 }],
          },
        },
      ],
    };
  }, [overview.productPareto.items]);

  const maxSnackboxPkg = Math.max(
    1,
    ...overview.snackboxPerformance.items.map((i) => i.packagesSold),
  );
  const maxDdUnits = Math.max(
    1,
    ...productDrilldown.items.map((i) => i.realUnits),
  );

  return (
    <div className="space-y-5">
      {/* BARIS 1: CHART #4 (50%) + PANEL #5 (50%) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* CHART #4: PERFORMA PRODUK & PAKET SNACKBOX */}
        <section className="flex flex-col justify-between rounded-panel border border-ink/12 bg-surface-card p-5">
          <div>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  {chart4Mode === "product" ? (
                    <BarChart3
                      aria-hidden="true"
                      className="size-4 shrink-0 text-primary"
                    />
                  ) : (
                    <PackageCheck
                      aria-hidden="true"
                      className="size-4 shrink-0 text-secondary"
                    />
                  )}
                  <h2 className="type-heading text-ink">
                    {chart4Mode === "product"
                      ? "Pareto Kuantitas Produk (Batas 80%)"
                      : "Top 5 Paket Snackbox Terlaris"}
                  </h2>
                  <InfoPopover
                    title={DASHBOARD_INFO_COPY.chartProductPerformance.title}
                    description={
                      DASHBOARD_INFO_COPY.chartProductPerformance.description
                    }
                  />
                </div>
                <p className="mt-0.5 type-meta text-muted">
                  {chart4Mode === "product"
                    ? overview.productPareto.cutoffRank &&
                      overview.productPareto.cutoffCumPct
                      ? `Top ${overview.productPareto.cutoffRank} produk menyumbang ${formatPercentId(overview.productPareto.cutoffCumPct)} unit terjual (satuan + isi Snackbox).`
                      : "Urutan produk menurut jumlah unit terjual riil (satuan + isi Snackbox)."
                    : "Urutan 5 paket paling diminati berdasarkan jumlah paket terjual."}
                </p>
              </div>

              <SegmentedControl
                ariaLabel="Mode grafik performa produk dan snackbox"
                tone="accent"
                value={chart4Mode}
                onChange={setChart4Mode}
                options={[
                  {
                    value: "product",
                    label: "Produk",
                    icon: <Package className="size-3.5" />,
                  },
                  {
                    value: "snackbox",
                    label: "Paket Snackbox",
                    icon: <PackageCheck className="size-3.5" />,
                  },
                ]}
              />
            </div>

            {chart4Mode === "product" ? (
              overview.productPareto.items.length === 0 ? (
                <p className="py-12 text-center type-secondary text-muted">
                  Belum ada penjualan produk pada periode ini.
                </p>
              ) : (
                <div className="mt-3">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 type-meta text-muted">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="size-2.5 rounded-xs bg-primary"
                          aria-hidden="true"
                        />
                        Top 3 Utama
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="size-2.5 rounded-xs bg-secondary"
                          aria-hidden="true"
                        />
                        Inti 80%
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="inline-flex items-center"
                          aria-hidden="true"
                        >
                          <span className="h-0.5 w-3 bg-[#f59e0b]" />
                          <span className="size-2 rounded-full border-2 border-[#b45309] bg-white" />
                          <span className="h-0.5 w-3 bg-[#f59e0b]" />
                        </span>
                        Kumulatif %
                      </span>
                    </div>

                    {overview.productPareto.cutoffRank &&
                      overview.productPareto.cutoffProductName && (
                        <span className="inline-flex items-center rounded-full border border-warning bg-surface-warm px-2.5 py-0.5 type-meta font-bold text-ink tabular-nums">
                          {formatPercentId(overview.productPareto.cutoffCumPct)}{" "}
                          di #{overview.productPareto.cutoffRank}{" "}
                          {overview.productPareto.cutoffProductName}
                        </span>
                      )}
                  </div>
                  <EChartsBox
                    option={paretoOption}
                    ariaLabel="Grafik Pareto kuantitas produk terjual dengan batas 80 persen"
                    heightClass="h-64"
                  />
                </div>
              )
            ) : overview.snackboxPerformance.items.length === 0 ? (
              <p className="py-12 text-center type-secondary text-muted">
                Belum ada penjualan paket Snackbox pada periode ini.
              </p>
            ) : (
              <ul className="mt-5 space-y-3.5">
                {overview.snackboxPerformance.items.map((sb, idx) => {
                  const pct = Math.max(
                    10,
                    Math.round((sb.packagesSold / maxSnackboxPkg) * 100),
                  );
                  return (
                    <li
                      key={sb.snackboxId}
                      title={`Omzet: ${formatRupiahFull(sb.revenue)} · Laba Kotor: ${formatRupiahFull(sb.grossProfit)} (${formatPercentId(sb.grossMarginPct)}) · Rata-rata ${sb.avgPackagesPerTx} paket/transaksi`}
                      className="space-y-1.5"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2 type-meta">
                        <span className="font-bold text-ink">
                          {sb.snackboxName}
                        </span>
                        <span className="shrink-0 text-muted tabular-nums">
                          <strong className="text-ink">
                            {formatIntegerId(sb.packagesSold)} paket
                          </strong>{" "}
                          · {formatCompactRupiahId(sb.revenue)} · Margin{" "}
                          {formatPercentId(sb.grossMarginPct)}
                        </span>
                      </div>
                      <div className="h-3.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                        <div
                          style={{ width: `${pct}%` }}
                          className={cn(
                            "h-full rounded-full",
                            SNACKBOX_BAR_COLORS[
                              idx % SNACKBOX_BAR_COLORS.length
                            ],
                          )}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <Link
            href={chart4Mode === "product" ? productHref : snackboxHref}
            className="mt-4 inline-flex items-center justify-between border-t border-ink/10 pt-3 type-meta font-bold text-ink transition-colors duration-150 hover:text-primary"
          >
            <span>
              {chart4Mode === "product"
                ? "Lihat Detail Produk"
                : "Lihat Detail Snackbox"}
            </span>
            <ArrowRight aria-hidden="true" className="size-3.5 text-primary" />
          </Link>
        </section>

        {/* PANEL #5: PANTAUAN PERUBAHAN HARGA & HPP TERBARU */}
        <section className="flex flex-col justify-between rounded-panel border border-ink/12 bg-surface-card p-5">
          <div>
            <div className="flex items-center gap-2">
              <Tag
                aria-hidden="true"
                className="size-4 shrink-0 text-warning"
              />
              <h2 className="type-heading text-ink">
                Pantauan Perubahan Harga & HPP Terbaru
              </h2>
              <InfoPopover
                align="right"
                title={DASHBOARD_INFO_COPY.panelPriceChanges.title}
                description={DASHBOARD_INFO_COPY.panelPriceChanges.description}
              />
            </div>
            <p className="mt-0.5 type-meta text-muted">
              Klik baris produk untuk membuka grafik riwayat harga jual vs HPP.
            </p>

            {overview.recentPriceChanges.items.length === 0 ? (
              <p className="py-12 text-center type-secondary text-muted">
                Belum ada perubahan harga jual maupun HPP pada periode ini.
              </p>
            ) : (
              <>
                {/* Mobile (<768px): Kartu ketuk langsung bebas scroll horizontal */}
                <ul className="mt-4 divide-y divide-ink/10 overflow-hidden rounded-control border border-ink/10 md:hidden">
                  {overview.recentPriceChanges.items.map((item) => {
                    const marginDropped =
                      item.marginDeltaPp !== null && item.marginDeltaPp < 0;
                    const hppChanged = item.oldHpp !== item.newHpp;
                    const changeSummary = hppChanged
                      ? `HPP ${formatCompactRupiahId(item.oldHpp).replace("Rp ", "")} → ${formatCompactRupiahId(item.newHpp).replace("Rp ", "")}${item.hppChangePct !== null ? ` (${item.hppChangePct > 0 ? "+" : ""}${formatPercentId(item.hppChangePct, 0)})` : ""}`
                      : `Jual ${formatCompactRupiahId(item.oldRetailPrice).replace("Rp ", "")} → ${formatCompactRupiahId(item.newRetailPrice).replace("Rp ", "")}`;

                    return (
                      <li key={item.priceHistoryId}>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPriceProductId(item.productId)
                          }
                          className={cn(
                            "hit-target flex w-full flex-col gap-1 px-3 py-2.5 text-left transition-colors duration-150",
                            marginDropped
                              ? "bg-surface-warm/70 hover:bg-surface-warm"
                              : "bg-surface-card hover:bg-surface-subtle/60",
                          )}
                        >
                          <div className="flex w-full items-start justify-between gap-2">
                            <span className="min-w-0 font-bold type-secondary text-ink">
                              {item.productName}
                            </span>
                            <span
                              className={cn(
                                "shrink-0 type-meta font-bold tabular-nums",
                                marginDropped ? "text-danger" : "text-success",
                              )}
                            >
                              {formatPercentId(item.newMarginPct, 0)}
                              {item.marginDeltaPp !== null &&
                                item.marginDeltaPp !== 0 && (
                                  <span className="ml-1">
                                    ({item.marginDeltaPp > 0 ? "↑" : "↓"}{" "}
                                    {formatPercentId(
                                      Math.abs(item.marginDeltaPp),
                                      0,
                                    )}
                                    )
                                  </span>
                                )}
                            </span>
                          </div>
                          <div className="flex w-full flex-wrap items-center justify-between gap-2 type-meta tabular-nums">
                            <span className="text-ink">{changeSummary}</span>
                            <span className="text-muted">
                              {formatDateShortId(item.effectiveAt)}
                            </span>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>

                {/* Tablet & Desktop (>=768px): Tabel lengkap */}
                <div className="mt-4 hidden overflow-x-auto rounded-control border border-ink/10 md:block">
                  <table className="w-full border-collapse text-left type-meta">
                    <thead className="bg-surface-subtle text-muted">
                      <tr>
                        <th className="px-3 py-2.5 font-bold">Produk</th>
                        <th className="px-3 py-2.5 font-bold">Berlaku</th>
                        <th className="px-3 py-2.5 font-bold">Lama → Baru</th>
                        <th className="px-3 py-2.5 text-right font-bold">
                          Margin
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink/8 bg-surface-card tabular-nums">
                      {overview.recentPriceChanges.items.map((item) => {
                        const marginDropped =
                          item.marginDeltaPp !== null && item.marginDeltaPp < 0;
                        const hppChanged = item.oldHpp !== item.newHpp;
                        const changeSummary = hppChanged
                          ? `HPP ${formatCompactRupiahId(item.oldHpp).replace("Rp ", "")} → ${formatCompactRupiahId(item.newHpp).replace("Rp ", "")}${item.hppChangePct !== null ? ` (${item.hppChangePct > 0 ? "+" : ""}${formatPercentId(item.hppChangePct, 0)})` : ""}`
                          : `Jual ${formatCompactRupiahId(item.oldRetailPrice).replace("Rp ", "")} → ${formatCompactRupiahId(item.newRetailPrice).replace("Rp ", "")}`;

                        return (
                          <tr
                            key={item.priceHistoryId}
                            onClick={() =>
                              setSelectedPriceProductId(item.productId)
                            }
                            className={cn(
                              "cursor-pointer transition-colors duration-150",
                              marginDropped
                                ? "bg-surface-warm/70 hover:bg-surface-warm"
                                : "hover:bg-surface-subtle/60",
                            )}
                          >
                            <td className="px-3 py-2.5 font-bold text-ink">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedPriceProductId(item.productId);
                                }}
                                className="text-left hover:text-primary hover:underline"
                              >
                                {item.productName}
                              </button>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-muted">
                              {formatDateShortId(item.effectiveAt)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-ink">
                              {changeSummary}
                            </td>
                            <td
                              className={cn(
                                "whitespace-nowrap px-3 py-2.5 text-right font-bold",
                                marginDropped ? "text-danger" : "text-success",
                              )}
                            >
                              {formatPercentId(item.newMarginPct, 0)}
                              {item.marginDeltaPp !== null &&
                                item.marginDeltaPp !== 0 && (
                                  <span className="ml-1">
                                    ({item.marginDeltaPp > 0 ? "↑" : "↓"}{" "}
                                    {formatPercentId(
                                      Math.abs(item.marginDeltaPp),
                                      0,
                                    )}
                                    )
                                  </span>
                                )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          <Link
            href={priceHistoryHref}
            className="mt-4 inline-flex items-center justify-between border-t border-ink/10 pt-3 type-meta font-bold text-ink transition-colors duration-150 hover:text-primary"
          >
            <span>Lihat Detail Harga & Margin</span>
            <ArrowRight aria-hidden="true" className="size-3.5 text-primary" />
          </Link>
        </section>
      </div>

      {/* BARIS 2: DRILL-DOWN #2A — TOP 5 / TOP 10 PRODUK TERLARIS PER KANAL & LOKASI */}
      <section className="rounded-panel border border-ink/12 bg-surface-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Trophy
                aria-hidden="true"
                className="size-4 shrink-0 text-primary"
              />
              <h2 className="type-heading text-ink">
                Top {ddLimit} Produk Terlaris per Kanal & Lokasi
              </h2>
              <InfoPopover
                title={DASHBOARD_INFO_COPY.drilldownTopProducts.title}
                description={
                  DASHBOARD_INFO_COPY.drilldownTopProducts.description
                }
              />
            </div>
            <p className="mt-0.5 type-meta text-muted">
              Unit terjual riil (satuan ditambah isi Snackbox) pada cakupan filter terpilih.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter kanal produk terlaris"
              value={ddChannel}
              onChange={(e) => {
                setDdChannel(e.target.value as "ALL" | ChannelKind);
                setDdLocation("ALL");
              }}
              className="h-9 rounded-control border border-ink/20 bg-surface-card px-2.5 type-meta font-bold text-ink"
            >
              <option value="ALL">Kanal: Semua Kanal</option>
              {buildDynamicEnumOptions(
                CHANNEL_KIND_LABELS,
                overview.channelRevenueShare.slices.map((s) => s.channelKind),
              ).map((opt) => (
                <option key={opt.value} value={opt.value}>
                  Kanal: {opt.label}
                </option>
              ))}
            </select>

            {locationOptions && (
              <select
                aria-label="Filter cabang atau lokasi"
                value={ddLocation}
                onChange={(e) => setDdLocation(e.target.value)}
                className="h-9 rounded-control border border-ink/20 bg-surface-card px-2.5 type-meta font-bold text-ink"
              >
                <option value="ALL">{locationOptions.allLabel}</option>
                {locationOptions.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Filter kategori produk"
              value={ddCategory}
              onChange={(e) => setDdCategory(e.target.value)}
              className="h-9 rounded-control border border-ink/20 bg-surface-card px-2.5 type-meta font-bold text-ink"
            >
              <option value="ALL">Kategori: Semua</option>
              {overview.drilldownOptions.productCategories.map((c) => (
                <option key={c.categoryId} value={c.categoryId}>
                  {c.categoryName}
                </option>
              ))}
            </select>

            <SegmentedControl
              ariaLabel="Jumlah peringkat produk terlaris"
              tone="neutral"
              value={ddLimit}
              onChange={setDdLimit}
              options={[
                { value: "5", label: "Top 5" },
                { value: "10", label: "Top 10" },
              ]}
            />
          </div>
        </div>

        {productDrilldown.items.length === 0 ? (
          <p className="py-10 text-center type-secondary text-muted">
            Belum ada penjualan pada cabang/lokasi ini di periode terpilih.
          </p>
        ) : (
          <ul className="mt-5 space-y-3">
            {productDrilldown.items.map((item) => {
              const pct = Math.max(
                8,
                Math.round((item.realUnits / maxDdUnits) * 100),
              );
              const barColor =
                item.rank <= 3
                  ? "bg-primary"
                  : item.rank <= 6
                    ? "bg-secondary"
                    : "bg-muted";
              return (
                <li
                  key={item.productId}
                  title={`Satuan: ${formatIntegerId(item.standaloneUnits)} pcs · Isi Snackbox: ${formatIntegerId(item.snackboxComponentUnits)} pcs`}
                  className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-[minmax(0,12rem)_8.5rem_1fr_7.5rem] sm:gap-3"
                >
                  <span
                    title={`#${item.rank} ${item.productName}`}
                    className="truncate type-meta font-bold text-ink"
                  >
                    #{item.rank} {item.productName}
                  </span>

                  <span
                    title={item.categoryName}
                    className="w-fit max-w-full truncate rounded-full border border-ink/15 bg-surface-app px-2.5 py-0.5 type-meta text-muted"
                  >
                    {item.categoryName}
                  </span>

                  <div className="h-3.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                    <div
                      style={{ width: `${pct}%` }}
                      className={cn("h-full rounded-full", barColor)}
                    />
                  </div>

                  <span className="whitespace-nowrap text-right type-meta font-bold text-ink tabular-nums">
                    {formatIntegerId(item.realUnits)} pcs{" "}
                    <span className="font-normal text-muted">
                      · {formatPercentId(item.sharePct)}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Drawer Drill-Down #2B */}
      <PriceHistoryDrawer
        data={priceDrawerData}
        onClose={() => setSelectedPriceProductId(null)}
      />
    </div>
  );
}
