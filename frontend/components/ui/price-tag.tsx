export function PriceTag({ label }: { label: string }) {
  return (
    <span className="inline-block shrink-0 shadow-tag">
      <span className="shape-brush grid min-w-16 place-items-center bg-primary px-4 py-2.5 type-label tabular-nums text-cream">
        {label}
      </span>
    </span>
  );
}
