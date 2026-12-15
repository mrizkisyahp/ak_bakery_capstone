import { PriceTag } from "@/components/ui/price-tag";
import { SafeImage } from "@/components/ui/safe-image";
import { cn } from "@/lib/cn";
import { formatPriceShort } from "@/lib/format";
import type { Product } from "../types";

interface ProductRowProps {
  product: Product;
  headingLevel?: "h3" | "h4";
  categoryBadge?: string;
}

export function ProductRow({
  product,
  headingLevel = "h3",
  categoryBadge,
}: ProductRowProps) {
  const isUnavailable = product.isAvailable === false;
  const Heading = headingLevel;

  return (
    <article
      className={cn(
        "grid h-full grid-cols-[6.75rem_minmax(0,1fr)] gap-4 rounded-panel border border-ink/10 bg-surface-card p-3.5 transition-colors duration-150 hover:border-primary/30 sm:grid-cols-[7.5rem_minmax(0,1fr)]",
        isUnavailable && "opacity-80",
      )}
    >
      <SafeImage
        src={product.imageUrl}
        alt={product.name}
        width={256}
        height={256}
        sizes="120px"
        className="aspect-square w-full rounded-control object-cover"
      />

      <div className="flex min-w-0 flex-col">
        <header className="flex items-start justify-between gap-2 border-b border-ink/10 pb-2">
          <div className="min-w-0">
            {categoryBadge && (
              <span className="mb-1 inline-block rounded-full bg-surface-warm px-2 py-0.5 text-[11px] font-bold leading-tight text-primary">
                {categoryBadge}
              </span>
            )}
            <Heading className="type-heading leading-snug text-ink">
              {product.name}
            </Heading>
            {isUnavailable && (
              <span className="mt-1 inline-block rounded-full bg-surface-subtle px-2.5 py-0.5 type-meta font-bold text-muted">
                Stok kosong
              </span>
            )}
          </div>
          <PriceTag label={formatPriceShort(product.price)} />
        </header>

        {product.composition && (
          <p className="mt-2 type-meta font-bold text-secondary">
            {product.composition}
          </p>
        )}

        {product.description && (
          <p className="mt-1.5 line-clamp-3 type-secondary text-muted">
            {product.description}
          </p>
        )}
      </div>
    </article>
  );
}
