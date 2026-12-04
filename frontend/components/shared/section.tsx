import type { ReactNode } from "react";

interface SectionProps {
    id: string;
    title: string;
    action?: ReactNode;
    children: ReactNode;
}

export function Section({ id, title, action, children }: SectionProps) {
    const titleId = `${id}-title`;
    return (
        <section id={id} aria-labelledby={titleId} className="px-4 py-12 md:px-8 md:py-16">
            <div className="flex items-center justify-between gap-4">
                <h2 id={titleId} className="type-display">
                    {title}
                </h2>
                {action}
            </div>

            <div className="mt-6">
                {children}
            </div>
        </section>
    );
}