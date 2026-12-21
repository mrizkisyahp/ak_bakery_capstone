"use client";

import {
  ArrowRight,
  ChevronDown,
  Code2,
  Info,
  Lock,
  RefreshCw,
} from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { useSuperadminStore } from "../context/superadmin-store";
import type {
  AuditActionType,
  AuditModule,
  SuperadminAuditLog,
} from "../types";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";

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
  const { auditLogs, refreshData } = useSuperadminStore();

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [moduleFilter, setModuleFilter] = useState("all");
  const [actionFilter, setActionFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [expandedId, setExpandedId] = useState<string | null>(
    auditLogs[0]?.id ?? null,
  );

  const filtered = useMemo(() => {
    return auditLogs.filter((log) => {
      if (moduleFilter !== "all" && log.module !== moduleFilter) return false;
      if (actionFilter !== "all" && log.action !== actionFilter) return false;
      if (roleFilter !== "all" && log.actorRole !== roleFilter) return false;
      return true;
    });
  }, [auditLogs, moduleFilter, actionFilter, roleFilter]);

  const columns: DataTableColumn<SuperadminAuditLog>[] = [
    {
      id: "occurredAt",
      header: "Waktu (WIB)",
      initialWidth: 150,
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
      sortValue: (l) => l.actorName,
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
      sortValue: (l) => `${l.module}-${l.action}`,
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
      sortValue: (l) => l.entityName,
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
          <p className="mt-1 type-secondary text-muted">
            Rekam jejak otomatis setiap perubahan data di seluruh panel Owner,
            Admin, dan SPG. Klik baris mana pun untuk melihat detail Sebelum →
            Sesudah.
          </p>
        </div>

        <button
          type="button"
          disabled={isRefreshing}
          onClick={async () => {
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
            className={cn("size-4", isRefreshing && "animate-spin")}
          />
          {isRefreshing ? "Memuat…" : "Muat Ulang Log"}
        </button>
      </div>

      {/* Catatan SRS AL-04 */}
      <aside className="flex items-center gap-2.5 rounded-panel border border-warning bg-surface-warm px-4 py-3 text-ink">
        <Info aria-hidden="true" className="size-4 shrink-0 text-primary" />
        <p className="type-secondary text-ink">
          <strong>Catatan Audit Log (AL-04):</strong> Log ini mencatat secara
          permanen siapa mengubah apa dan kapan (tidak dapat diubah atau
          dihapus), bukan merupakan bukti persetujuan Owner atas tindakan Admin.
        </p>
      </aside>

      <SuperadminDataTable
        rows={filtered}
        getRowId={(l) => l.id}
        columns={columns}
        defaultSortColumnId="occurredAt"
        defaultSortDirection="desc"
        caption="Tabel audit log sistem AK Bakery"
        searchPlaceholder="Cari pelaku, objek, ringkasan, atau alasan…"
        searchFilter={(l, q) =>
          l.actorName.toLowerCase().includes(q) ||
          l.entityName.toLowerCase().includes(q) ||
          l.summary.toLowerCase().includes(q) ||
          (l.reason?.toLowerCase().includes(q) ?? false)
        }
        hasActiveExternalFilters={
          moduleFilter !== "all" ||
          actionFilter !== "all" ||
          roleFilter !== "all"
        }
        onResetExternalFilters={() => {
          setModuleFilter("all");
          setActionFilter("all");
          setRoleFilter("all");
        }}
        expandedRowId={expandedId}
        filterControls={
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
              {(Object.keys(ACTION_LABELS) as AuditActionType[]).map((key) => (
                <option key={key} value={key}>
                  {ACTION_LABELS[key]}
                </option>
              ))}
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
