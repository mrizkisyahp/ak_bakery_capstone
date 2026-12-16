"use client";

import {
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  Layers,
  Package,
  Pencil,
  Plus,
  QrCode,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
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
import { formatRupiah } from "@/lib/format";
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

export function SuperadminEventsView() {
  const {
    todayKey,
    events,
    users,
    feedbackLinks,
    createEvent,
    updateEvent,
    toggleEventVisibility,
    addEventPeriod,
    updateEventPeriod,
    assignSpgToPeriod,
    updateSpgAssignment,
    removeSpgAssignment,
    createFeedbackLink,
  } = useSuperadminStore();

  const [expandedEventIds, setExpandedEventIds] = useState<string[]>(() =>
    events[0]?.id ? [events[0].id] : [],
  );
  const [eventSubTabs, setEventSubTabs] = useState<
    Record<string, "periods" | "spg">
  >({});
  const [visibilityFilter, setVisibilityFilter] = useState("all");
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);
  const [creatingQrPeriodId, setCreatingQrPeriodId] = useState<string | null>(
    null,
  );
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

  const filteredEvents = useMemo(() => {
    if (visibilityFilter === "published") {
      return events.filter((e) => e.isPublished);
    }
    if (visibilityFilter === "hidden") {
      return events.filter((e) => !e.isPublished);
    }
    return events;
  }, [events, visibilityFilter]);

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
      id: "name",
      header: "Event & Periode Terbaru",
      initialWidth: 340,
      minWidth: 250,
      sortValue: (e) => e.name,
      cell: (e) => {
        const latest = e.periods[0];
        const isOpen = expandedEventIds.includes(e.id);
        return (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => toggleEventExpanded(e.id)}
              aria-expanded={isOpen}
              aria-label={`${isOpen ? "Tutup" : "Buka"} rincian periode dan SPG untuk ${e.name}`}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-1 rounded-control border px-2.5 type-meta font-bold transition-colors duration-150",
                isOpen
                  ? "border-primary bg-primary text-cream"
                  : "border-ink/40 bg-surface-subtle text-ink hover:bg-surface-warm",
              )}
            >
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-4 transition-transform duration-150",
                  isOpen && "rotate-180",
                )}
              />
              <span>{isOpen ? "Tutup" : "Detail"}</span>
            </button>

            <div className="relative hidden size-10 shrink-0 overflow-hidden rounded-control border border-ink/15 bg-surface-subtle md:block">
              <SafeImage
                src={e.imageUrl}
                alt={e.name}
                fill
                sizes="40px"
                unoptimized={Boolean(e.imageUrl?.startsWith("data:"))}
                className="object-cover"
              />
            </div>

            <div className="min-w-0">
              <p className="font-bold text-ink">{e.name}</p>
              <p className="mt-0.5 type-meta text-muted">
                {latest
                  ? `${formatEventDateRangeShort(latest.startsAt, latest.endsAt)} · ${e.periods.length} periode`
                  : "Belum ada periode"}
              </p>
            </div>
          </div>
        );
      },
    },
    {
      id: "spgCount",
      header: "SPG Bertugas",
      align: "center",
      initialWidth: 120,
      sortValue: (e) =>
        e.periods.reduce((s, p) => s + p.assignments.length, 0),
      cell: (e) => {
        const latestCount = e.periods[0]?.assignments.length ?? 0;
        return (
          <span className="rounded-full bg-surface-subtle px-2.5 py-0.5 type-meta font-bold tabular-nums text-ink">
            {latestCount} SPG
          </span>
        );
      },
    },
    {
      id: "revenue",
      header: "Omzet Event",
      align: "right",
      initialWidth: 145,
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
        return <span className="font-bold">{formatRupiah(total)}</span>;
      },
    },
    {
      id: "status",
      header: "Landing Page",
      initialWidth: 165,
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
      initialWidth: 120,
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
          <Tooltip label="Ubah event">
            <button
              type="button"
              onClick={() => openEditEvent(e)}
              aria-label={`Ubah ${e.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <Pencil aria-hidden="true" className="size-4" />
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

      <div className="grid grid-cols-3 gap-2 md:gap-4">
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <CalendarDays
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span>Total Event</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {events.length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Event
            </span>
          </p>
        </div>
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Layers
              aria-hidden="true"
              className="size-4 shrink-0 text-secondary"
            />
            <span>Total Periode</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-primary md:text-2xl">
            {events.reduce((s, e) => s + e.periods.length, 0)}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Periode
            </span>
          </p>
        </div>
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Users aria-hidden="true" className="size-4 shrink-0 text-success" />
            <span>SPG Aktif</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-success md:text-2xl">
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
        caption="Daftar event dan penugasan SPG AK Bakery"
        searchPlaceholder="Cari nama event atau lokasi…"
        searchFilter={(e, q) =>
          e.name.toLowerCase().includes(q) ||
          e.periods.some((p) => p.location.toLowerCase().includes(q))
        }
        hasActiveExternalFilters={visibilityFilter !== "all"}
        onResetExternalFilters={() => setVisibilityFilter("all")}
        rowHighlight={(e) => (!e.isPublished ? "muted" : "default")}
        expandedRowIds={expandedEventIds}
        filterControls={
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
        }
        renderExpandedRow={(evt) => {
          const activeTab = eventSubTabs[evt.id] ?? "periods";
          const totalAssignments = evt.periods.reduce(
            (sum, p) => sum + p.assignments.length,
            0,
          );

          return (
            <div className="relative pl-5 md:pl-10">
              {/* Garis penghubung hierarki agar hubungan induk event -> anak periode jelas walau banyak event dibuka sekaligus */}
              <span
                aria-hidden="true"
                className="absolute left-2 top-0 bottom-2 w-0.5 rounded-full bg-primary/35 md:left-4"
              />
              <div className="space-y-3 rounded-panel border border-ink/15 bg-surface-card p-3.5 md:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/12 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="type-secondary font-bold text-primary">
                      {evt.name}
                    </p>
                    <div
                      role="tablist"
                      aria-label={`Sub-tab rincian ${evt.name}`}
                      className="inline-flex rounded-full border border-ink/15 bg-surface-subtle p-0.5"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === "periods"}
                        onClick={() =>
                          setEventSubTabs((prev) => ({
                            ...prev,
                            [evt.id]: "periods",
                          }))
                        }
                        className={cn(
                          "rounded-full px-3 py-1.5 type-meta font-bold transition-colors duration-150",
                          activeTab === "periods"
                            ? "bg-primary text-cream"
                            : "text-ink hover:bg-surface-warm",
                        )}
                      >
                        Periode &amp; QR ({evt.periods.length})
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === "spg"}
                        onClick={() =>
                          setEventSubTabs((prev) => ({
                            ...prev,
                            [evt.id]: "spg",
                          }))
                        }
                        className={cn(
                          "rounded-full px-3 py-1.5 type-meta font-bold transition-colors duration-150",
                          activeTab === "spg"
                            ? "bg-primary text-cream"
                            : "text-ink hover:bg-surface-warm",
                        )}
                      >
                        Penugasan SPG ({totalAssignments})
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingPeriod(null);
                      setPeriodModalEvent(evt);
                      setPeriodForm({
                        startsAt: todayKey,
                        endsAt: todayKey,
                        location: evt.periods[0]?.location ?? "",
                      });
                      setPeriodErrors({});
                    }}
                    className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/40 bg-surface-card px-3 type-meta font-bold text-ink hover:bg-surface"
                  >
                    <CalendarPlus aria-hidden="true" className="size-3.5" />
                    Tambah Periode
                  </button>
                </div>

                {activeTab === "periods" ? (
                  <div className="space-y-2.5">
                    {evt.periods.map((period) => {
                      const start = period.startsAt.slice(0, 10);
                      const end = period.endsAt.slice(0, 10);
                      const statusLabel =
                        start <= todayKey && todayKey < end
                          ? "Sedang Berlangsung"
                          : todayKey < start
                            ? "Mendatang"
                            : "Selesai";
                      const periodRevenue = period.assignments.reduce(
                        (s, a) => s + a.revenue,
                        0,
                      );
                      const periodQr = feedbackLinks.find(
                        (fl) =>
                          fl.periodId === period.id &&
                          fl.status !== "REVOKED",
                      );

                      return (
                        <div
                          key={period.id}
                          className="flex flex-col gap-3 rounded-control border border-ink/15 bg-surface-subtle p-3.5 md:flex-row md:items-center md:justify-between"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={cn(
                                  "rounded-full px-2.5 py-0.5 type-meta font-bold",
                                  statusLabel === "Sedang Berlangsung"
                                    ? "bg-secondary text-cream"
                                    : statusLabel === "Mendatang"
                                      ? "bg-surface-warm text-ink"
                                      : "border border-ink/20 bg-surface-card text-muted",
                                )}
                              >
                                {statusLabel}
                              </span>
                              <span className="type-secondary font-bold text-ink">
                                {formatEventDateRangeShort(
                                  period.startsAt,
                                  period.endsAt,
                                )}
                              </span>
                            </div>
                            <p className="mt-1 type-meta text-muted">
                              {period.location}
                            </p>
                            <p className="mt-1 type-meta tabular-nums text-ink/80">
                              {period.assignments.length} SPG ditugaskan · Omzet{" "}
                              <strong>{formatRupiah(periodRevenue)}</strong>
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {periodQr ? (
                              <Tooltip label="Lihat, salin link, atau cetak QR ulasan khusus event ini">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setQrModalTarget({
                                      heading: evt.name,
                                      subtitle: `${formatEventDateRangeShort(period.startsAt, period.endsAt)} · ${period.location}`,
                                      url: buildFeedbackPublicUrl(
                                        periodQr.publicCode,
                                      ),
                                      fileSlug: periodQr.publicCode,
                                      badgeLabel: "QR Event",
                                    })
                                  }
                                  className="hit-target inline-flex items-center gap-1.5 rounded-control border border-secondary bg-surface-card px-3 type-meta font-bold text-secondary hover:bg-secondary hover:text-cream"
                                >
                                  <QrCode
                                    aria-hidden="true"
                                    className="size-3.5"
                                  />
                                  Lihat QR Event
                                </button>
                              </Tooltip>
                            ) : (
                              <Tooltip label="Terbitkan QR ulasan yang otomatis terhubung ke event ini">
                                <button
                                  type="button"
                                  disabled={creatingQrPeriodId === period.id}
                                  onClick={async () => {
                                    setCreatingQrPeriodId(period.id);
                                    try {
                                      setFeedback(
                                        await createFeedbackLink(period.id),
                                      );
                                    } finally {
                                      setCreatingQrPeriodId(null);
                                    }
                                  }}
                                  className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/40 bg-surface-card px-3 type-meta font-bold text-ink hover:bg-surface disabled:opacity-50"
                                >
                                  <QrCode
                                    aria-hidden="true"
                                    className="size-3.5 text-primary"
                                  />
                                  {creatingQrPeriodId === period.id
                                    ? "Membuat QR…"
                                    : "Buat QR Feedback"}
                                </button>
                              </Tooltip>
                            )}

                            <Link
                              href={`/superadmin/stok?period=${encodeURIComponent(period.id)}`}
                              className="hit-target inline-flex items-center gap-1.5 rounded-control border border-primary/40 bg-surface-card px-3 type-meta font-bold text-primary hover:bg-primary hover:text-cream"
                            >
                              <Package
                                aria-hidden="true"
                                className="size-3.5"
                              />
                              Stok Harian
                            </Link>

                            <button
                              type="button"
                              onClick={() =>
                                setEventSubTabs((prev) => ({
                                  ...prev,
                                  [evt.id]: "spg",
                                }))
                              }
                              className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/25 bg-surface-card px-3 type-meta font-bold text-ink hover:bg-surface-warm"
                            >
                              <Users aria-hidden="true" className="size-3.5" />
                              Kelola SPG
                            </button>

                            <Tooltip label="Ubah tanggal atau lokasi periode ini">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPeriod(period);
                                  setPeriodModalEvent(evt);
                                  setPeriodForm({
                                    startsAt: toWibDateKey(
                                      period.startsAt,
                                      false,
                                    ),
                                    endsAt: toWibDateKey(period.endsAt, true),
                                    location: period.location,
                                  });
                                  setPeriodErrors({});
                                }}
                                aria-label={`Ubah periode ${evt.name}`}
                                className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-warm"
                              >
                                <Pencil
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                              </button>
                            </Tooltip>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {evt.periods.map((period) => (
                      <div
                        key={period.id}
                        className="rounded-control border border-ink/15 bg-surface-subtle p-3.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="type-secondary font-bold text-ink">
                              {formatEventDateRangeShort(
                                period.startsAt,
                                period.endsAt,
                              )}
                            </p>
                            <p className="type-meta text-muted">
                              {period.location}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              href={`/superadmin/stok?period=${encodeURIComponent(period.id)}`}
                              className="hit-target inline-flex items-center gap-1.5 rounded-control border border-primary/40 bg-surface-card px-3 type-meta font-bold text-primary hover:bg-primary hover:text-cream"
                            >
                              <Package
                                aria-hidden="true"
                                className="size-3.5"
                              />
                              Atur Stok Harian
                            </Link>
                            <button
                              type="button"
                              onClick={() => {
                                const assignedIds = period.assignments.map(
                                  (a) => a.userId,
                                );
                                const available = activeSpgUsers.filter(
                                  (u) => !assignedIds.includes(u.id),
                                );
                                const pStart = toWibDateKey(
                                  period.startsAt,
                                  false,
                                );
                                const pEnd = toWibDateKey(period.endsAt, true);
                                setSelectedSpgId(available[0]?.id ?? "");
                                setAssignRange({
                                  startsAt: pStart,
                                  endsAt: pEnd,
                                });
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
                              className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-3 type-meta font-bold text-cream hover:bg-primary-hover"
                            >
                              <UserPlus
                                aria-hidden="true"
                                className="size-3.5"
                              />
                              Tugaskan SPG
                            </button>
                          </div>
                        </div>

                        {period.assignments.length === 0 ? (
                          <p className="mt-2.5 type-meta text-muted">
                            Belum ada SPG ditugaskan pada periode ini.
                          </p>
                        ) : (
                          <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                            {period.assignments.map((asg) => (
                              <div
                                key={asg.id}
                                className="flex items-center justify-between gap-3 rounded-control border border-ink/15 bg-surface-card px-3 py-2.5"
                              >
                                <div className="min-w-0">
                                  <p className="truncate type-secondary font-bold text-ink">
                                    {asg.spgName}
                                  </p>
                                  {asg.startsAt && asg.endsAt && (
                                    <p className="type-meta text-primary">
                                      Shift:{" "}
                                      {formatEventDateRangeShort(
                                        asg.startsAt,
                                        asg.endsAt,
                                      )}
                                    </p>
                                  )}
                                  <p className="type-meta tabular-nums text-muted">
                                    {formatRupiah(asg.revenue)} ·{" "}
                                    {asg.itemsSold} pcs ({asg.salesCount}{" "}
                                    transaksi) · Sisa {asg.remainingStockPcs}{" "}
                                    pcs
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <Tooltip label="Ubah rentang tanggal shift SPG">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const pStart = toWibDateKey(
                                          period.startsAt,
                                          false,
                                        );
                                        const pEnd = toWibDateKey(
                                          period.endsAt,
                                          true,
                                        );
                                        setShiftForm({
                                          startsAt: asg.startsAt
                                            ? toWibDateKey(asg.startsAt, false)
                                            : pStart,
                                          endsAt: asg.endsAt
                                            ? toWibDateKey(asg.endsAt, true)
                                            : pEnd,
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
                                      aria-label={`Ubah shift ${asg.spgName}`}
                                      className="hit-target grid shrink-0 place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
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
                                      onClick={() =>
                                        setConfirmConfig({
                                          title: `Cabut penugasan ${asg.spgName}?`,
                                          description: `SPG tidak lagi terhubung pada periode event "${evt.name}".`,
                                          confirmLabel: "Hapus",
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
                                              await removeSpgAssignment(
                                                evt.id,
                                                period.id,
                                                asg.id,
                                              ),
                                            ),
                                        })
                                      }
                                      aria-label={`Cabut penugasan ${asg.spgName}`}
                                      className="hit-target grid shrink-0 place-items-center rounded-control border border-danger/35 bg-surface-card text-danger hover:bg-danger hover:text-cream"
                                    >
                                      <UserMinus
                                        aria-hidden="true"
                                        className="size-4"
                                      />
                                    </button>
                                  </Tooltip>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        }}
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
            uploadFolder="events"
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
