import { ArrowRight, Award, PackageCheck } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { Section } from "@/components/shared/section";
import { SectionError } from "@/components/shared/section-error";
import { SnapCarousel } from "@/components/shared/snap-carousel";
import { ButtonLink } from "@/components/ui/button-link";
import { SafeImage } from "@/components/ui/safe-image";
import { getBestSellers, safely } from "../api";

/**
 * Aksen ranting gandum organik sangat halus (inline SVG < 1 KB) untuk kartu Terlaris #1.
 */
function SubtleWheatAccent({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 64"
      fill="none"
      className={className}
    >
      <path
        d="M14 54C24 44 36 30 48 12"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <ellipse
        cx="26"
        cy="34"
        rx="4"
        ry="7"
        transform="rotate(-35 26 34)"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <ellipse
        cx="35"
        cy="24"
        rx="3.8"
        ry="6.5"
        transform="rotate(-35 35 24)"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <ellipse
        cx="35"
        cy="39"
        rx="4"
        ry="7"
        transform="rotate(42 35 39)"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <ellipse
        cx="44"
        cy="29"
        rx="3.8"
        ry="6.5"
        transform="rotate(42 44 29)"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
}

export async function BestSellers() {
  const items = await safely(() => getBestSellers(), "best-sellers");
  const primaryItem = items?.[0] ?? null;
  const secondItem = items?.[1] ?? null;
  const thirdItem = items?.[2] ?? null;
  const fourthItem = items?.[3] ?? null;
  const extraItems = items && items.length > 4 ? items.slice(4) : [];

  return (
    <Section
      id="terlaris"
      title="Terlaris"
      subtitle="Pilihan roti paling sering dipesan oleh pelanggan keluarga, acara bazar, dan instansi."
      action={
        <Link
          href="#katalog"
          className="hit-target inline-flex items-center gap-1.5 rounded-full border border-ink/20 bg-surface-card px-4 type-meta font-bold text-ink transition-colors duration-150 hover:border-primary hover:bg-surface-warm hover:text-primary"
        >
          <span>Lihat semua katalog</span>
          <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
        </Link>
      }
    >
      {!items ? (
        <SectionError message="Produk terlaris belum bisa dimuat. Coba muat ulang halaman ini." />
      ) : items.length === 0 ? (
        <EmptyState message="Daftar produk terlaris belum tersedia." />
      ) : (
        <div className="space-y-4 lg:space-y-5">
          {/* Mobile & Tablet (< lg): Slot #1 ringkas + carousel geser horizontal agar halaman tidak memanjang */}
          <div className="space-y-3.5 lg:hidden">
            {primaryItem && (
              <article className="relative grid grid-cols-[6.75rem_minmax(0,1fr)] items-center gap-3.5 overflow-hidden rounded-panel border border-warning/60 bg-surface-card p-3.5 sm:grid-cols-[9rem_minmax(0,1fr)] sm:p-4">
                <div className="overflow-hidden rounded-control bg-surface-warm/50 p-1.5">
                  <SafeImage
                    src={primaryItem.imageUrl}
                    alt={primaryItem.name}
                    width={320}
                    height={320}
                    sizes="140px"
                    className="aspect-square w-full rounded-[calc(var(--radius-control)-2px)] object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <span className="inline-flex items-center gap-1 rounded-full border border-warning bg-surface-warm px-2.5 py-0.5 text-[11px] font-bold text-ink">
                    <Award
                      aria-hidden="true"
                      className="size-3 shrink-0 text-primary"
                    />
                    <span>Terlaris #1</span>
                  </span>
                  <h3
                    title={primaryItem.name}
                    className="mt-1.5 line-clamp-2 type-heading text-ink"
                  >
                    {primaryItem.name}
                  </h3>
                  {primaryItem.description && (
                    <p
                      title={primaryItem.description}
                      className="mt-1 line-clamp-2 type-meta text-muted"
                    >
                      {primaryItem.description}
                    </p>
                  )}
                </div>
              </article>
            )}

            {items.length > 1 && (
              <SnapCarousel
                label="Daftar produk terlaris lainnya"
                slideClassName="w-[68%] sm:w-[44%]"
              >
                {items.slice(1).map((item, idx) => {
                  const rank = idx + 2;
                  const isHighlight = rank === 4;
                  return (
                    <article
                      key={item.id}
                      className={
                        isHighlight
                          ? "flex h-full flex-col rounded-panel bg-primary p-3 text-cream"
                          : "flex h-full flex-col rounded-panel border border-ink/12 bg-surface-card p-3 text-ink"
                      }
                    >
                      <div
                        className={
                          isHighlight
                            ? "relative overflow-hidden rounded-control bg-cream/10"
                            : "relative overflow-hidden rounded-control bg-surface-app"
                        }
                      >
                        <SafeImage
                          src={item.imageUrl}
                          alt={item.name}
                          width={320}
                          height={240}
                          sizes="68vw"
                          className="aspect-4/3 w-full object-cover"
                        />
                        <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-surface-warm/95 px-2 py-0.5 text-[11px] font-bold text-ink shadow-xs">
                          <Award
                            aria-hidden="true"
                            className="size-3 shrink-0 text-primary"
                          />
                          #{rank}
                        </span>
                      </div>
                      <h3
                        title={item.name}
                        className={
                          isHighlight
                            ? "mt-2.5 line-clamp-2 type-label text-cream"
                            : "mt-2.5 line-clamp-2 type-label text-ink"
                        }
                      >
                        {item.name}
                      </h3>
                      {item.description && (
                        <p
                          title={item.description}
                          className={
                            isHighlight
                              ? "mt-1 line-clamp-2 type-meta text-cream/85"
                              : "mt-1 line-clamp-2 type-meta text-muted"
                          }
                        >
                          {item.description}
                        </p>
                      )}
                    </article>
                  );
                })}
              </SnapCarousel>
            )}
          </div>

          {/* Desktop (>= lg): Asymmetric Bento Grid penuh sesuai desain editorial AK Bakery */}
          <div className="hidden space-y-5 lg:block">
          {/* Asymmetric Bento Grid sesuai referensi, memakai palet asli AK Bakery */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* SLOT #1: Kartu Utama Besar (Kiri, 6 kolom) */}
            {primaryItem && (
              <article className="relative flex flex-col justify-between overflow-hidden rounded-panel border border-warning/60 bg-surface-card p-6 sm:p-7 lg:col-span-6">
                <SubtleWheatAccent className="pointer-events-none absolute -bottom-2 right-2 size-20 text-warning/35" />

                <div>
                  {/* Pita Lencana Terlaris #1 */}
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-warning bg-surface-warm px-3.5 py-1 type-meta font-bold text-ink">
                      <Award
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-primary"
                      />
                      <span>Terlaris #1</span>
                    </span>
                    <span className="rounded-full border border-ink/12 bg-surface-app px-3 py-1 type-meta font-bold text-muted">
                      Favorit Dapur AK Bakery
                    </span>
                  </div>

                  {/* Foto Produk Besar Terpusat */}
                  <div className="mx-auto mt-6 w-full max-w-xs rounded-[2rem] bg-surface-warm/45 p-4">
                    <SafeImage
                      src={primaryItem.imageUrl}
                      alt={primaryItem.name}
                      width={520}
                      height={520}
                      sizes="(min-width: 64rem) 320px, 75vw"
                      className="aspect-square w-full rounded-panel object-cover"
                    />
                  </div>

                  {/* Teks Produk */}
                  <div className="mt-5 text-center">
                    <h3 className="type-display text-2xl text-ink sm:text-[1.75rem]">
                      {primaryItem.name}
                    </h3>
                    {primaryItem.description && (
                      <p className="mx-auto mt-2 max-w-md type-body text-muted">
                        {primaryItem.description}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-6 flex justify-center">
                  <ButtonLink href="#katalog" className="w-full sm:w-auto">
                    <span>Jelajahi di Katalog</span>
                    <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                  </ButtonLink>
                </div>
              </article>
            )}

            {/* KOLOM KANAN (6 kolom): Slot #2 Lebar + Baris Bawah Slot #3 & #4 */}
            <div className="flex flex-col gap-5 lg:col-span-6">
              {/* SLOT #2: Kartu Horizontal Lebar */}
              {secondItem && (
                <article className="relative grid grid-cols-1 items-center gap-5 rounded-panel border border-ink/12 bg-surface-card p-5 transition-colors duration-150 hover:border-primary/35 sm:grid-cols-[11rem_minmax(0,1fr)]">
                  <div className="relative overflow-hidden rounded-control bg-surface-app p-2">
                    <SafeImage
                      src={secondItem.imageUrl}
                      alt={secondItem.name}
                      width={360}
                      height={360}
                      sizes="(min-width: 64rem) 180px, 80vw"
                      className="aspect-square w-full rounded-[calc(var(--radius-control)-2px)] object-cover"
                    />
                  </div>

                  <div className="min-w-0">
                    <span className="inline-flex items-center gap-1 rounded-full border border-warning/70 bg-surface-warm px-2.5 py-0.5 type-meta font-bold text-ink">
                      <Award
                        aria-hidden="true"
                        className="size-3 shrink-0 text-primary"
                      />
                      <span>Terlaris #2</span>
                    </span>

                    <h3 className="mt-2 type-heading text-ink">
                      {secondItem.name}
                    </h3>
                    {secondItem.description && (
                      <p
                        title={secondItem.description}
                        className="mt-1.5 line-clamp-3 type-secondary text-muted"
                      >
                        {secondItem.description}
                      </p>
                    )}
                  </div>
                </article>
              )}

              {/* BARIS BAWAH KANAN: Slot #3 + Slot #4 / Kartu Aksen Snack Box */}
              <div className="grid flex-1 grid-cols-1 gap-5 sm:grid-cols-2">
                {thirdItem && (
                  <article className="flex flex-col justify-between rounded-panel border border-ink/12 bg-surface-card p-5 transition-colors duration-150 hover:border-primary/35">
                    <div>
                      <span className="inline-flex items-center gap-1 rounded-full border border-warning/70 bg-surface-warm px-2.5 py-0.5 type-meta font-bold text-ink">
                        <Award
                          aria-hidden="true"
                          className="size-3 shrink-0 text-primary"
                        />
                        <span>Terlaris #3</span>
                      </span>

                      <div className="mt-3 overflow-hidden rounded-control bg-surface-app p-2">
                        <SafeImage
                          src={thirdItem.imageUrl}
                          alt={thirdItem.name}
                          width={320}
                          height={240}
                          sizes="(min-width: 64rem) 200px, 80vw"
                          className="aspect-4/3 w-full rounded-[calc(var(--radius-control)-2px)] object-cover"
                        />
                      </div>

                      <h3 className="mt-3 type-heading text-ink">
                        {thirdItem.name}
                      </h3>
                      {thirdItem.description && (
                        <p
                          title={thirdItem.description}
                          className="mt-1 line-clamp-2 type-meta text-muted"
                        >
                          {thirdItem.description}
                        </p>
                      )}
                    </div>
                  </article>
                )}

                {fourthItem ? (
                  <article className="flex flex-col justify-between rounded-panel bg-primary p-5 text-cream">
                    <div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-surface-warm px-2.5 py-0.5 type-meta font-bold text-ink">
                        <Award
                          aria-hidden="true"
                          className="size-3 shrink-0 text-primary"
                        />
                        <span>Terlaris #4</span>
                      </span>

                      <div className="mt-3 overflow-hidden rounded-control bg-cream/10 p-1.5">
                        <SafeImage
                          src={fourthItem.imageUrl}
                          alt={fourthItem.name}
                          width={320}
                          height={240}
                          sizes="(min-width: 64rem) 200px, 80vw"
                          className="aspect-4/3 w-full rounded-[calc(var(--radius-control)-2px)] object-cover"
                        />
                      </div>

                      <h3 className="mt-3 type-heading text-cream">
                        {fourthItem.name}
                      </h3>
                      {fourthItem.description && (
                        <p
                          title={fourthItem.description}
                          className="mt-1 line-clamp-2 type-meta text-cream/85"
                        >
                          {fourthItem.description}
                        </p>
                      )}
                    </div>

                    <Link
                      href="#snackbox"
                      className="mt-4 inline-flex items-center justify-between border-t border-cream/20 pt-3 type-meta font-bold text-surface-warm transition-opacity duration-150 hover:opacity-85"
                    >
                      <span>Tersedia untuk Snack Box</span>
                      <ArrowRight
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                      />
                    </Link>
                  </article>
                ) : (
                  <article className="flex flex-col justify-between rounded-panel bg-primary p-5 text-cream">
                    <div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-surface-warm px-2.5 py-0.5 type-meta font-bold text-ink">
                        <PackageCheck
                          aria-hidden="true"
                          className="size-3 shrink-0 text-primary"
                        />
                        <span>Paket Acara</span>
                      </span>

                      <h3 className="mt-3 type-heading text-cream">
                        Paket Snack Box B2B & Keluarga
                      </h3>
                      <p className="mt-1.5 type-secondary text-cream/85">
                        Padukan varian terlaris kami untuk rapat kantor,
                        pengajian, dan acara hingga 500 box.
                      </p>
                    </div>

                    <div className="mt-5">
                      <ButtonLink
                        href="#snackbox"
                        variant="inverse"
                        className="w-full"
                      >
                        <span>Susun Snack Box</span>
                        <ArrowRight
                          aria-hidden="true"
                          className="size-4 shrink-0"
                        />
                      </ButtonLink>
                    </div>
                  </article>
                )}
              </div>
            </div>
          </div>

          {/* Item tambahan bila CMS menandai > 4 produk terlaris */}
          {extraItems.length === 1 && extraItems[0] ? (
            <article className="relative overflow-hidden rounded-panel border border-ink/12 bg-surface-card p-5 transition-colors duration-150 hover:border-primary/35">
              <div
                aria-hidden="true"
                style={{
                  backgroundImage: "url('/images/mascots/bakery-pattern.webp')",
                }}
                className="pointer-events-none absolute inset-0 bg-[length:340px_auto] bg-repeat opacity-[0.035] mix-blend-multiply"
              />
              <div className="relative z-10 grid grid-cols-1 items-center gap-5 md:grid-cols-[11rem_minmax(0,1fr)_auto]">
                <div className="overflow-hidden rounded-control bg-surface-app p-2">
                  <SafeImage
                    src={extraItems[0].imageUrl}
                    alt={extraItems[0].name}
                    width={320}
                    height={240}
                    sizes="(min-width: 48rem) 180px, 80vw"
                    className="aspect-4/3 w-full rounded-[calc(var(--radius-control)-2px)] object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <span className="inline-flex items-center gap-1 rounded-full border border-warning/70 bg-surface-warm px-2.5 py-0.5 type-meta font-bold text-ink">
                    <Award
                      aria-hidden="true"
                      className="size-3 shrink-0 text-primary"
                    />
                    <span>Terlaris #5</span>
                  </span>
                  <h3 className="mt-2 type-heading text-ink">
                    {extraItems[0].name}
                  </h3>
                  {extraItems[0].description && (
                    <p className="mt-1 max-w-2xl type-secondary text-muted">
                      {extraItems[0].description}
                    </p>
                  )}
                </div>
                <div className="md:justify-self-end">
                  <ButtonLink href="#katalog" variant="outline">
                    <span>Lihat di Katalog</span>
                    <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                  </ButtonLink>
                </div>
              </div>
            </article>
          ) : extraItems.length > 1 ? (
            <ul className="grid gap-5 md:grid-cols-2">
              {extraItems.map((item, idx) => (
                <li key={item.id}>
                  <article className="grid h-full grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-4 rounded-panel border border-ink/12 bg-surface-card p-4">
                    <SafeImage
                      src={item.imageUrl}
                      alt={item.name}
                      width={240}
                      height={240}
                      sizes="120px"
                      className="aspect-square w-full rounded-control object-cover"
                    />
                    <div className="min-w-0">
                      <span className="rounded-full bg-surface-warm px-2.5 py-0.5 type-meta font-bold text-ink">
                        Terlaris #{idx + 5}
                      </span>
                      <h3 className="mt-2 type-heading text-ink">{item.name}</h3>
                      {item.description && (
                        <p
                          title={item.description}
                          className="mt-1 line-clamp-2 type-secondary text-muted"
                        >
                          {item.description}
                        </p>
                      )}
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          ) : null}
          </div>
        </div>
      )}
    </Section>
  );
}
