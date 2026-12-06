import { Suspense } from "react";
import { BestSellers } from "@/features/landing/components/best-sellers";
import { CatalogSection } from "@/features/landing/components/catalog-section";
import { EventSection } from "@/features/landing/components/events-section";
import { Hero } from "@/features/landing/components/hero";
import { KitchenLocation } from "@/features/landing/components/kitchen-location";
import { SocialLinks } from "@/features/landing/components/social-links";
import { Testimonials } from "@/features/landing/components/testimonials";
import { DEFAULT_CATEGORY } from "@/features/landing/constants";
import { SnackBoxSection } from "@/features/snackbox/components/snackbox-section";

const MAX_PAGE = 100;

function parsePage(value: string | undefined): number {
  const page = Number.parseInt(value ?? "", 10);
  return Number.isInteger(page) && page > 0 ? Math.min(page, MAX_PAGE) : 1;
}

interface LandingPageProps {
  searchParams: Promise<{ kategori?: string; page?: string }>;
}

async function CatalogFromUrl({ searchParams }: LandingPageProps) {
  const { kategori, page } = await searchParams;
  return (
    <CatalogSection
      category={kategori ?? DEFAULT_CATEGORY}
      page={parsePage(page)}
    />
  );
}

export default function LandingPage({ searchParams }: LandingPageProps) {
  return (
    <>
      <Hero />
      <BestSellers />
      <Suspense
        fallback={
          <p aria-busy="true" className="px-4 py-12 text-muted md:px-8">
            Memuat katalog…
          </p>
        }
      >
        <CatalogFromUrl searchParams={searchParams} />
      </Suspense>
      <EventSection />
      <SocialLinks />
      <Testimonials />
      <KitchenLocation />
      <SnackBoxSection />
    </>
  );
}
