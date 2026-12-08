import axios, { AxiosError } from "axios";
import { env } from "./env";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
  }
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

export const apiClient = axios.create({
  baseURL: env.apiUrl,
  timeout: 10_000,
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
