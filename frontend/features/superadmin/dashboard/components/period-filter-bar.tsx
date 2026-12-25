"use client";

import { Calendar, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { cn } from "@/lib/cn";
import { formatDateRangeLabelId } from "../formatters";
import type { DashboardMeta, DashboardPeriodFilter } from "../types";

interface PeriodFilterBarProps {
  filter: DashboardPeriodFilter;
  meta: DashboardMeta;
  todayKey: string;
  onChange: (next: DashboardPeriodFilter) => void;
}

/**
 * Filter Periode Global Tunggal (5 mode mutually exclusive).
 * Mematuhi aturan label netral saat nonaktif (`Pilih Tahun` & `Rentang Tanggal`)
 * serta indikator rentang aktif & pembanding di sisi kanan.
 */
export function PeriodFilterBar({
  filter,
  meta,
  todayKey,
  onChange,
}: PeriodFilterBarProps) {
  const [openMenu, setOpenMenu] = useState<"year" | "custom" | null>(null);
  const [draftFrom, setDraftFrom] = useState(filter.fromDate);
  const [draftTo, setDraftTo] = useState(filter.toDate);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  const currentYear = Number(todayKey.slice(0, 4)) || 2026;

  useEffect(() => {
    if (!openMenu) return;
    function onDocClick(event: MouseEvent) {
      if (barRef.current && !barRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
        setRangeError(null);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenMenu(null);
        setRangeError(null);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu]);

  function selectPreset(period: "all" | "this_month" | "last_3_months") {
    setOpenMenu(null);
    setRangeError(null);
    onChange({ ...filter, period });
  }

  function selectYear(year: number) {
    setOpenMenu(null);
    setRangeError(null);
    onChange({ ...filter, period: "year", year });
  }

  function applyCustomRange() {
    if (!draftFrom || !draftTo) {
      setRangeError("Lengkapi tanggal mulai dan tanggal akhir terlebih dahulu.");
      return;
    }
    if (draftFrom > draftTo) {
      setRangeError("Tanggal mulai tidak boleh melebihi tanggal akhir.");
      return;
    }
    const startMs = Date.parse(`${draftFrom}T00:00:00Z`);
    const endMs = Date.parse(`${draftTo}T00:00:00Z`);
    const inclusiveDays = Math.floor((endMs - startMs) / 86_400_000) + 1;
    if (inclusiveDays > 1826) {
      setRangeError("Rentang tanggal maksimal 5 tahun (1.826 hari).");
      return;
    }
    setRangeError(null);
    setOpenMenu(null);
    onChange({
      ...filter,
      period: "custom",
      fromDate: draftFrom,
      toDate: draftTo,
    });
  }

  const isYearActive = filter.period === "year";
  const isCustomActive = filter.period === "custom";

  const customActiveLabel =
    filter.fromDate && filter.toDate
      ? formatDateRangeLabelId(filter.fromDate, filter.toDate)
      : "Rentang Tanggal";

  return (
    <section
      ref={barRef}
      aria-label="Filter periode waktu dashboard"
      className="relative rounded-panel border border-ink/12 bg-surface-card p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* 5 tombol mutually exclusive */}
        <div
          role="group"
          aria-label="Pilih periode waktu"
          className="flex flex-wrap items-center gap-2"
        >
          {(
            [
              { value: "all", label: "Semua" },
              { value: "this_month", label: "Bulan Ini" },
              { value: "last_3_months", label: "3 Bulan Terakhir" },
            ] as const
          ).map((btn) => {
            const active = filter.period === btn.value;
            return (
              <button
                key={btn.value}
                type="button"
                aria-pressed={active}
                onClick={() => selectPreset(btn.value)}
                className={cn(
                  "hit-target inline-flex items-center justify-center rounded-control px-3.5 type-secondary font-bold transition-colors duration-150",
                  active
                    ? "bg-primary text-cream"
                    : "bg-surface-subtle text-ink hover:bg-surface-warm",
                )}
              >
                {btn.label}
              </button>
            );
          })}

          {/* Tombol 4: Pilih Tahun (netral saat nonaktif) */}
          <div className="sm:relative">
            <button
              type="button"
              aria-expanded={openMenu === "year"}
              aria-haspopup="listbox"
              onClick={() =>
                setOpenMenu((prev) => (prev === "year" ? null : "year"))
              }
              className={cn(
                "hit-target inline-flex items-center gap-1.5 rounded-control border px-3.5 type-secondary font-bold transition-colors duration-150",
                isYearActive
                  ? "border-primary bg-primary text-cream"
                  : "border-ink/15 bg-surface-card text-ink hover:bg-surface-warm",
              )}
            >
              <span>{isYearActive ? `Tahun: ${filter.year}` : "Pilih Tahun"}</span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-4 transition-transform duration-150",
                  openMenu === "year" && "rotate-180",
                )}
              />
            </button>

            {openMenu === "year" && (
              <div
                role="listbox"
                aria-label="Daftar tahun tersedia"
                className="absolute inset-x-3 top-full z-30 mt-2 rounded-panel border border-ink/15 bg-surface-card p-1.5 shadow-lg sm:inset-x-auto sm:left-0 sm:w-48"
              >
                {meta.availableYears.map((yr) => {
                  const selected = isYearActive && filter.year === yr;
                  return (
                    <button
                      key={yr}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => selectYear(yr)}
                      className={cn(
                        "hit-target flex w-full items-center justify-between rounded-control px-3 type-secondary font-bold transition-colors duration-150",
                        selected
                          ? "bg-primary text-cream"
                          : "text-ink hover:bg-surface-warm",
                      )}
                    >
                      <span className="tabular-nums">{yr}</span>
                      {yr === currentYear && (
                        <span
                          className={cn(
                            "type-meta",
                            selected ? "text-cream/85" : "text-muted",
                          )}
                        >
                          Tahun Ini
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Tombol 5: Rentang Tanggal (netral saat nonaktif) */}
          <div className="sm:relative">
            <button
              type="button"
              aria-expanded={openMenu === "custom"}
              onClick={() => {
                if (openMenu === "custom") {
                  setOpenMenu(null);
                  setRangeError(null);
                } else {
                  setDraftFrom(filter.fromDate);
                  setDraftTo(filter.toDate);
                  setRangeError(null);
                  setOpenMenu("custom");
                }
              }}
              className={cn(
                "hit-target inline-flex items-center gap-1.5 rounded-control border px-3.5 type-secondary font-bold transition-colors duration-150",
                isCustomActive
                  ? "border-primary bg-primary text-cream"
                  : "border-ink/15 bg-surface-card text-ink hover:bg-surface-warm",
              )}
            >
              <Calendar aria-hidden="true" className="size-4 shrink-0" />
              <span>
                {isCustomActive ? customActiveLabel : "Rentang Tanggal"}
              </span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-4 transition-transform duration-150",
                  openMenu === "custom" && "rotate-180",
                )}
              />
            </button>

            {openMenu === "custom" && (
              <div
                role="dialog"
                aria-label="Pilih rentang tanggal"
                className="absolute inset-x-3 top-full z-30 mt-2 rounded-panel border border-ink/15 bg-surface-card p-4 shadow-lg sm:inset-x-auto sm:left-0 sm:w-80"
              >
                <p className="type-label text-ink">Pilih Rentang Tanggal</p>
                <p className="mt-0.5 type-meta text-muted">
                  Periode pembanding otomatis dihitung dengan durasi hari setara tepat sebelumnya.
                </p>

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="type-meta font-bold text-ink">
                      Tanggal Mulai
                    </span>
                    <input
                      type="date"
                      value={draftFrom}
                      max={todayKey}
                      onChange={(e) => {
                        setDraftFrom(e.target.value);
                        setRangeError(null);
                      }}
                      className="mt-1 h-10 w-full rounded-control border border-ink/25 bg-surface-app px-2.5 type-meta text-ink"
                    />
                  </label>
                  <label className="block">
                    <span className="type-meta font-bold text-ink">
                      Tanggal Akhir
                    </span>
                    <input
                      type="date"
                      value={draftTo}
                      max={todayKey}
                      onChange={(e) => {
                        setDraftTo(e.target.value);
                        setRangeError(null);
                      }}
                      className="mt-1 h-10 w-full rounded-control border border-ink/25 bg-surface-app px-2.5 type-meta text-ink"
                    />
                  </label>
                </div>

                {rangeError && (
                  <p role="alert" className="mt-2 type-meta font-bold text-danger">
                    {rangeError}
                  </p>
                )}

                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      setRangeError(null);
                    }}
                    className="hit-target rounded-control border border-ink/15 bg-surface-card px-3 type-meta font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
                  >
                    Batal
                  </button>
                  <ConfirmPulseButton
                    type="button"
                    pulseTone="primary"
                    onClick={applyCustomRange}
                    className="hit-target rounded-control bg-primary px-4 type-meta font-bold text-cream transition-colors duration-150 hover:bg-primary-hover"
                  >
                    Terapkan
                  </ConfirmPulseButton>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Indikator rentang aktif & pembanding di sisi kanan */}
        <p className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-ink/10 bg-surface-app px-3.5 py-1.5 type-meta text-muted tabular-nums">
          <span>
            Menampilkan:{" "}
            <strong className="font-bold text-ink">
              {meta.resolvedRange.label}
            </strong>
          </span>
          {meta.comparisonRange && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Pembanding:{" "}
                <strong className="font-bold text-ink">
                  {meta.comparisonRange.label}
                </strong>
              </span>
            </>
          )}
        </p>
      </div>
    </section>
  );
}
