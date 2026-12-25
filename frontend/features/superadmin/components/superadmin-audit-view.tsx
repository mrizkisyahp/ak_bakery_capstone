"use client";

import {
  ArrowRight,
  ChevronDown,
  Code2,
  Info,
  Lock,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  SearchableSelect,
  type SearchableSelectOption,
} from "@/components/ui/searchable-select";
import { cn } from "@/lib/cn";
import { env } from "@/lib/env";
import {
  fetchSuperadminAuditLogsPage,
  type ServerPaginationMeta,
} from "../api";
import { useSuperadminStore } from "../context/superadmin-store";
import { AUDIT_ACTION_MAP, AUDIT_ENTITY_MAP } from "../lib/audit-labels";
import type {
  AuditActionType,
  AuditModule,
  SuperadminAuditLog,
} from "../types";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";
import {
  DateRangeFilterBar,
  INITIAL_DATE_RANGE,
  type DateRangeFilterState,
} from "./date-range-filter-bar";

const ACTION_LABELS: Record<AuditActionType, string> = {
  CREATE: "Tambah",
  UPDATE: "Ubah",
  DELETE: "Hapus",
  VISIBILITY: "Visibilitas",
  VOID: "Batalkan (Void)",
  DISPATCH: "Kirim Stok",
  REVISE: "Revisi Stok",
  ASSIGN: "Penugasan",
  STATUS: "Status",
  LOGIN: "Login",
};

const MODULE_OPTIONS: AuditModule[] = [
  "Poster Hero",
  "Produk",
  "Snack Box",
  "Testimoni",
  "FAQ",
  "Keuangan",
  "Event & SPG",
  "Stok",
  "Pengguna",
  "Autentikasi",
];

const ROLE_BADGE_LABELS: Record<SuperadminAuditLog["actorRole"], string> = {
  SUPERADMIN: "OWNER",
  ADMIN: "ADMIN",
  SPG: "SPG",
  SYSTEM: "SISTEM",
};

function formatAuditTimeWib(iso: string): { date: string; time: string } {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return { date: iso.slice(0, 10), time: `${iso.slice(11, 19)} WIB` };
  }
  const date = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsed);
  const time = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(parsed);
  return { date, time: `${time} WIB` };
}

