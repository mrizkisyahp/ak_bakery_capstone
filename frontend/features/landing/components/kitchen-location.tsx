import { Section } from "@/components/shared/section";
import { SnapCarousel } from "@/components/shared/snap-carousel";
import { ButtonLink } from "@/components/ui/button-link";
import { SafeImage } from "@/components/ui/safe-image";
import { siteConfig } from "@/config/site";

const KITCHEN_PHOTOS: ReadonlyArray<{ src: string | null; alt: string }> = [
  {
    src: null, // TODO: isi setelah foto di public/images/kitchen/kitchen-1.webp tersedia
    alt: "Pilihan isi snack box dari AK Kitchen",
  },
  {
    src: null, // TODO: isi setelah foto di public/images/kitchen/kitchen-2.webp tersedia
    alt: "Snack box AK Bakery dalam kemasan",
  },
];

function buildMapsUrl(): string {
  const { street, district, city, province, postalCode } = siteConfig.kitchen;
  const query = [street, district, city, province, postalCode].join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function KitchenLocation() {
  const { name, street, district, city, province, postalCode } =
    siteConfig.kitchen;

  return (
    <Section id="lokasi" title={name}>
      <div className="md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-center md:gap-8">
        <div className="min-w-0">
          <address className="max-w-prose not-italic">
            {street}, {district}, {city}, {province} {postalCode}
          </address>

          <p className="mt-4 type-script">
            Bisa datang langsung ke central kitchen untuk konsultasi pesanan
          </p>

          <div className="mt-4">
            <ButtonLink href={buildMapsUrl()} external>
              Lihat di Google Maps
            </ButtonLink>
          </div>
        </div>

        <div className="mt-6 min-w-0 md:mt-0">
          <SnapCarousel
            label="Foto AK Kitchen"
            slideClassName="w-[88%] md:w-full"
          >
            {KITCHEN_PHOTOS.map((photo, index) => (
              <SafeImage
                key={photo.src ?? `kitchen-placeholder-${index}`}
                src={photo.src}
                alt={photo.alt}
                width={800}
                height={600}
                sizes="(min-width: 48rem) 45vw, 88vw"
                className="aspect-4/3 w-full rounded-2xl object-cover"
              />
            ))}
          </SnapCarousel>
        </div>
      </div>
    </Section>
  );
}
