"use client";

import { AlertTriangle, Eye, EyeOff, KeyRound, Loader2, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { IconCrossfade } from "@/components/ui/icon-crossfade";
import { env } from "@/lib/env";
import { completePasswordReset } from "../api";
import { PasswordChecklist } from "./password-checklist";

export function ResetPasswordView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const baseId = useId();

  const token = searchParams.get("token") ?? "";
  const isInvalidToken =
    !token || (env.dataSource === "mock" && token === "expired");

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword.length < 8) {
      setError("Kata sandi baru minimal 8 karakter.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Konfirmasi kata sandi baru tidak cocok.");
      return;
    }

    setIsSubmitting(true);
    setError(null);
    const result = await completePasswordReset(token, newPassword);
    setIsSubmitting(false);

    if (!result.ok) {
      setError(result.message);
      return;
    }

    router.push("/login?reset=success");
  }

  if (isInvalidToken) {
    return (
      <div className="space-y-5">
        <div
          role="alert"
          className="rounded-panel border-2 border-warning bg-surface-warm p-5 text-ink"
        >
          <p className="inline-flex items-center gap-2 type-label text-ink">
            <AlertTriangle
              aria-hidden="true"
              className="size-5 shrink-0 text-primary"
            />
            Tautan tidak valid atau sudah kedaluwarsa
          </p>
          <p className="mt-1.5 type-secondary text-ink">
            Tautan atur ulang kata sandi hanya berlaku 30 menit dan satu kali
            pakai. Silakan minta tautan baru menggunakan email terdaftar Anda.
          </p>
        </div>

        <Link
          href="/lupa-kata-sandi"
          className="hit-target inline-flex w-full items-center justify-center rounded-control bg-primary px-4 py-3 type-label text-cream hover:bg-primary-hover"
        >
          Minta tautan atur ulang baru
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="type-heading text-ink">Atur Ulang Kata Sandi</h1>
        <p className="mt-1 type-secondary text-muted">
          Buat kata sandi baru minimal 8 karakter. Setelah disimpan, seluruh
          sesi aktif di perangkat lain akan otomatis keluar demi keamanan.
        </p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label
            htmlFor={`${baseId}-new-pwd`}
            className="block type-secondary font-bold text-ink"
          >
            Kata sandi baru
          </label>
          <div className="relative mt-1.5">
            <Lock
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
            />
            <input
              id={`${baseId}-new-pwd`}
              type={showNewPwd ? "text" : "password"}
              autoComplete="new-password"
              minLength={8}
              required
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Minimal 8 karakter"
              className="hit-target w-full rounded-control border border-ink/25 bg-surface-card pl-10 pr-12 type-body text-ink placeholder:text-muted transition-colors duration-150 focus:border-primary"
            />
            <button
              type="button"
              aria-pressed={showNewPwd}
              aria-label={
                showNewPwd
                  ? "Sembunyikan kata sandi baru"
                  : "Tampilkan kata sandi baru"
              }
              onClick={() => setShowNewPwd((prev) => !prev)}
              className="hit-target absolute right-0 top-1/2 grid -translate-y-1/2 place-items-center rounded-control text-muted hover:text-ink"
            >
              <IconCrossfade
                active={showNewPwd}
                inactiveIcon={<Eye className="size-4" />}
                activeIcon={<EyeOff className="size-4" />}
              />
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor={`${baseId}-confirm-pwd`}
            className="block type-secondary font-bold text-ink"
          >
            Ulangi kata sandi baru
          </label>
          <div className="relative mt-1.5">
            <Lock
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
            />
            <input
              id={`${baseId}-confirm-pwd`}
              type={showConfirmPwd ? "text" : "password"}
              autoComplete="new-password"
              minLength={8}
              required
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Ketik ulang kata sandi baru"
              className="hit-target w-full rounded-control border border-ink/25 bg-surface-card pl-10 pr-12 type-body text-ink placeholder:text-muted transition-colors duration-150 focus:border-primary"
            />
            <button
              type="button"
              aria-pressed={showConfirmPwd}
              aria-label={
                showConfirmPwd
                  ? "Sembunyikan konfirmasi kata sandi"
                  : "Tampilkan konfirmasi kata sandi"
              }
              onClick={() => setShowConfirmPwd((prev) => !prev)}
              className="hit-target absolute right-0 top-1/2 grid -translate-y-1/2 place-items-center rounded-control text-muted hover:text-ink"
            >
              <IconCrossfade
                active={showConfirmPwd}
                inactiveIcon={<Eye className="size-4" />}
                activeIcon={<EyeOff className="size-4" />}
              />
            </button>
          </div>
        </div>

        <PasswordChecklist
          password={newPassword}
          confirmPassword={confirmPassword}
        />

        {error && (
          <p
            role="alert"
            className="rounded-control border border-danger bg-surface-card px-3.5 py-2.5 type-secondary font-bold text-danger"
          >
            {error}
          </p>
        )}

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
            <KeyRound aria-hidden="true" className="size-4" />
          )}
          <span>
            {isSubmitting ? "Menyimpan kata sandi…" : "Simpan kata sandi baru"}
          </span>
        </ConfirmPulseButton>
      </form>
    </div>
  );
}
