"use client";

import { Clock, Info, Package, Truck, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";

const SNACKBOX_RULES = [
  {
    icon: Truck,
    title: "Pengantaran & Pick Up",
    description:
      "Layanan antar berlaku untuk pemesanan minimal 100 box. Pemesanan di bawah 100 box diambil sendiri (pick up) di AK Kitchen.",
  },
  {
    icon: Package,
    title: "Batas Jumlah Pesanan",
    description: "Maksimal pemesanan 500 box per pesanan.",
  },
  {
    icon: Clock,
    title: "Batas Waktu Pemesanan",
    description:
      "Pemesanan mulai dari 100 box maksimal H-2 sebelum acara. Pemesanan di bawah 100 box masih bisa dipesan H-1.",
  },
] as const;

export function SnackBoxTermsChip() {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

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
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="hit-target inline-flex shrink-0 items-center gap-1.5 rounded-full border-2 border-secondary bg-surface-warm px-3.5 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-warning motion-safe:active:scale-[0.98]"
      >
        <Info aria-hidden="true" className="size-4 text-secondary" />
        <span>Syarat & Ketentuan</span>
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onCancel={(event) => {
          event.preventDefault();
          setOpen(false);
        }}
        onClick={(event) => {
          if (event.target === dialogRef.current) setOpen(false);
        }}
        className="dialog-stage m-auto w-[calc(100%-2rem)] max-w-lg rounded-panel border border-ink/15 bg-surface-card p-0 text-ink shadow-[0_16px_42px_rgb(31_28_24/0.22)]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-ink/12 px-5 py-4">
          <div>
            <h3 id={titleId} className="type-heading text-ink">
              Ketentuan Pemesanan Snack Box
            </h3>
            <p className="mt-0.5 type-meta text-muted">
              Berlaku untuk paket pilihan maupun susunan custom
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Tutup ketentuan pemesanan"
            className="hit-target grid place-items-center rounded-control text-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>

        <ul className="space-y-3 p-5">
          {SNACKBOX_RULES.map((rule) => {
            const Icon = rule.icon;
            return (
              <li
                key={rule.title}
                className="flex items-center gap-3 rounded-control border border-ink/12 bg-surface-subtle p-3.5"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-control bg-primary text-cream">
                  <Icon aria-hidden="true" className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="type-label text-ink">{rule.title}</p>
                  <p className="mt-0.5 type-secondary text-muted">
                    {rule.description}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="flex justify-end border-t border-ink/12 px-5 py-3.5">
          <ConfirmPulseButton
            type="button"
            pulseTone="primary"
            onClick={() => setOpen(false)}
            className="hit-target rounded-control bg-primary px-5 type-label text-cream transition-colors duration-150 hover:bg-primary-hover"
          >
            Saya mengerti
          </ConfirmPulseButton>
        </div>
      </dialog>
    </>
  );
}
