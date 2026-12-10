"use client";

import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarDays,
  Database,
  Info,
  Package,
  Receipt,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { Tabs } from "@/components/ui/tabs";
import { formatEventDateRangeShort } from "@/features/spg/lib/format-spg";
import { formatRupiah } from "@/lib/format";
import { useSuperadminStore } from "../context/superadmin-store";
import type { SalesChannel } from "../types";

const CHANNEL_LABELS: Record<SalesChannel, string> = {
  EVENT: "Event Booth",
  TRANSMART: "Transmart",
  WHATSAPP: "WhatsApp / B2B",
  GOFOOD: "GoFood",
  GRABFOOD: "GrabFood",
  SHOPEEFOOD: "ShopeeFood",
};

export function SuperadminDashboardView() {
  const {
    todayKey,
    incomes,
    expenses,
    events,
    stockDeliveries,
    pendingTestimonialCount,
    auditLogs,
  } = useSuperadminStore();

  // KPI Keuangan Dinamis (hanya status POSTED)
  const financeStats = useMemo(() => {
    const postedIncomes = incomes.filter((i) => i.status === "POSTED");
    const postedExpenses = expenses.filter((e) => e.status === "POSTED");

    const totalRevenue = postedIncomes.reduce((s, i) => s + i.totalAmount, 0);
    const totalEstimatedHpp = postedIncomes.reduce(
      (s, i) => s + i.estimatedHppTotal,
      0,
    );
    const estimatedGrossProfit = totalRevenue - totalEstimatedHpp;
    const totalExpense = postedExpenses.reduce((s, e) => s + e.amount, 0);
    const totalUnits = postedIncomes.reduce((s, i) => s + i.quantity, 0);

    return {
      totalRevenue,
      estimatedGrossProfit,
      totalExpense,
      txCount: postedIncomes.length,
      totalUnits,
    };
  }, [incomes, expenses]);

  // Breakdown Omzet per Kanal (Dinamis)
  const channelBreakdown = useMemo(() => {
    const totals = new Map<SalesChannel, { amount: number; count: number }>();
    for (const inc of incomes) {
      if (inc.status !== "POSTED") continue;
      const cur = totals.get(inc.channel) ?? { amount: 0, count: 0 };
      cur.amount += inc.totalAmount;
      cur.count += 1;
      totals.set(inc.channel, cur);
    }
    const items = [...totals.entries()]
      .map(([channel, val]) => ({
        channel,
        label: CHANNEL_LABELS[channel],
        amount: val.amount,
        count: val.count,
      }))
      .sort((a, b) => b.amount - a.amount);

    const maxAmount = Math.max(1, ...items.map((i) => i.amount));
    return { items, maxAmount };
  }, [incomes]);

  // Tren Pemasukan vs Pengeluaran per Tanggal (Dinamis)
  const dailyTrend = useMemo(() => {
    const map = new Map<string, { income: number; expense: number }>();
    for (const inc of incomes) {
      if (inc.status !== "POSTED") continue;
      const cur = map.get(inc.dateKey) ?? { income: 0, expense: 0 };
      cur.income += inc.totalAmount;
      map.set(inc.dateKey, cur);
    }
    for (const exp of expenses) {
      if (exp.status !== "POSTED") continue;
      const cur = map.get(exp.dateKey) ?? { income: 0, expense: 0 };
      cur.expense += exp.amount;
      map.set(exp.dateKey, cur);
    }
    const entries = [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-5)
      .map(([dateKey, vals]) => ({
        dateKey,
        shortLabel: dateKey.slice(5).split("-").reverse().join("/"),
        ...vals,
      }));
    const maxVal = Math.max(
      1,
      ...entries.flatMap((e) => [e.income, e.expense]),
    );
    return { entries, maxVal };
  }, [incomes, expenses]);

  // Event Aktif & Performa SPG Ditugaskan
  const activeEventMonitor = useMemo(() => {
    return events.flatMap((evt) =>
      evt.periods
        .filter((p) => {
          const start = p.startsAt.slice(0, 10);
          const end = p.endsAt.slice(0, 10);
          return start <= todayKey && todayKey < end;
        })
        .map((period) => ({
          event: evt,
          period,
        })),
    );
  }, [events, todayKey]);

  const discrepancyCount = useMemo(
    () => stockDeliveries.filter((d) => d.status === "NEEDS_REVIEW").length,
    [stockDeliveries],
  );
  const inTransitCount = useMemo(
    () => stockDeliveries.filter((d) => d.status === "IN_TRANSIT").length,
    [stockDeliveries],
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="type-heading text-ink">Dashboard Owner</h1>
          <p className="mt-1 type-secondary text-muted">
            Ringkasan keuangan operasional, performa SPG di event aktif, dan
            analitik bisnis AK Bakery.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/superadmin/keuangan/pemasukan"
            className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover"
          >
            Catat Penjualan
          </Link>
          <Link
            href="/superadmin/stok"
            className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
          >
            <Truck aria-hidden="true" className="size-4" />
            Kirim Stok
          </Link>
        </div>
      </div>

      {/* Peringatan Tindak Lanjut Mendesak (Selisih Stok / Testimoni Pending) */}
      {(discrepancyCount > 0 || pendingTestimonialCount > 0) && (
        <section
          aria-label="Perlu perhatian segera"
          className="rounded-panel border-2 border-warning bg-surface-warm p-4"
        >
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-2.5">
              <AlertTriangle
                aria-hidden="true"
                className="size-5 shrink-0 text-primary"
              />
              <div>
                <p className="type-secondary font-bold text-ink">
                  Item operasional perlu ditinjau segera
                </p>
                <p className="mt-0.5 type-meta text-ink">
                  {discrepancyCount > 0
                    ? `${discrepancyCount} kiriman stok dilaporkan selisih oleh SPG`
                    : ""}
                  {discrepancyCount > 0 && pendingTestimonialCount > 0
                    ? " · "
                    : ""}
                  {pendingTestimonialCount > 0
                    ? `${pendingTestimonialCount} testimoni pelanggan menunggu tinjauan`
                    : ""}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {discrepancyCount > 0 && (
                <Link
                  href="/superadmin/stok"
                  className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-3.5 type-meta font-bold text-cream hover:bg-primary-hover"
                >
                  Tinjau Selisih Stok
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </Link>
              )}
              {pendingTestimonialCount > 0 && (
                <Link
                  href="/superadmin/testimoni"
                  className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/50 bg-surface-card px-3.5 type-meta font-bold text-ink hover:bg-surface-subtle"
                >
                  Tinjau Testimoni
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </Link>
              )}
            </div>
          </div>
        </section>
      )}

      {/* KPI Utama Dinamis (2 kolom mobile, 4 kolom xl) — konsisten sans-serif + ikon pembeda */}
      <section aria-label="Ringkasan kinerja keuangan">
        <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
          <div className="rounded-panel bg-primary p-4 text-cream">
            <p className="flex items-center gap-2 type-meta font-bold text-cream/90">
              <span
                aria-hidden="true"
                className="grid size-7 shrink-0 place-items-center rounded-full bg-cream/15 text-cream"
              >
                <Wallet className="size-4" />
              </span>
              <span>Total Pemasukan</span>
            </p>
            <p className="mt-2 text-lg font-bold leading-tight tabular-nums md:text-2xl">
              {formatRupiah(financeStats.totalRevenue)}
            </p>
            <p className="mt-1 type-meta tabular-nums text-cream/85">
              {financeStats.txCount} transaksi aktif
            </p>
          </div>

          <div className="rounded-panel border border-ink/15 bg-surface-card p-4">
            <p className="flex items-center gap-2 type-meta font-bold text-muted">
              <span
                aria-hidden="true"
                className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-subtle text-success"
              >
                <TrendingUp className="size-4" />
              </span>
              <span>Estimasi Laba Kotor</span>
            </p>
            <p className="mt-2 text-lg font-bold leading-tight tabular-nums text-success md:text-2xl">
              {formatRupiah(financeStats.estimatedGrossProfit)}
            </p>
            <p className="mt-1 type-meta text-muted">
              HPP tetap (bukan laba bersih)
            </p>
          </div>

          <div className="rounded-panel border border-ink/15 bg-surface-card p-4">
            <p className="flex items-center gap-2 type-meta font-bold text-muted">
              <span
                aria-hidden="true"
                className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-subtle text-primary"
              >
                <Receipt className="size-4" />
              </span>
              <span>Total Pengeluaran</span>
            </p>
            <p className="mt-2 text-lg font-bold leading-tight tabular-nums text-ink md:text-2xl">
              {formatRupiah(financeStats.totalExpense)}
            </p>
            <p className="mt-1 type-meta text-muted">
              Catatan aktif (non-void)
            </p>
          </div>

          <div className="rounded-panel border border-ink/15 bg-surface-card p-4">
            <p className="flex items-center gap-2 type-meta font-bold text-muted">
              <span
                aria-hidden="true"
                className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-subtle text-secondary"
              >
                <Package className="size-4" />
              </span>
              <span>Volume Terjual &amp; Kirim</span>
            </p>
            <p className="mt-2 text-lg font-bold leading-tight tabular-nums text-ink md:text-2xl">
              {financeStats.totalUnits}{" "}
              <span className="type-secondary font-normal text-muted">pcs</span>
            </p>
            <p className="mt-1 type-meta tabular-nums text-muted">
              {inTransitCount} kiriman stok menunggu SPG
            </p>
          </div>
        </div>

        {/* Catatan Kejujuran Data Keuangan sesuai SRS KU-10 & DB-06 */}
        <p className="mt-2.5 flex items-center gap-1.5 type-meta text-muted">
          <Info aria-hidden="true" className="size-4 shrink-0" />
          <span>
            Estimasi laba kotor dihitung dari selisih omzet aktif terhadap HPP
            produk saat ini; biaya komisi aplikasi, promo, dan retur belum
            diperhitungkan.
          </span>
        </p>
      </section>

      {/* Pemantauan Performa SPG di Event Aktif */}
      <section
        aria-labelledby="spg-monitor-heading"
        className="rounded-panel border border-ink/15 bg-surface-card p-4 md:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/12 pb-3.5">
          <div>
            <h2 id="spg-monitor-heading" className="type-label text-ink">
              Pemantauan Performa SPG di Event Aktif
            </h2>
            <p className="mt-0.5 type-meta text-muted">
              Pantau pencapaian penjualan, sisa stok booth, dan status
              konfirmasi tiap SPG yang sedang bertugas.
            </p>
          </div>
          <Link
            href="/superadmin/event"
            className="inline-flex items-center gap-1 type-secondary font-bold text-primary underline underline-offset-4 hover:text-primary-hover"
          >
            Kelola Event & Penugasan
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>

        {activeEventMonitor.length === 0 ? (
          <div className="py-8 text-center">
            <p className="type-secondary font-bold text-ink">
              Tidak ada event aktif hari ini
            </p>
            <p className="mt-1 type-meta text-muted">
              Tambahkan periode jadwal baru atau tugaskan SPG di menu Event &amp;
              SPG.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {activeEventMonitor.map(({ event, period }) => (
              <div
                key={period.id}
                className="rounded-panel border border-ink/15 bg-surface-subtle p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-secondary px-2.5 py-0.5 type-meta font-bold text-cream">
                        Sedang Berlangsung
                      </span>
                      <span className="inline-flex items-center gap-1 type-meta text-muted">
                        <CalendarDays aria-hidden="true" className="size-3.5" />
                        {formatEventDateRangeShort(
                          period.startsAt,
                          period.endsAt,
                        )}
                      </span>
                    </div>
                    <h3 className="mt-1.5 type-label text-ink">{event.name}</h3>
                    <p className="type-meta text-muted">{period.location}</p>
                  </div>

                  <span className="inline-flex items-center gap-1.5 rounded-full border border-ink/20 bg-surface-card px-3 py-1 type-meta font-bold tabular-nums text-ink">
                    <Users aria-hidden="true" className="size-3.5 text-primary" />
                    {period.assignments.length} SPG bertugas
                  </span>
                </div>

                {period.assignments.length === 0 ? (
                  <p className="mt-3 rounded-control border border-ink/15 bg-surface-card px-3.5 py-3 type-secondary text-muted">
                    Belum ada SPG yang ditugaskan pada periode ini.
                  </p>
                ) : (
                  <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                    {period.assignments.map((asg) => (
                      <div
                        key={asg.id}
                        className="rounded-control border border-ink/15 bg-surface-card p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="type-secondary font-bold text-ink">
                            {asg.spgName}
                          </p>
                          {asg.pendingConfirmations > 0 ? (
                            <span className="rounded-full bg-warning px-2.5 py-0.5 type-meta font-bold tabular-nums text-ink">
                              {asg.pendingConfirmations} stok menunggu
                            </span>
                          ) : (
                            <span className="rounded-full bg-surface-subtle px-2.5 py-0.5 type-meta font-bold text-success">
                              Stok sinkron
                            </span>
                          )}
                        </div>

                        <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-ink/10 pt-2.5">
                          <div>
                            <dt className="type-meta text-muted">Omzet</dt>
                            <dd className="mt-0.5 type-secondary font-bold tabular-nums text-primary">
                              {formatRupiah(asg.revenue)}
                            </dd>
                          </div>
                          <div>
                            <dt className="type-meta text-muted">Terjual</dt>
                            <dd className="mt-0.5 type-secondary font-bold tabular-nums text-ink">
                              {asg.itemsSold} pcs
                            </dd>
                            <dd className="type-meta tabular-nums text-muted">
                              {asg.salesCount} transaksi
                            </dd>
                          </div>
                          <div>
                            <dt className="type-meta text-muted">Sisa stok</dt>
                            <dd className="mt-0.5 inline-flex items-center gap-1 type-secondary font-bold tabular-nums text-ink">
                              <Package
                                aria-hidden="true"
                                className="size-3.5 text-secondary"
                              />
                              {asg.remainingStockPcs} pcs
                            </dd>
                          </div>
                        </dl>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Grafik Dinamis Operasional (Berubah Real-Time Mengikuti Mutasi Data) */}
      <section
        aria-label="Grafik tren keuangan operasional"
        className="grid grid-cols-1 gap-4 xl:grid-cols-2"
      >
        {/* Chart 1: Omzet per Kanal */}
        <div className="rounded-panel border border-ink/15 bg-surface-card p-4 md:p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="type-label text-ink">Omzet per Kanal Penjualan</h2>
              <p className="type-meta text-muted">
                Otomatis diperbarui saat transaksi pemasukan dicatat atau
                dibatalkan.
              </p>
            </div>
            <BarChart3
              aria-hidden="true"
              className="size-5 shrink-0 text-primary"
            />
          </div>

          <div className="mt-4 space-y-3">
            {channelBreakdown.items.length === 0 ? (
              <p className="py-6 text-center type-secondary text-muted">
                Belum ada pemasukan aktif.
              </p>
            ) : (
              channelBreakdown.items.map((item) => {
                const ratio = Math.max(
                  0.04,
                  item.amount / channelBreakdown.maxAmount,
                );
                return (
                  <div key={item.channel} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="type-secondary font-bold text-ink">
                        {item.label}{" "}
                        <span className="font-normal text-muted">
                          ({item.count} transaksi)
                        </span>
                      </span>
                      <span className="type-secondary font-bold tabular-nums text-ink">
                        {formatRupiah(item.amount)}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                      <div
                        className="h-full origin-left rounded-full bg-primary transition-transform duration-300 motion-reduce:transition-none"
                        style={{ transform: `scaleX(${ratio})` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Chart 2: Pemasukan vs Pengeluaran per Hari (SVG) */}
        <div className="rounded-panel border border-ink/15 bg-surface-card p-4 md:p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="type-label text-ink">
                Pemasukan vs Pengeluaran Harian
              </h2>
              <p className="type-meta text-muted">
                Perbandingan arus kas aktif dari 5 tanggal terakhir yang
                tercatat.
              </p>
            </div>
            <TrendingUp
              aria-hidden="true"
              className="size-5 shrink-0 text-secondary"
            />
          </div>

          <div className="mt-3 flex items-center gap-4 type-meta text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2.5 rounded-full bg-primary"
              />
              Pemasukan
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2.5 rounded-full bg-secondary"
              />
              Pengeluaran
            </span>
          </div>

          {dailyTrend.entries.length === 0 ? (
            <p className="py-8 text-center type-secondary text-muted">
              Belum ada data arus kas.
            </p>
          ) : (
            <div className="mt-4">
              <svg
                viewBox="0 0 420 175"
                role="img"
                aria-label="Grafik perbandingan pemasukan dan pengeluaran harian"
                className="h-44 w-full"
              >
                <line
                  x1="12"
                  y1="145"
                  x2="408"
                  y2="145"
                  stroke="currentColor"
                  strokeOpacity="0.18"
                />
                {dailyTrend.entries.map((entry, index) => {
                  const slotW = 396 / dailyTrend.entries.length;
                  const baseX = 12 + index * slotW + slotW / 2;
                  const incH = Math.max(
                    4,
                    Math.round((entry.income / dailyTrend.maxVal) * 120),
                  );
                  const expH = Math.max(
                    4,
                    Math.round((entry.expense / dailyTrend.maxVal) * 120),
                  );

                  return (
                    <g key={entry.dateKey}>
                      <rect
                        x={baseX - 20}
                        y={145 - incH}
                        width="18"
                        height={incH}
                        rx="4"
                        aria-label={`${entry.shortLabel} Pemasukan ${formatRupiah(entry.income)}`}
                        className="fill-primary"
                      />
                      <rect
                        x={baseX + 2}
                        y={145 - expH}
                        width="18"
                        height={expH}
                        rx="4"
                        aria-label={`${entry.shortLabel} Pengeluaran ${formatRupiah(entry.expense)}`}
                        className="fill-secondary"
                      />
                      <text
                        x={baseX}
                        y="164"
                        textAnchor="middle"
                        className="fill-muted text-[11px] font-semibold"
                      >
                        {entry.shortLabel}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>
      </section>

      {/* Panel Integrasi Analitik Data Science (Backend API Placeholder — selaras data-science/dashboard/) */}
      <section
        aria-labelledby="ds-analytics-heading"
        className="rounded-panel border border-ink/15 bg-surface-card p-4 md:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="ds-analytics-heading" className="type-label text-ink">
                Analitik Lanjutan &amp; Prediksi Penjualan (Data Science)
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full border border-ink/25 bg-surface-subtle px-2.5 py-0.5 type-meta font-bold text-ink">
                <Database aria-hidden="true" className="size-3 text-primary" />
                Siap Integrasi API Backend
              </span>
            </div>
            <p className="mt-1 type-meta text-muted">
              Struktur metrik diselaraskan dengan pipeline analitik{" "}
              <code className="font-bold text-ink">data-science/dashboard</code>{" "}
              (Transmart, Event &amp; Kategori, Prediksi Mingguan W-TUE). Data
              akan diisi otomatis dari endpoint FastAPI.
            </p>
          </div>
        </div>

        <div className="mt-4">
          <Tabs
            label="Kategori analitik data science"
            defaultTabId="transmart"
            variant="underline"
            tabs={[
              {
                id: "transmart",
                label: "Transmart",
                content: (
                  <div className="space-y-4 rounded-panel border border-dashed border-ink/30 bg-surface-subtle p-4 md:p-5">
                    <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
                      {[
                        {
                          label: "Total Unit Terjual",
                          sub: "Semua cabang Transmart",
                        },
                        { label: "Total Omzet Bersih", sub: "Periode terpilih" },
                        {
                          label: "Estimasi Laba Kotor",
                          sub: "HPP tetap, belum potong retur",
                        },
                        {
                          label: "Tren 4 Pekan Terakhir",
                          sub: "Perubahan dibanding 4 pekan lalu",
                        },
                        {
                          label: "Cabang Paling Produktif",
                          sub: "Kontribusi tertinggi",
                        },
                      ].map((slot) => (
                        <div
                          key={slot.label}
                          className="rounded-control border border-ink/15 bg-surface-card p-3"
                        >
                          <p className="type-meta font-bold text-muted">
                            {slot.label}
                          </p>
                          <p className="mt-2 text-lg font-bold text-muted">
                            –
                          </p>
                          <p className="mt-1 type-meta text-muted">{slot.sub}</p>
                        </div>
                      ))}
                    </div>
                    <p className="type-meta text-muted">
                      Placeholder grafik{" "}
                      <strong>Timeline Mingguan (W-TUE)</strong> dan peringkat
                      cabang Transmart akan terhubung ke endpoint{" "}
                      <code className="font-bold text-ink">
                        GET /api/v1/analytics/transmart
                      </code>
                      .
                    </p>
                  </div>
                ),
              },
              {
                id: "event-kategori",
                label: "Event & Kategori",
                content: (
                  <div className="rounded-panel border border-dashed border-ink/30 bg-surface-subtle p-4 md:p-5">
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                      {[
                        "Perbandingan Kinerja Event per Lokasi",
                        "Kontribusi Kategori Produk (Salt Bread, Roti Manis, Sourdough, Loaf)",
                        "Produk Terlaris per Periode Event",
                      ].map((title) => (
                        <div
                          key={title}
                          className="rounded-control border border-ink/15 bg-surface-card p-4"
                        >
                          <p className="type-secondary font-bold text-ink">
                            {title}
                          </p>
                          <p className="mt-2 type-meta text-muted">
                            Menunggu data agregasi historis dari endpoint{" "}
                            <code className="font-bold text-ink">
                              GET /api/v1/analytics/events
                            </code>
                            .
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                ),
              },
              {
                id: "prediksi",
                label: "Prediksi Mingguan (W-TUE)",
                content: (
                  <div className="rounded-panel border border-dashed border-ink/30 bg-surface-subtle p-4 md:p-5">
                    <div className="rounded-control border border-ink/15 bg-surface-card p-4">
                      <p className="type-secondary font-bold text-ink">
                        Prediksi Permintaan Mingguan (Periode Rabu–Selasa /
                        W-TUE)
                      </p>
                      <p className="mt-1 type-meta text-muted">
                        Menampilkan proyeksi kebutuhan produksi 4 pekan ke depan
                        per kategori produk beserta rentang ketidakpastian.
                        Terhubung ke endpoint{" "}
                        <code className="font-bold text-ink">
                          GET /api/v1/analytics/forecast
                        </code>
                        .
                      </p>
                      <p className="mt-3 rounded-control bg-surface-warm px-3 py-2 type-meta text-ink">
                        <strong>
                          Catatan keterbatasan data (SRS DB-08/DB-14):
                        </strong>{" "}
                        Hasil prediksi merupakan alat bantu perencanaan produksi
                        dan harus disesuaikan kembali bila ada pesanan Snack Box
                        B2B mendadak atau event baru.
                      </p>
                    </div>
                  </div>
                ),
              },
            ]}
          />
        </div>
      </section>

      {/* Aktivitas Audit Log Terbaru */}
      <section
        aria-labelledby="recent-audit-heading"
        className="rounded-panel border border-ink/15 bg-surface-card p-4 md:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/12 pb-3">
          <div>
            <h2 id="recent-audit-heading" className="type-label text-ink">
              Aktivitas Terbaru (Audit Log)
            </h2>
            <p className="type-meta text-muted">
              5 pencatatan perubahan terakhir lintas Owner, Admin, dan SPG.
            </p>
          </div>
          <Link
            href="/superadmin/audit-log"
            className="inline-flex items-center gap-1 type-secondary font-bold text-primary underline underline-offset-4 hover:text-primary-hover"
          >
            Lihat Semua Audit Log
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>

        <ul className="mt-3 divide-y divide-ink/10">
          {auditLogs.slice(0, 5).map((log) => (
            <li
              key={log.id}
              className="flex flex-col gap-1 py-2.5 md:flex-row md:items-center md:justify-between md:gap-4"
            >
              <div className="min-w-0">
                <p className="type-secondary font-bold text-ink">
                  {log.summary}
                </p>
                <p className="type-meta text-muted">
                  {log.actorName} ({log.actorRole}) · Modul {log.module}
                </p>
              </div>
              <span className="shrink-0 type-meta tabular-nums text-muted">
                {log.occurredAt.slice(0, 16).replace("T", " ")} WIB
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
