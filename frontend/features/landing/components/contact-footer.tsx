import { Lock, MapPin, MessageCircle, Phone } from "lucide-react";
import Link from "next/link";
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

export function ContactFooter() {
  const { kitchen } = siteConfig;

  return (
    <footer
      id="kontak"
      aria-labelledby="kontak-title"
      className="bg-maroon-deep text-cream"
    >
      <div className="mx-auto max-w-7xl px-4 py-14 md:px-8 md:py-16">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12 md:gap-8">
          {/* Kolom 1: Identitas & Kontak Langsung */}
          <div className="space-y-4 md:col-span-5">
            <div className="flex items-center gap-3">
              <BrandMark size="md" surface="dark" />
              <div>
                <h2 id="kontak-title" className="type-display text-cream">
                  AK BAKERY
                </h2>
                <p className="type-script text-base leading-none text-warning">
                  Spesial Roti Gulung
                </p>
              </div>
            </div>

            <p className="max-w-prose type-secondary text-cream/85">
              {siteConfig.description}
            </p>

            <div className="space-y-2 pt-1 type-secondary text-cream/90">
              <p className="flex items-start gap-2.5">
                <MapPin
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-warning"
                />
                <span>
                  {kitchen.name} · {kitchen.street}, {kitchen.district},{" "}
                  {kitchen.city}, {kitchen.province} {kitchen.postalCode}
                </span>
              </p>
              <p className="flex items-center gap-2.5">
                <Phone
                  aria-hidden="true"
                  className="size-4 shrink-0 text-warning"
                />
                <a
                  href={`tel:+${siteConfig.whatsappNumber}`}
                  className="underline underline-offset-4 transition-opacity duration-150 hover:opacity-85 focus-visible:outline-cream"
                >
                  {siteConfig.phoneDisplay}
                </a>
              </p>
            </div>

            <div className="pt-2">
              <ButtonLink
                href={`https://wa.me/${siteConfig.whatsappNumber}`}
                variant="inverse"
                external
              >
                <MessageCircle aria-hidden="true" className="size-4 shrink-0" />
                <span>Chat lewat WhatsApp</span>
              </ButtonLink>
            </div>
          </div>

          {/* Kolom 2: Navigasi Seluruh Section Landing Page */}
          <nav
            aria-label="Navigasi footer halaman publik"
            className="md:col-span-4"
          >
            <h3 className="type-label text-cream">Jelajahi AK Bakery</h3>
            <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1.5 md:grid-cols-1">
              {EXPLORE_LINKS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="inline-flex min-h-9 items-center type-secondary text-cream/85 underline-offset-4 transition-colors duration-150 hover:text-cream hover:underline focus-visible:outline-cream"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* Kolom 3: Info Layanan Snack Box & Portal Internal */}
          <div className="flex flex-col justify-between gap-6 md:col-span-3">
            <div>
              <h3 className="type-label text-cream">Pemesanan Snack Box</h3>
              <ul className="mt-4 space-y-2 type-meta text-cream/80">
                <li>• Pengantaran tersedia mulai 100 box (maks. 500 box).</li>
                <li>• Di bawah 100 box dapat diambil langsung di AK Kitchen.</li>
                <li>• Pesanan &gt; 200 box maksimal H-2; &lt; 100 box bisa H-1.</li>
              </ul>
            </div>

            <div className="rounded-control border border-cream/20 bg-cream/5 p-3.5">
              <p className="type-meta font-bold text-cream/90">
                Tim Operasional AK Bakery
              </p>
              <p className="mt-0.5 type-meta text-cream/70">
                Akses khusus Owner, Admin Konten, dan SPG Event.
              </p>
              <Link
                href="/login"
                className="hit-target mt-2.5 inline-flex items-center gap-2 rounded-control border border-cream/35 px-3.5 type-meta font-bold text-cream transition-colors duration-150 hover:bg-cream hover:text-maroon-deep focus-visible:outline-cream"
              >
                <Lock aria-hidden="true" className="size-3.5 shrink-0" />
                Masuk Portal Internal
              </Link>
            </div>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-2 border-t border-cream/25 pt-5 text-center type-meta text-cream/75 md:flex-row md:text-left">
          <p>
            &copy; {siteConfig.copyrightYear} AK Bakery (Adis Kirani Bakery).
            Seluruh hak cipta dilindungi.
          </p>
          <p>Central Kitchen Cinere, Kota Depok</p>
        </div>
      </div>
    </footer>
  );
}
