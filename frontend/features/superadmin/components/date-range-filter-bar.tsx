"use client";

import { AlertCircle, Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useState } from "react";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { cn } from "@/lib/cn";

export type DateRangePreset = "ALL" | "WEEK" | "MONTH" | "YEAR" | "CUSTOM";

export interface DateRangeFilterState {
  preset: DateRangePreset;
  fromDate: string;
  toDate: string;
}

export const INITIAL_DATE_RANGE: DateRangeFilterState = {
  preset: "ALL",
  fromDate: "",
  toDate: "",
};

const MONTH_OPTIONS = [
  { value: 1, label: "Januari" },
  { value: 2, label: "Februari" },
  { value: 3, label: "Maret" },
  { value: 4, label: "April" },
  { value: 5, label: "Mei" },
  { value: 6, label: "Juni" },
  { value: 7, label: "Juli" },
  { value: 8, label: "Agustus" },
  { value: 9, label: "September" },
  { value: 10, label: "Oktober" },
  { value: 11, label: "November" },
  { value: 12, label: "Desember" },
] as const;

function shiftDaysIso(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function daysBetweenInclusive(fromDate: string, toDate: string): number {
  const startMs = Date.parse(`${fromDate}T00:00:00Z`);
  const endMs = Date.parse(`${toDate}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 0;
  return Math.floor((endMs - startMs) / 86_400_000) + 1;
}

function buildMonthRange(year: number, month: number): {
  fromDate: string;
  toDate: string;
} {
  const mm = String(month).padStart(2, "0");
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    fromDate: `${year}-${mm}-01`,
    toDate: `${year}-${mm}-${String(lastDay).padStart(2, "0")}`,
  };
}

function buildYearRange(year: number): { fromDate: string; toDate: string } {
  return {
    fromDate: `${year}-01-01`,
    toDate: `${year}-12-31`,
  };
}

function formatShortDateId(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function resolveDateRangePreset(
  preset: DateRangePreset,
  todayKey: string,
  prev?: DateRangeFilterState,
): DateRangeFilterState {
  const [todayYear, todayMonth] = todayKey.split("-").map(Number);
  const safeYear = todayYear || new Date().getFullYear();
  const safeMonth = todayMonth || new Date().getMonth() + 1;

  if (preset === "ALL") {
    return { preset: "ALL", fromDate: "", toDate: "" };
  }
  if (preset === "WEEK") {
    return {
      preset: "WEEK",
      fromDate: shiftDaysIso(todayKey, -6),
      toDate: todayKey,
    };
  }
  if (preset === "MONTH") {
    const range = buildMonthRange(safeYear, safeMonth);
    return { preset: "MONTH", ...range };
  }
  if (preset === "YEAR") {
    const range = buildYearRange(safeYear);
    return { preset: "YEAR", ...range };
  }
  return {
    preset: "CUSTOM",
    fromDate:
      prev?.fromDate || `${safeYear}-${String(safeMonth).padStart(2, "0")}-01`,
    toDate: prev?.toDate || todayKey,
  };
}

interface DateRangeFilterBarProps {
  value: DateRangeFilterState;
  todayKey: string;
  /** Daftar tahun riil dari backend (`meta.available_years`) agar seragam antar fitur. */
  availableYears?: number[];
  /** Batas maksimal hari inklusif pada mode Kustom (kontrak OpenAPI `/sales`: 366 hari). */
  maxCustomRangeDays?: number;
  onChange: (next: DateRangeFilterState) => void;
  className?: string;
}

const PRESET_OPTIONS = [
  { value: "ALL", label: "Semua" },
  { value: "WEEK", label: "Mingguan" },
  { value: "MONTH", label: "Bulanan" },
  { value: "YEAR", label: "Tahunan" },
  { value: "CUSTOM", label: "Kustom" },
] as const;

/**
 * Filter periode waktu terpadu (Mingguan dengan navigasi pekan, Bulanan dengan pemilih bulan & tahun,
 * Tahunan dengan pemilih tahun berbasis data transaksi backend, serta Kustom tervalidasi <= 366 hari).
 */
export function DateRangeFilterBar({
  value,
  todayKey,
  availableYears,
  maxCustomRangeDays = 366,
  onChange,
  className,
}: DateRangeFilterBarProps) {
  const isActive = value.preset !== "ALL";
  const currentYear = Number(todayKey.slice(0, 4)) || new Date().getFullYear();

  const selectedYear = Number(value.fromDate.slice(0, 4)) || currentYear;
  const selectedMonth =
    Number(value.fromDate.slice(5, 7)) ||
    Number(todayKey.slice(5, 7)) ||
    1;

  // Bangun daftar tahun murni dari data transaksi backend (+ tahun berjalan / terpilih agar tidak orphan)
  const yearSet = new Set<number>(
    availableYears && availableYears.length > 0
      ? availableYears
      : [currentYear],
  );
  yearSet.add(currentYear);
  if (value.preset === "MONTH" || value.preset === "YEAR") {
    yearSet.add(selectedYear);
  }
  const yearOptions = [...yearSet].sort((a, b) => b - a);

  const [customDraft, setCustomDraft] = useState<{
    fromDate: string;
    toDate: string;
  } | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);

  const activeCustomFrom = customDraft?.fromDate ?? value.fromDate;
  const activeCustomTo = customDraft?.toDate ?? value.toDate;

  const canStepNextWeek =
    value.preset === "WEEK" && Boolean(value.toDate) && value.toDate < todayKey;

  function handlePresetChange(nextPreset: DateRangePreset) {
    setCustomDraft(null);
    setCustomError(null);
    onChange(resolveDateRangePreset(nextPreset, todayKey, value));
  }

  function handleCustomDateChange(nextFrom: string, nextTo: string) {
    setCustomDraft({ fromDate: nextFrom, toDate: nextTo });

    if (!nextFrom || !nextTo) {
      setCustomError("Lengkapi tanggal awal dan tanggal akhir.");
      return;
    }
    if (nextFrom > nextTo) {
      setCustomError("Tanggal awal tidak boleh melebihi tanggal akhir.");
      return;
    }
    const inclusiveDays = daysBetweenInclusive(nextFrom, nextTo);
    if (inclusiveDays > maxCustomRangeDays) {
      setCustomError(
        `Rentang kustom maksimal ${maxCustomRangeDays} hari inklusif (saat ini ${inclusiveDays} hari).`,
      );
      return;
    }

    setCustomError(null);
    setCustomDraft(null);
    onChange({
      preset: "CUSTOM",
      fromDate: nextFrom,
      toDate: nextTo,
    });
  }

  return (
    <div
      className={cn(
        "space-y-2 rounded-panel border border-ink/12 bg-surface-card px-3 py-2",
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="hidden items-center gap-1.5 type-meta font-bold text-muted sm:inline-flex">
          <Calendar aria-hidden="true" className="size-3.5 text-primary" />
          Periode:
        </span>

        <SegmentedControl
          ariaLabel="Filter periode waktu"
          size="sm"
          tone="neutral"
          value={value.preset}
          onChange={handlePresetChange}
          options={PRESET_OPTIONS}
        />

        {/* Pemilih Pekan (geser -7 / +7 hari) */}
        {value.preset === "WEEK" && value.fromDate && value.toDate && (
          <div className="inline-flex items-center gap-1 rounded-control border border-ink/15 bg-surface-subtle/60 p-0.5">
            <button
              type="button"
              onClick={() =>
                onChange({
                  preset: "WEEK",
                  fromDate: shiftDaysIso(value.fromDate, -7),
                  toDate: shiftDaysIso(value.toDate, -7),
                })
              }
              aria-label="Pekan sebelumnya"
              className="inline-flex size-8 items-center justify-center rounded-[calc(var(--radius-control)-2px)] text-ink transition-colors hover:bg-surface-card"
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
            <span className="px-1.5 type-meta font-bold tabular-nums text-ink">
              {formatShortDateId(value.fromDate)} –{" "}
              {formatShortDateId(value.toDate)}
            </span>
            <button
              type="button"
              disabled={!canStepNextWeek}
              onClick={() => {
                const nextTo = shiftDaysIso(value.toDate, 7);
                const clampedTo = nextTo > todayKey ? todayKey : nextTo;
                onChange({
                  preset: "WEEK",
                  fromDate: shiftDaysIso(clampedTo, -6),
                  toDate: clampedTo,
                });
              }}
              aria-label="Pekan berikutnya"
              className="inline-flex size-8 items-center justify-center rounded-[calc(var(--radius-control)-2px)] text-ink transition-colors hover:bg-surface-card disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </div>
        )}

        {/* Pemilih Bulan & Tahun */}
        {value.preset === "MONTH" && (
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <select
              aria-label="Pilih bulan"
              value={selectedMonth}
              onChange={(e) => {
                const nextMonth = Number(e.target.value);
                onChange({
                  preset: "MONTH",
                  ...buildMonthRange(selectedYear, nextMonth),
                });
              }}
              className="min-h-9 min-w-0 flex-1 rounded-control border border-ink/20 bg-surface-card px-2.5 type-meta font-bold text-ink sm:w-auto sm:flex-initial"
            >
              {MONTH_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Pilih tahun"
              value={selectedYear}
              onChange={(e) => {
                const nextYear = Number(e.target.value);
                onChange({
                  preset: "MONTH",
                  ...buildMonthRange(nextYear, selectedMonth),
                });
              }}
              className="min-h-9 rounded-control border border-ink/20 bg-surface-card px-2.5 type-meta font-bold tabular-nums text-ink"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Pemilih Tahun */}
        {value.preset === "YEAR" && (
          <div className="flex items-center gap-2">
            <select
              aria-label="Pilih tahun"
              value={selectedYear}
              onChange={(e) => {
                const nextYear = Number(e.target.value);
                onChange({
                  preset: "YEAR",
                  ...buildYearRange(nextYear),
                });
              }}
              className="min-h-9 rounded-control border border-ink/20 bg-surface-card px-3 type-meta font-bold tabular-nums text-ink"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  Tahun {y}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Pemilih Tanggal Kustom (tervalidasi <= 366 hari inklusif) */}
        {value.preset === "CUSTOM" && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <input
              type="date"
              aria-label="Dari tanggal"
              value={activeCustomFrom}
              max={activeCustomTo || undefined}
              onChange={(e) =>
                handleCustomDateChange(e.target.value, activeCustomTo)
              }
              className={cn(
                "min-h-9 min-w-0 flex-1 rounded-control border bg-surface-card px-2.5 type-meta tabular-nums text-ink sm:w-auto sm:flex-initial",
                customError ? "border-danger" : "border-ink/20",
              )}
            />
            <span className="type-meta text-muted">–</span>
            <input
              type="date"
              aria-label="Sampai tanggal"
              value={activeCustomTo}
              min={activeCustomFrom || undefined}
              onChange={(e) =>
                handleCustomDateChange(activeCustomFrom, e.target.value)
              }
              className={cn(
                "min-h-9 min-w-0 flex-1 rounded-control border bg-surface-card px-2.5 type-meta tabular-nums text-ink sm:w-auto sm:flex-initial",
                customError ? "border-danger" : "border-ink/20",
              )}
            />
          </div>
        )}

        {isActive && (
          <button
            type="button"
            onClick={() => {
              setCustomDraft(null);
              setCustomError(null);
              onChange(INITIAL_DATE_RANGE);
            }}
            aria-label="Reset filter periode waktu"
            className="ml-auto inline-flex min-h-8 items-center gap-1 rounded-control px-2 type-meta font-bold text-primary transition-colors hover:bg-primary/10 active:scale-[0.98]"
          >
            <X aria-hidden="true" className="size-3.5" />
            <span>Reset</span>
          </button>
        )}
      </div>

      {customError && value.preset === "CUSTOM" && (
        <p
          role="alert"
          className="inline-flex items-center gap-1.5 type-meta font-bold text-danger"
        >
          <AlertCircle aria-hidden="true" className="size-3.5 shrink-0" />
          <span>{customError}</span>
        </p>
      )}
    </div>
  );
}
