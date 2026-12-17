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
  const byKey = new Map<string, ProductCategory>();
  for (const cat of categories) {
    byKey.set(cat.slug, cat);
    if (cat.id) byKey.set(cat.id, cat);
  }
  const groups: ProductGroup[] = [];

  for (const product of products) {
    const matched = byKey.get(product.category);
    const groupSlug = matched?.slug ?? product.category;
    const groupLabel = matched?.label ?? product.category;
    const existing = groups.find((group) => group.slug === groupSlug);
    if (existing) {
      existing.items.push(product);
    } else {
      groups.push({
        slug: groupSlug,
        label: groupLabel,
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
    const matchedCategory = categories?.find(
      (item) =>
        item.slug === category ||
        (item.id !== undefined && item.id === category),
    );
    activeCategory = matchedCategory ? matchedCategory.slug : ALL_CATEGORY_SLUG;
    result = await safely(
      () => getProducts(activeCategory, page, matchedCategory?.id),
      "catalog-products",
    );
  }

  const isAllMode = activeCategory === ALL_CATEGORY_SLUG;
  const categoryLabelMap = new Map<string, string>();
  for (const cat of categories ?? []) {
    categoryLabelMap.set(cat.slug, cat.label);
    if (cat.id) categoryLabelMap.set(cat.id, cat.label);
  }
  const groupedItems =
    isAllMode && result
      ? groupProductsByCategory(result.items, categories ?? [])
      : [];

  // Adaptive Grouping UX:
  // Jika dalam 1 halaman terdapat banyak kategori yang hanya berisi 1 produk (terfragmentasi:
  // >= 4 grup kategori dengan rata-rata < 2 produk per grup), tampilkan grid padat terpadu
  // dengan badge kategori di tiap kartu agar tidak membuang ruang kosong vertikal.
  const isFragmentedAllPage =
    isAllMode &&
    groupedItems.length >= 4 &&
    (result?.items.length ?? 0) / groupedItems.length < 2;

  return (
    <Section
      id="katalog"
      title="Katalog"
      subtitle="Seluruh varian roti manis, gurih, dan roti gulung produksi dapur AK Bakery."
    >
      {categories && (
        <div className="mb-5 md:mb-8">
          <CategorySelect current={activeCategory} options={categories} />
        </div>
      )}

      {!result ? (
        <SectionError message="Katalog belum bisa dimuat. Coba muat ulang halaman ini." />
      ) : result.items.length === 0 ? (
        <EmptyState message="Belum ada produk pada kategori ini." />
      ) : (
        <>
          {isAllMode && !isFragmentedAllPage ? (
            <div className="space-y-6 md:space-y-10">
              {groupedItems.map((group) => (
                <div key={group.slug}>
                  <LabeledDivider>{group.label}</LabeledDivider>
                  <ul className="mt-4 grid grid-cols-2 gap-2.5 sm:gap-4 md:mt-6 md:grid-cols-2 md:gap-6 xl:grid-cols-3">
                    {group.items.map((product) => (
                      <li key={product.id}>
                        <ProductRow product={product} headingLevel="h4" />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <ul className="grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-2 md:gap-6 xl:grid-cols-3">
              {result.items.map((product) => (
                <li key={product.id}>
                  <ProductRow
                    product={product}
                    headingLevel="h3"
                    categoryBadge={
                      isFragmentedAllPage
                        ? (categoryLabelMap.get(product.category) ??
                          product.category)
                        : undefined
                    }
                  />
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
