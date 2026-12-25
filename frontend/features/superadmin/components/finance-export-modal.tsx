"use client";

import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Info,
  Loader2,
  Receipt,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { cn } from "@/lib/cn";
import { env } from "@/lib/env";
import { formatRupiah } from "@/lib/format";
import {
  fetchServerFinancialSummary,
  type ServerFinancialSummaryResponse,
} from "../api";
import { useSuperadminStore } from "../context/superadmin-store";
import { exportFinanceReportExcel } from "../lib/finance-export/export-excel";
import { exportFinanceReportPdf } from "../lib/finance-export/export-pdf";
import {
  MAX_EXPORT_RANGE_DAYS,
  MONTH_NAMES_ID,
  addDaysDateKey,
  buildFinanceReportData,
  daysBetweenInclusive,
  fetchFinanceRecordsForPeriod,
  resolveReportPeriod,
  type ExportFileFormat,
  type ReportPeriodType,
} from "../lib/finance-export/report-builder";
import { FormModalDialog } from "./confirm-dialog";

interface FinanceExportModalProps {
  open: boolean;
  onClose: () => void;
  defaultPeriodType?: ReportPeriodType;
  onExportSuccess?: (message: string) => void;
}

const PERIOD_TYPE_OPTIONS: Array<{ value: ReportPeriodType; label: string }> = [
  { value: "WEEKLY", label: "Mingguan" },
  { value: "MONTHLY", label: "Bulanan" },
  { value: "YEARLY", label: "Tahunan" },
  { value: "CUSTOM", label: "Kustom" },
];

function formatSignedRupiahShort(amount: number): string {
  if (amount < 0) return `-${formatRupiah(Math.abs(amount))}`;
  return formatRupiah(amount);
}

/**
 * Modal Ekspor Laporan Keuangan Profesional (PDF & Excel Multi-Sheet)
 * untuk pencatatan Mingguan, Bulanan, Tahunan, dan Kustom AK Bakery.
 */
