import Image from "next/image";
import { Section } from "@/components/shared/section";
import { SnapCarousel } from "@/components/shared/snap-carousel";
import { ButtonLink } from "@/components/ui/button-link";
import { siteConfig } from "@/config/site";

const KITCHEN_PHOTOS = [
  {
    src: "/images/kitchen/kitchen-1.webp",
    alt: "Pilihan isi snack box dari AK Kitchen",
  },
  {
    src: "/images/kitchen/kitchen-2.webp",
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
      <div className="md:grid md:grid-cols-2 md:gap-8">
        <div>
          <address className="max-w-prose not-italic">
            {street}, {district}, {city}, {province} {postalCode}
          </address>

          <p className="mt-4 font-script text-lg">
            Bisa datang langsung biar lebih nyambung!
          </p>

          <div className="mt-4">
            <ButtonLink href={buildMapsUrl()} external>
              Lihat di Google Maps
            </ButtonLink>
          </div>

          <div className="mt-6 md:mt-0">
            <SnapCarousel
              label="Foto AK Kitchen"
              slideClassName="w-[88%] md:w-full"
            >
              {KITCHEN_PHOTOS.map((photo) => (
                <Image
                  key={photo.src}
                  src={photo.src}
                  alt={photo.alt}
                  width={800}
                  height={600}
                  sizes="(min-width: 48rem) 40vw, 88vw"
                  className="aspect-4/3 w-full rounded-2xl object-cover"
                />
              ))}
            </SnapCarousel>
          </div>
        </div>
      </div>
    </Section>
  );
}
