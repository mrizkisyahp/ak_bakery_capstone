"use client";

import {
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Save,
  ShieldCheck,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type FormEvent } from "react";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { IconCrossfade } from "@/components/ui/icon-crossfade";
import { siteConfig } from "@/config/site";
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
import { env } from "@/lib/env";
import {
  fetchSuperadminWhatsAppSetting,
  putSuperadminWhatsAppSetting,
  type SuperadminWhatsAppSetting,
} from "../api";
import { useSuperadminStore } from "../context/superadmin-store";
import {
  formatPhoneId,
  formatWhatsAppDisplay,
  normalizeWhatsAppDigits,
} from "../lib/input-formatters";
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

const WA_MOCK_STORAGE_KEY = "ak_bakery_mock_wa_setting_v1";
const WA_NUMBER_REGEX = /^62[0-9]{8,14}$/;
const DEFAULT_WA_SETTING: SuperadminWhatsAppSetting = {
  whatsappNumber: siteConfig.whatsappNumber,
  displayPhone: siteConfig.phoneDisplay,
  defaultMessageTemplate:
    "Halo AK Bakery, saya ingin menanyakan produk dan pemesanan.",
  isEnabled: true,
};

function readMockWaSetting(): SuperadminWhatsAppSetting {
  if (typeof window === "undefined") return DEFAULT_WA_SETTING;
  try {
    const raw = window.localStorage.getItem(WA_MOCK_STORAGE_KEY);
    if (!raw) return DEFAULT_WA_SETTING;
    const parsed = JSON.parse(raw) as Partial<SuperadminWhatsAppSetting>;
    if (!parsed.whatsappNumber) return DEFAULT_WA_SETTING;
    return {
      whatsappNumber: parsed.whatsappNumber,
      displayPhone:
        parsed.displayPhone ?? formatWhatsAppDisplay(parsed.whatsappNumber),
      defaultMessageTemplate:
        parsed.defaultMessageTemplate ||
        DEFAULT_WA_SETTING.defaultMessageTemplate,
      isEnabled: parsed.isEnabled ?? true,
      version: parsed.version,
    };
  } catch {
    return DEFAULT_WA_SETTING;
  }
}

