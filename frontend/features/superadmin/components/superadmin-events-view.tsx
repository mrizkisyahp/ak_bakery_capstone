"use client";

import {
  AlertTriangle,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  Layers,
  Loader2,
  MapPin,
  Package,
  Pencil,
  Plus,
  QrCode,
  Radio,
  Receipt,
  Search,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { ClientPaginationBar } from "@/components/ui/pagination-bar";
import { SafeImage } from "@/components/ui/safe-image";
import { Tooltip } from "@/components/ui/tooltip";
import { VisibilitySwitch } from "@/components/ui/visibility-switch";
import {
  QrPosterModal,
  type QrPosterTarget,
} from "@/features/feedback/components/qr-poster-modal";
import { buildFeedbackPublicUrl } from "@/features/feedback/lib/qr-local";
import { formatEventDateRangeShort } from "@/features/spg/lib/format-spg";
import { cn } from "@/lib/cn";
import { env } from "@/lib/env";
import { formatRupiah } from "@/lib/format";
import {
  fetchSuperadminEventPeriodDeleteImpact,
  type EventPeriodDeleteImpact,
} from "../api";
import { useSuperadminStore } from "../context/superadmin-store";
import {
  validateDateRange,
  validateDuplicate,
  validateRequiredText,
} from "../lib/validators";
import type {
  ActionFeedback,
  EventPeriodAssignment,
  SuperadminEvent,
  SuperadminEventPeriod,
  SuperadminFeedbackLink,
} from "../types";
import {
  ConfirmActionDialog,
  FormModalDialog,
  SuperadminFeedbackBanner,
  type ConfirmActionConfig,
} from "./confirm-dialog";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";
import { ImageUploadField } from "./image-upload-field";

function toWibDateKey(iso: string, exclusiveEnd = false): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return iso.slice(0, 10);
  const adjusted = exclusiveEnd ? new Date(ts - 1) : new Date(ts);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(
    adjusted,
  );
}

type EventRuntimeStatus = "ongoing" | "upcoming" | "completed";

const RUNTIME_STATUS_META: Record<
  EventRuntimeStatus,
  { label: string; badgeClass: string }
> = {
  ongoing: {
    label: "Sedang Berlangsung",
    badgeClass: "bg-success text-cream",
  },
  upcoming: {
    label: "Mendatang",
    badgeClass: "bg-warning/30 text-ink",
  },
  completed: {
    label: "Selesai",
    badgeClass: "border border-ink/20 bg-surface-subtle text-muted",
  },
};

function getPeriodRuntimeStatus(
  period: Pick<SuperadminEventPeriod, "startsAt" | "endsAt">,
  todayKey: string,
): EventRuntimeStatus {
  const start = period.startsAt.slice(0, 10);
  const end = period.endsAt.slice(0, 10);
  if (start <= todayKey && todayKey < end) return "ongoing";
  if (todayKey < start) return "upcoming";
  return "completed";
}

function getEventRuntimeStatus(
  evt: SuperadminEvent,
  todayKey: string,
): EventRuntimeStatus {
  const statuses = evt.periods.map((p) => getPeriodRuntimeStatus(p, todayKey));
  if (statuses.includes("ongoing")) return "ongoing";
  if (statuses.includes("upcoming")) return "upcoming";
  return "completed";
}

function getPrimaryEventPeriod(
  evt: SuperadminEvent,
  todayKey: string,
): SuperadminEventPeriod | undefined {
  return (
    evt.periods.find((p) => getPeriodRuntimeStatus(p, todayKey) === "ongoing") ??
    evt.periods.find((p) => getPeriodRuntimeStatus(p, todayKey) === "upcoming") ??
    evt.periods[0]
  );
}

const EVENT_PERIODS_PER_PAGE = 5;

const PERIOD_STATUS_PRIORITY: Record<EventRuntimeStatus, number> = {
  ongoing: 0,
  upcoming: 1,
  completed: 2,
};

function sortPeriodsByPriority(
  periods: SuperadminEventPeriod[],
  todayKey: string,
): SuperadminEventPeriod[] {
  return [...periods].sort((a, b) => {
    const sa = getPeriodRuntimeStatus(a, todayKey);
    const sb = getPeriodRuntimeStatus(b, todayKey);
    if (sa !== sb) {
      return PERIOD_STATUS_PRIORITY[sa] - PERIOD_STATUS_PRIORITY[sb];
    }
    const ta = new Date(a.startsAt).getTime();
    const tb = new Date(b.startsAt).getTime();
    // Mendatang: terdekat dulu; Berlangsung/Selesai: terbaru dulu
    return sa === "upcoming" ? ta - tb : tb - ta;
  });
}

