import Image from "next/image";
import { cn } from "@/lib/cn";

export const BRAND_LOGO_FULL_SRC = "/images/brand/ak-bakery-logo.webp";
export const BRAND_LOGO_MARK_SRC = "/images/brand/ak-bakery-mark.webp";

interface BrandMarkProps {
  size?: "xs" | "sm" | "md" | "lg";
  surface?: "light" | "dark";
  priority?: boolean;
  className?: string;
}

const MARK_SIZES = {
  xs: { px: 28, box: "size-7" },
  sm: { px: 34, box: "size-8.5" },
  md: { px: 42, box: "size-10.5" },
  lg: { px: 56, box: "size-14" },
} as const;

/**
 * Emblem segel scalloped resmi AK Bakery (tanpa teks bawah) untuk ukuran ringkas
 * seperti Navbar, Sidebar, Footer, dan Login.
 */
export function BrandMark({
  size = "sm",
  surface = "light",
  priority = false,
  className,
}: BrandMarkProps) {
  const dim = MARK_SIZES[size];
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full",
        dim.box,
        surface === "dark" && "bg-cream p-0.5 ring-1 ring-cream/40",
        className,
      )}
    >
      <Image
        src={BRAND_LOGO_MARK_SRC}
        alt="Logo AK Bakery"
        width={dim.px}
        height={dim.px}
        priority={priority}
        className="size-full object-contain"
      />
    </span>
  );
}

interface BrandProfileAvatarProps {
  size?: "sm" | "md" | "lg";
  alt?: string;
  className?: string;
}

const AVATAR_SIZES = {
  sm: { px: 36, box: "size-9" },
  md: { px: 40, box: "size-10" },
  lg: { px: 56, box: "size-14" },
} as const;

/**
 * Foto profil bawaan (default) untuk seluruh akun internal (SPG, Admin, Superadmin)
 * menggunakan emblem logo resmi AK Bakery di atas bingkai krem hangat.
 */
export function BrandProfileAvatar({
  size = "md",
  alt = "Foto profil AK Bakery",
  className,
}: BrandProfileAvatarProps) {
  const dim = AVATAR_SIZES[size];
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-primary/25 bg-surface p-0.5",
        dim.box,
        className,
      )}
    >
      <Image
        src={BRAND_LOGO_MARK_SRC}
        alt={alt}
        width={dim.px}
        height={dim.px}
        className="size-full object-contain"
      />
    </span>
  );
}

interface BrandFullLogoProps {
  width?: number;
  height?: number;
  priority?: boolean;
  className?: string;
}

/**
 * Logo penuh AK Bakery (Emblem AK + ADISKIRANI BAKERY · Spesial Roti Gulung)
 * untuk Splash Screen, kartu QR booth, dan momen brand utama.
 */
export function BrandFullLogo({
  width = 220,
  height = 195,
  priority = false,
  className,
}: BrandFullLogoProps) {
  return (
    <Image
      src={BRAND_LOGO_FULL_SRC}
      alt="Adiskirani Bakery — Spesial Roti Gulung"
      width={width}
      height={height}
      priority={priority}
      className={cn("h-auto select-none object-contain", className)}
    />
  );
}
