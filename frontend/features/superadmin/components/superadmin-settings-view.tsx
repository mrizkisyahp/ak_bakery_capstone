"use client";

import {
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Save,
  ShieldCheck,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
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
import { cn } from "@/lib/cn";
import { useSuperadminStore } from "../context/superadmin-store";
import { formatPhoneId } from "../lib/input-formatters";
import {
  validateEmail,
  validateIndonesianPhone,
  validateRequiredText,
} from "../lib/validators";
import type { ActionFeedback } from "../types";
import {
  ConfirmActionDialog,
  OwnerAvatarSvg,
  SuperadminFeedbackBanner,
  type ConfirmActionConfig,
} from "./confirm-dialog";

export function SuperadminSettingsView() {
  const router = useRouter();
  const baseId = useId();
  const { profile } = useSuperadminStore();
  const authSession = useAuthSession();
  const updateAuthSession = useAuthSessionUpdater();

  // Edit profil Owner sendiri (PATCH /users/me)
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

  const [currentPwd, setCurrentPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmActionConfig | null>(null);

  function startEditProfile() {
    setProfileForm({
      fullName: profile.fullName,
      email: profile.email,
      phoneNumber: formatPhoneId(profile.phoneNumber),
      address: profile.address,
    });
    setProfileErrors({});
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

  function handleProfileSubmit(event: FormEvent<HTMLFormElement>) {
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
    if (Object.keys(errs).length > 0) {
      setProfileErrors(errs);
      return;
    }

    const payload = {
      fullName: profileForm.fullName.trim(),
      email: profileForm.email.trim(),
      phoneNumber: profileForm.phoneNumber.trim(),
      address: profileForm.address.trim(),
      version: authSession?.version,
    };

    setConfirmConfig({
      title: "Simpan perubahan profil Owner?",
      description:
        "Perubahan nama, email, nomor telepon, atau alamat akan langsung memperbarui identitas akun Anda.",
      confirmLabel: "Simpan Profil",
      changes: [
        { field: "Nama lengkap", before: profile.fullName, after: payload.fullName },
        { field: "Email", before: profile.email, after: payload.email },
        {
          field: "Nomor telepon",
          before: profile.phoneNumber || "–",
          after: payload.phoneNumber || "–",
        },
        {
          field: "Alamat",
          before: profile.address || "–",
          after: payload.address || "–",
        },
      ],
      onConfirm: async () => {
        const res = await updateOwnProfile(
          payload,
          authSession ?? {
            id: profile.id,
            fullName: profile.fullName,
            username: profile.username,
            email: profile.email,
            phoneNumber: profile.phoneNumber,
            address: profile.address,
            role: "SUPERADMIN",
            isActive: true,
            mustChangePassword: false,
            version: 1,
          },
        );
        if (!res.ok) {
          setFeedback({ ok: false, message: res.message });
          return;
        }
        if (res.user) {
          updateAuthSession(res.user);
        }
        setEditingProfile(false);
        setFeedback({ ok: true, message: res.message });
      },
    });
  }

  function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!currentPwd) {
      setError("Masukkan kata sandi saat ini.");
      return;
    }
    if (newPwd.length < 8) {
      setError("Kata sandi baru minimal 8 karakter.");
      return;
    }
    if (newPwd === currentPwd) {
      setError("Kata sandi baru harus berbeda dari kata sandi saat ini.");
      return;
    }
    if (newPwd !== confirmPwd) {
      setError("Konfirmasi kata sandi baru tidak cocok.");
      return;
    }

    setConfirmConfig({
      title: "Simpan perubahan kata sandi Owner?",
      description:
        "Anda akan menggunakan kata sandi baru ini pada sesi login berikutnya.",
      confirmLabel: "Simpan Perubahan",
      changes: [
        { field: "Akun", before: profile.username, after: profile.username },
        {
          field: "Kata sandi",
          before: "Kata sandi lama",
          after: "Kata sandi baru",
        },
      ],
      onConfirm: async () => {
        const res = await changeAccountPassword(currentPwd, newPwd);
        if (!res.ok) {
          setError(res.message);
          return;
        }
        setCurrentPwd("");
        setNewPwd("");
        setConfirmPwd("");
        setFeedback({
          ok: true,
          message: res.message,
        });
      },
    });
  }

  function requestLogout() {
    setConfirmConfig({
      title: "Keluar dari Panel Owner?",
      description:
        "Anda akan diarahkan kembali ke halaman Login portal internal AK Bakery.",
      confirmLabel: "Keluar",
      tone: "danger",
      onConfirm: async () => {
        await logoutSession();
        router.replace("/login");
      },
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="type-heading text-ink">Pengaturan Akun Owner</h1>
        <p className="mt-1 type-secondary text-muted">
          Informasi profil akun Superadmin, penggantian kata sandi, dan keluar
          dari sesi.
        </p>
      </div>

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      {/* Kartu Profil Owner */}
      <section className="rounded-panel border border-ink/15 bg-surface-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-ink/12 pb-4">
          <div className="flex flex-wrap items-center gap-4">
            <OwnerAvatarSvg size="lg" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="type-heading text-ink">{profile.fullName}</h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 type-meta font-bold text-cream">
                  <ShieldCheck aria-hidden="true" className="size-3.5" />
                  Owner (SUPERADMIN)
                </span>
              </div>
              <p className="mt-0.5 type-secondary text-muted">
                @{profile.username} · {profile.email}
              </p>
            </div>
          </div>

          {!editingProfile && (
            <button
              type="button"
              onClick={startEditProfile}
              className="hit-target inline-flex items-center gap-1.5 rounded-control border border-primary/40 bg-surface-card px-3.5 type-secondary font-bold text-primary hover:bg-primary hover:text-cream"
            >
              <Pencil aria-hidden="true" className="size-4" />
              Ubah Profil
            </button>
          )}
        </div>

        {editingProfile ? (
          <form onSubmit={handleProfileSubmit} noValidate className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="block type-secondary font-bold text-ink">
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
                <label className="block type-secondary font-bold text-ink">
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
                <label className="block type-secondary font-bold text-ink">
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
                <label className="block type-secondary font-bold text-ink">
                  Alamat
                </label>
                <input
                  type="text"
                  value={profileForm.address}
                  onChange={(e) =>
                    setProfileForm((f) => ({ ...f, address: e.target.value }))
                  }
                  className="hit-target mt-1 w-full rounded-control border border-ink/40 bg-surface-card px-3 type-body text-ink"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-3">
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className="hit-target rounded-control border border-ink/35 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
              >
                Batal
              </button>
              <button
                type="submit"
                className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
              >
                <Save aria-hidden="true" className="size-4" />
                Simpan Profil
              </button>
            </div>
          </form>
        ) : (
          <dl className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="flex items-center gap-2.5">
              <Mail aria-hidden="true" className="size-4 shrink-0 text-primary" />
              <div className="min-w-0">
                <dt className="type-meta font-bold text-muted">Email</dt>
                <dd className="mt-0.5 break-all type-secondary font-bold text-ink">
                  {profile.email}
                </dd>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <Phone aria-hidden="true" className="size-4 shrink-0 text-primary" />
              <div className="min-w-0">
                <dt className="type-meta font-bold text-muted">Nomor telepon</dt>
                <dd className="mt-0.5 type-secondary font-bold tabular-nums text-ink">
                  {profile.phoneNumber || "–"}
                </dd>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <MapPin aria-hidden="true" className="size-4 shrink-0 text-primary" />
              <div className="min-w-0">
                <dt className="type-meta font-bold text-muted">Alamat</dt>
                <dd className="mt-0.5 type-secondary text-ink">
                  {profile.address || "–"}
                </dd>
              </div>
            </div>
          </dl>
        )}
      </section>

      {/* Form Ubah Kata Sandi */}
      <section className="rounded-panel border border-ink/15 bg-surface-card p-5">
        <h2 className="type-label text-ink">Ubah Kata Sandi</h2>
        <p className="mt-0.5 type-meta text-muted">
          Gunakan minimal 8 karakter untuk menjaga keamanan akun Owner.
        </p>

        <form
          onSubmit={handlePasswordSubmit}
          noValidate
          className="mt-4 max-w-md space-y-4"
        >
          {[
            {
              id: `${baseId}-cur`,
              label: "Kata sandi saat ini",
              val: currentPwd,
              setVal: setCurrentPwd,
              show: showCurrent,
              toggle: () => setShowCurrent((p) => !p),
              autoComplete: "current-password",
            },
            {
              id: `${baseId}-new`,
              label: "Kata sandi baru",
              val: newPwd,
              setVal: setNewPwd,
              show: showNew,
              toggle: () => setShowNew((p) => !p),
              autoComplete: "new-password",
            },
            {
              id: `${baseId}-cfm`,
              label: "Ulangi kata sandi baru",
              val: confirmPwd,
              setVal: setConfirmPwd,
              show: showConfirm,
              toggle: () => setShowConfirm((p) => !p),
              autoComplete: "new-password",
            },
          ].map((field) => (
            <div key={field.id}>
              <label
                htmlFor={field.id}
                className="block type-secondary font-bold text-ink"
              >
                {field.label}
              </label>
              <div className="relative mt-1">
                <Lock
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
                />
                <input
                  id={field.id}
                  type={field.show ? "text" : "password"}
                  autoComplete={field.autoComplete}
                  value={field.val}
                  onChange={(e) => {
                    field.setVal(e.target.value);
                    if (error) setError(null);
                  }}
                  className={cn(
                    "hit-target w-full rounded-control border border-ink/25 bg-surface-card pl-10 pr-12 type-body text-ink transition-colors duration-150 focus:border-primary",
                  )}
                />
                <button
                  type="button"
                  aria-pressed={field.show}
                  aria-label={
                    field.show
                      ? `Sembunyikan ${field.label.toLowerCase()}`
                      : `Tampilkan ${field.label.toLowerCase()}`
                  }
                  onClick={field.toggle}
                  className="hit-target absolute right-0 top-1/2 grid -translate-y-1/2 place-items-center rounded-control text-muted hover:text-ink"
                >
                  <IconCrossfade
                    active={field.show}
                    inactiveIcon={<Eye className="size-4" />}
                    activeIcon={<EyeOff className="size-4" />}
                  />
                </button>
              </div>
            </div>
          ))}

          <PasswordChecklist password={newPwd} confirmPassword={confirmPwd} />

          {error && (
            <p
              role="alert"
              className="rounded-control border border-danger bg-surface-card px-3 py-2 type-secondary font-bold text-danger"
            >
              {error}
            </p>
          )}

          <ConfirmPulseButton
            type="submit"
            pulseTone="primary"
            className="hit-target inline-flex items-center gap-2 rounded-control bg-primary px-4 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover"
          >
            <KeyRound aria-hidden="true" className="size-4" />
            <span>Simpan Perubahan</span>
          </ConfirmPulseButton>
        </form>
      </section>

      {/* Keluar dari Sesi */}
      <section className="rounded-panel border border-ink/15 bg-surface-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="type-label text-ink">Keluar dari Sesi</h2>
            <p className="mt-0.5 type-meta text-muted">
              Akhiri sesi Owner di perangkat ini dan kembali ke halaman Login.
            </p>
          </div>
          <button
            type="button"
            onClick={requestLogout}
            className="hit-target inline-flex items-center gap-2 rounded-control border border-danger/50 bg-surface-card px-4 type-secondary font-bold text-danger transition-colors duration-150 hover:bg-danger hover:text-cream"
          >
            <LogOut aria-hidden="true" className="size-4" />
            Keluar
          </button>
        </div>
      </section>

      <ConfirmActionDialog
        config={confirmConfig}
        onClose={() => setConfirmConfig(null)}
      />
    </div>
  );
}
