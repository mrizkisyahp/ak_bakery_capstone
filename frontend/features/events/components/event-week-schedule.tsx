"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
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

interface EventWeekScheduleProps {
  events: LandingEvent[];
  referenceDateIso: string;
}

export function EventWeekSchedule({
  events,
  referenceDateIso,
}: EventWeekScheduleProps) {
  const weekDays = buildUpcomingWeekDays(referenceDateIso);
  const activeOrUpcoming = events.filter(
    (event) => event.status === "berlangsung" || event.status === "akan-datang",
  );

  const [selectedDateKey, setSelectedDateKey] = useState(
    weekDays[0]?.dateKey ?? "",
  );
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const eventsOnSelectedDay = activeOrUpcoming.filter((event) =>
    isEventActiveOnDate(event, selectedDateKey),
  );
  const selectedDayMeta = weekDays.find(
    (day) => day.dateKey === selectedDateKey,
  );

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
              onClick={() => setSelectedDateKey(day.dateKey)}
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
                    "mt-1 size-1.5 rounded-full",
                    isSelected ? "bg-warning" : "bg-primary",
                  )}
                />
              )}
            </button>
          );
        })}
        </div>
      </RubberBandContainer>

      {/* Daftar jadwal event pada tanggal terpilih */}
      <div aria-live="polite" className="mt-6">
        {selectedDayMeta && (
          <p className="mb-4 type-secondary text-muted">
            Jadwal untuk{" "}
            <strong className="font-bold text-ink">
              {selectedDayMeta.fullLabel}
            </strong>
          </p>
        )}

        {eventsOnSelectedDay.length === 0 ? (
          <EmptyState message="Belum ada jadwal event pada tanggal ini. Pilih tanggal bertanda titik untuk melihat jadwal bazar AK Bakery." />
        ) : (
          <ul className="space-y-5 md:grid md:grid-cols-2 md:items-start md:gap-6 md:space-y-0">
            {eventsOnSelectedDay.map((event) => (
              <ScheduleEventCard
                key={event.id}
                event={event}
                isExpanded={Boolean(expandedIds[event.id])}
                onToggle={() => toggleExpand(event.id)}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

interface ScheduleEventCardProps {
  event: LandingEvent;
  isExpanded: boolean;
  onToggle: () => void;
}

function ScheduleEventCard({
  event,
  isExpanded,
  onToggle,
}: ScheduleEventCardProps) {
  const detailsId = useId();
  const periods: EventPeriodRecord[] =
    event.periods && event.periods.length > 0
      ? [...event.periods].sort(
          (a, b) =>
            new Date(b.startDate).getTime() - new Date(a.startDate).getTime(),
        )
      : [
          {
            id: `${event.id}-current`,
            startDate: event.startDate,
            endDate: event.endDate,
            location: event.location,
          },
        ];

  const hasHistory = periods.length > 1;

  return (
    <li>
      <article className="overflow-hidden rounded-panel bg-primary text-cream">
        <button
          type="button"
          aria-expanded={isExpanded}
          aria-controls={detailsId}
          onClick={onToggle}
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
            <p className="mb-3 type-meta font-bold text-cream/90">
              Riwayat keikutsertaan AK Bakery
            </p>

            <ol className="space-y-4">
              {periods.map((period, index) => {
                const isCurrent = index === 0;
                const isLast = index === periods.length - 1;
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
                      <p className="mt-1 type-secondary text-cream/85">
                        {period.location}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>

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
