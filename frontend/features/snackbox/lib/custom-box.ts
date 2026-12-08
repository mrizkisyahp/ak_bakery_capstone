export const MAX_ITEMS_PER_BOX = 5;

export type BoxSelection = Record<string, number>;

export function countItems(selection: BoxSelection): number {
    return Object.values(selection).reduce((sum, quantity) => sum + quantity, 0);
}

export function changeQuantity(selection: BoxSelection, itemId: string, delta: number): BoxSelection {
    const isAdding = delta > 0;
    if (isAdding && countItems(selection) >= MAX_ITEMS_PER_BOX) return selection;

    const nextQuantity = Math.max(0, (selection[itemId] ?? 0) + delta);
    return { ...selection, [itemId]: nextQuantity };
}