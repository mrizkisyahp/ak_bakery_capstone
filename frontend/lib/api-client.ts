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

export interface BackendPaginationMeta {
  page?: number;
  limit?: number;
  total?: number;
  total_pages?: number;
  has_next?: boolean;
}

/**
 * Mengambil SELURUH halaman data dari endpoint backend yang menerapkan paginasi
 * (batas backend maks. 100 item/halaman) sehingga tampilan & kalkulasi frontend
 * selalu sinkron 100% dengan seluruh data di database tanpa terpotong di 100 item.
 */
export async function fetchAllPaginatedItems<T>(
  path: string,
  extractItems: (payload: Record<string, unknown>) => T[] | undefined,
  params?: Record<string, unknown>,
  options?: {
    pageSize?: number;
    concurrency?: number;
    allowNotFoundOrForbidden?: boolean;
  },
): Promise<T[]> {
  const pageSize = options?.pageSize ?? 100;
  const concurrency = options?.concurrency ?? 4;
  const allowMissing = options?.allowNotFoundOrForbidden ?? true;

  async function fetchPage(
    page: number,
  ): Promise<Record<string, unknown> | null> {
    try {
      const { data } = await apiClient.get<Record<string, unknown>>(path, {
        params: { ...params, page, limit: pageSize },
      });
      return unwrapData<Record<string, unknown>>(data);
    } catch (error) {
      if (
        allowMissing &&
        error instanceof ApiError &&
        (error.status === 404 || error.status === 403)
      ) {
        return null;
      }
      throw error;
    }
  }

  const first = await fetchPage(1);
  if (!first) return [];

  const allItems: T[] = [...(extractItems(first) ?? [])];
  const pagination = first.pagination as BackendPaginationMeta | undefined;

  if (
    typeof pagination?.total_pages === "number" &&
    pagination.total_pages > 1
  ) {
    const remainingPages: number[] = [];
    for (let page = 2; page <= pagination.total_pages; page += 1) {
      remainingPages.push(page);
    }
    for (let i = 0; i < remainingPages.length; i += concurrency) {
      const chunk = remainingPages.slice(i, i + concurrency);
      const responses = await Promise.all(chunk.map((p) => fetchPage(p)));
      for (const res of responses) {
        if (!res) continue;
        allItems.push(...(extractItems(res) ?? []));
      }
    }
    return allItems;
  }

  let hasNext = Boolean(pagination?.has_next);
  let nextPage = 2;
  while (hasNext && nextPage <= 1000) {
    const res = await fetchPage(nextPage);
    if (!res) break;
    const batch = extractItems(res) ?? [];
    allItems.push(...batch);
    const nextMeta = res.pagination as BackendPaginationMeta | undefined;
    hasNext = Boolean(nextMeta?.has_next) && batch.length > 0;
    nextPage += 1;
  }

  return allItems;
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
