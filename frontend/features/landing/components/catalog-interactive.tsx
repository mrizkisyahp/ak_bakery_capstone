"use client";

import { useId, useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { ExpandableFilterChips } from "@/components/ui/expandable-filter-chips";
import { LabeledDivider } from "@/components/ui/labeled-divider";
import { ClientPaginationBar } from "@/components/ui/pagination-bar";
import { ALL_CATEGORY_SLUG } from "../constants";
import type { Product, ProductCategory } from "../types";
import { ProductRow } from "./product-row";

const PRODUCTS_PER_PAGE = 12;

interface CatalogInteractiveProps {
  initialCategory: string;
  initialPage: number;
  categories: ProductCategory[];
  products: Product[];
}

interface ProductGroup {
  slug: string;
  label: string;
  items: Product[];
}

function buildCatalogUrl(category: string, page: number): string {
  const query = new URLSearchParams();
  if (category !== ALL_CATEGORY_SLUG) query.set("kategori", category);
  if (page > 1) query.set("page", String(page));
  const qs = query.toString();
  return qs ? `/?${qs}#katalog` : "/#katalog";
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

/**
 * Katalog produk interaktif berbasis data SSR ter-cache:
 * perpindahan kategori dan halaman berlangsung instan (<16ms) tanpa RSC round-trip,
 * sembari menjaga URL query (?kategori=...&page=...) tetap sinkron untuk dibagikan/di-refresh.
 */
export function CatalogInteractive({
  initialCategory,
  initialPage,
  categories,
  products,
}: CatalogInteractiveProps) {
  const selectId = useId();
  const [activeCategory, setActiveCategory] = useState(initialCategory);
  const [currentPage, setCurrentPage] = useState(initialPage);

  const chipOptions = useMemo(
    () => categories.map((opt) => ({ value: opt.slug, label: opt.label })),
    [categories],
  );

  const { categoryLabelMap, categorySlugByKey } = useMemo(() => {
    const labelMap = new Map<string, string>();
    const slugMap = new Map<string, string>();
    for (const cat of categories) {
      labelMap.set(cat.slug, cat.label);
      slugMap.set(cat.slug, cat.slug);
      if (cat.id) {
        labelMap.set(cat.id, cat.label);
        slugMap.set(cat.id, cat.slug);
      }
    }
    return { categoryLabelMap: labelMap, categorySlugByKey: slugMap };
  }, [categories]);

  const isAllMode = activeCategory === ALL_CATEGORY_SLUG;

  const filteredProducts = useMemo(() => {
    if (isAllMode) return products;
    return products.filter((product) => {
      const resolvedSlug =
        categorySlugByKey.get(product.category) ?? product.category;
      return resolvedSlug === activeCategory;
    });
  }, [isAllMode, products, categorySlugByKey, activeCategory]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredProducts.length / PRODUCTS_PER_PAGE),
  );
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  const pageItems = useMemo(() => {
    const start = (safePage - 1) * PRODUCTS_PER_PAGE;
    return filteredProducts.slice(start, start + PRODUCTS_PER_PAGE);
  }, [filteredProducts, safePage]);

  const groupedItems = useMemo(
    () => (isAllMode ? groupProductsByCategory(pageItems, categories) : []),
    [isAllMode, pageItems, categories],
  );

  const isFragmentedAllPage =
    isAllMode &&
    groupedItems.length >= 4 &&
    pageItems.length / groupedItems.length < 2;

  function syncUrl(nextCategory: string, nextPage: number) {
    if (typeof window === "undefined") return;
    window.history.replaceState(
      null,
      "",
      buildCatalogUrl(nextCategory, nextPage),
    );
  }

  function handleSelectCategory(slug: string) {
    setActiveCategory(slug);
    setCurrentPage(1);
    syncUrl(slug, 1);
  }

  function handlePageChange(nextPage: number) {
    setCurrentPage(nextPage);
    syncUrl(activeCategory, nextPage);
  }

  return (
    <>
      {categories.length > 0 && (
        <div className="mb-5 md:mb-8">
          {/* Mobile (<768px): dropdown ringkas agar hemat ruang vertikal */}
          <div className="flex items-center justify-between gap-3 md:hidden">
            <label htmlFor={selectId} className="type-script shrink-0">
              Kategori:
            </label>

            <select
              id={selectId}
              value={activeCategory}
              onChange={(event) => handleSelectCategory(event.target.value)}
              className="hit-target max-w-[70%] rounded-control bg-primary px-3 type-script text-cream [&_option]:bg-surface [&_option]:text-ink"
            >
              <option value={ALL_CATEGORY_SLUG}>Semua kategori</option>
              {categories.map((option) => (
                <option key={option.slug} value={option.slug}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          {/* Desktop (>=768px): 7 chip awal + tombol chevron untuk expand sisa chip di bawah */}
          <ExpandableFilterChips
            ariaLabel="Filter kategori produk"
            options={chipOptions}
            value={activeCategory}
            onChange={handleSelectCategory}
            allValue={ALL_CATEGORY_SLUG}
            allLabel="Semua"
            maxVisible={7}
            className="hidden md:block"
          />
        </div>
      )}

      {pageItems.length === 0 ? (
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
              {pageItems.map((product) => (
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

          {totalPages > 1 && (
            <div className="mt-6 md:mt-8">
              <ClientPaginationBar
                ariaLabel="Halaman katalog"
                currentPage={safePage}
                totalItems={filteredProducts.length}
                pageSize={PRODUCTS_PER_PAGE}
                itemLabel="produk"
                onPageChange={handlePageChange}
              />
            </div>
          )}
        </>
      )}
    </>
  );
}
