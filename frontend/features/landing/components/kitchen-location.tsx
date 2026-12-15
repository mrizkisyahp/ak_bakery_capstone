import {
  Clock,
  ExternalLink,
  MapPin,
  PackageCheck,
  Truck,
} from "lucide-react";
import { Section } from "@/components/shared/section";
import { SnapCarousel } from "@/components/shared/snap-carousel";
import { ButtonLink } from "@/components/ui/button-link";
import { SafeImage } from "@/components/ui/safe-image";
import { siteConfig } from "@/config/site";

const KITCHEN_PHOTOS: ReadonlyArray<{ src: string | null; alt: string }> = [
  {
    src: null, // Isi setelah foto di public/images/kitchen/kitchen-1.webp tersedia
    alt: "Pilihan isi snack box dari AK Kitchen",
  },
  {
    src: null, // Isi setelah foto di public/images/kitchen/kitchen-2.webp tersedia
    alt: "Snack box AK Bakery dalam kemasan",
  },
];

function buildMapsUrl(): string {
  if (siteConfig.kitchen.mapsUrl) return siteConfig.kitchen.mapsUrl;
  const { street, district, city, province, postalCode } = siteConfig.kitchen;
  const query = [street, district, city, province, postalCode].join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function KitchenLocation() {
  const { name, street, district, city, province, postalCode } =
    siteConfig.kitchen;
  const validPhotos = KITCHEN_PHOTOS.filter(
    (p): p is { src: string; alt: string } => Boolean(p.src),
  );

  return (
    <Section
      id="lokasi"
      title={name}
      subtitle="Pusat produksi roti dan konsultasi langsung untuk pesanan instansi maupun acara keluarga."
    >
      <div className="grid gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] md:items-stretch">
        <div className="flex min-w-0 flex-col justify-between rounded-panel border border-ink/12 bg-surface-card p-6">
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <MapPin
                aria-hidden="true"
                className="mt-1 size-5 shrink-0 text-primary"
              />
              <div>
                <h3 className="type-heading text-ink">Alamat Central Kitchen</h3>
                <address className="mt-1 max-w-prose type-body not-italic text-muted">
                  {street}, {district}, {city}, {province} {postalCode}
                </address>
              </div>
            </div>

            <p className="rounded-control border border-warning/40 bg-surface-warm/60 px-4 py-3 type-secondary text-ink">
              Bisa datang langsung ke central kitchen untuk konsultasi menu,
              sampel roti, dan pengambilan pesanan di bawah 100 box.
            </p>
          </div>

          <div className="mt-6">
            <ButtonLink href={buildMapsUrl()} external>
              <span>Lihat di Google Maps</span>
              <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
            </ButtonLink>
          </div>
        </div>

        {validPhotos.length > 0 ? (
          <div className="min-w-0 rounded-panel border border-ink/12 bg-surface-card p-2">
            <SnapCarousel
              label="Foto AK Kitchen"
              slideClassName="w-[88%] md:w-full"
            >
              {validPhotos.map((photo) => (
                <SafeImage
                  key={photo.src}
                  src={photo.src}
                  alt={photo.alt}
                  width={800}
                  height={600}
                  sizes="(min-width: 48rem) 45vw, 88vw"
                  className="aspect-4/3 w-full rounded-[calc(var(--radius-panel)-0.375rem)] object-cover"
                />
              ))}
            </SnapCarousel>
          </div>
        ) : (
          <div className="flex flex-col justify-between rounded-panel border border-ink/12 bg-surface-card p-6">
            <div>
              <h3 className="type-heading text-ink">
                Info Pengambilan & Pengantaran
              </h3>
              <p className="mt-1 type-secondary text-muted">
                Seluruh pesanan dipanggang sesuai jadwal acara dari dapur pusat
                Depok.
              </p>

              <ul className="mt-4 space-y-3 type-secondary text-ink">
                <li className="flex items-start gap-2.5">
                  <Truck
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-primary"
                  />
                  <span>
                    <strong>Pengantaran kurir AK Bakery</strong> tersedia mulai{" "}
                    <span className="tabular-nums">100–500 box</span>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <PackageCheck
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-secondary"
                  />
                  <span>
                    <strong>Ambil sendiri di AK Kitchen</strong> untuk pesanan di
                    bawah <span className="tabular-nums">100 box</span>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Clock
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-warning"
                  />
                  <span>
                    Pesanan di atas <span className="tabular-nums">200 box</span>{" "}
                    maksimal <strong>H-2</strong>; di bawah{" "}
                    <span className="tabular-nums">100 box</span> masih bisa{" "}
                    <strong>H-1</strong>.
                  </span>
                </li>
              </ul>
            </div>
          </div>
        )}
      </div>
    </Section>
  );
}
