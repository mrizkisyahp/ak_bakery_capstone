import {
  ChevronDown,
  Clock,
  ExternalLink,
  MapPin,
  PackageCheck,
  Truck,
} from "lucide-react";
import { Section } from "@/components/shared/section";
import { ButtonLink } from "@/components/ui/button-link";
import { siteConfig } from "@/config/site";

function buildFullAddress(): string {
  const { street, district, city, province, postalCode } = siteConfig.kitchen;
  return [street, district, city, province, postalCode].join(", ");
}

function buildMapsUrl(): string {
  if (siteConfig.kitchen.mapsUrl) return siteConfig.kitchen.mapsUrl;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(buildFullAddress())}`;
}

function buildMapsEmbedUrl(): string {
  const query = `AK Bakery, ${buildFullAddress()}`;
  return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&t=&z=16&ie=UTF8&iwloc=&output=embed`;
}

export function KitchenLocation() {
  const { name, street, district, city, province, postalCode } =
    siteConfig.kitchen;

  return (
    <Section
      id="lokasi"
      title={name}
      subtitle="Pusat produksi roti dan konsultasi langsung untuk pesanan instansi maupun acara keluarga."
    >
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:items-stretch md:gap-6">
        <div className="flex min-w-0 flex-col justify-between rounded-panel border border-ink/12 bg-surface-card p-4 md:p-6">
          <div className="space-y-3 md:space-y-4">
            <div className="flex items-start gap-2.5 md:gap-3">
              <MapPin
                aria-hidden="true"
                className="mt-0.5 size-5 shrink-0 text-primary"
              />
              <div className="min-w-0">
                <h3 className="type-heading text-ink">Alamat Central Kitchen</h3>
                <address className="mt-1 max-w-prose type-secondary not-italic text-muted md:type-body">
                  {street}, {district}, {city}, {province} {postalCode}
                </address>
              </div>
            </div>

            <p className="hidden rounded-control border border-warning/40 bg-surface-warm/60 px-4 py-3 type-secondary text-ink md:block">
              Bisa datang langsung ke central kitchen untuk konsultasi menu,
              sampel roti, dan pengambilan pesanan di bawah 100 box.
            </p>

            {/* Mobile: rincian pengambilan & pengantaran dalam accordion ringkas agar tidak memanjang */}
            <details className="group rounded-control border border-ink/12 bg-surface-subtle/60 px-3.5 py-2.5 md:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 type-secondary font-bold text-ink [&::-webkit-details-marker]:hidden">
                <span>Info Pengambilan &amp; Pengantaran</span>
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted transition-transform duration-150 group-open:rotate-180"
                />
              </summary>
              <ul className="mt-2.5 space-y-2 border-t border-ink/10 pt-2.5 type-meta text-ink">
                <li className="flex items-start gap-2">
                  <Truck aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-primary" />
                  <span>Antar kurir AK Bakery mulai 100–500 box.</span>
                </li>
                <li className="flex items-start gap-2">
                  <PackageCheck aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-secondary" />
                  <span>Di bawah 100 box ambil sendiri di AK Kitchen.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Clock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-warning" />
                  <span>Di atas 200 box maks. H-2; di bawah 100 box bisa H-1.</span>
                </li>
              </ul>
            </details>

            {/* Desktop: tampil lengkap */}
            <div className="hidden border-t border-ink/10 pt-4 md:block">
              <h4 className="type-secondary font-bold text-ink">
                Info Pengambilan &amp; Pengantaran
              </h4>
              <ul className="mt-3 space-y-2.5 type-secondary text-ink">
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

          <div className="mt-4 md:mt-6">
            <ButtonLink href={buildMapsUrl()} external className="w-full sm:w-auto">
              <span>Buka di Google Maps</span>
              <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
            </ButtonLink>
          </div>
        </div>

        <div className="flex min-w-0 flex-col overflow-hidden rounded-panel border border-ink/12 bg-surface-card p-1.5 md:p-2">
          <div className="relative h-52 w-full flex-1 overflow-hidden rounded-[calc(var(--radius-panel)-0.375rem)] bg-surface-subtle sm:h-64 md:h-auto md:min-h-[340px]">
            <iframe
              title={`Peta lokasi ${name} — ${district}, ${city}`}
              src={buildMapsEmbedUrl()}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
              className="absolute inset-0 h-full w-full border-0"
            />
          </div>
          <p className="px-2 pt-1.5 pb-0.5 type-meta text-muted">
            Lokasi dapur pusat AK Bakery ({district}, {city}).
          </p>
        </div>
      </div>
    </Section>
  );
}
