"use client";

import {
  CalendarRange,
  MessageSquareQuote,
  Package,
  Plus,
  Truck,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { Tabs } from "@/components/ui/tabs";
import { useSuperadminStore } from "../context/superadmin-store";
import { KpiOverviewRow } from "../dashboard/components/kpi-overview-row";
import { PeriodFilterBar } from "../dashboard/components/period-filter-bar";
import { TabFeedbackView } from "../dashboard/components/tab-feedback-view";
import { TabFinanceView } from "../dashboard/components/tab-finance-view";
import { TabForecastView } from "../dashboard/components/tab-forecast-view";
import { TabProductView } from "../dashboard/components/tab-product-view";
import {
  getMockDemandForecast,
  getMockDashboardOverview,
} from "../dashboard/mock-engine";
import type {
  DashboardPeriodFilter,
  DashboardTabId,
  DemandForecastData,
  TrendGranularity,
} from "../dashboard/types";

/**
 * Overall Dashboard Owner (`/superadmin`)
 * Menggabungkan Filter Periode Global Tunggal, 5 KPI terkelompok (2 grup + 1 kartu mandiri),
 * serta 4 Tab Analitik & Prediksi Produksi lintas 7 dataset.
 * Saat ini menggunakan agregator data mock + fallback terstruktur sambil menunggu
 * endpoint `/api/v1/reports/dashboard-overview*` dari tim Backend.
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

  // Lazy-load state untuk Tab 4 (Prediksi Produksi — tidak terikat filter periode historis)
  const [forecastData, setForecastData] = useState<DemandForecastData | null>(
    null,
  );
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastError, setForecastError] = useState<string | null>(null);

  const overview = useMemo(
    () => getMockDashboardOverview(periodFilter, granularity, safeTodayKey),
    [periodFilter, granularity, safeTodayKey],
  );

  const loadForecast = useCallback(() => {
    setForecastLoading(true);
    setForecastError(null);
    // Simulasi muat ulang ringan di sisi client agar transisi lazy-load terasa alami & responsif
    window.setTimeout(() => {
      try {
        const result = getMockDemandForecast(safeTodayKey);
        setForecastData(result);
        setForecastError(null);
      } catch {
        setForecastError(
          "Layanan prediksi produksi sedang tidak tersedia. Data penjualan dan keuangan di tab lain tetap aman digunakan.",
        );
      } finally {
        setForecastLoading(false);
      }
    }, 180);
  }, [safeTodayKey]);

  function handleTabChange(nextTabId: string) {
    const next = nextTabId as DashboardTabId;
    setActiveTab(next);
    if (next === "prediksi" && !forecastData && !forecastLoading) {
      loadForecast();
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

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/superadmin/keuangan/pemasukan"
            className="hit-target inline-flex items-center justify-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover"
          >
            <Plus aria-hidden="true" className="size-4 shrink-0" />
            <span>Catat Penjualan</span>
          </Link>
          <Link
            href="/superadmin/stok"
            className="hit-target inline-flex items-center justify-center gap-1.5 rounded-control border border-ink/20 bg-surface-card px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
          >
            <Truck aria-hidden="true" className="size-4 shrink-0 text-secondary" />
            <span>Kirim Stok</span>
          </Link>
        </div>
      </header>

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
                onReload={loadForecast}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
