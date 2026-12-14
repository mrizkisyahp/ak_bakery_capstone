import { cn } from "@/lib/cn";

interface SkeletonProps {
  className?: string;
}

/**
 * Blok skeleton dasar dengan animasi shimmer hangat selaras palet AK Bakery.
 */
export function Skeleton({ className }: SkeletonProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "skeleton-shimmer block rounded-control",
        className,
      )}
    />
  );
}

/**
 * Skeleton untuk section Katalog Produk (menjaga geometri baris filter + grid 3 kolom).
 */
export function CatalogSkeleton() {
  return (
    <section
      aria-busy="true"
      aria-label="Memuat katalog produk AK Bakery"
      className="mx-auto max-w-7xl px-4 py-12 md:px-8"
    >
      <Skeleton className="h-8 w-40 rounded-control" />

      {/* Filter chips / dropdown */}
      <div className="mt-6 flex items-center gap-2">
        <Skeleton className="h-11 w-20 rounded-full" />
        <Skeleton className="h-11 w-28 rounded-full" />
        <Skeleton className="hidden h-11 w-28 rounded-full md:block" />
        <Skeleton className="hidden h-11 w-24 rounded-full md:block" />
        <Skeleton className="hidden h-11 w-28 rounded-full md:block" />
      </div>

      {/* Divider label kategori */}
      <div className="mt-8 flex items-center gap-4">
        <Skeleton className="h-6 w-32 rounded-control" />
        <Skeleton className="h-0.5 flex-1 rounded-full" />
      </div>

      {/* Grid produk 1 -> 2 -> 3 kolom */}
      <div className="mt-6 grid gap-8 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <div
            key={index}
            className="flex items-start gap-4 rounded-panel border border-ink/10 bg-surface-card p-3.5"
          >
            <Skeleton className="size-24 shrink-0 rounded-panel md:size-28" />
            <div className="min-w-0 flex-1 space-y-2.5 pt-1">
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-2/3" />
              <Skeleton className="mt-3 h-6 w-24 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * Skeleton untuk Landing Page saat transisi rute publik.
 */
export function LandingPageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Memuat halaman AK Bakery" className="space-y-4">
      {/* Hero Banner */}
      <div className="mx-auto max-w-7xl px-4 pt-6 md:px-8">
        <Skeleton className="aspect-[16/9] w-full rounded-panel md:aspect-[21/9]" />
      </div>

      {/* Best Sellers */}
      <div className="mx-auto max-w-7xl px-4 py-10 md:px-8">
        <Skeleton className="h-8 w-48" />
        <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4 md:gap-6">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="space-y-3 rounded-panel border border-ink/10 bg-surface-card p-3"
            >
              <Skeleton className="aspect-square w-full rounded-control" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3.5 w-1/2" />
            </div>
          ))}
        </div>
      </div>

      <CatalogSkeleton />
    </div>
  );
}

/**
 * Skeleton untuk halaman /event (kalender mingguan + kartu event selesai).
 */
export function EventPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Memuat jadwal dan riwayat event AK Bakery"
      className="mx-auto max-w-7xl space-y-10 px-4 py-10 md:px-8"
    >
      <div className="space-y-3">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
        <div className="flex gap-2 pt-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-16 w-16 shrink-0 rounded-panel" />
          ))}
        </div>
        <div className="grid gap-4 pt-2 md:grid-cols-2">
          <Skeleton className="h-32 w-full rounded-panel" />
          <Skeleton className="h-32 w-full rounded-panel" />
        </div>
      </div>

      <div className="space-y-4">
        <Skeleton className="h-8 w-44" />
        <div className="grid gap-6 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="space-y-3 rounded-panel border border-ink/10 bg-surface-card p-3.5"
            >
              <Skeleton className="aspect-[16/10] w-full rounded-control" />
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-5 w-4/5" />
              <Skeleton className="h-3.5 w-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Skeleton area konten utama untuk Panel Internal (SPG, Admin, Superadmin).
 * Menyerupai struktur nyata: header halaman + 3 KPI cards + toolbar + daftar/tabel.
 */
