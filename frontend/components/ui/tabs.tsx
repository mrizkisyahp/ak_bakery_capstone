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
  icon?: ReactNode;
  content: ReactNode;
}

interface TabsProps {
  label: string;
  tabs: TabItem[];
  defaultTabId: string;
  activeTabId?: string;
  variant?: "pill" | "underline";
  onTabChange?: (tabId: string) => void;
}

export function Tabs({
  label,
  tabs,
  defaultTabId,
  activeTabId,
  variant = "pill",
  onTabChange,
}: TabsProps) {
  const baseId = useId();
  const [internalId, setInternalId] = useState(defaultTabId);
  const selectedId = activeTabId ?? internalId;
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  function selectTab(nextId: string) {
    if (activeTabId === undefined) {
      setInternalId(nextId);
    }
    onTabChange?.(nextId);
  }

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
    selectTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  }

  return (
    <div>
      <div
        role="tablist"
        aria-label={label}
        className={cn(
          "flex overflow-x-auto py-1 scrollbar-none",
          variant === "underline"
            ? "gap-5 border-b border-ink/12 pb-0 sm:gap-6"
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
              data-variant={variant}
              aria-selected={isSelected}
              aria-controls={panelId}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectTab(tab.id)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={cn(
                "hit-target inline-flex shrink-0 items-center gap-2 transition-colors duration-150 active:scale-[0.98]",
                variant === "underline"
                  ? "px-1 pb-3 type-label text-muted hover:text-ink aria-selected:text-primary"
                  : "rounded-full bg-surface-subtle px-4 type-script text-ink hover:bg-surface-warm aria-selected:bg-warning",
              )}
            >
              {tab.icon && (
                <span aria-hidden="true" className="inline-flex shrink-0 items-center">
                  {tab.icon}
                </span>
              )}
              <span>{tab.label}</span>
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
