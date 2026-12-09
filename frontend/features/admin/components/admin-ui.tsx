"use client";

import { CheckCircle2, Info, RotateCcw, X } from "lucide-react";
import { cn } from "@/lib/cn";

export function AdminAvatarSvg({
  size = "md",
}: {
  size?: "sm" | "md" | "lg";
}) {
  const sizeClass =
    size === "sm" ? "size-8" : size === "lg" ? "size-14" : "size-9";

  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full bg-primary text-cream",
        sizeClass,
      )}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className="size-[60%]"
        aria-hidden="true"
      >
        <circle cx="12" cy="8.5" r="3.75" fill="currentColor" />
        <path
          d="M5 19.5c0-3.3 3.1-5.5 7-5.5s7 2.2 7 5.5"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

interface VisibilitySwitchProps {
  checked: boolean;
  busy: boolean;
  label: string;
  onToggle: () => void;
}

export function VisibilitySwitch({
  checked,
  busy,
  label,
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
        "hit-target inline-flex min-w-36 items-center justify-between gap-2.5 rounded-full border px-3.5 transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60",
        checked
          ? "border-success bg-surface-card text-ink hover:bg-surface"
          : "border-ink/50 bg-surface-card text-muted hover:bg-surface-warm hover:text-ink",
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
          "type-meta font-bold",
          checked ? "text-success" : "text-muted",
        )}
      >
        {busy ? "Menyimpan…" : checked ? "Ditampilkan" : "Disembunyikan"}
      </span>
    </button>
  );
}

interface AdminFeedbackBannerProps {
  message: string | null;
  onDismiss: () => void;
  onUndo?: () => void;
  undoBusy?: boolean;
}

export function AdminFeedbackBanner({
  message,
  onDismiss,
  onUndo,
  undoBusy = false,
}: AdminFeedbackBannerProps) {
  if (!message) return null;

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-panel border-2 border-success bg-surface-card px-4 py-3 text-ink"
    >
      <p className="inline-flex items-center gap-2 type-secondary font-bold text-ink">
        <CheckCircle2
          aria-hidden="true"
          className="size-4 shrink-0 text-success"
        />
        <span>{message}</span>
      </p>
      <div className="flex items-center gap-2">
        {onUndo && (
          <button
            type="button"
            disabled={undoBusy}
            onClick={onUndo}
            className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/50 bg-surface-card px-3 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            Urungkan
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Tutup pemberitahuan"
          className="hit-target inline-flex shrink-0 items-center justify-center rounded-control text-muted hover:bg-surface-subtle hover:text-ink"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
    </div>
  );
}

export function AdminOwnerApprovalNote() {
  return (
    <aside
      aria-label="Ketentuan peran admin"
      className="flex items-start gap-2.5 rounded-panel border border-warning bg-surface-warm px-4 py-3 text-ink"
    >
      <Info
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-primary"
      />
      <p className="type-secondary text-ink">
        Admin hanya mengatur status tampil konten di Landing Page. Pastikan
        perubahan visibilitas telah disetujui Owner.
      </p>
    </aside>
  );
}
