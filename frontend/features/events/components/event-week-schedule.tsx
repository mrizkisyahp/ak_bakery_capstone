"use client";

import { ChevronDown, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { ClientPaginationBar } from "@/components/ui/pagination-bar";
import { RubberBandContainer } from "@/components/ui/rubber-band";
import { SmoothExpand } from "@/components/ui/smooth-expand";
import type { LandingEvent } from "@/features/landing/api";
import type { EventPeriodRecord } from "@/features/landing/types";
import { cn } from "@/lib/cn";
import {
  buildUpcomingWeekDays,
  formatPeriodRange,
  isEventActiveOnDate,
} from "../lib/week-calendar";

const EVENTS_PER_DAY_PAGE = 6;
const PERIODS_PER_CARD_PAGE = 5;

interface EventWeekScheduleProps {
  events: LandingEvent[];
  referenceDateIso: string;
}

export function EventWeekSchedule({
  events,
  referenceDateIso,
}: EventWeekScheduleProps) {
  const searchInputId = useId();
  const weekDays = buildUpcomingWeekDays(referenceDateIso);
  const activeOrUpcoming = events.filter(
    (event) => event.status === "berlangsung" || event.status === "akan-datang",
  );

  const [selectedDateKey, setSelectedDateKey] = useState(
    weekDays[0]?.dateKey ?? "",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const eventsOnSelectedDay = useMemo(
    () =>
      activeOrUpcoming.filter((event) =>
        isEventActiveOnDate(event, selectedDateKey),
      ),
    [activeOrUpcoming, selectedDateKey],
  );

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return eventsOnSelectedDay;
    return eventsOnSelectedDay.filter(
      (event) =>
        event.title.toLowerCase().includes(q) ||
        event.location.toLowerCase().includes(q),
    );
  }, [eventsOnSelectedDay, searchQuery]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredEvents.length / EVENTS_PER_DAY_PAGE),
  );
  const safePage = Math.min(page, totalPages);
  const paginatedEvents = useMemo(() => {
    const start = (safePage - 1) * EVENTS_PER_DAY_PAGE;
    return filteredEvents.slice(start, start + EVENTS_PER_DAY_PAGE);
  }, [filteredEvents, safePage]);

  const selectedDayMeta = weekDays.find(
    (day) => day.dateKey === selectedDateKey,
  );

  function handleSelectDay(dateKey: string) {
    setSelectedDateKey(dateKey);
    setPage(1);
    setExpandedIds({});
  }

  function toggleExpand(eventId: string) {
    setExpandedIds((current) => ({
      ...current,
      [eventId]: !current[eventId],
    }));
  }

  return (
    <div>
      {/* Strip kalender 7 hari ke depan (mobile: geser horizontal dengan rubber band, desktop: 7 kolom penuh) */}
      <RubberBandContainer
        axis="x"
        className="overflow-x-auto pb-1 scrollbar-none md:overflow-visible"
      >
        <div
          role="group"
          aria-label="Pilih tanggal dalam 7 hari ke depan"
          className="flex gap-2 md:grid md:grid-cols-7 md:gap-3"
        >
        {weekDays.map((day) => {
          const isSelected = day.dateKey === selectedDateKey;
          const countOnDay = activeOrUpcoming.filter((event) =>
            isEventActiveOnDate(event, day.dateKey),
          ).length;

          return (
            <button
              key={day.dateKey}
              type="button"
              aria-pressed={isSelected}
              aria-label={`${day.fullLabel}${day.isToday ? " (hari ini)" : ""}${countOnDay > 0 ? `, ${countOnDay} event` : ", belum ada event"}`}
              onClick={() => handleSelectDay(day.dateKey)}
              className={cn(
                "hit-target relative flex min-w-20 shrink-0 flex-col items-center justify-center rounded-control border px-3 py-2 text-center transition-colors duration-150 motion-safe:active:scale-[0.98] md:min-w-0",
                isSelected
                  ? "border-primary bg-primary text-cream"
                  : "border-ink/12 bg-surface-subtle text-ink hover:bg-surface-warm",
              )}
            >
              <span className="type-label tabular-nums">
                {day.dayMonthLabel}
              </span>
              <span
                className={cn(
                  "type-meta",
                  isSelected ? "text-cream/85" : "text-muted",
                )}
              >
                {day.isToday ? "Hari ini" : day.weekdayLabel}
              </span>
              {countOnDay > 0 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-1 rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-none tabular-nums",
                    isSelected
                      ? "bg-warning text-ink"
                      : "bg-primary/12 text-primary",
                  )}
                >
                  {countOnDay}
                </span>
              )}
            </button>
          );
        })}
        </div>
      </RubberBandContainer>

      {/* Daftar jadwal event pada tanggal terpilih */}
      <div aria-live="polite" className="mt-6">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {selectedDayMeta && (
            <p className="type-secondary text-muted">
              Jadwal untuk{" "}
              <strong className="font-bold text-ink">
                {selectedDayMeta.fullLabel}
              </strong>
              {eventsOnSelectedDay.length > 0 && (
                <span className="ml-1.5 tabular-nums text-primary font-bold">
                  ({eventsOnSelectedDay.length} event)
                </span>
              )}
            </p>
          )}

          {eventsOnSelectedDay.length > EVENTS_PER_DAY_PAGE && (
            <div className="relative w-full sm:max-w-xs">
              <label htmlFor={searchInputId} className="sr-only">
                Cari nama event atau lokasi pada tanggal ini
              </label>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
              />
              <input
                id={searchInputId}
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Cari nama event atau lokasi…"
                className="hit-target w-full rounded-control border border-ink/25 bg-surface-card pl-9 pr-9 type-secondary text-ink placeholder:text-muted"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setPage(1);
                  }}
                  aria-label="Hapus pencarian event"
                  className="hit-target absolute right-0 top-1/2 grid -translate-y-1/2 place-items-center text-muted hover:text-ink"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              )}
            </div>
          )}
        </div>

        {eventsOnSelectedDay.length === 0 ? (
          <EmptyState message="Belum ada jadwal event pada tanggal ini. Pilih tanggal berangka untuk melihat jadwal bazar AK Bakery." />
        ) : filteredEvents.length === 0 ? (
          <div className="rounded-panel border border-ink/12 bg-surface-subtle p-6 text-center">
            <p className="type-secondary text-muted">
              Tidak ada event pada tanggal ini yang cocok dengan{" "}
              <strong className="text-ink">&ldquo;{searchQuery}&rdquo;</strong>.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setPage(1);
              }}
              className="mt-3 hit-target inline-flex items-center rounded-control border border-primary px-4 type-secondary font-bold text-primary hover:bg-primary hover:text-cream"
            >
              Reset pencarian
            </button>
          </div>
        ) : (
          <>
            <ul className="space-y-5 md:grid md:grid-cols-2 md:items-start md:gap-6 md:space-y-0">
              {paginatedEvents.map((event) => (
                <ScheduleEventCard
                  key={event.id}
                  event={event}
                  selectedDateKey={selectedDateKey}
                  isExpanded={Boolean(expandedIds[event.id])}
                  onToggle={() => toggleExpand(event.id)}
                />
              ))}
            </ul>

            <ClientPaginationBar
              ariaLabel="Navigasi halaman jadwal event harian"
              currentPage={safePage}
              totalItems={filteredEvents.length}
              pageSize={EVENTS_PER_DAY_PAGE}
              itemLabel="event"
              onPageChange={(nextPage) => {
                setPage(nextPage);
                setExpandedIds({});
              }}
              className="mt-6"
            />
          </>
        )}
      </div>
    </div>
  );
}

