import type { EventItem } from "@/features/landing/types";

export interface WeekDayOption {
  dateKey: string; // YYYY-MM-DD (Asia/Jakarta)
  dayMonthLabel: string; // e.g. "07 Des"
  weekdayLabel: string; // e.g. "Sen"
  fullLabel: string; // e.g. "Senin, 7 Desember 2026"
  isToday: boolean;
}

const JAKARTA_TZ = "Asia/Jakarta";

export function toJakartaDateKey(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: JAKARTA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * Menghasilkan 7 hari ke depan (Hari ini + 6 hari ke depan) dalam zona WIB.
 * Selaras dengan aturan jendela "Akan datang" 7 hari pada sistem AK Bakery.
 */
export function buildUpcomingWeekDays(referenceIso: string): WeekDayOption[] {
  const baseKey = toJakartaDateKey(referenceIso);
  const [year, month, day] = baseKey.split("-").map(Number);

  const dayMonthFormatter = new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    day: "2-digit",
    month: "short",
  });
  const weekdayFormatter = new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    weekday: "short",
  });
  const fullFormatter = new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return Array.from({ length: 7 }, (_, offset) => {
    // 12:00 UTC selalu jatuh pada tanggal kalender yang sama di Asia/Jakarta (UTC+7)
    const noonUtc = new Date(Date.UTC(year, month - 1, day + offset, 5, 0, 0));
    return {
      dateKey: toJakartaDateKey(noonUtc),
      dayMonthLabel: dayMonthFormatter.format(noonUtc),
      weekdayLabel: weekdayFormatter.format(noonUtc),
      fullLabel: fullFormatter.format(noonUtc),
      isToday: offset === 0,
    };
  });
}

/**
 * Mengecek apakah event berlangsung pada tanggal WIB tertentu.
 * Batas akhir (endDate) bersifat eksklusif sesuai DB event_periods.
 */
export function isEventActiveOnDate(
  event: Pick<EventItem, "startDate" | "endDate">,
  dateKey: string,
): boolean {
  const dayStartMs = new Date(`${dateKey}T00:00:00+07:00`).getTime();
  const dayEndMs = dayStartMs + 24 * 60 * 60 * 1000;
  const eventStartMs = new Date(event.startDate).getTime();
  const eventEndMs = new Date(event.endDate).getTime();

  return eventStartMs < dayEndMs && eventEndMs > dayStartMs;
}

/**
 * Memformat rentang tanggal event_periods dengan batas akhir eksklusif.
 * Contoh: 2026-11-10T00:00+07:00 s/d 2026-11-13T00:00+07:00 -> "10 November – 12 November 2026"
 */
export function formatPeriodRange(startIso: string, endIso: string): string {
  const start = new Date(startIso);
  const inclusiveEnd = new Date(new Date(endIso).getTime() - 1);

  const startKey = toJakartaDateKey(start);
  const endKey = toJakartaDateKey(inclusiveEnd);

  const fullFmt = new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  if (startKey === endKey || inclusiveEnd.getTime() < start.getTime()) {
    return fullFmt.format(start);
  }

  const sameYear = startKey.slice(0, 4) === endKey.slice(0, 4);
  if (sameYear) {
    const dayMonthFmt = new Intl.DateTimeFormat("id-ID", {
      timeZone: JAKARTA_TZ,
      day: "numeric",
      month: "long",
    });
    return `${dayMonthFmt.format(start)} – ${fullFmt.format(inclusiveEnd)}`;
  }

  return `${fullFmt.format(start)} – ${fullFmt.format(inclusiveEnd)}`;
}
