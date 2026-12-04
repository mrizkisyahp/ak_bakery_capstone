"use client";

import { Children, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

interface SnapCarouselProps {
    label: string;
    slideClassName?: string;
    children: ReactNode;
}

export function SnapCarousel({ label, slideClassName = "w-[88%]", children }: SnapCarouselProps) {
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
                    if (entry.isIntersecting) setActiveIndex(slideElements.indexOf(entry.target));
                }
            },
            { root: track, threshold: 0.6 },
        );

        slideElements.forEach((element) => observer.observe(element));
        return () => observer.disconnect();
    }, []);

    function scrollToSlide(index: number) {
        const track = trackRef.current;
        const slide = track?.children[index] as HTMLElement | undefined;

        if (!track || !slide)return;

        track.scrollTo({ left: slide.offsetLeft - (track.clientWidth - slide.offsetWidth) / 2 });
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
                        aria-label={`${index + 1} dari ${slides.length}`}
                        className={cn("shrink-0 snap-center", slideClassName)}
                    >
                        {slide}
                    </div>
                ))}
            </div>

            <nav aria-label="Pilih slide" className="mt-2 flex justify-center">
                {slides.map((_, index) => (
                    <button
                        key={index}
                        type="button"
                        onClick={() => scrollToSlide(index)}
                        aria-label={`Ke slide ${index + 1}`}
                        aria-current={index === activeIndex ? "true" : undefined}
                        className="hit-target grid place-items-center"
                    >
                        <span className="inline-block size-4">
                            <span 
                                aria-hidden="true"
                                className={`shape-seal block size-full ${index === activeIndex ? "bg-primary" : "bg-secondary"}`}
                            />
                        </span>
                    </button>
                ))}
            </nav>
        </section>
    );
}