export function FinanceExportModal({
  open,
  onClose,
  defaultPeriodType = "MONTHLY",
  onExportSuccess,
}: FinanceExportModalProps) {
  const { todayKey, profile, incomes, expenses } = useSuperadminStore();
  const safeToday =
    todayKey ||
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(
      new Date(),
    );
  const currentYear = Number(safeToday.slice(0, 4)) || 2026;
  const currentMonth = Number(safeToday.slice(5, 7)) || 12;

  const yearChoices = useMemo(() => {
    const years = new Set<number>([currentYear - 2, currentYear - 1, currentYear, currentYear + 1]);
    for (const inc of incomes) {
      const y = Number(inc.dateKey.slice(0, 4));
      if (y >= 2020 && y <= 2100) years.add(y);
    }
    for (const exp of expenses) {
      const y = Number(exp.dateKey.slice(0, 4));
      if (y >= 2020 && y <= 2100) years.add(y);
    }
    return [...years].sort((a, b) => b - a);
  }, [currentYear, incomes, expenses]);

  const [periodType, setPeriodType] =
    useState<ReportPeriodType>(defaultPeriodType);
  const [weekAnchorDate, setWeekAnchorDate] = useState(safeToday);
  const [monthYear, setMonthYear] = useState(currentYear);
  const [monthNumber, setMonthNumber] = useState(currentMonth);
  const [yearNumber, setYearNumber] = useState(currentYear);
  const [customFrom, setCustomFrom] = useState(`${safeToday.slice(0, 7)}-01`);
  const [customTo, setCustomTo] = useState(safeToday);
  const [includeVoided, setIncludeVoided] = useState(true);
  const [format, setFormat] = useState<ExportFileFormat>("PDF");

  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastSuccess, setLastSuccess] = useState<string | null>(null);
  const [liveServerSummary, setLiveServerSummary] =
    useState<ServerFinancialSummaryResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const resolvedPeriod = useMemo(
    () =>
      resolveReportPeriod({
        type: periodType,
        weekAnchorDate: weekAnchorDate || safeToday,
        monthYear,
        monthNumber,
        yearNumber,
        customFrom: customFrom || safeToday,
        customTo: customTo || safeToday,
      }),
    [
      periodType,
      weekAnchorDate,
      monthYear,
      monthNumber,
      yearNumber,
      customFrom,
      customTo,
      safeToday,
    ],
  );

  const customRangeDays = useMemo(
    () => daysBetweenInclusive(resolvedPeriod.fromDate, resolvedPeriod.toDate),
    [resolvedPeriod.fromDate, resolvedPeriod.toDate],
  );
  const isRangeTooLong =
    periodType === "CUSTOM" && customRangeDays > MAX_EXPORT_RANGE_DAYS;

  // Di mode API, ambil pratinjau angka riil langsung dari /reports/financial-summary
  useEffect(() => {
    if (!open || env.dataSource !== "api" || isRangeTooLong) return;
    let cancelled = false;
    async function loadSummary() {
      setPreviewLoading(true);
      try {
        const res = await fetchServerFinancialSummary(
          resolvedPeriod.fromDate,
          resolvedPeriod.toDate,
        );
        if (!cancelled) setLiveServerSummary(res);
      } catch {
        if (!cancelled) setLiveServerSummary(null);
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }
    void loadSummary();
    return () => {
      cancelled = true;
    };
  }, [open, resolvedPeriod.fromDate, resolvedPeriod.toDate, isRangeTooLong]);

  // Pratinjau langsung berbasis data saat ini / server summary agar Owner dapat memverifikasi periode sebelum mengunduh
  const previewReport = useMemo(
    () =>
      buildFinanceReportData({
        period: resolvedPeriod,
        incomes,
        expenses,
        preparedBy: profile.fullName,
        includeVoided,
        serverFinancialSummary:
          env.dataSource === "api" ? liveServerSummary : null,
      }),
    [
      resolvedPeriod,
      incomes,
      expenses,
      profile.fullName,
      includeVoided,
      liveServerSummary,
    ],
  );

  const hasAnyRecord =
    env.dataSource === "api"
      ? previewLoading ||
        previewReport.summary.totalIncome > 0 ||
        previewReport.summary.totalExpense > 0
      : previewReport.incomeRows.length > 0 ||
        previewReport.expenseRows.length > 0;

  async function handleExport() {
    setExportError(null);
    setLastSuccess(null);

    if (periodType === "CUSTOM" && (!customFrom || !customTo)) {
      setExportError("Lengkapi tanggal mulai dan tanggal akhir periode kustom.");
      return;
    }

    if (isRangeTooLong) {
      setExportError(
        `Rentang tanggal kustom maksimal ${MAX_EXPORT_RANGE_DAYS} hari (1 tahun) sesuai batas query laporan server. Rentang saat ini: ${customRangeDays} hari.`,
      );
      return;
    }

    setIsExporting(true);
    try {
      const {
        incomes: periodIncomes,
        expenses: periodExpenses,
        serverFinancialSummary,
        serverSalesBreakdown,
        serverProductSales,
      } = await fetchFinanceRecordsForPeriod(
        resolvedPeriod.fromDate,
        resolvedPeriod.toDate,
        incomes,
        expenses,
      );

      const report = buildFinanceReportData({
        period: resolvedPeriod,
        incomes: periodIncomes,
        expenses: periodExpenses,
        preparedBy: profile.fullName,
        includeVoided,
        serverFinancialSummary,
        serverSalesBreakdown,
        serverProductSales,
      });

      if (format === "PDF") {
        await exportFinanceReportPdf(report);
      } else {
        await exportFinanceReportExcel(report);
      }

      const extLabel = format === "PDF" ? "PDF (.pdf)" : "Excel (.xlsx)";
      const msg = `${resolvedPeriod.typeLabel} (${resolvedPeriod.displayLabel}) berhasil diunduh dalam format ${extLabel}.`;
      setLastSuccess(msg);
      onExportSuccess?.(msg);
    } catch (error) {
      setExportError(
        error instanceof Error
          ? error.message
          : "Gagal menyusun berkas laporan keuangan. Coba beberapa saat lagi.",
      );
    } finally {
      setIsExporting(false);
    }
  }

  function selectPreviousMonth() {
    if (monthNumber === 1) {
      setMonthNumber(12);
      setMonthYear((y) => y - 1);
    } else {
      setMonthNumber((m) => m - 1);
    }
  }

  return (
    <FormModalDialog
      open={open}
      title="Ekspor Laporan Keuangan"
      subtitle="Unduh laporan keuangan resmi AK Bakery (Mingguan, Bulanan, Tahunan, atau Kustom) dalam format PDF siap cetak maupun Excel multi-sheet."
      maxWidthClass="w-[min(48rem,calc(100vw-2rem))]"
      onClose={onClose}
    >
      <div className="space-y-5">
        {/* 1. Pilih Jenis Periode */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 type-secondary font-bold text-ink">
              <CalendarDays
                aria-hidden="true"
                className="size-4 text-primary"
              />
              <span>Periode Laporan</span>
            </span>

            <SegmentedControl
              ariaLabel="Jenis periode laporan keuangan"
              value={periodType}
              onChange={(next) => {
                setPeriodType(next);
                setExportError(null);
                setLastSuccess(null);
              }}
              options={PERIOD_TYPE_OPTIONS}
              tone="primary"
              size="sm"
            />
          </div>

          {/* Kontrol Periode Dinamis */}
          <div className="rounded-panel border border-ink/15 bg-surface-subtle p-4">
            {periodType === "WEEKLY" && (
              <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                <div className="flex-1">
                  <label className="block type-meta font-bold text-ink">
                    Pilih tanggal dalam pekan yang diinginkan (Senin–Minggu)
                  </label>
                  <input
                    type="date"
                    value={weekAnchorDate}
                    onChange={(e) => setWeekAnchorDate(e.target.value)}
                    className="hit-target mt-1 w-full rounded-control border border-ink/25 bg-surface-card px-3 type-body text-ink transition-colors duration-150 focus:border-primary md:max-w-xs"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setWeekAnchorDate(safeToday)}
                    className="hit-target rounded-control border border-ink/25 bg-surface-card px-3 type-meta font-bold text-ink transition-colors duration-150 hover:bg-surface-warm"
                  >
                    Pekan Ini
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setWeekAnchorDate(addDaysDateKey(safeToday, -7))
                    }
                    className="hit-target rounded-control border border-ink/25 bg-surface-card px-3 type-meta font-bold text-ink transition-colors duration-150 hover:bg-surface-warm"
                  >
                    Pekan Lalu
                  </button>
                </div>
              </div>
            )}

            {periodType === "MONTHLY" && (
              <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                <div className="grid flex-1 grid-cols-2 gap-3">
                  <div>
                    <label className="block type-meta font-bold text-ink">
                      Bulan
                    </label>
                    <select
                      value={monthNumber}
                      onChange={(e) => setMonthNumber(Number(e.target.value))}
                      className="hit-target mt-1 w-full rounded-control border border-ink/25 bg-surface-card px-3 type-body text-ink transition-colors duration-150 focus:border-primary"
                    >
                      {MONTH_NAMES_ID.map((name, idx) => (
                        <option key={name} value={idx + 1}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block type-meta font-bold text-ink">
                      Tahun
                    </label>
                    <select
                      value={monthYear}
                      onChange={(e) => setMonthYear(Number(e.target.value))}
                      className="hit-target mt-1 w-full rounded-control border border-ink/25 bg-surface-card px-3 type-body text-ink transition-colors duration-150 focus:border-primary"
                    >
                      {yearChoices.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMonthNumber(currentMonth);
                      setMonthYear(currentYear);
                    }}
                    className="hit-target rounded-control border border-ink/25 bg-surface-card px-3 type-meta font-bold text-ink transition-colors duration-150 hover:bg-surface-warm"
                  >
                    Bulan Ini
                  </button>
                  <button
                    type="button"
                    onClick={selectPreviousMonth}
                    className="hit-target rounded-control border border-ink/25 bg-surface-card px-3 type-meta font-bold text-ink transition-colors duration-150 hover:bg-surface-warm"
                  >
                    Bulan Lalu
                  </button>
                </div>
              </div>
            )}

            {periodType === "YEARLY" && (
              <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                <div className="flex-1 md:max-w-xs">
                  <label className="block type-meta font-bold text-ink">
                    Tahun Buku (Rekap 12 Bulan Jan–Des)
                  </label>
                  <select
                    value={yearNumber}
                    onChange={(e) => setYearNumber(Number(e.target.value))}
                    className="hit-target mt-1 w-full rounded-control border border-ink/25 bg-surface-card px-3 type-body text-ink transition-colors duration-150 focus:border-primary"
                  >
                    {yearChoices.map((y) => (
                      <option key={y} value={y}>
                        Tahun {y}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="type-meta text-muted">
                  Mencakup ringkasan laba rugi tahunan &amp; tabel tren bulanan
                  Januari–Desember.
                </p>
              </div>
            )}

            {periodType === "CUSTOM" && (
              <div className="space-y-2">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div>
                    <label className="block type-meta font-bold text-ink">
                      Dari Tanggal
                    </label>
                    <input
                      type="date"
                      value={customFrom}
                      onChange={(e) => {
                        setCustomFrom(e.target.value);
                        setExportError(null);
                      }}
                      className="hit-target mt-1 w-full rounded-control border border-ink/25 bg-surface-card px-3 type-body text-ink transition-colors duration-150 focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block type-meta font-bold text-ink">
                      Sampai Tanggal
                    </label>
                    <input
                      type="date"
                      value={customTo}
                      onChange={(e) => {
                        setCustomTo(e.target.value);
                        setExportError(null);
                      }}
                      className="hit-target mt-1 w-full rounded-control border border-ink/25 bg-surface-card px-3 type-body text-ink transition-colors duration-150 focus:border-primary"
                    />
                  </div>
                </div>
                <p
                  className={cn(
                    "type-meta tabular-nums",
                    isRangeTooLong ? "font-bold text-danger" : "text-muted",
                  )}
                >
                  Durasi: {customRangeDays} hari (maksimal{" "}
                  {MAX_EXPORT_RANGE_DAYS} hari per laporan agar selaras batas
                  query server).
                </p>
              </div>
            )}

            <p className="mt-3 border-t border-ink/10 pt-2.5 type-meta text-muted">
              Rentang terpilih:{" "}
              <strong className="text-ink">
                {resolvedPeriod.displayLabel}
              </strong>{" "}
              · Kode:{" "}
              <code className="font-bold text-primary">
                {resolvedPeriod.reportCode}
              </code>
            </p>
          </div>
        </div>

        {/* 2. Pratinjau Ringkas Isi Laporan */}
        <div className="rounded-panel border border-ink/15 bg-surface-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="type-secondary font-bold text-ink">
              Pratinjau Ringkasan Periode
            </h3>
            <span className="type-meta tabular-nums text-muted">
              {previewReport.summary.activeSalesCount +
                previewReport.summary.activeNonSaleCount}{" "}
              pemasukan · {previewReport.summary.activeExpenseCount} pengeluaran
              {previewReport.summary.voidIncomeCount +
                previewReport.summary.voidExpenseCount >
                0 &&
                ` · ${previewReport.summary.voidIncomeCount + previewReport.summary.voidExpenseCount} void`}
            </span>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2.5 md:grid-cols-4">
            <div className="min-w-0 rounded-control border border-ink/10 bg-surface-subtle p-2.5">
              <p className="flex items-center gap-1 type-meta text-muted">
                <Wallet
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-primary"
                />
                <span className="truncate">Pemasukan</span>
              </p>
              <p className="mt-1 truncate type-secondary font-bold tabular-nums text-ink">
                {formatRupiah(previewReport.summary.totalIncome)}
              </p>
            </div>
            <div className="min-w-0 rounded-control border border-ink/10 bg-surface-subtle p-2.5">
              <p className="flex items-center gap-1 type-meta text-muted">
                <Receipt
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-ink"
                />
                <span className="truncate">Pengeluaran</span>
              </p>
              <p className="mt-1 truncate type-secondary font-bold tabular-nums text-ink">
                {formatRupiah(previewReport.summary.totalExpense)}
              </p>
            </div>
            <div className="min-w-0 rounded-control border border-ink/10 bg-surface-subtle p-2.5">
              <p className="flex items-center gap-1 type-meta text-muted">
                <Wallet
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-secondary"
                />
                <span className="truncate">Arus Kas Bersih</span>
              </p>
              <p
                className={cn(
                  "mt-1 truncate type-secondary font-bold tabular-nums",
                  previewReport.summary.netCashflow >= 0
                    ? "text-success"
                    : "text-danger",
                )}
              >
                {formatSignedRupiahShort(previewReport.summary.netCashflow)}
              </p>
            </div>
            <div className="min-w-0 rounded-control border border-ink/10 bg-surface-subtle p-2.5">
              <p className="flex items-center gap-1 type-meta text-muted">
                <TrendingUp
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-success"
                />
                <span className="truncate">Est. Laba Usaha</span>
              </p>
              <p
                className={cn(
                  "mt-1 truncate type-secondary font-bold tabular-nums",
                  previewReport.summary.operatingProfit >= 0
                    ? "text-success"
                    : "text-danger",
                )}
              >
                {formatSignedRupiahShort(previewReport.summary.operatingProfit)}
              </p>
            </div>
          </div>

          {!hasAnyRecord && (
            <p className="mt-3 flex items-center gap-1.5 rounded-control border border-warning bg-surface-warm/60 px-3 py-2 type-meta text-ink">
              <Info aria-hidden="true" className="size-4 shrink-0 text-primary" />
              <span>
                {env.dataSource === "api"
                  ? "Belum ada transaksi pada data lokal periode ini. Saat tombol unduh ditekan, sistem akan menarik data penuh langsung dari server."
                  : "Belum ada transaksi tercatat pada rentang tanggal ini. Anda tetap dapat mengunduh laporan nihil atau memilih periode lain."}
              </span>
            </p>
          )}
        </div>

        {/* 3. Pilih Format Berkas */}
        <div className="space-y-2.5">
          <span className="block type-secondary font-bold text-ink">
            Format Berkas Laporan
          </span>
          <div
            role="radiogroup"
            aria-label="Pilih format berkas ekspor"
            className="grid grid-cols-1 gap-3 md:grid-cols-2"
          >
            <button
              type="button"
              role="radio"
              aria-checked={format === "PDF"}
              onClick={() => setFormat("PDF")}
              className={cn(
                "flex items-start gap-3 rounded-panel border-2 p-3.5 text-left transition-colors duration-150",
                format === "PDF"
                  ? "border-primary bg-surface-warm/50"
                  : "border-ink/15 bg-surface-card hover:border-ink/30",
              )}
            >
              <span
                className={cn(
                  "grid size-10 shrink-0 place-items-center rounded-control",
                  format === "PDF"
                    ? "bg-primary text-cream"
                    : "bg-surface-subtle text-primary",
                )}
              >
                <FileText aria-hidden="true" className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="block type-secondary font-bold text-ink">
                  PDF Laporan Resmi (.pdf)
                </span>
                <span className="mt-0.5 block type-meta text-muted">
                  A4 standar akuntansi (SAK EMKM) — Laba Rugi &amp; Arus Kas
                  terpisah, rasio kunci, buku besar, CaLK, &amp; pengesahan.
                </span>
              </span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={format === "EXCEL"}
              onClick={() => setFormat("EXCEL")}
              className={cn(
                "flex items-start gap-3 rounded-panel border-2 p-3.5 text-left transition-colors duration-150",
                format === "EXCEL"
                  ? "border-secondary bg-surface-subtle"
                  : "border-ink/15 bg-surface-card hover:border-ink/30",
              )}
            >
              <span
                className={cn(
                  "grid size-10 shrink-0 place-items-center rounded-control",
                  format === "EXCEL"
                    ? "bg-secondary text-cream"
                    : "bg-surface-subtle text-secondary",
                )}
              >
                <FileSpreadsheet aria-hidden="true" className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="block type-secondary font-bold text-ink">
                  Excel Multi-Sheet (.xlsx)
                </span>
                <span className="mt-0.5 block type-meta text-muted">
                  6 lembar kerja berformula dinamis (Laba Rugi, Arus Kas, Rekap
                  Periodik, Analisis Kanal &amp; Biaya, &amp; 2 Buku Besar).
                </span>
              </span>
            </button>
          </div>
        </div>

        {/* 4. Opsi Audit Void */}
        <label className="flex cursor-pointer items-start gap-2.5 rounded-control border border-ink/12 bg-surface-subtle/70 px-3.5 py-2.5">
          <input
            type="checkbox"
            checked={includeVoided}
            onChange={(e) => setIncludeVoided(e.target.checked)}
            className="mt-0.5 size-4 shrink-0 accent-primary"
          />
          <span className="type-meta text-ink">
            <strong className="font-bold">
              Sertakan transaksi dibatalkan (Void) sebagai lampiran audit
            </strong>
            <span className="block text-muted">
              Ditandai merah khusus beserta alasan Void dan tidak pernah
              dihitung ke dalam total omzet, HPP, maupun pengeluaran.
            </span>
          </span>
        </label>

        {exportError && (
          <p
            role="alert"
            className="flex items-center gap-2 rounded-control border border-danger bg-surface-card px-3.5 py-2.5 type-secondary font-bold text-danger"
          >
            <AlertCircle aria-hidden="true" className="size-4 shrink-0" />
            <span>{exportError}</span>
          </p>
        )}

        {lastSuccess && (
          <p
            role="status"
            className="content-arrive flex items-center gap-2 rounded-control border-2 border-success bg-surface-card px-3.5 py-2.5 type-secondary font-bold text-success"
          >
            <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
            <span>{lastSuccess}</span>
          </p>
        )}

        {/* Footer Aksi */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-ink/12 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="hit-target rounded-control border border-ink/25 bg-surface-card px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
          >
            Tutup
          </button>

          <ConfirmPulseButton
            type="button"
            pulseTone={format === "PDF" ? "primary" : "secondary"}
            disabled={isExporting || isRangeTooLong}
            aria-busy={isExporting}
            onClick={() => void handleExport()}
            className={cn(
              "hit-target inline-flex items-center justify-center gap-2 rounded-control px-5 type-label text-cream transition-colors duration-150 disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted",
              format === "PDF"
                ? "bg-primary hover:bg-primary-hover"
                : "bg-secondary hover:bg-secondary-hover",
            )}
          >
            {isExporting ? (
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            ) : (
              <Download aria-hidden="true" className="size-4" />
            )}
            <span>
              {isExporting
                ? "Menyusun laporan…"
                : format === "PDF"
                  ? "Unduh Laporan PDF"
                  : "Unduh Laporan Excel"}
            </span>
          </ConfirmPulseButton>
        </div>
      </div>
    </FormModalDialog>
  );
}
