import Link from "next/link";
import { SealNumber } from "@/components/ui/seal-number";

interface CatalogPaginationProps {
    category: string;
    currentPage: number;
    totalPages: number;
}

function buildCatalogHref(category: string, page: number): string {
    const query = new URLSearchParams({ kategori: category, page: String(page) });
    return `/?${query}#katalog`;
}

export function CatalogPagination({ category, currentPage, totalPages }: CatalogPaginationProps) {
    const pages = Array.from({ length: totalPages }, (_, index) =>index + 1);

    return (
        <nav aria-label="Halaman katalog" className="mt-6">
            <ul className="flex justify-center">
                {pages.map((page) => (
                    <li key={page}>
                        <Link
                            href={buildCatalogHref(category, page)}
                            aria-label={`Halaman ${page}`}
                            aria-current={page === currentPage ? "page" : undefined}
                            className="hit-target grid place-items-center"
                        >
                            <SealNumber isActive={page === currentPage}>
                                {page}
                            </SealNumber>
                        </Link>
                    </li>
                ))}
            </ul>
        </nav>
    );
}