export function SuperadminSettingsView() {
  const router = useRouter();
  const baseId = useId();
  const { profile } = useSuperadminStore();
  const authSession = useAuthSession();
  const updateAuthSession = useAuthSessionUpdater();

  // Pengaturan Nomor WhatsApp Website (GET/PUT /website-settings/whatsapp_order)
  const [waSetting, setWaSetting] = useState<SuperadminWhatsAppSetting>(() =>
    env.dataSource === "mock" ? readMockWaSetting() : DEFAULT_WA_SETTING,
  );
  const [waLoading, setWaLoading] = useState(env.dataSource === "api");
  const [editingWa, setEditingWa] = useState(false);
  const [waForm, setWaForm] = useState({
    phoneInput: formatWhatsAppDisplay(DEFAULT_WA_SETTING.whatsappNumber),
    defaultMessageTemplate: DEFAULT_WA_SETTING.defaultMessageTemplate,
    isEnabled: DEFAULT_WA_SETTING.isEnabled,
  });
  const [waErrors, setWaErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (env.dataSource !== "api") return;
    let cancelled = false;
    void fetchSuperadminWhatsAppSetting()
      .then((remote) => {
        if (cancelled) return;
        if (remote) {
          setWaSetting(remote);
        }
      })
      .catch(() => {
        // Fallback ke default siteConfig jika belum pernah dikonfigurasi
      })
      .finally(() => {
        if (!cancelled) setWaLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function startEditWa() {
    setWaForm({
      phoneInput:
        waSetting.displayPhone ||
        formatWhatsAppDisplay(waSetting.whatsappNumber),
      defaultMessageTemplate: waSetting.defaultMessageTemplate,
      isEnabled: waSetting.isEnabled,
    });
    setWaErrors({});
    setEditingWa(true);

    if (env.dataSource === "api") {
      void fetchSuperadminWhatsAppSetting()
        .then((latest) => {
          if (!latest) return;
          setWaSetting(latest);
          setWaForm({
            phoneInput:
              latest.displayPhone ||
              formatWhatsAppDisplay(latest.whatsappNumber),
            defaultMessageTemplate: latest.defaultMessageTemplate,
            isEnabled: latest.isEnabled,
          });
        })
        .catch(() => {
          // Pertahankan nilai state terakhir bila sinkronisasi latar gagal
        });
    }
  }

  function validateWaPhoneInput(raw: string): string | null {
    const normalized = normalizeWhatsAppDigits(raw);
    if (!normalized) return "Nomor WhatsApp wajib diisi.";
    if (!WA_NUMBER_REGEX.test(normalized)) {
      return "Nomor WhatsApp harus diawali 62 atau 08 dengan 10–16 digit angka (contoh: +62-899-7935-662).";
    }
    return null;
  }

  function handleWaSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errs: Record<string, string> = {};
    const phoneErr = validateWaPhoneInput(waForm.phoneInput);
    if (phoneErr) errs.phoneInput = phoneErr;
    const templateErr = validateRequiredText(
      waForm.defaultMessageTemplate,
      "Template pesan awal",
      5,
      500,
    );
    if (templateErr) errs.defaultMessageTemplate = templateErr;

    if (Object.keys(errs).length > 0) {
      setWaErrors(errs);
      return;
    }

    const normalizedDigits = normalizeWhatsAppDigits(waForm.phoneInput);
    const displayPhone = formatWhatsAppDisplay(normalizedDigits);
    const trimmedTemplate = waForm.defaultMessageTemplate.trim();

    setConfirmConfig({
      title: "Simpan pengaturan WhatsApp Website?",
      description:
        "Nomor WhatsApp ini akan langsung digunakan pada footer Landing Page, pemesanan Snack Box, dan jalan pintas Chatbot.",
      confirmLabel: "Simpan WhatsApp",
      changes: [
        {
          field: "Nomor WhatsApp",
          before:
            waSetting.displayPhone ||
            formatWhatsAppDisplay(waSetting.whatsappNumber),
          after: displayPhone,
        },
        {
          field: "Tautan wa.me",
          before: `wa.me/${waSetting.whatsappNumber}`,
          after: `wa.me/${normalizedDigits}`,
        },
        {
          field: "Status tombol publik",
          before: waSetting.isEnabled ? "Aktif" : "Nonaktif",
          after: waForm.isEnabled ? "Aktif" : "Nonaktif",
        },
      ],
      onConfirm: async () => {
        if (env.dataSource === "mock") {
          const nextSetting: SuperadminWhatsAppSetting = {
            whatsappNumber: normalizedDigits,
            displayPhone,
            defaultMessageTemplate: trimmedTemplate,
            isEnabled: waForm.isEnabled,
            version: (waSetting.version ?? 0) + 1,
            updatedAt: new Date().toISOString(),
          };
          setWaSetting(nextSetting);
          try {
            window.localStorage.setItem(
              WA_MOCK_STORAGE_KEY,
              JSON.stringify(nextSetting),
            );
          } catch {
            // Abaikan bila storage tidak tersedia
          }
          setEditingWa(false);
          setFeedback({
            ok: true,
            message: `Nomor WhatsApp resmi diperbarui menjadi ${displayPhone} (mode simulasi lokal).`,
          });
          return;
        }

        try {
          const saved = await putSuperadminWhatsAppSetting({
            whatsappNumber: normalizedDigits,
            displayPhone,
            defaultMessageTemplate: trimmedTemplate,
            isEnabled: waForm.isEnabled,
            version: waSetting.version,
          });
          setWaSetting(saved);
          setEditingWa(false);
          setFeedback({
            ok: true,
            message: `Nomor WhatsApp resmi berhasil diperbarui menjadi ${saved.displayPhone ?? displayPhone}.`,
          });
        } catch (err) {
          setFeedback({
            ok: false,
            message:
              err instanceof Error
                ? err.message
                : "Gagal menyimpan pengaturan WhatsApp.",
          });
        }
      },
    });
  }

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

  const normalizedPreviewDigits = normalizeWhatsAppDigits(waForm.phoneInput);
  const previewIsValid = WA_NUMBER_REGEX.test(normalizedPreviewDigits);
  const previewDisplay = previewIsValid
    ? formatWhatsAppDisplay(normalizedPreviewDigits)
    : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="type-heading text-ink">Pengaturan Sistem &amp; Akun</h1>
        <p className="mt-1 type-secondary text-muted">
          Kelola nomor WhatsApp resmi website publik, informasi profil Owner,
          dan keamanan kata sandi.
        </p>
      </div>

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      {/* Kartu Pengaturan Nomor WhatsApp Website Publik */}
      <section
        aria-labelledby={`${baseId}-wa-heading`}
        className="rounded-panel border border-ink/15 bg-surface-card p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink/12 pb-4">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="grid size-10 shrink-0 place-items-center rounded-control bg-success/12 text-success"
            >
              <MessageCircle className="size-5" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id={`${baseId}-wa-heading`}
                  className="type-label text-ink"
                >
                  Kontak &amp; Pemesanan WhatsApp Website
                </h2>
                <span
                  className={cn(
                    "inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                    waSetting.isEnabled
                      ? "bg-success/15 text-success"
                      : "bg-surface-subtle text-muted",
                  )}
                >
                  {waSetting.isEnabled ? "Aktif di Publik" : "Nonaktif"}
                </span>
              </div>
              <p className="mt-0.5 type-meta text-muted">
                Digunakan untuk tombol Chat WhatsApp di footer, formulir
                pemesanan Snack Box, dan jalan pintas Chatbot AKIRA.
              </p>
            </div>
          </div>

          {!editingWa && !waLoading && (
            <button
              type="button"
              onClick={startEditWa}
              className="hit-target inline-flex items-center gap-1.5 rounded-control border border-primary/40 bg-surface-card px-3.5 type-secondary font-bold text-primary hover:bg-primary hover:text-cream"
            >
              <Pencil aria-hidden="true" className="size-4" />
              Ubah WhatsApp
            </button>
          )}
        </div>

        {waLoading ? (
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="h-14 animate-pulse rounded-control bg-surface-subtle" />
            <div className="h-14 animate-pulse rounded-control bg-surface-subtle" />
          </div>
        ) : editingWa ? (
          <form onSubmit={handleWaSubmit} noValidate className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label
                  htmlFor={`${baseId}-wa-phone`}
                  className="block type-secondary font-bold text-ink"
                >
                  Nomor WhatsApp resmi <span className="text-danger">*</span>
                </label>
                <input
                  id={`${baseId}-wa-phone`}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  aria-invalid={Boolean(waErrors.phoneInput)}
                  aria-describedby={`${baseId}-wa-phone-help${waErrors.phoneInput ? ` ${baseId}-wa-phone-err` : ""}`}
                  value={waForm.phoneInput}
                  onChange={(e) => {
                    setWaForm((f) => ({
                      ...f,
                      phoneInput: formatPhoneId(e.target.value),
                    }));
                    setWaErrors((err) => ({ ...err, phoneInput: "" }));
                  }}
                  onPaste={(e) => {
                    e.preventDefault();
                    const pasted = e.clipboardData.getData("text");
                    setWaForm((f) => ({
                      ...f,
                      phoneInput: formatPhoneId(pasted),
                    }));
                    setWaErrors((err) => ({ ...err, phoneInput: "" }));
                  }}
                  onBlur={() => {
                    const err = validateWaPhoneInput(waForm.phoneInput);
                    if (err) {
                      setWaErrors((prev) => ({ ...prev, phoneInput: err }));
                    }
                  }}
                  placeholder="+62-899-7935-662"
                  className={cn(
                    "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                    waErrors.phoneInput ? "border-danger" : "border-ink/40",
                  )}
                />
                <p
                  id={`${baseId}-wa-phone-help`}
                  className="mt-1 type-meta text-muted"
                >
                  Ketik atau tempel nomor berawalan <code>08</code> atau{" "}
                  <code>+62</code>; otomatis dinormalisasi ke tautan{" "}
                  <code>wa.me/62…</code>.
                </p>
                {waErrors.phoneInput && (
                  <p
                    id={`${baseId}-wa-phone-err`}
                    role="alert"
                    className="mt-1 type-meta text-danger"
                  >
                    {waErrors.phoneInput}
                  </p>
                )}
                {previewIsValid && previewDisplay && (
                  <p className="mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-control border border-success/30 bg-success/8 px-2.5 py-1 type-meta text-ink">
                    <span className="font-bold text-success">Pratinjau:</span>
                    <span className="tabular-nums font-bold">
                      {previewDisplay}
                    </span>
                    <span className="text-muted">·</span>
                    <code className="text-primary">
                      wa.me/{normalizedPreviewDigits}
                    </code>
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor={`${baseId}-wa-template`}
                  className="flex items-center justify-between type-secondary font-bold text-ink"
                >
                  <span>
                    Template pesan awal <span className="text-danger">*</span>
                  </span>
                  <span className="type-meta font-normal tabular-nums text-muted">
                    {waForm.defaultMessageTemplate.length}/500
                  </span>
                </label>
                <textarea
                  id={`${baseId}-wa-template`}
                  rows={3}
                  maxLength={500}
                  aria-invalid={Boolean(waErrors.defaultMessageTemplate)}
                  aria-describedby={`${baseId}-wa-tpl-help${waErrors.defaultMessageTemplate ? ` ${baseId}-wa-tpl-err` : ""}`}
                  value={waForm.defaultMessageTemplate}
                  onChange={(e) => {
                    setWaForm((f) => ({
                      ...f,
                      defaultMessageTemplate: e.target.value,
                    }));
                    setWaErrors((err) => ({
                      ...err,
                      defaultMessageTemplate: "",
                    }));
                  }}
                  placeholder="Halo AK Bakery, saya ingin menanyakan produk dan pemesanan."
                  className={cn(
                    "mt-1 w-full rounded-control border bg-surface-card p-3 type-secondary text-ink",
                    waErrors.defaultMessageTemplate
                      ? "border-danger"
                      : "border-ink/40",
                  )}
                />
                <p
                  id={`${baseId}-wa-tpl-help`}
                  className="mt-1 type-meta text-muted"
                >
                  Pesan otomatis saat pelanggan menekan tombol Chat WhatsApp
                  umum di halaman utama.
                </p>
                {waErrors.defaultMessageTemplate && (
                  <p
                    id={`${baseId}-wa-tpl-err`}
                    role="alert"
                    className="mt-1 type-meta text-danger"
                  >
                    {waErrors.defaultMessageTemplate}
                  </p>
                )}
              </div>
            </div>

            <label className="inline-flex items-center gap-2 rounded-control border border-ink/12 bg-surface-subtle px-3 py-2 type-secondary text-ink">
              <input
                type="checkbox"
                checked={waForm.isEnabled}
                onChange={(e) =>
                  setWaForm((f) => ({ ...f, isEnabled: e.target.checked }))
                }
                className="size-4 accent-primary"
              />
              Aktifkan tombol pemesanan &amp; kontak WhatsApp di website publik
            </label>

            <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-3">
              <button
                type="button"
                onClick={() => setEditingWa(false)}
                className="hit-target rounded-control border border-ink/35 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
              >
                Batal
              </button>
              <button
                type="submit"
                className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
              >
                <Save aria-hidden="true" className="size-4" />
                Simpan WhatsApp
              </button>
            </div>
          </form>
        ) : (
          <dl className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex items-start gap-2.5">
              <Phone
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-primary"
              />
              <div className="min-w-0">
                <dt className="type-meta font-bold text-muted">
                  Nomor WhatsApp Aktif
                </dt>
                <dd className="mt-0.5 flex flex-wrap items-center gap-2">
                  <span className="type-secondary font-bold tabular-nums text-ink">
                    {waSetting.displayPhone ||
                      formatWhatsAppDisplay(waSetting.whatsappNumber)}
                  </span>
                  <a
                    href={`https://wa.me/${waSetting.whatsappNumber}?text=${encodeURIComponent(waSetting.defaultMessageTemplate)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 type-meta font-bold text-primary underline-offset-4 hover:underline"
                  >
                    <span>Uji tautan</span>
                    <ExternalLink aria-hidden="true" className="size-3" />
                  </a>
                </dd>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <MessageCircle
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-primary"
              />
              <div className="min-w-0">
                <dt className="type-meta font-bold text-muted">
                  Template Pesan Awal
                </dt>
                <dd className="mt-0.5 type-secondary text-ink">
                  {waSetting.defaultMessageTemplate}
                </dd>
              </div>
            </div>
          </dl>
        )}
      </section>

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
