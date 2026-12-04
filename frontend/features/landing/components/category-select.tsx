"use client";

import { useRouter } from "next/navigation";
import { useId } from "react";
import type { ProductCategory } from "../types";

interface CategorySelectProps {
    current: string;
    options: ProductCategory[]
}

export function CategorySelect({ current, options }: CategorySelectProps) {
    const router = useRouter();
    const selectId = useId();

    return (
        <div>
            <label htmlFor={selectId} className="type-script mr-6">
                Kategori:
            </label>

            <select
                id={selectId}
                value={current}
                onChange={(event) => router.push(`/?kategori=${encodeURIComponent(event.target.value)}#katalog`)}
                className="hit-target rounded-control bg-primary px-3 type-script text-cream [&_option]:bg-surface [&_option]:text-ink"
            >
                {options.map((option) => (
                    <option key={option.slug} value={option.slug}>
                        {option.label}
                    </option>
                ))}
            </select>
        </div>
    );
}