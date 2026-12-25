"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  Children,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { SealNumber } from "@/components/ui/seal-number";
import { cn } from "@/lib/cn";

interface SnapCarouselProps {
  label: string;
  slideClassName?: string;
  children: ReactNode;
}

/**
 * Carousel horizontal dengan deteksi overflow nyata berbasis ResizeObserver:
 * - Bila seluruh kartu sudah muat di viewport (mis. 3 Event pada desktop),
 *   navigasi pagination otomatis disembunyikan agar tidak mubazir.
 * - Bila kartu melebihi viewport (mobile/tablet atau >3 item), halaman dihitung
 *   berdasarkan jumlah langkah viewport nyata, bukan 1 tombol per kartu.
 */
export function SnapCarousel({
  label,
  slideClassName = "w-[88%]",
  children,
}: SnapCarouselProps) {
  const slides = Children.toArray(children);
  const trackRef = useRef<HTMLDivElement>(null);
  const [pageCount, setPageCount] = useState(1);
  const [activePage, setActivePage] = useState(0);

  const measurePages = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const { scrollWidth, clientWidth, scrollLeft } = track;
    if (clientWidth <= 0 || scrollWidth <= clientWidth + 8) {
      setPageCount(1);
      setActivePage(0);
      return;
    }

    const pages = Math.max(2, Math.ceil((scrollWidth - 8) / clientWidth));
    setPageCount(pages);

    const maxScroll = Math.max(1, scrollWidth - clientWidth);
    const ratio = Math.min(1, Math.max(0, scrollLeft / maxScroll));
    setActivePage(Math.min(pages - 1, Math.round(ratio * (pages - 1))));
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const raf = window.requestAnimationFrame(measurePages);
    const ro = new ResizeObserver(() => measurePages());
    ro.observe(track);

    function onScroll() {
      measurePages();
    }

    track.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      track.removeEventListener("scroll", onScroll);
    };
  }, [slides.length, measurePages]);

  const count = slides.length;
  const safePage = Math.min(Math.max(0, activePage), Math.max(0, pageCount - 1));

  function scrollToPage(pageIdx: number) {
    const clamped = Math.min(Math.max(0, pageIdx), pageCount - 1);
    const track = trackRef.current;
    if (!track) return;
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    const targetLeft =
      pageCount <= 1 ? 0 : (clamped / (pageCount - 1)) * maxScroll;
    setActivePage(clamped);
    track.scrollTo({ left: targetLeft, behavior: "smooth" });
  }

  return (
    <section aria-roledescription="carousel" aria-label={label}>
      <div
        ref={trackRef}
        tabIndex={0}
        role="group"
        aria-label="Slide"
        className="relative flex snap-x snap-mandatory gap-4 overflow-x-auto px-0.5 py-0.5 motion-safe:scroll-smooth scrollbar-none"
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

      {/* Pagination bernomor hanya tampil saat item benar-benar melebihi lebar layar */}
      {pageCount > 1 && (
        <nav aria-label={`Navigasi ${label}`} className="mt-5">
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 0}
              onClick={() => scrollToPage(safePage - 1)}
              aria-label="Halaman sebelumnya"
              className="hit-target inline-flex items-center justify-center rounded-full border border-ink/20 bg-surface-card text-ink transition-colors duration-150 hover:border-primary hover:bg-surface-warm hover:text-primary active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>

            <ul className="flex flex-wrap items-center justify-center gap-1">
              {Array.from({ length: pageCount }, (_, index) => {
                const isActive = index === safePage;
                return (
                  <li key={index}>
                    <button
                      type="button"
                      onClick={() => scrollToPage(index)}
                      aria-label={`Halaman ${index + 1} dari ${pageCount}`}
                      aria-current={isActive ? "page" : undefined}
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
              disabled={safePage >= pageCount - 1}
              onClick={() => scrollToPage(safePage + 1)}
              aria-label="Halaman berikutnya"
              className="hit-target inline-flex items-center justify-center rounded-full border border-ink/20 bg-surface-card text-ink transition-colors duration-150 hover:border-primary hover:bg-surface-warm hover:text-primary active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </div>
        </nav>
      )}
    </section>
  );
}