export function SuperadminAuditView() {
  const isApiMode = env.dataSource === "api";
  const { todayKey, availableTransactionYears, users, auditLogs, refreshData } =
    useSuperadminStore();

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [actorIdFilter, setActorIdFilter] = useState("all");
  const [moduleFilter, setModuleFilter] = useState("all");
  const [entityTypeFilter, setEntityTypeFilter] = useState("all");
  const [rawActionFilter, setRawActionFilter] = useState("all");
  const [actionFilter, setActionFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [dateRange, setDateRange] =
    useState<DateRangeFilterState>(INITIAL_DATE_RANGE);
  const [expandedId, setExpandedId] = useState<string | null>(
    auditLogs[0]?.id ?? null,
  );

  // Server-side pagination state (mode API)
  const [serverPage, setServerPage] = useState(1);
  const [serverLimit, setServerLimit] = useState(20);
  const [serverSortDir, setServerSortDir] = useState<"asc" | "desc">("desc");
  const [serverRows, setServerRows] = useState<SuperadminAuditLog[]>([]);
  const [serverPagination, setServerPagination] = useState<ServerPaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [serverLoading, setServerLoading] = useState(isApiMode);
  const [serverError, setServerError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const reloadServerPage = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!isApiMode) return;
    let cancelled = false;

    async function load() {
      setServerLoading(true);
      setServerError(null);
      try {
        const res = await fetchSuperadminAuditLogsPage({
          page: serverPage,
          limit: serverLimit,
          actorId: actorIdFilter !== "all" ? actorIdFilter : undefined,
          entityType:
            entityTypeFilter !== "all" ? entityTypeFilter : undefined,
          action: rawActionFilter !== "all" ? rawActionFilter : undefined,
          fromDate: dateRange.fromDate || undefined,
          toDate: dateRange.toDate || undefined,
          sortOrder: serverSortDir,
        });
        if (cancelled) return;
        setServerRows(res.items);
        setServerPagination(res.pagination);
        setExpandedId((prev) => prev ?? res.items[0]?.id ?? null);
      } catch (error) {
        if (cancelled) return;
        setServerError(
          error instanceof Error
            ? error.message
            : "Gagal memuat log audit dari server.",
        );
      } finally {
        if (!cancelled) setServerLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [
    isApiMode,
    serverPage,
    serverLimit,
    actorIdFilter,
    entityTypeFilter,
    rawActionFilter,
    dateRange.fromDate,
    dateRange.toDate,
    serverSortDir,
    reloadTick,
  ]);

  const actorFilterOptions = useMemo<SearchableSelectOption[]>(
    () => [
      { value: "all", label: "Semua pelaku" },
      ...users.map((u) => ({
        value: u.id,
        label: u.fullName,
        sublabel: `@${u.username}`,
        badge: u.role === "SUPERADMIN" ? "OWNER" : u.role,
      })),
    ],
    [users],
  );

  const entityFilterOptions = useMemo<SearchableSelectOption[]>(
    () => [
      { value: "all", label: "Semua objek / modul" },
      ...Object.entries(AUDIT_ENTITY_MAP).map(([code, meta]) => ({
        value: code,
        label: meta.label,
        sublabel: meta.module,
      })),
    ],
    [],
  );

  const actionFilterOptions = useMemo<SearchableSelectOption[]>(
    () => [
      { value: "all", label: "Semua aksi" },
      ...Object.entries(AUDIT_ACTION_MAP).map(([code, meta]) => ({
        value: code,
        label: meta.label,
        sublabel: ACTION_LABELS[meta.actionType],
      })),
    ],
    [],
  );

  const filtered = useMemo(() => {
    if (isApiMode) return serverRows;
    return auditLogs.filter((log) => {
      if (moduleFilter !== "all" && log.module !== moduleFilter) return false;
      if (actionFilter !== "all" && log.action !== actionFilter) return false;
      if (roleFilter !== "all" && log.actorRole !== roleFilter) return false;
      const logDateKey = log.occurredAt.slice(0, 10);
      if (dateRange.fromDate && logDateKey < dateRange.fromDate) return false;
      if (dateRange.toDate && logDateKey > dateRange.toDate) return false;
      return true;
    });
  }, [
    isApiMode,
    serverRows,
    auditLogs,
    moduleFilter,
    actionFilter,
    roleFilter,
    dateRange.fromDate,
    dateRange.toDate,
  ]);

  // Hanya kolom Waktu (WIB) yang mendukung server-side sort; kolom lain dinonaktifkan sort-nya
  const columns: DataTableColumn<SuperadminAuditLog>[] = [
    {
      id: "occurredAt",
      header: "Waktu (WIB)",
      initialWidth: 150,
      serverSortable: true,
      sortValue: (l) => l.occurredAt,
      cell: (l) => {
        const wib = formatAuditTimeWib(l.occurredAt);
        return (
          <div className="tabular-nums">
            <p className="font-bold text-ink">{wib.date}</p>
            <p className="type-meta text-muted">{wib.time}</p>
          </div>
        );
      },
    },
    {
      id: "actor",
      header: "Pelaku",
      initialWidth: 165,
      cell: (l) => (
        <div>
          <p className="font-bold text-ink">{l.actorName}</p>
          <span
            className={cn(
              "mt-0.5 inline-block rounded-full px-2 py-0.5 type-meta font-bold",
              l.actorRole === "SUPERADMIN"
                ? "bg-primary text-cream"
                : l.actorRole === "ADMIN"
                  ? "bg-secondary text-cream"
                  : l.actorRole === "SYSTEM"
                    ? "border border-ink/20 bg-surface-warm text-ink"
                    : "bg-surface-subtle text-ink",
            )}
          >
            {ROLE_BADGE_LABELS[l.actorRole]}
          </span>
        </div>
      ),
    },
    {
      id: "module",
      header: "Modul & Aksi",
      initialWidth: 170,
      cell: (l) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-surface-subtle px-2.5 py-0.5 type-meta font-bold text-ink">
            {l.module}
          </span>
          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 type-meta font-bold",
              l.action === "VOID" || l.action === "DELETE"
                ? "bg-danger text-cream"
                : l.action === "CREATE" || l.action === "DISPATCH"
                  ? "bg-secondary text-cream"
                  : "bg-surface-warm text-ink",
            )}
          >
            {ACTION_LABELS[l.action]}
          </span>
        </div>
      ),
    },
    {
      id: "summary",
      header: "Ringkasan Perubahan",
      initialWidth: 340,
      minWidth: 240,
      cell: (l) => {
        const isOpen = expandedId === l.id;
        return (
          <button
            type="button"
            onClick={() => setExpandedId(isOpen ? null : l.id)}
            aria-expanded={isOpen}
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <div className="min-w-0">
              <p className="font-bold text-ink">{l.summary}</p>
              <p className="mt-0.5 type-meta text-muted">
                Objek: {l.entityName}
              </p>
            </div>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-4 shrink-0 text-primary transition-transform duration-150",
                isOpen && "rotate-180",
              )}
            />
          </button>
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="type-heading text-ink">Audit Log</h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-ink/25 bg-surface-card px-2.5 py-0.5 type-meta font-bold text-ink">
              <Lock aria-hidden="true" className="size-3 text-primary" />
              Hanya Baca (Immutable)
            </span>
          </div>
          <p className="mt-1 hidden type-secondary text-muted sm:block">
            Rekam jejak otomatis setiap perubahan data di panel Owner, Admin,
            dan SPG. Klik baris untuk detail Sebelum → Sesudah.
          </p>
        </div>

        <button
          type="button"
          disabled={isRefreshing || serverLoading}
          onClick={async () => {
            if (isApiMode) {
              reloadServerPage();
              return;
            }
            setIsRefreshing(true);
            try {
              await refreshData();
            } finally {
              setIsRefreshing(false);
            }
          }}
          className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/40 bg-surface-card px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle disabled:opacity-60"
        >
          <RefreshCw
            aria-hidden="true"
            className={cn(
              "size-4",
              (isRefreshing || serverLoading) && "animate-spin",
            )}
          />
          {isRefreshing || serverLoading ? "Memuat…" : "Muat Ulang Log"}
        </button>
      </div>

      {serverError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-danger/35 bg-danger/5 px-4 py-3"
        >
          <p className="type-secondary font-bold text-danger">{serverError}</p>
          <button
            type="button"
            onClick={reloadServerPage}
            className="hit-target rounded-control border border-danger/40 bg-surface-card px-3 type-meta font-bold text-danger hover:bg-danger hover:text-cream"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Catatan SRS AL-04 */}
      <aside className="hidden items-center gap-2.5 rounded-panel border border-warning bg-surface-warm px-4 py-3 text-ink sm:flex">
        <Info aria-hidden="true" className="size-4 shrink-0 text-primary" />
        <p className="type-secondary text-ink">
          <strong>Catatan Audit Log (AL-04):</strong> Log ini mencatat secara
          permanen siapa mengubah apa dan kapan (tidak dapat diubah atau
          dihapus), bukan merupakan bukti persetujuan Owner atas tindakan Admin.
        </p>
      </aside>

      <DateRangeFilterBar
        value={dateRange}
        todayKey={todayKey}
        availableYears={availableTransactionYears}
        onChange={(next) => {
          setDateRange(next);
          setServerPage(1);
        }}
      />

      <SuperadminDataTable
        rows={filtered}
        getRowId={(l) => l.id}
        columns={columns}
        defaultSortColumnId="occurredAt"
        defaultSortDirection="desc"
        defaultPageSize={20}
        caption="Tabel audit log sistem AK Bakery"
        searchPlaceholder="Cari pelaku, objek, ringkasan, atau alasan…"
        searchFilter={
          isApiMode
            ? undefined
            : (l, q) =>
                l.actorName.toLowerCase().includes(q) ||
                l.entityName.toLowerCase().includes(q) ||
                l.summary.toLowerCase().includes(q) ||
                (l.reason?.toLowerCase().includes(q) ?? false)
        }
        server={
          isApiMode
            ? {
                page: serverPagination.page,
                pageSize: serverLimit,
                totalItems: serverPagination.total,
                totalPages: serverPagination.totalPages,
                sortColId: "occurredAt",
                sortDir: serverSortDir,
                loading: serverLoading,
                onPageChange: (nextPage) => setServerPage(nextPage),
                onPageSizeChange: (nextSize) => {
                  setServerLimit(nextSize);
                  setServerPage(1);
                },
                onSortChange: (_colId, dir) => {
                  setServerSortDir(dir);
                  setServerPage(1);
                },
              }
            : undefined
        }
        hasActiveExternalFilters={
          dateRange.preset !== "ALL" ||
          (isApiMode
            ? actorIdFilter !== "all" ||
              entityTypeFilter !== "all" ||
              rawActionFilter !== "all"
            : moduleFilter !== "all" ||
              actionFilter !== "all" ||
              roleFilter !== "all")
        }
        onResetExternalFilters={() => {
          setActorIdFilter("all");
          setEntityTypeFilter("all");
          setRawActionFilter("all");
          setModuleFilter("all");
          setActionFilter("all");
          setRoleFilter("all");
          setDateRange(INITIAL_DATE_RANGE);
          setServerPage(1);
        }}
        expandedRowId={expandedId}
        filterControls={
          isApiMode ? (
            <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
              <SearchableSelect
                ariaLabel="Filter pelaku audit"
                value={actorIdFilter}
                onChange={(next) => {
                  setActorIdFilter(next || "all");
                  setServerPage(1);
                }}
                options={actorFilterOptions}
                placeholder="Semua pelaku"
                searchPlaceholder="Cari nama atau username staf…"
                className="w-full sm:w-52"
              />
              <SearchableSelect
                ariaLabel="Filter objek atau modul audit"
                value={entityTypeFilter}
                onChange={(next) => {
                  setEntityTypeFilter(next || "all");
                  setServerPage(1);
                }}
                options={entityFilterOptions}
                placeholder="Semua objek / modul"
                searchPlaceholder="Cari objek atau modul…"
                className="w-full sm:w-56"
              />
              <SearchableSelect
                ariaLabel="Filter jenis aksi audit"
                value={rawActionFilter}
                onChange={(next) => {
                  setRawActionFilter(next || "all");
                  setServerPage(1);
                }}
                options={actionFilterOptions}
                placeholder="Semua aksi"
                searchPlaceholder="Cari jenis aksi…"
                className="w-full sm:w-60"
              />
            </div>
          ) : (
            <>
              <select
                aria-label="Filter modul audit"
                value={moduleFilter}
                onChange={(e) => setModuleFilter(e.target.value)}
                className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
              >
                <option value="all">Semua modul</option>
                {MODULE_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter jenis aksi"
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
              >
                <option value="all">Semua aksi</option>
                {(Object.keys(ACTION_LABELS) as AuditActionType[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {ACTION_LABELS[key]}
                    </option>
                  ),
                )}
              </select>

              <select
                aria-label="Filter peran pelaku"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
              >
                <option value="all">Semua peran</option>
                <option value="SUPERADMIN">OWNER (Superadmin)</option>
                <option value="ADMIN">ADMIN</option>
                <option value="SPG">SPG</option>
                <option value="SYSTEM">SISTEM (Otomatis)</option>
              </select>
            </>
          )
        }
        renderExpandedRow={(log) => (
          <div className="space-y-3 rounded-control border border-ink/12 bg-surface-card p-3.5">
            <p className="type-meta font-bold text-ink">
              Detail perubahan (Sebelum → Sesudah)
            </p>
            {log.changes.length === 0 ? (
              <p className="type-meta text-muted">Tidak ada rincian field.</p>
            ) : (
              <ul className="space-y-1.5">
                {log.changes.map((diff, idx) => (
                  <li
                    key={`${diff.field}-${idx}`}
                    className="flex flex-wrap items-center gap-2 type-secondary text-ink"
                  >
                    <span className="font-bold">{diff.field}:</span>
                    {diff.before !== null ? (
                      <>
                        <span className="rounded-control bg-surface-subtle px-2 py-0.5 text-muted line-through">
                          {diff.before}
                        </span>
                        <ArrowRight
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-muted"
                        />
                        <span className="rounded-control bg-surface-warm px-2 py-0.5 font-bold text-ink">
                          {diff.after ?? "–"}
                        </span>
                      </>
                    ) : (
                      <span className="rounded-control bg-surface-warm px-2 py-0.5 font-bold text-ink">
                        {diff.after ?? "–"}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {log.reason && (
              <div className="rounded-control border border-warning bg-surface-warm px-3 py-2">
                <p className="type-meta font-bold text-ink">
                  Alasan / Catatan Pelaku:
                </p>
                <p className="mt-0.5 type-secondary text-ink">{log.reason}</p>
              </div>
            )}

            {(log.rawAction || log.rawBefore || log.rawAfter) && (
              <details className="group rounded-control border border-ink/12 bg-surface-subtle/60 px-3 py-2">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 type-meta font-bold text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
                  <span className="inline-flex items-center gap-1.5">
                    <Code2 aria-hidden="true" className="size-3.5" />
                    Lihat Data Teknis (untuk debug)
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className="size-3.5 transition-transform duration-150 group-open:rotate-180"
                  />
                </summary>
                <div className="mt-2.5 space-y-2 border-t border-ink/10 pt-2.5 font-mono text-xs text-ink">
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
                    {log.rawAction && (
                      <span>
                        action: <strong className="text-ink">{log.rawAction}</strong>
                      </span>
                    )}
                    {log.rawEntityType && (
                      <span>
                        entity_type:{" "}
                        <strong className="text-ink">{log.rawEntityType}</strong>
                      </span>
                    )}
                    {log.rawEntityId && (
                      <span>
                        entity_id:{" "}
                        <strong className="text-ink">{log.rawEntityId}</strong>
                      </span>
                    )}
                    {log.operationId && (
                      <span>
                        operation_id:{" "}
                        <strong className="text-ink">{log.operationId}</strong>
                      </span>
                    )}
                  </div>
                  {(log.rawBefore || log.rawAfter) && (
                    <pre className="max-h-56 overflow-auto rounded-control bg-surface-card p-2.5 text-[11px] leading-relaxed text-ink">
                      {JSON.stringify(
                        {
                          before_data: log.rawBefore ?? null,
                          after_data: log.rawAfter ?? null,
                        },
                        null,
                        2,
                      )}
                    </pre>
                  )}
                </div>
              </details>
            )}
          </div>
        )}
      />
    </div>
  );
}
