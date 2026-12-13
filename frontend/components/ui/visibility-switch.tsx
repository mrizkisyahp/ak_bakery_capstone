"use client";

import { cn } from "@/lib/cn";

export interface VisibilitySwitchProps {
  checked: boolean;
  busy?: boolean;
  label: string;
  onLabel?: string;
  offLabel?: string;
  compact?: boolean;
  onToggle: () => void;
}

/**
 * Toggle visibilitas / status aktif standar lintas Admin & Superadmin.
 * Mengikuti pola component-family-consistency agar aksi tampil/sembunyi cepat
 * tanpa dialog konfirmasi berulang untuk setiap baris.
 */
export function VisibilitySwitch({
  checked,
  busy = false,
  label,
  onLabel = "Ditampilkan",
  offLabel = "Disembunyikan",
  compact = false,
  onToggle,
}: VisibilitySwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-busy={busy}
      aria-label={label}
      disabled={busy}
      onClick={onToggle}
      className={cn(
        "hit-target inline-flex items-center justify-between gap-2 rounded-full border transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60",
        compact ? "min-w-32 px-3" : "min-w-36 px-3.5",
        checked
          ? "border-success bg-surface-card text-ink hover:bg-surface"
          : "border-ink/40 bg-surface-card text-muted hover:bg-surface-warm hover:text-ink",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150",
          checked ? "bg-success" : "bg-muted",
        )}
      >
        <span
          className={cn(
            "inline-block size-3.5 rounded-full bg-surface-card transition-transform duration-150 motion-reduce:transition-none",
            checked ? "translate-x-[18px]" : "translate-x-[3px]",
          )}
        />
      </span>
      <span
        className={cn(
          "type-meta font-bold whitespace-nowrap",
          checked ? "text-success" : "text-muted",
        )}
      >
        {busy ? "Menyimpan…" : checked ? onLabel : offLabel}
      </span>
    </button>
  );
}
