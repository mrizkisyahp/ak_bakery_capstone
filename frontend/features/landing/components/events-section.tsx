import { ArrowRight, CalendarDays, MapPin } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { Section } from "@/components/shared/section";
import { SectionError } from "@/components/shared/section-error";
import { SnapCarousel } from "@/components/shared/snap-carousel";
import { SafeImage } from "@/components/ui/safe-image";
import { Tabs, type TabItem } from "@/components/ui/tabs";
import { cn } from "@/lib/cn";
import { formatDateLong } from "@/lib/format";
import { getLandingEvents, safely, type LandingEvent } from "../api";
import { MAX_LANDING_EVENTS_PER_TAB } from "../constants";
import type { EventStatus } from "../lib/event-status";

const STATUS_META: Record<
  EventStatus,
  { label: string; chipClassName: string }
> = {
  berlangsung: {
    label: "Berlangsung",
    chipClassName: "bg-secondary text-cream",
  },
  "akan-datang": {
    label: "Akan datang",
    chipClassName: "bg-warning text-ink",
  },
  selesai: {
    label: "Selesai",
    chipClassName: "bg-surface-subtle text-muted border border-ink/12",
  },
};

const TAB_ORDER: EventStatus[] = ["berlangsung", "akan-datang", "selesai"];

export function EventCard({ event }: { event: LandingEvent }) {
  const { label, chipClassName } = STATUS_META[event.status];
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-panel border border-ink/10 bg-surface-card transition-colors duration-150 hover:border-primary/30">
      <div className="relative">
        <SafeImage
          src={event.imageUrl}
          alt={event.imageAlt}
          width={800}
          height={600}
          sizes="(min-width: 80rem) 30vw, (min-width: 48rem) 45vw, 88vw"
          className="aspect-4/3 w-full object-cover"
        />
      </div>

      <div className="flex flex-1 flex-col p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <time
            dateTime={event.startDate}
            className="inline-flex items-center gap-1.5 type-meta font-bold text-primary"
          >
            <CalendarDays aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{formatDateLong(event.startDate)}</span>
          </time>

          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 type-meta font-bold",
              chipClassName,
            )}
          >
            {label}
          </span>
        </div>

        <h3 className="mt-2.5 type-heading text-ink">{event.title}</h3>

        <p className="mt-1.5 inline-flex items-start gap-1.5 type-secondary text-muted">
          <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{event.location}</span>
        </p>
      </div>
    </article>
  );
}

export async function EventSection() {
  const events = await safely(() => getLandingEvents(), "landing-events");
  const eventsByStatus = (status: EventStatus) =>
    (events ?? [])
      .filter((event) => event.status === status)
      .slice(0, MAX_LANDING_EVENTS_PER_TAB);

  const tabs: TabItem[] = TAB_ORDER.map((status) => {
    const list = eventsByStatus(status);
    const { label } = STATUS_META[status];
    return {
      id: status,
      label,
      content:
        list.length === 0 ? (
          <EmptyState
            message={`Belum ada event berstatus ${label.toLowerCase()}.`}
          />
        ) : (
          <SnapCarousel
            label={`Event ${label.toLowerCase()}`}
            slideClassName="w-[88%] md:w-[calc((100%-1rem)/2)] xl:w-[calc((100%-2rem)/3)]"
          >
            {list.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </SnapCarousel>
        ),
    };
  });

  const defaultTab =
    TAB_ORDER.find((status) => eventsByStatus(status).length > 0) ??
    "berlangsung";

  return (
    <Section
      id="event"
      title="Event"
      subtitle="Jadwal bazar yang sedang dan akan diikuti AK Bakery beserta dokumentasi acara sebelumnya."
      action={
        <Link
          href="/event"
          className="hit-target inline-flex items-center gap-1.5 type-secondary font-bold text-primary underline-offset-4 transition-colors duration-150 hover:underline"
        >
          <span>Lihat semua event</span>
          <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
        </Link>
      }
    >
      {!events ? (
        <SectionError message="Daftar event belum bisa dimuat. Coba muat ulang halaman ini." />
      ) : (
        <Tabs label="Status event" tabs={tabs} defaultTabId={defaultTab} />
      )}
    </Section>
  );
}
