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
    chipClassName: "bg-info text-cream",
  },
  "akan-datang": {
    label: "Akan datang",
    chipClassName: "bg-warning text-ink",
  },
  selesai: {
    label: "Selesai",
    chipClassName: "bg-primary text-cream",
  },
};

const TAB_ORDER: EventStatus[] = ["berlangsung", "akan-datang", "selesai"];

export function EventCard({ event }: { event: LandingEvent }) {
  const { label, chipClassName } = STATUS_META[event.status];
  return (
    <article>
      <SafeImage
        src={event.imageUrl}
        alt={event.imageAlt}
        width={800}
        height={600}
        sizes="(min-width: 80rem) 30vw, (min-width: 48rem) 45vw, 88vw"
        className="aspect-4/3 w-full rounded-2xl object-cover"
      />
      <div className="mt-2 flex items-center justify-between gap-2">
        <time dateTime={event.startDate} className="type-secondary text-muted">
          {formatDateLong(event.startDate)}
        </time>

        <span
          className={cn(
            "rounded-full px-3 py-1 type-secondary font-bold",
            chipClassName,
          )}
        >
          {label}
        </span>
      </div>

      <h3 className="mt-2 type-heading">{event.title}</h3>

      <p className="mt-1 type-secondary text-muted">{event.location}</p>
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
            slideClassName="w-[88%] md:w-[calc(50%-0.5rem)] xl:w-[calc(33.333%-0.75rem)]"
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
      action={
        <Link
          href="/event"
          className="hit-target inline-flex items-center type-script underline underline-offset-4 transition-colors duration-150 hover:text-primary"
        >
          Lihat semua event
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
