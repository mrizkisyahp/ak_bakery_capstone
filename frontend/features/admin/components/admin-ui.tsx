"use client";

import { CheckCircle2, Info, RotateCcw, X } from "lucide-react";
import { BrandProfileAvatar } from "@/components/ui/brand-logo";
export { VisibilitySwitch } from "@/components/ui/visibility-switch";

export function AdminAvatarSvg({
  size = "md",
}: {
  size?: "sm" | "md" | "lg";
}) {
  return <BrandProfileAvatar size={size} alt="Foto profil Admin AK Bakery" />;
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
      className="flex items-center gap-2.5 rounded-panel border border-warning bg-surface-warm px-4 py-3 text-ink"
    >
      <Info
        aria-hidden="true"
        className="size-4 shrink-0 text-primary"
      />
      <p className="type-secondary text-ink">
        Admin hanya mengatur status tampil konten di Landing Page. Pastikan
        perubahan visibilitas telah disetujui Owner.
      </p>
    </aside>
  );
}
