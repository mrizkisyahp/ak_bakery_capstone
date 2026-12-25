"use client";

import { Check, ChevronDown, Search, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";

export interface SearchableSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string;
  keywords?: string;
  disabled?: boolean;
}

interface SearchableSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly SearchableSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  allowClear?: boolean;
  clearLabel?: string;
  ariaLabel?: string;
  className?: string;
  buttonClassName?: string;
  menuClassName?: string;
}

/**
 * Combobox pencarian reusable untuk semua form & filter berdata banyak.
 * Mendukung pencarian instan (label, sublabel, keywords), navigasi keyboard,
 * target sentuh nyaman di mobile (>= 44px), dan pseudo-state yang konsisten.
 */
export function SearchableSelect({
  id,
  value,
  onChange,
  options,
  placeholder = "Pilih opsi...",
  searchPlaceholder = "Ketik untuk mencari...",
  emptyText = "Tidak ada data yang cocok.",
  disabled = false,
  allowClear = false,
  clearLabel = "Hapus pilihan",
  ariaLabel,
  className,
  buttonClassName,
  menuClassName,
}: SearchableSelectProps) {
  const autoId = useId();
  const listboxId = `${id ?? autoId}-listbox`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightIndex, setHighlightIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const hay = `${opt.label} ${opt.sublabel ?? ""} ${opt.badge ?? ""} ${opt.keywords ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });

    function onDocMouseDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onDocKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onDocKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onDocKeyDown);
    };
  }, [open]);

  function openMenu() {
    if (disabled) return;
    setQuery("");
    const currentIdx = options.findIndex((o) => o.value === value && !o.disabled);
    setHighlightIndex(currentIdx >= 0 ? currentIdx : 0);
    setOpen(true);
  }

  function handleSelect(nextValue: string) {
    onChange(nextValue);
    setOpen(false);
    setQuery("");
  }

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIndex((prev) =>
        filtered.length === 0 ? 0 : (prev + 1) % filtered.length,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIndex((prev) =>
        filtered.length === 0
          ? 0
          : (prev - 1 + filtered.length) % filtered.length,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = filtered[highlightIndex];
      if (target && !target.disabled) {
        handleSelect(target.value);
      }
    }
  }

  return (
    <div ref={rootRef} className={cn("relative min-w-0", className)}>
      <div className="relative flex items-center">
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-label={ariaLabel}
          onClick={() => (open ? setOpen(false) : openMenu())}
          className={cn(
            "flex min-h-11 w-full items-center justify-between gap-2 rounded-control border border-ink/15 bg-surface-card px-3 py-2 text-left type-secondary text-ink transition-colors duration-150 sm:min-h-10",
            "hover:border-ink/30 active:bg-surface-subtle/60",
            "disabled:cursor-not-allowed disabled:bg-surface-subtle/70 disabled:text-muted disabled:opacity-65",
            open && "border-primary/50 ring-1 ring-primary/20",
            allowClear && selected && !disabled && "pr-16",
            buttonClassName,
          )}
        >
          <span
            className={cn(
              "min-w-0 flex-1 truncate",
              selected ? "font-bold text-ink" : "text-muted",
            )}
            title={selected?.label}
          >
            {selected ? selected.label : placeholder}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 shrink-0 text-muted transition-transform duration-150",
              open && "rotate-180 text-primary",
            )}
          />
        </button>

        {allowClear && selected && !disabled && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange("");
              setQuery("");
            }}
            aria-label={clearLabel}
            title={clearLabel}
            className="absolute right-8 inline-flex size-7 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-subtle hover:text-ink active:scale-95"
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div
          className={cn(
            "absolute left-0 right-0 z-50 mt-1.5 overflow-hidden rounded-panel border border-ink/15 bg-surface-card shadow-lg",
            menuClassName,
          )}
        >
          <div className="flex items-center gap-2 border-b border-ink/10 bg-surface-subtle/40 px-2.5 py-2">
            <Search
              aria-hidden="true"
              className="size-4 shrink-0 text-muted"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlightIndex(0);
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="w-full min-w-0 bg-transparent type-secondary text-ink outline-none placeholder:text-muted"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setHighlightIndex(0);
                  searchInputRef.current?.focus();
                }}
                aria-label="Hapus kata kunci pencarian"
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-subtle hover:text-ink"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            )}
          </div>

          <ul
            id={listboxId}
            role="listbox"
            className="max-h-60 overflow-y-auto overscroll-contain p-1"
          >
            {filtered.length === 0 ? (
              <li className="px-3 py-4 text-center type-meta text-muted">
                {emptyText}
              </li>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === highlightIndex;
                return (
                  <li
                    key={opt.value || "__empty"}
                    role="option"
                    aria-selected={isSelected}
                  >
                    <button
                      type="button"
                      disabled={opt.disabled}
                      onMouseEnter={() => setHighlightIndex(idx)}
                      onClick={() => handleSelect(opt.value)}
                      className={cn(
                        "flex min-h-10 w-full items-start justify-between gap-2 rounded-[calc(var(--radius-control)-2px)] px-2.5 py-2 text-left transition-colors duration-100",
                        opt.disabled
                          ? "cursor-not-allowed opacity-45"
                          : isSelected
                            ? "bg-primary/10 text-primary"
                            : isHighlighted
                              ? "bg-surface-warm/80 text-ink"
                              : "text-ink hover:bg-surface-warm/60",
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate type-secondary font-bold leading-snug">
                          {opt.label}
                        </span>
                        {opt.sublabel && (
                          <span className="mt-0.5 block truncate type-meta text-muted">
                            {opt.sublabel}
                          </span>
                        )}
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5 pt-0.5">
                        {opt.badge && (
                          <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-bold text-ink/80">
                            {opt.badge}
                          </span>
                        )}
                        {isSelected && (
                          <Check
                            aria-hidden="true"
                            className="size-4 text-primary"
                          />
                        )}
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
