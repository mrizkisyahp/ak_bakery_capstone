import { PriceTag } from "@/components/ui/price-tag";
import { SafeImage } from "@/components/ui/safe-image";
import { formatPriceShort } from "@/lib/format";
import type { Product } from "../types";

interface ProductRowProps {
  product: Product;
  headingLevel?: "h3" | "h4";
}

export function ProductRow({
  product,
  headingLevel = "h3",
}: ProductRowProps) {
  const isUnavailable = product.isAvailable === false;
  const Heading = headingLevel;

  return (
    <article className="grid grid-cols-[8rem_minmax(0,1fr)] gap-4 md:gap-6">
      <SafeImage
        src={product.imageUrl}
        alt={product.name}
        width={256}
        height={256}
        sizes="128px"
        className="aspect-square size-32 rounded-2xl object-cover"
      />

      <div className="min-w-0">
        <header className="flex items-start justify-between gap-2 border-b border-ink/20 pb-2">
          <div className="min-w-0">
            <Heading className="type-heading">{product.name}</Heading>
            {isUnavailable && (
              <span className="mt-1 inline-block rounded-full bg-surface-subtle px-2.5 py-0.5 type-meta text-muted">
                Stok kosong
              </span>
            )}
          </div>
          <PriceTag label={formatPriceShort(product.price)} />
        </header>

        {product.composition && (
          <p className="mt-2 type-secondary text-muted">
            {product.composition}
          </p>
        )}

        {product.description && (
          <p className="mt-2 line-clamp-3">{product.description}</p>
        )}
      </div>
    </article>
  );
}
