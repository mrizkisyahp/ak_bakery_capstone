"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export interface TabItem {
    id: string;
    label: string;
    content: ReactNode;
}

interface TabsProps {
    label: string;
    tabs: TabItem[];
    defaultTabId: string;
}

export function Tabs({ label, tabs, defaultTabId }: TabsProps) {
    const baseId = useId();
    const [selectedId, setSelectedId] = useState(defaultTabId);
    const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

    function handleKeyDown(event: KeyboardEvent, index: number) {
        const last = tabs.length -1;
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
        tabRefs.current[nextTab.id]?.focus();
    }

    return (
        <div>
            <div role="tablist" aria-label={label} className="flex gap-2 overflow-x-auto">
                {tabs.map((tab, index) => {
                    const isSelected = tab.id === selectedId;
                    return (
                        <button
                            key={tab.id}
                            ref={(element) => { tabRefs.current[tab.id] = element; }}
                            id={`${baseId}-${tab.id}-tab`}
                            type="button"
                            role="tab"
                            aria-selected={isSelected}
                            tabIndex={isSelected ? 0 : -1}
                            onClick={() => setSelectedId(tab.id)}
                            onKeyDown={(event) => handleKeyDown(event, index)}
                            className="hit-target shrink-0 rounded-full bg-mist px-4 type-script aria-selected:bg-gold"
                        >
                            {tab.label}
                        </button>
                    );
                })}
            </div>
            {tabs.map((tab) => (
                <div
                    key={tab.id}
                    role="tabpanel"
                    aria-labelledby={`${baseId}-${tab.id}-tab`}
                    hidden={tab.id !== selectedId}
                    className="mt-6"
                >
                    {tab.content}
                </div>
            ))}
        </div>

    );
}