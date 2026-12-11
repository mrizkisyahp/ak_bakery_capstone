import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { Section } from "@/components/shared/section";
import { SectionError } from "@/components/shared/section-error";
import { ButtonLink } from "@/components/ui/button-link";
import { CompletedEventCard } from "@/features/events/components/completed-event-card";
import { CompletedEventsPagination } from "@/features/events/components/completed-events-pagination";
import { EventWeekSchedule } from "@/features/events/components/event-week-schedule";
import {
  getCompletedEvents,
  getEventScheduleData,
  safely,
} from "@/features/landing/api";

export const metadata: Metadata = {
  title: "Event",
  description:
    "Jadwal bazar 7 hari ke depan, riwayat keikutsertaan, dan dokumentasi event selesai AK Bakery.",
  alternates: { canonical: "/event" },
};

const MAX_PAGE = 100;

function parsePage(value: string | undefined): number {
  const page = Number.parseInt(value ?? "", 10);
  return Number.isInteger(page) && page > 0 ? Math.min(page, MAX_PAGE) : 1;
}

interface EventPageProps {
  searchParams: Promise<{ page?: string }>;
}

async function CompletedEventsFromUrl({ searchParams }: EventPageProps) {
  const { page } = await searchParams;
  const result = await safely(
    () => getCompletedEvents(parsePage(page)),
    "completed-events",
  );

  return (
    <Section id="event-selesai" title="Event selesai">
      {!result ? (
        <SectionError message="Daftar event selesai belum bisa dimuat. Coba muat ulang halaman ini." />
      ) : result.items.length === 0 ? (
        <EmptyState message="Belum ada dokumentasi event selesai saat ini." />
      ) : (
        <>
          <ul className="grid gap-8 md:grid-cols-2 xl:grid-cols-3">
            {result.items.map((event) => (
              <li key={event.id}>
                <CompletedEventCard event={event} />
              </li>
            ))}
          </ul>

          <CompletedEventsPagination
            currentPage={result.page}
            totalPages={result.totalPages}
          />
        </>
      )}
    </Section>
  );
}

export default async function EventListPage({ searchParams }: EventPageProps) {
  const schedule = await safely(
    () => getEventScheduleData(),
    "active-event-schedule",
  );

  return (
    <>
      <section
        aria-labelledby="event-page-title"
        className="px-4 pt-8 pb-6 md:px-8 md:pt-12"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 id="event-page-title" className="type-hero">
            Event
          </h1>
          <ButtonLink href="/" variant="outline">
            Kembali ke beranda
          </ButtonLink>
        </div>

        <div className="mt-6">
          {!schedule ? (
            <SectionError message="Jadwal event belum bisa dimuat. Coba muat ulang halaman ini." />
          ) : (
            <EventWeekSchedule
              events={schedule.events}
              referenceDateIso={schedule.referenceDateIso}
            />
          )}
        </div>
      </section>

      <Suspense
        fallback={
          <p aria-busy="true" className="px-4 py-12 text-muted md:px-8">
            Memuat daftar event selesai…
          </p>
        }
      >
        <CompletedEventsFromUrl searchParams={searchParams} />
      </Suspense>
    </>
  );
}
