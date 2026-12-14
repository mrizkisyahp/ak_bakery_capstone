import {
  ArrowRight,
  Building2,
  MapPin,
  PackageCheck,
  Store,
} from "lucide-react";
import { ButtonLink } from "@/components/ui/button-link";
import { getHeroSlides, safely } from "../api";
import { HeroArchCarousel } from "./hero-carousel";

const TRUST_HIGHLIGHTS = [
  { icon: MapPin, label: "Central kitchen di Depok" },
  { icon: Store, label: "Tersedia di gerai Transmart" },
  { icon: Building2, label: "Pesanan B2B & acara hingga 500 box" },
] as const;

export async function Hero() {
  const slides = await safely(() => getHeroSlides(), "hero-slides");

  return (
    <section
      aria-labelledby="hero-title"
      className="relative overflow-x-clip px-4 pb-12 pt-6 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] md:items-center md:gap-10 md:px-8 md:pb-16 md:pt-10"
    >
      <div
        aria-hidden="true"
        style={{ backgroundImage: "url('/images/mascots/bakery-pattern.webp')" }}
        className="pointer-events-none absolute inset-0 bg-[length:420px_auto] bg-repeat opacity-[0.035] mix-blend-multiply [mask-image:linear-gradient(to_bottom,black_55%,transparent_100%)]"
      />
      <div className="relative z-10 min-w-0 max-w-prose">
        <p className="inline-flex items-center gap-2 rounded-full border border-ink/12 bg-surface-card px-3.5 py-1 type-meta font-bold text-primary">
          <span aria-hidden="true" className="size-2 rounded-full bg-primary" />
          <span>Adis Kirani Bakery · Spesial Roti Gulung</span>
        </p>

        <h1 id="hero-title" className="mt-4 type-hero">
          Roti dan snack box untuk acara, kantor, dan keluarga
        </h1>

        <p className="mt-4 type-body text-muted">
          AK Bakery membuat roti, kue, dan snack box di central kitchen kami di
          Depok. Kami melayani pesanan instansi dan perusahaan, serta tersedia
          langsung di beberapa gerai Transmart.
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-3.5">
          <ButtonLink href="#snackbox">
            <PackageCheck aria-hidden="true" className="size-4 shrink-0" />
            <span>Pesan snack box</span>
          </ButtonLink>
          <ButtonLink href="#katalog" variant="outline">
            <span>Lihat katalog roti</span>
            <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
          </ButtonLink>
        </div>

        <ul
          aria-label="Keunggulan layanan AK Bakery"
          className="mt-7 flex flex-wrap gap-x-5 gap-y-2 border-t border-ink/10 pt-5 type-meta text-muted"
        >
          {TRUST_HIGHLIGHTS.map(({ icon: Icon, label }) => (
            <li key={label} className="inline-flex items-center gap-1.5">
              <Icon
                aria-hidden="true"
                className="size-3.5 shrink-0 text-primary"
              />
              <span>{label}</span>
            </li>
          ))}
        </ul>
      </div>

      {slides && slides.length > 0 && (
        <div className="relative z-10 mt-8 min-w-0 md:mt-0">
          <HeroArchCarousel slides={slides} />
        </div>
      )}
    </section>
  );
}