export function SuperadminEventsView() {
  const {
    todayKey,
    events,
    users,
    feedbackLinks,
    dailyStocks,
    stockDeliveries,
    createEvent,
    updateEvent,
    toggleEventVisibility,
    addEventPeriod,
    updateEventPeriod,
    deleteEvent,
    deleteEventPeriod,
    assignSpgToPeriod,
    updateSpgAssignment,
    removeSpgAssignment,
    createFeedbackLink,
  } = useSuperadminStore();

  // Default tertutup (Progressive Disclosure) agar daftar event ringkas dan bebas information overload
  const [expandedEventIds, setExpandedEventIds] = useState<string[]>([]);
  const [visibilityFilter, setVisibilityFilter] = useState("all");
  const [runtimeFilter, setRuntimeFilter] = useState<
    "all" | EventRuntimeStatus
  >("all");
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);
  const [creatingQrPeriodId, setCreatingQrPeriodId] = useState<string | null>(
    null,
  );
  const [loadingDeletePeriodId, setLoadingDeletePeriodId] = useState<
    string | null
  >(null);
  const [qrModalTarget, setQrModalTarget] = useState<QrPosterTarget | null>(
    null,
  );
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmActionConfig | null>(null);

  // Modal Tambah/Ubah Event
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<SuperadminEvent | null>(
    null,
  );
  const [eventForm, setEventForm] = useState({
    name: "",
    description: "",
    imageUrl: null as string | null,
    isPublished: true,
    firstPeriodStartsAt: todayKey,
    firstPeriodEndsAt: todayKey,
    firstPeriodLocation: "",
  });
  const [eventErrors, setEventErrors] = useState<Record<string, string>>({});

  // Modal Tambah / Ubah Periode
  const [periodModalEvent, setPeriodModalEvent] =
    useState<SuperadminEvent | null>(null);
  const [editingPeriod, setEditingPeriod] =
    useState<SuperadminEventPeriod | null>(null);
  const [periodForm, setPeriodForm] = useState({
    startsAt: todayKey,
    endsAt: todayKey,
    location: "",
  });
  const [periodErrors, setPeriodErrors] = useState<Record<string, string>>({});

  // Modal Tugaskan SPG
  const [assignTarget, setAssignTarget] = useState<{
    eventId: string;
    eventName: string;
    periodId: string;
    periodStartKey: string;
    periodEndKey: string;
    assignedUserIds: string[];
  } | null>(null);
  const [selectedSpgId, setSelectedSpgId] = useState("");
  const [assignRange, setAssignRange] = useState({
    startsAt: todayKey,
    endsAt: todayKey,
  });
  const [assignError, setAssignError] = useState<string | null>(null);

  // Modal Ubah Rentang Shift SPG
  const [editingAssignment, setEditingAssignment] = useState<{
    eventId: string;
    eventName: string;
    periodId: string;
    periodStartKey: string;
    periodEndKey: string;
    assignment: EventPeriodAssignment;
  } | null>(null);
  const [shiftForm, setShiftForm] = useState({
    startsAt: todayKey,
    endsAt: todayKey,
  });
  const [shiftError, setShiftError] = useState<string | null>(null);

  const activeSpgUsers = useMemo(
    () => users.filter((u) => u.role === "SPG" && u.isActive),
    [users],
  );

  const ongoingEventsCount = useMemo(
    () =>
      events.filter((e) => getEventRuntimeStatus(e, todayKey) === "ongoing")
        .length,
    [events, todayKey],
  );

  const filteredEvents = useMemo(() => {
    return events.filter((e) => {
      if (visibilityFilter === "published" && !e.isPublished) return false;
      if (visibilityFilter === "hidden" && e.isPublished) return false;
      if (
        runtimeFilter !== "all" &&
        getEventRuntimeStatus(e, todayKey) !== runtimeFilter
      ) {
        return false;
      }
      return true;
    });
  }, [events, visibilityFilter, runtimeFilter, todayKey]);

  function requestDeleteEvent(evt: SuperadminEvent) {
    const periodIds = new Set(evt.periods.map((p) => p.id));
    const totalSalesCount = evt.periods.reduce(
      (s, p) => s + p.assignments.reduce((a, b) => a + b.salesCount, 0),
      0,
    );
    const totalRevenue = evt.periods.reduce(
      (s, p) => s + p.assignments.reduce((a, b) => a + b.revenue, 0),
      0,
    );
    const totalAssignments = evt.periods.reduce(
      (s, p) => s + p.assignments.length,
      0,
    );
    const linkedStocksCount = dailyStocks.filter((s) =>
      periodIds.has(s.periodId),
    ).length;
    const linkedQrCount = feedbackLinks.filter((fl) =>
      periodIds.has(fl.periodId),
    ).length;

    // Jika event sudah punya transaksi -> arahkan ke soft-delete (sembunyikan dari Landing Page)
    if (totalSalesCount > 0 || totalRevenue > 0) {
      setConfirmConfig({
        title: `Event "${evt.name}" tidak dapat dihapus permanen`,
        description:
          "Event ini sudah memiliki riwayat transaksi keuangan. Untuk menjaga integritas laporan laba rugi dan jejak audit, gunakan soft delete dengan menyembunyikannya dari Landing Page.",
        confirmLabel: evt.isPublished
          ? "Sembunyikan Event (Soft Delete)"
          : "Tetap Disembunyikan",
        tone: "primary",
        customContent: (
          <div className="space-y-2 rounded-control border border-warning bg-surface-warm/70 p-3.5 type-secondary text-ink">
            <p className="flex items-center gap-1.5 font-bold">
              <AlertTriangle
                aria-hidden="true"
                className="size-4 shrink-0 text-primary"
              />
              Alasan event dilindungi dari penghapusan permanen:
            </p>
            <ul className="list-disc space-y-1 pl-5 type-meta text-ink/90">
              <li>
                Tercatat <strong>{totalSalesCount} transaksi</strong> dengan
                omzet <strong>{formatRupiah(totalRevenue)}</strong> yang terikat
                pada laporan keuangan.
              </li>
              <li>
                Menyembunyikan event akan menghapusnya dari halaman publik tanpa
                merusak riwayat transaksi &amp; audit.
              </li>
              <li>
                Bila hanya salah satu periode jadwal yang perlu dihapus, buka{" "}
                <strong>Detail Event</strong> lalu gunakan tombol{" "}
                <strong>Hapus Periode</strong>.
              </li>
            </ul>
          </div>
        ),
        onConfirm: async () => {
          if (evt.isPublished) {
            setFeedback(await toggleEventVisibility(evt.id));
          } else {
            setFeedback({
              ok: true,
              message: `Event "${evt.name}" sudah dalam status disembunyikan dari Landing Page.`,
            });
          }
        },
      });
      return;
    }

    // Event tanpa transaksi -> izinkan hapus permanen dengan hitung mundur 5 detik + alasan wajib
    setConfirmConfig({
      title: `Hapus Event "${evt.name}"?`,
      description:
        "Event ini belum memiliki transaksi keuangan. Penghapusan bersifat permanen dan tidak dapat dikembalikan.",
      confirmLabel: "Ya, Hapus Event",
      tone: "danger",
      countdownSeconds: 5,
      requireReason: true,
      reasonLabel: "Alasan penghapusan",
      reasonPlaceholder:
        "Contoh: Acara batal dilaksanakan atau terinput ganda…",
      customContent: (
        <div className="space-y-3 rounded-control border border-danger/30 bg-danger/5 p-3.5 text-ink">
          <p className="flex items-center gap-1.5 type-secondary font-bold text-danger">
            <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
            Data berikut akan ikut terhapus bersama event ini:
          </p>
          <div className="grid grid-cols-2 gap-2 type-meta">
            <div className="rounded-control border border-danger/20 bg-surface-card px-2.5 py-2">
              <p className="text-muted">Periode Jadwal</p>
              <p className="mt-0.5 font-bold tabular-nums text-ink">
                {evt.periods.length} periode
              </p>
            </div>
            <div className="rounded-control border border-danger/20 bg-surface-card px-2.5 py-2">
              <p className="text-muted">Penugasan SPG</p>
              <p className="mt-0.5 font-bold tabular-nums text-ink">
                {totalAssignments} penugasan
              </p>
            </div>
            <div className="rounded-control border border-danger/20 bg-surface-card px-2.5 py-2">
              <p className="text-muted">Stok Harian</p>
              <p className="mt-0.5 font-bold tabular-nums text-ink">
                {linkedStocksCount} catatan
              </p>
            </div>
            <div className="rounded-control border border-danger/20 bg-surface-card px-2.5 py-2">
              <p className="text-muted">Tautan QR Ulasan</p>
              <p className="mt-0.5 font-bold tabular-nums text-ink">
                {linkedQrCount} tautan
              </p>
            </div>
          </div>
        </div>
      ),
      onConfirm: async (reason) => {
        setFeedback(await deleteEvent(evt.id, reason ?? ""));
      },
    });
  }

  async function requestDeletePeriod(
    evt: SuperadminEvent,
    period: SuperadminEventPeriod,
  ) {
    // Fallback lokal (mode mock) atau data real-time dari GET /event-periods/{id}/delete-impact (mode API)
    const fallbackSalesCount = period.assignments.reduce(
      (s, a) => s + a.salesCount,
      0,
    );
    const fallbackRevenue = period.assignments.reduce(
      (s, a) => s + a.revenue,
      0,
    );
    const fallbackStocks = dailyStocks.filter(
      (s) => s.periodId === period.id,
    ).length;
    const fallbackDeliveries = stockDeliveries.filter(
      (d) => d.periodId === period.id,
    ).length;
    const fallbackQrs = feedbackLinks.filter(
      (fl) => fl.periodId === period.id,
    ).length;

    let impact: EventPeriodDeleteImpact = {
      counts: {
        salesPosted: fallbackSalesCount,
        salesVoid: 0,
        expensesPosted: 0,
        expensesVoid: 0,
        eventAssignments: period.assignments.length,
        eventDailyStocks: fallbackStocks,
        stockDeliveries: fallbackDeliveries,
        feedbackLinks: fallbackQrs,
        feedbacks: 0,
      },
      financialImpact: {
        lostSalesRevenue: fallbackRevenue,
        lostExpensesAmount: 0,
        netCashflowDelta: -fallbackRevenue,
      },
      warnings: [],
    };

    if (env.dataSource === "api") {
      setLoadingDeletePeriodId(period.id);
      try {
        impact = await fetchSuperadminEventPeriodDeleteImpact(period.id);
      } catch (error) {
        setFeedback({
          ok: false,
          message:
            error instanceof Error
              ? error.message
              : "Gagal mengambil ringkasan dampak penghapusan periode dari server.",
        });
        return;
      } finally {
        setLoadingDeletePeriodId(null);
      }
    }

    const remainingPeriodsCount = Math.max(0, evt.periods.length - 1);
    const hasFinancialImpact =
      impact.counts.salesPosted > 0 ||
      impact.financialImpact.lostSalesRevenue > 0 ||
      impact.counts.expensesPosted > 0 ||
      impact.financialImpact.lostExpensesAmount > 0;

    setConfirmConfig({
      title: "Hapus Periode Jadwal Ini?",
      description:
        "Tindakan ini menghapus permanen seluruh catatan yang terhubung dengan periode terpilih dan tidak dapat dibatalkan.",
      confirmLabel: "Ya, Hapus Periode",
      tone: "danger",
      countdownSeconds: 5,
      requireReason: true,
      reasonLabel: "Alasan penghapusan periode",
      reasonPlaceholder:
        "Contoh: Jadwal bazar batal atau salah input tanggal pelaksanaan…",
      customContent: (
        <div className="space-y-3 text-ink">
          {/* Identitas periode yang akan dihapus */}
          <div className="rounded-control border border-ink/15 bg-surface-subtle px-3.5 py-2.5">
            <p className="type-meta font-bold text-primary">{evt.name}</p>
            <p className="mt-0.5 flex items-center gap-1.5 type-secondary font-bold text-ink">
              <CalendarDays
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted"
              />
              <span>
                {formatEventDateRangeShort(period.startsAt, period.endsAt)}
              </span>
            </p>
            <p className="mt-0.5 flex items-start gap-1.5 type-meta text-muted">
              <MapPin aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              <span>{period.location}</span>
            </p>
          </div>

          {/* Rincian dampak penghapusan real-time dari server */}
          <div className="space-y-2.5 rounded-control border border-danger/35 bg-danger/5 p-3.5">
            <p className="flex items-center gap-1.5 type-secondary font-bold text-danger">
              <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
              Data di bawah ini akan ikut terhapus permanen:
            </p>

            <div className="grid grid-cols-2 gap-2 type-meta">
              <div className="rounded-control border border-danger/20 bg-surface-card px-2.5 py-2">
                <p className="flex items-center gap-1 text-muted">
                  <Users aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>Penugasan SPG</span>
                </p>
                <p className="mt-0.5 font-bold tabular-nums text-ink">
                  {impact.counts.eventAssignments} SPG
                </p>
              </div>

              <div className="rounded-control border border-danger/20 bg-surface-card px-2.5 py-2">
                <p className="flex items-center gap-1 text-muted">
                  <Package aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>Stok &amp; Kiriman</span>
                </p>
                <p className="mt-0.5 font-bold tabular-nums text-ink">
                  {impact.counts.eventDailyStocks} stok ·{" "}
                  {impact.counts.stockDeliveries} kiriman
                </p>
              </div>

              <div className="rounded-control border border-danger/20 bg-surface-card px-2.5 py-2">
                <p className="flex items-center gap-1 text-muted">
                  <QrCode aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>QR &amp; Ulasan</span>
                </p>
                <p className="mt-0.5 font-bold tabular-nums text-ink">
                  {impact.counts.feedbackLinks} QR · {impact.counts.feedbacks}{" "}
                  ulasan
                </p>
              </div>

              <div
                className={cn(
                  "rounded-control border px-2.5 py-2",
                  impact.financialImpact.lostSalesRevenue > 0
                    ? "border-danger bg-danger/10"
                    : "border-danger/20 bg-surface-card",
                )}
              >
                <p className="flex items-center gap-1 text-muted">
                  <Receipt aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>Penjualan &amp; Omzet</span>
                </p>
                <p
                  className={cn(
                    "mt-0.5 font-bold tabular-nums",
                    impact.financialImpact.lostSalesRevenue > 0
                      ? "text-danger"
                      : "text-ink",
                  )}
                >
                  {impact.counts.salesPosted > 0 ||
                  impact.financialImpact.lostSalesRevenue > 0
                    ? `${impact.counts.salesPosted} trx · ${formatRupiah(impact.financialImpact.lostSalesRevenue)}`
                    : "Belum ada transaksi"}
                </p>
              </div>

              {(impact.counts.expensesPosted > 0 ||
                impact.financialImpact.lostExpensesAmount > 0) && (
                <div className="col-span-2 rounded-control border border-danger bg-danger/10 px-2.5 py-2">
                  <p className="flex items-center gap-1 text-muted">
                    <Wallet aria-hidden="true" className="size-3.5 shrink-0" />
                    <span>Pengeluaran Khusus Periode</span>
                  </p>
                  <p className="mt-0.5 font-bold tabular-nums text-danger">
                    {impact.counts.expensesPosted} nota ·{" "}
                    {formatRupiah(impact.financialImpact.lostExpensesAmount)}
                  </p>
                </div>
              )}
            </div>

            {impact.warnings.length > 0 ? (
              <ul className="space-y-1 rounded-control bg-danger/12 px-3 py-2 type-meta font-bold text-danger">
                {impact.warnings.map((w, idx) => (
                  <li key={idx}>• {w}</li>
                ))}
              </ul>
            ) : (
              hasFinancialImpact && (
                <p className="rounded-control bg-danger/12 px-2.5 py-1.5 type-meta font-bold text-danger">
                  Perhatian: Periode ini sudah memiliki catatan keuangan.
                  Menghapusnya akan memengaruhi laporan keuangan periode
                  tersebut.
                </p>
              )
            )}
          </div>

          {/* Penegasan ruang lingkup aman */}
          <p className="flex items-center gap-1.5 rounded-control border border-success/30 bg-success/8 px-3 py-2 type-meta text-ink">
            <CheckCircle2
              aria-hidden="true"
              className="size-4 shrink-0 text-success"
            />
            <span>
              Event <strong>{evt.name}</strong>
              {remainingPeriodsCount > 0
                ? ` dan ${remainingPeriodsCount} periode jadwal lainnya`
                : ""}{" "}
              tetap aman dan tidak ikut terhapus.
            </span>
          </p>
        </div>
      ),
      onConfirm: async (reason) => {
        setFeedback(await deleteEventPeriod(evt.id, period.id, reason ?? ""));
      },
    });
  }

  function toggleEventExpanded(eventId: string) {
    setExpandedEventIds((prev) =>
      prev.includes(eventId)
        ? prev.filter((id) => id !== eventId)
        : [...prev, eventId],
    );
  }

  function openCreateEvent() {
    setEditingEvent(null);
    setEventForm({
      name: "",
      description: "",
      imageUrl: null,
      isPublished: true,
      firstPeriodStartsAt: todayKey,
      firstPeriodEndsAt: todayKey,
      firstPeriodLocation: "",
    });
    setEventErrors({});
    setEventModalOpen(true);
  }

  function openEditEvent(evt: SuperadminEvent) {
    setEditingEvent(evt);
    setEventForm({
      name: evt.name,
      description: evt.description,
      imageUrl: evt.imageUrl,
      isPublished: evt.isPublished,
      firstPeriodStartsAt: todayKey,
      firstPeriodEndsAt: todayKey,
      firstPeriodLocation: "",
    });
    setEventErrors({});
    setEventModalOpen(true);
  }

  function handleEventSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const nameErr =
      validateRequiredText(eventForm.name, "Nama event", 3, 120) ??
      validateDuplicate(
        eventForm.name,
        events.filter((x) => x.id !== editingEvent?.id).map((x) => x.name),
        "Nama event",
      );
    if (nameErr) errs.name = nameErr;

    const descErr = validateRequiredText(eventForm.description, "Deskripsi event", 5, 320);
    if (descErr) errs.description = descErr;

    if (!editingEvent) {
      const rangeErr = validateDateRange(
        eventForm.firstPeriodStartsAt,
        eventForm.firstPeriodEndsAt,
      );
      if (rangeErr) errs.dates = rangeErr;
      const locErr = validateRequiredText(
        eventForm.firstPeriodLocation,
        "Lokasi periode awal",
        4,
        200,
      );
      if (locErr) errs.firstPeriodLocation = locErr;
    }

    if (Object.keys(errs).length > 0) {
      setEventErrors(errs);
      return;
    }

    setEventModalOpen(false);
    if (editingEvent) {
      const payload = {
        name: eventForm.name.trim(),
        description: eventForm.description.trim(),
        imageUrl: eventForm.imageUrl,
        isPublished: eventForm.isPublished,
      };
      setConfirmConfig({
        title: `Simpan perubahan event "${payload.name}"?`,
        description:
          "Operasional SPG dan pencatatan tetap berjalan walau event disembunyikan dari Landing Page.",
        confirmLabel: "Simpan Perubahan",
        onBack: () => setEventModalOpen(true),
        changes: [
          { field: "Nama event", before: editingEvent.name, after: payload.name },
          {
            field: "Visibilitas",
            before: editingEvent.isPublished ? "Ditampilkan" : "Disembunyikan",
            after: payload.isPublished ? "Ditampilkan" : "Disembunyikan",
          },
        ],
        onConfirm: async () => setFeedback(await updateEvent(editingEvent.id, payload)),
      });
    } else {
      const payload = {
        name: eventForm.name.trim(),
        description: eventForm.description.trim(),
        imageUrl: eventForm.imageUrl,
        isPublished: eventForm.isPublished,
        firstPeriodStartsAt: eventForm.firstPeriodStartsAt,
        firstPeriodEndsAt: eventForm.firstPeriodEndsAt,
        firstPeriodLocation: eventForm.firstPeriodLocation.trim(),
      };
      setConfirmConfig({
        title: `Tambahkan event "${payload.name}"?`,
        description:
          "Event baru akan dibuat bersama periode jadwal awalnya dan siap ditugaskan ke SPG.",
        confirmLabel: "Tambah Event",
        onBack: () => setEventModalOpen(true),
        changes: [
          { field: "Nama event", before: null, after: payload.name },
          {
            field: "Jadwal awal",
            before: null,
            after: `${payload.firstPeriodStartsAt} s.d. ${payload.firstPeriodEndsAt}`,
          },
          { field: "Lokasi", before: null, after: payload.firstPeriodLocation },
        ],
        onConfirm: async () => setFeedback(await createEvent(payload)),
      });
    }
  }

  function handlePeriodSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!periodModalEvent) return;
    const errs: Record<string, string> = {};
    const rangeErr = validateDateRange(periodForm.startsAt, periodForm.endsAt);
    if (rangeErr) errs.dates = rangeErr;
    const locErr = validateRequiredText(periodForm.location, "Lokasi", 4, 200);
    if (locErr) errs.location = locErr;

    if (Object.keys(errs).length > 0) {
      setPeriodErrors(errs);
      return;
    }

    const evt = periodModalEvent;
    const existingPeriod = editingPeriod;
    const payload = {
      startsAt: periodForm.startsAt,
      endsAt: periodForm.endsAt,
      location: periodForm.location.trim(),
    };
    setPeriodModalEvent(null);
    setEditingPeriod(null);

    if (existingPeriod) {
      setConfirmConfig({
        title: `Simpan perubahan periode "${evt.name}"?`,
        description:
          "Perubahan jadwal tidak dapat mempersempit tanggal yang sudah memiliki transaksi, stok, atau shift SPG.",
        confirmLabel: "Simpan Perubahan",
        onBack: () => {
          setPeriodModalEvent(evt);
          setEditingPeriod(existingPeriod);
        },
        changes: [
          {
            field: "Tanggal",
            before: formatEventDateRangeShort(
              existingPeriod.startsAt,
              existingPeriod.endsAt,
            ),
            after: `${payload.startsAt} s.d. ${payload.endsAt}`,
          },
          {
            field: "Lokasi",
            before: existingPeriod.location,
            after: payload.location,
          },
        ],
        onConfirm: async () =>
          setFeedback(
            await updateEventPeriod(evt.id, existingPeriod.id, payload),
          ),
      });
    } else {
      setConfirmConfig({
        title: `Tambahkan periode baru ke "${evt.name}"?`,
        description:
          "Periode ini akan tampil pada timeline riwayat event dan dapat diisi penugasan SPG serta stok harian.",
        confirmLabel: "Tambah Periode",
        onBack: () => {
          setPeriodModalEvent(evt);
          setEditingPeriod(null);
        },
        changes: [
          {
            field: "Tanggal",
            before: null,
            after: `${payload.startsAt} s.d. ${payload.endsAt}`,
          },
          { field: "Lokasi", before: null, after: payload.location },
        ],
        onConfirm: async () =>
          setFeedback(await addEventPeriod(evt.id, payload)),
      });
    }
  }

  function handleAssignSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!assignTarget || !selectedSpgId) return;
    const rangeErr = validateDateRange(assignRange.startsAt, assignRange.endsAt);
    if (rangeErr) {
      setAssignError(rangeErr);
      return;
    }
    if (
      assignRange.startsAt < assignTarget.periodStartKey ||
      assignRange.endsAt > assignTarget.periodEndKey
    ) {
      setAssignError(
        `Rentang tugas harus berada dalam periode event (${assignTarget.periodStartKey} s.d. ${assignTarget.periodEndKey}).`,
      );
      return;
    }
    const spg = activeSpgUsers.find((u) => u.id === selectedSpgId);
    if (!spg) return;
    const target = assignTarget;
    const rangePayload = {
      startsAt: assignRange.startsAt,
      endsAt: assignRange.endsAt,
    };
    setAssignTarget(null);
    setConfirmConfig({
      title: `Tugaskan ${spg.fullName} ke "${target.eventName}"?`,
      description:
        "SPG akan melihat event ini pada jadwalnya serta dapat mencatat penjualan dan mengonfirmasi kiriman stok.",
      confirmLabel: "Tugaskan SPG",
      onBack: () => setAssignTarget(target),
      changes: [
        { field: "Event", before: null, after: target.eventName },
        { field: "SPG", before: null, after: spg.fullName },
        {
          field: "Rentang shift",
          before: null,
          after: `${rangePayload.startsAt} s.d. ${rangePayload.endsAt}`,
        },
      ],
      onConfirm: async () =>
        setFeedback(
          await assignSpgToPeriod(
            target.eventId,
            target.periodId,
            spg.id,
            rangePayload,
          ),
        ),
    });
  }

  function handleEditShiftSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingAssignment) return;
    const rangeErr = validateDateRange(shiftForm.startsAt, shiftForm.endsAt);
    if (rangeErr) {
      setShiftError(rangeErr);
      return;
    }
    if (
      shiftForm.startsAt < editingAssignment.periodStartKey ||
      shiftForm.endsAt > editingAssignment.periodEndKey
    ) {
      setShiftError(
        `Rentang shift harus berada dalam periode event (${editingAssignment.periodStartKey} s.d. ${editingAssignment.periodEndKey}).`,
      );
      return;
    }
    const target = editingAssignment;
    const payload = {
      startsAt: shiftForm.startsAt,
      endsAt: shiftForm.endsAt,
    };
    setEditingAssignment(null);
    setConfirmConfig({
      title: `Ubah rentang shift ${target.assignment.spgName}?`,
      description: `Rentang hari bertugas pada event "${target.eventName}" akan diperbarui sesuai jadwal baru.`,
      confirmLabel: "Simpan Perubahan",
      onBack: () => setEditingAssignment(target),
      changes: [
        {
          field: "Rentang shift",
          before:
            target.assignment.startsAt && target.assignment.endsAt
              ? formatEventDateRangeShort(
                  target.assignment.startsAt,
                  target.assignment.endsAt,
                )
              : `${target.periodStartKey} s.d. ${target.periodEndKey}`,
          after: `${payload.startsAt} s.d. ${payload.endsAt}`,
        },
      ],
      onConfirm: async () =>
        setFeedback(
          await updateSpgAssignment(
            target.eventId,
            target.periodId,
            target.assignment.id,
            payload,
          ),
        ),
    });
  }

  const columns: DataTableColumn<SuperadminEvent>[] = [
    {
      id: "schedule",
      header: "Event & Jadwal",
      minWidth: 240,
      sortValue: (e) => {
        const primaryPeriod = getPrimaryEventPeriod(e, todayKey);
        const ts = new Date(primaryPeriod?.startsAt ?? e.updatedAt).getTime();
        return Number.isFinite(ts) ? ts : 0;
      },
      cell: (e) => {
        const primaryPeriod = getPrimaryEventPeriod(e, todayKey);
        const runtimeStatus = getEventRuntimeStatus(e, todayKey);
        const statusMeta = RUNTIME_STATUS_META[runtimeStatus];
        const isOpen = expandedEventIds.includes(e.id);
        return (
          <div className="flex items-start gap-2.5">
            <button
              type="button"
              onClick={() => toggleEventExpanded(e.id)}
              aria-expanded={isOpen}
              aria-label={`${isOpen ? "Tutup" : "Buka"} rincian periode dan SPG untuk ${e.name}`}
              className={cn(
                "mt-0.5 hit-target inline-flex shrink-0 items-center gap-1 rounded-control border px-2.5 type-meta font-bold transition-colors duration-150",
                isOpen
                  ? "border-primary bg-primary text-cream"
                  : "border-ink/35 bg-surface-subtle text-ink hover:bg-surface-warm",
              )}
            >
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-3.5 transition-transform duration-150",
                  isOpen && "rotate-180",
                )}
              />
              <span>{isOpen ? "Tutup" : "Detail"}</span>
            </button>

            <div className="relative mt-0.5 hidden size-9 shrink-0 overflow-hidden rounded-control border border-ink/15 bg-surface-subtle lg:block">
              <SafeImage
                src={e.imageUrl}
                alt={e.name}
                fill
                sizes="36px"
                unoptimized={Boolean(e.imageUrl?.startsWith("data:"))}
                className="object-cover"
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="font-bold leading-snug text-ink">{e.name}</p>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold leading-tight",
                    statusMeta.badgeClass,
                  )}
                >
                  {runtimeStatus === "ongoing" && (
                    <span
                      aria-hidden="true"
                      className="size-1.5 rounded-full bg-cream animate-pulse"
                    />
                  )}
                  {statusMeta.label}
                </span>
              </div>
              {primaryPeriod ? (
                <div className="mt-1 space-y-0.5 type-meta text-muted">
                  <p className="flex items-center gap-1 font-medium text-ink/80 tabular-nums">
                    <CalendarDays
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-primary"
                    />
                    <span>
                      {formatEventDateRangeShort(
                        primaryPeriod.startsAt,
                        primaryPeriod.endsAt,
                      )}
                    </span>
                  </p>
                  <p className="flex items-start gap-1 whitespace-normal break-words leading-snug">
                    <MapPin
                      aria-hidden="true"
                      className="mt-0.5 size-3.5 shrink-0 text-muted"
                    />
                    <span>{primaryPeriod.location}</span>
                  </p>
                </div>
              ) : (
                <p className="mt-0.5 type-meta text-muted">
                  Belum ada periode jadwal
                </p>
              )}
            </div>
          </div>
        );
      },
    },
    {
      id: "spgCount",
      header: "Periode & SPG",
      align: "center",
      initialWidth: 118,
      minWidth: 100,
      sortValue: (e) =>
        e.periods.reduce((s, p) => s + p.assignments.length, 0),
      cell: (e) => {
        const primaryPeriod = getPrimaryEventPeriod(e, todayKey);
        const activeSpgCount = primaryPeriod?.assignments.length ?? 0;
        return (
          <div className="inline-flex items-center justify-center gap-1.5 tabular-nums">
            <Tooltip label={`${e.periods.length} periode pelaksanaan`}>
              <span
                aria-label={`${e.periods.length} periode pelaksanaan`}
                className="inline-flex items-center gap-1 rounded-full bg-surface-subtle px-2 py-0.5 type-meta font-bold text-ink"
              >
                <Layers
                  aria-hidden="true"
                  className="size-3.5 text-secondary"
                />
                {e.periods.length}
              </span>
            </Tooltip>
            <Tooltip label={`${activeSpgCount} SPG bertugas pada periode utama`}>
              <span
                aria-label={`${activeSpgCount} SPG bertugas`}
                className="inline-flex items-center gap-1 rounded-full bg-surface-warm px-2 py-0.5 type-meta font-bold text-primary"
              >
                <Users aria-hidden="true" className="size-3.5 text-primary" />
                {activeSpgCount}
              </span>
            </Tooltip>
          </div>
        );
      },
    },
    {
      id: "revenue",
      header: "Omzet",
      align: "right",
      initialWidth: 122,
      minWidth: 105,
      sortValue: (e) =>
        e.periods.reduce(
          (s, p) => s + p.assignments.reduce((a, b) => a + b.revenue, 0),
          0,
        ),
      cell: (e) => {
        const total = e.periods.reduce(
          (s, p) => s + p.assignments.reduce((a, b) => a + b.revenue, 0),
          0,
        );
        return <span className="font-bold tabular-nums">{formatRupiah(total)}</span>;
      },
    },
    {
      id: "status",
      header: "Landing Page",
      initialWidth: 132,
      minWidth: 118,
      sortValue: (e) => (e.isPublished ? "1" : "0"),
      cell: (e) => (
        <VisibilitySwitch
          checked={e.isPublished}
          busy={busyToggleId === e.id}
          compact
          label={`${e.isPublished ? "Sembunyikan" : "Tampilkan"} ${e.name} di Landing Page`}
          onToggle={async () => {
            setBusyToggleId(e.id);
            try {
              setFeedback(await toggleEventVisibility(e.id));
            } finally {
              setBusyToggleId(null);
            }
          }}
        />
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 136,
      minWidth: 128,
      cell: (e) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <Tooltip label="Tambah periode jadwal">
            <button
              type="button"
              onClick={() => {
                setEditingPeriod(null);
                setPeriodModalEvent(e);
                setPeriodForm({
                  startsAt: todayKey,
                  endsAt: todayKey,
                  location: e.periods[0]?.location ?? "",
                });
                setPeriodErrors({});
              }}
              aria-label={`Tambah periode untuk ${e.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <CalendarPlus aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label="Ubah info event">
            <button
              type="button"
              onClick={() => openEditEvent(e)}
              aria-label={`Ubah ${e.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <Pencil aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label="Hapus event (soft delete bila sudah ada transaksi)">
            <button
              type="button"
              onClick={() => requestDeleteEvent(e)}
              aria-label={`Hapus ${e.name}`}
              className="hit-target grid place-items-center rounded-control border border-danger/35 bg-surface-card text-danger hover:bg-danger hover:text-cream"
            >
              <Trash2 aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="type-heading text-ink">Kelola Event &amp; SPG</h1>
          <p className="mt-1 type-secondary text-muted">
            Kelola event, multi-periode pelaksanaan, penugasan SPG, dan pantau
            performa tiap booth dalam satu tempat.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateEvent}
          className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
        >
          <Plus aria-hidden="true" className="size-4" />
          Tambah Event
        </button>
      </div>

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 md:gap-4">
        <button
          type="button"
          onClick={() =>
            setRuntimeFilter((prev) =>
              prev === "ongoing" ? "all" : "ongoing",
            )
          }
          aria-pressed={runtimeFilter === "ongoing"}
          className={cn(
            "rounded-panel border p-3 text-left transition-colors duration-150 md:p-4",
            runtimeFilter === "ongoing"
              ? "border-success bg-success/10 ring-1 ring-success/40"
              : ongoingEventsCount > 0
                ? "border-success/40 bg-surface-card hover:bg-success/5"
                : "border-ink/15 bg-surface-card hover:bg-surface-subtle",
          )}
        >
          <p className="flex items-center gap-1.5 type-meta font-bold text-success">
            <Radio
              aria-hidden="true"
              className={cn(
                "size-4 shrink-0",
                ongoingEventsCount > 0 && "animate-pulse",
              )}
            />
            <span className="truncate">Sedang Berlangsung</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-success md:text-2xl">
            {ongoingEventsCount}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Event
            </span>
          </p>
        </button>

        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex items-center gap-1.5 type-meta font-bold text-muted">
            <CalendarDays
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span className="truncate">Total Event</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {events.length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Event
            </span>
          </p>
        </div>

        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex items-center gap-1.5 type-meta font-bold text-muted">
            <Layers
              aria-hidden="true"
              className="size-4 shrink-0 text-secondary"
            />
            <span className="truncate">Total Periode</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-primary md:text-2xl">
            {events.reduce((s, e) => s + e.periods.length, 0)}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Periode
            </span>
          </p>
        </div>

        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex items-center gap-1.5 type-meta font-bold text-muted">
            <Users aria-hidden="true" className="size-4 shrink-0 text-ink" />
            <span className="truncate">SPG Aktif</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {activeSpgUsers.length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              SPG
            </span>
          </p>
        </div>
      </div>

      <SuperadminDataTable
        rows={filteredEvents}
        getRowId={(e) => e.id}
        columns={columns}
        defaultSortColumnId="schedule"
        defaultSortDirection="desc"
        caption="Daftar event dan penugasan SPG AK Bakery"
        searchPlaceholder="Cari nama event atau lokasi…"
        searchFilter={(e, q) =>
          e.name.toLowerCase().includes(q) ||
          e.periods.some((p) => p.location.toLowerCase().includes(q))
        }
        hasActiveExternalFilters={
          visibilityFilter !== "all" || runtimeFilter !== "all"
        }
        onResetExternalFilters={() => {
          setVisibilityFilter("all");
          setRuntimeFilter("all");
        }}
        rowHighlight={(e) => (!e.isPublished ? "muted" : "default")}
        expandedRowIds={expandedEventIds}
        filterControls={
          <>
            <select
              aria-label="Filter status pelaksanaan event"
              value={runtimeFilter}
              onChange={(e) =>
                setRuntimeFilter(e.target.value as "all" | EventRuntimeStatus)
              }
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
            >
              <option value="all">Semua status</option>
              <option value="ongoing">Sedang Berlangsung</option>
              <option value="upcoming">Mendatang</option>
              <option value="completed">Selesai</option>
            </select>

            <select
              aria-label="Filter visibilitas event"
              value={visibilityFilter}
              onChange={(e) => setVisibilityFilter(e.target.value)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
            >
              <option value="all">Semua visibilitas</option>
              <option value="published">Ditampilkan</option>
              <option value="hidden">Disembunyikan</option>
            </select>
          </>
        }
        renderExpandedRow={(evt) => (
          <EventPeriodsExpandedPanel
            evt={evt}
            todayKey={todayKey}
            feedbackLinks={feedbackLinks}
            creatingQrPeriodId={creatingQrPeriodId}
            loadingDeletePeriodId={loadingDeletePeriodId}
            onAddPeriod={() => {
              setEditingPeriod(null);
              setPeriodModalEvent(evt);
              setPeriodForm({
                startsAt: todayKey,
                endsAt: todayKey,
                location: evt.periods[0]?.location ?? "",
              });
              setPeriodErrors({});
            }}
            onOpenQr={(period, publicCode) =>
              setQrModalTarget({
                heading: evt.name,
                subtitle: `${formatEventDateRangeShort(period.startsAt, period.endsAt)} · ${period.location}`,
                url: buildFeedbackPublicUrl(publicCode),
                fileSlug: publicCode,
                badgeLabel: "QR Event",
              })
            }
            onCreateQr={async (periodId) => {
              setCreatingQrPeriodId(periodId);
              try {
                setFeedback(await createFeedbackLink(periodId));
              } finally {
                setCreatingQrPeriodId(null);
              }
            }}
            onEditPeriod={(period) => {
              setEditingPeriod(period);
              setPeriodModalEvent(evt);
              setPeriodForm({
                startsAt: toWibDateKey(period.startsAt, false),
                endsAt: toWibDateKey(period.endsAt, true),
                location: period.location,
              });
              setPeriodErrors({});
            }}
            onDeletePeriod={(period) => void requestDeletePeriod(evt, period)}
            onAssignSpg={(period) => {
              const assignedIds = period.assignments.map((a) => a.userId);
              const available = activeSpgUsers.filter(
                (u) => !assignedIds.includes(u.id),
              );
              const pStart = toWibDateKey(period.startsAt, false);
              const pEnd = toWibDateKey(period.endsAt, true);
              setSelectedSpgId(available[0]?.id ?? "");
              setAssignRange({ startsAt: pStart, endsAt: pEnd });
              setAssignError(null);
              setAssignTarget({
                eventId: evt.id,
                eventName: evt.name,
                periodId: period.id,
                periodStartKey: pStart,
                periodEndKey: pEnd,
                assignedUserIds: assignedIds,
              });
            }}
            onEditShift={(period, asg) => {
              const pStart = toWibDateKey(period.startsAt, false);
              const pEnd = toWibDateKey(period.endsAt, true);
              setShiftForm({
                startsAt: asg.startsAt
                  ? toWibDateKey(asg.startsAt, false)
                  : pStart,
                endsAt: asg.endsAt ? toWibDateKey(asg.endsAt, true) : pEnd,
              });
              setShiftError(null);
              setEditingAssignment({
                eventId: evt.id,
                eventName: evt.name,
                periodId: period.id,
                periodStartKey: pStart,
                periodEndKey: pEnd,
                assignment: asg,
              });
            }}
            onRemoveSpg={(period, asg) =>
              setConfirmConfig({
                title: `Cabut penugasan ${asg.spgName}?`,
                description: `SPG tidak lagi terhubung pada periode event "${evt.name}".`,
                confirmLabel: "Cabut",
                tone: "danger",
                changes: [
                  {
                    field: "Penugasan SPG",
                    before: asg.spgName,
                    after: "Dicabut",
                  },
                ],
                onConfirm: async () =>
                  setFeedback(
                    await removeSpgAssignment(evt.id, period.id, asg.id),
                  ),
              })
            }
          />
        )}
      />

      {/* Modal Tambah / Ubah Event */}
      <FormModalDialog
        open={eventModalOpen}
        title={editingEvent ? "Ubah Event" : "Tambah Event"}
        onClose={() => setEventModalOpen(false)}
      >
        <form onSubmit={handleEventSubmit} noValidate className="space-y-4">
          <ImageUploadField
            label="Foto dokumentasi / poster event"
            value={eventForm.imageUrl}
            onChange={(url) => setEventForm((f) => ({ ...f, imageUrl: url }))}
            helperText="Ditampilkan pada kartu Event di Landing Page dan halaman Event (maks. 5 MB, otomatis dikonversi ke WebP)."
          />

          <div>
            <label className="block type-secondary font-bold text-ink">
              Nama event <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={eventForm.name}
              onChange={(e) => {
                setEventForm((f) => ({ ...f, name: e.target.value }));
                setEventErrors((err) => ({ ...err, name: "" }));
              }}
              placeholder="Contoh: Bazar Kementerian Keuangan"
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                eventErrors.name ? "border-danger" : "border-ink/50",
              )}
            />
            {eventErrors.name && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {eventErrors.name}
              </p>
            )}
          </div>

          <div>
            <label className="block type-secondary font-bold text-ink">
              Deskripsi singkat <span className="text-danger">*</span>
            </label>
            <textarea
              rows={2}
              value={eventForm.description}
              onChange={(e) => {
                setEventForm((f) => ({ ...f, description: e.target.value }));
                setEventErrors((err) => ({ ...err, description: "" }));
              }}
              className={cn(
                "mt-1 w-full rounded-control border bg-surface-card p-3 type-body text-ink",
                eventErrors.description ? "border-danger" : "border-ink/50",
              )}
            />
            {eventErrors.description && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {eventErrors.description}
              </p>
            )}
          </div>

          {!editingEvent && (
            <>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="block type-secondary font-bold text-ink">
                    Tanggal mulai <span className="text-danger">*</span>
                  </label>
                  <input
                    type="date"
                    value={eventForm.firstPeriodStartsAt}
                    onChange={(e) =>
                      setEventForm((f) => ({
                        ...f,
                        firstPeriodStartsAt: e.target.value,
                      }))
                    }
                    className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
                  />
                </div>
                <div>
                  <label className="block type-secondary font-bold text-ink">
                    Tanggal selesai <span className="text-danger">*</span>
                  </label>
                  <input
                    type="date"
                    value={eventForm.firstPeriodEndsAt}
                    onChange={(e) =>
                      setEventForm((f) => ({
                        ...f,
                        firstPeriodEndsAt: e.target.value,
                      }))
                    }
                    className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
                  />
                </div>
              </div>
              {eventErrors.dates && (
                <p role="alert" className="type-meta text-danger">
                  {eventErrors.dates}
                </p>
              )}

              <div>
                <label className="block type-secondary font-bold text-ink">
                  Lokasi periode awal <span className="text-danger">*</span>
                </label>
                <input
                  type="text"
                  value={eventForm.firstPeriodLocation}
                  onChange={(e) => {
                    setEventForm((f) => ({
                      ...f,
                      firstPeriodLocation: e.target.value,
                    }));
                    setEventErrors((err) => ({
                      ...err,
                      firstPeriodLocation: "",
                    }));
                  }}
                  placeholder="Contoh: Lobby Gedung A, Jl. Lapangan Banteng, Jakarta Pusat"
                  className={cn(
                    "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                    eventErrors.firstPeriodLocation
                      ? "border-danger"
                      : "border-ink/50",
                  )}
                />
                {eventErrors.firstPeriodLocation && (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {eventErrors.firstPeriodLocation}
                  </p>
                )}
              </div>
            </>
          )}

          <label className="inline-flex items-center gap-2 type-secondary text-ink">
            <input
              type="checkbox"
              checked={eventForm.isPublished}
              onChange={(e) =>
                setEventForm((f) => ({ ...f, isPublished: e.target.checked }))
              }
              className="size-4 accent-primary"
            />
            Tampilkan event di Landing Page publik
          </label>

          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setEventModalOpen(false)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              {editingEvent ? "Simpan Perubahan" : "Tambah Event"}
            </button>
          </div>
        </form>
      </FormModalDialog>

      {/* Modal Tambah / Ubah Periode */}
      <FormModalDialog
        open={Boolean(periodModalEvent)}
        title={editingPeriod ? "Ubah Periode Event" : "Tambah Periode Event"}
        subtitle={periodModalEvent?.name}
        onClose={() => {
          setPeriodModalEvent(null);
          setEditingPeriod(null);
        }}
      >
        <form onSubmit={handlePeriodSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Tanggal mulai <span className="text-danger">*</span>
              </label>
              <input
                type="date"
                value={periodForm.startsAt}
                onChange={(e) => {
                  setPeriodForm((f) => ({ ...f, startsAt: e.target.value }));
                  setPeriodErrors((err) => ({ ...err, dates: "" }));
                }}
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              />
            </div>
            <div>
              <label className="block type-secondary font-bold text-ink">
                Tanggal selesai <span className="text-danger">*</span>
              </label>
              <input
                type="date"
                value={periodForm.endsAt}
                onChange={(e) => {
                  setPeriodForm((f) => ({ ...f, endsAt: e.target.value }));
                  setPeriodErrors((err) => ({ ...err, dates: "" }));
                }}
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              />
            </div>
          </div>
          {periodErrors.dates && (
            <p role="alert" className="type-meta text-danger">
              {periodErrors.dates}
            </p>
          )}
          <div>
            <label className="block type-secondary font-bold text-ink">
              Lokasi periode <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={periodForm.location}
              onChange={(e) => {
                setPeriodForm((f) => ({ ...f, location: e.target.value }));
                setPeriodErrors((err) => ({ ...err, location: "" }));
              }}
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                periodErrors.location ? "border-danger" : "border-ink/50",
              )}
            />
            {periodErrors.location && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {periodErrors.location}
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => {
                setPeriodModalEvent(null);
                setEditingPeriod(null);
              }}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              {editingPeriod ? "Simpan Perubahan" : "Tambah Periode"}
            </button>
          </div>
        </form>
      </FormModalDialog>

      {/* Modal Tugaskan SPG */}
      <FormModalDialog
        open={Boolean(assignTarget)}
        title="Tugaskan SPG"
        subtitle={assignTarget?.eventName}
        onClose={() => setAssignTarget(null)}
      >
        <form onSubmit={handleAssignSubmit} className="space-y-4">
          {assignTarget &&
          activeSpgUsers.filter(
            (u) => !assignTarget.assignedUserIds.includes(u.id),
          ).length === 0 ? (
            <p className="rounded-control bg-surface-subtle p-3 type-secondary text-muted">
              Semua SPG aktif sudah ditugaskan pada periode ini. Tambahkan akun
              SPG baru di menu Pengguna bila diperlukan.
            </p>
          ) : (
            <>
              <div>
                <label className="block type-secondary font-bold text-ink">
                  Pilih SPG aktif
                </label>
                <select
                  value={selectedSpgId}
                  onChange={(e) => setSelectedSpgId(e.target.value)}
                  className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
                >
                  {activeSpgUsers
                    .filter(
                      (u) => !assignTarget?.assignedUserIds.includes(u.id),
                    )
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName} ({u.username})
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="block type-secondary font-bold text-ink">
                    Mulai bertugas
                  </label>
                  <input
                    type="date"
                    value={assignRange.startsAt}
                    min={assignTarget?.periodStartKey}
                    max={assignTarget?.periodEndKey}
                    onChange={(e) => {
                      setAssignRange((r) => ({
                        ...r,
                        startsAt: e.target.value,
                      }));
                      setAssignError(null);
                    }}
                    className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
                  />
                </div>
                <div>
                  <label className="block type-secondary font-bold text-ink">
                    Selesai bertugas
                  </label>
                  <input
                    type="date"
                    value={assignRange.endsAt}
                    min={assignTarget?.periodStartKey}
                    max={assignTarget?.periodEndKey}
                    onChange={(e) => {
                      setAssignRange((r) => ({ ...r, endsAt: e.target.value }));
                      setAssignError(null);
                    }}
                    className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
                  />
                </div>
              </div>
              {assignTarget && (
                <p className="type-meta text-muted">
                  Bawaan mengikuti penuh periode event (
                  {assignTarget.periodStartKey} s.d. {assignTarget.periodEndKey}
                  ). Ubah bila SPG hanya bertugas di sebagian hari.
                </p>
              )}
              {assignError && (
                <p role="alert" className="type-meta text-danger">
                  {assignError}
                </p>
              )}
            </>
          )}

          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setAssignTarget(null)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            {selectedSpgId && (
              <button
                type="submit"
                className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
              >
                Tugaskan SPG
              </button>
            )}
          </div>
        </form>
      </FormModalDialog>

      {/* Modal Ubah Rentang Shift SPG */}
      <FormModalDialog
        open={Boolean(editingAssignment)}
        title="Ubah Rentang Shift SPG"
        subtitle={
          editingAssignment
            ? `${editingAssignment.assignment.spgName} · ${editingAssignment.eventName}`
            : undefined
        }
        onClose={() => setEditingAssignment(null)}
      >
        {editingAssignment && (
          <form onSubmit={handleEditShiftSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="block type-secondary font-bold text-ink">
                  Mulai bertugas <span className="text-danger">*</span>
                </label>
                <input
                  type="date"
                  value={shiftForm.startsAt}
                  min={editingAssignment.periodStartKey}
                  max={editingAssignment.periodEndKey}
                  onChange={(e) => {
                    setShiftForm((s) => ({ ...s, startsAt: e.target.value }));
                    setShiftError(null);
                  }}
                  className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
                />
              </div>
              <div>
                <label className="block type-secondary font-bold text-ink">
                  Selesai bertugas <span className="text-danger">*</span>
                </label>
                <input
                  type="date"
                  value={shiftForm.endsAt}
                  min={editingAssignment.periodStartKey}
                  max={editingAssignment.periodEndKey}
                  onChange={(e) => {
                    setShiftForm((s) => ({ ...s, endsAt: e.target.value }));
                    setShiftError(null);
                  }}
                  className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
                />
              </div>
            </div>
            <p className="type-meta text-muted">
              Rentang periode event: {editingAssignment.periodStartKey} s.d.{" "}
              {editingAssignment.periodEndKey}.
            </p>
            {shiftError && (
              <p role="alert" className="type-meta text-danger">
                {shiftError}
              </p>
            )}
            <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
              <button
                type="button"
                onClick={() => setEditingAssignment(null)}
                className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
              >
                Batal
              </button>
              <button
                type="submit"
                className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        )}
      </FormModalDialog>

      <QrPosterModal
        target={qrModalTarget}
        onClose={() => setQrModalTarget(null)}
      />

      <ConfirmActionDialog
        config={confirmConfig}
        onClose={() => setConfirmConfig(null)}
      />
    </div>
  );
}

