"use client";

import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  MessageCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { siteConfig } from "@/config/site";
import { SmoothExpand } from "@/components/ui/smooth-expand";
import { cn } from "@/lib/cn";
import { env } from "@/lib/env";
import { askChatbot, getChatHistory, getFaqItems } from "../api";
import {
  canRetry,
  toChatError,
  type ChatErrorCode,
} from "../lib/chat-errors";
import { createRequestKey } from "../lib/request-key";
import type { FaqItem } from "../types";
import { ChatMessageContent } from "./chat-message-content";

interface ChatMessage {
  id: string;
  role: "user" | "bot";
  text: string;
  timeLabel: string;
}

type Status = "idle" | "sending" | "error";

interface FailedRequest {
  question: string;
  requestKey: string;
  code: ChatErrorCode;
  message: string;
}

type FaqStatus = "loading" | "ready" | "error";

const CHAT_STORAGE_KEY = "ak_bakery_chat_history_v1";

function formatWibTimeLabel(dateInput?: string | Date | null): string {
  const date =
    dateInput instanceof Date
      ? dateInput
      : typeof dateInput === "string" && dateInput.trim().length > 0
        ? new Date(dateInput)
        : new Date();
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(safeDate);
}

function createGreetingMessage(): ChatMessage {
  return {
    id: "greeting",
    role: "bot",
    text: "Halo! Saya AKIRA, asisten virtual AK Bakery. Silakan pilih topik di bawah atau tanyakan langsung seputar roti, paket snack box, maupun jadwal bazar kami.",
    timeLabel: formatWibTimeLabel(),
  };
}

function readStoredMessages(): ChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ChatMessage =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as ChatMessage).id === "string" &&
        ((item as ChatMessage).role === "user" ||
          (item as ChatMessage).role === "bot") &&
        typeof (item as ChatMessage).text === "string" &&
        typeof (item as ChatMessage).timeLabel === "string",
    );
  } catch {
    return [];
  }
}

