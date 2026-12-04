import type { ReactNode } from 'react';

export function LabeledDivider({ children }: { children: ReactNode }) {
    return (
        <h3 className="flex items-center gap-4 type-heading">
            <span aria-hidden="true" className="h-px flex-1 bg-ink" />
                {children}
            <span aria-hidden="true" className="h-px flex-1 bg-ink" />
        </h3>
    );
}