export function DashboardShellSkeleton({
  kpiCount = 3,
  rowCount = 5,
}: {
  kpiCount?: 3 | 4 | 5;
  rowCount?: number;
}) {
  return (
    <div
      aria-busy="true"
      aria-label="Memuat data panel"
      className="space-y-5"
    >
      {/* Header Judul + Tombol Aksi */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-7 w-52" />
          <Skeleton className="h-4 w-80 max-w-[85vw]" />
        </div>
        <Skeleton className="h-11 w-36 rounded-control" />
      </div>

      {/* Baris KPI Cards */}
      <div
        className={cn(
          "grid gap-2 md:gap-4",
          kpiCount === 5
            ? "grid-cols-1 sm:grid-cols-2 xl:grid-cols-5"
            : kpiCount === 4
              ? "grid-cols-2 xl:grid-cols-4"
              : "grid-cols-3",
        )}
      >
        {Array.from({ length: kpiCount }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-panel border border-ink/12 bg-surface-card p-3 md:p-4"
          >
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="mt-3 h-7 w-28" />
          </div>
        ))}
      </div>

      {/* Toolbar Pencarian & Filter */}
      <div className="rounded-panel border border-ink/12 bg-surface-card p-3.5 md:p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <Skeleton className="h-11 w-full md:max-w-sm" />
          <div className="flex gap-2">
            <Skeleton className="h-11 w-32" />
            <Skeleton className="h-11 w-28" />
          </div>
        </div>
      </div>

      {/* Daftar Baris / Kartu Mobile */}
      <div className="overflow-hidden rounded-panel border border-ink/12 bg-surface-card">
        <div className="hidden border-b border-ink/10 bg-surface-subtle px-4 py-3 md:flex md:items-center md:justify-between">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-20" />
        </div>
        <div className="divide-y divide-ink/10">
          {Array.from({ length: rowCount }).map((_, idx) => (
            <div
              key={idx}
              className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between"
            >
              <div className="flex items-center gap-3 md:w-2/5">
                <Skeleton className="size-11 shrink-0 rounded-control" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
              <div className="flex items-center justify-between gap-4 md:w-1/2">
                <Skeleton className="h-6 w-24 rounded-full" />
                <Skeleton className="h-4 w-24" />
                <div className="flex gap-1.5">
                  <Skeleton className="size-9 rounded-control" />
                  <Skeleton className="size-9 rounded-control" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Skeleton penuh untuk verifikasi sesi awal (InternalAuthGuard) agar tidak
 * terasa seperti kotak spinner melayang kosong.
 */
export function InternalGuardSkeleton({ portalLabel }: { portalLabel: string }) {
  return (
    <div
      aria-busy="true"
      aria-label={`Memverifikasi sesi ${portalLabel}`}
      className="min-h-dvh bg-surface-app md:flex"
    >
      {/* Skeleton Sidebar Desktop */}
      <aside className="hidden md:flex md:w-64 md:shrink-0 md:flex-col md:border-r md:border-ink/12 md:bg-surface-card">
        <div className="flex h-16 items-center gap-3 border-b border-ink/10 px-4">
          <Skeleton className="size-9 rounded-full" />
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-3 w-20" />
          </div>
        </div>
        <div className="flex-1 space-y-3 p-3.5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-10 w-full rounded-control" />
          ))}
        </div>
        <div className="border-t border-ink/10 p-3.5">
          <div className="flex items-center gap-3">
            <Skeleton className="size-10 rounded-full" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-28" />
              <Skeleton className="h-3 w-20" />
            </div>
          </div>
        </div>
      </aside>

      {/* Konten Utama */}
      <div className="flex-1 p-4 md:p-8">
        <div className="mx-auto max-w-6xl">
          <p className="mb-4 type-meta font-bold text-muted">
            Memverifikasi sesi {portalLabel}…
          </p>
          <DashboardShellSkeleton kpiCount={3} rowCount={4} />
        </div>
      </div>
    </div>
  );
}

/**
 * Skeleton untuk formulir ulasan QR (/feedback/[code]).
 */
export function FeedbackFormSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Memuat formulir ulasan event"
      className="overflow-hidden rounded-panel border border-ink/15 bg-surface-card"
    >
      <div className="bg-primary/15 px-5 py-6 md:px-7">
        <Skeleton className="h-3.5 w-36" />
        <Skeleton className="mt-2 h-7 w-64 max-w-full" />
        <Skeleton className="mt-3 h-4 w-48" />
        <Skeleton className="mt-1.5 h-4 w-72 max-w-full" />
      </div>
      <div className="space-y-5 p-5 md:p-7">
        <div className="space-y-2.5">
          <Skeleton className="h-4 w-56" />
          <div className="flex gap-2">
            {Array.from({ length: 5 }).map((_, idx) => (
              <Skeleton key={idx} className="size-11 rounded-control" />
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-11 w-full rounded-control" />
        </div>
        <div className="space-y-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-28 w-full rounded-control" />
        </div>
        <Skeleton className="h-11 w-full rounded-control" />
      </div>
    </div>
  );
}
