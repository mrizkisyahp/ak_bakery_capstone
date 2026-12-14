import axios, { AxiosError } from "axios";
import { env } from "./env";

export type BackendErrorCode =
  | "STALE_VERSION"
  | "INSUFFICIENT_STOCK"
  | "IDEMPOTENCY_CONFLICT";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function isApiErrorCode(
  error: unknown,
  code: BackendErrorCode,
): boolean {
  return error instanceof ApiError && error.code === code;
}

interface ApiErrorBody {
  message?: string;
  code?: string;
}

interface ApiEnvelope<T> {
  status?: string;
  message?: string;
  data: T;
}

export function unwrapData<T>(payload: T | ApiEnvelope<T>): T {
  if (
    payload !== null &&
    typeof payload === "object" &&
    "data" in payload &&
    "status" in payload
  ) {
    return (payload as ApiEnvelope<T>).data;
  }
  return payload as T;
}

/**
 * Instance Axios utama ke Backend Express/FastAPI (`/api/v1`).
 * `withCredentials: true` aktif secara global agar cookie sesi HttpOnly
 * (`ak_chat_session` & `ak_session`) selalu dikirim otomatis oleh browser.
 */
export const apiClient = axios.create({
  baseURL: env.apiUrl,
  timeout: 10_000,
  withCredentials: true,
  headers: {
    "X-Requested-With": "XMLHttpRequest",
  },
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ApiErrorBody>) => {
    const message =
      error.response?.data?.message ??
      "Tidak dapat terhubung ke server. Coba beberapa saat lagi.";
    const code = error.response?.data?.code ?? error.code;
    return Promise.reject(new ApiError(message, error.response?.status, code));
  },
);
