"use client";

import { MoreHorizontal } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";

export interface RowActionMenuItem {
  id: string;
  label: string;
  description?: string;
  icon: ReactNode;
  onSelect: () => void;
  tone?: "default" | "danger" | "success";
  separatorBefore?: boolean;
  disabled?: boolean;
}

export interface RowActionMenuProps {
  /** Aksi utama 1-klik yang selalu tampil berteks di sebelah tombol overflow (⋯) */
  primaryAction: {
    label: string;
    ariaLabel: string;
    icon?: ReactNode;
    onClick: () => void;
    disabled?: boolean;
  };
  /** Aksi sekunder & destruktif yang dibuka lewat menu overflow (⋯) */
  items: RowActionMenuItem[];
  /** Label aksesibilitas untuk tombol overflow (⋯) */
  menuAriaLabel: string;
  className?: string;
}

const VIEWPORT_MARGIN = 10;
const MENU_GAP = 6;

/**
 * Pola Hybrid aksi baris tabel (1 tombol utama berteks + 1 tombol overflow `⋯` berbasis Portal).
 * - Aksi paling sering (Ubah) tetap 1 klik tanpa menumpuk 2×2 atau melebarkan kolom tabel.
 * - Menu dropdown dirender via React Portal (`fixed`) dengan auto-flip vertikal & clamping
 *   horizontal agar tidak pernah terpotong `overflow-x-auto` tabel.
 */
export function RowActionMenu({
  primaryAction,
  items,
  menuAriaLabel,
  className,
}: RowActionMenuProps) {
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    ready: boolean;
  }>({ top: 0, left: 0, ready: false });

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;

    const rect = trigger.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const fitsBelow =
      rect.bottom + MENU_GAP + menuRect.height <= vh - VIEWPORT_MARGIN;
    const fitsAbove =
      rect.top - MENU_GAP - menuRect.height >= VIEWPORT_MARGIN;

    const rawTop =
      fitsBelow || !fitsAbove
        ? rect.bottom + MENU_GAP
        : rect.top - MENU_GAP - menuRect.height;

    const top = Math.min(
      Math.max(VIEWPORT_MARGIN, rawTop),
      Math.max(VIEWPORT_MARGIN, vh - menuRect.height - VIEWPORT_MARGIN),
    );

    const rawLeft = rect.right - menuRect.width;
    const left = Math.min(
      Math.max(VIEWPORT_MARGIN, rawLeft),
      Math.max(VIEWPORT_MARGIN, vw - menuRect.width - VIEWPORT_MARGIN),
    );

    setCoords({ top, left, ready: true });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    function handleScroll() {
      setOpen(false);
    }

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", updatePosition);

    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const firstItem = menuRef.current?.querySelector<HTMLButtonElement>(
      'button[role="menuitem"]:not(:disabled)',
    );
    firstItem?.focus();
  }, [open]);

  function toggleMenu() {
    if (open) {
      setOpen(false);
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

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        'button[role="menuitem"]:not(:disabled)',
      ) ?? [],
    );
    if (buttons.length === 0) return;
    const currentIndex = buttons.indexOf(
      document.activeElement as HTMLButtonElement,
    );

    if (event.key === "ArrowDown") {
      event.preventDefault();
      buttons[(currentIndex + 1) % buttons.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      buttons[(currentIndex - 1 + buttons.length) % buttons.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      buttons[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      buttons[buttons.length - 1]?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div
      className={cn(
        "inline-flex flex-nowrap items-center justify-end gap-1.5",
        className,
      )}
    >
      <button
        type="button"
        onClick={primaryAction.onClick}
        disabled={primaryAction.disabled}
        aria-label={primaryAction.ariaLabel}
        className="inline-flex min-h-11 items-center justify-center gap-1 whitespace-nowrap rounded-control border border-ink/30 bg-surface-card px-3 type-meta font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-50 md:h-8 md:min-h-8 md:px-2.5"
      >
        {primaryAction.icon}
        <span>{primaryAction.label}</span>
      </button>

      <button
        ref={triggerRef}
        type="button"
        onClick={toggleMenu}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={menuAriaLabel}
        title="Aksi lainnya"
        className={cn(
          "inline-flex min-h-11 min-w-11 items-center justify-center rounded-control border transition-colors duration-150 md:h-8 md:min-h-8 md:w-8 md:min-w-8",
          open
            ? "border-primary bg-surface-subtle text-primary"
            : "border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle",
        )}
      >
        <MoreHorizontal aria-hidden="true" className="size-4" />
      </button>

      {open &&
        portalTarget &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={menuAriaLabel}
            onKeyDown={handleMenuKeyDown}
            style={{
              top: `${coords.top}px`,
              left: `${coords.left}px`,
            }}
            className={cn(
              "fixed z-[110] min-w-[13.5rem] max-w-[min(17.5rem,calc(100vw-1.5rem))] rounded-panel border border-ink/15 bg-surface-card p-1.5 text-ink shadow-xl transition-opacity duration-120",
              coords.ready ? "opacity-100" : "opacity-0",
            )}
          >
            {items.map((item) => (
              <div
                key={item.id}
                className={cn(
                  item.separatorBefore && "mt-1 border-t border-ink/12 pt-1",
                )}
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    setOpen(false);
                    item.onSelect();
                  }}
                  className={cn(
                    "flex min-h-10 w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left transition-colors duration-120 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45",
                    item.tone === "danger"
                      ? "text-danger hover:bg-danger/10"
                      : item.tone === "success"
                        ? "text-success hover:bg-success/10"
                        : "text-ink hover:bg-surface-subtle",
                  )}
                >
                  <span className="shrink-0">{item.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block type-meta font-bold leading-snug">
                      {item.label}
                    </span>
                    {item.description && (
                      <span className="block text-[11px] font-normal leading-tight text-muted">
                        {item.description}
                      </span>
                    )}
                  </span>
                </button>
              </div>
            ))}
          </div>,
          portalTarget,
        )}
    </div>
  );
}
