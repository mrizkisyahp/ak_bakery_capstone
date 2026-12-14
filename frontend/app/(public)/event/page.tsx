import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { Section } from "@/components/shared/section";
import { SectionError } from "@/components/shared/section-error";
import { ButtonLink } from "@/components/ui/button-link";
import { Skeleton } from "@/components/ui/skeleton";
import { CompletedEventCard } from "@/features/events/components/completed-event-card";
import { CompletedEventsPagination } from "@/features/events/components/completed-events-pagination";
import { EventWeekSchedule } from "@/features/events/components/event-week-schedule";
import {
  getCompletedEvents,
  getEventScheduleData,
  safely,
} from "@/features/landing/api";

import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: "Jadwal Bazar & Event",
  description:
    "Jadwal bazar 7 hari ke depan, riwayat keikutsertaan, dan dokumentasi event selesai AK Bakery.",
  alternates: { canonical: "/event" },
  openGraph: {
    title: "Jadwal Bazar & Event | AK Bakery",
    description:
      "Jadwal bazar 7 hari ke depan, riwayat keikutsertaan, dan dokumentasi event selesai AK Bakery.",
    url: "/event",
  },
  twitter: {
    card: "summary_large_image",
    title: "Jadwal Bazar & Event | AK Bakery",
    description:
      "Jadwal bazar 7 hari ke depan, riwayat keikutsertaan, dan dokumentasi event selesai AK Bakery.",
  },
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

  const siteBase = env.siteUrl.replace(/\/+$/, "");
  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Beranda",
        item: siteBase,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Jadwal Bazar & Event",
        item: `${siteBase}/event`,
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, "\\u003c"),
        }}
      />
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
          <section
            aria-busy="true"
            aria-label="Memuat daftar event selesai"
            className="mx-auto max-w-7xl px-4 py-12 md:px-8"
          >
            <Skeleton className="h-8 w-44" />
            <div className="mt-6 grid gap-8 md:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div
                  key={idx}
                  className="space-y-3 rounded-panel border border-ink/10 bg-surface-card p-3.5"
                >
                  <Skeleton className="aspect-[16/10] w-full rounded-control" />
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-5 w-4/5" />
                  <Skeleton className="h-3.5 w-full" />
                </div>
              ))}
            </div>
          </section>
        }
      >
        <CompletedEventsFromUrl searchParams={searchParams} />
      </Suspense>
    </>
  );
}
