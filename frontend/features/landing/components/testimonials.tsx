import { MessageSquarePlus } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { Section } from "@/components/shared/section";
import { SectionError } from "@/components/shared/section-error";
import { cn } from "@/lib/cn";
import { getTestimonials, safely } from "../api";

const CARD_VARIANTS = [
  "border-primary bg-surface-subtle rounded-tl-lg rounded-tr-3xl rounded-bl-3xl rounded-br-none",
  "border-secondary bg-surface-warm rounded-tl-3xl rounded-tr-lg rounded-bl-none rounded-br-3xl",
] as const;

const LANDING_TESTIMONIAL_LIMIT = 6;

export async function Testimonials() {
  const items = await safely(() => getTestimonials(), "testimonials");
  const featured = items ? items.slice(0, LANDING_TESTIMONIAL_LIMIT) : null;

  return (
    <Section
      id="testimoni"
      title="Testimoni pelanggan"
      action={
        <Link
          href="/feedback"
          className="hit-target inline-flex shrink-0 items-center gap-1.5 rounded-control border border-primary/50 bg-surface-card px-3.5 type-secondary font-bold text-primary transition-colors duration-150 hover:bg-primary hover:text-cream"
        >
          <MessageSquarePlus aria-hidden="true" className="size-4 shrink-0" />
          <span>Tulis Ulasan</span>
        </Link>
      }
    >
      {!featured ? (
        <SectionError message="Testimoni belum bisa dimuat. Coba muat ulang halaman ini." />
      ) : featured.length === 0 ? (
        <EmptyState message="Belum ada testimoni pelanggan yang ditampilkan." />
      ) : (
        <ul className="grid gap-6 md:grid-cols-2">
          {featured.map((item, index) => (
            <li key={item.id}>
              <figure
                className={cn(
                  "h-full border-2 p-5",
                  CARD_VARIANTS[index % 2],
                )}
              >
                <figcaption className="type-secondary font-bold text-muted">
                  {item.author}
                </figcaption>

                <blockquote className="mt-2 type-body">
                  {item.quote}
                </blockquote>
              </figure>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
