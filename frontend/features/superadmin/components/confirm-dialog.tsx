"use client";

import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileClock,
  ShieldAlert,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { BrandProfileAvatar } from "@/components/ui/brand-logo";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { cn } from "@/lib/cn";
import type { ActionFeedback, AuditDiffItem } from "../types";

export interface ConfirmActionConfig {
  title: string;
  description: string;
  confirmLabel: string;
  tone?: "primary" | "danger";
  /** Jeda hitung mundur (detik) sebelum tombol konfirmasi dapat diklik agar pengguna membaca peringatan */
  countdownSeconds?: number;
  changes?: AuditDiffItem[];
  customContent?: ReactNode;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  onBack?: () => void;
  onConfirm: (reason?: string) => void;
}

interface ConfirmActionDialogProps {
  config: ConfirmActionConfig | null;
  onClose: () => void;
}

/**
 * Dialog konfirmasi wajib untuk setiap perubahan krusial Superadmin (Owner).
 * Fokus default selalu di tombol aman ("Kembali") agar mencegah klik tidak sengaja.
 */
export function ConfirmActionDialog({
  config,
  onClose,
}: ConfirmActionDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [countdownTarget, setCountdownTarget] = useState<{
    config: ConfirmActionConfig | null;
    remaining: number;
  }>({ config: null, remaining: 0 });

  const remainingSeconds =
    countdownTarget.config === config
      ? countdownTarget.remaining
      : Math.max(0, config?.countdownSeconds ?? 0);

  useEffect(() => {
    if (!config?.countdownSeconds || config.countdownSeconds <= 0) return;
    const totalSec = Math.floor(config.countdownSeconds);
    const startMs = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startMs) / 1000);
      const next = Math.max(0, totalSec - elapsed);
      setCountdownTarget({ config, remaining: next });
      if (next === 0) {
        window.clearInterval(timer);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [config]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (config && !dialog.open) {
      dialog.showModal();
      // Fokus aman ke tombol "Kembali"
      queueMicrotask(() => {
        if (!config.requireReason) {
          cancelBtnRef.current?.focus();
        }
      });
    } else if (!config && dialog.open) {
      dialog.close();
    }
  }, [config]);

  const isDanger = config?.tone === "danger";

  function handleClose() {
    const backFn = config?.onBack;
    setReason("");
    setReasonError(null);
    onClose();
    backFn?.();
  }

  function handleConfirm() {
    if (!config) return;
    if (config.requireReason) {
      const trimmed = reason.trim();
      if (trimmed.length < 5) {
        setReasonError("Alasan wajib diisi minimal 5 karakter untuk jejak audit.");
        return;
      }
      const confirmFn = config.onConfirm;
      setReason("");
      setReasonError(null);
      onClose();
      confirmFn(trimmed);
      return;
    }
    const confirmFn = config.onConfirm;
    setReason("");
    setReasonError(null);
    onClose();
    confirmFn();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="confirm-action-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!isDanger) {
          handleClose();
        }
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current && !isDanger) {
          handleClose();
        }
      }}
      className="dialog-stage m-auto max-h-[90dvh] w-[min(36rem,calc(100vw-1.5rem))] overflow-x-hidden overflow-y-auto overscroll-contain rounded-panel border border-ink/20 bg-surface-card p-0 text-ink shadow-[0_16px_42px_rgb(31_28_24/0.24)]"
    >
      {config && (
        <div className="p-4 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-10 shrink-0 place-items-center rounded-full",
                  isDanger
                    ? "bg-danger text-cream"
                    : "bg-surface-warm text-primary",
                )}
              >
                {isDanger ? (
                  <AlertTriangle className="size-5" />
                ) : (
                  <ShieldAlert className="size-5" />
                )}
              </span>
              <div>
                <h2
                  id="confirm-action-title"
                  className="type-heading text-ink"
                >
                  {config.title}
                </h2>
                <p className="mt-1 type-secondary text-muted">
                  {config.description}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleClose}
              aria-label="Tutup dialog konfirmasi"
              className="hit-target grid shrink-0 place-items-center rounded-control text-muted hover:bg-surface-subtle hover:text-ink"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>

          {config.customContent && (
            <div className="mt-4">{config.customContent}</div>
          )}

          {config.changes && config.changes.length > 0 && (
            <div className="mt-4 rounded-control border border-ink/12 bg-surface-subtle p-3.5">
              <p className="type-meta font-bold text-ink">
                Ringkasan perubahan
              </p>
              <ul className="mt-2 space-y-1.5">
                {config.changes.map((item, idx) => (
                  <li
                    key={`${item.field}-${idx}`}
                    className="flex flex-wrap items-center gap-1.5 type-secondary text-ink"
                  >
                    <span className="font-bold">{item.field}:</span>
                    {item.before !== null ? (
                      <>
                        <span className="text-muted line-through">
                          {item.before}
                        </span>
                        <ArrowRight
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-muted"
                        />
                        <span className="font-bold text-ink">
                          {item.after ?? "–"}
                        </span>
                      </>
                    ) : (
                      <span className="font-bold text-ink">
                        {item.after ?? "–"}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {config.requireReason && (
            <div className="mt-4">
              <label
                htmlFor={reasonId}
                className="block type-secondary font-bold text-ink"
              >
                {config.reasonLabel ?? "Alasan perubahan"}{" "}
                <span className="text-danger">*</span>
              </label>
              <textarea
                id={reasonId}
                rows={3}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (reasonError) setReasonError(null);
                }}
                placeholder={
                  config.reasonPlaceholder ??
                  "Tuliskan alasan singkat dan jelas (min. 5 karakter)…"
                }
                className={cn(
                  "mt-1.5 w-full rounded-control border bg-surface-card p-3 type-body text-ink placeholder:text-muted",
                  reasonError ? "border-danger" : "border-ink/25 focus:border-primary",
                )}
              />
              {reasonError && (
                <p role="alert" className="mt-1 type-secondary text-danger">
                  {reasonError}
                </p>
              )}
            </div>
          )}

          <p className="mt-4 inline-flex items-center gap-1.5 type-meta text-muted">
            <FileClock aria-hidden="true" className="size-3.5 shrink-0" />
            {remainingSeconds > 0
              ? `Mohon baca rincian dampak di atas terlebih dahulu. Tombol konfirmasi aktif dalam ${remainingSeconds} detik.`
              : "Perubahan ini akan dicatat otomatis di Audit Log."}
          </p>

          <div className="mt-5 grid grid-cols-2 gap-2.5 border-t border-ink/12 pt-4 sm:flex sm:flex-wrap sm:justify-end">
            <button
              ref={cancelBtnRef}
              type="button"
              onClick={handleClose}
              className="hit-target rounded-control border border-ink/25 bg-surface-card px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
            >
              Kembali
            </button>
            <ConfirmPulseButton
              type="button"
              disabled={remainingSeconds > 0}
              pulseTone={isDanger ? "danger" : "primary"}
              onClick={handleConfirm}
              className={cn(
                "hit-target rounded-control px-4 type-secondary font-bold text-cream tabular-nums transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-55",
                isDanger
                  ? "bg-danger hover:bg-primary-hover"
                  : "bg-primary hover:bg-primary-hover",
              )}
            >
              {remainingSeconds > 0
                ? `${config.confirmLabel} (${remainingSeconds} dtk)`
                : config.confirmLabel}
            </ConfirmPulseButton>
          </div>
        </div>
      )}
    </dialog>
  );
}

interface FormModalDialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  maxWidthClass?: string;
}

