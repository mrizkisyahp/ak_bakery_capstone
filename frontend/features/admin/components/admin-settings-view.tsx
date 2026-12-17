"use client";

import {
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Save,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { IconCrossfade } from "@/components/ui/icon-crossfade";
import {
  changeAccountPassword,
  fetchOwnProfile,
  logoutSession,
  updateOwnProfile,
} from "@/features/auth/api";
import {
  useAuthSession,
  useAuthSessionUpdater,
} from "@/features/auth/components/internal-auth-guard";
import { PasswordChecklist } from "@/features/auth/components/password-checklist";
import { formatPhoneId } from "@/features/superadmin/lib/input-formatters";
import {
  validateEmail,
  validateIndonesianPhone,
  validateRequiredText,
} from "@/features/superadmin/lib/validators";
import { cn } from "@/lib/cn";
import { useAdminStore } from "../context/admin-store";
import { AdminAvatarSvg } from "./admin-ui";

export function AdminSettingsView() {
  const { profile } = useAdminStore();
  const authSession = useAuthSession();
  const updateAuthSession = useAuthSessionUpdater();
  const router = useRouter();
  const baseId = useId();
  const logoutDialogRef = useRef<HTMLDialogElement>(null);

  // Edit profil sendiri (GET/PATCH /users/me)
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({
    fullName: "",
    email: "",
    phoneNumber: "",
    address: "",
  });
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>(
    {},
  );
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPwd, setShowCurrentPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  useEffect(() => {
    const dialog = logoutDialogRef.current;
    if (!dialog) return;
    if (showLogoutConfirm && !dialog.open) {
      dialog.showModal();
    } else if (!showLogoutConfirm && dialog.open) {
      dialog.close();
    }
  }, [showLogoutConfirm]);

  function startEditProfile() {
    setProfileForm({
      fullName: profile.fullName,
      email: profile.email,
      phoneNumber: formatPhoneId(profile.phoneNumber),
      address: profile.address,
    });
    setProfileErrors({});
    setProfileFeedback(null);
    setEditingProfile(true);

    // Sinkronkan versi & data profil terbaru dari GET /users/me agar PATCH tidak terkena STALE_VERSION
    void fetchOwnProfile()
      .then((latest) => {
        if (!latest) return;
        updateAuthSession(latest);
        setProfileForm({
          fullName: latest.fullName,
          email: latest.email,
          phoneNumber: formatPhoneId(latest.phoneNumber ?? ""),
          address: latest.address ?? "",
        });
      })
      .catch(() => {
        // Tetap gunakan data sesi saat ini jika sinkronisasi latar gagal
      });
  }

  async function handleProfileSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errs: Record<string, string> = {};
    const nameErr = validateRequiredText(profileForm.fullName, "Nama lengkap", 2, 150);
    if (nameErr) errs.fullName = nameErr;
    const emailErr = validateEmail(profileForm.email);
    if (emailErr) errs.email = emailErr;
    if (profileForm.phoneNumber.trim()) {
      const phoneErr = validateIndonesianPhone(profileForm.phoneNumber);
      if (phoneErr) errs.phoneNumber = phoneErr;
    }
    if (profileForm.address.trim().length > 500) {
      errs.address = "Alamat maksimal 500 karakter.";
    }
    if (Object.keys(errs).length > 0) {
      setProfileErrors(errs);
      return;
    }

    setIsSavingProfile(true);
    setProfileFeedback(null);
    const res = await updateOwnProfile(
      {
        fullName: profileForm.fullName,
        email: profileForm.email,
        phoneNumber: profileForm.phoneNumber,
        address: profileForm.address,
        version: authSession?.version,
      },
      authSession ?? {
        id: profile.id,
        fullName: profile.fullName,
        username: profile.username,
        email: profile.email,
        phoneNumber: profile.phoneNumber,
        address: profile.address,
        role: "ADMIN",
        isActive: true,
        mustChangePassword: false,
        version: 1,
      },
    );
    setIsSavingProfile(false);

    if (!res.ok) {
      setProfileFeedback({ type: "error", text: res.message });
      return;
    }
    if (res.user) {
      updateAuthSession(res.user);
    }
    setEditingProfile(false);
    setProfileFeedback({ type: "success", text: res.message });
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentPassword || !newPassword || !confirmPassword) {
      setFeedback({
        type: "error",
        text: "Lengkapi seluruh kolom kata sandi terlebih dahulu.",
      });
      return;
    }
    if (newPassword.length < 8) {
      setFeedback({
        type: "error",
        text: "Kata sandi baru minimal 8 karakter.",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({
        type: "error",
        text: "Konfirmasi kata sandi baru tidak cocok.",
      });
      return;
    }

    setIsSaving(true);
    setFeedback(null);
    const res = await changeAccountPassword(currentPassword, newPassword);
    setIsSaving(false);

    if (!res.ok) {
      setFeedback({ type: "error", text: res.message });
      return;
    }

    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setFeedback({
      type: "success",
      text: res.message,
    });
  }

  async function handleConfirmLogout() {
    setShowLogoutConfirm(false);
    await logoutSession();
    router.replace("/login");
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="type-heading text-ink">Pengaturan Akun</h1>
        <p className="mt-1 type-secondary text-muted">
          Informasi identitas akun Admin dan keamanan kata sandi Anda.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] xl:items-start">
        {/* Kartu Profil Admin */}
        <section
          aria-label="Informasi profil admin"
          className="overflow-hidden rounded-panel border border-ink/15 bg-surface-card"
        >
          <div className="flex items-center gap-4 bg-primary p-5 text-cream">
            <div className="rounded-full ring-2 ring-surface-warm">
              <AdminAvatarSvg size="lg" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate type-heading text-cream">
                {profile.fullName}
              </h2>
              <p className="mt-0.5 type-secondary text-cream/85">
                @{profile.username}
              </p>
              <span className="mt-2 inline-block rounded-full bg-surface-warm px-3 py-0.5 type-meta font-bold text-ink">
                {profile.role} · Visibilitas Konten
              </span>
            </div>
          </div>

          {profileFeedback && (
            <div
              role={profileFeedback.type === "error" ? "alert" : "status"}
              className={cn(
                "mx-5 mt-4 rounded-control border px-3.5 py-2.5 type-secondary font-bold",
                profileFeedback.type === "error"
                  ? "border-danger/40 bg-danger/10 text-danger"
                  : "border-success/40 bg-success/10 text-success",
              )}
            >
              {profileFeedback.text}
            </div>
          )}

          {editingProfile ? (
            <form onSubmit={handleProfileSubmit} noValidate className="space-y-3.5 p-5">
              <div>
                <label className="block type-meta font-bold text-ink">
                  Nama lengkap <span className="text-danger">*</span>
                </label>
                <input
                  type="text"
                  value={profileForm.fullName}
                  onChange={(e) => {
                    setProfileForm((f) => ({ ...f, fullName: e.target.value }));
                    setProfileErrors((err) => ({ ...err, fullName: "" }));
                  }}
                  className={cn(
                    "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                    profileErrors.fullName ? "border-danger" : "border-ink/40",
                  )}
                />
                {profileErrors.fullName && (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {profileErrors.fullName}
                  </p>
                )}
              </div>

              <div>
                <label className="block type-meta font-bold text-ink">
                  Email <span className="text-danger">*</span>
                </label>
                <input
                  type="email"
                  value={profileForm.email}
                  onChange={(e) => {
                    setProfileForm((f) => ({ ...f, email: e.target.value }));
                    setProfileErrors((err) => ({ ...err, email: "" }));
                  }}
                  className={cn(
                    "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                    profileErrors.email ? "border-danger" : "border-ink/40",
                  )}
                />
                {profileErrors.email && (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {profileErrors.email}
                  </p>
                )}
              </div>

              <div>
                <label className="block type-meta font-bold text-ink">
                  Nomor telepon
                </label>
                <input
                  type="tel"
                  value={profileForm.phoneNumber}
                  onChange={(e) => {
                    setProfileForm((f) => ({
                      ...f,
                      phoneNumber: formatPhoneId(e.target.value),
                    }));
                    setProfileErrors((err) => ({ ...err, phoneNumber: "" }));
                  }}
                  onPaste={(e) => {
                    e.preventDefault();
                    const pasted = e.clipboardData.getData("text");
                    setProfileForm((f) => ({
                      ...f,
                      phoneNumber: formatPhoneId(pasted),
                    }));
                    setProfileErrors((err) => ({ ...err, phoneNumber: "" }));
                  }}
                  placeholder="0812-3456-7890"
                  className={cn(
                    "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                    profileErrors.phoneNumber
                      ? "border-danger"
                      : "border-ink/40",
                  )}
                />
                {profileErrors.phoneNumber && (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {profileErrors.phoneNumber}
                  </p>
                )}
              </div>

              <div>
                <label className="block type-meta font-bold text-ink">
                  Alamat
                </label>
                <textarea
                  rows={2}
                  value={profileForm.address}
                  onChange={(e) => {
                    setProfileForm((f) => ({ ...f, address: e.target.value }));
                    setProfileErrors((err) => ({ ...err, address: "" }));
                  }}
                  className="mt-1 w-full rounded-control border border-ink/40 bg-surface-card p-3 type-body text-ink"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingProfile(false)}
                  className="hit-target rounded-control border border-ink/35 bg-surface-card px-3.5 type-secondary font-bold text-ink hover:bg-surface-subtle"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover disabled:opacity-50"
                >
                  {isSavingProfile ? (
                    <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  ) : (
                    <Save aria-hidden="true" className="size-4" />
                  )}
                  Simpan Profil
                </button>
              </div>
            </form>
          ) : (
            <>
              <dl className="divide-y divide-ink/12 px-5 py-2 type-secondary">
                <div className="flex items-center gap-3 py-3.5">
                  <Mail
                    aria-hidden="true"
                    className="size-4 shrink-0 text-primary"
                  />
                  <div className="min-w-0">
                    <dt className="type-meta text-muted">Email</dt>
                    <dd className="break-all font-bold text-ink">
                      {profile.email}
                    </dd>
                  </div>
                </div>
                <div className="flex items-center gap-3 py-3.5">
                  <Phone
                    aria-hidden="true"
                    className="size-4 shrink-0 text-primary"
                  />
                  <div className="min-w-0">
                    <dt className="type-meta text-muted">Nomor telepon</dt>
                    <dd className="font-bold tabular-nums text-ink">
                      {profile.phoneNumber || "–"}
                    </dd>
                  </div>
                </div>
                <div className="flex items-center gap-3 py-3.5">
                  <MapPin
                    aria-hidden="true"
                    className="size-4 shrink-0 text-primary"
                  />
                  <div className="min-w-0">
                    <dt className="type-meta text-muted">Alamat</dt>
                    <dd className="text-ink">{profile.address || "–"}</dd>
                  </div>
                </div>
              </dl>

              <div className="flex items-center justify-between gap-2 border-t border-ink/12 bg-surface-subtle px-5 py-3">
                <p className="type-meta text-muted">
                  Username &amp; peran dikelola oleh Owner.
                </p>
                <button
                  type="button"
                  onClick={startEditProfile}
                  className="hit-target inline-flex items-center gap-1.5 rounded-control border border-primary/40 bg-surface-card px-3 type-meta font-bold text-primary hover:bg-primary hover:text-cream"
                >
                  <Pencil aria-hidden="true" className="size-3.5" />
                  Ubah Profil
                </button>
              </div>
            </>
          )}
        </section>

        {/* Kolom Kanan: Ubah Kata Sandi & Keluar */}
        <div className="space-y-6">
          <section
            aria-labelledby={`${baseId}-pwd-title`}
            className="rounded-panel border border-ink/15 bg-surface-card p-5"
          >
            <div className="flex items-center gap-2 border-b border-ink/12 pb-3">
              <KeyRound aria-hidden="true" className="size-5 text-primary" />
              <h2 id={`${baseId}-pwd-title`} className="type-heading text-ink">
                Ubah Kata Sandi
              </h2>
            </div>

            <form onSubmit={handlePasswordSubmit} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor={`${baseId}-cur-pwd`}
                  className="block type-secondary font-bold text-ink"
                >
                  Kata sandi saat ini
                </label>
                <div className="relative mt-1.5">
                  <Lock
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
                  />
                  <input
                    id={`${baseId}-cur-pwd`}
                    type={showCurrentPwd ? "text" : "password"}
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="hit-target w-full rounded-control border border-ink/25 bg-surface-card pl-10 pr-12 type-body text-ink transition-colors duration-150 focus:border-primary"
                  />
                  <button
                    type="button"
                    aria-pressed={showCurrentPwd}
                    aria-label={
                      showCurrentPwd
                        ? "Sembunyikan kata sandi saat ini"
                        : "Tampilkan kata sandi saat ini"
                    }
                    onClick={() => setShowCurrentPwd((prev) => !prev)}
                    className="hit-target absolute right-0 top-1/2 grid -translate-y-1/2 place-items-center rounded-control text-muted hover:text-ink"
                  >
                    <IconCrossfade
                      active={showCurrentPwd}
                      inactiveIcon={<Eye className="size-4" />}
                      activeIcon={<EyeOff className="size-4" />}
                    />
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor={`${baseId}-new-pwd`}
                  className="block type-secondary font-bold text-ink"
                >
                  Kata sandi baru (minimal 8 karakter)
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
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="hit-target w-full rounded-control border border-ink/25 bg-surface-card pl-10 pr-12 type-body text-ink transition-colors duration-150 focus:border-primary"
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
                  htmlFor={`${baseId}-cnf-pwd`}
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
                    id={`${baseId}-cnf-pwd`}
                    type={showConfirmPwd ? "text" : "password"}
                    autoComplete="new-password"
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="hit-target w-full rounded-control border border-ink/25 bg-surface-card pl-10 pr-12 type-body text-ink transition-colors duration-150 focus:border-primary"
                  />
                  <button
                    type="button"
                    aria-pressed={showConfirmPwd}
                    aria-label={
                      showConfirmPwd
                        ? "Sembunyikan konfirmasi kata sandi baru"
                        : "Tampilkan konfirmasi kata sandi baru"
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

              {feedback && (
                <p
                  role={feedback.type === "error" ? "alert" : "status"}
                  className={cn(
                    "rounded-control border px-3 py-2 type-secondary font-bold",
                    feedback.type === "error"
                      ? "border-danger bg-surface-card text-danger"
                      : "border-success bg-surface-card text-success",
                  )}
                >
                  {feedback.text}
                </p>
              )}

              <ConfirmPulseButton
                type="submit"
                pulseTone="secondary"
                disabled={isSaving}
                aria-busy={isSaving}
                className="hit-target inline-flex items-center justify-center gap-2 rounded-control bg-secondary px-5 type-label text-cream transition-colors duration-150 hover:bg-secondary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted"
              >
                {isSaving ? (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                ) : (
                  <KeyRound aria-hidden="true" className="size-4" />
                )}
                <span>{isSaving ? "Menyimpan…" : "Simpan kata sandi"}</span>
              </ConfirmPulseButton>
            </form>
          </section>

          <section
            aria-labelledby={`${baseId}-session-title`}
            className="flex flex-wrap items-center justify-between gap-4 rounded-panel border border-ink/15 bg-surface-card p-5"
          >
            <div>
              <h2
                id={`${baseId}-session-title`}
                className="type-label text-ink"
              >
                Keluar dari sesi Admin
              </h2>
              <p className="mt-0.5 type-secondary text-muted">
                Akhiri sesi pada perangkat ini dan kembali ke halaman masuk.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowLogoutConfirm(true)}
              className="hit-target inline-flex items-center gap-2 rounded-control border-2 border-danger px-4 type-label text-danger transition-colors duration-150 hover:bg-danger hover:text-cream"
            >
              <LogOut aria-hidden="true" className="size-4" />
              Keluar dari akun
            </button>
          </section>
        </div>
      </div>

      {/* Dialog Konfirmasi Logout */}
      <dialog
        ref={logoutDialogRef}
        aria-labelledby={`${baseId}-logout-title`}
        onCancel={(event) => {
          event.preventDefault();
          setShowLogoutConfirm(false);
        }}
        onClick={(event) => {
          if (event.target === logoutDialogRef.current) {
            setShowLogoutConfirm(false);
          }
        }}
        className="dialog-stage m-auto w-[calc(100%-2rem)] max-w-sm rounded-panel border border-ink/15 bg-surface-card p-5 text-ink shadow-[0_16px_42px_rgb(31_28_24/0.22)]"
      >
        <h2 id={`${baseId}-logout-title`} className="type-heading text-ink">
          Keluar dari akun Admin?
        </h2>
        <p className="mt-2 type-secondary text-muted">
          Anda perlu masuk kembali untuk mengatur visibilitas konten Landing
          Page.
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={() => setShowLogoutConfirm(false)}
            className="hit-target rounded-control border border-ink/25 bg-surface-card px-4 type-label text-ink transition-colors duration-150 hover:bg-surface-subtle"
          >
            Batal
          </button>
          <ConfirmPulseButton
            type="button"
            pulseTone="danger"
            onClick={handleConfirmLogout}
            className="hit-target rounded-control bg-danger px-4 type-label text-cream transition-opacity duration-150 hover:opacity-90"
          >
            Ya, keluar
          </ConfirmPulseButton>
        </div>
      </dialog>
    </div>
  );
}
