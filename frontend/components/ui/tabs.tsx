"use client";

import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { cn } from "@/lib/cn";

export interface TabItem {
  id: string;
  label: string;
  content: ReactNode;
}

interface TabsProps {
  label: string;
  tabs: TabItem[];
  defaultTabId: string;
  variant?: "pill" | "underline";
  onTabChange?: (tabId: string) => void;
}

export function Tabs({
  label,
  tabs,
  defaultTabId,
  variant = "pill",
  onTabChange,
}: TabsProps) {
  const baseId = useId();
  const [selectedId, setSelectedId] = useState(defaultTabId);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  function handleKeyDown(event: KeyboardEvent, index: number) {
    const last = tabs.length - 1;
    const targets: Record<string, number | undefined> = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    };

    const nextIndex = targets[event.key];
    if (nextIndex === undefined) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    setSelectedId(nextTab.id);
    onTabChange?.(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  }

  return (
    <div>
      <div
        role="tablist"
        aria-label={label}
        className={cn(
          "flex overflow-x-auto scrollbar-none",
          variant === "underline"
            ? "gap-6 border-b border-ink/12"
            : "gap-2",
        )}
      >
        {tabs.map((tab, index) => {
          const isSelected = tab.id === selectedId;
          const tabId = `${baseId}-${tab.id}-tab`;
          const panelId = `${baseId}-${tab.id}-panel`;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                tabRefs.current[tab.id] = element;
              }}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={panelId}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => {
                setSelectedId(tab.id);
                onTabChange?.(tab.id);
              }}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={cn(
                "hit-target shrink-0 transition-colors duration-150",
                variant === "underline"
                  ? "px-1 pb-2.5 type-label text-muted hover:text-ink aria-selected:text-ink"
                  : "rounded-full bg-surface-subtle px-4 type-script text-ink hover:bg-surface-warm aria-selected:bg-warning",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      {tabs.map((tab) => {
        const tabId = `${baseId}-${tab.id}-tab`;
        const panelId = `${baseId}-${tab.id}-panel`;
        return (
          <div
            key={tab.id}
            id={panelId}
            role="tabpanel"
            aria-labelledby={tabId}
            hidden={tab.id !== selectedId}
            className="mt-5"
          >
            {tab.content}
          </div>
        );
      })}
    </div>
  );
}
