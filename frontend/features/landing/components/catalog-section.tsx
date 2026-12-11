import { EmptyState } from "@/components/shared/empty-state";
import { Section } from "@/components/shared/section";
import { SectionError } from "@/components/shared/section-error";
import { LabeledDivider } from "@/components/ui/labeled-divider";
import { getProductCategories, getProducts, safely } from "../api";
import { ALL_CATEGORY_SLUG } from "../constants";
import type { Product, ProductCategory } from "../types";
import { CatalogPagination } from "./catalog-pagination";
import { CategorySelect } from "./category-select";
import { ProductRow } from "./product-row";

interface CatalogSectionProps {
  category: string;
  page: number;
}

interface ProductGroup {
  slug: string;
  label: string;
  items: Product[];
}

function groupProductsByCategory(
  products: Product[],
  categories: ProductCategory[],
): ProductGroup[] {
  const labelBySlug = new Map(categories.map((cat) => [cat.slug, cat.label]));
  const groups: ProductGroup[] = [];

  for (const product of products) {
    const existing = groups.find((group) => group.slug === product.category);
    if (existing) {
      existing.items.push(product);
    } else {
      groups.push({
        slug: product.category,
        label: labelBySlug.get(product.category) ?? product.category,
        items: [product],
      });
    }
  }

  return groups;
}

export async function CatalogSection({ category, page }: CatalogSectionProps) {
  let categories: ProductCategory[] | null;
  let activeCategory: string;
  let result: Awaited<ReturnType<typeof getProducts>> | null;

  if (category === ALL_CATEGORY_SLUG) {
    // Sesuai MED-06: paralelkan fetch kategori + produk default tanpa waterfall 2 langkah
    const [fetchedCategories, fetchedProducts] = await Promise.all([
      safely(() => getProductCategories(), "catalog-categories"),
      safely(() => getProducts(ALL_CATEGORY_SLUG, page), "catalog-products"),
    ]);
    categories = fetchedCategories;
    activeCategory = ALL_CATEGORY_SLUG;
    result = fetchedProducts;
  } else {
    categories = await safely(
      () => getProductCategories(),
      "catalog-categories",
    );
    const isValidCategory = Boolean(
      categories?.some((item) => item.slug === category),
    );
    activeCategory = isValidCategory ? category : ALL_CATEGORY_SLUG;
    result = await safely(
      () => getProducts(activeCategory, page),
      "catalog-products",
    );
  }

  const isAllMode = activeCategory === ALL_CATEGORY_SLUG;

  return (
    <Section id="katalog" title="Katalog">
      {categories && (
        <div className="mb-8">
          <CategorySelect current={activeCategory} options={categories} />
        </div>
      )}

      {!result ? (
        <SectionError message="Katalog belum bisa dimuat. Coba muat ulang halaman ini." />
      ) : result.items.length === 0 ? (
        <EmptyState message="Belum ada produk pada kategori ini." />
      ) : (
        <>
          {isAllMode ? (
            <div className="space-y-10">
              {groupProductsByCategory(result.items, categories ?? []).map(
                (group) => (
                  <div key={group.slug}>
                    <LabeledDivider>{group.label}</LabeledDivider>
                    <ul className="mt-6 grid gap-8 md:grid-cols-2 xl:grid-cols-3">
                      {group.items.map((product) => (
                        <li key={product.id}>
                          <ProductRow product={product} headingLevel="h4" />
                        </li>
                      ))}
                    </ul>
                  </div>
                ),
              )}
            </div>
          ) : (
            <ul className="grid gap-8 md:grid-cols-2 xl:grid-cols-3">
              {result.items.map((product) => (
                <li key={product.id}>
                  <ProductRow product={product} headingLevel="h3" />
                </li>
              ))}
            </ul>
          )}

          <CatalogPagination
            category={activeCategory}
            currentPage={result.page}
            totalPages={result.totalPages}
          />
        </>
      )}
    </Section>
  );
}
