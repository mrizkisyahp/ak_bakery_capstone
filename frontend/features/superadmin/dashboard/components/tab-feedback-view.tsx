"use client";

import type { EChartsCoreOption } from "echarts/core";
import {
  ArrowRight,
  BarChart3,
  MapPin,
  MessageSquareQuote,
  MessagesSquare,
  PieChart,
  Share2,
  Star,
  Table2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { EChartsBox, type EChartsClickEvent } from "@/components/ui/echarts-box";
import { InfoPopover } from "@/components/ui/info-popover";
import { RubberBandContainer } from "@/components/ui/rubber-band";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { cn } from "@/lib/cn";
import { env } from "@/lib/env";
import { fetchFeedbackDrilldown } from "../api";
import {
  buildDetailHref,
  DASHBOARD_CHART_COLORS,
  formatDateShortId,
  formatDecimalId,
  formatIntegerId,
  formatPercentId,
} from "../formatters";
import { getMockFeedbackDrilldown } from "../mock-engine";
import type {
  DashboardOverviewData,
  DashboardPeriodFilter,
  FeedbackDrilldownData,
  FeedbackRatingFilter,
} from "../types";
import { DASHBOARD_INFO_COPY } from "../types";

interface TabFeedbackViewProps {
  overview: DashboardOverviewData;
  filter: DashboardPeriodFilter;
  todayKey: string;
}

const SOURCE_PALETTE = [
  DASHBOARD_CHART_COLORS.primary,
  DASHBOARD_CHART_COLORS.secondary,
  DASHBOARD_CHART_COLORS.warning,
  DASHBOARD_CHART_COLORS.success,
  DASHBOARD_CHART_COLORS.slate,
] as const;

function starBarTone(rating: number): string {
  if (rating === 5) return "bg-success";
  if (rating === 4) return "bg-secondary";
  if (rating === 3) return "bg-warning";
  return "bg-danger";
}

function avgBarTone(avg: number): string {
  if (avg >= 4.8) return "bg-success";
  if (avg >= 4.6) return "bg-secondary";
  return "bg-warning";
}

export function TabFeedbackView({
  overview,
  filter,
  todayKey,
}: TabFeedbackViewProps) {
  const [sourceViewMode, setSourceViewMode] = useState<"donut" | "table">(
    "donut",
  );
  const [compareMode, setCompareMode] = useState<"event" | "source">("event");
  const [ratingFilter, setRatingFilter] =
    useState<FeedbackRatingFilter>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("ALL");
  const [periodIdFilter, setPeriodIdFilter] = useState<{
    id: string;
    label: string;
  } | null>(null);

  const feedbackHref = buildDetailHref("/superadmin/testimoni", filter);

  const [drilldown, setDrilldown] = useState<FeedbackDrilldownData>(() =>
    env.dataSource === "mock"
      ? getMockFeedbackDrilldown(
          filter,
          {
            viewMode: "event",
            ratingFilter: "all",
            sourceLabel: "ALL",
            periodId: null,
          },
          todayKey,
        )
      : { viewMode: "event", comparisonBars: [], reviews: [] },
  );

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetchFeedbackDrilldown(
          filter,
          {
            viewMode: compareMode,
            ratingFilter,
            sourceLabel: sourceFilter,
            periodId: periodIdFilter?.id ?? null,
          },
          todayKey,
        );
        if (!cancelled) setDrilldown(res);
      } catch {
        if (!cancelled) {
          setDrilldown({
            viewMode: compareMode,
            comparisonBars: [],
            reviews: [],
          });
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [filter, compareMode, ratingFilter, sourceFilter, periodIdFilter, todayKey]);

  // Panel #6 Sisi Kanan: Donut Sumber Ulasan (Top 4 + Lainnya)
  const sourceDonutOption = useMemo<EChartsCoreOption>(() => {
    const slices = overview.customerFeedback.sources.donutSlices;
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
            `<div style="font-weight:700;margin-bottom:3px">${s.sourceLabel} (${formatPercentId(s.sharePct, 0)})</div>`,
            `<div>Jumlah: <strong>${formatIntegerId(s.count)} ulasan</strong></div>`,
            `<div>Rata-rata Rating: <strong>${formatDecimalId(s.avgRating)} ★</strong></div>`,
          ].join("");
        },
      },
      series: [
        {
          name: "Sumber Ulasan",
          type: "pie",
          radius: ["56%", "86%"],
          center: ["50%", "50%"],
          itemStyle: { borderColor: "#ffffff", borderWidth: 2 },
          label: { show: false },
          emphasis: { scale: true, scaleSize: 4 },
          data: slices.map((s, idx) => ({
            value: s.count,
            name: s.sourceLabel,
            itemStyle: {
              color: s.isOthers
                ? DASHBOARD_CHART_COLORS.slate
                : SOURCE_PALETTE[idx % SOURCE_PALETTE.length],
            },
          })),
        },
      ],
    };
  }, [overview.customerFeedback.sources.donutSlices]);

  function handleSourceSliceClick(params: EChartsClickEvent) {
    if (typeof params.dataIndex !== "number") return;
    const slice =
      overview.customerFeedback.sources.donutSlices[params.dataIndex];
    if (!slice) return;
    // Klik "Lainnya" otomatis alih ke mode Tabel (Handover §7.2.2)
    if (slice.isOthers) {
      setSourceViewMode("table");
      return;
    }
    setPeriodIdFilter(null);
    setSourceFilter((prev) =>
      prev === slice.sourceLabel ? "ALL" : slice.sourceLabel,
    );
  }

  return (
    <div className="space-y-5">
      {/* PANEL #6 (Full Width, 2 Sisi): SUARA & KEPUASAN PELANGGAN */}
      <section className="rounded-panel border border-ink/12 bg-surface-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink/10 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <MessageSquareQuote
                aria-hidden="true"
                className="size-4 shrink-0 text-primary"
              />
              <h2 className="type-heading text-ink">
                Suara & Kepuasan Pelanggan
              </h2>
              <InfoPopover
                title={DASHBOARD_INFO_COPY.panelFeedback.title}
                description={DASHBOARD_INFO_COPY.panelFeedback.description}
              />
            </div>
            <p className="mt-0.5 type-meta text-muted">
              Sebaran bintang penilaian dan sumber ulasan pelanggan.
            </p>
          </div>

          <Link
            href={feedbackHref}
            className="inline-flex items-center gap-1.5 type-meta font-bold text-primary transition-colors duration-150 hover:text-primary-hover"
          >
            <span>Lihat Semua Ulasan</span>
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-2 lg:divide-x lg:divide-ink/10">
          {/* Sisi Kiri: Distribusi Bintang 5★–1★ + Perbandingan Event vs Umum */}
          <div className="space-y-4">
            {overview.customerFeedback.totalReviews === 0 ? (
              <p className="py-10 text-center type-secondary text-muted">
                Belum ada ulasan pelanggan pada periode ini.
              </p>
            ) : (
              <>
                <ul className="space-y-2">
                  {overview.customerFeedback.ratingDistribution.map((row) => {
                    const key = String(row.rating) as FeedbackRatingFilter;
                    const isSelected = ratingFilter === key;
                    return (
                      <li key={row.rating}>
                        <button
                          type="button"
                          onClick={() =>
                            setRatingFilter((prev) =>
                              prev === key ? "all" : key,
                            )
                          }
                          aria-pressed={isSelected}
                          className={cn(
                            "grid w-full grid-cols-[2.5rem_1fr_5.5rem] items-center gap-3 rounded-control px-2 py-1.5 text-left type-meta transition-colors duration-150",
                            isSelected
                              ? "bg-surface-warm font-bold"
                              : "hover:bg-surface-subtle/60",
                          )}
                        >
                          <span className="inline-flex items-center gap-1 font-bold text-ink tabular-nums">
                            {row.rating}
                            <Star
                              aria-hidden="true"
                              className="size-3 fill-ink text-ink"
                            />
                          </span>

                          <div className="h-3 w-full overflow-hidden rounded-full bg-surface-subtle">
                            <div
                              style={{
                                width: `${row.count > 0 ? Math.max(4, row.sharePct) : 0}%`,
                              }}
                              className={cn(
                                "h-full rounded-full",
                                starBarTone(row.rating),
                              )}
                            />
                          </div>

                          <span className="text-right font-bold text-ink tabular-nums">
                            {formatIntegerId(row.count)}{" "}
                            <span className="font-normal text-muted">
                              ({formatPercentId(row.sharePct, 0)})
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>

                {/* Perbandingan Rating Event vs Umum */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-control border border-ink/10 bg-surface-app px-3.5 py-2.5">
                    <p className="type-meta text-muted">Rata-rata Event</p>
                    <p className="mt-0.5 type-secondary font-bold text-success tabular-nums">
                      {overview.customerFeedback.eventVsGeneral.event
                        .avgRating !== null
                        ? `${formatDecimalId(overview.customerFeedback.eventVsGeneral.event.avgRating)} ★ (${formatIntegerId(overview.customerFeedback.eventVsGeneral.event.count)} ulasan)`
                        : "Belum ada ulasan"}
                    </p>
                  </div>
                  <div className="rounded-control border border-ink/10 bg-surface-app px-3.5 py-2.5">
                    <p className="type-meta text-muted">Rata-rata Umum</p>
                    <p className="mt-0.5 type-secondary font-bold text-secondary tabular-nums">
                      {overview.customerFeedback.eventVsGeneral.general
                        .avgRating !== null
                        ? `${formatDecimalId(overview.customerFeedback.eventVsGeneral.general.avgRating)} ★ (${formatIntegerId(overview.customerFeedback.eventVsGeneral.general.count)} ulasan)`
                        : "Belum ada ulasan"}
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Sisi Kanan: Sumber Ulasan Pelanggan (Toggle Donut Chart | Tabel) */}
          <div className="min-w-0 lg:pl-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="type-secondary font-bold text-ink">
                Sumber Ulasan Pelanggan
              </h3>

              <SegmentedControl
                ariaLabel="Mode tampilan sumber ulasan"
                tone="accent"
                value={sourceViewMode}
                onChange={setSourceViewMode}
                options={[
                  {
                    value: "donut",
                    label: "Donut Chart",
                    icon: <PieChart className="size-3.5" />,
                  },
                  {
                    value: "table",
                    label: "Tabel",
                    icon: <Table2 className="size-3.5" />,
                  },
                ]}
              />
            </div>

            {overview.customerFeedback.totalReviews === 0 ? (
              <p className="py-10 text-center type-secondary text-muted">
                Belum ada sumber ulasan tercatat.
              </p>
            ) : sourceViewMode === "donut" ? (
              <div className="mt-4 flex flex-col items-center gap-5 sm:flex-row">
                <div className="relative size-44 shrink-0">
                  <EChartsBox
                    option={sourceDonutOption}
                    ariaLabel="Donut chart sumber ulasan pelanggan"
                    heightClass="h-44"
                    onChartClick={handleSourceSliceClick}
                  />
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-sans text-lg font-bold text-ink tabular-nums">
                      {formatIntegerId(overview.customerFeedback.totalReviews)}
                    </span>
                    <span className="type-meta text-muted">Total Ulasan</span>
                  </div>
                </div>

                <ul className="w-full flex-1 space-y-2">
                  {overview.customerFeedback.sources.donutSlices.map(
                    (slice, idx) => {
                      const color = slice.isOthers
                        ? DASHBOARD_CHART_COLORS.slate
                        : SOURCE_PALETTE[idx % SOURCE_PALETTE.length];
                      const isActive =
                        !slice.isOthers && sourceFilter === slice.sourceLabel;
                      return (
                        <li key={slice.sourceLabel}>
                          <button
                            type="button"
                            onClick={() => {
                              if (slice.isOthers) {
                                setSourceViewMode("table");
                                return;
                              }
                              setPeriodIdFilter(null);
                              setSourceFilter((prev) =>
                                prev === slice.sourceLabel
                                  ? "ALL"
                                  : slice.sourceLabel,
                              );
                            }}
                            className={cn(
                              "flex w-full items-center justify-between gap-2 rounded-control px-2 py-1.5 text-left type-meta transition-colors duration-150",
                              isActive
                                ? "bg-surface-warm font-bold"
                                : "hover:bg-surface-subtle",
                            )}
                          >
                            <span className="inline-flex min-w-0 items-center gap-2">
                              <span
                                style={{ backgroundColor: color }}
                                className="size-2.5 shrink-0 rounded-full"
                                aria-hidden="true"
                              />
                              <span
                                title={slice.sourceLabel}
                                className="truncate font-bold text-ink"
                              >
                                {slice.sourceLabel}
                              </span>
                            </span>
                            <span className="shrink-0 text-muted tabular-nums">
                              {formatIntegerId(slice.count)} ulasan ·{" "}
                              <strong className="text-ink">
                                {formatPercentId(slice.sharePct, 0)}
                              </strong>
                            </span>
                          </button>
                        </li>
                      );
                    },
                  )}
                </ul>
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-control border border-ink/10">
                <table className="w-full border-collapse text-left type-meta">
                  <thead className="bg-surface-subtle text-muted">
                    <tr>
                      <th className="px-3 py-2 font-bold">Sumber Ulasan</th>
                      <th className="px-3 py-2 text-right font-bold">Jumlah</th>
                      <th className="px-3 py-2 text-right font-bold">Porsi</th>
                      <th className="px-3 py-2 text-right font-bold">Rating</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink/8 bg-surface-card tabular-nums">
                    {overview.customerFeedback.sources.tableRows.map((row) => {
                      const isActive = sourceFilter === row.sourceLabel;
                      return (
                        <tr
                          key={row.sourceLabel}
                          onClick={() => {
                            setPeriodIdFilter(null);
                            setSourceFilter((prev) =>
                              prev === row.sourceLabel
                                ? "ALL"
                                : row.sourceLabel,
                            );
                          }}
                          className={cn(
                            "cursor-pointer transition-colors duration-150",
                            isActive
                              ? "bg-surface-warm"
                              : "hover:bg-surface-app/70",
                          )}
                        >
                          <td className="px-3 py-2 font-bold text-ink">
                            {row.sourceLabel}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-ink">
                            {formatIntegerId(row.count)}
                          </td>
                          <td className="px-3 py-2 text-right text-muted">
                            {formatPercentId(row.sharePct, 0)}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-warning">
                            {formatDecimalId(row.avgRating)} ★
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* BARIS 2: DRILL-DOWN #3A (50%) + DRILL-DOWN #3B (50%) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* DRILL-DOWN #3A: PERBANDINGAN RATING */}
        <section className="rounded-panel border border-ink/12 bg-surface-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <BarChart3
                  aria-hidden="true"
                  className="size-4 shrink-0 text-secondary"
                />
                <h2 className="type-heading text-ink">Perbandingan Rating</h2>
                <InfoPopover
                  title={DASHBOARD_INFO_COPY.drilldownRatingCompare.title}
                  description={
                    DASHBOARD_INFO_COPY.drilldownRatingCompare.description
                  }
                />
              </div>
              <p className="mt-0.5 type-meta text-muted">
                Rata-rata bintang dan jumlah ulasan tiap{" "}
                {compareMode === "event" ? "lokasi event" : "sumber ulasan"}.
              </p>
            </div>

            <SegmentedControl
              ariaLabel="Mode perbandingan rating"
              tone="accent"
              value={compareMode}
              onChange={(next) => {
                setCompareMode(next);
                setPeriodIdFilter(null);
              }}
              options={[
                {
                  value: "event",
                  label: "Per Event & Lokasi",
                  icon: <MapPin className="size-3.5" />,
                },
                {
                  value: "source",
                  label: "Per Sumber",
                  icon: <Share2 className="size-3.5" />,
                },
              ]}
            />
          </div>

          {drilldown.comparisonBars.length === 0 ? (
            <p className="py-10 text-center type-secondary text-muted">
              Belum ada data perbandingan rating pada periode ini.
            </p>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {drilldown.comparisonBars.map((bar) => {
                const widthPct = Math.max(
                  12,
                  Math.round((bar.avgRating / 5) * 100),
                );
                const isSelected =
                  compareMode === "event"
                    ? periodIdFilter?.id === bar.key
                    : sourceFilter === bar.label;
                return (
                  <li key={bar.key}>
                    <button
                      type="button"
                      onClick={() => {
                        if (compareMode === "event") {
                          setSourceFilter("ALL");
                          setPeriodIdFilter((prev) =>
                            prev?.id === bar.key
                              ? null
                              : { id: bar.key, label: bar.label },
                          );
                        } else {
                          setPeriodIdFilter(null);
                          setSourceFilter((prev) =>
                            prev === bar.label ? "ALL" : bar.label,
                          );
                        }
                      }}
                      className={cn(
                        "w-full rounded-control p-2 text-left transition-colors duration-150",
                        isSelected
                          ? "bg-surface-warm"
                          : "hover:bg-surface-subtle/60",
                      )}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2 type-meta">
                        <span className="font-bold text-ink">{bar.label}</span>
                        <span className="shrink-0 font-bold text-ink tabular-nums">
                          {formatDecimalId(bar.avgRating)} ★{" "}
                          <span className="font-normal text-muted">
                            · {formatIntegerId(bar.count)} ulasan
                          </span>
                        </span>
                      </div>
                      <div className="mt-1.5 h-3 w-full overflow-hidden rounded-full bg-surface-subtle">
                        <div
                          style={{ width: `${widthPct}%` }}
                          className={cn(
                            "h-full rounded-full",
                            avgBarTone(bar.avgRating),
                          )}
                        />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* DRILL-DOWN #3B: EKSPLORASI ULASAN PELANGGAN (TERFILTER) */}
        <section className="rounded-panel border border-ink/12 bg-surface-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <MessagesSquare
                  aria-hidden="true"
                  className="size-4 shrink-0 text-primary"
                />
                <h2 className="type-heading text-ink">
                  Eksplorasi Ulasan Pelanggan
                </h2>
                <InfoPopover
                  align="right"
                  title={DASHBOARD_INFO_COPY.drilldownReviews.title}
                  description={DASHBOARD_INFO_COPY.drilldownReviews.description}
                />
              </div>
              <p className="mt-0.5 type-meta text-muted">
                Saring komentar pelanggan menurut bintang atau sumber.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter tingkat rating ulasan"
                value={ratingFilter}
                onChange={(e) =>
                  setRatingFilter(e.target.value as FeedbackRatingFilter)
                }
                className="h-9 rounded-control border border-ink/20 bg-surface-card px-2.5 type-meta font-bold text-ink"
              >
                <option value="all">Rating: Semua</option>
                <option value="low">Perlu Perhatian (1★–3★)</option>
                <option value="5">Bintang 5 ★</option>
                <option value="4">Bintang 4 ★</option>
                <option value="3">Bintang 3 ★</option>
                <option value="2">Bintang 2 ★</option>
                <option value="1">Bintang 1 ★</option>
              </select>

              <select
                aria-label="Filter sumber ulasan"
                value={sourceFilter}
                onChange={(e) => {
                  setPeriodIdFilter(null);
                  setSourceFilter(e.target.value);
                }}
                className="h-9 rounded-control border border-ink/20 bg-surface-card px-2.5 type-meta font-bold text-ink"
              >
                <option value="ALL">Sumber: Semua</option>
                {overview.drilldownOptions.feedbackSources.map((src) => (
                  <option key={src} value={src}>
                    {src}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Active Filter Chips bila diklik dari Panel #6 atau Drill-Down #3A */}
          {(periodIdFilter || ratingFilter !== "all" || sourceFilter !== "ALL") && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {periodIdFilter && (
                <button
                  type="button"
                  onClick={() => setPeriodIdFilter(null)}
                  className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 type-meta font-bold text-cream"
                >
                  <span>Event: {periodIdFilter.label}</span>
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              )}
              {ratingFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => setRatingFilter("all")}
                  className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 type-meta font-bold text-cream"
                >
                  <span>
                    {ratingFilter === "low"
                      ? "Rating 1★–3★"
                      : `Rating ${ratingFilter}★`}
                  </span>
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              )}
              {sourceFilter !== "ALL" && (
                <button
                  type="button"
                  onClick={() => setSourceFilter("ALL")}
                  className="inline-flex items-center gap-1 rounded-full bg-surface-subtle px-2.5 py-1 type-meta font-bold text-ink"
                >
                  <span>Sumber: {sourceFilter}</span>
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              )}
            </div>
          )}

          {drilldown.reviews.length === 0 ? (
            <p className="py-10 text-center type-secondary text-muted">
              Belum ada ulasan dengan kriteria filter ini.
            </p>
          ) : (
            <RubberBandContainer
              axis="y"
              className="mt-4 max-h-80 overflow-y-auto pr-1"
            >
              <ul className="space-y-2.5">
                {drilldown.reviews.map((rev) => {
                  const isLow = rev.rating <= 3;
                  return (
                    <li
                      key={rev.feedbackId}
                      className={cn(
                        "rounded-control border p-3.5",
                        isLow
                          ? "border-warning bg-surface-warm"
                          : "border-ink/10 bg-surface-app",
                      )}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2 type-meta">
                        <p className="font-bold text-ink">
                          {rev.customerName}
                          <span className="ml-1.5 font-normal text-muted">
                            · {rev.eventLabel ?? rev.sourceLabel}
                          </span>
                        </p>
                        <span
                          className={cn(
                            "shrink-0 font-bold tabular-nums",
                            isLow ? "text-danger" : "text-success",
                          )}
                        >
                          {rev.rating} ★ · {formatDateShortId(rev.submittedAt)}
                        </span>
                      </div>
                      <p className="mt-1.5 type-meta leading-relaxed text-ink">
                        {rev.review}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </RubberBandContainer>
          )}
        </section>
      </div>
    </div>
  );
}
