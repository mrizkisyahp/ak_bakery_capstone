"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Image from "next/image";
import { useRef, useState, type TouchEvent } from "react";
import { BRAND_LOGO_FULL_SRC, BrandMark } from "@/components/ui/brand-logo";
import { SafeImage } from "@/components/ui/safe-image";
import { cn } from "@/lib/cn";
import type { HeroSlide } from "../types";

interface HeroArchCarouselProps {
  slides: HeroSlide[];
}

function formatSlideIndex(index: number): string {
  return String(index + 1).padStart(2, "0");
}

/**
 * Carousel editorial berbentuk lengkungan oven roti (Arch Window) dengan
 * pratinjau slide berikutnya di samping dan kontrol navigasi pil di bawah.
 */
export function HeroArchCarousel({ slides }: HeroArchCarouselProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const touchStartXRef = useRef<number | null>(null);

  const count = slides.length;
  const safeIndex = count > 0 ? activeIndex % count : 0;
  const current = slides[safeIndex];
  const nextIndex = count > 1 ? (safeIndex + 1) % count : null;
  const nextSlide = nextIndex !== null ? slides[nextIndex] : null;

  if (!current) {
    return (
      <div
        role="img"
        aria-label="AK Bakery — belum ada poster promo yang ditampilkan"
        className="mx-auto max-w-md"
      >
        <div className="mx-auto max-w-xs overflow-hidden rounded-t-[999px] rounded-b-panel border-4 border-surface-card bg-surface-card shadow-md ring-1 ring-ink/10 sm:max-w-md">
          <div className="relative grid aspect-[4/3.1] w-full place-items-center overflow-hidden rounded-t-[999px] rounded-b-[calc(var(--radius-panel)-4px)] bg-surface-subtle p-6 sm:aspect-[4/4.25] sm:p-8">
            <Image
              src={BRAND_LOGO_FULL_SRC}
              alt=""
              aria-hidden="true"
              width={240}
              height={212}
              priority
              loading="eager"
              fetchPriority="high"
              className="h-auto w-44 max-w-[68%] select-none object-contain grayscale opacity-40 mix-blend-multiply md:w-52"
            />
            <div className="pointer-events-none absolute inset-x-3 bottom-3 flex justify-center">
              <span className="max-w-[90%] truncate rounded-full border border-ink/10 bg-surface-card/95 px-3.5 py-1 type-meta font-bold text-muted shadow-xs">
                AK Bakery · Central Kitchen Depok
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  function goPrev() {
    setActiveIndex((prev) => (prev - 1 + count) % count);
  }

  function goNext() {
    setActiveIndex((prev) => (prev + 1) % count);
  }

  function handleTouchStart(event: TouchEvent<HTMLDivElement>) {
    touchStartXRef.current = event.touches[0]?.clientX ?? null;
  }

  function handleTouchEnd(event: TouchEvent<HTMLDivElement>) {
    if (touchStartXRef.current === null || count <= 1) return;
    const endX = event.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const delta = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (delta > 42) goPrev();
    else if (delta < -42) goNext();
  }

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="Poster dan promo AK Bakery"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="relative"
    >
      {/* Komposisi Arch Window Utama + Peek Arch Slide Berikutnya (Desktop) */}
      <div
        className={cn(
          "grid items-start gap-4",
          nextSlide ? "sm:grid-cols-[minmax(0,1.45fr)_minmax(0,0.65fr)]" : "",
        )}
      >
        {/* Arch Utama */}
        <div className="relative mx-auto w-full max-w-sm sm:max-w-none">
          <div className="overflow-hidden rounded-t-[999px] rounded-b-panel border-4 border-surface-card bg-surface-card shadow-md ring-1 ring-ink/10">
            <div className="relative aspect-[4/3.1] w-full overflow-hidden rounded-t-[999px] rounded-b-[calc(var(--radius-panel)-4px)] bg-surface-subtle sm:aspect-[4/4.25]">
              <SafeImage
                key={current.id}
                src={current.imageUrl}
                alt={current.alt}
                width={840}
                height={896}
                sizes="(min-width: 64rem) 420px, (min-width: 40rem) 384px, 90vw"
                priority={safeIndex === 0}
                className="h-full w-full object-cover"
              />

              {/* Label caption halus di tepi bawah-kiri */}
              <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-center justify-between gap-2">
                <span className="max-w-[85%] truncate rounded-full border border-ink/10 bg-surface-card/95 px-3.5 py-1 type-meta font-bold text-ink shadow-xs">
                  {current.alt}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Peek Arch Slide Berikutnya + Kartu Info Mengambang (Tablet/Desktop) */}
        {nextSlide && (
          <div className="hidden flex-col gap-3 sm:flex">
            <button
              type="button"
              onClick={goNext}
              aria-label={`Lihat slide berikutnya: ${nextSlide.alt}`}
              className="group relative overflow-hidden rounded-t-[999px] rounded-b-panel border-4 border-surface-card bg-surface-card text-left shadow-sm ring-1 ring-ink/10 transition-opacity duration-200 hover:ring-primary/40"
            >
              <div className="relative aspect-[3/3.6] w-full overflow-hidden rounded-t-[999px] rounded-b-[calc(var(--radius-panel)-4px)] bg-surface-subtle">
                <SafeImage
                  key={nextSlide.id}
                  src={nextSlide.imageUrl}
                  alt={nextSlide.alt}
                  width={600}
                  height={720}
                  sizes="(min-width: 64rem) 16vw, 28vw"
                  className="h-full w-full object-cover opacity-90 transition-opacity duration-200 group-hover:opacity-100"
                />
                <span className="absolute inset-x-2 bottom-2.5 truncate rounded-full bg-surface-card/95 px-2.5 py-0.5 text-center type-meta font-bold text-ink shadow-xs">
                  Berikutnya
                </span>
              </div>
            </button>

            {/* Pil Identitas Dapur di bawah peek arch */}
            <div className="flex items-center gap-2.5 rounded-panel border border-ink/12 bg-surface-card px-3.5 py-2.5 shadow-xs">
              <BrandMark size="sm" />
              <div className="min-w-0">
                <p className="type-meta text-muted">Dipanggang Segar</p>
                <p className="truncate type-secondary font-bold text-ink">
                  AK Kitchen Depok
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bar Navigasi Bawah (Tombol Bulat + Indikator Pil + Nomor Slide) */}
      {count > 1 && (
        <div className="mx-auto mt-3 flex max-w-sm flex-wrap items-center justify-between gap-2.5 sm:mt-4 sm:max-w-none sm:gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={goPrev}
              aria-label="Slide sebelumnya"
              className="hit-target inline-flex size-11 items-center justify-center rounded-full border border-ink/20 bg-surface-card text-ink transition-colors duration-150 hover:border-primary hover:bg-surface-warm hover:text-primary"
            >
              <ChevronLeft aria-hidden="true" className="size-5" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Slide berikutnya"
              className="hit-target inline-flex size-11 items-center justify-center rounded-full bg-primary text-cream transition-colors duration-150 hover:bg-primary-hover"
            >
              <ChevronRight aria-hidden="true" className="size-5" />
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div
              role="tablist"
              aria-label="Pilih slide poster"
              className="flex items-center gap-0.5"
            >
              {slides.map((slide, idx) => {
                const isActive = idx === safeIndex;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-label={`Slide ${idx + 1} dari ${count}: ${slide.alt}`}
                    onClick={() => setActiveIndex(idx)}
                    className="group inline-flex min-h-11 min-w-8 items-center justify-center rounded-full px-1.5"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "block h-2.5 rounded-full transition-all duration-200",
                        isActive
                          ? "w-7 bg-primary"
                          : "w-2.5 bg-ink/25 group-hover:bg-ink/45",
                      )}
                    />
                  </button>
                );
              })}
            </div>

            <span className="type-meta font-bold text-muted tabular-nums">
              <strong className="text-ink">
                {formatSlideIndex(safeIndex)}
              </strong>{" "}
              / {formatSlideIndex(count - 1)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
