import { apiClient, unwrapData } from "@/lib/api-client";
import { env } from "@/lib/env";
import { FAQ_MOCK } from "./data/faq.mock";
import { toChatError } from "./lib/chat-errors";
import type { FaqItem } from "./types";

const MOCK_REPLY =
  "Tanya jawab bebas belum aktif. Pilih salah satu pertanyaan di atas, atau tanyakan langsung lewat WhatsApp.";
const CHAT_TIMEOUT_MS = 30_000;

interface BackendChatMessageResponse {
  assistant_message?: {
    id?: string;
    role?: "ASSISTANT";
    content: string;
  };
}

interface BackendChatHistoryResponse {
  messages?: Array<{
    id: string;
    role: "USER" | "ASSISTANT";
    content: string;
    created_at?: string | null;
  }>;
}

export interface PublicChatHistoryMessage {
  id: string;
  role: "USER" | "ASSISTANT";
  content: string;
  createdAt: string | null;
}

interface BackendFaqListResponse {
  faqs?: FaqItem[];
}

export async function askChatbot(
  message: string,
  requestKey: string,
): Promise<string> {
  if (env.dataSource === "mock") return MOCK_REPLY;
  try {
    const { data } = await apiClient.post<BackendChatMessageResponse>(
      "/public/chat/messages",
      { message, request_key: requestKey },
      {
        withCredentials: true,
        timeout: CHAT_TIMEOUT_MS,
        headers: {
          "Idempotency-Key": requestKey,
        },
      },
    );
    const unwrapped = unwrapData<BackendChatMessageResponse>(data);
    const reply = unwrapped.assistant_message?.content?.trim();
    if (!reply) {
      throw new Error("Respons chatbot kosong.");
    }
    return reply;
  } catch (error) {
    throw toChatError(error);
  }
}

export async function getChatHistory(): Promise<PublicChatHistoryMessage[]> {
  if (env.dataSource === "mock") return [];
  const { data } = await apiClient.get<BackendChatHistoryResponse>(
    "/public/chat/messages",
    {
      withCredentials: true,
      params: { page: 1, limit: 50, sort_order: "asc" },
    },
  );
  const unwrapped = unwrapData<BackendChatHistoryResponse>(data);
  return (unwrapped.messages ?? []).map((item) => ({
    id: item.id,
    role: item.role,
    content: item.content,
    createdAt: item.created_at ?? null,
  }));
}

export async function getFaqItems(): Promise<FaqItem[]> {
  if (env.dataSource === "mock") return FAQ_MOCK;
  const { data } = await apiClient.get<BackendFaqListResponse>("/public/faqs", {
    params: { limit: 20 },
  });
  const unwrapped = unwrapData<BackendFaqListResponse>(data);
  return unwrapped.faqs ?? [];
}
