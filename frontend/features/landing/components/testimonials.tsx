import { EmptyState } from "@/components/shared/empty-state";
import { Section } from "@/components/shared/section";
import { SectionError } from "@/components/shared/section-error";
import { cn } from "@/lib/cn";
import { getTestimonials, safely } from "../api";

const CARD_VARIANTS = [
  "border-primary bg-surface-subtle rounded-tl-lg rounded-tr-3xl rounded-bl-3xl rounded-br-none",
  "border-secondary bg-surface-warm rounded-tl-3xl rounded-tr-lg rounded-bl-none rounded-br-3xl",
] as const;

export async function Testimonials() {
  const items = await safely(() => getTestimonials(), "testimonials");

  return (
    <Section id="testimoni" title="Testimoni pelanggan">
      {!items ? (
        <SectionError message="Testimoni belum bisa dimuat. Coba muat ulang halaman ini." />
      ) : items.length === 0 ? (
        <EmptyState message="Belum ada testimoni pelanggan yang ditampilkan." />
      ) : (
        <ul className="grid gap-6 md:grid-cols-2">
          {items.map((item, index) => (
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
