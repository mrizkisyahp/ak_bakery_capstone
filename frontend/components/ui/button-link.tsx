import Link from "next/link";
import type { ReactNode } from 'react';
import { cn } from "@/lib/cn";

// Set type of button di sini
const VARIANTS = {
    primary: "bg-primary text-cream",
    secondary: "bg-secondary text-cream",
    outline: "border-2 border-primary text-primary",
} as const;

interface ButtonLinkProps {
    href: string;
    variant?: keyof typeof VARIANTS;
    external?: boolean;
    children: ReactNode;
}

export function ButtonLink({ href, variant = "primary", external = false, children }: ButtonLinkProps) {
    const className = cn(
        "hit-target inline-flex items-center justify-center rounded-control px-6 py-2 type-label",
        VARIANTS[variant],
    );
    if (external) {
        return (
            <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
                {children}
                <span className="sr-only"> (buka di tab baru)</span>
            </a>
        );
    }
    return <Link href={href} className={className}>{children}</Link>
}