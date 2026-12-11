"use client";

import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  Menu,
  RefreshCw,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { NAV_ROLE, type NavItem } from "@/config/navigation";
import { cn } from "@/lib/cn";
import { useSuperadminStore } from "../context/superadmin-store";
import { OwnerAvatarSvg } from "./confirm-dialog";

function isRouteActive(pathname: string, item: NavItem): boolean {
  if (item.href === "/superadmin") {
    return pathname === "/superadmin";
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function groupNavItems(
  items: NavItem[],
): Array<{ group: string; items: NavItem[] }> {
  const map = new Map<string, NavItem[]>();
  for (const item of items) {
    const key = item.group ?? "Menu";
    const list = map.get(key) ?? [];
    list.push(item);
    map.set(key, list);
  }
  return [...map.entries()].map(([group, groupItems]) => ({
    group,
    items: groupItems,
  }));
}

interface SidebarContentProps {
  pathname: string;
  pendingTestimonialCount: number;
  pendingStockReviewCount: number;
  profileFullName: string;
  onNavigate?: () => void;
}

function SuperadminSidebarContent({
  pathname,
  pendingTestimonialCount,
  pendingStockReviewCount,
  profileFullName,
  onNavigate,
}: SidebarContentProps) {
  const mainNavItems = NAV_ROLE.superadmin.filter(
    (item) => item.href !== "/superadmin/pengaturan",
  );
  const grouped = groupNavItems(mainNavItems);
  const isSettingsActive =
    pathname === "/superadmin/pengaturan" ||
    pathname.startsWith("/superadmin/pengaturan/");

  return (
    <>
      <nav
        aria-label="Navigasi panel Owner"
        className="flex-1 space-y-5 overflow-y-auto px-3 py-4"
      >
        {grouped.map((section) => (
          <div key={section.group}>
            <p className="mb-1.5 px-3 type-meta font-bold text-muted">
              {section.group}
            </p>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active = isRouteActive(pathname, item);
                const Icon = item.icon;
                const badgeCount =
                  item.href === "/superadmin/testimoni"
                    ? pendingTestimonialCount
                    : item.href === "/superadmin/stok"
                      ? pendingStockReviewCount
                      : 0;

                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "hit-target flex items-center justify-between gap-3 rounded-control px-3 type-secondary font-bold transition-colors duration-150",
                        active
                          ? "bg-surface-subtle text-primary"
                          : "text-ink hover:bg-surface-subtle",
                      )}
                    >
                      <span className="inline-flex min-w-0 items-center gap-3">
                        <Icon aria-hidden="true" className="size-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {badgeCount > 0 && (
                        <span className="rounded-full bg-warning px-2 py-0.5 type-meta font-bold tabular-nums text-ink">
                          {badgeCount}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}

        <div className="border-t border-ink/12 pt-4">
          <Link
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            onClick={onNavigate}
            className="hit-target flex items-center justify-between gap-2 rounded-control px-3 type-secondary font-bold text-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
          >
            <span>Lihat Landing Page</span>
            <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
            <span className="sr-only"> (buka di tab baru)</span>
          </Link>
        </div>
      </nav>

      {/* Footer Sidebar: Satu-satunya pintu masuk ke Pengaturan Akun & Keluar */}
      <div className="border-t border-ink/12 p-3">
        <Link
          href="/superadmin/pengaturan"
          onClick={onNavigate}
          aria-current={isSettingsActive ? "page" : undefined}
          className={cn(
            "hit-target flex w-full items-center gap-3 rounded-control px-2.5 py-2 text-left transition-colors duration-150",
            isSettingsActive
              ? "bg-surface-subtle text-primary"
              : "text-ink hover:bg-surface-subtle",
          )}
        >
          <OwnerAvatarSvg size="md" />
          <span className="min-w-0 flex-1">
            <span
              className={cn(
                "block truncate type-secondary font-bold",
                isSettingsActive ? "text-primary" : "text-ink",
              )}
            >
              {profileFullName}
            </span>
            <span className="block truncate type-meta text-muted">
              Owner · Pengaturan & keluar
            </span>
          </span>
        </Link>
      </div>
    </>
  );
}

export function SuperadminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const drawerId = useId();
  const drawerRef = useRef<HTMLDialogElement>(null);
  const {
    profile,
    pendingTestimonialCount,
    pendingStockReviewCount,
    isLoading,
    loadError,
    refreshData,
  } = useSuperadminStore();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const totalAlerts = pendingTestimonialCount + pendingStockReviewCount;

  useEffect(() => {
    const dialog = drawerRef.current;
    if (!dialog) return;
    if (drawerOpen && !dialog.open) {
      dialog.showModal();
    } else if (!drawerOpen && dialog.open) {
      dialog.close();
    }
  }, [drawerOpen]);

  return (
    <div className="min-h-dvh bg-surface-app text-ink md:grid md:grid-cols-[16rem_minmax(0,1fr)]">
      {/* Desktop & Tablet Sidebar (>= 768px) */}
      <aside className="hidden border-r border-ink/12 bg-surface-card md:sticky md:top-0 md:flex md:h-dvh md:flex-col">
        <div className="flex items-center gap-2.5 border-b border-ink/12 px-5 py-4">
          <Link
            href="/superadmin"
            className="inline-flex items-center gap-2.5 font-display text-lg font-semibold text-ink"
          >
            <span
              aria-hidden="true"
              className="size-7 rounded-full bg-primary ring-2 ring-warning/60"
            />
            <span>AK BAKERY OWNER</span>
          </Link>
        </div>

        <SuperadminSidebarContent
          pathname={pathname}
          pendingTestimonialCount={pendingTestimonialCount}
          pendingStockReviewCount={pendingStockReviewCount}
          profileFullName={profile.fullName}
        />
      </aside>

      {/* Kolom konten utama */}
      <div className="flex min-w-0 flex-col">
        {/* Top Bar Mobile (< 768px) dengan Burger Menu (tanpa bottom nav) */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-ink/12 bg-surface-card px-4 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] md:hidden">
          <Link
            href="/superadmin"
            className="hit-target inline-flex items-center gap-2 font-display text-base font-semibold text-ink"
          >
            <span
              aria-hidden="true"
              className="size-7 rounded-full bg-primary ring-2 ring-warning/60"
            />
            <span>AK BAKERY OWNER</span>
          </Link>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-expanded={drawerOpen}
            aria-controls={drawerId}
            aria-label={
              totalAlerts > 0
                ? `Buka menu navigasi Owner, ${totalAlerts} item perlu ditinjau`
                : "Buka menu navigasi Owner"
            }
            className="hit-target relative grid place-items-center rounded-control text-ink transition-colors duration-150 hover:bg-surface-subtle"
          >
            <Menu aria-hidden="true" className="size-6" />
            {totalAlerts > 0 && (
              <span
                aria-hidden="true"
                className="absolute right-2 top-2 size-2.5 rounded-full bg-warning ring-2 ring-surface-card"
              />
            )}
          </button>
        </header>

        <main
          id="konten-utama"
          tabIndex={-1}
          className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 md:px-8 md:py-7"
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
                className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/40 bg-surface-card px-3 type-meta font-bold text-ink hover:bg-surface-subtle"
              >
                <RefreshCw aria-hidden="true" className="size-3.5" />
                Muat ulang
              </button>
            </div>
          )}

          {isLoading ? (
            <div
              role="status"
              aria-busy="true"
              className="flex items-center justify-center gap-2.5 rounded-panel border border-ink/15 bg-surface-card px-5 py-12 text-muted"
            >
              <Loader2
                aria-hidden="true"
                className="size-5 shrink-0 animate-spin text-primary"
              />
              <span className="type-secondary font-bold">
                Memuat data panel Owner…
              </span>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {/* Mobile Burger Menu Drawer */}
      <dialog
        ref={drawerRef}
        id={drawerId}
        aria-label="Menu navigasi Owner"
        onCancel={(event) => {
          event.preventDefault();
          setDrawerOpen(false);
        }}
        onClick={(event) => {
          if (event.target === drawerRef.current) setDrawerOpen(false);
        }}
        className="m-0 h-dvh max-h-none w-72 max-w-[85vw] border-r border-ink/12 bg-surface-card p-0 text-ink shadow-[0_8px_24px_rgb(0_0_0/0.16)] backdrop:bg-ink/50"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-ink/12 px-4 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top))]">
            <span className="inline-flex items-center gap-2 font-display text-base font-semibold text-ink">
              <span
                aria-hidden="true"
                className="size-6 rounded-full bg-primary ring-2 ring-warning/60"
              />
              AK BAKERY OWNER
            </span>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Tutup menu navigasi"
              className="hit-target grid place-items-center rounded-control text-muted hover:bg-surface-subtle hover:text-ink"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>

          <SuperadminSidebarContent
            pathname={pathname}
            pendingTestimonialCount={pendingTestimonialCount}
            pendingStockReviewCount={pendingStockReviewCount}
            profileFullName={profile.fullName}
            onNavigate={() => setDrawerOpen(false)}
          />
        </div>
      </dialog>
    </div>
  );
}
