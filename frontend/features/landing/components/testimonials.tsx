import { MessageSquarePlus, Quote, Star } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { Section } from "@/components/shared/section";
import { SectionError } from "@/components/shared/section-error";
import { SnapCarousel } from "@/components/shared/snap-carousel";
import { cn } from "@/lib/cn";
import { getTestimonials, safely } from "../api";

const LANDING_TESTIMONIAL_LIMIT = 6;

function RatingStars({ rating }: { rating: number }) {
  const clamped = Math.min(5, Math.max(1, Math.round(rating)));
  return (
    <div
      role="img"
      aria-label={`Penilaian ${clamped} dari 5 bintang`}
      className="inline-flex items-center gap-0.5"
    >
      {Array.from({ length: 5 }).map((_, idx) => (
        <Star
          key={idx}
          aria-hidden="true"
          className={cn(
            "size-4",
            idx < clamped
              ? "fill-warning text-warning"
              : "fill-surface-subtle text-ink/20",
          )}
        />
      ))}
    </div>
  );
}

export async function Testimonials() {
  const items = await safely(() => getTestimonials(), "testimonials");
  const featured = items ? items.slice(0, LANDING_TESTIMONIAL_LIMIT) : null;

  return (
    <Section
      id="testimoni"
      title="Testimoni pelanggan"
      subtitle="Cerita dan penilaian langsung dari pelanggan acara, instansi, dan keluarga."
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
        <>
          {/* Mobile (< md): Carousel geser horizontal agar halaman tidak penuh dan tetap nyaman dibaca */}
          <div className="md:hidden">
            <SnapCarousel
              label="Testimoni pelanggan AK Bakery"
              slideClassName="w-[82%] sm:w-[62%]"
            >
              {featured.map((item, index) => (
                <figure
                  key={item.id}
                  className={cn(
                    "flex h-full flex-col justify-between rounded-panel border p-4",
                    index % 3 === 1
                      ? "border-warning/40 bg-surface-warm/45"
                      : "border-ink/10 bg-surface-card",
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      {typeof item.rating === "number" ? (
                        <RatingStars rating={item.rating} />
                      ) : (
                        <span />
                      )}
                      <Quote
                        aria-hidden="true"
                        className="size-4 shrink-0 text-primary/20"
                      />
                    </div>

                    <blockquote
                      title={item.quote}
                      className="mt-2.5 line-clamp-4 type-secondary leading-relaxed text-ink"
                    >
                      &ldquo;{item.quote}&rdquo;
                    </blockquote>
                  </div>

                  <figcaption className="mt-3 border-t border-ink/10 pt-2.5 type-meta font-bold text-muted">
                    {item.author}
                  </figcaption>
                </figure>
              ))}
            </SnapCarousel>
          </div>

          {/* Tablet & Desktop (>= md): Grid 2-3 kolom */}
          <ul className="hidden gap-5 md:grid md:grid-cols-2 lg:grid-cols-3">
            {featured.map((item, index) => (
              <li key={item.id}>
                <figure
                  className={cn(
                    "flex h-full flex-col justify-between rounded-panel border p-5 transition-colors duration-150",
                    index % 3 === 1
                      ? "border-warning/40 bg-surface-warm/45"
                      : "border-ink/10 bg-surface-card",
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      {typeof item.rating === "number" ? (
                        <RatingStars rating={item.rating} />
                      ) : (
                        <span />
                      )}
                      <Quote
                        aria-hidden="true"
                        className="size-5 shrink-0 text-primary/20"
                      />
                    </div>

                    <blockquote className="mt-3 type-body leading-relaxed text-ink">
                      &ldquo;{item.quote}&rdquo;
                    </blockquote>
                  </div>

                  <figcaption className="mt-4 border-t border-ink/10 pt-3 type-secondary font-bold text-muted">
                    {item.author}
                  </figcaption>
                </figure>
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}
