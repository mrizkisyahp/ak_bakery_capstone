import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

const VARIANTS = {
  primary: "bg-primary text-cream hover:bg-primary-hover",
  secondary: "bg-secondary text-cream hover:bg-secondary-hover",
  outline:
    "border-2 border-primary text-primary hover:bg-primary hover:text-cream",
  inverse:
    "border-2 border-cream text-cream hover:bg-cream/15 focus-visible:outline-cream",
} as const;

interface ButtonLinkProps {
  href: string;
  variant?: keyof typeof VARIANTS;
  external?: boolean;
  className?: string;
  children: ReactNode;
}

export function ButtonLink({
  href,
  variant = "primary",
  external = false,
  className,
  children,
}: ButtonLinkProps) {
  const styles = cn(
    "hit-target inline-flex items-center justify-center rounded-control px-6 py-2 type-label transition-colors duration-150 motion-safe:active:scale-[0.98]",
    VARIANTS[variant],
    className,
  );
  if (external) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={styles}
      >
        {children}
        <span className="sr-only"> (buka di tab baru)</span>
      </a>
    );
  }
  return (
    <Link href={href} className={styles}>
      {children}
    </Link>
  );
}
