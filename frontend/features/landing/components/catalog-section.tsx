import { Section } from "@/components/shared/section";
import { SectionError } from "@/components/shared/section-error";
import { getProductCategories, getProducts, safely } from "../api";
import { DEFAULT_CATEGORY } from "../constants";
import { CatalogPagination } from "./catalog-pagination";
import { CategorySelect } from "./category-select";
import { ProductRow } from "./product-row";

interface CatalogSectionProps {
    category: string;
    page: number;
}

export async function CatalogSection({ category, page}: CatalogSectionProps) {
    const categories = await safely(() => getProductCategories());
    const activeCategory = categories?.find((item) => item.slug === category)?.slug ?? DEFAULT_CATEGORY;
    const result = await safely(() => getProducts(activeCategory, page));

    return (
        <Section
         id="katalog"
         title="Katalog"
         action={categories && <CategorySelect current={activeCategory} options={categories} />}
        >
            {!result ? (
                <SectionError message="Katalog belum bisa dimuat. Coba muat ulang halaman." />
            ) : result.items.length === 0 ? (
                <SectionError message="Belum ada produk pada kategori ini" />
            ) : (
                <>
                    <ul className="grid gap-8 md:grid-cols-2 xl:grid-cols-3">
                        {result.items.map((product) => (
                            <li key={product.id}>
                                <ProductRow product={product} />
                            </li>
                        ))}
                    </ul>

                    <CatalogPagination category={activeCategory} currentPage={result.page} totalPages={result.totalPages} />
                </>
            )
        }
        </Section>
    );
}