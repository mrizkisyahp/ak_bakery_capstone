"use client";

import * as echarts from "echarts/core";
import {
  BarChart,
  CustomChart,
  LineChart,
  PieChart,
  ScatterChart,
} from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  TitleComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsCoreOption } from "echarts/core";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";

echarts.use([
  BarChart,
  CustomChart,
  LineChart,
  PieChart,
  ScatterChart,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  TitleComponent,
  TooltipComponent,
  CanvasRenderer,
]);

export interface EChartsClickEvent {
  name?: string;
  seriesName?: string;
  dataIndex?: number;
  data?: unknown;
}

interface EChartsBoxProps {
  option: EChartsCoreOption;
  ariaLabel: string;
  heightClass?: string;
  className?: string;
  onChartClick?: (params: EChartsClickEvent) => void;
}

/**
 * Wrapper Apache ECharts tree-shaken (CanvasRenderer) yang responsif via ResizeObserver.
 * Menginisialisasi instance secara malas hanya ketika kontainer memiliki lebar & tinggi > 0
 * agar tidak memicu peringatan "Can't get DOM width or height" pada tab tersembunyi atau dialog.
 */
export function EChartsBox({
  option,
  ariaLabel,
  heightClass = "h-64",
  className,
  onChartClick,
}: EChartsBoxProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);
  const optionRef = useRef<EChartsCoreOption>(option);
  const onClickRef = useRef(onChartClick);

  useEffect(() => {
    onClickRef.current = onChartClick;
  }, [onChartClick]);

  useEffect(() => {
    optionRef.current = option;
    const chart = instanceRef.current;
    const el = containerRef.current;
    if (!chart || !el || el.clientWidth === 0 || el.clientHeight === 0) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    chart.setOption(
      {
        animation: !reducedMotion,
        animationDuration: reducedMotion ? 0 : 420,
        textStyle: {
          fontFamily: "var(--font-lato), system-ui, sans-serif",
          color: "#1f1c18",
        },
        ...option,
      },
      { notMerge: true },
    );
  }, [option]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleClick = (params: unknown) => {
      if (!onClickRef.current || !params || typeof params !== "object") return;
      const record = params as Record<string, unknown>;
      onClickRef.current({
        name: typeof record.name === "string" ? record.name : undefined,
        seriesName:
          typeof record.seriesName === "string" ? record.seriesName : undefined,
        dataIndex:
          typeof record.dataIndex === "number" ? record.dataIndex : undefined,
        data: record.data,
      });
    };

    function applyCurrentOption(chart: echarts.ECharts) {
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      chart.setOption(
        {
          animation: !reducedMotion,
          animationDuration: reducedMotion ? 0 : 420,
          textStyle: {
            fontFamily: "var(--font-lato), system-ui, sans-serif",
            color: "#1f1c18",
          },
          ...optionRef.current,
        },
        { notMerge: true },
      );
    }

    function ensureInitOrResize() {
      if (!el || el.clientWidth === 0 || el.clientHeight === 0) return;
      if (!instanceRef.current) {
        const chart = echarts.init(el, undefined, { renderer: "canvas" });
        chart.on("click", handleClick);
        instanceRef.current = chart;
        applyCurrentOption(chart);
        return;
      }
      instanceRef.current.resize();
    }

    // Coba inisialisasi langsung bila kontainer sudah terlihat
    ensureInitOrResize();

    const observer = new ResizeObserver(() => {
      ensureInitOrResize();
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      if (instanceRef.current) {
        instanceRef.current.off("click", handleClick);
        instanceRef.current.dispose();
        instanceRef.current = null;
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={ariaLabel}
      className={cn("w-full", heightClass, className)}
    />
  );
}
