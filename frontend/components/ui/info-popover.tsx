"use client";

import { Info, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";

interface InfoPopoverProps {
  title: string;
  description: string;
  align?: "left" | "right";
  label?: string;
  className?: string;
}

/**
 * Ikon informasi (i) aksesibel untuk penjelasan rumus & definisi metrik Owner.
 * Mendukung klik/sentuh di mobile maupun desktop, penutupan via Escape atau klik luar.
 */
export function InfoPopover({
  title,
  description,
  align = "left",
  label,
  className,
}: InfoPopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn("relative inline-flex items-center", className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={label ? `${label}: ${title}` : `Informasi ${title}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={cn(
          "inline-flex items-center gap-1 rounded-full text-muted transition-colors duration-150 hover:text-primary focus-visible:text-primary",
          label ? "min-h-8 px-2 type-meta font-bold" : "size-6 justify-center",
        )}
      >
        <Info aria-hidden="true" className="size-3.5 shrink-0" />
        {label && <span>{label}</span>}
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={`Penjelasan ${title}`}
          className={cn(
            "absolute top-full z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-panel border border-ink/15 bg-surface-card p-3.5 text-left text-ink shadow-lg sm:w-80",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          <div className="flex items-start justify-between gap-2">
            <p className="inline-flex items-center gap-1.5 type-meta font-bold text-primary">
              <Info aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{title}</span>
            </p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Tutup informasi"
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </div>
          <p className="mt-1.5 type-meta leading-relaxed text-muted">
            {description}
          </p>
        </div>
      )}
    </div>
  );
}
