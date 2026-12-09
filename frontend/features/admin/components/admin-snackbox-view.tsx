"use client";

import { Eye, EyeOff, Package, PackageCheck, Search, X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { SafeImage } from "@/components/ui/safe-image";
import { Tabs, type TabItem } from "@/components/ui/tabs";
import { cn } from "@/lib/cn";
import { formatRupiah } from "@/lib/format";
import { useAdminStore } from "../context/admin-store";
import {
  AdminFeedbackBanner,
  AdminOwnerApprovalNote,
  VisibilitySwitch,
} from "./admin-ui";

type StatusFilter = "semua" | "tampil" | "sembunyi";

function SnackBoxPackagesPanel() {
  const { snackBoxes, toggleSnackBoxVisibility } = useAdminStore();
  const baseId = useId();

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("semua");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    message: string;
    lastToggledId: string | null;
  } | null>(null);

  const publishedCount = useMemo(
    () => snackBoxes.filter((s) => s.isPublished).length,
    [snackBoxes],
  );
  const hiddenCount = snackBoxes.length - publishedCount;
  const hasActiveFilter =
    searchQuery.trim().length > 0 || statusFilter !== "semua";

  const filteredBoxes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return snackBoxes.filter((box) => {
      if (statusFilter === "tampil" && !box.isPublished) return false;
      if (statusFilter === "sembunyi" && box.isPublished) return false;
      if (
        q &&
        !box.name.toLowerCase().includes(q) &&
        !box.contents.some((c) => c.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });
  }, [snackBoxes, searchQuery, statusFilter]);

  function resetFilters() {
    setSearchQuery("");
    setStatusFilter("semua");
  }

  async function handleToggle(snackBoxId: string, allowUndo = true) {
    setBusyId(snackBoxId);
    const res = await toggleSnackBoxVisibility(snackBoxId);
    setBusyId(null);
    setFeedback({
      message: res.message,
      lastToggledId: allowUndo && res.ok ? snackBoxId : null,
    });
  }

  return (
    <div className="space-y-5">
      <section
        aria-label="Ringkasan visibilitas paket snack box"
        className="grid grid-cols-3 gap-2 md:gap-4"
      >
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <PackageCheck
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span>Total</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight text-ink tabular-nums md:type-heading">
            {snackBoxes.length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Paket
            </span>
          </p>
        </div>
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Eye aria-hidden="true" className="size-4 shrink-0 text-success" />
            <span>Ditampilkan</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight text-success tabular-nums md:type-heading">
            {publishedCount}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Paket
            </span>
          </p>
        </div>
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <EyeOff aria-hidden="true" className="size-4 shrink-0 text-muted" />
            <span>Sembunyi</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight text-ink tabular-nums md:type-heading">
            {hiddenCount}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Paket
            </span>
          </p>
        </div>
      </section>

      <AdminFeedbackBanner
        message={feedback?.message ?? null}
        onDismiss={() => setFeedback(null)}
        undoBusy={busyId !== null}
        onUndo={
          feedback?.lastToggledId
            ? () => {
                const targetId = feedback.lastToggledId;
                if (targetId) void handleToggle(targetId, false);
              }
            : undefined
        }
      />

      <div className="space-y-3 rounded-panel border border-ink/15 bg-surface-card p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1">
            <label htmlFor={`${baseId}-search`} className="sr-only">
              Cari nama paket atau isi snack box
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
            />
            <input
              id={`${baseId}-search`}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari paket atau isi box…"
              className="hit-target w-full rounded-control border border-ink/50 bg-surface-card pl-10 pr-11 type-body text-ink placeholder:text-muted"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Hapus pencarian"
                className="hit-target absolute right-0 top-1/2 inline-flex -translate-y-1/2 items-center justify-center rounded-control text-muted hover:text-ink"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Filter status visibilitas paket"
            className="flex flex-wrap gap-2"
          >
            {(
              [
                { id: "semua", label: "Semua" },
                { id: "tampil", label: "Ditampilkan" },
                { id: "sembunyi", label: "Disembunyikan" },
              ] as const
            ).map((opt) => {
              const active = statusFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(opt.id)}
                  className={cn(
                    "hit-target rounded-full px-4 type-secondary font-bold transition-colors duration-150",
                    active
                      ? "bg-primary text-cream"
                      : "bg-surface-subtle text-ink hover:bg-surface-warm",
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {hasActiveFilter && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/12 pt-2.5 type-meta text-muted">
            <span className="tabular-nums">
              Menampilkan{" "}
              <strong className="text-ink">{filteredBoxes.length}</strong> dari{" "}
              {snackBoxes.length} paket
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="font-bold text-primary underline underline-offset-4 hover:text-primary-hover"
            >
              Reset filter
            </button>
          </div>
        )}
      </div>

      {filteredBoxes.length === 0 ? (
        <EmptyState
          title="Paket snack box tidak ditemukan"
          message="Ubah kata kunci pencarian atau setel ulang filter yang aktif."
          action={
            <button
              type="button"
              onClick={resetFilters}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Reset filter
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredBoxes.map((box) => (
            <article
              key={box.id}
              className={cn(
                "flex flex-col gap-4 rounded-panel border p-5",
                box.isPublished
                  ? "border-ink/15 bg-surface-card"
                  : "border-ink/12 bg-surface-subtle",
              )}
            >
              <div className="flex items-start gap-3.5">
                <SafeImage
                  src={box.imageUrl}
                  alt={box.name}
                  width={120}
                  height={120}
                  sizes="72px"
                  className={cn(
                    "size-18 shrink-0 rounded-control border border-ink/12 object-cover",
                    !box.isPublished && "opacity-75",
                  )}
                />
                <div className="min-w-0 flex-1">
                  <h2
                    className={cn(
                      "type-heading",
                      box.isPublished ? "text-ink" : "text-muted",
                    )}
                  >
                    {box.name}
                  </h2>
                  <p className="mt-1 type-label text-primary tabular-nums">
                    {formatRupiah(box.pricePerPiece)} / box
                  </p>
                </div>
              </div>

              <div>
                <p className="type-meta font-bold text-muted">Isi paket</p>
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {box.contents.map((item) => (
                    <li
                      key={item}
                      className={cn(
                        "rounded-full px-2.5 py-0.5 type-meta text-ink",
                        box.isPublished
                          ? "bg-surface-subtle"
                          : "bg-surface-card",
                      )}
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-auto flex items-center justify-between gap-3 border-t border-ink/12 pt-3.5">
                <span className="type-meta text-muted">
                  Status di Landing Page
                </span>
                <VisibilitySwitch
                  checked={box.isPublished}
                  busy={busyId === box.id}
                  label={`Ubah visibilitas ${box.name}`}
                  onToggle={() => handleToggle(box.id, true)}
                />
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function SnackItemsPanel() {
  const { snackItems, toggleSnackItemVisibility } = useAdminStore();
  const baseId = useId();

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("semua");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    message: string;
    lastToggledId: string | null;
  } | null>(null);

  const publishedCount = useMemo(
    () => snackItems.filter((item) => item.isPublished).length,
    [snackItems],
  );
  const hiddenCount = snackItems.length - publishedCount;
  const hasActiveFilter =
    searchQuery.trim().length > 0 || statusFilter !== "semua";

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return snackItems.filter((item) => {
      if (statusFilter === "tampil" && !item.isPublished) return false;
      if (statusFilter === "sembunyi" && item.isPublished) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [snackItems, searchQuery, statusFilter]);

  function resetFilters() {
    setSearchQuery("");
    setStatusFilter("semua");
  }

  async function handleToggle(itemId: string, allowUndo = true) {
    setBusyId(itemId);
    const res = await toggleSnackItemVisibility(itemId);
    setBusyId(null);
    setFeedback({
      message: res.message,
      lastToggledId: allowUndo && res.ok ? itemId : null,
    });
  }

  return (
    <div className="space-y-5">
      <section
        aria-label="Ringkasan visibilitas item isian custom"
        className="grid grid-cols-3 gap-2 md:gap-4"
      >
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Package aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span>Total</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight text-ink tabular-nums md:type-heading">
            {snackItems.length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Item
            </span>
          </p>
        </div>
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Eye aria-hidden="true" className="size-4 shrink-0 text-success" />
            <span>Ditampilkan</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight text-success tabular-nums md:type-heading">
            {publishedCount}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Item
            </span>
          </p>
        </div>
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <EyeOff aria-hidden="true" className="size-4 shrink-0 text-muted" />
            <span>Sembunyi</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight text-ink tabular-nums md:type-heading">
            {hiddenCount}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Item
            </span>
          </p>
        </div>
      </section>

      <AdminFeedbackBanner
        message={feedback?.message ?? null}
        onDismiss={() => setFeedback(null)}
        undoBusy={busyId !== null}
        onUndo={
          feedback?.lastToggledId
            ? () => {
                const targetId = feedback.lastToggledId;
                if (targetId) void handleToggle(targetId, false);
              }
            : undefined
        }
      />

      <div className="space-y-3 rounded-panel border border-ink/15 bg-surface-card p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1">
            <label htmlFor={`${baseId}-item-search`} className="sr-only">
              Cari nama item isian custom
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
            />
            <input
              id={`${baseId}-item-search`}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama item isian…"
              className="hit-target w-full rounded-control border border-ink/50 bg-surface-card pl-10 pr-11 type-body text-ink placeholder:text-muted"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Hapus pencarian"
                className="hit-target absolute right-0 top-1/2 inline-flex -translate-y-1/2 items-center justify-center rounded-control text-muted hover:text-ink"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Filter status visibilitas item isian"
            className="flex flex-wrap gap-2"
          >
            {(
              [
                { id: "semua", label: "Semua" },
                { id: "tampil", label: "Ditampilkan" },
                { id: "sembunyi", label: "Disembunyikan" },
              ] as const
            ).map((opt) => {
              const active = statusFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(opt.id)}
                  className={cn(
                    "hit-target rounded-full px-4 type-secondary font-bold transition-colors duration-150",
                    active
                      ? "bg-primary text-cream"
                      : "bg-surface-subtle text-ink hover:bg-surface-warm",
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {hasActiveFilter && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/12 pt-2.5 type-meta text-muted">
            <span className="tabular-nums">
              Menampilkan{" "}
              <strong className="text-ink">{filteredItems.length}</strong> dari{" "}
              {snackItems.length} item
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="font-bold text-primary underline underline-offset-4 hover:text-primary-hover"
            >
              Reset filter
            </button>
          </div>
        )}
      </div>

      {filteredItems.length === 0 ? (
        <EmptyState
          title="Item isian tidak ditemukan"
          message="Ubah kata kunci pencarian atau setel ulang filter yang aktif."
          action={
            <button
              type="button"
              onClick={resetFilters}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Reset filter
            </button>
          }
        />
      ) : (
        <section
          aria-label="Daftar item isian custom Snack Box"
          className="overflow-hidden rounded-panel border border-ink/15 bg-surface-card"
        >
          <ul className="divide-y divide-ink/12">
            {filteredItems.map((item) => (
              <li
                key={item.id}
                className={cn(
                  "flex items-center justify-between gap-4 px-4 py-3.5 transition-colors duration-150 md:px-5",
                  item.isPublished
                    ? "bg-surface-card hover:bg-surface"
                    : "bg-surface-subtle hover:bg-surface",
                )}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <SafeImage
                    src={item.imageUrl}
                    alt={item.name}
                    width={80}
                    height={80}
                    sizes="48px"
                    className={cn(
                      "size-12 shrink-0 rounded-control border border-ink/12 object-cover",
                      !item.isPublished && "opacity-75",
                    )}
                  />
                  <div className="min-w-0">
                    <h2
                      className={cn(
                        "truncate type-label",
                        item.isPublished ? "text-ink" : "text-muted",
                      )}
                    >
                      {item.name}
                    </h2>
                    <p className="type-meta text-muted">
                      Pilihan isian Custom Snack Box
                    </p>
                  </div>
                </div>

                <VisibilitySwitch
                  checked={item.isPublished}
                  busy={busyId === item.id}
                  label={`Ubah visibilitas item ${item.name}`}
                  onToggle={() => handleToggle(item.id, true)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function AdminSnackBoxView() {
  const tabs: TabItem[] = [
    {
      id: "paket",
      label: "Paket Snack Box",
      content: <SnackBoxPackagesPanel />,
    },
    {
      id: "isian",
      label: "Isian Custom",
      content: <SnackItemsPanel />,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="type-heading text-ink">Visibilitas Snack Box</h1>
        <p className="mt-1 type-secondary text-muted">
          Tentukan paket snack box dan pilihan item isian custom yang tampil di
          Landing Page.
        </p>
      </div>

      <Tabs
        label="Kategori pengelolaan Snack Box"
        tabs={tabs}
        defaultTabId="paket"
        variant="underline"
      />

      <AdminOwnerApprovalNote />
    </div>
  );
}
