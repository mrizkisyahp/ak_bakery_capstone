"use client";

import {
  AlertTriangle,
  Bell,
  CalendarDays,
  CircleDollarSign,
  Home,
  Package,
  PackageCheck,
  Plus,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { BrandMark, BrandProfileAvatar } from "@/components/ui/brand-logo";
import { DashboardShellSkeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/cn";
import { useSpgStore } from "../context/spg-store";
import { ProfileDialog } from "./profile-dialog";

interface NavLinkDef {
  href: string;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  exact?: boolean;
}

const PRIMARY_NAV: NavLinkDef[] = [
  { href: "/spg", label: "Dashboard", shortLabel: "Beranda", icon: Home, exact: true },
  { href: "/spg/transaksi", label: "Transaksi", shortLabel: "Transaksi", icon: CircleDollarSign },
  { href: "/spg/stok", label: "Stok Booth", shortLabel: "Stok", icon: Package },
  { href: "/spg/jadwal", label: "Jadwal Event", shortLabel: "Jadwal", icon: CalendarDays },
];

function isRouteActive(pathname: string, item: NavLinkDef): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function SpgShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const {
    profile,
    activeAssignment,
    pendingDeliveriesCount,
    isLoading,
    loadError,
    refreshData,
  } = useSpgStore();
  const [profileOpen, setProfileOpen] = useState(false);

  const isPosPage = pathname === "/spg/penjualan";
  const isNotifPage = pathname === "/spg/notifikasi";

  return (
    <div className="min-h-dvh overflow-x-clip bg-surface-app text-ink md:grid md:grid-cols-[16rem_minmax(0,1fr)]">
      {/* Desktop & Tablet Sidebar (tetap di kiri >= 768px) */}
      <aside className="hidden border-r border-ink/12 bg-surface-card md:sticky md:top-0 md:flex md:h-dvh md:flex-col">
        <div className="flex items-center gap-2.5 border-b border-ink/12 px-5 py-4">
          <Link
            href="/spg"
            className="inline-flex items-center gap-2.5 font-display text-lg font-semibold text-ink"
          >
            <BrandMark size="xs" priority />
            <span>AK BAKERY SPG</span>
          </Link>
        </div>

        {/* Tombol utama Catat Transaksi */}
        <div className="px-4 pt-4">
          {activeAssignment ? (
            <Link
              href="/spg/penjualan"
              className={cn(
                "hit-target flex w-full items-center justify-center gap-2 rounded-control px-4 type-label transition-colors duration-150",
                isPosPage
                  ? "bg-warning text-ink"
                  : "bg-primary text-cream hover:bg-primary-hover",
              )}
            >
              <Plus aria-hidden="true" className="size-5" />
              Catat Transaksi
            </Link>
          ) : (
            <button
              type="button"
              disabled
              title="Belum ada event aktif hari ini"
              className="hit-target flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-control bg-surface-subtle px-4 type-label text-muted"
            >
              <Plus aria-hidden="true" className="size-5" />
              Catat Transaksi
            </button>
          )}
        </div>

        <nav
          aria-label="Navigasi panel SPG"
          className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
        >
          {PRIMARY_NAV.map((item) => {
            const active = isRouteActive(pathname, item);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "hit-target flex items-center gap-3 rounded-control px-3 type-secondary font-bold transition-colors duration-150",
                  active
                    ? "bg-surface-subtle text-primary"
                    : "text-ink hover:bg-surface-subtle",
                )}
              >
                <Icon aria-hidden="true" className="size-5 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}

          <Link
            href="/spg/notifikasi"
            aria-current={isNotifPage ? "page" : undefined}
            className={cn(
              "hit-target flex items-center justify-between gap-3 rounded-control px-3 type-secondary font-bold transition-colors duration-150",
              isNotifPage
                ? "bg-surface-subtle text-primary"
                : "text-ink hover:bg-surface-subtle",
            )}
          >
            <span className="inline-flex items-center gap-3">
              <PackageCheck aria-hidden="true" className="size-5 shrink-0" />
              <span>Terima Barang</span>
            </span>
            {pendingDeliveriesCount > 0 && (
              <span className="rounded-full bg-danger px-2 py-0.5 type-meta font-bold tabular-nums text-cream">
                {pendingDeliveriesCount}
              </span>
            )}
          </Link>
        </nav>

        {/* Footer Sidebar: Profil & Logout */}
        <div className="border-t border-ink/12 p-3">
          {activeAssignment && (
            <p className="mb-2 truncate px-2 type-meta text-muted">
              Aktif: <strong className="text-ink">{activeAssignment.eventName}</strong>
            </p>
          )}
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            className="hit-target flex w-full items-center gap-3 rounded-control px-2.5 py-2 text-left transition-colors duration-150 hover:bg-surface-subtle"
          >
            <BrandProfileAvatar
              size="sm"
              alt={`Foto profil ${profile.fullName}`}
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate type-secondary font-bold text-ink">
                {profile.fullName}
              </span>
              <span className="block truncate type-meta text-muted">
                Profil & keluar
              </span>
            </span>
          </button>
        </div>
      </aside>

      {/* Kolom konten utama */}
      <div className="flex min-w-0 flex-col">
        {/* Top Bar Mobile (< 768px) — disembunyikan di /spg/penjualan karena POS memiliki sticky top header sendiri */}
        {!isPosPage && (
          <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-ink/12 bg-surface-card px-4 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] md:hidden">
          <Link
            href="/spg"
            className="hit-target inline-flex items-center gap-2 font-display text-base font-semibold text-ink"
          >
            <BrandMark size="xs" priority />
            <span>AK BAKERY SPG</span>
          </Link>

          <div className="flex items-center gap-1">
            <Link
              href="/spg/notifikasi"
              aria-label={
                pendingDeliveriesCount > 0
                  ? `Notifikasi konfirmasi stok, ${pendingDeliveriesCount} menunggu`
                  : "Notifikasi konfirmasi stok"
              }
              className="hit-target relative grid place-items-center rounded-control text-ink transition-colors duration-150 hover:bg-surface-subtle"
            >
              <Bell aria-hidden="true" className="size-5" />
              {pendingDeliveriesCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute right-2 top-2 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold leading-4 tabular-nums text-cream"
                >
                  {pendingDeliveriesCount}
                </span>
              )}
            </Link>

            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              aria-label={`Profil ${profile.fullName} dan keluar`}
              className="hit-target grid place-items-center rounded-control text-ink transition-colors duration-150 hover:bg-surface-subtle"
            >
              <BrandProfileAvatar
                size="sm"
                alt={`Foto profil ${profile.fullName}`}
              />
            </button>
          </div>
        </header>
        )}

        <main
          id="konten-utama"
          tabIndex={-1}
          className={cn(
            "mx-auto w-full max-w-6xl flex-1 md:px-8 md:py-8",
            isPosPage ? "px-3 pt-0 pb-6" : "px-4 py-5 pb-24 md:pb-8",
          )}
        >
          {loadError && (
            <div
              role="alert"
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-panel border-2 border-danger bg-surface-card px-4 py-3 text-ink"
            >
              <p className="inline-flex items-center gap-2 type-secondary font-bold text-danger">
                <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
                <span>{loadError}</span>
              </p>
              <button
                type="button"
                onClick={() => void refreshData()}
                className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/25 bg-surface-card px-3 type-meta font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
              >
                <RefreshCw aria-hidden="true" className="size-3.5" />
                Muat ulang
              </button>
            </div>
          )}

          {isLoading ? (
            <DashboardShellSkeleton kpiCount={3} rowCount={4} />
          ) : (
            <div className="content-arrive">{children}</div>
          )}
        </main>

        {/* Bottom Navigation Bar Mobile (tersembunyi di /spg/penjualan agar tidak menabrak sticky POS bar) */}
        {!isPosPage && (
          <nav
            aria-label="Navigasi bawah SPG"
            className="fixed inset-x-0 bottom-0 z-20 rounded-t-2xl bg-primary px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 text-cream shadow-lg md:hidden"
          >
            <div className="mx-auto grid max-w-md grid-cols-5 items-center">
              {PRIMARY_NAV.slice(0, 2).map((item) => {
                const active = isRouteActive(pathname, item);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "hit-target flex flex-col items-center justify-center gap-0.5 rounded-control px-1 py-1 text-center transition-colors duration-150",
                      active
                        ? "bg-cream/20 text-cream"
                        : "text-cream/80 hover:text-cream",
                    )}
                  >
                    <Icon aria-hidden="true" className="size-5" />
                    <span className="text-[11px] font-bold leading-none">
                      {item.shortLabel}
                    </span>
                  </Link>
                );
              })}

              {/* Tombol tengah + (Catat Transaksi) */}
              <div className="flex justify-center">
                {activeAssignment ? (
                  <Link
                    href="/spg/penjualan"
                    aria-label="Catat transaksi baru"
                    className="-mt-7 grid size-14 place-items-center rounded-full bg-warning text-ink shadow-md ring-4 ring-surface-app transition-colors duration-150 hover:bg-warning/90"
                  >
                    <Plus aria-hidden="true" className="size-7 stroke-[2.5]" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled
                    aria-label="Catat transaksi tidak tersedia karena tidak ada event aktif"
                    className="-mt-7 grid size-14 cursor-not-allowed place-items-center rounded-full bg-surface-subtle text-muted shadow-md ring-4 ring-surface-app"
                  >
                    <Plus aria-hidden="true" className="size-7" />
                  </button>
                )}
              </div>

              {PRIMARY_NAV.slice(2, 4).map((item) => {
                const active =
                  isRouteActive(pathname, item) ||
                  (item.href === "/spg/stok" && isNotifPage);
                const showStockBadge =
                  item.href === "/spg/stok" && pendingDeliveriesCount > 0;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "hit-target relative flex flex-col items-center justify-center gap-0.5 rounded-control px-1 py-1 text-center transition-colors duration-150",
                      active
                        ? "bg-cream/20 text-cream"
                        : "text-cream/80 hover:text-cream",
                    )}
                  >
                    <span className="relative">
                      <Icon aria-hidden="true" className="size-5" />
                      {showStockBadge && (
                        <span
                          aria-label={`${pendingDeliveriesCount} kiriman menunggu diterima`}
                          className="absolute -right-2.5 -top-1.5 grid min-w-4 place-items-center rounded-full bg-warning px-1 text-[10px] font-bold leading-4 tabular-nums text-ink ring-2 ring-primary"
                        >
                          {pendingDeliveriesCount}
                        </span>
                      )}
                    </span>
                    <span className="text-[11px] font-bold leading-none">
                      {item.shortLabel}
                    </span>
                  </Link>
                );
              })}
            </div>
          </nav>
        )}
      </div>

      <ProfileDialog open={profileOpen} onClose={() => setProfileOpen(false)} />
    </div>
  );
}