interface ScheduleEventCardProps {
  event: LandingEvent;
  selectedDateKey: string;
  isExpanded: boolean;
  onToggle: () => void;
}

function ScheduleEventCard({
  event,
  selectedDateKey,
  isExpanded,
  onToggle,
}: ScheduleEventCardProps) {
  const detailsId = useId();
  const [periodPage, setPeriodPage] = useState(1);

  const periods: EventPeriodRecord[] = useMemo(() => {
    const raw: EventPeriodRecord[] =
      event.periods && event.periods.length > 0
        ? [...event.periods]
        : [
            {
              id: `${event.id}-current`,
              startDate: event.startDate,
              endDate: event.endDate,
              location: event.location,
            },
          ];

    return raw.sort((a, b) => {
      const aActive =
        a.startDate.slice(0, 10) <= selectedDateKey &&
        selectedDateKey < a.endDate.slice(0, 10);
      const bActive =
        b.startDate.slice(0, 10) <= selectedDateKey &&
        selectedDateKey < b.endDate.slice(0, 10);
      if (aActive !== bActive) return aActive ? -1 : 1;
      return new Date(b.startDate).getTime() - new Date(a.startDate).getTime();
    });
  }, [event.endDate, event.id, event.location, event.periods, event.startDate, selectedDateKey]);

  const hasHistory = periods.length > 1;
  const totalPeriodPages = Math.max(
    1,
    Math.ceil(periods.length / PERIODS_PER_CARD_PAGE),
  );
  const safePeriodPage = Math.min(periodPage, totalPeriodPages);
  const startIdx = (safePeriodPage - 1) * PERIODS_PER_CARD_PAGE;
  const visiblePeriods = periods.slice(
    startIdx,
    startIdx + PERIODS_PER_CARD_PAGE,
  );

  function handleToggleCard() {
    if (isExpanded) {
      setPeriodPage(1);
    }
    onToggle();
  }

  return (
    <li>
      <article className="overflow-hidden rounded-panel bg-primary text-cream">
        <button
          type="button"
          aria-expanded={isExpanded}
          aria-controls={detailsId}
          onClick={handleToggleCard}
          className="hit-target flex w-full flex-col gap-2 p-5 text-left transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-cream"
        >
          <div className="flex w-full flex-wrap items-start justify-between gap-2">
            <h2 className="type-heading text-cream">{event.title}</h2>
            <span
              className={cn(
                "rounded-full px-3 py-0.5 type-meta font-bold",
                event.status === "berlangsung"
                  ? "bg-info text-cream"
                  : "bg-warning text-ink",
              )}
            >
              {event.status === "berlangsung" ? "Berlangsung" : "Akan datang"}
            </span>
          </div>

          <p className="type-secondary text-cream/85">{event.location}</p>

          <div className="mt-2 flex w-full items-center justify-between gap-2 border-t border-cream/20 pt-3">
            <span className="type-meta text-cream/80 tabular-nums">
              {hasHistory
                ? `${periods.length} riwayat keikutsertaan`
                : "Keikutsertaan pertama"}
            </span>
            <span className="inline-flex items-center gap-1.5 type-label text-cream">
              {isExpanded ? "Tutup riwayat" : "Lihat riwayat"}
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-4 transition-transform duration-200 motion-reduce:transition-none",
                  isExpanded && "rotate-180",
                )}
              />
            </span>
          </div>
        </button>

        <SmoothExpand open={isExpanded} id={detailsId}>
          <div className="border-t border-cream/20 px-5 pb-5 pt-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="type-meta font-bold text-cream/90">
                Riwayat keikutsertaan AK Bakery
              </p>
              {periods.length > PERIODS_PER_CARD_PAGE && (
                <span className="type-meta tabular-nums text-cream/75">
                  {startIdx + 1}–{Math.min(startIdx + PERIODS_PER_CARD_PAGE, periods.length)} dari {periods.length} periode
                </span>
              )}
            </div>

            <ol className="space-y-3.5">
              {visiblePeriods.map((period, localIndex) => {
                const globalIndex = startIdx + localIndex;
                const isCurrent =
                  globalIndex === 0 &&
                  period.startDate.slice(0, 10) <= selectedDateKey &&
                  selectedDateKey < period.endDate.slice(0, 10);
                const isLast = localIndex === visiblePeriods.length - 1;
                return (
                  <li
                    key={period.id}
                    className="relative grid grid-cols-[1.25rem_minmax(0,1fr)] gap-3"
                  >
                    <div className="relative flex flex-col items-center">
                      <span
                        aria-hidden="true"
                        className={cn(
                          "mt-1 size-3.5 shrink-0 rounded-full",
                          isCurrent
                            ? "border-2 border-warning bg-primary"
                            : "bg-warning",
                        )}
                      />
                      {!isLast && (
                        <span
                          aria-hidden="true"
                          className="mt-1 flex-1 border-l-2 border-dashed border-warning/70"
                        />
                      )}
                    </div>

                    <div className="min-w-0 pb-1">
                      <p className="type-label text-cream">
                        {formatPeriodRange(period.startDate, period.endDate)}
                        {isCurrent && (
                          <span className="ml-2 type-meta font-normal text-cream/80">
                            (Jadwal ini)
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 type-secondary text-cream/85">
                        {period.location}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>

            {totalPeriodPages > 1 && (
              <div className="mt-4 flex items-center justify-between gap-2 border-t border-cream/20 pt-3">
                <button
                  type="button"
                  disabled={safePeriodPage <= 1}
                  onClick={() => setPeriodPage((p) => Math.max(1, p - 1))}
                  aria-label="Halaman riwayat periode sebelumnya"
                  className="hit-target inline-flex items-center gap-1 rounded-control border border-cream/30 px-2.5 type-meta font-bold text-cream transition-colors hover:bg-cream/15 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft aria-hidden="true" className="size-4" />
                  <span>Sebelumnya</span>
                </button>
                <span className="type-meta font-bold tabular-nums text-cream/90">
                  Hal {safePeriodPage} / {totalPeriodPages}
                </span>
                <button
                  type="button"
                  disabled={safePeriodPage >= totalPeriodPages}
                  onClick={() =>
                    setPeriodPage((p) => Math.min(totalPeriodPages, p + 1))
                  }
                  aria-label="Halaman riwayat periode berikutnya"
                  className="hit-target inline-flex items-center gap-1 rounded-control border border-cream/30 px-2.5 type-meta font-bold text-cream transition-colors hover:bg-cream/15 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span>Berikutnya</span>
                  <ChevronRight aria-hidden="true" className="size-4" />
                </button>
              </div>
            )}

            {!hasHistory && (
              <p className="mt-3 type-meta text-cream/80">
                Pertama kali AK Bakery mengikuti event ini.
              </p>
            )}
          </div>
        </SmoothExpand>
      </article>
    </li>
  );
}
