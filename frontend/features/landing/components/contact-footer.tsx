import { Lock, MapPin, MessageCircle, Phone } from "lucide-react";
import Link from "next/link";
import { CookiePreferencesTrigger } from "@/components/shared/cookie-consent-banner";
import { BrandMark } from "@/components/ui/brand-logo";
import { ButtonLink } from "@/components/ui/button-link";
import { siteConfig } from "@/config/site";

const EXPLORE_LINKS = [
  { label: "Produk Terlaris", href: "/#terlaris" },
  { label: "Katalog Produk", href: "/#katalog" },
  { label: "Paket Snack Box", href: "/#snackbox" },
  { label: "Jadwal & Riwayat Event", href: "/event" },
  { label: "Testimoni Pelanggan", href: "/#testimoni" },
  { label: "Tulis Ulasan Pelanggan", href: "/feedback" },
  { label: "Lokasi AK Kitchen", href: "/#lokasi" },
  { label: "Media Sosial", href: "/#media-sosial" },
] as const;

interface ContactFooterProps {
  whatsappNumber?: string;
  phoneDisplay?: string;
  defaultMessageTemplate?: string;
  whatsappEnabled?: boolean;
}

export function ContactFooter({
  whatsappNumber = siteConfig.whatsappNumber,
  phoneDisplay = siteConfig.phoneDisplay,
  defaultMessageTemplate,
  whatsappEnabled = true,
}: ContactFooterProps) {
  const { kitchen } = siteConfig;
  const waHref = defaultMessageTemplate?.trim()
    ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(defaultMessageTemplate.trim())}`
    : `https://wa.me/${whatsappNumber}`;

  return (
    <footer
      id="kontak"
      aria-labelledby="kontak-title"
      className="bg-maroon-deep text-cream"
    >
      <div className="mx-auto max-w-7xl px-4 py-9 md:px-8 md:py-16">
        <div className="grid grid-cols-1 gap-7 md:grid-cols-12 md:gap-8">
          {/* Kolom 1: Identitas & Kontak Langsung */}
          <div className="space-y-3 md:col-span-5 md:space-y-4">
            <div className="flex items-center gap-3">
              <BrandMark size="sm" surface="dark" className="md:hidden" />
              <BrandMark size="md" surface="dark" className="hidden md:inline-flex" />
              <div>
                <h2 id="kontak-title" className="type-display text-cream">
                  AK BAKERY
                </h2>
                <p className="type-script text-sm leading-none text-warning md:text-base">
                  Spesial Roti Gulung
                </p>
              </div>
            </div>

            <p className="hidden max-w-prose type-secondary text-cream/85 md:block">
              {siteConfig.description}
            </p>

            <div className="space-y-1.5 pt-0.5 type-meta text-cream/90 md:space-y-2 md:pt-1 md:type-secondary">
              <p className="flex items-start gap-2">
                <MapPin
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-warning"
                />
                <span>
                  {kitchen.name} · {kitchen.street}, {kitchen.district},{" "}
                  {kitchen.city}
                  <span className="hidden md:inline">
                    , {kitchen.province} {kitchen.postalCode}
                  </span>
                </span>
              </p>
              <p className="flex items-center gap-2">
                <Phone
                  aria-hidden="true"
                  className="size-4 shrink-0 text-warning"
                />
                <a
                  href={`tel:+${whatsappNumber}`}
                  className="underline underline-offset-4 transition-opacity duration-150 hover:opacity-85 focus-visible:outline-cream"
                >
                  {phoneDisplay}
                </a>
              </p>
            </div>

            {whatsappEnabled && (
              <div className="pt-1 md:pt-2">
                <ButtonLink
                  href={waHref}
                  variant="inverse"
                  external
                  className="w-full sm:w-auto"
                >
                  <MessageCircle aria-hidden="true" className="size-4 shrink-0" />
                  <span>Chat lewat WhatsApp</span>
                </ButtonLink>
              </div>
            )}
          </div>

          {/* Kolom 2: Navigasi Seluruh Section Landing Page */}
          <nav
            aria-label="Navigasi footer halaman publik"
            className="border-t border-cream/15 pt-5 md:col-span-4 md:border-t-0 md:pt-0"
          >
            <h3 className="type-label text-cream">Jelajahi AK Bakery</h3>
            <ul className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-0.5 md:mt-4 md:grid-cols-1 md:gap-y-1.5">
              {EXPLORE_LINKS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="inline-flex min-h-8 items-center type-meta text-cream/85 underline-offset-4 transition-colors duration-150 hover:text-cream hover:underline focus-visible:outline-cream md:min-h-9 md:type-secondary"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* Kolom 3: Info Layanan Snack Box (Desktop) & Portal Internal */}
          <div className="flex flex-col justify-between gap-4 border-t border-cream/15 pt-5 md:col-span-3 md:gap-6 md:border-t-0 md:pt-0">
            <div className="hidden md:block">
              <h3 className="type-label text-cream">Pemesanan Snack Box</h3>
              <ul className="mt-4 space-y-2 type-meta text-cream/80">
                <li>• Pengantaran tersedia mulai 100 box (maks. 500 box).</li>
                <li>• Di bawah 100 box dapat diambil langsung di AK Kitchen.</li>
                <li>• Pesanan &gt; 200 box maksimal H-2; &lt; 100 box bisa H-1.</li>
              </ul>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-cream/20 bg-cream/5 p-3 md:block md:p-3.5">
              <div className="min-w-0">
                <p className="type-meta font-bold text-cream/90">
                  Portal Internal
                </p>
                <p className="mt-0.5 hidden type-meta text-cream/70 md:block">
                  Akses khusus Owner, Admin Konten, dan SPG Event.
                </p>
              </div>
              <Link
                href="/login"
                className="hit-target inline-flex items-center gap-1.5 rounded-control border border-cream/35 px-3 type-meta font-bold text-cream transition-colors duration-150 hover:bg-cream hover:text-maroon-deep focus-visible:outline-cream md:mt-2.5 md:px-3.5"
              >
                <Lock aria-hidden="true" className="size-3.5 shrink-0" />
                <span>Masuk</span>
                <span className="hidden md:inline">Portal Internal</span>
              </Link>
            </div>
          </div>
        </div>

        <div className="mt-7 flex flex-col items-center justify-between gap-2 border-t border-cream/25 pt-4 text-center type-meta text-cream/75 md:mt-10 md:flex-row md:pt-5 md:text-left">
          <p>
            &copy; {siteConfig.copyrightYear} AK Bakery (Adis Kirani Bakery).
            Seluruh hak cipta dilindungi.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            <Link
              href="/kebijakan-privasi"
              className="underline-offset-4 transition-colors duration-150 hover:text-cream hover:underline focus-visible:outline-cream"
            >
              Kebijakan Privasi
            </Link>
            <span aria-hidden="true" className="text-cream/40">
              ·
            </span>
            <CookiePreferencesTrigger className="cursor-pointer underline-offset-4 transition-colors duration-150 hover:text-cream hover:underline focus-visible:outline-cream" />
          </div>
        </div>
      </div>
    </footer>
  );
}
