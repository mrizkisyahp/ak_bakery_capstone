"use client";

import { CalendarDays, Info, MapPin } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { ClientPaginationBar } from "@/components/ui/pagination-bar";
import { RubberBandContainer } from "@/components/ui/rubber-band";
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

const SCHEDULE_PAGE_SIZE = 8;

export function SpgScheduleView() {
  const { todayKey, assignments } = useSpgStore();
  const [selectedMonth, setSelectedMonth] = useState<string>("semua");
  const [page, setPage] = useState(1);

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

  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(visibleAssignments.length / SCHEDULE_PAGE_SIZE)),
  );
  const paginatedAssignments = useMemo(
    () =>
      visibleAssignments.slice(
        (safePage - 1) * SCHEDULE_PAGE_SIZE,
        safePage * SCHEDULE_PAGE_SIZE,
      ),
    [visibleAssignments, safePage],
  );

  return (
    <div className="space-y-5">
      {/* Header & pil jumlah event bergaya AK Bakery (butter + bingkai teal) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="type-heading text-ink">Jadwal Event</h1>
          <p className="mt-1 type-secondary text-muted">
            Daftar penugasan booth AK Bakery yang dijadwalkan untuk Anda.
          </p>
        </div>

        <span
          className={cn(
            "inline-flex items-center gap-2 rounded-full border-2 px-4 py-1.5 type-secondary font-bold tabular-nums",
            assignments.length > 0
              ? "border-secondary bg-surface-warm text-ink"
              : "border-ink/15 bg-surface-subtle text-muted",
          )}
        >
          <CalendarDays
            aria-hidden="true"
            className="size-4 shrink-0 text-secondary"
          />
          {assignments.length > 0
            ? `Terjadwal untuk ${assignments.length} Event`
            : "Belum ditugaskan ke event mana pun"}
        </span>
      </div>

      {/* Strip bulan geser horizontal (aktif teal, pasif mist, pemisah tahun polos) */}
      <nav aria-label="Filter jadwal per bulan">
        <RubberBandContainer
          axis="x"
          className="overflow-x-auto pb-1 scrollbar-none"
        >
          <div className="flex items-center gap-2">
        <button
          type="button"
          aria-pressed={selectedMonth === "semua"}
          onClick={() => {
            setSelectedMonth("semua");
            setPage(1);
          }}
          className={cn(
            "hit-target inline-flex shrink-0 items-center gap-1.5 rounded-control px-4 type-secondary font-bold transition-colors duration-150",
            selectedMonth === "semua"
              ? "bg-secondary text-cream"
              : "bg-surface-subtle text-ink hover:bg-surface-warm",
          )}
        >
          Semua
          <span
            className={cn(
              "rounded-full px-1.5 py-0.5 type-meta font-bold tabular-nums",
              selectedMonth === "semua"
                ? "bg-surface-card text-secondary"
                : "bg-surface-card text-ink",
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
                  className="px-2 type-label text-ink tabular-nums"
                >
                  {chip.year}
                </span>
              )}
              <button
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setSelectedMonth(isSelected ? "semua" : chip.monthKey);
                  setPage(1);
                }}
                className={cn(
                  "hit-target inline-flex shrink-0 items-center gap-1.5 rounded-control px-4 type-secondary font-bold transition-colors duration-150",
                  isSelected
                    ? "bg-secondary text-cream"
                    : "bg-surface-subtle text-ink hover:bg-surface-warm",
                )}
              >
                <span>{chip.monthLabel}</span>
                {chip.assignmentCount > 0 && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 type-meta font-bold tabular-nums",
                      isSelected
                        ? "bg-surface-card text-secondary"
                        : "bg-warning text-ink",
                    )}
                  >
                    {chip.assignmentCount}
                  </span>
                )}
              </button>
            </div>
          );
        })}
          </div>
        </RubberBandContainer>
      </nav>

      {/* Kartu Event sesuai karakter AK Bakery: aktif maroon penuh, akan datang mist */}
      {assignments.length === 0 ? (
        <EmptyState
          icon={<CalendarDays aria-hidden="true" className="size-8" />}
          title="Belum ditugaskan ke event mana pun"
          message="Jadwal akan muncul di halaman ini begitu Owner menugaskan Anda ke event berikutnya."
        />
      ) : visibleAssignments.length === 0 ? (
        <EmptyState
          title="Tidak ada jadwal event pada bulan ini"
          message="Pilih bulan lain atau klik Semua untuk melihat seluruh jadwal Anda."
          action={
            <button
              type="button"
              onClick={() => {
                setSelectedMonth("semua");
                setPage(1);
              }}
              className="hit-target inline-flex items-center justify-center rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
            >
              Tampilkan semua jadwal
            </button>
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {paginatedAssignments.map((assignment) => (
            <article
              key={assignment.id}
              className={cn(
                "flex flex-col gap-2.5 rounded-panel p-5",
                assignment.isActiveNow
                  ? "bg-primary text-cream"
                  : "border border-ink/12 bg-surface-subtle text-ink",
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2
                  className={cn(
                    "type-heading",
                    assignment.isActiveNow ? "text-cream" : "text-ink",
                  )}
                >
                  {assignment.eventName}
                </h2>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-3 py-0.5 type-meta font-bold",
                    assignment.isActiveNow
                      ? "bg-surface-warm text-ink"
                      : "bg-warning text-ink",
                  )}
                >
                  {assignment.isActiveNow ? "Berlangsung" : "Akan datang"}
                </span>
              </div>

              <p
                className={cn(
                  "inline-flex items-center gap-2 type-secondary font-bold",
                  assignment.isActiveNow ? "text-cream" : "text-primary",
                )}
              >
                <CalendarDays
                  aria-hidden="true"
                  className="size-4 shrink-0"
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
                  "mt-1 inline-flex items-center gap-2 type-secondary",
                  assignment.isActiveNow ? "text-cream/85" : "text-muted",
                )}
              >
                <MapPin
                  aria-hidden="true"
                  className="size-4 shrink-0"
                />
                <span>{assignment.location}</span>
              </p>
            </article>
            ))}
          </div>

          <ClientPaginationBar
            ariaLabel="Navigasi halaman jadwal event SPG"
            currentPage={safePage}
            totalItems={visibleAssignments.length}
            pageSize={SCHEDULE_PAGE_SIZE}
            itemLabel="jadwal"
            onPageChange={setPage}
          />
        </div>
      )}

      {/* Banner bantuan kontak Owner */}
      <aside
        aria-label="Informasi bantuan jadwal"
        className="flex items-center gap-3 rounded-panel border border-warning bg-surface-warm px-4 py-3.5 text-ink"
      >
        <Info
          aria-hidden="true"
          className="size-5 shrink-0 text-primary"
        />
        <p className="type-secondary text-ink">
          Ada kesalahan data jadwal? Silakan hubungi Owner.
        </p>
      </aside>
    </div>
  );
}
