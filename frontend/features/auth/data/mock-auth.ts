import type { AuthUserSession, MockAuthAccount } from "../types";

export const MOCK_AUTH_ACCOUNTS: MockAuthAccount[] = [
  {
    id: "a1b2c3d4-0001-4000-8000-000000000001",
    fullName: "Caitlin Putri",
    username: "caitlin.spg",
    email: "caitlin@akbakery.id",
    password: "password123",
    role: "SPG",
    mustChangePassword: false,
    isActive: true,
    label: "SPG (Event Aktif)",
  },
  {
    id: "b2c3d4e5-0002-4000-8000-000000000002",
    fullName: "Nadia Kartika",
    username: "nadia.admin",
    email: "nadia.admin@akbakery.id",
    password: "password123",
    role: "ADMIN",
    mustChangePassword: false,
    isActive: true,
    label: "Admin (Visibilitas)",
  },
  {
    id: "c3d4e5f6-0003-4000-8000-000000000003",
    fullName: "Rina Adiskirani",
    username: "owner.ak",
    email: "owner@akbakery.id",
    password: "password123",
    role: "SUPERADMIN",
    mustChangePassword: false,
    isActive: true,
    label: "Owner (Superadmin)",
  },
  {
    id: "d4e5f6a7-0004-4000-8000-000000000004",
    fullName: "Liza Rahmawati",
    username: "liza.spg",
    email: "liza.spg@akbakery.id",
    password: "password123",
    role: "SPG",
    mustChangePassword: true,
    isActive: true,
    label: "SPG Baru (Wajib Ganti Sandi)",
  },
];

export type MockLoginResult =
  | { ok: true; user: AuthUserSession }
  | { ok: false; message: string };

/**
 * Simulasi login case-insensitive (username atau email) sesuai DB v1.2 §1.
 * Pesan kegagalan disengaja netral agar tidak membocorkan status akun/email.
 */
export async function mockAuthenticate(
  identifier: string,
  password: string,
): Promise<MockLoginResult> {
  await new Promise((resolve) => setTimeout(resolve, 300));

  const normalized = identifier.trim().toLowerCase();
  const matched = MOCK_AUTH_ACCOUNTS.find(
    (acc) =>
      acc.username.toLowerCase() === normalized ||
      acc.email.toLowerCase() === normalized,
  );

  if (!matched || matched.password !== password) {
    return {
      ok: false,
      message:
        "Username/email atau kata sandi tidak sesuai. Periksa kembali lalu coba lagi.",
    };
  }

  if (!matched.isActive) {
    return {
      ok: false,
      message:
        "Akun Anda sedang nonaktif. Hubungi Owner AK Bakery untuk bantuan akses.",
    };
  }

  return {
    ok: true,
    user: {
      id: matched.id,
      fullName: matched.fullName,
      username: matched.username,
      email: matched.email,
      role: matched.role,
      mustChangePassword: matched.mustChangePassword,
    },
  };
}

export async function mockRequestPasswordReset(
  email: string,
): Promise<{ ok: boolean; message: string }> {
  await new Promise((resolve) => setTimeout(resolve, 300));
  const trimmed = email.trim();
  if (!trimmed || !trimmed.includes("@")) {
    return {
      ok: false,
      message: "Masukkan alamat email yang valid.",
    };
  }

  // Jawaban selalu netral agar tidak membocorkan apakah email terdaftar
  return {
    ok: true,
    message:
      "Jika email tersebut terdaftar di sistem AK Bakery, tautan atur ulang kata sandi telah dikirim. Tautan berlaku 30 menit dan hanya dapat digunakan satu kali.",
  };
}

export async function mockCompletePasswordReset(
  token: string,
  newPassword: string,
): Promise<{ ok: boolean; message: string }> {
  await new Promise((resolve) => setTimeout(resolve, 300));

  if (!token || token === "expired") {
    return {
      ok: false,
      message:
        "Tautan atur ulang kata sandi tidak valid atau sudah kedaluwarsa. Minta tautan baru untuk melanjutkan.",
    };
  }

  if (newPassword.length < 8) {
    return {
      ok: false,
      message: "Kata sandi baru minimal 8 karakter.",
    };
  }

  return {
    ok: true,
    message:
      "Kata sandi berhasil diperbarui. Seluruh sesi di perangkat lain telah dikeluarkan demi keamanan.",
  };
}
