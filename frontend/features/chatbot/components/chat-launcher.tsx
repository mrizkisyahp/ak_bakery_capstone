"use client";

import { MessageCircle } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { ChatbotErrorBoundary } from "./chatbot-error-boundary";

const ChatPanel = dynamic(
  () => import("./chat-panel").then((module) => module.ChatPanel),
  {
    loading: () => (
      <p aria-busy="true" className="p-4 text-muted">
        Memuat percakapan…
      </p>
    ),
  },
);

export function ChatLauncher() {
  const [hasOpened, setHasOpened] = useState(false);

  return (
    <>
      <button
        type="button"
        popoverTarget="chat-panel"
        aria-controls="chat-panel"
        onClick={() => setHasOpened(true)}
        className="hit-target fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-30 inline-flex items-center gap-2 rounded-full bg-secondary px-4 type-label text-cream shadow-tag transition-colors duration-150 hover:bg-secondary-hover motion-safe:active:scale-[0.98]"
      >
        <MessageCircle aria-hidden="true" className="size-5" />
        Tanya AKIRA
      </button>

      <dialog
        id="chat-panel"
        popover="manual"
        aria-labelledby="chat-title"
        className="chat-panel"
        onToggle={(event) => {
          if (event.currentTarget.matches(":popover-open"))
            document.getElementById("chat-input")?.focus();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") event.currentTarget.hidePopover();
        }}
      >
        <header className="flex items-center justify-between gap-4 border-b border-ink/12 px-4 py-2">
          <h2 id="chat-title" className="type-heading">
            Tanya AKIRA
          </h2>

          <button
            type="button"
            popoverTarget="chat-panel"
            popoverTargetAction="hide"
            className="hit-target rounded-control px-3 type-label transition-colors duration-150 hover:bg-surface-subtle"
          >
            Tutup
          </button>
        </header>

        {hasOpened && (
          <ChatbotErrorBoundary>
            <ChatPanel />
          </ChatbotErrorBoundary>
        )}
      </dialog>
    </>
  );
}
