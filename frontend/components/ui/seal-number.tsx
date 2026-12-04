import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

interface SealNumberProps {
    children: ReactNode;
    isActive?: boolean;
}

export function SealNumber({ children, isActive = false }: SealNumberProps) {
    return (
        <span className="relative inline-grid size-9 place-items-center type-label text-cream">
            <span
                aria-hidden="true"
                className={cn("shape-seal absolute inset-0", isActive ? "bg-primary" : "bg-secondary")}
            />
            <span className="relative">{children}</span>
        </span>
    );
}