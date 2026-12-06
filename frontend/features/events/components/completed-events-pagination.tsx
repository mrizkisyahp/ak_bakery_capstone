import Link from "next/link";
import { SealNumber } from "@/components/ui/seal-number";

interface CompletedEventsPaginationProps {
  currentPage: number;
  totalPages: number;
}

function buildEventPageHref(page: number): string {
  return page <= 1 ? "/event#event-selesai" : `/event?page=${page}#event-selesai`;
}

export function CompletedEventsPagination({
  currentPage,
  totalPages,
}: CompletedEventsPaginationProps) {
  if (totalPages <= 1) return null;

  const pages = Array.from({ length: totalPages }, (_, index) => index + 1);

  return (
    <nav aria-label="Halaman event selesai" className="mt-8">
      <ul className="flex justify-center gap-1">
        {pages.map((page) => (
          <li key={page}>
            <Link
              href={buildEventPageHref(page)}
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
