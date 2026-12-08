"use client";

import { CalendarDays, Info, MapPin } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { useSpgStore } from "../context/spg-store";
import { formatEventDateRangeFull } from "../lib/format-spg";
import type { SpgEventAssignment } from "../types";

interface MonthChipOption {
  monthKey: string; // YYYY-MM
  year: number;
  monthLabel: string;
  showYearDivider: boolean;
  assignmentCount: number;
}

function getWibYearMonth(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
  }).format(new Date(iso));
}

function assignmentIntersectsMonth(
  assignment: SpgEventAssignment,
  monthKey: string,
): boolean {
  const startMonth = getWibYearMonth(assignment.startsAt);
  const inclusiveEnd = new Date(new Date(assignment.endsAt).getTime() - 1);
  const endMonth = getWibYearMonth(inclusiveEnd.toISOString());
  return startMonth <= monthKey && monthKey <= endMonth;
}

export function SpgScheduleView() {
  const { todayKey, assignments } = useSpgStore();
  const [selectedMonth, setSelectedMonth] = useState<string>("semua");

  const monthChips = useMemo<MonthChipOption[]>(() => {
    const [baseYear, baseMonth] = todayKey.split("-").map(Number);
    const monthFormatter = new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      month: "long",
    });

    const chips: MonthChipOption[] = [];
    let prevYear = baseYear;

    for (let offset = 0; offset < 6; offset += 1) {
      const dateUtc = new Date(Date.UTC(baseYear, baseMonth - 1 + offset, 15));
      const year = dateUtc.getUTCFullYear();
      const monthNumber = dateUtc.getUTCMonth() + 1;
      const monthKey = `${year}-${String(monthNumber).padStart(2, "0")}`;
      const assignmentCount = assignments.filter((asg) =>
        assignmentIntersectsMonth(asg, monthKey),
      ).length;

      chips.push({
        monthKey,
        year,
        monthLabel: monthFormatter.format(dateUtc),
        showYearDivider: offset > 0 && year !== prevYear,
        assignmentCount,
      });
      prevYear = year;
    }

    return chips;
  }, [todayKey, assignments]);

  const sortedAssignments = useMemo(
    () =>
      [...assignments].sort(
        (a, b) =>
          new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime(),
      ),
    [assignments],
  );

  const visibleAssignments = useMemo(() => {
    if (selectedMonth === "semua") return sortedAssignments;
    return sortedAssignments.filter((asg) =>
      assignmentIntersectsMonth(asg, selectedMonth),
    );
  }, [sortedAssignments, selectedMonth]);

  return (
    <div className="space-y-5">
      {/* Header jumlah event terjadwal */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="type-section-title text-ink">Jadwal Event</h1>
          <p className="mt-1 type-secondary text-ink-muted">
            Daftar penugasan booth AK Bakery yang dijadwalkan untuk Anda.
          </p>
        </div>

        <span
          className={cn(
            "inline-flex items-center gap-2 rounded-pill px-4 py-2 type-secondary font-bold tabular-nums",
            assignments.length > 0
              ? "bg-primary text-cream"
              : "border border-ink/15 bg-surface-card text-ink-muted",
          )}
        >
          <CalendarDays aria-hidden="true" className="size-4" />
          {assignments.length > 0
            ? `Terjadwal untuk ${assignments.length} Event`
            : "Belum ditugaskan ke event mana pun"}
        </span>
      </div>

      {/* Strip bulan bergaya Google Calendar yang bisa di-slide */}
      <nav
        aria-label="Filter jadwal per bulan"
        className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none"
      >
        <button
          type="button"
          aria-pressed={selectedMonth === "semua"}
          onClick={() => setSelectedMonth("semua")}
          className={cn(
            "hit-target inline-flex shrink-0 items-center gap-1.5 rounded-pill border px-4 type-secondary font-bold transition-colors duration-150",
            selectedMonth === "semua"
              ? "border-primary bg-primary text-cream"
              : "border-ink/15 bg-surface-card text-ink hover:bg-surface-warm/50",
          )}
        >
          Semua
          <span
            className={cn(
              "rounded-full px-1.5 py-0.5 text-xs tabular-nums",
              selectedMonth === "semua"
                ? "bg-cream/20 text-cream"
                : "bg-surface-app text-ink-muted",
            )}
          >
            {assignments.length}
          </span>
        </button>

        {monthChips.map((chip) => {
          const isSelected = selectedMonth === chip.monthKey;
          return (
            <div key={chip.monthKey} className="flex shrink-0 items-center gap-2">
              {chip.showYearDivider && (
                <span
                  aria-label={`Tahun ${chip.year}`}
                  className="rounded-pill bg-surface-warm px-2.5 py-1 text-xs font-bold text-ink tabular-nums"
                >
                  {chip.year}
                </span>
              )}
              <button
                type="button"
                aria-pressed={isSelected}
                onClick={() =>
                  setSelectedMonth(isSelected ? "semua" : chip.monthKey)
                }
                className={cn(
                  "hit-target inline-flex shrink-0 items-center gap-1.5 rounded-pill border px-4 type-secondary font-bold transition-colors duration-150",
                  isSelected
                    ? "border-primary bg-primary text-cream"
                    : "border-ink/15 bg-surface-card text-ink hover:bg-surface-warm/50",
                )}
              >
                <span>{chip.monthLabel}</span>
                {chip.assignmentCount > 0 && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-xs tabular-nums",
                      isSelected
                        ? "bg-cream/20 text-cream"
                        : "bg-warning/40 text-ink",
                    )}
                  >
                    {chip.assignmentCount}
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </nav>

      {/* Daftar kartu event */}
      {assignments.length === 0 ? (
        <section className="rounded-panel border border-ink/15 bg-surface-card p-8 text-center">
          <CalendarDays
            aria-hidden="true"
            className="mx-auto mb-3 size-8 text-ink-subtle"
          />
          <h2 className="type-card-title text-ink">
            Belum ditugaskan ke event mana pun
          </h2>
          <p className="mt-1 type-body text-ink-muted">
            Jadwal akan muncul di halaman ini begitu Owner menugaskan Anda ke
            event berikutnya.
          </p>
        </section>
      ) : visibleAssignments.length === 0 ? (
        <section className="rounded-panel border border-ink/15 bg-surface-card p-8 text-center">
          <p className="type-body font-bold text-ink">
            Tidak ada jadwal event pada bulan ini
          </p>
          <p className="mt-1 type-secondary text-ink-muted">
            Pilih bulan lain atau klik Semua untuk melihat seluruh jadwal Anda.
          </p>
          <button
            type="button"
            onClick={() => setSelectedMonth("semua")}
            className="hit-target mt-4 inline-flex items-center justify-center rounded-control border border-ink/15 bg-surface-app px-4 type-secondary font-bold text-ink hover:bg-surface-warm/50"
          >
            Tampilkan semua jadwal
          </button>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {visibleAssignments.map((assignment) => (
            <article
              key={assignment.id}
              className={cn(
                "flex flex-col gap-3 rounded-panel p-5",
                assignment.isActiveNow
                  ? "bg-primary text-cream shadow-sm"
                  : "border border-ink/12 bg-surface-card text-ink",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-xs font-bold",
                    assignment.isActiveNow
                      ? "bg-warning text-ink"
                      : "bg-surface-app text-ink-muted",
                  )}
                >
                  {assignment.isActiveNow
                    ? "Sedang Berlangsung"
                    : "Akan Datang"}
                </span>
              </div>

              <h2
                className={cn(
                  "type-card-title",
                  assignment.isActiveNow ? "text-cream" : "text-ink",
                )}
              >
                {assignment.eventName}
              </h2>

              <p
                className={cn(
                  "inline-flex items-start gap-2 type-secondary font-bold",
                  assignment.isActiveNow ? "text-cream/95" : "text-primary",
                )}
              >
                <CalendarDays
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0"
                />
                <span>
                  {formatEventDateRangeFull(
                    assignment.startsAt,
                    assignment.endsAt,
                  )}
                </span>
              </p>

              <p
                className={cn(
                  "inline-flex items-start gap-2 type-secondary leading-relaxed",
                  assignment.isActiveNow ? "text-cream/85" : "text-ink-muted",
                )}
              >
                <MapPin
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0"
                />
                <span>{assignment.location}</span>
              </p>
            </article>
          ))}
        </div>
      )}

      {/* Banner bantuan kontak Owner */}
      <aside
        aria-label="Informasi bantuan jadwal"
        className="flex items-start gap-3 rounded-panel border border-warning bg-surface-warm/70 px-4 py-3.5 text-ink"
      >
        <Info
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 text-primary"
        />
        <p className="type-secondary text-ink">
          Ada kesalahan data jadwal? Silakan hubungi Owner.
        </p>
      </aside>
    </div>
  );
}
