import { LinkPaginationBar } from "@/components/ui/pagination-bar";
import { ALL_CATEGORY_SLUG } from "../constants";

interface CatalogPaginationProps {
  category: string;
  currentPage: number;
  totalPages: number;
}

function buildCatalogHref(category: string, page: number): string {
  const query = new URLSearchParams();
  if (category !== ALL_CATEGORY_SLUG) query.set("kategori", category);
  if (page > 1) query.set("page", String(page));
  const qs = query.toString();
  return qs ? `/?${qs}#katalog` : "/#katalog";
}

export function CatalogPagination({
  category,
  currentPage,
  totalPages,
}: CatalogPaginationProps) {
  return (
    <LinkPaginationBar
      ariaLabel="Halaman katalog"
      currentPage={currentPage}
      totalPages={totalPages}
      buildHref={(page) => buildCatalogHref(category, page)}
    />
  );
}
