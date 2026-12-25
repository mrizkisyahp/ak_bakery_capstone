"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";

interface TooltipProps {
  label: string;
  side?: "top" | "bottom";
  align?: "left" | "center" | "right";
  /** Aktifkan pembungkusan teks untuk caption atau deskripsi panjang agar tidak terpotong layar */
  multiline?: boolean;
  children: ReactNode;
  className?: string;
}

const VIEWPORT_MARGIN = 10;
const TOOLTIP_GAP = 8;

/**
 * Tooltip berbasis React Portal (`fixed` di `document.body` atau `<dialog>` terdekat)
 * dengan auto-flip (top/bottom) dan auto-clamping horizontal agar tidak pernah terpotong
 * oleh kontainer tabel (`overflow-x-auto` / `overflow-hidden`) maupun tepi viewport.
 */
export function Tooltip({
  label,
  side = "top",
  align = "center",
  multiline = false,
  children,
  className,
}: TooltipProps) {
  const tipId = useId();
  const triggerRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    ready: boolean;
  }>({ top: 0, left: 0, ready: false });

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const tip = tipRef.current;
    if (!trigger || !tip) return;

    const rect = trigger.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Auto-flip vertikal jika ruang sisi pilihan tidak cukup
    let resolvedSide = side;
    if (side === "top" && rect.top - tipRect.height - TOOLTIP_GAP < VIEWPORT_MARGIN) {
      if (rect.bottom + tipRect.height + TOOLTIP_GAP <= vh - VIEWPORT_MARGIN) {
        resolvedSide = "bottom";
      }
    } else if (
      side === "bottom" &&
      rect.bottom + tipRect.height + TOOLTIP_GAP > vh - VIEWPORT_MARGIN
    ) {
      if (rect.top - tipRect.height - TOOLTIP_GAP >= VIEWPORT_MARGIN) {
        resolvedSide = "top";
      }
    }

    const rawTop =
      resolvedSide === "top"
        ? rect.top - tipRect.height - TOOLTIP_GAP
        : rect.bottom + TOOLTIP_GAP;
    const top = Math.min(
      Math.max(VIEWPORT_MARGIN, rawTop),
      Math.max(VIEWPORT_MARGIN, vh - tipRect.height - VIEWPORT_MARGIN),
    );

    const rawLeft =
      align === "left"
        ? rect.left
        : align === "right"
          ? rect.right - tipRect.width
          : rect.left + rect.width / 2 - tipRect.width / 2;
    const left = Math.min(
      Math.max(VIEWPORT_MARGIN, rawLeft),
      Math.max(VIEWPORT_MARGIN, vw - tipRect.width - VIEWPORT_MARGIN),
    );

    setCoords({ top, left, ready: true });
  }, [side, align]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, label, updatePosition]);

  useEffect(() => {
    if (!open) return;
    function close() {
      setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, updatePosition]);

  function handleShow(fromPointer: boolean) {
    if (
      fromPointer &&
      typeof window !== "undefined" &&
      window.matchMedia("(hover: none)").matches
    ) {
      // Perangkat sentuh murni tidak memunculkan hover tooltip yang bisa menyangkut
      return;
    }
    const target =
      typeof document !== "undefined"
        ? (triggerRef.current?.closest("dialog") ?? document.body)
        : null;
    setPortalTarget(target);
    setCoords((prev) => ({ ...prev, ready: false }));
    setOpen(true);
  }

  return (
    <span
      ref={triggerRef}
      aria-describedby={open ? tipId : undefined}
      onMouseEnter={() => handleShow(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => handleShow(false)}
      onBlur={() => setOpen(false)}
      className={cn("inline-flex", className)}
    >
      {children}
      {open &&
        portalTarget &&
        createPortal(
          <span
            ref={tipRef}
            id={tipId}
            role="tooltip"
            style={{
              top: `${coords.top}px`,
              left: `${coords.left}px`,
            }}
            className={cn(
              "pointer-events-none fixed z-[120] rounded-control bg-ink px-2.5 py-1.5 text-xs font-bold text-cream shadow-lg transition-opacity duration-120",
              coords.ready ? "opacity-100" : "opacity-0",
              multiline
                ? "w-max max-w-[min(20rem,calc(100vw-1.5rem))] whitespace-normal text-left leading-snug"
                : "max-w-[calc(100vw-1.5rem)] truncate whitespace-nowrap",
            )}
          >
            {label}
          </span>,
          portalTarget,
        )}
    </span>
  );
}
