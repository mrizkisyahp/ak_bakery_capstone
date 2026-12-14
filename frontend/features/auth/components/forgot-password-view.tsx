"use client";

import { CheckCircle2, Loader2, Mail, Send } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState, type FormEvent } from "react";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { cn } from "@/lib/cn";
import { env } from "@/lib/env";
import { requestPasswordReset } from "../api";

export function ForgotPasswordView() {
  const baseId = useId();
  const emailRef = useRef<HTMLInputElement>(null);

  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes("@")) {
      setError("Masukkan alamat email terdaftar yang valid.");
      emailRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    setError(null);
    const result = await requestPasswordReset(trimmed);
    setIsSubmitting(false);

    if (!result.ok) {
      setError(result.message);
      return;
    }

    setSubmittedMessage(result.message);
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="type-heading text-ink">Lupa Kata Sandi</h1>
        <p className="mt-1 type-secondary text-muted">
          Masukkan email akun Anda yang didaftarkan oleh Owner. Kami akan
          mengirimkan tautan sekali pakai untuk membuat kata sandi baru.
        </p>
      </div>

      {submittedMessage ? (
        <div className="content-arrive space-y-4">
          <div
            role="status"
            className="rounded-panel border-2 border-success bg-surface-card p-4 text-ink"
          >
            <p className="inline-flex items-center gap-2 type-label text-success">
              <CheckCircle2 aria-hidden="true" className="size-5 shrink-0" />
              Permintaan diterima
            </p>
            <p className="mt-1.5 type-secondary text-ink">{submittedMessage}</p>
          </div>

          {/* Tautan simulasi khusus mode mock agar alur reset bisa diuji menyeluruh */}
          {env.dataSource === "mock" && (
            <div className="rounded-control border border-ink/15 bg-surface-subtle p-3.5">
              <p className="type-meta font-bold text-ink">
                Simulasi tautan email (mode mock)
              </p>
              <p className="mt-0.5 type-meta text-muted">
                Gunakan tautan di bawah untuk menguji halaman pengaturan ulang
                kata sandi:
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Link
                  href="/reset-kata-sandi?token=demo-reset-30m"
                  className="hit-target inline-flex items-center rounded-control bg-secondary px-3.5 type-meta font-bold text-cream hover:bg-secondary-hover"
                >
                  Buka tautan reset valid
                </Link>
                <Link
                  href="/reset-kata-sandi?token=expired"
                  className="hit-target inline-flex items-center rounded-control border border-ink/25 bg-surface-card px-3.5 type-meta font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
                >
                  Uji tautan kedaluwarsa
                </Link>
              </div>
            </div>
          )}

          <Link
            href="/login"
            className="hit-target inline-flex w-full items-center justify-center rounded-control bg-primary px-4 type-label text-cream hover:bg-primary-hover"
          >
            Kembali ke halaman masuk
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label
              htmlFor={`${baseId}-email`}
              className="block type-secondary font-bold text-ink"
            >
              Email terdaftar
            </label>
            <div className="relative mt-1.5">
              <Mail
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
              />
              <input
                ref={emailRef}
                id={`${baseId}-email`}
                name="email"
                type="email"
                autoComplete="email"
                enterKeyHint="send"
                required
                value={email}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? `${baseId}-email-err` : `${baseId}-email-help`}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Contoh: caitlin@akbakery.id"
                className={cn(
                  "hit-target w-full rounded-control border bg-surface-card pl-10 pr-3 type-body text-ink placeholder:text-muted transition-colors duration-150 focus:border-primary",
                  error ? "border-danger" : "border-ink/25",
                )}
              />
            </div>

            {error ? (
              <p
                id={`${baseId}-email-err`}
                role="alert"
                className="mt-1 type-secondary text-danger"
              >
                {error}
              </p>
            ) : (
              <p id={`${baseId}-email-help`} className="mt-1 type-meta text-muted">
                Tautan reset berlaku 30 menit dan otomatis batal jika email akun
                diubah.
              </p>
            )}
          </div>

          <ConfirmPulseButton
            type="submit"
            pulseTone="primary"
            disabled={isSubmitting}
            aria-busy={isSubmitting}
            className="hit-target inline-flex w-full items-center justify-center gap-2 rounded-control bg-primary px-4 py-3 type-label text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted"
          >
            {isSubmitting ? (
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            ) : (
              <Send aria-hidden="true" className="size-4" />
            )}
            <span>
              {isSubmitting ? "Mengirim tautan…" : "Kirim tautan atur ulang"}
            </span>
          </ConfirmPulseButton>
        </form>
      )}
    </div>
  );
}
