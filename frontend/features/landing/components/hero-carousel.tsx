"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Image from "next/image";
import { useRef, useState, type TouchEvent } from "react";
import { BRAND_LOGO_FULL_SRC } from "@/components/ui/brand-logo";
import { SafeImage } from "@/components/ui/safe-image";
import { Tooltip } from "@/components/ui/tooltip";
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
      {/* Komposisi Arch Window Utama + Peek Arch Slide Berikutnya dengan animasi geser (slide track) */}
      <div
        className={cn(
          "grid items-stretch gap-4",
          nextSlide ? "sm:grid-cols-[minmax(0,1.45fr)_minmax(0,0.65fr)]" : "",
        )}
      >
        {/* Arch Utama — horizontal sliding track GPU-composited */}
        <div className="relative mx-auto w-full max-w-sm sm:max-w-none">
          <div className="h-full overflow-hidden rounded-t-[999px] rounded-b-panel border-4 border-surface-card bg-surface-card shadow-md ring-1 ring-ink/10">
            <div className="relative aspect-[4/3.1] w-full overflow-hidden rounded-t-[999px] rounded-b-[calc(var(--radius-panel)-4px)] bg-surface-subtle sm:aspect-[4/4.25]">
              <div
                style={{ transform: `translateX(-${safeIndex * 100}%)` }}
                className="flex h-full w-full transition-transform duration-500 ease-out will-change-transform motion-reduce:transition-none"
              >
                {slides.map((slide, idx) => (
                  <div
                    key={slide.id}
                    aria-hidden={idx !== safeIndex}
                    className="relative h-full w-full shrink-0"
                  >
                    <SafeImage
                      src={slide.imageUrl}
                      alt={slide.alt}
                      width={840}
                      height={896}
                      sizes="(min-width: 64rem) 420px, (min-width: 40rem) 384px, 90vw"
                      priority={idx === 0}
                      className="h-full w-full object-cover"
                    />
                  </div>
                ))}
              </div>

              {/* Label caption halus di tepi bawah-kiri dengan tooltip agar teks penuh dapat dibaca */}
              <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-center justify-between gap-2">
                <Tooltip
                  label={current.alt}
                  align="left"
                  multiline
                  className="pointer-events-auto max-w-[88%]"
                >
                  <span
                    tabIndex={0}
                    title={current.alt}
                    className="block max-w-full cursor-help truncate rounded-full border border-ink/10 bg-surface-card/95 px-3.5 py-1 type-meta font-bold text-ink shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {current.alt}
                  </span>
                </Tooltip>
              </div>
            </div>
          </div>
        </div>

        {/* Peek Arch Slide Berikutnya — sliding track tersinkron penuh dengan Arch Utama */}
        {nextSlide && nextIndex !== null && (
          <button
            type="button"
            onClick={goNext}
            title={`Berikutnya: ${nextSlide.alt}`}
            aria-label={`Lihat slide berikutnya: ${nextSlide.alt}`}
            className="group relative hidden h-full overflow-hidden rounded-t-[999px] rounded-b-panel border-4 border-surface-card bg-surface-card text-left shadow-sm ring-1 ring-ink/10 transition-colors duration-200 hover:ring-primary/40 sm:block"
          >
            <div className="relative h-full w-full overflow-hidden rounded-t-[999px] rounded-b-[calc(var(--radius-panel)-4px)] bg-surface-subtle">
              <div
                style={{ transform: `translateX(-${nextIndex * 100}%)` }}
                className="flex h-full w-full transition-transform duration-500 ease-out will-change-transform motion-reduce:transition-none"
              >
                {slides.map((slide, idx) => (
                  <div
                    key={slide.id}
                    aria-hidden={idx !== nextIndex}
                    className="relative h-full w-full shrink-0"
                  >
                    <SafeImage
                      src={slide.imageUrl}
                      alt={slide.alt}
                      fill
                      sizes="(min-width: 64rem) 16vw, 28vw"
                      className="object-cover opacity-90 transition-opacity duration-200 group-hover:opacity-100"
                    />
                  </div>
                ))}
              </div>
              <span className="absolute inset-x-2 bottom-3 truncate rounded-full bg-surface-card/95 px-2.5 py-1 text-center type-meta font-bold text-ink shadow-xs">
                Berikutnya
              </span>
            </div>
          </button>
        )}
      </div>

      {/* Bar Navigasi Bawah (Tombol Bulat Konsisten + Indikator Pil + Nomor Slide) */}
      {count > 1 && (
        <div className="mx-auto mt-3 flex max-w-sm flex-wrap items-center justify-between gap-2.5 sm:mt-4 sm:max-w-none sm:gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={goPrev}
              aria-label="Slide sebelumnya"
              className="hit-target inline-flex size-11 items-center justify-center rounded-full border border-ink/20 bg-surface-card text-ink transition-colors duration-150 hover:border-primary hover:bg-primary hover:text-cream"
            >
              <ChevronLeft aria-hidden="true" className="size-5" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Slide berikutnya"
              className="hit-target inline-flex size-11 items-center justify-center rounded-full border border-ink/20 bg-surface-card text-ink transition-colors duration-150 hover:border-primary hover:bg-primary hover:text-cream"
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
