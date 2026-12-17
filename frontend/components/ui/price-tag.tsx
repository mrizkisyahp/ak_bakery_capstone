import { cn } from "@/lib/cn";

interface PriceTagProps {
  label: string;
  size?: "sm" | "md";
  className?: string;
}

export function PriceTag({ label, size = "md", className }: PriceTagProps) {
  return (
    <span className={cn("inline-block shrink-0 shadow-tag", className)}>
      <span
        className={cn(
          "shape-brush grid place-items-center bg-primary font-bold tabular-nums text-cream",
          size === "sm"
            ? "min-w-12 px-2.5 py-1 text-xs leading-tight"
            : "min-w-13 px-2.5 py-1.5 text-xs leading-tight md:min-w-16 md:px-4 md:py-2.5 md:type-label",
        )}
      >
        {label}
      </span>
    </span>
  );
}
