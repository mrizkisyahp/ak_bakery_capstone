import Link from "next/link";
import { SealNumber } from "@/components/ui/seal-number";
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
  if (totalPages <= 1) return null;

  const pages = Array.from({ length: totalPages }, (_, index) => index + 1);

  return (
    <nav aria-label="Halaman katalog" className="mt-8">
      <ul className="flex justify-center gap-1">
        {pages.map((page) => (
          <li key={page}>
            <Link
              href={buildCatalogHref(category, page)}
              aria-label={`Halaman ${page}`}
              aria-current={page === currentPage ? "page" : undefined}
              className="hit-target grid place-items-center"
            >
              <SealNumber isActive={page === currentPage}>{page}</SealNumber>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
