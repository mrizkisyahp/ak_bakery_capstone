"use client";

import {
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  ShieldAlert,
  User,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { IconCrossfade } from "@/components/ui/icon-crossfade";
import { Skeleton } from "@/components/ui/skeleton";
import { SmoothExpand } from "@/components/ui/smooth-expand";
import { cn } from "@/lib/cn";
import { env } from "@/lib/env";
import {
  changeAccountPassword,
  fetchCurrentUser,
  loginWithPassword,
  logoutSession,
} from "../api";
import { MOCK_AUTH_ACCOUNTS } from "../data/mock-auth";
import { ROLE_HOME_ROUTE, type AuthUserSession } from "../types";
import { PasswordChecklist } from "./password-checklist";

export function LoginView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const baseId = useId();

  const identifierRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingSession, setIsCheckingSession] = useState(
    env.dataSource === "api",
  );
  const [fieldErrors, setFieldErrors] = useState<{
    identifier?: string;
    password?: string;
  }>({});
  const [authError, setAuthError] = useState<string | null>(null);

  // Sesi sementara bila akun baru wajib mengganti password (must_change_password = true)
  const [pendingFirstLoginUser, setPendingFirstLoginUser] =
    useState<AuthUserSession | null>(null);
  const [tempPasswordUsed, setTempPasswordUsed] = useState("");
  const [manualCurrentPwd, setManualCurrentPwd] = useState("");
  const [showManualCurrentPwd, setShowManualCurrentPwd] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [firstLoginError, setFirstLoginError] = useState<string | null>(null);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [demoAccountsOpen, setDemoAccountsOpen] = useState(false);

  const resetSuccess = searchParams.get("reset") === "success";
  const isMockMode = env.dataSource === "mock";

  // Pada mode API, periksa apakah pengguna sudah memiliki sesi aktif (termasuk must_change_password)
  useEffect(() => {
    if (isMockMode) return;
    let active = true;

    async function checkExistingSession() {
      try {
        const user = await fetchCurrentUser();
        if (!active) return;
        if (user) {
          if (user.mustChangePassword) {
            setPendingFirstLoginUser(user);
          } else {
            router.replace(ROLE_HOME_ROUTE[user.role]);
            return;
          }
        }
      } catch {
        // Biarkan pengguna login manual jika server sedang tidak dapat dijangkau
      } finally {
        if (active) setIsCheckingSession(false);
      }
    }

    void checkExistingSession();
    return () => {
      active = false;
    };
  }, [isMockMode, router]);

  function validateLoginFields(): boolean {
    const next: { identifier?: string; password?: string } = {};
    if (!identifier.trim()) {
      next.identifier = "Masukkan username atau email akun Anda.";
    }
    if (!password) {
      next.password = "Masukkan kata sandi Anda.";
    }
    setFieldErrors(next);

    if (next.identifier) {
      identifierRef.current?.focus();
      return false;
    }
    if (next.password) {
      passwordRef.current?.focus();
      return false;
    }
    return true;
  }

  function routeByRole(user: AuthUserSession) {
    router.push(ROLE_HOME_ROUTE[user.role]);
  }

  async function handleLoginSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError(null);
    if (!validateLoginFields()) return;

    setIsSubmitting(true);
    const result = await loginWithPassword(identifier, password);
    setIsSubmitting(false);

    if (!result.ok) {
      setAuthError(result.message);
      return;
    }

    if (result.user.mustChangePassword) {
      setPendingFirstLoginUser(result.user);
      setTempPasswordUsed(password);
      setManualCurrentPwd("");
      setPassword("");
      setFirstLoginError(null);
      return;
    }

    routeByRole(result.user);
  }

  async function handleFirstLoginPasswordSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (!pendingFirstLoginUser) return;

    const currentPasswordToSend = tempPasswordUsed || manualCurrentPwd;
    if (!currentPasswordToSend) {
      setFirstLoginError("Masukkan kata sandi sementara Anda saat ini.");
      return;
    }
    if (newPassword.length < 8) {
      setFirstLoginError("Kata sandi baru minimal 8 karakter.");
      return;
    }
    if (newPassword === currentPasswordToSend) {
      setFirstLoginError(
        "Kata sandi baru harus berbeda dari kata sandi sementara.",
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setFirstLoginError("Konfirmasi kata sandi baru tidak cocok.");
      return;
    }

    setIsUpdatingPassword(true);
    setFirstLoginError(null);
    const res = await changeAccountPassword(currentPasswordToSend, newPassword);
    setIsUpdatingPassword(false);

    if (!res.ok) {
      setFirstLoginError(res.message);
      return;
    }

    const completedUser: AuthUserSession = res.user ?? {
      ...pendingFirstLoginUser,
      mustChangePassword: false,
    };
    setPendingFirstLoginUser(null);
    setTempPasswordUsed("");
    setManualCurrentPwd("");
    routeByRole(completedUser);
  }

  function handleFillDemo(username: string, demoPassword: string) {
    setIdentifier(username);
    setPassword(demoPassword);
    setFieldErrors({});
    setAuthError(null);
  }

  if (isCheckingSession) {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label="Memeriksa sesi masuk Anda"
        className="space-y-4 py-4"
      >
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-64" />
        <div className="space-y-2 pt-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-11 w-full rounded-control" />
        </div>
        <div className="space-y-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-11 w-full rounded-control" />
        </div>
        <Skeleton className="mt-2 h-11 w-full rounded-control" />
      </div>
    );
  }

  // Langkah 2 (Khusus must_change_password = true sesuai DB v1.2 §1 & DATA_DICTIONARY)
  if (pendingFirstLoginUser) {
    const needsManualCurrentPwd = !tempPasswordUsed;

    return (
      <div className="space-y-5">
        <div className="rounded-control border border-warning bg-surface-warm px-4 py-3 text-ink">
          <p className="inline-flex items-center gap-2 type-secondary font-bold text-ink">
            <ShieldAlert
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            Login pertama — wajib buat kata sandi baru
          </p>
          <p className="mt-1 type-meta text-ink">
            Halo <strong>{pendingFirstLoginUser.fullName}</strong> (
            {pendingFirstLoginUser.role}). Ganti kata sandi sementara dari Owner
            sebelum masuk ke panel kerja Anda.
          </p>
        </div>

        <div>
          <h1 className="type-heading text-ink">Buat Kata Sandi Baru</h1>
          <p className="mt-1 type-secondary text-muted">
            Gunakan minimal 8 karakter yang mudah Anda ingat dan berbeda dari
            kata sandi sementara.
          </p>
        </div>

        <form
          onSubmit={handleFirstLoginPasswordSubmit}
          noValidate
          className="space-y-4"
        >
          {needsManualCurrentPwd && (
            <div>
              <label
                htmlFor={`${baseId}-first-cur`}
                className="block type-secondary font-bold text-ink"
              >
                Kata sandi sementara saat ini
              </label>
              <div className="relative mt-1.5">
                <Lock
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
                />
                <input
                  id={`${baseId}-first-cur`}
                  type={showManualCurrentPwd ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={manualCurrentPwd}
                  onChange={(e) => {
                    setManualCurrentPwd(e.target.value);
                    if (firstLoginError) setFirstLoginError(null);
                  }}
                  placeholder="Masukkan kata sandi sementara"
                  className="hit-target w-full rounded-control border border-ink/25 bg-surface-card pl-10 pr-12 type-body text-ink placeholder:text-muted transition-colors duration-150 focus:border-primary"
                />
                <button
                  type="button"
                  aria-pressed={showManualCurrentPwd}
                  aria-label={
                    showManualCurrentPwd
                      ? "Sembunyikan kata sandi sementara"
                      : "Tampilkan kata sandi sementara"
                  }
                  onClick={() => setShowManualCurrentPwd((prev) => !prev)}
                  className="hit-target absolute right-0 top-1/2 grid -translate-y-1/2 place-items-center rounded-control text-muted hover:text-ink"
                >
                  <IconCrossfade
                    active={showManualCurrentPwd}
                    inactiveIcon={<Eye className="size-4" />}
                    activeIcon={<EyeOff className="size-4" />}
                  />
                </button>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor={`${baseId}-first-new`}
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
                id={`${baseId}-first-new`}
                type={showNewPwd ? "text" : "password"}
                autoComplete="new-password"
                minLength={8}
                required
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (firstLoginError) setFirstLoginError(null);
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
              htmlFor={`${baseId}-first-confirm`}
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
                id={`${baseId}-first-confirm`}
                type={showConfirmPwd ? "text" : "password"}
                autoComplete="new-password"
                minLength={8}
                required
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (firstLoginError) setFirstLoginError(null);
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

          {firstLoginError && (
            <p
              role="alert"
              className="rounded-control border border-danger bg-surface-card px-3 py-2 type-secondary font-bold text-danger"
            >
              {firstLoginError}
            </p>
          )}

          <div className="flex flex-col gap-2.5 pt-1">
            <ConfirmPulseButton
              type="submit"
              pulseTone="primary"
              disabled={isUpdatingPassword}
              aria-busy={isUpdatingPassword}
              className="hit-target inline-flex w-full items-center justify-center gap-2 rounded-control bg-primary px-4 type-label text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted"
            >
              {isUpdatingPassword ? (
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              ) : (
                <KeyRound aria-hidden="true" className="size-4" />
              )}
              <span>
                {isUpdatingPassword
                  ? "Menyimpan kata sandi…"
                  : "Simpan & masuk ke panel"}
              </span>
            </ConfirmPulseButton>

            <button
              type="button"
              onClick={async () => {
                await logoutSession();
                setPendingFirstLoginUser(null);
                setNewPassword("");
                setConfirmPassword("");
                setTempPasswordUsed("");
                setManualCurrentPwd("");
                setFirstLoginError(null);
              }}
              className="hit-target inline-flex w-full items-center justify-center gap-2 rounded-control border border-ink/25 bg-surface-card px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
            >
              <LogOut aria-hidden="true" className="size-4" />
              <span>Keluar dan kembali ke login</span>
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="type-heading text-ink">Masuk ke Portal Internal</h1>
        <p className="mt-1 type-secondary text-muted">
          Gunakan username atau email akun resmi AK Bakery Anda.
        </p>
      </div>

      {resetSuccess && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-control border-2 border-success bg-surface-card px-3.5 py-3 text-ink"
        >
          <CheckCircle2
            aria-hidden="true"
            className="size-4 shrink-0 text-success"
          />
          <p className="type-secondary font-bold text-ink">
            Kata sandi berhasil diperbarui. Silakan masuk menggunakan kata sandi
            baru Anda.
          </p>
        </div>
      )}

      <form onSubmit={handleLoginSubmit} noValidate className="space-y-4">
        <div>
          <label
            htmlFor={`${baseId}-identifier`}
            className="block type-secondary font-bold text-ink"
          >
            Username atau email
          </label>
          <div className="relative mt-1.5">
            <User
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
            />
            <input
              ref={identifierRef}
              id={`${baseId}-identifier`}
              name="username"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="next"
              required
              value={identifier}
              aria-invalid={Boolean(fieldErrors.identifier)}
              aria-describedby={
                fieldErrors.identifier ? `${baseId}-id-err` : undefined
              }
              onChange={(e) => {
                setIdentifier(e.target.value);
                if (fieldErrors.identifier) {
                  setFieldErrors((prev) => ({ ...prev, identifier: undefined }));
                }
                if (authError) setAuthError(null);
              }}
              onBlur={() => {
                if (!identifier.trim()) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    identifier: "Masukkan username atau email akun Anda.",
                  }));
                }
              }}
              placeholder="Contoh: caitlin.spg atau nama@akbakery.id"
              className={cn(
                "hit-target w-full rounded-control border bg-surface-card pl-10 pr-3 type-body text-ink placeholder:text-muted transition-colors duration-150 focus:border-primary",
                fieldErrors.identifier ? "border-danger" : "border-ink/25",
              )}
            />
          </div>
          {fieldErrors.identifier && (
            <p
              id={`${baseId}-id-err`}
              role="alert"
              className="mt-1 type-secondary text-danger"
            >
              {fieldErrors.identifier}
            </p>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`${baseId}-password`}
              className="block type-secondary font-bold text-ink"
            >
              Kata sandi
            </label>
            <Link
              href="/lupa-kata-sandi"
              className="type-meta font-bold text-primary underline underline-offset-4 hover:text-primary-hover"
            >
              Lupa kata sandi?
            </Link>
          </div>

          <div className="relative mt-1.5">
            <Lock
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
            />
            <input
              ref={passwordRef}
              id={`${baseId}-password`}
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              enterKeyHint="done"
              required
              value={password}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={
                fieldErrors.password ? `${baseId}-pwd-err` : undefined
              }
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.password) {
                  setFieldErrors((prev) => ({ ...prev, password: undefined }));
                }
                if (authError) setAuthError(null);
              }}
              onBlur={() => {
                if (!password) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    password: "Masukkan kata sandi Anda.",
                  }));
                }
              }}
              placeholder="Masukkan kata sandi"
              className={cn(
                "hit-target w-full rounded-control border bg-surface-card pl-10 pr-12 type-body text-ink placeholder:text-muted transition-colors duration-150 focus:border-primary",
                fieldErrors.password ? "border-danger" : "border-ink/25",
              )}
            />
            <button
              type="button"
              aria-pressed={showPassword}
              aria-label={
                showPassword
                  ? "Sembunyikan kata sandi"
                  : "Tampilkan kata sandi"
              }
              onClick={() => setShowPassword((prev) => !prev)}
              className="hit-target absolute right-0 top-1/2 grid -translate-y-1/2 place-items-center rounded-control text-muted hover:text-ink"
            >
              <IconCrossfade
                active={showPassword}
                inactiveIcon={<Eye className="size-4" />}
                activeIcon={<EyeOff className="size-4" />}
              />
            </button>
          </div>

          {fieldErrors.password && (
            <p
              id={`${baseId}-pwd-err`}
              role="alert"
              className="mt-1 type-secondary text-danger"
            >
              {fieldErrors.password}
            </p>
          )}
        </div>

        {authError && (
          <p
            role="alert"
            className="rounded-control border border-danger bg-surface-card px-3.5 py-2.5 type-secondary font-bold text-danger"
          >
            {authError}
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
            <LogIn aria-hidden="true" className="size-4" />
          )}
          <span>{isSubmitting ? "Memeriksa akun…" : "Masuk"}</span>
        </ConfirmPulseButton>
      </form>

      {/* Bantuan Uji Coba hanya tampil saat NEXT_PUBLIC_DATA_SOURCE=mock */}
      {isMockMode && (
        <div className="overflow-hidden rounded-control border border-ink/15 bg-surface-subtle">
          <button
            type="button"
            aria-expanded={demoAccountsOpen}
            aria-controls={`${baseId}-demo-accounts`}
            onClick={() => setDemoAccountsOpen((prev) => !prev)}
            className="hit-target flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left type-meta font-bold text-ink transition-colors duration-150 hover:bg-surface"
          >
            <span>Akun demo (mode mock)</span>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-4 text-muted transition-transform duration-200",
                demoAccountsOpen && "rotate-180",
              )}
            />
          </button>
          <SmoothExpand open={demoAccountsOpen} id={`${baseId}-demo-accounts`}>
            <div className="space-y-2 border-t border-ink/12 px-3.5 py-3">
              <p className="type-meta text-muted">
                Klik salah satu peran untuk mengisi kredensial uji coba (kata
                sandi: <code className="font-bold text-ink">password123</code>):
              </p>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {MOCK_AUTH_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => handleFillDemo(acc.username, acc.password)}
                    className="hit-target rounded-control border border-ink/20 bg-surface-card px-3 py-2 text-left transition-colors duration-150 hover:border-primary/40 hover:bg-surface"
                  >
                    <span className="block type-meta font-bold text-ink">
                      {acc.label}
                    </span>
                    <span className="block type-meta text-muted">
                      {acc.username}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </SmoothExpand>
        </div>
      )}
    </div>
  );
}
