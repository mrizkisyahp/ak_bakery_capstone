import type { Metadata } from "next";
import { EmptyState } from "@/components/shared/empty-state";
import { SectionError } from "@/components/shared/section-error";
import { ButtonLink } from "@/components/ui/button-link";
import { getLandingEvents, safely } from "@/features/landing/api";
import { EventCard } from "@/features/landing/components/events-section";

export const metadata: Metadata = {
  title: "Event",
  description: "Daftar bazar dan event yang diikuti AK Bakery.",
  alternates: { canonical: "/event" },
};

export default async function EventListPage() {
  const events = await safely(() => getLandingEvents());

  return (
    <section
      aria-labelledby="semua-event-title"
      className="px-4 py-12 md:px-8 md:py-16"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="semua-event-title" className="type-hero">
          Event AK Bakery
        </h1>
        <ButtonLink href="/" variant="outline">
          Kembali ke beranda
        </ButtonLink>
      </div>

      <div className="mt-8">
        {!events ? (
          <SectionError message="Daftar event belum bisa dimuat. Coba muat ulang halaman ini." />
        ) : events.length === 0 ? (
          <EmptyState message="Belum ada event yang tercatat saat ini." />
        ) : (
          <ul className="grid gap-8 md:grid-cols-2 xl:grid-cols-3">
            {events.map((event) => (
              <li key={event.id}>
                <EventCard event={event} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
