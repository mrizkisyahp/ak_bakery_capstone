import { ApiError } from "@/lib/api-client";

export type ChatErrorCode = "INVALID_INPUT" | "TIMEOUT" | "QUOTA_EXCEEDED" | "AI_UNAVAILABLE";

const USER_MESSAGES: Record<ChatErrorCode, string> = {
    INVALID_INPUT: "Pertanyaan belum bisa diproses. Coba tulis ulang dengan lebih singkat dan jelas.",
    TIMEOUT: "Jawaban terlalu lama. Silakan coba lagi.",
    QUOTA_EXCEEDED: "Layanan tanya jawab sedang penuh. Coba lagi nanti.",
    AI_UNAVAILABLE: "Layanan tanya jawab sedang tidak tersedia.",
};

export class ChatError extends Error {
    constructor(readonly code: ChatErrorCode) {
        super(USER_MESSAGES[code]);
    }
}

// Kirim ulang pesan jika error karena timeout atau AI tidak tersedia
export function canRetry(code: ChatErrorCode): boolean {
    return code === "TIMEOUT" || code === "AI_UNAVAILABLE";
}

export function toChatError(error: unknown): ChatError {
    if (error instanceof ChatError) return error;
    if (!(error instanceof ApiError)) return new ChatError("AI_UNAVAILABLE");
    if (error.code === "ECONNABORTED" || error.status === 408 || error.status === 504) return new ChatError("TIMEOUT");
    if (error.status === 429) return new ChatError("QUOTA_EXCEEDED");
    if (error.status === 400 || error.status === 422) return new ChatError("INVALID_INPUT");
    return new ChatError("AI_UNAVAILABLE");
}