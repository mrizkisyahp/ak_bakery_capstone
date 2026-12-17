"use client";

import {
  CalendarDays,
  Eye,
  EyeOff,
  Loader2,
  MapPin,
  QrCode,
  Search,
  X,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { ClientPaginationBar } from "@/components/ui/pagination-bar";
import { SafeImage } from "@/components/ui/safe-image";
import {
  QrPosterModal,
  type QrPosterTarget,
} from "@/features/feedback/components/qr-poster-modal";
import { formatEventDateRangeShort } from "@/features/spg/lib/format-spg";
import { cn } from "@/lib/cn";
import { env } from "@/lib/env";
import { createAdminEventFeedbackLink } from "../api";
import { useAdminStore } from "../context/admin-store";
import type { AdminEventItem } from "../types";
import {
  AdminFeedbackBanner,
  AdminOwnerApprovalNote,
  VisibilitySwitch,
} from "./admin-ui";

type StatusFilter = "semua" | "tampil" | "sembunyi";
type EventTimelineStatus = "berlangsung" | "akan-datang" | "selesai";

function getEventTimelineStatus(
  event: AdminEventItem,
  todayKey: string,
): EventTimelineStatus {
  const startKey = event.startsAt.slice(0, 10);
  const endKey = event.endsAt.slice(0, 10);
  if (todayKey >= endKey) return "selesai";
  if (todayKey >= startKey && todayKey < endKey) return "berlangsung";
  return "akan-datang";
}

const TIMELINE_META: Record<
  EventTimelineStatus,
  { label: string; badgeClass: string }
> = {
  berlangsung: { label: "Berlangsung", badgeClass: "bg-info text-cream" },
  "akan-datang": { label: "Akan datang", badgeClass: "bg-warning text-ink" },
  selesai: { label: "Selesai", badgeClass: "bg-surface-subtle text-muted" },
};

const EVENTS_PAGE_SIZE = 8;

export function AdminEventsView() {
  const { todayKey, events, toggleEventVisibility } = useAdminStore();
  const baseId = useId();
  const confirmDialogRef = useRef<HTMLDialogElement>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("semua");
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    message: string;
    lastToggledId: string | null;
  } | null>(null);
  const [pendingHideEvent, setPendingHideEvent] =
    useState<AdminEventItem | null>(null);
  const [qrTarget, setQrTarget] = useState<QrPosterTarget | null>(null);
  const [qrBusyId, setQrBusyId] = useState<string | null>(null);
  const [generatedCodes, setGeneratedCodes] = useState<Record<string, string>>(
    {},
  );

  async function handleOpenEventQr(ev: AdminEventItem) {
    const existingCode =
      generatedCodes[ev.id] ?? ev.feedbackPublicCode ?? null;
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    const slug = ev.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    if (existingCode) {
      setQrTarget({
        heading: `QR Feedback — ${ev.name}`,
        subtitle: `${ev.location} · ${formatEventDateRangeShort(ev.startsAt, ev.endsAt)}`,
        url: `${origin}/feedback/${existingCode}`,
        fileSlug: `qr-event-${slug || ev.id}`,
        badgeLabel: "Terkunci ke Event",
      });
      return;
    }

    if (env.dataSource === "mock") {
      const mockCode = `akb-${slug.slice(0, 20) || ev.id.slice(0, 8)}`;
      setGeneratedCodes((prev) => ({ ...prev, [ev.id]: mockCode }));
      setQrTarget({
        heading: `QR Feedback — ${ev.name}`,
        subtitle: `${ev.location} · ${formatEventDateRangeShort(ev.startsAt, ev.endsAt)}`,
        url: `${origin}/feedback/${mockCode}`,
        fileSlug: `qr-event-${slug || ev.id}`,
        badgeLabel: "Terkunci ke Event",
      });
      return;
    }

    if (!ev.latestPeriodId) {
      setFeedback({
        message: `Event "${ev.name}" belum memiliki periode aktif untuk dibuatkan QR Feedback.`,
        lastToggledId: null,
      });
      return;
    }

    setQrBusyId(ev.id);
    try {
      const code = await createAdminEventFeedbackLink(ev.latestPeriodId);
      setGeneratedCodes((prev) => ({ ...prev, [ev.id]: code }));
      setQrTarget({
        heading: `QR Feedback — ${ev.name}`,
        subtitle: `${ev.location} · ${formatEventDateRangeShort(ev.startsAt, ev.endsAt)}`,
        url: `${origin}/feedback/${code}`,
        fileSlug: `qr-event-${slug || ev.id}`,
        badgeLabel: "Terkunci ke Event",
      });
    } catch (error) {
      setFeedback({
        message:
          error instanceof Error
            ? error.message
            : "Gagal membuat tautan QR event. Silakan coba lagi.",
        lastToggledId: null,
      });
    } finally {
      setQrBusyId(null);
    }
  }

  useEffect(() => {
    const dialog = confirmDialogRef.current;
    if (!dialog) return;
    if (pendingHideEvent && !dialog.open) {
      dialog.showModal();
    } else if (!pendingHideEvent && dialog.open) {
      dialog.close();
    }
  }, [pendingHideEvent]);

  const publishedCount = useMemo(
    () => events.filter((e) => e.isPublished).length,
    [events],
  );
  const hiddenCount = events.length - publishedCount;

  const hasActiveFilter =
    searchQuery.trim().length > 0 || statusFilter !== "semua";

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((ev) => {
      if (statusFilter === "tampil" && !ev.isPublished) return false;
      if (statusFilter === "sembunyi" && ev.isPublished) return false;
      if (
        q &&
        !ev.name.toLowerCase().includes(q) &&
        !ev.location.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [events, searchQuery, statusFilter]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredEvents.length / EVENTS_PAGE_SIZE),
  );
  const safePage = Math.min(page, totalPages);
  const paginatedEvents = useMemo(
    () =>
      filteredEvents.slice(
        (safePage - 1) * EVENTS_PAGE_SIZE,
        safePage * EVENTS_PAGE_SIZE,
      ),
    [filteredEvents, safePage],
  );

  function resetFilters() {
    setSearchQuery("");
    setStatusFilter("semua");
    setPage(1);
  }

  async function executeToggle(eventId: string, allowUndo = true) {
    setBusyId(eventId);
    const res = await toggleEventVisibility(eventId);
    setBusyId(null);
    setFeedback({
      message: res.message,
      lastToggledId: allowUndo && res.ok ? eventId : null,
    });
  }

  function handleRequestToggle(ev: AdminEventItem) {
    const timeline = getEventTimelineStatus(ev, todayKey);
    if (ev.isPublished && timeline === "berlangsung") {
      setPendingHideEvent(ev);
      return;
    }
    void executeToggle(ev.id, true);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="type-heading text-ink">Visibilitas Event</h1>
        <p className="mt-1 type-secondary text-muted">
          Atur event bazar yang tampil pada section Event di Landing Page dan
          halaman jadwal publik.
        </p>
      </div>

      {/* Ringkasan KPI 1 baris sejajar di mobile maupun desktop */}
      <section
        aria-label="Ringkasan visibilitas event"
        className="grid grid-cols-3 gap-2 md:gap-4"
      >
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <CalendarDays
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span>Total</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight text-ink tabular-nums md:type-heading">
            {events.length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Event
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
              Event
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
              Event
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
                if (targetId) void executeToggle(targetId, false);
              }
            : undefined
        }
      />

      {/* Pencarian & Filter */}
      <div className="space-y-3 rounded-panel border border-ink/15 bg-surface-card p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1">
            <label htmlFor={`${baseId}-search`} className="sr-only">
              Cari nama atau lokasi event
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
            />
            <input
              id={`${baseId}-search`}
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nama atau lokasi event…"
              className="hit-target w-full rounded-control border border-ink/50 bg-surface-card pl-10 pr-11 type-body text-ink placeholder:text-muted"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setPage(1);
                }}
                aria-label="Hapus pencarian"
                className="hit-target absolute right-0 top-1/2 inline-flex -translate-y-1/2 items-center justify-center rounded-control text-muted hover:text-ink"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Filter status visibilitas event"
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
                  onClick={() => {
                    setStatusFilter(opt.id);
                    setPage(1);
                  }}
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
              <strong className="text-ink">{filteredEvents.length}</strong> dari{" "}
              {events.length} event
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

      {/* Daftar Event */}
      {filteredEvents.length === 0 ? (
        <EmptyState
          title="Event tidak ditemukan"
          message="Coba ubah kata kunci pencarian atau setel ulang filter."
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
        <div className="space-y-4">
          <section
            aria-label="Daftar event Landing Page"
            className="overflow-hidden rounded-panel border border-ink/15 bg-surface-card"
          >
            <ul className="divide-y divide-ink/12">
              {paginatedEvents.map((ev) => {
              const timeline = getEventTimelineStatus(ev, todayKey);
              const meta = TIMELINE_META[timeline];

              return (
                <li
                  key={ev.id}
                  className={cn(
                    "flex flex-col gap-4 px-4 py-4 transition-colors duration-150 md:flex-row md:items-center md:justify-between md:px-5",
                    ev.isPublished
                      ? "bg-surface-card hover:bg-surface"
                      : "bg-surface-subtle hover:bg-surface",
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3.5">
                    <SafeImage
                      src={ev.imageUrl}
                      alt={ev.name}
                      width={160}
                      height={120}
                      sizes="88px"
                      className={cn(
                        "aspect-4/3 w-22 shrink-0 rounded-control border border-ink/12 object-cover",
                        !ev.isPublished && "opacity-75",
                      )}
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2
                          className={cn(
                            "type-label",
                            ev.isPublished ? "text-ink" : "text-muted",
                          )}
                        >
                          {ev.name}
                        </h2>
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 type-meta font-bold",
                            meta.badgeClass,
                          )}
                        >
                          {meta.label}
                        </span>
                      </div>

                      <p className="type-secondary font-bold text-primary">
                        {formatEventDateRangeShort(ev.startsAt, ev.endsAt)}
                        <span className="ml-2 type-meta font-normal text-muted tabular-nums">
                          · {ev.periodCount} periode
                        </span>
                      </p>

                      <p className="inline-flex items-center gap-1.5 type-meta text-muted">
                        <MapPin
                          aria-hidden="true"
                          className="size-3.5 shrink-0"
                        />
                        <span>{ev.location}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2.5">
                    <button
                      type="button"
                      disabled={qrBusyId === ev.id}
                      onClick={() => handleOpenEventQr(ev)}
                      className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/20 bg-surface-card px-3 type-meta font-bold text-ink transition-colors duration-150 hover:border-primary hover:bg-surface-warm hover:text-primary disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {qrBusyId === ev.id ? (
                        <Loader2
                          aria-hidden="true"
                          className="size-4 animate-spin"
                        />
                      ) : (
                        <QrCode aria-hidden="true" className="size-4" />
                      )}
                      <span>
                        {generatedCodes[ev.id] || ev.feedbackPublicCode
                          ? "Lihat QR"
                          : "Buat QR"}
                      </span>
                    </button>

                    <VisibilitySwitch
                      checked={ev.isPublished}
                      busy={busyId === ev.id}
                      label={`Ubah visibilitas event ${ev.name}`}
                      onToggle={() => handleRequestToggle(ev)}
                    />
                  </div>
                </li>
              );
            })}
            </ul>
          </section>

          <ClientPaginationBar
            ariaLabel="Navigasi halaman event Admin"
            currentPage={safePage}
            totalItems={filteredEvents.length}
            pageSize={EVENTS_PAGE_SIZE}
            itemLabel="event"
            onPageChange={setPage}
          />
        </div>
      )}

      <AdminOwnerApprovalNote />

      {/* Konfirmasi pengamanan bila menyembunyikan event yang sedang berlangsung */}
      <dialog
        ref={confirmDialogRef}
        aria-labelledby={`${baseId}-hide-event-title`}
        onCancel={(event) => {
          event.preventDefault();
          setPendingHideEvent(null);
        }}
        onClick={(event) => {
          if (event.target === confirmDialogRef.current) {
            setPendingHideEvent(null);
          }
        }}
        className="dialog-stage m-auto w-[calc(100%-2rem)] max-w-sm rounded-panel border border-ink/15 bg-surface-card p-5 text-ink shadow-xl"
      >
        <h2
          id={`${baseId}-hide-event-title`}
          className="type-heading text-ink"
        >
          Sembunyikan event yang sedang berlangsung?
        </h2>
        <p className="mt-2 type-secondary text-muted">
          <strong className="text-ink">{pendingHideEvent?.name}</strong> sedang
          berlangsung hari ini. Operasional event dan pencatatan SPG tetap
          berjalan normal; hanya tampilannya di Landing Page yang disembunyikan.
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={() => setPendingHideEvent(null)}
            className="hit-target rounded-control border border-ink/25 bg-surface-card px-4 type-label text-ink transition-colors duration-150 hover:bg-surface-subtle"
          >
            Batal
          </button>
          <ConfirmPulseButton
            type="button"
            pulseTone="primary"
            onClick={() => {
              const target = pendingHideEvent;
              setPendingHideEvent(null);
              if (target) void executeToggle(target.id, true);
            }}
            className="hit-target rounded-control bg-primary px-4 type-label text-cream transition-colors duration-150 hover:bg-primary-hover"
          >
            Ya, sembunyikan
          </ConfirmPulseButton>
        </div>
      </dialog>

      <QrPosterModal target={qrTarget} onClose={() => setQrTarget(null)} />
    </div>
  );
}
