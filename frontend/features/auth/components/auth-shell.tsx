import {
  ArrowLeft,
  Crown,
  ShieldCheck,
  SlidersHorizontal,
  Store,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { BrandMark } from "@/components/ui/brand-logo";
import { SafeImage } from "@/components/ui/safe-image";

interface AuthShellProps {
  children: ReactNode;
  backHref?: string;
  backLabel?: string;
}

const PORTAL_ROLES = [
  { label: "Owner", icon: Crown },
  { label: "Admin CMS", icon: SlidersHorizontal },
  { label: "SPG Booth", icon: Store },
] as const;

/**
 * Shell halaman autentikasi (Opsi A):
 * - Desktop (>= 768px): Split 2 kolom (panel brand & foto asli AK Bakery di kiri, form di kanan).
 * - Mobile (< 768px): Fokus murni 1 kolom form tanpa gambar agar cepat & ringan bagi SPG di booth.
 * - Tidak memuat sidebar/navbar internal saat logged out (prinsip UI Context & Scope).
 */
export function AuthShell({
  children,
  backHref = "/",
  backLabel = "Kembali ke Landing Page",
}: AuthShellProps) {
  return (
    <div className="relative flex min-h-dvh flex-col justify-center overflow-hidden bg-surface-app px-4 py-8 text-ink md:px-8">
      <div
        aria-hidden="true"
        style={{ backgroundImage: "url('/images/mascots/bakery-pattern.webp')" }}
        className="pointer-events-none absolute inset-0 bg-[length:400px_auto] bg-repeat opacity-[0.045] mix-blend-multiply"
      />
      <div className="content-arrive relative z-10 mx-auto w-full max-w-4xl overflow-hidden rounded-panel border border-ink/15 bg-surface-card shadow-sm md:grid md:grid-cols-[1.05fr_1fr]">
        {/* Panel Kiri (Khusus Tablet & Desktop): Identitas Portal Internal + Foto Produk Asli */}
        <aside
          aria-label="Informasi portal internal AK Bakery"
          className="hidden flex-col justify-between gap-6 bg-primary p-8 text-cream md:flex"
        >
          <div className="flex items-center justify-between gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 font-display text-lg font-semibold text-cream focus-visible:outline-cream"
            >
              <BrandMark size="sm" surface="dark" priority />
              <span>AK BAKERY</span>
            </Link>

            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-warm px-3 py-1 type-meta font-bold text-ink">
              <ShieldCheck aria-hidden="true" className="size-3.5 text-primary" />
              Portal Internal
            </span>
          </div>

          <div className="space-y-4">
            <div className="overflow-hidden rounded-t-[6rem] rounded-b-panel border-2 border-cream/30 bg-maroon-deep shadow-sm">
              <SafeImage
                src="/images/hero/double-choco.webp"
                alt="Roti Double Choco khas AK Bakery"
                width={800}
                height={600}
                sizes="(min-width: 48rem) 420px, 100vw"
                priority
                className="aspect-4/3 w-full object-cover"
              />
            </div>

            <div>
              <p className="type-heading text-cream">
                Satu pintu operasional AK Kitchen &amp; booth bazar
              </p>
              <p className="mt-2 type-secondary text-cream/85">
                Digunakan oleh Owner, Admin, dan SPG untuk mencatat penjualan
                harian, mengonfirmasi stok booth, dan mengatur tampilan katalog
                Landing Page.
              </p>

              <ul
                aria-label="Peran yang didukung"
                className="mt-4 flex flex-wrap gap-2"
              >
                {PORTAL_ROLES.map(({ label, icon: RoleIcon }) => (
                  <li
                    key={label}
                    className="inline-flex items-center gap-1.5 rounded-full border border-cream/25 bg-maroon-deep/50 px-3 py-1 type-meta font-bold text-cream"
                  >
                    <RoleIcon
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-accent"
                    />
                    <span>{label}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <p className="border-t border-cream/20 pt-4 type-meta text-cream/80">
            AK Kitchen · Central Kitchen Depok · Akses hanya melalui akun resmi
            dari Owner
          </p>
        </aside>

        {/* Panel Kanan (Mobile & Desktop): Form Autentikasi */}
        <main
          id="konten-utama"
          tabIndex={-1}
          className="flex flex-col justify-between p-6 md:p-8"
        >
          <div>
            {/* Header ringkas khusus mobile */}
            <div className="mb-5 flex items-center justify-between gap-2 border-b border-ink/12 pb-4 md:hidden">
              <Link
                href="/"
                className="inline-flex items-center gap-2 font-display text-base font-semibold text-ink"
              >
                <BrandMark size="xs" priority />
                <span>AK BAKERY</span>
              </Link>
              <span className="rounded-full bg-surface-warm px-2.5 py-0.5 type-meta font-bold text-ink">
                Portal Internal
              </span>
            </div>

            <Link
              href={backHref}
              className="inline-flex items-center gap-1.5 type-secondary font-bold text-primary transition-colors duration-150 hover:text-primary-hover hover:underline"
            >
              <ArrowLeft aria-hidden="true" className="size-4" />
              {backLabel}
            </Link>

            <div className="mt-5">{children}</div>
          </div>

          <p className="mt-8 border-t border-ink/12 pt-4 type-meta text-muted">
            Akun dibuat langsung oleh Owner AK Bakery. Belum memiliki akses atau
            akun terkendala? Hubungi Owner.
          </p>
        </main>
      </div>
    </div>
  );
}
