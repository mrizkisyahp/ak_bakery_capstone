"use client";

import { useEffect, useState, type FormEvent } from "react";
import { siteConfig } from "@/config/site";
import { cn } from "@/lib/cn";
import { askChatbot, getFaqItems } from "../api";
import { canRetry, toChatError, type ChatErrorCode } from "../lib/chat-errors";
import { createRequestKey } from "../lib/request-key";
import type { FaqItem } from "../types";

interface ChatMessage {
  id: number;
  role: "user" | "bot";
  text: string;
}

type Status = "idle" | "sending" | "error";

interface FailedRequest {
  question: string;
  requestKey: string;
  code: ChatErrorCode;
  message: string;
}

type FaqStatus = "loading" | "ready" | "error";

const GREETING: ChatMessage = {
  id: 0,
  role: "bot",
  text: "Halo! Saya AKIRA, asisten AK Bakery. Saya bisa membantu soal produk, snack box, dan cara memesan. Pilih pertanyaan yang tersedia atau tulis sendiri.",
};

export function ChatPanel() {
  const [messages, setMessages] = useState<ChatMessage[]>([GREETING]);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [failed, setFailed] = useState<FailedRequest | null>(null);
  const [faqs, setFaqs] = useState<FaqItem[]>([]);
  const [faqStatus, setFaqStatus] = useState<FaqStatus>("loading");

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

  function appendMessages(...next: Omit<ChatMessage, "id">[]) {
    setMessages((current) => [
      ...current,
      ...next.map((message, index) => ({
        ...message,
        id: current.length + index,
      })),
    ]);
  }

  function handleFaqClick(faq: FaqItem) {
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

    appendMessages({ role: "user", text: question });
    setDraft("");
    void sendQuestion(question, createRequestKey());
  }

  // Kirim ulang dengan requestKey yang SAMA; pesan pengguna tidak ditambahkan lagi
  function handleRetry() {
    if (failed) void sendQuestion(failed.question, failed.requestKey);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        role="log"
        aria-live="polite"
        className="flex-1 space-y-3 overflow-y-auto p-4"
      >
        {messages.map((message) => (
          <p
            key={message.id}
            className={cn(
              "max-w-[85%] rounded-2xl px-3 py-2",
              message.role === "user"
                ? "ml-auto bg-secondary text-cream"
                : "bg-mist",
            )}
          >
            {message.text}
          </p>
        ))}

        {status === "sending" && (
          <p className="type-secondary">AKIRA sedang menjawab…</p>
        )}
        {status === "error" && failed && (
          <div role="alert" className="type-secondary space-y-2">
            <p>{failed.message}</p>
            {canRetry(failed.code) && (
              <button
                type="button"
                onClick={handleRetry}
                className="hit-target rounded-full border border-primary px-4 text-primary"
              >
                Coba lagi
              </button>
            )}{" "}
            <a
              className="underline"
              href={`https://wa.me/${siteConfig.whatsappNumber}`}
            >
              Tanya lewat WhatsApp
            </a>
          </div>
        )}
      </div>

      <div className="border-t border-ink/10 p-4">
        <p className="type-meta">
          Percakapan disimpan untuk evaluasi pemilik usaha.
        </p>
        <p className="type-secondary mt-2">Pertanyaan yang sering diajukan</p>

        {faqStatus === "loading" && (
          <p className="type-secondary mt-2">Memuat pertanyaan…</p>
        )}
        {faqStatus === "error" && (
          <p className="type-secondary mt-2">
            Daftar pertanyaan belum bisa dimuat. Kamu tetap bisa menulis
            pertanyaan sendiri.
          </p>
        )}
        {faqStatus === "ready" && faqs.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2">
            {faqs.map((faq) => (
              <li key={faq.id}>
                <button
                  type="button"
                  onClick={() => handleFaqClick(faq)}
                  className="hit-target type-secondary rounded-full border border-primary px-4 text-left text-primary"
                >
                  {faq.question}
                </button>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={handleSubmit} className="mt-4 flex items-end gap-2">
          <label className="type-secondary flex-1">
            Tulis pertanyaan
            <input
              id="chat-input"
              type="text"
              autoFocus
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              className="hit-target type-body mt-1 w-full rounded-control border border-ink/60 bg-surface px-3"
            />
          </label>

          <button
            type="submit"
            disabled={status === "sending"}
            className="hit-target type-label rounded-control bg-primary px-4 text-cream disabled:bg-mist disabled:text-ink/60"
          >
            Kirim pertanyaan
          </button>
        </form>
      </div>
    </div>
  );
}
