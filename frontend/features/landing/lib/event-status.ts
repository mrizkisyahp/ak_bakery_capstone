import type { EventItem } from "../types";

export type EventStatus = "berlangsung" | "akan-datang" | "selesai";

const UPCOMING_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export function getEventStatus(event: Pick<EventItem, "startDate" | "endDate">, now: Date): EventStatus | null {
    const start = new Date(event.startDate).getTime();
    const end = new Date(event.endDate).getTime();
    const current = now.getTime();

    if (current >= end) return "selesai";
    if (current >= start) return "berlangsung";
    if (start - current <= UPCOMING_WINDOW_MS) return "akan-datang";
    return null;
}