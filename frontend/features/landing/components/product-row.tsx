import { SafeImage} from "@/components/ui/safe-image";
import { PriceTag } from "@/components/ui/price-tag";
import { formatPriceShort } from "@/lib/format";
import type { Product } from "../types";

export function ProductRow({ product }: { product: Product }) {
    return (
        <article className="grid grid-cols-[8rem_1fr] gap-8">
            <SafeImage
                src={product.imageUrl}
                alt={product.name}
                width={256}
                height={256}
                sizes="128px"
                className="aspect-square rounded-2xl object-cover"
            />

            <div>
                <header className="flex items-start justify-between gap-2 border-b border-ink pb-1">
                    <h3 className="type-heading text-xl">{product.name}</h3>
                </header>

                {product.composition && <p className="type-secondary mt-1 text-ink/60">
                    {product.composition}
                </p>}

                {product.description && <p className="mt-2 line-clamp-3">{product.description}</p>}
            </div>
        </article>
    );
}