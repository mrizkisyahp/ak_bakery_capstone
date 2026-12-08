import { apiClient, unwrapData } from "@/lib/api-client";
import { env } from "@/lib/env";
import { FAQ_MOCK } from "./data/faq.mock";
import { toChatError } from "./lib/chat-errors";
import type { FaqItem } from "./types";

const MOCK_REPLY =
  "Tanya jawab bebas belum aktif. Pilih salah satu pertanyaan di atas, atau tanyakan langsung lewat WhatsApp.";
const CHAT_TIMEOUT_MS = 30_000;

export async function askChatbot(
  message: string,
  requestKey: string,
): Promise<string> {
  if (env.dataSource === "mock") return MOCK_REPLY;
  try {
    const { data } = await apiClient.post<{ reply: string }>(
      "/chat",
      { message, requestKey },
      { withCredentials: true, timeout: CHAT_TIMEOUT_MS },
    );
    return unwrapData<{ reply: string }>(data).reply;
  } catch (error) {
    throw toChatError(error);
  }
}

export async function getFaqItems(): Promise<FaqItem[]> {
  if (env.dataSource === "mock") return FAQ_MOCK;
  const { data } = await apiClient.get<FaqItem[]>("/faqs");
  return unwrapData<FaqItem[]>(data);
}
