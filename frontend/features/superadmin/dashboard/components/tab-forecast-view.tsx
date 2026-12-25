"use client";

import type { EChartsCoreOption } from "echarts/core";
import {
  AlertTriangle,
  BarChart3,
  CalendarRange,
  ClipboardList,
  Download,
  Layers,
  Package,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { EChartsBox } from "@/components/ui/echarts-box";
import { InfoPopover } from "@/components/ui/info-popover";
import { RubberBandContainer } from "@/components/ui/rubber-band";
import { cn } from "@/lib/cn";
import {
  DASHBOARD_CHART_COLORS,
  escapeCsvCell,
  formatDateRangeLabelId,
  formatDateShortId,
  formatDecimalId,
  formatIntegerId,
  formatShortWeekRangeId,
} from "../formatters";
import type { DemandForecastData, ForecastPredictionItem } from "../types";
import { DASHBOARD_INFO_COPY, FORECAST_MODE_LABELS } from "../types";

interface TabForecastViewProps {
  forecast: DemandForecastData | null;
  loading: boolean;
  errorMessage: string | null;
  onReload: () => void;
}

export function TabForecastView({
  forecast,
  loading,
  errorMessage,
  onReload,
}: TabForecastViewProps) {
  const [scopeFilter, setScopeFilter] = useState<"core" | "all">("core");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});

  const categories = useMemo(() => {
    if (!forecast) return [];
    const set = new Set(forecast.predictions.map((p) => p.categoryName));
    return [...set].sort();
  }, [forecast]);

  // Item tampil pada Chart #7 & Panel #8
  const visiblePredictions = useMemo(() => {
    if (!forecast) return [];
    return forecast.predictions.filter((p) => {
      if (
        scopeFilter === "core" &&
        p.predictionMode !== "ml_adaptive_ridge_fs02"
      ) {
        return false;
      }
      if (categoryFilter !== "ALL" && p.categoryName !== categoryFilter) {
        return false;
      }
      return true;
    });
  }, [forecast, scopeFilter, categoryFilter]);

  // Daftar produk yang punya prediksi valid untuk Chart #7 (horisontal bar + whisker)
  const chartItems = useMemo(
    () =>
      visiblePredictions.filter(
        (p): p is ForecastPredictionItem & { predictedWeeklyQtyW4: number } =>
          p.predictedWeeklyQtyW4 !== null,
      ),
    [visiblePredictions],
  );

  // Produk terpilih untuk Drill-Down #4A (default produk teratas)
  const effectiveSelectedId = useMemo(() => {
    if (!forecast || forecast.predictions.length === 0) return "";
    if (
      selectedProductId &&
      forecast.predictions.some((p) => p.productId === selectedProductId)
    ) {
      return selectedProductId;
    }
    return forecast.predictions[0].productId;
  }, [forecast, selectedProductId]);

  const selectedProduct = useMemo(
    () =>
      forecast?.predictions.find((p) => p.productId === effectiveSelectedId) ??
      null,
    [forecast, effectiveSelectedId],
  );

  // Scroll baris tabel Panel #8 ke tampilan saat produk diklik dari Chart #7 (Coordinated Views)
  useEffect(() => {
    if (!effectiveSelectedId) return;
    const rowEl = rowRefs.current[effectiveSelectedId];
    if (rowEl && typeof rowEl.scrollIntoView === "function") {
      rowEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [effectiveSelectedId]);

  // Drill-Down #4A: Line Chart Aktual 4–6 Pekan vs Titik Prediksi + Area Arsir Rentang Aman
  const trendCompareOption = useMemo<EChartsCoreOption>(() => {
    if (!selectedProduct) return {};
    const hist = selectedProduct.recentWeeklyHistory;
    const targetLabel = formatShortWeekRangeId(
      selectedProduct.targetWeekStart,
      selectedProduct.targetWeekEnd,
    );
    const xLabels = [
      ...hist.map((h) => formatDateShortId(h.weekStart)),
      targetLabel,
    ];
    const actualSeries: (number | null)[] = [
      ...hist.map((h) => h.actualQty),
      null,
    ];
    const lastHistVal =
      hist.length > 0 ? hist[hist.length - 1].actualQty : null;
    const forecastSeries: (number | null)[] = xLabels.map((_, idx) => {
      if (idx === xLabels.length - 1) {
        return selectedProduct.predictedWeeklyQtyW4;
      }
      if (idx === xLabels.length - 2 && lastHistVal !== null) {
        return lastHistVal;
      }
      return null;
    });

    const p10 = selectedProduct.lowerBoundP10;
    const p90 = selectedProduct.upperBoundP90;
    const predVal = selectedProduct.predictedWeeklyQtyW4;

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
          if (idx < 0) return "";
          if (idx < hist.length) {
            const pt = hist[idx];
            return [
              `<div style="font-weight:700;margin-bottom:3px">Pekan ${formatShortWeekRangeId(pt.weekStart, pt.weekEnd)}</div>`,
              `<div style="color:${DASHBOARD_CHART_COLORS.secondary};font-weight:700">● Penjualan Aktual: ${formatIntegerId(pt.actualQty)} pcs</div>`,
            ].join("");
          }
          if (predVal === null) {
            return `<div style="font-weight:700">Pekan Target ${targetLabel}</div><div>Prediksi belum tersedia.</div>`;
          }
          return [
            `<div style="font-weight:700;margin-bottom:3px">Pekan Target ${targetLabel}</div>`,
            `<div style="color:${DASHBOARD_CHART_COLORS.primary};font-weight:700">● Perkiraan: ${formatIntegerId(predVal)} pcs</div>`,
            p10 !== null && p90 !== null
              ? `<div>Rentang Aman: <strong>${formatIntegerId(p10)}–${formatIntegerId(p90)} pcs</strong></div>`
              : "",
          ].join("");
        },
      },
      grid: { left: 40, right: 20, top: 24, bottom: 30 },
      xAxis: {
        type: "category",
        data: xLabels,
        axisLine: { lineStyle: { color: DASHBOARD_CHART_COLORS.gridLine } },
        axisTick: { show: false },
        axisLabel: { color: DASHBOARD_CHART_COLORS.muted, fontSize: 11 },
      },
      yAxis: {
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
      series: [
        {
          name: "Aktual",
          type: "line",
          symbol: "circle",
          symbolSize: 6,
          itemStyle: { color: DASHBOARD_CHART_COLORS.secondary },
          lineStyle: { width: 2.5, color: DASHBOARD_CHART_COLORS.secondary },
          data: actualSeries,
        },
        {
          name: "Prediksi",
          type: "line",
          symbol: "circle",
          symbolSize: 8,
          itemStyle: { color: DASHBOARD_CHART_COLORS.primary },
          lineStyle: {
            width: 2.5,
            type: "dashed",
            color: DASHBOARD_CHART_COLORS.primary,
          },
          data: forecastSeries,
          markArea:
            p10 !== null && p90 !== null && xLabels.length > 0
              ? {
                  silent: true,
                  itemStyle: {
                    color: "rgba(224, 160, 63, 0.22)",
                    borderColor: DASHBOARD_CHART_COLORS.warning,
                    borderWidth: 1,
                  },
                  data: [
                    [
                      { xAxis: targetLabel, yAxis: p10 },
                      { xAxis: targetLabel, yAxis: p90 },
                    ],
                  ],
                }
              : undefined,
        },
      ],
    };
  }, [selectedProduct]);

  function handleExportCsv() {
    if (!forecast) return;
    const headers = [
      "Kode Produk",
      "Nama Produk",
      "Kategori",
      "Pekan Target",
      "Perkiraan (pcs)",
      "Batas Bawah Aman (pcs)",
      "Batas Atas Aman (pcs)",
      "Rata-Rata 4 Pekan Lalu (pcs)",
      "Jenis Estimasi",
    ];
    const targetRange = `${forecast.targetWeekStart} s/d ${forecast.targetWeekEnd}`;
    const rows = visiblePredictions.map((p) => [
      escapeCsvCell(p.productCode ?? "-"),
      escapeCsvCell(p.productName),
      escapeCsvCell(p.categoryName),
      escapeCsvCell(targetRange),
      escapeCsvCell(
        p.predictedWeeklyQtyW4 !== null ? Math.round(p.predictedWeeklyQtyW4) : "-",
      ),
      escapeCsvCell(
        p.lowerBoundP10 !== null ? Math.round(p.lowerBoundP10) : "-",
      ),
      escapeCsvCell(
        p.upperBoundP90 !== null ? Math.round(p.upperBoundP90) : "-",
      ),
      escapeCsvCell(
        p.rollingMean4 !== null ? formatDecimalId(p.rollingMean4) : "-",
      ),
      escapeCsvCell(FORECAST_MODE_LABELS[p.predictionMode]),
    ]);

    const csvContent =
      "\uFEFF" +
      [headers.join(","), ...rows.map((r) => r.join(","))].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rencana-produksi-transmart-${forecast.targetWeekStart}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // Loading Skeleton (matching height agar bebas layout shift)
  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="h-12 rounded-panel skeleton-shimmer" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="h-24 rounded-panel skeleton-shimmer" />
          <div className="h-24 rounded-panel skeleton-shimmer" />
          <div className="h-24 rounded-panel skeleton-shimmer" />
        </div>
        <div className="h-72 rounded-panel skeleton-shimmer" />
      </div>
    );
  }

  // Graceful Degradation saat Layanan Prediksi Mati / Timeout (State Preview Tab 4)
  if (errorMessage || !forecast) {
    return (
      <section
        role="alert"
        className="rounded-panel border border-danger/30 bg-danger/5 p-6"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 size-5 shrink-0 text-danger"
          />
          <div>
            <h2 className="type-heading text-danger">
              Layanan Prediksi Produksi Sedang Tidak Tersedia
            </h2>
            <p className="mt-1.5 max-w-xl type-secondary text-muted">
              {errorMessage ??
                "Data penjualan, arus kas, produk, dan ulasan di tab lain tetap aman digunakan. Silakan coba muat ulang beberapa saat lagi."}
            </p>
            <div className="mt-4">
              <ConfirmPulseButton
                type="button"
                pulseTone="primary"
                onClick={onReload}
                className="hit-target inline-flex items-center gap-2 rounded-control bg-primary px-4 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover"
              >
                <RefreshCw aria-hidden="true" className="size-4" />
                <span>Muat Ulang Prediksi</span>
              </ConfirmPulseButton>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const maxUpperBound = Math.max(
    1,
    ...chartItems.map((i) => Math.max(i.predictedWeeklyQtyW4, i.upperBoundP90 ?? 0)),
  );
  const targetWeekLabel = formatDateRangeLabelId(
    forecast.targetWeekStart,
    forecast.targetWeekEnd,
  );

  return (
    <div className="space-y-5">
      {/* INFO BAR CAKUPAN PREDIKSI */}
      <aside
        aria-label="Informasi cakupan prediksi produksi"
        className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-warning bg-surface-warm px-4 py-3 text-ink"
      >
        <p className="type-meta font-bold text-ink">
          Proyeksi 1 pekan target berikutnya (kalender Rabu–Selasa) khusus pengiriman Konsinyasi Transmart — tidak terikat Filter Periode historis di atas.
        </p>

        <div className="flex items-center gap-2">
          <InfoPopover
            align="right"
            label="Catatan Model"
            title={DASHBOARD_INFO_COPY.tabForecastScope.title}
            description={DASHBOARD_INFO_COPY.tabForecastScope.description}
          />
          <button
            type="button"
            onClick={onReload}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-control border border-ink/20 bg-surface-card px-2.5 type-meta font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
          >
            <RefreshCw aria-hidden="true" className="size-3.5" />
            <span>Perbarui Prediksi</span>
          </button>
        </div>
      </aside>

      {/* STRIP RINGKASAN 3 KARTU */}
      <section
        aria-label="Ringkasan proyeksi produksi pekan target"
        className="grid grid-cols-1 gap-4 md:grid-cols-3"
      >
        <article className="rounded-panel border border-ink/12 bg-surface-card p-4">
          <p className="flex min-w-0 items-center gap-1.5 type-meta font-bold text-muted">
            <CalendarRange
              aria-hidden="true"
              className="size-3.5 shrink-0 text-primary"
            />
            <span
              title="Pekan Target (Rabu–Selasa)"
              className="min-w-0 truncate"
            >
              Pekan Target (Rabu–Selasa)
            </span>
          </p>
          <p className="mt-1 font-sans text-xl font-bold text-ink tabular-nums">
            {targetWeekLabel}
          </p>
          <p className="mt-1 type-meta text-muted">
            Jadwal kirim {forecast.leadTimeDays} hari ke depan · Khusus Transmart
          </p>
        </article>

        <article className="rounded-panel border border-ink/12 bg-surface-card p-4">
          <p className="flex min-w-0 items-center gap-1.5 type-meta font-bold text-muted">
            <Package
              aria-hidden="true"
              className="size-3.5 shrink-0 text-primary"
            />
            <span
              title="Perkiraan Total Permintaan"
              className="min-w-0 truncate"
            >
              Perkiraan Total Permintaan
            </span>
          </p>
          <p className="mt-1 font-sans text-xl font-bold text-primary tabular-nums">
            <AnimatedNumber
              value={forecast.summary.totalPredictedQty}
              format={formatIntegerId}
            />{" "}
            pcs
          </p>
          <p className="mt-1 type-meta text-muted tabular-nums">
            Rentang Aman: {formatIntegerId(forecast.summary.totalLowerP10)}–
            {formatIntegerId(forecast.summary.totalUpperP90)} pcs
            {forecast.summary.topSku
              ? ` · #1 ${forecast.summary.topSku.productName} (${formatIntegerId(forecast.summary.topSku.predictedWeeklyQtyW4)} pcs)`
              : ""}
          </p>
        </article>

        <article className="rounded-panel border border-ink/12 bg-surface-card p-4">
          <p className="flex min-w-0 items-center gap-1.5 type-meta font-bold text-muted">
            <Layers
              aria-hidden="true"
              className="size-3.5 shrink-0 text-secondary"
            />
            <span
              title="Cakupan Produk Terprediksi"
              className="min-w-0 truncate"
            >
              Cakupan Produk Terprediksi
            </span>
          </p>
          <p className="mt-1 font-sans text-xl font-bold text-secondary tabular-nums">
            <AnimatedNumber
              value={forecast.summary.eligibleCount}
              format={formatIntegerId}
            />{" "}
            Utama ·{" "}
            <AnimatedNumber
              value={forecast.summary.fallbackCount}
              format={formatIntegerId}
            />{" "}
            Historis
          </p>
          <p className="mt-1 type-meta text-muted tabular-nums">
            {forecast.summary.eligibleCount} Prediksi Utama (model) ·{" "}
            {forecast.summary.fallbackCount} Estimasi Historis
          </p>
        </article>
      </section>

      {/* CHART #7 (Full Width): PERKIRAAN PERMINTAAN + GARIS RENTANG AMAN (MIN–MAKS) */}
      <section className="rounded-panel border border-ink/12 bg-surface-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3
                aria-hidden="true"
                className="size-4 shrink-0 text-primary"
              />
              <h2 className="type-heading text-ink">
                Perkiraan Permintaan Pekan Depan per Produk
              </h2>
              <InfoPopover
                title={DASHBOARD_INFO_COPY.chartForecastDemand.title}
                description={
                  DASHBOARD_INFO_COPY.chartForecastDemand.description
                }
              />
            </div>
            <p className="mt-0.5 type-meta text-muted">
              Perkiraan unit terjual pekan target beserta garis Rentang Aman (Min–Maks) sebagai panduan batas produksi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter cakupan produk prediksi"
              value={scopeFilter}
              onChange={(e) =>
                setScopeFilter(e.target.value as "core" | "all")
              }
              className="h-9 rounded-control border border-ink/20 bg-surface-card px-2.5 type-meta font-bold text-ink"
            >
              <option value="core">
                Cakupan: {forecast.summary.eligibleCount} Produk Utama
              </option>
              <option value="all">Cakupan: Semua Produk</option>
            </select>

            <select
              aria-label="Filter kategori produk prediksi"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-9 rounded-control border border-ink/20 bg-surface-card px-2.5 type-meta font-bold text-ink"
            >
              <option value="ALL">Kategori: Semua Kategori</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Legend Chart #7 */}
        <div className="mt-3 flex flex-wrap items-center gap-4 type-meta text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-primary" aria-hidden="true" />
            Perkiraan Unit (Kontributor Utama)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="size-2.5 rounded-sm bg-secondary"
              aria-hidden="true"
            />
            Perkiraan Unit (Produk Lainnya)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-flex items-center"
              aria-hidden="true"
            >
              <span className="h-3 w-0.5 rounded-full bg-[#b45309]" />
              <span className="h-1 w-4 bg-[#f59e0b]" />
              <span className="h-3 w-0.5 rounded-full bg-[#b45309]" />
            </span>
            Rentang Aman (Min–Maks)
          </span>
        </div>

        {chartItems.length === 0 ? (
          <p className="py-10 text-center type-secondary text-muted">
            Tidak ada produk dengan perkiraan permintaan pada filter ini.
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {chartItems.map((item, idx) => {
              const barPct = Math.min(
                100,
                Math.max(
                  6,
                  (item.predictedWeeklyQtyW4 / maxUpperBound) * 100,
                ),
              );
              const lowPct =
                item.lowerBoundP10 !== null
                  ? Math.min(100, (item.lowerBoundP10 / maxUpperBound) * 100)
                  : null;
              const highPct =
                item.upperBoundP90 !== null
                  ? Math.min(100, (item.upperBoundP90 / maxUpperBound) * 100)
                  : null;
              const isSelected = item.productId === effectiveSelectedId;

              return (
                <li key={item.productId}>
                  <button
                    type="button"
                    onClick={() => setSelectedProductId(item.productId)}
                    className={cn(
                      "grid w-full grid-cols-1 items-center gap-2 rounded-control px-2.5 py-2 text-left transition-colors duration-150 sm:grid-cols-[minmax(0,13rem)_1fr_7.5rem] sm:gap-4",
                      isSelected
                        ? "bg-surface-warm"
                        : "hover:bg-surface-subtle/60",
                    )}
                  >
                    <span
                      title={item.productName}
                      className="truncate type-meta font-bold text-ink"
                    >
                      {item.productName}
                    </span>

                    {/* Bar Perkiraan + Whisker Rentang Aman kontras tinggi (Emas + Halo Putih) */}
                    <div className="relative flex h-4.5 w-full items-center rounded-full bg-surface-subtle">
                      {/* Pita latar Rentang Aman agar batas kanan atas terbaca di track netral */}
                      {lowPct !== null && highPct !== null && (
                        <div
                          aria-hidden="true"
                          style={{
                            left: `${lowPct}%`,
                            width: `${Math.max(1, highPct - lowPct)}%`,
                          }}
                          className="pointer-events-none absolute inset-y-0 rounded-full bg-warning/25"
                        />
                      )}

                      <div
                        style={{ width: `${barPct}%` }}
                        className={cn(
                          "relative z-[1] h-full rounded-full",
                          idx < 3 ? "bg-primary" : "bg-secondary",
                        )}
                      />

                      {lowPct !== null && highPct !== null && (
                        <div
                          aria-hidden="true"
                          style={{
                            left: `${lowPct}%`,
                            width: `${Math.max(1.5, highPct - lowPct)}%`,
                          }}
                          className="pointer-events-none absolute top-1/2 z-[2] flex -translate-y-1/2 items-center"
                        >
                          <span className="h-3.5 w-1 shrink-0 rounded-full bg-[#f59e0b] ring-1 ring-white shadow-xs" />
                          <span className="h-[3px] flex-1 bg-[#fbbf24] shadow-[0_0_0_1px_rgba(255,255,255,0.9)]" />
                          <span className="h-3.5 w-1 shrink-0 rounded-full bg-[#f59e0b] ring-1 ring-white shadow-xs" />
                        </div>
                      )}
                    </div>

                    <span className="whitespace-nowrap text-right type-meta font-bold text-ink tabular-nums">
                      {formatIntegerId(item.predictedWeeklyQtyW4)} pcs{" "}
                      {item.lowerBoundP10 !== null &&
                        item.upperBoundP90 !== null && (
                          <span className="font-normal text-muted">
                            ({formatIntegerId(item.lowerBoundP10)}–
                            {formatIntegerId(item.upperBoundP90)})
                          </span>
                        )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* BARIS 2: DRILL-DOWN #4A (50%) + PANEL #8 (50%) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* DRILL-DOWN #4A: TREN AKTUAL VS PREDIKSI 1 PRODUK */}
        <section className="rounded-panel border border-ink/12 bg-surface-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp
                  aria-hidden="true"
                  className="size-4 shrink-0 text-primary"
                />
                <h2 className="type-heading text-ink">
                  Tren Aktual vs Prediksi
                </h2>
                <InfoPopover
                  title={DASHBOARD_INFO_COPY.drilldownForecastTrend.title}
                  description={
                    DASHBOARD_INFO_COPY.drilldownForecastTrend.description
                  }
                />
              </div>
              <p className="mt-0.5 type-meta text-muted">
                Aktual 4 pekan lalu menyambung ke prediksi pekan target.
              </p>
            </div>

            <select
              aria-label="Pilih produk untuk grafik aktual vs prediksi"
              value={effectiveSelectedId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              className="h-9 max-w-[14rem] rounded-control border border-ink/20 bg-surface-card px-2.5 type-meta font-bold text-ink"
            >
              {forecast.predictions.map((p) => (
                <option key={p.productId} value={p.productId}>
                  Produk: {p.productName}
                </option>
              ))}
            </select>
          </div>

          {selectedProduct && (
            <>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 type-meta">
                <div className="flex flex-wrap items-center gap-3 font-bold">
                  <span className="inline-flex items-center gap-1.5 text-secondary">
                    <span
                      className="size-2 rounded-full bg-secondary"
                      aria-hidden="true"
                    />
                    Aktual ({selectedProduct.recentWeeklyHistory.length} Pkn)
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-primary">
                    <span
                      className="size-2 rounded-full bg-primary"
                      aria-hidden="true"
                    />
                    Prediksi
                  </span>
                  {selectedProduct.lowerBoundP10 !== null &&
                    selectedProduct.upperBoundP90 !== null && (
                      <span className="inline-flex items-center gap-1.5 text-ink">
                        <span
                          className="size-2.5 rounded-xs border border-warning bg-surface-warm"
                          aria-hidden="true"
                        />
                        Rentang Aman ({formatIntegerId(selectedProduct.lowerBoundP10)}
                        –{formatIntegerId(selectedProduct.upperBoundP90)})
                      </span>
                    )}
                </div>

                {selectedProduct.predictedWeeklyQtyW4 !== null && (
                  <span className="rounded-full border border-primary/30 bg-surface-card px-2.5 py-0.5 type-meta font-bold text-primary tabular-nums">
                    Prediksi:{" "}
                    {formatIntegerId(selectedProduct.predictedWeeklyQtyW4)} pcs
                  </span>
                )}
              </div>

              {selectedProduct.recentWeeklyHistory.length === 0 ? (
                <div className="mt-4 rounded-control border border-ink/10 bg-surface-app p-6 text-center">
                  <p className="type-secondary font-bold text-ink">
                    Belum ada riwayat penjualan mingguan pada periode acuan
                  </p>
                  <p className="mt-1 type-meta text-muted">
                    {selectedProduct.note}
                  </p>
                </div>
              ) : (
                <div className="mt-2 rounded-control border border-ink/10 bg-surface-app p-2">
                  <EChartsBox
                    option={trendCompareOption}
                    ariaLabel={`Grafik tren aktual dibandingkan prediksi ${selectedProduct.productName}`}
                    heightClass="h-56"
                  />
                </div>
              )}
            </>
          )}
        </section>

        {/* PANEL #8: TABEL RENCANA PRODUKSI PEKAN DEPAN + UNDUH CSV */}
        <section className="rounded-panel border border-ink/12 bg-surface-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <ClipboardList
                  aria-hidden="true"
                  className="size-4 shrink-0 text-secondary"
                />
                <h2 className="type-heading text-ink">
                  Rencana Produksi Pekan Depan
                </h2>
              </div>
              <p className="mt-0.5 type-meta text-muted">
                Klik baris produk untuk melihat tren aktual vs prediksi.
              </p>
            </div>

            <ConfirmPulseButton
              type="button"
              pulseTone="primary"
              onClick={handleExportCsv}
              className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-3.5 type-meta font-bold text-cream transition-colors duration-150 hover:bg-primary-hover"
            >
              <Download aria-hidden="true" className="size-3.5" />
              <span>Unduh CSV</span>
            </ConfirmPulseButton>
          </div>

          {/* Mobile (<768px): Kartu prediksi bebas scroll horizontal */}
          <ul className="mt-4 max-h-80 divide-y divide-ink/10 overflow-y-auto overscroll-contain rounded-control border border-ink/10 md:hidden">
            {visiblePredictions.map((p) => {
              const isSelected = p.productId === effectiveSelectedId;
              const modeColor =
                p.predictionMode === "ml_adaptive_ridge_fs02"
                  ? "text-primary"
                  : p.predictionMode === "historical_median_fallback"
                    ? "text-secondary"
                    : "text-muted";
              return (
                <li key={p.productId}>
                  <button
                    type="button"
                    onClick={() => setSelectedProductId(p.productId)}
                    className={cn(
                      "hit-target flex w-full flex-col gap-1.5 px-3 py-2.5 text-left transition-colors duration-150",
                      isSelected
                        ? "bg-surface-warm"
                        : "bg-surface-card hover:bg-surface-app/80",
                    )}
                  >
                    <div className="flex w-full items-start justify-between gap-2">
                      <span className="min-w-0 font-bold type-secondary text-ink">
                        {p.productName}
                      </span>
                      <span className="shrink-0 font-bold type-secondary tabular-nums text-primary">
                        {p.predictedWeeklyQtyW4 !== null
                          ? `${formatIntegerId(p.predictedWeeklyQtyW4)} pcs`
                          : "–"}
                      </span>
                    </div>
                    <div className="flex w-full flex-wrap items-center justify-between gap-2 type-meta tabular-nums">
                      <span className="text-muted">
                        Rentang{" "}
                        {p.lowerBoundP10 !== null && p.upperBoundP90 !== null
                          ? `${formatIntegerId(p.lowerBoundP10)}–${formatIntegerId(p.upperBoundP90)}`
                          : "–"}{" "}
                        · Rerata{" "}
                        {p.rollingMean4 !== null
                          ? `${formatDecimalId(p.rollingMean4, 0)} pcs`
                          : "–"}
                      </span>
                      <span className={cn("font-bold", modeColor)}>
                        {FORECAST_MODE_LABELS[p.predictionMode]}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>

          <RubberBandContainer
            axis="y"
            className="mt-4 hidden max-h-72 overflow-auto rounded-control border border-ink/10 md:block"
          >
            <table className="w-full min-w-[30rem] border-collapse text-left type-meta">
              <thead className="sticky top-0 z-10 bg-surface-subtle text-muted">
                <tr>
                  <th className="px-3 py-2.5 font-bold">Produk</th>
                  <th className="px-3 py-2.5 text-right font-bold">
                    Perkiraan
                  </th>
                  <th className="px-3 py-2.5 text-right font-bold">Rentang</th>
                  <th className="px-3 py-2.5 text-right font-bold">
                    Rata-Rata 4 Pkn
                  </th>
                  <th className="px-3 py-2.5 text-right font-bold">
                    Jenis Estimasi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/8 bg-surface-card tabular-nums">
                {visiblePredictions.map((p) => {
                  const isSelected = p.productId === effectiveSelectedId;
                  const modeColor =
                    p.predictionMode === "ml_adaptive_ridge_fs02"
                      ? "text-primary"
                      : p.predictionMode === "historical_median_fallback"
                        ? "text-secondary"
                        : "text-muted";
                  return (
                    <tr
                      key={p.productId}
                      ref={(el) => {
                        rowRefs.current[p.productId] = el;
                      }}
                      onClick={() => setSelectedProductId(p.productId)}
                      className={cn(
                        "cursor-pointer transition-colors duration-150",
                        isSelected
                          ? "bg-surface-warm font-bold"
                          : "hover:bg-surface-app/80",
                      )}
                    >
                      <td className="px-3 py-2.5 font-bold text-ink">
                        {p.productName}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-bold text-ink">
                        {p.predictedWeeklyQtyW4 !== null
                          ? `${formatIntegerId(p.predictedWeeklyQtyW4)} pcs`
                          : "–"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right text-muted">
                        {p.lowerBoundP10 !== null && p.upperBoundP90 !== null
                          ? `${formatIntegerId(p.lowerBoundP10)}–${formatIntegerId(p.upperBoundP90)}`
                          : "–"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right text-muted">
                        {p.rollingMean4 !== null
                          ? `${formatDecimalId(p.rollingMean4, 0)} pcs`
                          : "–"}
                      </td>
                      <td
                        className={cn(
                          "whitespace-nowrap px-3 py-2.5 text-right font-bold",
                          modeColor,
                        )}
                      >
                        {FORECAST_MODE_LABELS[p.predictionMode]}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </RubberBandContainer>
        </section>
      </div>
    </div>
  );
}
