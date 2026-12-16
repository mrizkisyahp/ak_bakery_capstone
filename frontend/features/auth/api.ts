import { ApiError, apiClient, unwrapData } from "@/lib/api-client";
import { env } from "@/lib/env";
import {
  mockAuthenticate,
  mockCompletePasswordReset,
  mockRequestPasswordReset,
} from "./data/mock-auth";
import type { AuthRole, AuthUserSession } from "./types";

interface BackendUserSummary {
  id: string;
  full_name: string;
  username: string;
  email: string;
  phone_number?: string;
  address?: string;
  role: AuthRole;
  is_active: boolean;
  must_change_password: boolean;
  version: number;
}

interface BackendAuthUserResponse {
  user: BackendUserSummary;
}

function mapUserSummary(raw: BackendUserSummary): AuthUserSession {
  return {
    id: raw.id,
    fullName: raw.full_name,
    username: raw.username,
    email: raw.email,
    phoneNumber: raw.phone_number,
    address: raw.address,
    role: raw.role,
    isActive: raw.is_active,
    mustChangePassword: raw.must_change_password,
    version: raw.version,
  };
}

export type AuthLoginResult =
  | { ok: true; user: AuthUserSession }
  | { ok: false; message: string };

export interface AuthActionResult {
  ok: boolean;
  message: string;
  user?: AuthUserSession;
}

export async function loginWithPassword(
  identifier: string,
  password: string,
): Promise<AuthLoginResult> {
  if (env.dataSource === "mock") {
    return mockAuthenticate(identifier, password);
  }

  try {
    const { data } = await apiClient.post<BackendAuthUserResponse>(
      "/auth/login",
      {
        identifier: identifier.trim(),
        password,
      },
    );
    const unwrapped = unwrapData<BackendAuthUserResponse>(data);
    return { ok: true, user: mapUserSummary(unwrapped.user) };
  } catch (error) {
    const message =
      error instanceof ApiError
        ? error.message
        : "Gagal masuk. Periksa koneksi Anda dan coba lagi.";
    return { ok: false, message };
  }
}

/**
 * Mengambil sesi pengguna aktif via cookie HttpOnly (`GET /api/v1/auth/me`).
 * Mengembalikan `null` jika tidak terautentikasi (`401`).
 */
export async function fetchCurrentUser(): Promise<AuthUserSession | null> {
  if (env.dataSource === "mock") {
    return null;
  }

  try {
    const { data } =
      await apiClient.get<BackendAuthUserResponse>("/auth/me");
    const unwrapped = unwrapData<BackendAuthUserResponse>(data);
    return unwrapped.user ? mapUserSummary(unwrapped.user) : null;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return null;
    }
    throw error;
  }
}

export interface UpdateOwnProfileInput {
  fullName: string;
  email: string;
  phoneNumber: string;
  address: string;
  version?: number;
}

/**
 * Mengambil profil lengkap pengguna yang sedang login (`GET /api/v1/users/me`).
 */
export async function fetchOwnProfile(): Promise<AuthUserSession | null> {
  if (env.dataSource === "mock") {
    return null;
  }
  const { data } = await apiClient.get<BackendAuthUserResponse>("/users/me");
  const unwrapped = unwrapData<BackendAuthUserResponse>(data);
  return unwrapped.user ? mapUserSummary(unwrapped.user) : null;
}

/**
 * Memperbarui profil akun sendiri (`PATCH /api/v1/users/me`).
 */
