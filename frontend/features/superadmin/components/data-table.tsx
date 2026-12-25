"use client";

import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import {
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import { IconCrossfade } from "@/components/ui/icon-crossfade";
import { RubberBandContainer } from "@/components/ui/rubber-band";
import { SmoothExpand } from "@/components/ui/smooth-expand";

export interface DataTableColumn<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  sortValue?: (row: T) => string | number;
  /** Tandai kolom ini dapat diurutkan pada mode server-side pagination */
  serverSortable?: boolean;
  align?: "left" | "right" | "center";
  initialWidth?: number;
  minWidth?: number;
}

export interface DataTableServerControl {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  search?: string;
  sortColId?: string | null;
  sortDir?: "asc" | "desc";
  loading?: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  onSearchChange?: (query: string) => void;
  onSortChange?: (colId: string, dir: "asc" | "desc") => void;
}

export type RowHighlightTone = "default" | "muted" | "warning" | "danger";

interface SuperadminDataTableProps<T> {
  rows: T[];
  getRowId: (row: T) => string;
  columns: DataTableColumn<T>[];
  searchPlaceholder?: string;
  searchFilter?: (row: T, normalizedQuery: string) => boolean;
  filterControls?: ReactNode;
  hasActiveExternalFilters?: boolean;
  onResetExternalFilters?: () => void;
  defaultSortColumnId?: string;
  defaultSortDirection?: "asc" | "desc";
  defaultPageSize?: 5 | 10 | 20 | 50;
  /** Aktifkan mode server-side pagination & filtering agar halaman tidak memuat seluruh database ke memori */
  server?: DataTableServerControl;
  rowHighlight?: (row: T) => RowHighlightTone;
  expandedRowId?: string | null;
  expandedRowIds?: string[];
  renderExpandedRow?: (row: T) => ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  noMatchTitle?: string;
  noMatchDescription?: string;
  caption?: string;
}

const PAGE_SIZE_OPTIONS = [5, 10, 20, 50] as const;

