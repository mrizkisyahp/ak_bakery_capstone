import type { PaymentMethod, SpgEventAssignment } from "../types";

const JAKARTA_TZ = "Asia/Jakarta";

export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  TUNAI: "Tunai",
  QRIS: "QRIS",
  TRANSFER: "Transfer",
};

export function formatWibTime(iso: string): string {
  const time = new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
  return `${time.replace(".", ":")} WIB`;
}

export function formatWibDateTimeShort(iso: string): string {
  const datePart = new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    day: "numeric",
    month: "long",
  }).format(new Date(iso));
  return `${datePart} ${formatWibTime(iso)}`;
}

export function formatEventDateRangeShort(
  startsAt: string,
  endsAt: string,
): string {
  const start = new Date(startsAt);
  const inclusiveEnd = new Date(new Date(endsAt).getTime() - 1);
  const fullFmt = new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const shortFmt = new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    day: "numeric",
    month: "long",
  });
  if (fullFmt.format(start) === fullFmt.format(inclusiveEnd)) {
    return fullFmt.format(start);
  }
  return `${shortFmt.format(start)} – ${fullFmt.format(inclusiveEnd)}`;
}

export function formatEventDateRangeFull(
  startsAt: string,
  endsAt: string,
): string {
  const start = new Date(startsAt);
  const inclusiveEnd = new Date(new Date(endsAt).getTime() - 1);
  const startFmt = new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    weekday: "long",
    day: "numeric",
  });
  const endFmt = new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const sameDay =
    new Intl.DateTimeFormat("en-CA", { timeZone: JAKARTA_TZ }).format(start) ===
    new Intl.DateTimeFormat("en-CA", { timeZone: JAKARTA_TZ }).format(
      inclusiveEnd,
    );
  if (sameDay) return endFmt.format(start);
  return `${startFmt.format(start)} – ${endFmt.format(inclusiveEnd)}`;
}

export interface EventDayChip {
  dateKey: string; // YYYY-MM-DD WIB
  dayMonthLabel: string; // "13 Nov"
  weekdayLabel: string; // "Jum"
  fullLabel: string; // "Jumat, 13 November 2026"
  status: "past" | "today" | "future";
}

export function buildAssignmentDays(
  assignment: Pick<SpgEventAssignment, "startsAt" | "endsAt">,
  todayKey: string,
): EventDayChip[] {
  const startKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: JAKARTA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(assignment.startsAt));
  const endInclusiveDate = new Date(new Date(assignment.endsAt).getTime() - 1);
  const endKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: JAKARTA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(endInclusiveDate);

  const [sy, sm, sd] = startKey.split("-").map(Number);
  const [ey, em, ed] = endKey.split("-").map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  const totalDays = Math.max(
    1,
    Math.min(31, Math.round((endUtc - startUtc) / (24 * 60 * 60 * 1000)) + 1),
  );

  const dayMonthFmt = new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    day: "2-digit",
    month: "short",
  });
  const weekdayFmt = new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    weekday: "short",
  });
  const fullFmt = new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return Array.from({ length: totalDays }, (_, offset) => {
    const noonUtc = new Date(Date.UTC(sy, sm - 1, sd + offset, 5, 0, 0));
    const dateKey = new Intl.DateTimeFormat("en-CA", {
      timeZone: JAKARTA_TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(noonUtc);
    const status: EventDayChip["status"] =
      dateKey < todayKey ? "past" : dateKey === todayKey ? "today" : "future";

    return {
      dateKey,
      dayMonthLabel: dayMonthFmt.format(noonUtc),
      weekdayLabel: weekdayFmt.format(noonUtc),
      fullLabel: fullFmt.format(noonUtc),
      status,
    };
  });
}

export function createClientRequestKey(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `pos-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
