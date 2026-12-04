export function PriceTag({ label }: { label: string }) {
    return (
        <span className="inline-block shadow-tag">
            <span className="shape-brush grid min-w-14 place-items-center bg-primary px-3 py-2 type-label text-cream">
                {label}
            </span>
        </span>
    )
}