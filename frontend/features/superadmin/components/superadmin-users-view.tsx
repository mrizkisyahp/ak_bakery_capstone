"use client";

import {
  KeyRound,
  Pencil,
  Plus,
  Power,
  ShieldCheck,
  UserCheck,
  Users,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import type { AuthRole } from "@/features/auth/types";
import { cn } from "@/lib/cn";
import { useSuperadminStore } from "../context/superadmin-store";
import { formatPhoneId } from "../lib/input-formatters";
import {
  validateEmail,
  validateIndonesianPhone,
  validateRequiredText,
  validateUsername,
} from "../lib/validators";
import type { ActionFeedback, SuperadminUser } from "../types";
import {
  ConfirmActionDialog,
  FormModalDialog,
  SuperadminFeedbackBanner,
  type ConfirmActionConfig,
} from "./confirm-dialog";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";

const ROLE_LABELS: Record<AuthRole, string> = {
  SUPERADMIN: "Owner (Superadmin)",
  ADMIN: "Admin Konten",
  SPG: "SPG Event",
};

export function SuperadminUsersView() {
  const { users, createUser, updateUser, toggleUserActive, resetUserPassword } =
    useSuperadminStore();

  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<SuperadminUser | null>(null);
  const [form, setForm] = useState({
    fullName: "",
    username: "",
    email: "",
    phoneNumber: "",
    address: "",
    role: "SPG" as AuthRole,
    tempPassword: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmActionConfig | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (roleFilter !== "all" && u.role !== roleFilter) return false;
      if (statusFilter === "active" && !u.isActive) return false;
      if (statusFilter === "inactive" && u.isActive) return false;
      return true;
    });
  }, [users, roleFilter, statusFilter]);

  function openCreate() {
    setEditingUser(null);
    setForm({
      fullName: "",
      username: "",
      email: "",
      phoneNumber: "",
      address: "",
      role: "SPG",
      tempPassword: "",
    });
    setErrors({});
    setModalOpen(true);
  }

  function openEdit(user: SuperadminUser) {
    setEditingUser(user);
    setForm({
      fullName: user.fullName,
      username: user.username,
      email: user.email,
      phoneNumber: formatPhoneId(user.phoneNumber),
      address: user.address,
      role: user.role,
      tempPassword: "",
    });
    setErrors({});
    setModalOpen(true);
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const errs: Record<string, string> = {};

    const nameErr = validateRequiredText(form.fullName, "Nama lengkap", 2, 100);
    if (nameErr) errs.fullName = nameErr;

    if (!editingUser) {
      const userErr = validateUsername(
        form.username,
        users.map((u) => u.username),
      );
      if (userErr) errs.username = userErr;

      if (form.tempPassword.trim().length < 8) {
        errs.tempPassword = "Kata sandi sementara minimal 8 karakter.";
      }
    }

    const emailErr = validateEmail(
      form.email,
      users.filter((u) => u.id !== editingUser?.id).map((u) => u.email),
    );
    if (emailErr) errs.email = emailErr;

    const phoneErr = validateIndonesianPhone(form.phoneNumber);
    if (phoneErr) errs.phoneNumber = phoneErr;

    const addrErr = validateRequiredText(form.address, "Alamat", 5, 220);
    if (addrErr) errs.address = addrErr;

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    setModalOpen(false);
    if (editingUser) {
      const payload = {
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        phoneNumber: form.phoneNumber.trim(),
        address: form.address.trim(),
        role: form.role,
      };
      setConfirmConfig({
        title: `Simpan perubahan akun "${payload.fullName}"?`,
        description:
          "Perubahan peran akan langsung mengubah menu dan hak akses akun pada login berikutnya.",
        confirmLabel: "Simpan Perubahan",
        onBack: () => setModalOpen(true),
        changes: [
          {
            field: "Nama lengkap",
            before: editingUser.fullName,
            after: payload.fullName,
          },
          {
            field: "Peran",
            before: ROLE_LABELS[editingUser.role],
            after: ROLE_LABELS[payload.role],
          },
          { field: "Email", before: editingUser.email, after: payload.email },
        ],
        onConfirm: async () => setFeedback(await updateUser(editingUser.id, payload)),
      });
    } else {
      const payload = {
        fullName: form.fullName.trim(),
        username: form.username.trim().toLowerCase(),
        email: form.email.trim().toLowerCase(),
        phoneNumber: form.phoneNumber.trim(),
        address: form.address.trim(),
        role: form.role,
        temporaryPassword: form.tempPassword.trim(),
      };
      setConfirmConfig({
        title: `Buat akun baru untuk "${payload.fullName}"?`,
        description:
          "Akun baru akan dibuat dengan status wajib ganti kata sandi saat login pertama.",
        confirmLabel: "Tambah Akun",
        onBack: () => setModalOpen(true),
        changes: [
          { field: "Nama lengkap", before: null, after: payload.fullName },
          { field: "Username", before: null, after: payload.username },
          { field: "Peran", before: null, after: ROLE_LABELS[payload.role] },
        ],
        onConfirm: async () => setFeedback(await createUser(payload)),
      });
    }
  }

  const columns: DataTableColumn<SuperadminUser>[] = [
    {
      id: "fullName",
      header: "Pengguna",
      initialWidth: 250,
      minWidth: 200,
      sortValue: (u) => u.fullName,
      cell: (u) => (
        <div>
          <p className="font-bold text-ink">{u.fullName}</p>
          <p className="type-meta text-muted">
            @{u.username} · {u.email}
          </p>
          <p className="type-meta text-muted">{u.phoneNumber}</p>
        </div>
      ),
    },
    {
      id: "role",
      header: "Peran",
      initialWidth: 160,
      sortValue: (u) => u.role,
      cell: (u) => (
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 type-meta font-bold",
            u.role === "SUPERADMIN"
              ? "bg-primary text-cream"
              : u.role === "ADMIN"
                ? "bg-secondary text-cream"
                : "bg-surface-subtle text-ink",
          )}
        >
          {u.role === "SUPERADMIN" && (
            <ShieldCheck aria-hidden="true" className="size-3.5" />
          )}
          {ROLE_LABELS[u.role]}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status Akun",
      initialWidth: 165,
      sortValue: (u) => (u.isActive ? "1" : "0"),
      cell: (u) => (
        <div className="flex flex-col items-start gap-1">
          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 type-meta font-bold",
              u.isActive
                ? "bg-surface-subtle text-success"
                : "border border-danger/40 bg-surface-card text-danger",
            )}
          >
            {u.isActive ? "Aktif" : "Nonaktif"}
          </span>
          {u.mustChangePassword && u.isActive && (
            <span className="rounded-full bg-surface-warm px-2 py-0.5 type-meta font-bold text-ink">
              Wajib ganti sandi
            </span>
          )}
        </div>
      ),
    },
    {
      id: "lastActive",
      header: "Aktivitas Terakhir",
      initialWidth: 145,
      sortValue: (u) => u.lastActiveAt ?? "",
      cell: (u) => {
        if (!u.lastActiveAt) {
          return <span className="type-meta text-muted">Belum pernah masuk</span>;
        }
        const parsed = new Date(u.lastActiveAt);
        if (Number.isNaN(parsed.getTime())) {
          return <span className="type-meta text-muted">Belum pernah masuk</span>;
        }
        const datePart = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Jakarta",
        }).format(parsed);
        const timePart = new Intl.DateTimeFormat("id-ID", {
          timeZone: "Asia/Jakarta",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })
          .format(parsed)
          .replace(".", ":");
        return (
          <span className="type-meta tabular-nums text-muted">
            {datePart} {timePart} WIB
          </span>
        );
      },
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 185,
      cell: (u) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <Tooltip label="Ubah profil & peran">
            <button
              type="button"
              onClick={() => openEdit(u)}
              aria-label={`Ubah akun ${u.fullName}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <Pencil aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label="Kirim tautan reset kata sandi">
            <button
              type="button"
              onClick={() =>
                setConfirmConfig({
                  title: `Kirim reset kata sandi untuk "${u.fullName}"?`,
                  description: `Tautan reset kata sandi akan dikirim ke email ${u.email}. Tautan reset sebelumnya (jika ada) akan otomatis dibatalkan.`,
                  confirmLabel: "Kirim Tautan Reset",
                  changes: [
                    {
                      field: "Email tujuan",
                      before: null,
                      after: u.email,
                    },
                    {
                      field: "Tindakan",
                      before: "Kata sandi saat ini",
                      after: "Kirim email tautan reset (via Brevo)",
                    },
                  ],
                  onConfirm: async () =>
                    setFeedback(await resetUserPassword(u.id)),
                })
              }
              aria-label={`Reset kata sandi ${u.fullName}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <KeyRound aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label={u.isActive ? "Nonaktifkan akun" : "Aktifkan akun"}>
            <button
              type="button"
              onClick={() =>
                setConfirmConfig({
                  title: `${u.isActive ? "Nonaktifkan" : "Aktifkan"} akun "${u.fullName}"?`,
                  description: u.isActive
                    ? "Pengguna tidak akan dapat masuk ke portal internal hingga diaktifkan kembali."
                    : "Pengguna dapat kembali masuk menggunakan kredensialnya.",
                  confirmLabel: u.isActive ? "Nonaktifkan" : "Aktifkan",
                  tone: u.isActive ? "danger" : "primary",
                  changes: [
                    {
                      field: "Status akun",
                      before: u.isActive ? "Aktif" : "Nonaktif",
                      after: u.isActive ? "Nonaktif" : "Aktif",
                    },
                  ],
                  onConfirm: async () =>
                    setFeedback(await toggleUserActive(u.id)),
                })
              }
              aria-label={`${u.isActive ? "Nonaktifkan" : "Aktifkan"} ${u.fullName}`}
              className={cn(
                "hit-target grid place-items-center rounded-control border transition-colors duration-150",
                u.isActive
                  ? "border-danger/40 bg-surface-card text-danger hover:bg-danger hover:text-cream"
                  : "border-success/50 bg-surface-card text-success hover:bg-success hover:text-cream",
              )}
            >
              <Power aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="type-heading text-ink">Kelola Pengguna</h1>
          <p className="mt-1 type-secondary text-muted">
            Buat akun Owner, Admin Konten, dan SPG Event serta kelola status
            aktif dan reset kata sandi.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
        >
          <Plus aria-hidden="true" className="size-4" />
          Tambah Akun
        </button>
      </div>

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      <div className="grid grid-cols-3 gap-2 md:gap-4">
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Users aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span>Total Akun</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {users.length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Akun
            </span>
          </p>
        </div>
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <UserCheck
              aria-hidden="true"
              className="size-4 shrink-0 text-success"
            />
            <span>Akun Aktif</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-success md:text-2xl">
            {users.filter((u) => u.isActive).length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Akun
            </span>
          </p>
        </div>
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <ShieldCheck
              aria-hidden="true"
              className="size-4 shrink-0 text-secondary"
            />
            <span>SPG Aktif</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-primary md:text-2xl">
            {users.filter((u) => u.role === "SPG" && u.isActive).length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              SPG
            </span>
          </p>
        </div>
      </div>

      <SuperadminDataTable
        rows={filteredUsers}
        getRowId={(u) => u.id}
        columns={columns}
        caption="Daftar akun pengguna internal AK Bakery"
        searchPlaceholder="Cari nama, username, atau email…"
        searchFilter={(u, q) =>
          u.fullName.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q)
        }
        hasActiveExternalFilters={
          roleFilter !== "all" || statusFilter !== "all"
        }
        onResetExternalFilters={() => {
          setRoleFilter("all");
          setStatusFilter("all");
        }}
        rowHighlight={(u) => (!u.isActive ? "danger" : "default")}
        filterControls={
          <>
            <select
              aria-label="Filter peran pengguna"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
            >
              <option value="all">Semua peran</option>
              <option value="SUPERADMIN">Owner (Superadmin)</option>
              <option value="ADMIN">Admin Konten</option>
              <option value="SPG">SPG Event</option>
            </select>
            <select
              aria-label="Filter status aktif akun"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
            >
              <option value="all">Semua status</option>
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
            </select>
          </>
        }
      />

      <FormModalDialog
        open={modalOpen}
        title={editingUser ? "Ubah Akun Pengguna" : "Tambah Akun"}
        subtitle={
          editingUser
            ? `Username: @${editingUser.username} (tidak dapat diubah)`
            : "Akun baru otomatis diwajibkan mengganti kata sandi saat login pertama."
        }
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Nama lengkap <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                value={form.fullName}
                onChange={(e) => {
                  setForm((f) => ({ ...f, fullName: e.target.value }));
                  setErrors((err) => ({ ...err, fullName: "" }));
                }}
                placeholder="Contoh: Sari Rahma"
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                  errors.fullName ? "border-danger" : "border-ink/50",
                )}
              />
              {errors.fullName && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {errors.fullName}
                </p>
              )}
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Peran <span className="text-danger">*</span>
              </label>
              <select
                value={form.role}
                onChange={(e) =>
                  setForm((f) => ({ ...f, role: e.target.value as AuthRole }))
                }
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              >
                <option value="SPG">SPG Event</option>
                <option value="ADMIN">Admin Konten</option>
                <option value="SUPERADMIN">Owner (Superadmin)</option>
              </select>
            </div>
          </div>

          {!editingUser && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="block type-secondary font-bold text-ink">
                  Username <span className="text-danger">*</span>
                </label>
                <input
                  type="text"
                  autoCapitalize="none"
                  value={form.username}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, username: e.target.value }));
                    setErrors((err) => ({ ...err, username: "" }));
                  }}
                  placeholder="sari.spg"
                  className={cn(
                    "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                    errors.username ? "border-danger" : "border-ink/50",
                  )}
                />
                {errors.username && (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {errors.username}
                  </p>
                )}
              </div>

              <div>
                <label className="block type-secondary font-bold text-ink">
                  Kata sandi sementara <span className="text-danger">*</span>
                </label>
                <input
                  type="text"
                  value={form.tempPassword}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, tempPassword: e.target.value }));
                    setErrors((err) => ({ ...err, tempPassword: "" }));
                  }}
                  placeholder="Minimal 8 karakter"
                  className={cn(
                    "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                    errors.tempPassword ? "border-danger" : "border-ink/50",
                  )}
                />
                {errors.tempPassword && (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {errors.tempPassword}
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Email <span className="text-danger">*</span>
              </label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => {
                  setForm((f) => ({ ...f, email: e.target.value }));
                  setErrors((err) => ({ ...err, email: "" }));
                }}
                placeholder="sari.spg@akbakery.id"
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                  errors.email ? "border-danger" : "border-ink/50",
                )}
              />
              {errors.email && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {errors.email}
                </p>
              )}
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Nomor telepon <span className="text-danger">*</span>
              </label>
              <input
                type="tel"
                inputMode="tel"
                value={form.phoneNumber}
                onChange={(e) => {
                  setForm((f) => ({
                    ...f,
                    phoneNumber: formatPhoneId(e.target.value),
                  }));
                  setErrors((err) => ({ ...err, phoneNumber: "" }));
                }}
                onPaste={(e) => {
                  e.preventDefault();
                  const pasted = e.clipboardData.getData("text");
                  setForm((f) => ({
                    ...f,
                    phoneNumber: formatPhoneId(pasted),
                  }));
                  setErrors((err) => ({ ...err, phoneNumber: "" }));
                }}
                placeholder="0899-7935-662"
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                  errors.phoneNumber ? "border-danger" : "border-ink/50",
                )}
              />
              {errors.phoneNumber && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {errors.phoneNumber}
                </p>
              )}
            </div>
          </div>

          <div>
            <label className="block type-secondary font-bold text-ink">
              Alamat domisili <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => {
                setForm((f) => ({ ...f, address: e.target.value }));
                setErrors((err) => ({ ...err, address: "" }));
              }}
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                errors.address ? "border-danger" : "border-ink/50",
              )}
            />
            {errors.address && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {errors.address}
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              {editingUser ? "Simpan Perubahan" : "Tambah Akun"}
            </button>
          </div>
        </form>
      </FormModalDialog>

      <ConfirmActionDialog
        config={confirmConfig}
        onClose={() => setConfirmConfig(null)}
      />
    </div>
  );
}
