"use client";

import { ExternalLink, Map as MapIcon, MapPin } from "lucide-react";
import { useState } from "react";

interface KitchenMapEmbedProps {
  embedUrl: string;
  externalMapsUrl: string;
  title: string;
  kitchenName: string;
  addressSummary: string;
}

/**
 * Map Facade ringan (0 KiB JS pihak ketiga saat muat awal):
 * Iframe Google Maps (~159 KiB JS) baru dimuat saat pengunjung mengklik "Muat Peta Interaktif",
 * menjaga skor PageSpeed/LCP tetap cepat dan menghormati privasi pengunjung.
 */
export function KitchenMapEmbed({
  embedUrl,
  externalMapsUrl,
  title,
  kitchenName,
  addressSummary,
}: KitchenMapEmbedProps) {
  const [loaded, setLoaded] = useState(false);

  if (loaded) {
    return (
      <div className="relative h-56 w-full flex-1 overflow-hidden rounded-[calc(var(--radius-panel)-0.375rem)] bg-surface-subtle sm:h-64 md:h-auto md:min-h-[340px]">
        <iframe
          title={title}
          src={embedUrl}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          allowFullScreen
          className="absolute inset-0 h-full w-full border-0"
        />
      </div>
    );
  }

  return (
    <div className="relative flex h-56 w-full flex-1 flex-col items-center justify-center overflow-hidden rounded-[calc(var(--radius-panel)-0.375rem)] border border-ink/10 bg-surface-app p-5 text-center sm:h-64 md:h-auto md:min-h-[340px]">
      {/* Pola jalan peta bergaya vektor ringan (< 1 KB, zero network request) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 400 260"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-35"
      >
        <defs>
          <pattern
            id="ak-map-grid"
            width="40"
            height="40"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 40 0 L 0 0 0 40"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.75"
              className="text-ink/20"
            />
          </pattern>
        </defs>
        <rect width="400" height="260" fill="url(#ak-map-grid)" />
        <path
          d="M -10 190 Q 110 165 210 130 T 410 70"
          fill="none"
          stroke="currentColor"
          strokeWidth="7"
          className="text-warning/40"
        />
        <path
          d="M 85 -10 Q 130 100 185 150 T 305 270"
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          className="text-secondary/25"
        />
      </svg>

      <div className="relative z-10 flex max-w-xs flex-col items-center">
        <span
          aria-hidden="true"
          className="grid size-12 place-items-center rounded-full bg-primary text-cream shadow-md ring-4 ring-surface-warm"
        >
          <MapPin className="size-6" />
        </span>

        <p className="mt-3 type-label text-ink">{kitchenName}</p>
        <p className="mt-0.5 type-meta text-muted">{addressSummary}</p>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setLoaded(true)}
            className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-meta font-bold text-cream shadow-xs transition-colors duration-150 hover:bg-primary-hover"
          >
            <MapIcon aria-hidden="true" className="size-4 shrink-0" />
            <span>Muat Peta Interaktif</span>
          </button>

          <a
            href={externalMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="hit-target inline-flex items-center gap-1 rounded-control border border-ink/25 bg-surface-card px-3 type-meta font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
          >
            <span>Google Maps</span>
            <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="sr-only"> (buka di tab baru)</span>
          </a>
        </div>
      </div>
    </div>
  );
}
