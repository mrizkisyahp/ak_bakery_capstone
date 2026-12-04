"use client";

import { SafeImage } from "@/components/ui/safe-image";
import { useState } from "react";
import { siteConfig } from "@/config/site";
import type { SnackItem } from "@/features/landing/types";
import { cn } from "@/lib/cn";
import { MAX_ITEMS_PER_BOX, changeQuantity, countItems, type BoxSelection } from "../lib/custom-box";
import { buildCustomBoxMessage, buildWhatsAppUrl } from "../lib/whatsapp";

export function CustomBoxBuilder({ items}: {items: SnackItem[]}) {
    const [selection, setSelection] = useState<BoxSelection>({});
    const total = countItems(selection);
    const isFull = total >= MAX_ITEMS_PER_BOX;

    function adjust(itemId: string, delta: number) {
        setSelection((current) => changeQuantity(current, itemId, delta));
    }

    return (
        <div>
            <ul className="grid grid-cols-3 gap-x-2 gap-y-6 md:grid-cols-4 xl:grid-cols-8">
                {items.map((item) => {
                    const quantity = selection[item.id] ?? 0;
                    return (
                        <li key={item.id} className="text-center">
                            <div
                                className={cn("rounded-2xl border-2 p-2",
                                    quantity > 0 ? "border-secondary" : "border-primary",
                                )}
                            >
                                <SafeImage src={item.imageUrl} alt="" width={160} height={160} sizes="(min-width: 48rem) 15vw, 30vw" className="aspect-square w-full rounded-xl object-cover" />
                                <p className="type-secondary mt-1">{item.name}</p>
                            </div>

                            <div className="mt-1 flex justify-center">
                                <StepperButton
                                    label={`Kurangi ${item.name}`}
                                    symbol="-"
                                    disabled={quantity === 0}
                                    onClick={() => adjust(item.id, -1)}
                                />

                                <StepperButton
                                    label={`Tambah ${item.name}`}
                                    symbol="+"
                                    disabled={isFull}
                                    onClick={() => adjust(item.id, 1)}
                                />
                            </div>
                        </li>
                    );
                })}
            </ul>

            <p aria-live="polite" className="mt-4 text-right">
                Maksimal item per box: {total}/{MAX_ITEMS_PER_BOX}
            </p>

            {total === 0 ?
                (
                    <button type="button" disabled className="hit-target mt-3 w-full rounded-lg bg-mist font-heading text-ink/50">
                        Pilih minimal 1 item
                    </button>
                ) : (
                    <a
                        href={buildWhatsAppUrl(siteConfig.whatsappNumber, buildCustomBoxMessage(selection, items))}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hit-target type-label mt-3 w-full inline-grid place-items-center rounded-control bg-secondary px-6 text-cream md:w-auto">
                        Pesan snack box via whatsapp
                        <span className="sr-only">
                             (buka di tab baru)
                        </span>
                    </a>
                )
            }
        </div>
    );
}

interface StepperButtonProps {
    label: string;
    symbol: string;
    disabled: boolean;
    onClick: () => void;
}

function StepperButton({ label, symbol, disabled, onClick }: StepperButtonProps) {
    return (
        <button
            type="button"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
            className="hit-target grid place-items-center"
        >
            <span
                aria-hidden="true"
                className={cn("grid size-6 place-items-center rounded-full text-cream",
                    disabled ? "bg-mist" : "bg-primary"
                )}
            >
                {symbol}
            </span>
        </button>
    );
}