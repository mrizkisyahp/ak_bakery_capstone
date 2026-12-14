import type { ReactNode } from "react";
import { ScrollReveal } from "@/components/ui/scroll-reveal";
import { cn } from "@/lib/cn";

interface SectionProps {
  id: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function Section({
  id,
  title,
  subtitle,
  action,
  className,
  children,
}: SectionProps) {
  const titleId = `${id}-title`;
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className={cn(
        "cv-auto border-t border-ink/8 px-4 py-12 md:px-8 md:py-16",
        className,
      )}
    >
      <ScrollReveal>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h2 id={titleId} className="type-display">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-1.5 max-w-prose type-secondary text-muted">
                {subtitle}
              </p>
            )}
          </div>
          {action}
        </div>

        <div className="mt-7">{children}</div>
      </ScrollReveal>
    </section>
  );
}
