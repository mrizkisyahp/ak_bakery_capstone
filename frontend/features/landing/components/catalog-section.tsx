import { Section } from "@/components/shared/section";
import { SectionError } from "@/components/shared/section-error";
import {
  getAllPublishedProducts,
  getProductCategories,
  safely,
} from "../api";
import { ALL_CATEGORY_SLUG } from "../constants";
import { CatalogInteractive } from "./catalog-interactive";

interface CatalogSectionProps {
  category: string;
  page: number;
}

export async function CatalogSection({ category, page }: CatalogSectionProps) {
  // Fetch paralel ter-cache 1x di server: bebas waterfall & membuat klik kategori/halaman instan (0ms)
  const [categories, products] = await Promise.all([
    safely(() => getProductCategories(), "catalog-categories"),
    safely(() => getAllPublishedProducts(), "catalog-products"),
  ]);

  const matchedCategory = categories?.find(
    (item) =>
      item.slug === category ||
      (item.id !== undefined && item.id === category),
  );
  const activeCategory = matchedCategory
    ? matchedCategory.slug
    : ALL_CATEGORY_SLUG;

  return (
    <Section
      id="katalog"
      title="Katalog"
      subtitle="Seluruh varian roti manis, gurih, dan roti gulung produksi dapur AK Bakery."
    >
      {!products ? (
        <SectionError message="Katalog belum bisa dimuat. Coba muat ulang halaman ini." />
      ) : (
        <CatalogInteractive
          initialCategory={activeCategory}
          initialPage={page}
          categories={categories ?? []}
          products={products}
        />
      )}
    </Section>
  );
}