/**
 * Modal form generik berbasis native <dialog> untuk tambah/ubah entitas Superadmin.
 */
export function FormModalDialog({
  open,
  title,
  subtitle,
  onClose,
  children,
  maxWidthClass = "w-[min(36rem,calc(100vw-2rem))]",
}: FormModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className={cn(
        "dialog-stage m-auto max-h-[90dvh] overflow-x-hidden overflow-y-auto overscroll-contain rounded-panel border border-ink/20 bg-surface-card p-0 text-ink shadow-[0_16px_42px_rgb(31_28_24/0.24)]",
        maxWidthClass,
      )}
    >
      {open && (
        <div>
          <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-ink/12 bg-surface-card px-4 py-3.5 sm:px-6 sm:py-4">
            <div className="min-w-0">
              <h2 id={titleId} className="type-heading text-ink">
                {title}
              </h2>
              {subtitle && (
                <p className="mt-0.5 type-secondary text-muted">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup formulir"
              className="hit-target grid shrink-0 place-items-center rounded-control text-muted hover:bg-surface-subtle hover:text-ink"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>
          <div className="p-4 sm:p-6">{children}</div>
        </div>
      )}
    </dialog>
  );
}

export function SuperadminFeedbackBanner({
  feedback,
  onDismiss,
}: {
  feedback: ActionFeedback | null;
  onDismiss: () => void;
}) {
  if (!feedback) return null;

  return (
    <div
      role={feedback.ok ? "status" : "alert"}
      className={cn(
        "content-arrive flex flex-wrap items-center justify-between gap-3 rounded-panel border-2 bg-surface-card px-4 py-3 text-ink",
        feedback.ok ? "border-success" : "border-danger",
      )}
    >
      <p
        className={cn(
          "inline-flex items-center gap-2 type-secondary font-bold",
          feedback.ok ? "text-ink" : "text-danger",
        )}
      >
        {feedback.ok ? (
          <CheckCircle2
            aria-hidden="true"
            className="size-4 shrink-0 text-success"
          />
        ) : (
          <AlertTriangle
            aria-hidden="true"
            className="size-4 shrink-0 text-danger"
          />
        )}
        <span>{feedback.message}</span>
      </p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Tutup pemberitahuan"
        className="hit-target grid shrink-0 place-items-center rounded-control text-muted hover:bg-surface-subtle hover:text-ink"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}

export function OwnerAvatarSvg({
  size = "md",
}: {
  size?: "sm" | "md" | "lg";
}) {
  return (
    <BrandProfileAvatar
      size={size}
      alt="Foto profil Owner AK Bakery"
      className="ring-2 ring-warning/60"
    />
  );
}
