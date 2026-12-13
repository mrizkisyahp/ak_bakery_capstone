"use client";

import {
  Maximize2,
  MessageCircle,
  Minimize2,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { ChatbotErrorBoundary } from "./chatbot-error-boundary";

const ChatPanel = dynamic(
  () => import("./chat-panel").then((module) => module.ChatPanel),
  {
    loading: () => (
      <div
        aria-busy="true"
        className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
      >
        <div className="size-8 rounded-full border-2 border-primary/25 border-t-primary motion-safe:animate-spin" />
        <p className="type-secondary text-muted">Menyiapkan asisten AKIRA…</p>
      </div>
    ),
  },
);

let cachedDisplayTransitionSupport: boolean | undefined;

/**
 * Deteksi fitur transisi diskret `display` + `overlay` untuk animasi tutup top-layer
 * (Firefox 129+ melaporkan CSS.supports true tetapi belum menganimasikan `display`).
 */
function canTransitionDisplay(): boolean {
  if (cachedDisplayTransitionSupport !== undefined) {
    return cachedDisplayTransitionSupport;
  }
  if (
    typeof window === "undefined" ||
    !window.CSS?.supports?.("transition-behavior", "allow-discrete") ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement("div");
  probe.style.cssText =
    "transition: display 1s allow-discrete !important; display: block;";
  document.body.appendChild(probe);
  void getComputedStyle(probe).display;
  probe.style.display = "none";
  cachedDisplayTransitionSupport = getComputedStyle(probe).display === "block";
  probe.remove();
  return cachedDisplayTransitionSupport;
}

function supportsNativeTopLayerExit(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(
    window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay(),
  );
}

export function ChatLauncher() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const closingRef = useRef(false);

  const [hasOpened, setHasOpened] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [sessionResetKey, setSessionResetKey] = useState(0);

  const closeChat = useCallback(async () => {
    const dialog = dialogRef.current;
    if (!dialog || !dialog.matches(":popover-open") || closingRef.current) {
      return;
    }

    closingRef.current = true;
    try {
      if (!supportsNativeTopLayerExit()) {
        dialog.setAttribute("data-closing", "");
        const animations = dialog.getAnimations({ subtree: true });
        if (animations.length > 0) {
          await Promise.race([
            Promise.allSettled(animations.map((anim) => anim.finished)),
            new Promise((resolve) => setTimeout(resolve, 450)),
          ]);
        }
        dialog.removeAttribute("data-closing");
      }

      if (dialog.matches(":popover-open")) {
        dialog.hidePopover();
      }
    } finally {
      closingRef.current = false;
      launcherRef.current?.focus();
    }
  }, []);

  const openChat = useCallback(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    setHasOpened(true);
    dialog.removeAttribute("data-closing");
    if (!dialog.matches(":popover-open")) {
      dialog.showPopover();
    }
  }, []);

  const handleToggleLauncher = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.matches(":popover-open")) {
      void closeChat();
    } else {
      openChat();
    }
  }, [closeChat, openChat]);

  useEffect(() => {
    if (!isOpen) return;
    function handleWindowKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        void closeChat();
      }
    }
    window.addEventListener("keydown", handleWindowKeyDown);
    return () => window.removeEventListener("keydown", handleWindowKeyDown);
  }, [isOpen, closeChat]);

  return (
    <>
      {/* Tombol Floating Launcher di kanan bawah */}
      <button
        ref={launcherRef}
        type="button"
        aria-controls="chat-panel"
        aria-expanded={isOpen}
        aria-label={isOpen ? "Tutup obrolan AKIRA" : "Buka asisten AI AKIRA"}
        onClick={handleToggleLauncher}
        className={cn(
          "hit-target fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-30 inline-flex items-center gap-2.5 rounded-full px-4 type-label text-cream shadow-lg transition-[background-color,box-shadow] duration-200 md:bottom-6 md:right-6 md:px-5",
          isOpen
            ? "bg-primary hover:bg-primary-hover"
            : "bg-secondary hover:bg-secondary-hover",
        )}
      >
        <span className="relative grid size-5 place-items-center">
          <MessageCircle
            aria-hidden="true"
            className={cn(
              "size-5 transition-[opacity,transform] duration-200",
              isOpen ? "rotate-90 scale-75 opacity-0" : "rotate-0 scale-100 opacity-100",
            )}
          />
          <X
            aria-hidden="true"
            className={cn(
              "absolute size-5 transition-[opacity,transform] duration-200",
              isOpen ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-75 opacity-0",
            )}
          />
        </span>

        <span>{isOpen ? "Tutup" : "Tanya AKIRA"}</span>

        {!isOpen && (
          <span
            aria-hidden="true"
            className="size-2 rounded-full bg-warning ring-2 ring-cream/35"
          />
        )}
      </button>

      {/* Dialog Top-Layer Popover dengan animasi popping mulus */}
      <dialog
        ref={dialogRef}
        id="chat-panel"
        popover="manual"
        data-expanded={isExpanded ? "true" : "false"}
        aria-labelledby="chat-title"
        className="chat-panel"
        onToggle={(event) => {
          const openNow = event.currentTarget.matches(":popover-open");
          setIsOpen(openNow);
          if (openNow) {
            // Fokus otomatis ke input hanya pada perangkat pointer halus (desktop/laptop)
            // agar di mobile keyboard virtual tidak langsung menutupi sambutan awal.
            if (window.matchMedia("(pointer: fine)").matches) {
              requestAnimationFrame(() => {
                document.getElementById("chat-input")?.focus();
              });
            }
          }
        }}
        onClick={(event) => {
          // Di mobile, klik di luar area dialog (backdrop scrim) akan menutup dengan animasi
          if (event.target === event.currentTarget) {
            void closeChat();
          }
        }}
      >
        {/* Pegangan visual khas bottom sheet di mobile */}
        <div
          aria-hidden="true"
          className="flex justify-center bg-surface-card pt-2 md:hidden"
        >
          <span className="h-1 w-10 rounded-full bg-ink/20" />
        </div>

        {/* Header percakapan dengan identitas AKIRA & tombol ikon kontekstual */}
        <header className="flex items-center justify-between gap-3 border-b border-ink/12 bg-surface-card px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="relative grid size-10 shrink-0 place-items-center rounded-full bg-primary text-cream shadow-xs"
            >
              <Sparkles className="size-5" />
              <span className="absolute right-0 bottom-0 size-2.5 rounded-full bg-success ring-2 ring-surface-card" />
            </span>
            <div className="min-w-0">
              <h2
                id="chat-title"
                className="truncate type-label leading-tight text-ink"
              >
                AKIRA · Asisten AK Bakery
              </h2>
              <p className="mt-0.5 truncate type-meta text-muted">
                Info produk, snack box &amp; jadwal bazar
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <Tooltip label="Mulai percakapan baru" side="bottom" align="right">
              <button
                type="button"
                onClick={() => setSessionResetKey((prev) => prev + 1)}
                aria-label="Mulai percakapan baru"
                className="hit-target grid size-10 place-items-center rounded-control text-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
              >
                <RotateCcw aria-hidden="true" className="size-4" />
              </button>
            </Tooltip>

            <Tooltip
              label={isExpanded ? "Perkecil jendela chat" : "Perbesar jendela chat"}
              side="bottom"
              align="right"
            >
              <button
                type="button"
                onClick={() => setIsExpanded((prev) => !prev)}
                aria-label={
                  isExpanded ? "Perkecil jendela chat" : "Perbesar jendela chat"
                }
                aria-pressed={isExpanded}
                className="hit-target hidden size-10 place-items-center rounded-control text-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink md:grid"
              >
                {isExpanded ? (
                  <Minimize2 aria-hidden="true" className="size-4" />
                ) : (
                  <Maximize2 aria-hidden="true" className="size-4" />
                )}
              </button>
            </Tooltip>

            <Tooltip label="Tutup obrolan (Esc)" side="bottom" align="right">
              <button
                type="button"
                onClick={() => void closeChat()}
                aria-label="Tutup obrolan"
                className="hit-target grid size-10 place-items-center rounded-control text-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-primary"
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            </Tooltip>
          </div>
        </header>

        {hasOpened && (
          <ChatbotErrorBoundary>
            <ChatPanel key={sessionResetKey} />
          </ChatbotErrorBoundary>
        )}
      </dialog>
    </>
  );
}
