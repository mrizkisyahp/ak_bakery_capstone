"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Children, useEffect, useRef, useState, type ReactNode } from "react";
import { SealNumber } from "@/components/ui/seal-number";
import { cn } from "@/lib/cn";

interface SnapCarouselProps {
  label: string;
  slideClassName?: string;
  children: ReactNode;
}

export function SnapCarousel({
  label,
  slideClassName = "w-[88%]",
  children,
}: SnapCarouselProps) {
  const slides = Children.toArray(children);
  const trackRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const slideElements = Array.from(track.children);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveIndex(slideElements.indexOf(entry.target));
          }
        }
      },
      { root: track, threshold: 0.6 },
    );

    slideElements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [slides.length]);

  const count = slides.length;
  const safeIndex = Math.min(Math.max(0, activeIndex), Math.max(0, count - 1));

  function scrollToSlide(index: number) {
    const clamped = Math.min(Math.max(0, index), count - 1);
    const track = trackRef.current;
    const slide = track?.children[clamped] as HTMLElement | undefined;
    if (!track || !slide) return;

    setActiveIndex(clamped);
    track.scrollTo({
      left: slide.offsetLeft - (track.clientWidth - slide.offsetWidth) / 2,
    });
  }

  return (
    <section aria-roledescription="carousel" aria-label={label}>
      <div
        ref={trackRef}
        tabIndex={0}
        role="group"
        aria-label="Slide"
        className="relative flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 motion-safe:scroll-smooth scrollbar-none"
      >
        {slides.map((slide, index) => (
          <div
            key={index}
            role="group"
            aria-roledescription="slide"
            aria-label={`${index + 1} dari ${count}`}
            className={cn("shrink-0 snap-center", slideClassName)}
          >
            {slide}
          </div>
        ))}
      </div>

      {/* Pagination bernomor selaras dengan Katalog & halaman Event (target klik >= 44px) */}
      {count > 1 && (
        <nav aria-label={`Navigasi ${label}`} className="mt-5">
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <button
              type="button"
              disabled={safeIndex <= 0}
              onClick={() => scrollToSlide(safeIndex - 1)}
              aria-label="Slide sebelumnya"
              className="hit-target inline-flex items-center justify-center rounded-full border border-ink/20 bg-surface-card text-ink transition-colors duration-150 hover:border-primary hover:bg-surface-warm hover:text-primary disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>

            <ul className="flex flex-wrap items-center justify-center gap-1">
              {slides.map((_, index) => {
                const isActive = index === safeIndex;
                return (
                  <li key={index}>
                    <button
                      type="button"
                      onClick={() => scrollToSlide(index)}
                      aria-label={`Slide ${index + 1} dari ${count}`}
                      aria-current={isActive ? "true" : undefined}
                      className="hit-target grid place-items-center"
                    >
                      <SealNumber isActive={isActive}>{index + 1}</SealNumber>
                    </button>
                  </li>
                );
              })}
            </ul>

            <button
              type="button"
              disabled={safeIndex >= count - 1}
              onClick={() => scrollToSlide(safeIndex + 1)}
              aria-label="Slide berikutnya"
              className="hit-target inline-flex items-center justify-center rounded-full border border-ink/20 bg-surface-card text-ink transition-colors duration-150 hover:border-primary hover:bg-surface-warm hover:text-primary disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </div>
        </nav>
      )}
    </section>
  );
}