export async function updateOwnProfile(
  input: UpdateOwnProfileInput,
  fallbackUser?: AuthUserSession | null,
): Promise<AuthActionResult> {
  if (env.dataSource === "mock") {
    await new Promise((resolve) => setTimeout(resolve, 200));
    const updated: AuthUserSession = {
      id: fallbackUser?.id ?? "mock-self",
      username: fallbackUser?.username ?? "user",
      role: fallbackUser?.role ?? "ADMIN",
      isActive: true,
      mustChangePassword: false,
      version: (fallbackUser?.version ?? 1) + 1,
      fullName: input.fullName.trim(),
      email: input.email.trim(),
      phoneNumber: input.phoneNumber.trim(),
      address: input.address.trim(),
    };
    return {
      ok: true,
      message: "Profil akun Anda berhasil diperbarui.",
      user: updated,
    };
  }

  try {
    const { data } = await apiClient.patch<BackendAuthUserResponse>(
      "/users/me",
      {
        full_name: input.fullName.trim(),
        email: input.email.trim(),
        phone_number: input.phoneNumber.trim(),
        address: input.address.trim(),
        ...(input.version !== undefined ? { version: input.version } : {}),
      },
    );
    const unwrapped = unwrapData<BackendAuthUserResponse>(data);
    return {
      ok: true,
      message: "Profil akun Anda berhasil diperbarui.",
      user: unwrapped.user ? mapUserSummary(unwrapped.user) : undefined,
    };
  } catch (error) {
    const message =
      error instanceof ApiError
        ? error.message
        : "Gagal memperbarui profil. Periksa koneksi Anda dan coba lagi.";
    return { ok: false, message };
  }
}

export async function changeAccountPassword(
  currentPassword: string,
  newPassword: string,
): Promise<AuthActionResult> {
  if (env.dataSource === "mock") {
    await new Promise((resolve) => setTimeout(resolve, 250));
    return {
      ok: true,
      message: "Kata sandi berhasil diperbarui.",
    };
  }

  try {
    const { data } = await apiClient.post<BackendAuthUserResponse>(
      "/auth/change-password",
      {
        current_password: currentPassword,
        new_password: newPassword,
      },
    );
    const unwrapped = unwrapData<BackendAuthUserResponse>(data);
    return {
      ok: true,
      message: "Kata sandi berhasil diperbarui dan sesi telah dirotasi.",
      user: unwrapped.user ? mapUserSummary(unwrapped.user) : undefined,
    };
  } catch (error) {
    const message =
      error instanceof ApiError
        ? error.message
        : "Gagal memperbarui kata sandi. Coba beberapa saat lagi.";
    return { ok: false, message };
  }
}

export async function logoutSession(): Promise<void> {
  if (env.dataSource === "mock") return;
  try {
    await apiClient.post("/auth/logout");
  } catch (error) {
    // Jika sesi sudah kedaluwarsa (401), tetap lanjutkan keluar di sisi FE
    if (error instanceof ApiError && error.status === 401) {
      return;
    }
  }
}

export async function requestPasswordReset(
  email: string,
): Promise<{ ok: boolean; message: string }> {
  if (env.dataSource === "mock") {
    return mockRequestPasswordReset(email);
  }

  try {
    const { data } = await apiClient.post<{ message?: string }>(
      "/auth/forgot-password",
      { email: email.trim() },
    );
    const serverMessage =
      typeof data === "object" &&
      data !== null &&
      "message" in data &&
      typeof data.message === "string"
        ? data.message
        : null;
    return {
      ok: true,
      message:
        serverMessage ||
        "Jika email terdaftar dan aktif, tautan atur ulang kata sandi telah dikirim dan berlaku 30 menit.",
    };
  } catch (error) {
    const message =
      error instanceof ApiError
        ? error.message
        : "Gagal mengirim permintaan atur ulang kata sandi.";
    return { ok: false, message };
  }
}

export async function completePasswordReset(
  token: string,
  newPassword: string,
): Promise<{ ok: boolean; message: string }> {
  if (env.dataSource === "mock") {
    return mockCompletePasswordReset(token, newPassword);
  }

  try {
    await apiClient.post("/auth/reset-password", {
      token: token.trim(),
      new_password: newPassword,
    });
    return {
      ok: true,
      message:
        "Kata sandi berhasil diperbarui. Silakan masuk menggunakan kata sandi baru Anda.",
    };
  } catch (error) {
    const message =
      error instanceof ApiError
        ? error.message
        : "Tautan atur ulang tidak valid atau sudah kedaluwarsa.";
    return { ok: false, message };
  }
}
