"use client";

import {
  ChevronDown,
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
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { BrandProfileAvatar } from "@/components/ui/brand-logo";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { IconCrossfade } from "@/components/ui/icon-crossfade";
import { SmoothExpand } from "@/components/ui/smooth-expand";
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
import { useSpgStore } from "../context/spg-store";

interface ProfileDialogProps {
  open: boolean;
  onClose: () => void;
}

export function ProfileDialog({ open, onClose }: ProfileDialogProps) {
  const { profile } = useSpgStore();
  const authSession = useAuthSession();
  const updateAuthSession = useAuthSessionUpdater();
  const router = useRouter();
  const baseId = useId();
  const profileDialogRef = useRef<HTMLDialogElement>(null);
  const logoutDialogRef = useRef<HTMLDialogElement>(null);

  const [showProfileForm, setShowProfileForm] = useState(false);
  const [profileForm, setProfileForm] = useState({
    fullName: "",
    email: "",
    phoneNumber: "",
    address: "",
  });
  const [profileFeedback, setProfileFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPwd, setShowCurrentPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  useEffect(() => {
    const dialog = profileDialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = logoutDialogRef.current;
    if (!dialog) return;
    if (showLogoutConfirm && !dialog.open) {
      dialog.showModal();
    } else if (!showLogoutConfirm && dialog.open) {
      dialog.close();
    }
  }, [showLogoutConfirm]);

  async function handleProfileSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nameErr = validateRequiredText(profileForm.fullName, "Nama lengkap", 2, 150);
    if (nameErr) {
      setProfileFeedback({ type: "error", text: nameErr });
      return;
    }
    const emailErr = validateEmail(profileForm.email);
    if (emailErr) {
      setProfileFeedback({ type: "error", text: emailErr });
      return;
    }
    if (profileForm.phoneNumber.trim()) {
      const phoneErr = validateIndonesianPhone(profileForm.phoneNumber);
      if (phoneErr) {
        setProfileFeedback({ type: "error", text: phoneErr });
        return;
      }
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
        role: "SPG",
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
    setProfileFeedback({ type: "success", text: res.message });
    setShowProfileForm(false);
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordFeedback({
        type: "error",
        text: "Lengkapi seluruh kolom kata sandi terlebih dahulu.",
      });
      return;
    }
    if (newPassword.length < 8) {
      setPasswordFeedback({
        type: "error",
        text: "Kata sandi baru minimal 8 karakter.",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordFeedback({
        type: "error",
        text: "Konfirmasi kata sandi baru tidak cocok.",
      });
      return;
    }

    setIsSavingPassword(true);
    setPasswordFeedback(null);
    const res = await changeAccountPassword(currentPassword, newPassword);
    setIsSavingPassword(false);

    if (!res.ok) {
      setPasswordFeedback({ type: "error", text: res.message });
      return;
    }

    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPasswordFeedback({
      type: "success",
      text: res.message,
    });
  }

  async function handleConfirmLogout() {
    setShowLogoutConfirm(false);
    await logoutSession();
    onClose();
    router.replace("/login");
  }

  return (
    <>
      <dialog
        ref={profileDialogRef}
        aria-labelledby={`${baseId}-title`}
        onCancel={(event) => {
          event.preventDefault();
          onClose();
        }}
        onClick={(event) => {
          if (event.target === profileDialogRef.current) onClose();
        }}
        className="dialog-stage m-auto w-[calc(100%-2rem)] max-w-md rounded-panel border border-ink/15 bg-surface-card p-0 text-ink shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-ink/12 px-5 py-4">
          <div className="flex items-center gap-3">
            <BrandProfileAvatar size="md" alt={`Foto profil ${profile.fullName}`} />
            <div>
              <h2 id={`${baseId}-title`} className="type-heading">
                {profile.fullName}
              </h2>
              <p className="type-meta text-muted">
                @{profile.username} · {profile.role}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup profil"
            className="hit-target grid place-items-center rounded-control text-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {/* Informasi akun dari tabel users */}
          <dl className="space-y-3 rounded-control border border-ink/12 bg-surface-subtle p-4 type-secondary">
            <div className="flex items-center gap-2.5">
              <Mail aria-hidden="true" className="size-4 shrink-0 text-muted" />
              <div className="min-w-0">
                <dt className="type-meta text-muted">Email</dt>
                <dd className="break-all font-bold text-ink">{profile.email}</dd>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <Phone aria-hidden="true" className="size-4 shrink-0 text-muted" />
              <div className="min-w-0">
                <dt className="type-meta text-muted">Nomor telepon</dt>
                <dd className="font-bold tabular-nums text-ink">
                  {profile.phoneNumber}
                </dd>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <MapPin aria-hidden="true" className="size-4 shrink-0 text-muted" />
              <div className="min-w-0">
                <dt className="type-meta text-muted">Alamat</dt>
                <dd className="text-ink">{profile.address}</dd>
              </div>
            </div>
          </dl>

          {/* Ubah profil sendiri (PATCH /users/me) */}
          <div className="border-t border-ink/12 pt-4">
            <button
              type="button"
              aria-expanded={showProfileForm}
              onClick={() => {
                if (!showProfileForm) {
                  setProfileForm({
                    fullName: profile.fullName,
                    email: profile.email,
                    phoneNumber: formatPhoneId(profile.phoneNumber),
                    address: profile.address,
                  });
                  // Sinkronkan versi & data profil terbaru dari GET /users/me agar PATCH selalu mutakhir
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
                      // Tetap gunakan data sesi saat ini jika gagal
                    });
                }
                setShowProfileForm((prev) => !prev);
                setProfileFeedback(null);
              }}
              className="hit-target flex w-full items-center justify-between rounded-control border border-ink/15 bg-surface-app px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
            >
              <span className="inline-flex items-center gap-2">
                <Pencil aria-hidden="true" className="size-4 text-primary" />
                Ubah profil saya
              </span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-4 text-muted transition-transform duration-200",
                  showProfileForm && "rotate-180",
                )}
              />
            </button>

            {profileFeedback && !showProfileForm && (
              <p
                role={profileFeedback.type === "error" ? "alert" : "status"}
                className={cn(
                  "mt-2 type-secondary font-bold",
                  profileFeedback.type === "error"
                    ? "text-danger"
                    : "text-success",
                )}
              >
                {profileFeedback.text}
              </p>
            )}

            <SmoothExpand open={showProfileForm}>
              <form
                onSubmit={handleProfileSubmit}
                className="mt-3 space-y-3 rounded-control border border-ink/12 bg-surface-app p-4"
              >
                <div>
                  <label className="block type-meta font-bold text-ink">
                    Nama lengkap
                  </label>
                  <input
                    type="text"
                    value={profileForm.fullName}
                    onChange={(e) =>
                      setProfileForm((f) => ({ ...f, fullName: e.target.value }))
                    }
                    className="hit-target mt-1 w-full rounded-control border border-ink/25 bg-surface-card px-3 type-body text-ink"
                  />
                </div>
                <div>
                  <label className="block type-meta font-bold text-ink">
                    Email
                  </label>
                  <input
                    type="email"
                    value={profileForm.email}
                    onChange={(e) =>
                      setProfileForm((f) => ({ ...f, email: e.target.value }))
                    }
                    className="hit-target mt-1 w-full rounded-control border border-ink/25 bg-surface-card px-3 type-body text-ink"
                  />
                </div>
                <div>
                  <label className="block type-meta font-bold text-ink">
                    Nomor telepon
                  </label>
                  <input
                    type="tel"
                    value={profileForm.phoneNumber}
                    onChange={(e) =>
                      setProfileForm((f) => ({
                        ...f,
                        phoneNumber: formatPhoneId(e.target.value),
                      }))
                    }
                    onPaste={(e) => {
                      e.preventDefault();
                      setProfileForm((f) => ({
                        ...f,
                        phoneNumber: formatPhoneId(
                          e.clipboardData.getData("text"),
                        ),
                      }));
                    }}
                    className="hit-target mt-1 w-full rounded-control border border-ink/25 bg-surface-card px-3 type-body tabular-nums text-ink"
                  />
                </div>
                <div>
                  <label className="block type-meta font-bold text-ink">
                    Alamat
                  </label>
                  <textarea
                    rows={2}
                    value={profileForm.address}
                    onChange={(e) =>
                      setProfileForm((f) => ({ ...f, address: e.target.value }))
                    }
                    className="mt-1 w-full rounded-control border border-ink/25 bg-surface-card p-2.5 type-body text-ink"
                  />
                </div>
                {profileFeedback && (
                  <p
                    role={profileFeedback.type === "error" ? "alert" : "status"}
                    className={cn(
                      "type-secondary font-bold",
                      profileFeedback.type === "error"
                        ? "text-danger"
                        : "text-success",
                    )}
                  >
                    {profileFeedback.text}
                  </p>
                )}
                <ConfirmPulseButton
                  type="submit"
                  pulseTone="primary"
                  disabled={isSavingProfile}
                  className="hit-target inline-flex w-full items-center justify-center gap-2 rounded-control bg-primary px-4 type-label text-cream hover:bg-primary-hover disabled:opacity-50"
                >
                  {isSavingProfile ? (
                    <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  ) : (
                    <Save aria-hidden="true" className="size-4" />
                  )}
                  <span>{isSavingProfile ? "Menyimpan…" : "Simpan profil"}</span>
                </ConfirmPulseButton>
              </form>
            </SmoothExpand>
          </div>

          {/* Ubah kata sandi (SRS AU-09) */}
          <div className="border-t border-ink/12 pt-4">
            <button
              type="button"
              aria-expanded={showPasswordForm}
              onClick={() => {
                setShowPasswordForm((prev) => !prev);
                setPasswordFeedback(null);
              }}
              className="hit-target flex w-full items-center justify-between rounded-control border border-ink/15 bg-surface-app px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
            >
              <span className="inline-flex items-center gap-2">
                <KeyRound aria-hidden="true" className="size-4 text-primary" />
                Ubah kata sandi
              </span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-4 text-muted transition-transform duration-200",
                  showPasswordForm && "rotate-180",
                )}
              />
            </button>

            <SmoothExpand open={showPasswordForm}>
              <form
                onSubmit={handlePasswordSubmit}
                className="mt-3 space-y-3 rounded-control border border-ink/12 bg-surface-app p-4"
              >
                <div>
                  <label
                    htmlFor={`${baseId}-cur-pwd`}
                    className="block type-meta font-bold text-ink"
                  >
                    Kata sandi saat ini
                  </label>
                  <div className="relative mt-1">
                    <Lock
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                    />
                    <input
                      id={`${baseId}-cur-pwd`}
                      type={showCurrentPwd ? "text" : "password"}
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(event) => setCurrentPassword(event.target.value)}
                      className="hit-target w-full rounded-control border border-ink/25 bg-surface-card pl-9 pr-11 type-body text-ink transition-colors duration-150 focus:border-primary"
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
                    className="block type-meta font-bold text-ink"
                  >
                    Kata sandi baru (minimal 8 karakter)
                  </label>
                  <div className="relative mt-1">
                    <Lock
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                    />
                    <input
                      id={`${baseId}-new-pwd`}
                      type={showNewPwd ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={8}
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      className="hit-target w-full rounded-control border border-ink/25 bg-surface-card pl-9 pr-11 type-body text-ink transition-colors duration-150 focus:border-primary"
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
                    className="block type-meta font-bold text-ink"
                  >
                    Ulangi kata sandi baru
                  </label>
                  <div className="relative mt-1">
                    <Lock
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                    />
                    <input
                      id={`${baseId}-cnf-pwd`}
                      type={showConfirmPwd ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={8}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      className="hit-target w-full rounded-control border border-ink/25 bg-surface-card pl-9 pr-11 type-body text-ink transition-colors duration-150 focus:border-primary"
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

                {passwordFeedback && (
                  <p
                    role={passwordFeedback.type === "error" ? "alert" : "status"}
                    className={cn(
                      "type-secondary font-bold",
                      passwordFeedback.type === "error"
                        ? "text-danger"
                        : "text-success",
                    )}
                  >
                    {passwordFeedback.text}
                  </p>
                )}

                <ConfirmPulseButton
                  type="submit"
                  pulseTone="secondary"
                  disabled={isSavingPassword}
                  aria-busy={isSavingPassword}
                  className="hit-target inline-flex w-full items-center justify-center gap-2 rounded-control bg-secondary px-4 type-label text-cream transition-colors duration-150 hover:bg-secondary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted"
                >
                  {isSavingPassword ? (
                    <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  ) : (
                    <KeyRound aria-hidden="true" className="size-4" />
                  )}
                  <span>
                    {isSavingPassword ? "Menyimpan…" : "Simpan kata sandi"}
                  </span>
                </ConfirmPulseButton>
              </form>
            </SmoothExpand>
          </div>

          {/* Logout */}
          <div className="border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setShowLogoutConfirm(true)}
              className="hit-target inline-flex w-full items-center justify-center gap-2 rounded-control border-2 border-danger px-4 type-label text-danger transition-colors duration-150 hover:bg-danger hover:text-cream"
            >
              <LogOut aria-hidden="true" className="size-4" />
              Keluar dari akun
            </button>
          </div>
        </div>
      </dialog>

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
        className="dialog-stage m-auto w-[calc(100%-2rem)] max-w-sm rounded-panel border border-ink/15 bg-surface-card p-5 text-ink shadow-xl"
      >
        <h2 id={`${baseId}-logout-title`} className="type-heading">
          Keluar dari akun SPG?
        </h2>
        <p className="mt-2 type-secondary text-muted">
          Anda perlu masuk kembali untuk mencatat transaksi dan mengonfirmasi
          stok booth.
        </p>

        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={() => setShowLogoutConfirm(false)}
            className="hit-target rounded-control border border-ink/20 bg-surface-app px-4 type-label text-ink transition-colors duration-150 hover:bg-surface-subtle"
          >
            Batal
          </button>
          <ConfirmPulseButton
            type="button"
            pulseTone="danger"
            onClick={handleConfirmLogout}
            className="hit-target rounded-control bg-danger px-4 type-label text-cream transition-colors duration-150 hover:opacity-90"
          >
            Ya, keluar
          </ConfirmPulseButton>
        </div>
      </dialog>
    </>
  );
}
