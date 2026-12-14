"use client";

import type { EChartsCoreOption } from "echarts/core";
import { X } from "lucide-react";
import { useEffect, useId, useMemo, useRef } from "react";
import { EChartsBox } from "@/components/ui/echarts-box";
import { cn } from "@/lib/cn";
import {
  DASHBOARD_CHART_COLORS,
  formatCompactRupiahAxis,
  formatDateFullId,
  formatPercentId,
  formatRupiahFull,
} from "../formatters";
import type { PriceHistoryDrilldownData } from "../types";

interface PriceHistoryDrawerProps {
  data: PriceHistoryDrilldownData | null;
  onClose: () => void;
}

/**
 * Drill-Down #2B: Drawer/Modal Riwayat Harga Jual vs HPP 1 Produk.
 * Menggunakan pola Stage the Focus (`.dialog-stage`) agar fokus Owner terjaga.
 */
export function PriceHistoryDrawer({ data, onClose }: PriceHistoryDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (data && !dialog.open) {
      dialog.showModal();
    } else if (!data && dialog.open) {
      dialog.close();
    }
  }, [data]);

  const chartOption = useMemo<EChartsCoreOption>(() => {
    const hist = data?.history ?? [];
    const labels = hist.map((h) => formatDateFullId(h.effectiveAt));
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
          const pt = hist[idx];
          if (!pt) return "";
          return [
            `<div style="font-weight:700;margin-bottom:4px">${formatDateFullId(pt.effectiveAt)}</div>`,
            `<div style="color:${DASHBOARD_CHART_COLORS.primary};font-weight:700">● Harga Jual: ${formatRupiahFull(pt.retailPrice)}</div>`,
            `<div style="color:${DASHBOARD_CHART_COLORS.secondary};font-weight:700">● HPP: ${formatRupiahFull(pt.hpp)}</div>`,
            `<div style="margin-top:3px">Margin Katalog: <strong>${formatPercentId(pt.marginPct)}</strong></div>`,
          ].join("");
        },
      },
      grid: { left: 50, right: 16, top: 20, bottom: 28 },
      xAxis: {
        type: "category",
        data: labels,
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
        axisLabel: {
          color: DASHBOARD_CHART_COLORS.muted,
          fontSize: 11,
          formatter: (val: number) => formatCompactRupiahAxis(val),
        },
      },
      series: [
        {
          name: "Harga Jual",
          type: "line",
          symbol: "circle",
          symbolSize: 7,
          itemStyle: { color: DASHBOARD_CHART_COLORS.primary },
          lineStyle: { width: 2.5, color: DASHBOARD_CHART_COLORS.primary },
          data: hist.map((h) => h.retailPrice),
        },
        {
          name: "HPP",
          type: "line",
          symbol: "circle",
          symbolSize: 7,
          itemStyle: { color: DASHBOARD_CHART_COLORS.secondary },
          lineStyle: { width: 2.5, color: DASHBOARD_CHART_COLORS.secondary },
          data: hist.map((h) => h.hpp),
        },
      ],
    };
  }, [data]);

  const sortedDesc = useMemo(
    () =>
      data
        ? [...data.history].sort((a, b) =>
            b.effectiveAt.localeCompare(a.effectiveAt),
          )
        : [],
    [data],
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="dialog-stage m-auto w-[calc(100%-2rem)] max-w-2xl rounded-panel border border-ink/15 bg-surface-card p-5 text-ink shadow-xl"
    >
      {data && (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={titleId} className="type-heading text-ink">
                Riwayat Harga & HPP — {data.productName}
              </h2>
              <p className="mt-0.5 type-meta text-muted">
                Tren harga jual, modal bahan (HPP), dan perubahan margin katalog.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup riwayat harga dan HPP"
              className="hit-target inline-flex items-center justify-center rounded-control text-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>

          <div className="rounded-panel border border-ink/10 bg-surface-app p-3.5">
            <div className="mb-2 flex items-center gap-4 type-meta font-bold">
              <span className="inline-flex items-center gap-1.5 text-primary">
                <span
                  className="size-2.5 rounded-full bg-primary"
                  aria-hidden="true"
                />
                Harga Jual
              </span>
              <span className="inline-flex items-center gap-1.5 text-secondary">
                <span
                  className="size-2.5 rounded-full bg-secondary"
                  aria-hidden="true"
                />
                HPP
              </span>
            </div>

            {data.history.length === 0 ? (
              <p className="py-8 text-center type-secondary text-muted">
                Belum ada riwayat perubahan harga untuk produk ini.
              </p>
            ) : (
              <EChartsBox
                option={chartOption}
                ariaLabel={`Grafik riwayat harga jual dan HPP ${data.productName}`}
                heightClass="h-48"
              />
            )}
          </div>

          <div className="overflow-x-auto rounded-control border border-ink/10">
            <table className="w-full border-collapse text-left type-meta">
              <thead className="bg-surface-subtle text-muted">
                <tr>
                  <th className="px-3 py-2.5 font-bold">Tanggal</th>
                  <th className="px-3 py-2.5 text-right font-bold">
                    Harga Jual
                  </th>
                  <th className="px-3 py-2.5 text-right font-bold">HPP</th>
                  <th className="px-3 py-2.5 text-right font-bold">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/8 bg-surface-card tabular-nums">
                {sortedDesc.map((row, idx) => (
                  <tr
                    key={row.effectiveAt}
                    className={idx === 0 ? "bg-surface-app/70 font-bold" : ""}
                  >
                    <td className="whitespace-nowrap px-3 py-2.5 text-ink">
                      {formatDateFullId(row.effectiveAt)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right text-ink">
                      {formatRupiahFull(row.retailPrice)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right text-ink">
                      {formatRupiahFull(row.hpp)}
                    </td>
                    <td
                      className={cn(
                        "whitespace-nowrap px-3 py-2.5 text-right font-bold",
                        row.marginDeltaPp !== null && row.marginDeltaPp < 0
                          ? "text-danger"
                          : "text-success",
                      )}
                    >
                      {formatPercentId(row.marginPct)}
                      {row.marginDeltaPp !== null && row.marginDeltaPp !== 0 && (
                        <span className="ml-1">
                          ({row.marginDeltaPp > 0 ? "↑" : "↓"}{" "}
                          {formatPercentId(Math.abs(row.marginDeltaPp))})
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </dialog>
  );
}
