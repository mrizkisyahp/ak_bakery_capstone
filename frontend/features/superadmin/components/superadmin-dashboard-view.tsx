"use client";

import {
  AlertTriangle,
  CalendarRange,
  Download,
  MessageSquareQuote,
  Package,
  Plus,
  RefreshCw,
  Truck,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { DashboardShellSkeleton } from "@/components/ui/skeleton";
import { Tabs } from "@/components/ui/tabs";
import { env } from "@/lib/env";
import { useSuperadminStore } from "../context/superadmin-store";
import {
  fetchDashboardOverview,
  fetchDemandForecast,
} from "../dashboard/api";
import { KpiOverviewRow } from "../dashboard/components/kpi-overview-row";
import { PeriodFilterBar } from "../dashboard/components/period-filter-bar";
import { TabFeedbackView } from "../dashboard/components/tab-feedback-view";
import { TabFinanceView } from "../dashboard/components/tab-finance-view";
import { TabForecastView } from "../dashboard/components/tab-forecast-view";
import { TabProductView } from "../dashboard/components/tab-product-view";
import { FinanceExportModal } from "./finance-export-modal";
import { getMockDashboardOverview } from "../dashboard/mock-engine";
import type {
  DashboardOverviewData,
  DashboardPeriodFilter,
  DashboardTabId,
  DemandForecastData,
  TrendGranularity,
} from "../dashboard/types";

/**
 * Overall Dashboard Owner (`/superadmin`)
 * Terhubung ke GET /api/v1/reports/dashboard-overview, 4 endpoint /drilldown/*,
 * dan POST /api/v1/forecasts/demand (mode API) dengan fallback mock lokal.
 */
export function SuperadminDashboardView() {
  const { todayKey } = useSuperadminStore();
  const safeTodayKey = todayKey || "2026-12-13";
  const defaultYear = Number(safeTodayKey.slice(0, 4)) || 2026;

  const [periodFilter, setPeriodFilter] = useState<DashboardPeriodFilter>({
    period: "this_month",
    year: defaultYear,
    fromDate: `${safeTodayKey.slice(0, 7)}-01`,
    toDate: safeTodayKey,
  });
  const [granularity, setGranularity] = useState<TrendGranularity>("week");
  const [activeTab, setActiveTab] = useState<DashboardTabId>("keuangan");
  const [exportOpen, setExportOpen] = useState(false);

  // Overview state (mode mock langsung sinkron; mode API memuat dari backend)
  const [overview, setOverview] = useState<DashboardOverviewData | null>(() =>
    env.dataSource === "mock"
      ? getMockDashboardOverview(
          {
            period: "this_month",
            year: defaultYear,
            fromDate: `${safeTodayKey.slice(0, 7)}-01`,
            toDate: safeTodayKey,
          },
          "week",
          safeTodayKey,
        )
      : null,
  );
  const [overviewLoading, setOverviewLoading] = useState(
    env.dataSource !== "mock",
  );
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [reloadCounter, setReloadCounter] = useState(0);

  // Lazy-load state untuk Tab 4 (Prediksi Produksi — tidak terikat Filter Periode historis)
  const [forecastData, setForecastData] = useState<DemandForecastData | null>(
    null,
  );
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastError, setForecastError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadOverview() {
      setOverviewLoading(true);
      setOverviewError(null);
      try {
        const result = await fetchDashboardOverview(
          periodFilter,
          granularity,
          safeTodayKey,
        );
        if (!cancelled) {
          setOverview(result);
        }
      } catch (error) {
        if (!cancelled) {
          setOverviewError(
            error instanceof Error
              ? error.message
              : "Gagal memuat ringkasan dashboard. Silakan coba muat ulang.",
          );
        }
      } finally {
        if (!cancelled) {
          setOverviewLoading(false);
        }
      }
    }
    void loadOverview();
    return () => {
      cancelled = true;
    };
  }, [periodFilter, granularity, safeTodayKey, reloadCounter]);

  const loadForecast = useCallback(async () => {
    setForecastLoading(true);
    setForecastError(null);
    try {
      const result = await fetchDemandForecast(safeTodayKey);
      setForecastData(result);
    } catch {
      setForecastError(
        "Layanan prediksi produksi sedang tidak tersedia. Data penjualan, arus kas, produk, dan ulasan di tab lain tetap aman digunakan.",
      );
    } finally {
      setForecastLoading(false);
    }
  }, [safeTodayKey]);

  function handleTabChange(nextTabId: string) {
    const next = nextTabId as DashboardTabId;
    setActiveTab(next);
    if (next === "prediksi" && !forecastData && !forecastLoading) {
      void loadForecast();
    }
  }

  return (
    <div className="space-y-5">
      {/* Header Dashboard & Aksi Cepat Owner */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="type-heading text-ink">Dashboard</h1>
          <p className="mt-1 type-secondary text-muted">
            Ringkasan kondisi penjualan, arus kas, produk terlaris, dan ulasan
            pelanggan Adis Kirani Bakery.
          </p>
        </div>

        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-2.5">
          <Link
            href="/superadmin/keuangan/pemasukan"
            className="hit-target col-span-2 inline-flex items-center justify-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover sm:col-span-1"
          >
            <Plus aria-hidden="true" className="size-4 shrink-0" />
            <span>Catat Penjualan</span>
          </Link>
          <Link
            href="/superadmin/stok"
            className="hit-target inline-flex items-center justify-center gap-1.5 rounded-control border border-ink/20 bg-surface-card px-3 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle sm:px-4"
          >
            <Truck aria-hidden="true" className="size-4 shrink-0 text-secondary" />
            <span>Kirim Stok</span>
          </Link>
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="hit-target inline-flex items-center justify-center gap-1.5 rounded-control border border-secondary/40 bg-surface-card px-3 type-secondary font-bold text-secondary transition-colors duration-150 hover:bg-secondary hover:text-cream sm:px-4"
          >
            <Download aria-hidden="true" className="size-4 shrink-0" />
            <span>Ekspor Laporan</span>
          </button>
        </div>
      </header>

      {/* Banner Error API bila gagal/timeout */}
      {overviewError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-danger/30 bg-danger/5 px-4 py-3 text-ink"
        >
          <p className="inline-flex items-center gap-2 type-secondary font-bold text-danger">
            <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
            <span>{overviewError}</span>
          </p>
          <ConfirmPulseButton
            type="button"
            pulseTone="primary"
            onClick={() => setReloadCounter((c) => c + 1)}
            className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-3.5 type-meta font-bold text-cream hover:bg-primary-hover"
          >
            <RefreshCw aria-hidden="true" className="size-3.5" />
            <span>Muat ulang</span>
          </ConfirmPulseButton>
        </div>
      )}

      {/* Skeleton saat muat awal mode API */}
      {!overview ? (
        overviewLoading ? (
          <DashboardShellSkeleton kpiCount={5} rowCount={4} />
        ) : null
      ) : (
        <div
          aria-busy={overviewLoading}
          className={
            overviewLoading
              ? "space-y-5 opacity-75 transition-opacity duration-150"
              : "space-y-5 transition-opacity duration-150"
          }
        >
          {/* Filter Periode Global Tunggal */}
          <PeriodFilterBar
            filter={periodFilter}
            meta={overview.meta}
            todayKey={safeTodayKey}
            onChange={setPeriodFilter}
          />

          {/* Baris KPI Tetap (2 Grup + 1 Kartu Mandiri) */}
          <KpiOverviewRow kpis={overview.kpiGroups} filter={periodFilter} />

          {/* Area Visual 4 Tab */}
          <Tabs
            label="Kategori analitik dashboard owner"
            variant="underline"
            defaultTabId="keuangan"
            activeTabId={activeTab}
            onTabChange={handleTabChange}
            tabs={[
              {
                id: "keuangan",
                label: "Pemasukan & Pengeluaran",
                icon: <Wallet className="size-4" />,
                content: (
                  <TabFinanceView
                    overview={overview}
                    filter={periodFilter}
                    granularity={granularity}
                    todayKey={safeTodayKey}
                    onGranularityChange={setGranularity}
                  />
                ),
              },
              {
                id: "produk",
                label: "Produk & Snackbox",
                icon: <Package className="size-4" />,
                content: (
                  <TabProductView
                    overview={overview}
                    filter={periodFilter}
                    todayKey={safeTodayKey}
                  />
                ),
              },
              {
                id: "ulasan",
                label: "Ulasan & Rating",
                icon: <MessageSquareQuote className="size-4" />,
                content: (
                  <TabFeedbackView
                    overview={overview}
                    filter={periodFilter}
                    todayKey={safeTodayKey}
                  />
                ),
              },
              {
                id: "prediksi",
                label: "Prediksi Produksi",
                icon: <CalendarRange className="size-4" />,
                content: (
                  <TabForecastView
                    forecast={forecastData}
                    loading={forecastLoading}
                    errorMessage={forecastError}
                    onReload={() => {
                      void loadForecast();
                    }}
                  />
                ),
              },
            ]}
          />
        </div>
      )}

      <FinanceExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        defaultPeriodType={periodFilter.period === "year" ? "YEARLY" : "MONTHLY"}
      />
    </div>
  );
}
