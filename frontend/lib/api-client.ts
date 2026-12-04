import axios, { AxiosError } from 'axios';

export class ApiError extends Error {
    constructor(message: string, readonly status?: number, readonly code?: string) {
        super(message);
    }
}

interface ApiErrorBody {
    message?: string;
    code?: string;
}

export const apiClient = axios.create({
    baseURL: process.env.NEXT_PUBLIC_API_URL,
    timeout: 10_000,
});

apiClient.interceptors.response.use(
    (response) => response,
    (error: AxiosError<ApiErrorBody>) => {
        const message =
            error.response?.data?.message ?? "Tidak dapat terhubung ke server. Coba beberapa saat lagi.";
        const code = error.response?.data?.code ?? error.code;
        return Promise.reject(new ApiError(message, error.response?.status, code));
    },
);