interface EventPeriodsExpandedPanelProps {
  evt: SuperadminEvent;
  todayKey: string;
  feedbackLinks: SuperadminFeedbackLink[];
  creatingQrPeriodId: string | null;
  loadingDeletePeriodId: string | null;
  onAddPeriod: () => void;
  onOpenQr: (period: SuperadminEventPeriod, publicCode: string) => void;
  onCreateQr: (periodId: string) => Promise<void>;
  onEditPeriod: (period: SuperadminEventPeriod) => void;
  onDeletePeriod: (period: SuperadminEventPeriod) => void;
  onAssignSpg: (period: SuperadminEventPeriod) => void;
  onEditShift: (
    period: SuperadminEventPeriod,
    asg: EventPeriodAssignment,
  ) => void;
  onRemoveSpg: (
    period: SuperadminEventPeriod,
    asg: EventPeriodAssignment,
  ) => void;
}

function EventPeriodsExpandedPanel({
  evt,
  todayKey,
  feedbackLinks,
  creatingQrPeriodId,
  loadingDeletePeriodId,
  onAddPeriod,
  onOpenQr,
  onCreateQr,
  onEditPeriod,
  onDeletePeriod,
  onAssignSpg,
  onEditShift,
  onRemoveSpg,
}: EventPeriodsExpandedPanelProps) {
  const [periodStatusFilter, setPeriodStatusFilter] = useState<
    "all" | EventRuntimeStatus
  >("all");
  const [periodQuery, setPeriodQuery] = useState("");
  const [periodPage, setPeriodPage] = useState(1);

  const sortedPeriods = useMemo(
    () => sortPeriodsByPriority(evt.periods, todayKey),
    [evt.periods, todayKey],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<EventRuntimeStatus, number> = {
      ongoing: 0,
      upcoming: 0,
      completed: 0,
    };
    for (const p of sortedPeriods) {
      counts[getPeriodRuntimeStatus(p, todayKey)] += 1;
    }
    return counts;
  }, [sortedPeriods, todayKey]);

  const filteredPeriods = useMemo(() => {
    const q = periodQuery.trim().toLowerCase();
    return sortedPeriods.filter((p) => {
      if (
        periodStatusFilter !== "all" &&
        getPeriodRuntimeStatus(p, todayKey) !== periodStatusFilter
      ) {
        return false;
      }
      if (!q) return true;
      const dateRange = formatEventDateRangeShort(
        p.startsAt,
        p.endsAt,
      ).toLowerCase();
      return (
        p.location.toLowerCase().includes(q) ||
        dateRange.includes(q) ||
        p.assignments.some((a) => a.spgName.toLowerCase().includes(q))
      );
    });
  }, [sortedPeriods, periodStatusFilter, periodQuery, todayKey]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredPeriods.length / EVENT_PERIODS_PER_PAGE),
  );
  const safePage = Math.min(periodPage, totalPages);
  const paginatedPeriods = useMemo(() => {
    const start = (safePage - 1) * EVENT_PERIODS_PER_PAGE;
    return filteredPeriods.slice(start, start + EVENT_PERIODS_PER_PAGE);
  }, [filteredPeriods, safePage]);

  const showFilterToolbar = evt.periods.length > EVENT_PERIODS_PER_PAGE;
  const hasActiveFilter =
    periodStatusFilter !== "all" || periodQuery.trim().length > 0;

  return (
    <div className="relative pl-4 md:pl-8">
      <span
        aria-hidden="true"
        className="absolute left-1.5 top-0 bottom-2 w-0.5 rounded-full bg-primary/35 md:left-3.5"
      />
      <div className="space-y-3 rounded-panel border border-ink/15 bg-surface-card p-3.5 md:p-4">
        {/* Header Rincian Event yang ringkas */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/10 pb-2.5">
          <div className="min-w-0">
            <p className="type-secondary font-bold text-ink">
              Jadwal Periode &amp; Tim SPG —{" "}
              <span className="text-primary">{evt.name}</span>
            </p>
            <p className="type-meta text-muted">
              {evt.periods.length} periode · Diurutkan dari yang berlangsung,
              mendatang, lalu selesai terbaru.
            </p>
          </div>

          <button
            type="button"
            onClick={onAddPeriod}
            className="hit-target inline-flex items-center gap-1.5 rounded-control border border-primary/40 bg-surface-card px-3 type-meta font-bold text-primary hover:bg-primary hover:text-cream"
          >
            <CalendarPlus aria-hidden="true" className="size-3.5" />
            Tambah Periode
          </button>
        </div>

        {/* Toolbar filter & pencarian periode (tampil otomatis bila periode > 5 agar tidak memanjang) */}
        {showFilterToolbar && (
          <div className="flex flex-col gap-2.5 rounded-control border border-ink/10 bg-surface-subtle/60 p-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div
              role="group"
              aria-label={`Filter status periode ${evt.name}`}
              className="flex flex-wrap items-center gap-1.5"
            >
              {(
                [
                  { id: "all", label: "Semua", count: sortedPeriods.length },
                  {
                    id: "ongoing",
                    label: "Berlangsung",
                    count: statusCounts.ongoing,
                  },
                  {
                    id: "upcoming",
                    label: "Mendatang",
                    count: statusCounts.upcoming,
                  },
                  {
                    id: "completed",
                    label: "Selesai",
                    count: statusCounts.completed,
                  },
                ] as const
              )
                .filter((opt) => opt.id === "all" || opt.count > 0)
                .map((opt) => {
                  const active = periodStatusFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setPeriodStatusFilter(opt.id);
                        setPeriodPage(1);
                      }}
                      className={cn(
                        "hit-target inline-flex items-center gap-1.5 rounded-full border px-3 type-meta font-bold transition-colors",
                        active
                          ? "border-primary bg-primary text-cream"
                          : "border-ink/20 bg-surface-card text-ink hover:bg-surface-warm",
                      )}
                    >
                      <span>{opt.label}</span>
                      <span
                        className={cn(
                          "tabular-nums",
                          active ? "text-cream/85" : "text-muted",
                        )}
                      >
                        ({opt.count})
                      </span>
                    </button>
                  );
                })}
            </div>

            <div className="relative w-full lg:max-w-xs">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted"
              />
              <input
                type="search"
                aria-label={`Cari lokasi, tanggal, atau SPG pada periode ${evt.name}`}
                value={periodQuery}
                onChange={(e) => {
                  setPeriodQuery(e.target.value);
                  setPeriodPage(1);
                }}
                placeholder="Cari lokasi, tanggal, atau SPG…"
                className="hit-target w-full rounded-control border border-ink/25 bg-surface-card pl-9 pr-9 type-meta text-ink placeholder:text-muted"
              />
              {periodQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setPeriodQuery("");
                    setPeriodPage(1);
                  }}
                  aria-label="Hapus pencarian periode"
                  className="hit-target absolute right-0 top-1/2 grid -translate-y-1/2 place-items-center text-muted hover:text-ink"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {evt.periods.length === 0 ? (
          <p className="py-4 text-center type-secondary text-muted">
            Belum ada periode jadwal pada event ini. Klik &ldquo;Tambah
            Periode&rdquo; untuk menjadwalkan pelaksanaan baru.
          </p>
        ) : filteredPeriods.length === 0 ? (
          <div className="rounded-control border border-ink/12 bg-surface-subtle/50 p-4 text-center">
            <p className="type-secondary text-muted">
              Tidak ada periode yang sesuai dengan filter saat ini.
            </p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setPeriodStatusFilter("all");
                  setPeriodQuery("");
                  setPeriodPage(1);
                }}
                className="mt-2.5 hit-target inline-flex items-center rounded-control border border-primary px-3 type-meta font-bold text-primary hover:bg-primary hover:text-cream"
              >
                Reset filter periode
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {paginatedPeriods.map((period) => {
              const pStatus = getPeriodRuntimeStatus(period, todayKey);
              const pMeta = RUNTIME_STATUS_META[pStatus];
              const periodRevenue = period.assignments.reduce(
                (s, a) => s + a.revenue,
                0,
              );
              const periodQr = feedbackLinks.find(
                (fl) => fl.periodId === period.id && fl.status !== "REVOKED",
              );

              return (
                <div
                  key={period.id}
                  className={cn(
                    "space-y-3 rounded-panel border p-3.5",
                    pStatus === "ongoing"
                      ? "border-success/45 bg-success/5"
                      : "border-ink/12 bg-surface-subtle/60",
                  )}
                >
                  {/* Baris 1: Info Periode & Aksi Ringkas */}
                  <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 type-meta font-bold",
                            pMeta.badgeClass,
                          )}
                        >
                          {pStatus === "ongoing" && (
                            <span
                              aria-hidden="true"
                              className="size-1.5 rounded-full bg-cream animate-pulse"
                            />
                          )}
                          {pMeta.label}
                        </span>
                        <span className="type-secondary font-bold text-ink">
                          {formatEventDateRangeShort(
                            period.startsAt,
                            period.endsAt,
                          )}
                        </span>
                        <span className="type-meta tabular-nums text-muted">
                          · Omzet{" "}
                          <strong className="text-ink">
                            {formatRupiah(periodRevenue)}
                          </strong>
                        </span>
                      </div>
                      <p className="mt-0.5 type-meta text-muted">
                        {period.location}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        href={`/superadmin/stok?period=${encodeURIComponent(period.id)}`}
                        className="hit-target inline-flex items-center gap-1 rounded-control border border-primary/40 bg-surface-card px-2.5 type-meta font-bold text-primary hover:bg-primary hover:text-cream"
                      >
                        <Package aria-hidden="true" className="size-3.5" />
                        Stok
                      </Link>

                      {periodQr ? (
                        <Tooltip label="Lihat, salin link, atau cetak QR ulasan periode ini">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenQr(period, periodQr.publicCode)
                            }
                            className="hit-target inline-flex items-center gap-1 rounded-control border border-secondary bg-surface-card px-2.5 type-meta font-bold text-secondary hover:bg-secondary hover:text-cream"
                          >
                            <QrCode aria-hidden="true" className="size-3.5" />
                            QR
                          </button>
                        </Tooltip>
                      ) : (
                        <Tooltip label="Terbitkan QR ulasan untuk periode ini">
                          <button
                            type="button"
                            disabled={creatingQrPeriodId === period.id}
                            onClick={() => void onCreateQr(period.id)}
                            className="hit-target inline-flex items-center gap-1 rounded-control border border-ink/30 bg-surface-card px-2.5 type-meta font-bold text-ink hover:bg-surface-warm disabled:opacity-50"
                          >
                            <QrCode
                              aria-hidden="true"
                              className="size-3.5 text-primary"
                            />
                            {creatingQrPeriodId === period.id ? "…" : "Buat QR"}
                          </button>
                        </Tooltip>
                      )}

                      <Tooltip label="Ubah tanggal atau lokasi periode">
                        <button
                          type="button"
                          onClick={() => onEditPeriod(period)}
                          aria-label={`Ubah periode ${evt.name}`}
                          className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-warm"
                        >
                          <Pencil aria-hidden="true" className="size-3.5" />
                        </button>
                      </Tooltip>

                      <Tooltip label="Hapus permanen periode ini beserta seluruh datanya">
                        <button
                          type="button"
                          disabled={loadingDeletePeriodId === period.id}
                          onClick={() => onDeletePeriod(period)}
                          aria-label={`Hapus periode ${period.location}`}
                          className="hit-target grid place-items-center rounded-control border border-danger/35 bg-surface-card text-danger hover:bg-danger hover:text-cream disabled:opacity-55"
                        >
                          {loadingDeletePeriodId === period.id ? (
                            <Loader2
                              aria-hidden="true"
                              className="size-3.5 animate-spin"
                            />
                          ) : (
                            <Trash2 aria-hidden="true" className="size-3.5" />
                          )}
                        </button>
                      </Tooltip>
                    </div>
                  </div>

                  {/* Baris 2: Strip SPG terpadu di dalam kartu periode */}
                  <div className="border-t border-ink/10 pt-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 type-meta font-bold text-muted">
                        <Users aria-hidden="true" className="size-3.5" />
                        SPG Bertugas ({period.assignments.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => onAssignSpg(period)}
                        className="hit-target inline-flex items-center gap-1 rounded-control bg-primary px-3 type-meta font-bold text-cream hover:bg-primary-hover"
                      >
                        <UserPlus aria-hidden="true" className="size-3.5" />
                        Tugaskan SPG
                      </button>
                    </div>

                    {period.assignments.length === 0 ? (
                      <p className="mt-2 type-meta text-muted">
                        Belum ada SPG ditugaskan pada periode ini.
                      </p>
                    ) : (
                      <div className="mt-2 grid grid-cols-1 gap-2 lg:grid-cols-2">
                        {period.assignments.map((asg) => (
                          <div
                            key={asg.id}
                            className="flex items-center justify-between gap-2 rounded-control border border-ink/12 bg-surface-card px-3 py-2"
                          >
                            <div className="min-w-0">
                              <Tooltip
                                label={
                                  asg.startsAt && asg.endsAt
                                    ? `${asg.spgName} · ${formatEventDateRangeShort(asg.startsAt, asg.endsAt)}`
                                    : asg.spgName
                                }
                              >
                                <p className="truncate type-secondary font-bold text-ink">
                                  {asg.spgName}
                                  {asg.startsAt && asg.endsAt && (
                                    <span className="ml-1.5 font-normal type-meta text-primary">
                                      ·{" "}
                                      {formatEventDateRangeShort(
                                        asg.startsAt,
                                        asg.endsAt,
                                      )}
                                    </span>
                                  )}
                                </p>
                              </Tooltip>
                              <p className="type-meta tabular-nums text-muted">
                                {formatRupiah(asg.revenue)} · {asg.itemsSold}{" "}
                                pcs ({asg.salesCount} trx) · Sisa{" "}
                                {asg.remainingStockPcs} pcs
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <Tooltip label="Ubah rentang shift SPG">
                                <button
                                  type="button"
                                  onClick={() => onEditShift(period, asg)}
                                  aria-label={`Ubah shift ${asg.spgName}`}
                                  className="hit-target grid place-items-center rounded-control border border-ink/20 bg-surface-card text-ink hover:bg-surface-subtle"
                                >
                                  <Pencil
                                    aria-hidden="true"
                                    className="size-3.5"
                                  />
                                </button>
                              </Tooltip>
                              <Tooltip label="Cabut penugasan SPG">
                                <button
                                  type="button"
                                  onClick={() => onRemoveSpg(period, asg)}
                                  aria-label={`Cabut penugasan ${asg.spgName}`}
                                  className="hit-target grid place-items-center rounded-control border border-danger/35 bg-surface-card text-danger hover:bg-danger hover:text-cream"
                                >
                                  <UserMinus
                                    aria-hidden="true"
                                    className="size-3.5"
                                  />
                                </button>
                              </Tooltip>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            <ClientPaginationBar
              ariaLabel={`Navigasi halaman periode ${evt.name}`}
              currentPage={safePage}
              totalItems={filteredPeriods.length}
              pageSize={EVENT_PERIODS_PER_PAGE}
              itemLabel="periode"
              onPageChange={setPeriodPage}
              className="pt-1"
            />
          </div>
        )}
      </div>
    </div>
  );
}
