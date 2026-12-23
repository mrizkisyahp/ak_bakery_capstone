import { PriceTag } from "@/components/ui/price-tag";
import { cn } from "@/lib/cn";
import { formatPriceShort } from "@/lib/format";
import type { Product } from "../types";
import { ProductGalleryThumb } from "./product-gallery-thumb";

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
        "flex h-full flex-col gap-2.5 rounded-panel border border-ink/10 bg-surface-card p-2.5 transition-colors duration-150 hover:border-primary/30 md:grid md:grid-cols-[7.5rem_minmax(0,1fr)] md:gap-4 md:p-3.5",
        isUnavailable && "opacity-80",
      )}
    >
      <ProductGalleryThumb
        product={product}
        aspectClassName="aspect-4/3 md:aspect-square"
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-col gap-1.5 border-b border-ink/10 pb-2 md:flex-row md:items-start md:justify-between md:gap-2">
          <div className="min-w-0">
            {categoryBadge && (
              <span className="mb-1 inline-block rounded-full bg-surface-warm px-2 py-0.5 text-[10px] font-bold leading-tight text-primary md:text-[11px]">
                {categoryBadge}
              </span>
            )}
            <Heading
              title={product.name}
              className="line-clamp-2 type-label leading-snug text-ink md:line-clamp-none md:type-heading"
            >
              {product.name}
            </Heading>
            {isUnavailable && (
              <span className="mt-1 inline-block rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-bold text-muted md:type-meta">
                Stok kosong
              </span>
            )}
          </div>
          <PriceTag
            label={formatPriceShort(product.price)}
            className="self-start"
          />
        </header>

        {product.composition && (
          <p
            title={product.composition}
            className="mt-1.5 line-clamp-1 type-meta font-bold text-secondary md:mt-2 md:line-clamp-none"
          >
            {product.composition}
          </p>
        )}

        {product.description && (
          <p
            title={product.description}
            className="mt-1.5 hidden line-clamp-3 type-secondary text-muted md:block"
          >
            {product.description}
          </p>
        )}
      </div>
    </article>
  );
}