function writeStoredMessages(messages: ChatMessage[]): void {
  if (typeof window === "undefined") return;
  try {
    const conversation = messages.filter((item) => item.id !== "greeting");
    if (conversation.length === 0) {
      window.sessionStorage.removeItem(CHAT_STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(
      CHAT_STORAGE_KEY,
      JSON.stringify(conversation.slice(-50)),
    );
  } catch {
    // Abaikan jika sessionStorage dibatasi browser
  }
}

interface ChatPanelProps {
  /** True ketika pengguna sengaja menekan tombol "Mulai percakapan baru". */
  skipHistoryRestore?: boolean;
  whatsappNumber?: string;
}

export function ChatPanel({
  skipHistoryRestore = false,
  whatsappNumber = siteConfig.whatsappNumber,
}: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const greeting = createGreetingMessage();
    if (skipHistoryRestore) {
      if (typeof window !== "undefined") {
        try {
          window.sessionStorage.removeItem(CHAT_STORAGE_KEY);
        } catch {
          // Abaikan
        }
      }
      return [greeting];
    }
    const stored = readStoredMessages();
    return stored.length > 0 ? [greeting, ...stored] : [greeting];
  });
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [failed, setFailed] = useState<FailedRequest | null>(null);
  const [faqs, setFaqs] = useState<FaqItem[]>([]);
  const [faqStatus, setFaqStatus] = useState<FaqStatus>("loading");
  const [isLoadingHistory, setIsLoadingHistory] = useState(
    () => env.dataSource === "api" && !skipHistoryRestore,
  );
  const [isFaqDrawerOpen, setIsFaqDrawerOpen] = useState(false);

  const nextIdRef = useRef(1);
  const endOfLogRef = useRef<HTMLDivElement>(null);
  const hasConversationStarted = messages.length > 1;

  // Muat riwayat percakapan dari server (cookie ak_chat_session) saat mode API
  useEffect(() => {
    if (env.dataSource !== "api" || skipHistoryRestore) return;
    let isCancelled = false;

    getChatHistory()
      .then((history) => {
        if (isCancelled) return;
        if (history.length > 0) {
          const restored: ChatMessage[] = history.map((item) => ({
            id: `srv-${item.id}`,
            role: item.role === "USER" ? "user" : "bot",
            text: item.content,
            timeLabel: formatWibTimeLabel(item.createdAt),
          }));
          setMessages((current) => [
            current[0] ?? createGreetingMessage(),
            ...restored,
          ]);
        }
      })
      .catch(() => {
        // Jika belum ada sesi / jaringan lambat, pertahankan pratinjau lokal
      })
      .finally(() => {
        if (!isCancelled) setIsLoadingHistory(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [skipHistoryRestore]);

  // Simpan percakapan ke sessionStorage agar tetap terjaga saat halaman di-refresh
  useEffect(() => {
    writeStoredMessages(messages);
  }, [messages]);

  useEffect(() => {
    let isCancelled = false;
    getFaqItems()
      .then((items) => {
        if (isCancelled) return;
        setFaqs(items);
        setFaqStatus("ready");
      })
      .catch(() => {
        if (!isCancelled) setFaqStatus("error");
      });
    return () => {
      isCancelled = true;
    };
  }, []);

  // Auto-scroll lembut ke pesan terbaru setiap ada balasan atau indikator mengetik
  useEffect(() => {
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    endOfLogRef.current?.scrollIntoView({
      behavior: prefersReduced ? "auto" : "smooth",
      block: "end",
    });
  }, [messages.length, status]);

  function appendMessages(...next: Array<Omit<ChatMessage, "id" | "timeLabel">>) {
    const timeLabel = formatWibTimeLabel();
    const mapped: ChatMessage[] = next.map((message) => {
      const id = `local-${nextIdRef.current}`;
      nextIdRef.current += 1;
      return {
        ...message,
        id,
        timeLabel,
      };
    });
    setMessages((current) => [...current, ...mapped]);
  }

  function handleFaqClick(faq: FaqItem) {
    setFailed(null);
    setStatus("idle");
    setIsFaqDrawerOpen(false);
    appendMessages(
      { role: "user", text: faq.question },
      { role: "bot", text: faq.answer },
    );
  }

  async function sendQuestion(question: string, requestKey: string) {
    setStatus("sending");
    try {
      appendMessages({
        role: "bot",
        text: await askChatbot(question, requestKey),
      });
      setFailed(null);
      setStatus("idle");
    } catch (error) {
      const chatError = toChatError(error);
      setFailed({
        question,
        requestKey,
        code: chatError.code,
        message: chatError.message,
      });
      setStatus("error");
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = draft.trim();
    if (!question || status === "sending") return;

    setIsFaqDrawerOpen(false);
    appendMessages({ role: "user", text: question });
    setDraft("");
    void sendQuestion(question, createRequestKey());
  }

  // Kirim ulang dengan requestKey yang SAMA; pesan pengguna tidak ditambahkan lagi
  function handleRetry() {
    if (failed) void sendQuestion(failed.question, failed.requestKey);
  }

  const canSend = draft.trim().length > 0 && status !== "sending";

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface">
      {/* Area percakapan utama — selalu lega dan tidak pernah tertutup saran FAQ */}
      <div
        role="log"
        aria-live="polite"
        className="flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-4 py-4 md:px-5"
      >
        {messages.map((message) => {
          const isUser = message.role === "user";
          return (
            <div
              key={message.id}
              className={cn(
                "chat-msg-enter flex items-end gap-2",
                isUser ? "justify-end" : "justify-start",
              )}
            >
              {!isUser && (
                <span
                  aria-hidden="true"
                  className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary/15 text-secondary"
                >
                  <Sparkles className="size-3.5" />
                </span>
              )}

              <div
                className={cn(
                  "max-w-[84%] rounded-2xl px-3.5 py-2.5 shadow-xs",
                  isUser
                    ? "rounded-br-sm bg-primary text-cream"
                    : "rounded-bl-sm border border-ink/12 bg-surface-card text-ink",
                )}
              >
                <ChatMessageContent text={message.text} role={message.role} />
                <p
                  className={cn(
                    "mt-1 text-right text-[11px] tabular-nums",
                    isUser ? "text-cream/75" : "text-muted",
                  )}
                >
                  {message.timeLabel} WIB
                </p>
              </div>
            </div>
          );
        })}

        {isLoadingHistory && !hasConversationStarted && (
          <div
            aria-busy="true"
            className="space-y-2 pl-9 pt-1"
            aria-label="Memuat riwayat percakapan sebelumnya"
          >
            <div className="skeleton-shimmer h-8 w-2/3 rounded-xl" />
            <div className="skeleton-shimmer h-10 w-4/5 rounded-xl" />
          </div>
        )}

        {/* Saran pertanyaan awal: tampil inline di dalam aliran chat saat percakapan masih baru */}
        {!isLoadingHistory &&
          !hasConversationStarted &&
          faqStatus === "ready" &&
          faqs.length > 0 && (
          <div className="chat-msg-enter pl-9 pt-1">
            <p className="mb-2 flex items-center gap-1.5 type-meta font-bold text-muted">
              <HelpCircle aria-hidden="true" className="size-3.5 text-primary" />
              <span>Pertanyaan yang sering diajukan</span>
            </p>
            <ul className="space-y-1.5">
              {faqs.slice(0, 4).map((faq) => (
                <li key={faq.id}>
                  <button
                    type="button"
                    onClick={() => handleFaqClick(faq)}
                    className="group flex w-full items-center justify-between gap-2 rounded-xl border border-primary/25 bg-surface-card px-3.5 py-2.5 text-left type-secondary text-ink transition-colors duration-150 hover:border-primary hover:bg-surface-warm"
                  >
                    <span className="leading-snug">{faq.question}</span>
                    <ChevronRight
                      aria-hidden="true"
                      className="size-4 shrink-0 text-primary transition-transform duration-150 group-hover:translate-x-0.5"
                    />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {!hasConversationStarted && faqStatus === "loading" && (
          <div className="space-y-2 pl-9 pt-1" aria-busy="true">
            <div className="skeleton-shimmer h-9 w-4/5 rounded-xl" />
            <div className="skeleton-shimmer h-9 w-3/4 rounded-xl" />
          </div>
        )}

        {/* Indikator AKIRA sedang mengetik */}
        {status === "sending" && (
          <div
            aria-busy="true"
            aria-label="AKIRA sedang mengetik jawaban"
            className="chat-msg-enter flex items-end gap-2"
          >
            <span
              aria-hidden="true"
              className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary/15 text-secondary"
            >
              <Sparkles className="size-3.5" />
            </span>
            <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-ink/12 bg-surface-card px-4 py-3">
              <span className="chat-typing-dot size-2 rounded-full bg-secondary [animation-delay:0ms]" />
              <span className="chat-typing-dot size-2 rounded-full bg-secondary [animation-delay:160ms]" />
              <span className="chat-typing-dot size-2 rounded-full bg-secondary [animation-delay:320ms]" />
              <span className="sr-only">AKIRA sedang menjawab…</span>
            </div>
          </div>
        )}

        {/* Kartu error ramah dengan tombol Coba Lagi & eskalasi WhatsApp */}
        {status === "error" && failed && (
          <div
            role="alert"
            className="chat-msg-enter ml-9 space-y-2.5 rounded-xl border border-danger/30 bg-surface-card p-3.5"
          >
            <p className="flex items-start gap-2 type-secondary text-danger">
              <AlertCircle
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0"
              />
              <span>{failed.message}</span>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {canRetry(failed.code) && (
                <button
                  type="button"
                  onClick={handleRetry}
                  className="hit-target inline-flex items-center gap-1.5 rounded-full border border-primary bg-surface-card px-3.5 type-meta font-bold text-primary transition-colors duration-150 hover:bg-primary hover:text-cream"
                >
                  <RefreshCw aria-hidden="true" className="size-3.5" />
                  Coba lagi
                </button>
              )}
              <a
                className="hit-target inline-flex items-center gap-1.5 rounded-full bg-secondary px-3.5 type-meta font-bold text-cream transition-colors duration-150 hover:bg-secondary-hover"
                href={`https://wa.me/${whatsappNumber}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle aria-hidden="true" className="size-3.5" />
                <span>Tanya via WhatsApp</span>
                <span className="sr-only"> (buka di tab baru)</span>
              </a>
            </div>
          </div>
        )}

        <div ref={endOfLogRef} />
      </div>

      {/* Strip saran FAQ lipat (hanya muncul setelah percakapan berjalan agar ruang chat tetap maksimal) */}
      {hasConversationStarted && faqStatus === "ready" && faqs.length > 0 && (
        <div className="border-t border-ink/10 bg-surface-card/70 px-4 py-2">
          <button
            type="button"
            aria-expanded={isFaqDrawerOpen}
            onClick={() => setIsFaqDrawerOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 type-meta font-bold text-secondary transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
          >
            <HelpCircle aria-hidden="true" className="size-3.5" />
            <span>
              {isFaqDrawerOpen ? "Sembunyikan saran FAQ" : "Saran pertanyaan cepat"}
            </span>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-3.5 transition-transform duration-200",
                isFaqDrawerOpen && "rotate-180",
              )}
            />
          </button>

          <SmoothExpand open={isFaqDrawerOpen}>
            <ul
              aria-label="Daftar pertanyaan cepat"
              className="mt-2 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto overscroll-contain pr-1 pb-1"
            >
              {faqs.map((faq) => (
                <li key={faq.id}>
                  <button
                    type="button"
                    onClick={() => handleFaqClick(faq)}
                    className="rounded-full border border-primary/35 bg-surface-card px-3 py-1.5 text-left type-meta font-bold text-primary transition-colors duration-150 hover:bg-primary hover:text-cream"
                  >
                    {faq.question}
                  </button>
                </li>
              ))}
            </ul>
          </SmoothExpand>
        </div>
      )}

      {/* Composer input & tombol Paper Plane */}
      <div className="border-t border-ink/12 bg-surface-card px-4 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] md:pt-3.5 md:pb-3.5">
        <form onSubmit={handleSubmit} className="flex items-center gap-2.5">
          <label htmlFor="chat-input" className="sr-only">
            Tulis pertanyaan untuk AKIRA
          </label>
          <input
            id="chat-input"
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Tulis pertanyaan Anda di sini…"
            autoComplete="off"
            className="hit-target flex-1 rounded-full border border-ink/25 bg-surface px-4 type-body text-ink placeholder:text-muted/85 transition-colors duration-150 focus:border-secondary focus:bg-surface-card"
          />

          <button
            type="submit"
            disabled={!canSend}
            aria-busy={status === "sending"}
            aria-label="Kirim pertanyaan"
            title="Kirim pertanyaan (Enter)"
            className="group hit-target grid size-11 shrink-0 place-items-center rounded-full bg-primary text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted"
          >
            <Send
              aria-hidden="true"
              className="size-4 -translate-x-px translate-y-px transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-disabled:-translate-x-px group-disabled:translate-y-px"
            />
          </button>
        </form>

        {/* Catatan privasi ringkas + jalan pintas WhatsApp */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] leading-tight text-muted">
          <span className="inline-flex align-middle items-center gap-1">
            <ShieldCheck aria-hidden="true" className="size-3.5 shrink-0 text-secondary" />
            <span>Disimpan untuk peningkatan layanan</span>
          </span>
          <a
            href={`https://wa.me/${whatsappNumber}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex align-middle items-center gap-1 font-bold text-secondary underline-offset-4 hover:underline"
          >
            <MessageCircle aria-hidden="true" className="size-3.5 shrink-0" />
            <span>WhatsApp Admin</span>
            <span className="sr-only"> (buka di tab baru)</span>
          </a>
        </div>
      </div>
    </div>
  );
}