export function SuperadminDataTable<T>({
  rows,
  getRowId,
  columns,
  searchPlaceholder = "Cari data…",
  searchFilter,
  filterControls,
  hasActiveExternalFilters = false,
  onResetExternalFilters,
  defaultSortColumnId,
  defaultSortDirection = "asc",
  defaultPageSize = 10,
  server,
  rowHighlight,
  expandedRowId,
  expandedRowIds,
  renderExpandedRow,
  emptyTitle = "Belum ada data",
  emptyDescription = "Tambahkan data pertama Anda menggunakan tombol di kanan atas.",
  emptyAction,
  noMatchTitle = "Tidak ada data yang cocok",
  noMatchDescription = "Coba ubah kata kunci pencarian atau reset filter aktif.",
  caption,
}: SuperadminDataTableProps<T>) {
  const [searchQuery, setSearchQuery] = useState("");
  const [sortColId, setSortColId] = useState<string | null>(
    defaultSortColumnId ?? null,
  );
  const [sortDir, setSortDir] = useState<"asc" | "desc">(defaultSortDirection);
  const [pageSize, setPageSize] = useState<number>(defaultPageSize);
  const [currentPage, setCurrentPage] = useState(1);

  // Lebar kolom hanya di-pin saat pengguna menarik drag handle agar tabel awal selalu muat di viewport
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>({});

  const dragStateRef = useRef<{
    colId: string;
    startX: number;
    startWidth: number;
    minWidth: number;
  } | null>(null);

  const isServerMode = Boolean(server);
  const activeSearchQuery =
    server && server.onSearchChange ? (server.search ?? "") : searchQuery;
  const normalizedQuery = activeSearchQuery.trim().toLowerCase();
  const activeSortColId = server ? (server.sortColId ?? null) : sortColId;
  const activeSortDir = server ? (server.sortDir ?? "desc") : sortDir;
  const activePageSize = server ? server.pageSize : pageSize;

  const filteredRows = useMemo(() => {
    if (isServerMode) return rows;
    if (!normalizedQuery || !searchFilter) return rows;
    return rows.filter((row) => searchFilter(row, normalizedQuery));
  }, [isServerMode, rows, normalizedQuery, searchFilter]);

  const sortedRows = useMemo(() => {
    if (isServerMode || !activeSortColId) return filteredRows;
    const col = columns.find((c) => c.id === activeSortColId);
    if (!col?.sortValue) return filteredRows;

    const getVal = col.sortValue;
    return [...filteredRows].sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      let cmp = 0;
      if (typeof va === "number" && typeof vb === "number") {
        cmp = va - vb;
      } else {
        cmp = String(va).localeCompare(String(vb), "id", {
          sensitivity: "base",
        });
      }
      return activeSortDir === "asc" ? cmp : -cmp;
    });
  }, [isServerMode, filteredRows, activeSortColId, activeSortDir, columns]);

  const totalItems = server ? server.totalItems : sortedRows.length;
  const totalPages = Math.max(
    1,
    server ? server.totalPages : Math.ceil(totalItems / activePageSize),
  );
  const safePage = Math.min(server ? server.page : currentPage, totalPages);

  const pageRows = useMemo(() => {
    if (isServerMode) return rows;
    const start = (safePage - 1) * activePageSize;
    return sortedRows.slice(start, start + activePageSize);
  }, [isServerMode, rows, sortedRows, safePage, activePageSize]);

  const startItem = totalItems === 0 ? 0 : (safePage - 1) * activePageSize + 1;
  const endItem = Math.min(safePage * activePageSize, totalItems);
  const hasAnyFilter = Boolean(normalizedQuery) || hasActiveExternalFilters;
  const showSearchInput = Boolean(searchFilter || server?.onSearchChange);

  function isColumnSortable(col: DataTableColumn<T>): boolean {
    if (server) {
      return Boolean(server.onSortChange && col.serverSortable);
    }
    return Boolean(col.sortValue);
  }

  function handleSort(col: DataTableColumn<T>) {
    if (!isColumnSortable(col)) return;
    if (server?.onSortChange) {
      const nextDir =
        activeSortColId === col.id && activeSortDir === "desc" ? "asc" : "desc";
      server.onSortChange(col.id, nextDir);
      return;
    }
    if (sortColId === col.id) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortColId(col.id);
      setSortDir("asc");
    }
    setCurrentPage(1);
  }

  function handleSearchInput(next: string) {
    if (server?.onSearchChange) {
      server.onSearchChange(next);
      return;
    }
    setSearchQuery(next);
    setCurrentPage(1);
  }

  function handleResetAllFilters() {
    if (server?.onSearchChange) {
      server.onSearchChange("");
    } else {
      setSearchQuery("");
      setCurrentPage(1);
    }
    onResetExternalFilters?.();
  }

  function handleResizePointerDown(
    event: ReactPointerEvent<HTMLDivElement>,
    col: DataTableColumn<T>,
  ) {
    event.preventDefault();
    event.stopPropagation();
    const th = event.currentTarget.parentElement;
    const startWidth =
      columnWidths[col.id] ?? col.initialWidth ?? th?.offsetWidth ?? 160;
    const minWidth = col.minWidth ?? 96;

    dragStateRef.current = {
      colId: col.id,
      startX: event.clientX,
      startWidth,
      minWidth,
    };

    const handleMove = (moveEvent: PointerEvent) => {
      const state = dragStateRef.current;
      if (!state) return;
      const delta = moveEvent.clientX - state.startX;
      const nextWidth = Math.max(state.minWidth, Math.round(state.startWidth + delta));
      setColumnWidths((prev) => ({ ...prev, [state.colId]: nextWidth }));
    };

    const handleUp = () => {
      dragStateRef.current = null;
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  }

  function handleResizeReset(col: DataTableColumn<T>) {
    setColumnWidths((prev) => {
      const next = { ...prev };
      delete next[col.id];
      return next;
    });
  }

  // Kolom yang dapat diurutkan (untuk kontrol Urutkan di mode mobile)
  const sortableColumns = useMemo(
    () =>
      columns.filter((col) =>
        server
          ? Boolean(server.onSortChange && col.serverSortable)
          : Boolean(col.sortValue),
      ),
    [columns, server],
  );

  // Kasus 1: Koleksi benar-benar kosong (belum ada data dan bukan karena filter / sedang memuat)
  if (
    rows.length === 0 &&
    !hasAnyFilter &&
    !server?.loading
  ) {
    return (
      <div className="rounded-panel border border-ink/15 bg-surface-card px-6 py-12 text-center">
        <h3 className="type-heading text-ink">{emptyTitle}</h3>
        <p className="mx-auto mt-1.5 max-w-md type-secondary text-muted">
          {emptyDescription}
        </p>
        {emptyAction && <div className="mt-5 flex justify-center">{emptyAction}</div>}
      </div>
    );
  }

  return (
    <div className="min-w-0 max-w-full space-y-3">
      {/* Toolbar Pencarian & Filter */}
      <div className="rounded-panel border border-ink/15 bg-surface-card p-3.5 md:p-4">
        <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:justify-between">
          {showSearchInput && (
            <div className="relative flex-1 md:max-w-sm">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
              />
              <input
                type="search"
                value={activeSearchQuery}
                onChange={(e) => handleSearchInput(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="hit-target w-full rounded-control border border-ink/25 bg-surface-card pl-9 pr-9 type-secondary text-ink placeholder:text-muted transition-colors duration-150 focus:border-primary"
              />
              {activeSearchQuery && (
                <button
                  type="button"
                  onClick={() => handleSearchInput("")}
                  aria-label="Hapus kata pencarian"
                  className="hit-target absolute right-0 top-1/2 grid -translate-y-1/2 place-items-center rounded-control text-muted hover:text-ink"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              )}
            </div>
          )}

          {filterControls && (
            <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center [&>select]:w-full [&>select]:min-w-0 sm:[&>select]:w-auto">
              {filterControls}
            </div>
          )}

          {/* Kontrol urutan ringkas khusus mobile (<768px) karena thead tersembunyi */}
          {sortableColumns.length > 0 && (
            <div className="flex items-center gap-2 md:hidden">
              <label className="type-meta font-bold text-muted shrink-0">
                Urutkan:
              </label>
              <select
                aria-label="Urutkan data berdasarkan kolom"
                value={activeSortColId ?? ""}
                onChange={(e) => {
                  const nextId = e.target.value || null;
                  if (server?.onSortChange && nextId) {
                    server.onSortChange(nextId, activeSortDir);
                    return;
                  }
                  setSortColId(nextId);
                  setCurrentPage(1);
                }}
                className="hit-target flex-1 rounded-control border border-ink/50 bg-surface-card px-2.5 type-secondary text-ink"
              >
                {!server && <option value="">Bawaan</option>}
                {sortableColumns.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.header}
                  </option>
                ))}
              </select>
              {activeSortColId && (
                <button
                  type="button"
                  onClick={() => {
                    const nextDir = activeSortDir === "asc" ? "desc" : "asc";
                    if (server?.onSortChange) {
                      server.onSortChange(activeSortColId, nextDir);
                      return;
                    }
                    setSortDir(nextDir);
                  }}
                  aria-label={
                    activeSortDir === "asc"
                      ? "Ubah ke urutan menurun"
                      : "Ubah ke urutan menaik"
                  }
                  title={
                    activeSortDir === "asc"
                      ? "Menaik (A–Z / Kecil–Besar)"
                      : "Menurun (Z–A / Besar–Kecil)"
                  }
                  className="hit-target grid shrink-0 place-items-center rounded-control border border-ink/50 bg-surface-card text-ink hover:bg-surface-subtle"
                >
                  <IconCrossfade
                    active={activeSortDir === "desc"}
                    inactiveIcon={<ArrowUp className="size-4 text-primary" />}
                    activeIcon={<ArrowDown className="size-4 text-primary" />}
                  />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 pt-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <p className="type-meta tabular-nums text-muted">
              Menampilkan{" "}
              <strong className="text-ink">
                {startItem}–{endItem}
              </strong>{" "}
              dari <strong className="text-ink">{totalItems}</strong> data
              {hasAnyFilter ? " (terfilter)" : ""}
            </p>
            {server?.loading && (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1 rounded-full bg-surface-warm px-2 py-0.5 type-meta font-bold text-primary"
              >
                <Loader2 aria-hidden="true" className="size-3 animate-spin" />
                Memuat…
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {hasAnyFilter && (
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="inline-flex items-center gap-1 type-meta font-bold text-primary underline underline-offset-4 hover:text-primary-hover"
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
                Reset filter
              </button>
            )}
            <span className="hidden type-meta text-muted xl:inline">
              Tarik batas kolom untuk mengubah lebar (klik ganda untuk reset)
            </span>
          </div>
        </div>
      </div>

      {/* Tabel Data */}
      {totalItems === 0 && !server?.loading ? (
        <div className="rounded-panel border border-ink/15 bg-surface-card px-6 py-10 text-center">
          <h3 className="type-label text-ink">{noMatchTitle}</h3>
          <p className="mx-auto mt-1 max-w-md type-secondary text-muted">
            {noMatchDescription}
          </p>
          {hasAnyFilter && (
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
              >
                <RotateCcw aria-hidden="true" className="size-4" />
                Reset filter
              </button>
            </div>
          )}
        </div>
      ) : (
        <div
          className={cn(
            "overflow-hidden rounded-panel border border-ink/15 bg-surface-card transition-opacity duration-150",
            server?.loading && "opacity-65",
          )}
        >
          {/* Mobile (<768px): Stacked Card List bebas scroll horizontal dengan rubber band */}
          <RubberBandContainer axis="y" className="md:hidden">
            <div className="divide-y divide-ink/12">
              {pageRows.map((row) => {
                const id = getRowId(row);
                const tone = rowHighlight ? rowHighlight(row) : "default";
                const isExpanded =
                  Boolean(renderExpandedRow) &&
                  (expandedRowId === id ||
                    Boolean(expandedRowIds?.includes(id)));

                return (
                  <MobileDataCard
                    key={id}
                    row={row}
                    columns={columns}
                    tone={tone}
                    isExpanded={isExpanded}
                    renderExpandedRow={renderExpandedRow}
                  />
                );
              })}
            </div>
          </RubberBandContainer>

          {/* Tablet & Desktop (>=768px): Tabel lengkap dengan sort & resize kolom */}
          <div className="hidden max-w-full overflow-x-auto md:block">
            <table className="w-full max-w-full border-collapse text-left">
              {caption && <caption className="sr-only">{caption}</caption>}
              <thead className="border-b border-ink/15 bg-surface-subtle">
                <tr>
                  {columns.map((col) => {
                    const sortable = isColumnSortable(col);
                    const isSorted = activeSortColId === col.id;
                    const ariaSort = sortable
                      ? isSorted
                        ? activeSortDir === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                      : undefined;
                    const width = columnWidths[col.id];

                    return (
                      <th
                        key={col.id}
                        scope="col"
                        aria-sort={ariaSort}
                        style={
                          width
                            ? { width: `${width}px`, minWidth: `${col.minWidth ?? 88}px` }
                            : undefined
                        }
                        className={cn(
                          "relative select-none px-3.5 py-3 type-meta font-bold text-ink",
                          col.align === "right" && "text-right",
                          col.align === "center" && "text-center",
                        )}
                      >
                        {sortable ? (
                          <button
                            type="button"
                            onClick={() => handleSort(col)}
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-control py-0.5 text-ink transition-colors duration-150 hover:text-primary",
                              col.align === "right" && "flex-row-reverse",
                            )}
                          >
                            <span>{col.header}</span>
                            {isSorted ? (
                              activeSortDir === "asc" ? (
                                <ArrowUp
                                  aria-hidden="true"
                                  className="size-3.5 shrink-0 text-primary"
                                />
                              ) : (
                                <ArrowDown
                                  aria-hidden="true"
                                  className="size-3.5 shrink-0 text-primary"
                                />
                              )
                            ) : (
                              <ArrowUpDown
                                aria-hidden="true"
                                className="size-3.5 shrink-0 text-muted"
                              />
                            )}
                          </button>
                        ) : (
                          <span>{col.header}</span>
                        )}

                        {/* Handle ubah lebar kolom — selalu terlihat tanpa harus hover */}
                        <div
                          role="separator"
                          aria-orientation="vertical"
                          aria-label={`Ubah lebar kolom ${col.header}`}
                          title="Tarik untuk mengubah lebar kolom (klik ganda untuk reset)"
                          onPointerDown={(e) => handleResizePointerDown(e, col)}
                          onDoubleClick={() => handleResizeReset(col)}
                          className="group absolute right-0 top-0 bottom-0 flex w-3 cursor-col-resize items-center justify-center"
                        >
                          <span
                            aria-hidden="true"
                            className="h-5 w-0.5 rounded-full bg-ink/25 transition-colors duration-150 group-hover:w-1 group-hover:bg-primary"
                          />
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody className="divide-y divide-ink/10">
                {pageRows.map((row) => {
                  const id = getRowId(row);
                  const tone = rowHighlight ? rowHighlight(row) : "default";
                  const isExpanded =
                    Boolean(renderExpandedRow) &&
                    (expandedRowId === id ||
                      Boolean(expandedRowIds?.includes(id)));

                  return (
                    <TableRowGroup
                      key={id}
                      row={row}
                      columns={columns}
                      tone={tone}
                      isExpanded={isExpanded}
                      renderExpandedRow={renderExpandedRow}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Footer Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/12 bg-surface-subtle px-3 py-2.5 sm:px-4">
            <label className="inline-flex items-center gap-1.5 type-meta text-muted sm:gap-2">
              <span className="hidden sm:inline">Baris per halaman</span>
              <span className="sm:hidden">Baris</span>
              <select
                value={activePageSize}
                onChange={(e) => {
                  const nextSize = Number(e.target.value);
                  if (server) {
                    server.onPageSizeChange(nextSize);
                    return;
                  }
                  setPageSize(nextSize);
                  setCurrentPage(1);
                }}
                className="h-9 rounded-control border border-ink/40 bg-surface-card px-2 type-meta font-bold text-ink"
              >
                {PAGE_SIZE_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <span className="type-meta tabular-nums text-muted">
                <span className="hidden sm:inline">Halaman </span>
                <span className="sm:hidden">Hal </span>
                <strong className="text-ink">{safePage}</strong> / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage <= 1 || Boolean(server?.loading)}
                onClick={() => {
                  const prev = Math.max(1, safePage - 1);
                  if (server) {
                    server.onPageChange(prev);
                    return;
                  }
                  setCurrentPage(prev);
                }}
                aria-label="Halaman sebelumnya"
                className="hit-target grid place-items-center rounded-control border border-ink/30 bg-surface-card text-ink transition-colors duration-150 hover:bg-surface disabled:cursor-not-allowed disabled:opacity-45"
              >
                <ChevronLeft aria-hidden="true" className="size-4" />
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages || Boolean(server?.loading)}
                onClick={() => {
                  const next = Math.min(totalPages, safePage + 1);
                  if (server) {
                    server.onPageChange(next);
                    return;
                  }
                  setCurrentPage(next);
                }}
                aria-label="Halaman berikutnya"
                className="hit-target grid place-items-center rounded-control border border-ink/30 bg-surface-card text-ink transition-colors duration-150 hover:bg-surface disabled:cursor-not-allowed disabled:opacity-45"
              >
                <ChevronRight aria-hidden="true" className="size-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TableRowGroup<T>({
  row,
  columns,
  tone,
  isExpanded,
  renderExpandedRow,
}: {
  row: T;
  columns: DataTableColumn<T>[];
  tone: RowHighlightTone;
  isExpanded: boolean;
  renderExpandedRow?: (row: T) => ReactNode;
}) {
  const rowBgClass =
    tone === "warning"
      ? "bg-surface-warm/70 hover:bg-surface-warm"
      : tone === "danger"
        ? "bg-surface-subtle/80 text-muted hover:bg-surface"
        : tone === "muted"
          ? "bg-surface-subtle/50 hover:bg-surface"
          : "bg-surface-card hover:bg-surface";

  return (
    <>
      <tr className={cn("transition-colors duration-150", rowBgClass)}>
        {columns.map((col) => (
          <td
            key={col.id}
            className={cn(
              "px-3.5 py-3 align-middle type-secondary text-ink",
              col.align === "right" && "text-right tabular-nums",
              col.align === "center" && "text-center",
            )}
          >
            {col.cell(row)}
          </td>
        ))}
      </tr>
      {isExpanded && renderExpandedRow && (
        <tr className="bg-surface-subtle">
          <td colSpan={columns.length} className="px-4 py-3.5">
            {renderExpandedRow(row)}
          </td>
        </tr>
      )}
    </>
  );
}

function MobileDataCard<T>({
  row,
  columns,
  tone,
  isExpanded,
  renderExpandedRow,
}: {
  row: T;
  columns: DataTableColumn<T>[];
  tone: RowHighlightTone;
  isExpanded: boolean;
  renderExpandedRow?: (row: T) => ReactNode;
}) {
  const primaryCol = columns[0];
  const actionsCol = columns.find((col) => col.id === "actions");
  const statusCol = columns.find(
    (col) => col.id === "status" && col.id !== primaryCol?.id,
  );
  const detailCols = columns.filter(
    (col) =>
      col.id !== primaryCol?.id &&
      col.id !== actionsCol?.id &&
      col.id !== statusCol?.id,
  );

  const cardBgClass =
    tone === "warning"
      ? "bg-surface-warm/70"
      : tone === "danger"
        ? "bg-surface-subtle/80"
        : tone === "muted"
          ? "bg-surface-subtle/50"
          : "bg-surface-card";

  return (
    <article className={cn("p-3.5", cardBgClass)}>
      {/* Baris Utama: Identitas + Badge Status */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        {primaryCol && (
          <div className="min-w-0 flex-1 break-words type-secondary text-ink">
            {primaryCol.cell(row)}
          </div>
        )}
        {statusCol && (
          <div className="shrink-0 pt-0.5">{statusCol.cell(row)}</div>
        )}
      </div>

      {/* Grid Detail Atribut (otomatis 2 kolom untuk atribut singkat, 1 kolom penuh untuk teks panjang) */}
      {detailCols.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 border-t border-ink/10 pt-2.5">
          {detailCols.map((col) => {
            const isWideCol =
              detailCols.length === 1 ||
              (col.minWidth ?? 0) >= 200 ||
              (col.initialWidth ?? 0) >= 240;
            return (
              <div
                key={col.id}
                className={cn("min-w-0", isWideCol && "col-span-2")}
              >
                <dt className="type-meta font-bold text-muted">{col.header}</dt>
                <dd className="mt-0.5 break-words type-secondary tabular-nums text-ink">
                  {col.cell(row)}
                </dd>
              </div>
            );
          })}
        </dl>
      )}

      {/* Konten Expand (contoh: rincian periode & SPG atau diff audit log) */}
      {renderExpandedRow && (
        <SmoothExpand open={isExpanded}>
          <div className="mt-3 border-t border-ink/10 pt-3">
            {isExpanded ? renderExpandedRow(row) : null}
          </div>
        </SmoothExpand>
      )}

      {/* Footer Aksi */}
      {actionsCol && (
        <div className="mt-3 flex w-full flex-wrap items-center justify-end gap-2 border-t border-ink/10 pt-2.5">
          {actionsCol.cell(row)}
        </div>
      )}
    </article>
  );
}
