import { LinkPaginationBar } from "@/components/ui/pagination-bar";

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
  return (
    <LinkPaginationBar
      ariaLabel="Halaman event selesai"
      currentPage={currentPage}
      totalPages={totalPages}
      buildHref={buildEventPageHref}
    />
  );
}
