"use client";

import {
  Ban,
  Clock,
  Eye,
  Globe,
  Info,
  QrCode,
  Star,
  Trash2,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Tabs } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { VisibilitySwitch } from "@/components/ui/visibility-switch";
import {
  QrPosterModal,
  type QrPosterTarget,
} from "@/features/feedback/components/qr-poster-modal";
import {
  buildFeedbackPublicUrl,
  buildGeneralFeedbackPublicUrl,
} from "@/features/feedback/lib/qr-local";
import { formatEventDateRangeShort } from "@/features/spg/lib/format-spg";
import { cn } from "@/lib/cn";
import { useSuperadminStore } from "../context/superadmin-store";
import type {
  ActionFeedback,
  FeedbackLinkStatus,
  FeedbackStatus,
  SuperadminFeedbackLink,
  SuperadminTestimonial,
} from "../types";
import {
  ConfirmActionDialog,
  FormModalDialog,
  SuperadminFeedbackBanner,
  type ConfirmActionConfig,
} from "./confirm-dialog";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";

const LANDING_TESTIMONIAL_LIMIT = 6;

const STATUS_LABELS: Record<FeedbackStatus, string> = {
  PENDING: "Perlu Ditinjau",
  PUBLISHED: "Ditampilkan",
  HIDDEN: "Disembunyikan",
};

const QR_STATUS_LABELS: Record<FeedbackLinkStatus, string> = {
  ACTIVE: "Aktif",
  NOT_STARTED: "Belum Mulai",
  EXPIRED: "Periode Berakhir",
  REVOKED: "Dicabut",
  EVENT_INACTIVE: "Event Nonaktif",
};

export function SuperadminTestimonialsView() {
  const {
    events,
    testimonials,
    feedbackLinks,
    createFeedbackLink,
    revokeFeedbackLink,
    setTestimonialStatus,
    deleteTestimonial,
  } = useSuperadminStore();

  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [qrStatusFilter, setQrStatusFilter] = useState<string>("all");
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);
  const [createQrOpen, setCreateQrOpen] = useState(false);
  const [selectedPeriodId, setSelectedPeriodId] = useState("");
  const [createQrError, setCreateQrError] = useState<string | null>(null);
  const [qrModalTarget, setQrModalTarget] = useState<QrPosterTarget | null>(
    null,
  );
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmActionConfig | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);

  const periodOptions = useMemo(() => {
    const activeLinkPeriodIds = new Set(
      feedbackLinks
        .filter((fl) => fl.status !== "REVOKED")
        .map((fl) => fl.periodId),
    );
    const list: Array<{
      periodId: string;
      eventName: string;
      dateRange: string;
      location: string;
      hasActiveQr: boolean;
    }> = [];
    for (const evt of events) {
      for (const period of evt.periods) {
        list.push({
          periodId: period.id,
          eventName: evt.name,
          dateRange: formatEventDateRangeShort(period.startsAt, period.endsAt),
          location: period.location,
          hasActiveQr: activeLinkPeriodIds.has(period.id),
        });
      }
    }
    return list;
  }, [events, feedbackLinks]);

  const filteredTestimonials = useMemo(() => {
    if (statusFilter === "all") return testimonials;
    return testimonials.filter((t) => t.publicationStatus === statusFilter);
  }, [testimonials, statusFilter]);

  const filteredLinks = useMemo(() => {
    if (qrStatusFilter === "all") return feedbackLinks;
    return feedbackLinks.filter((fl) => fl.status === qrStatusFilter);
  }, [feedbackLinks, qrStatusFilter]);

  // Peta 6 ulasan terbaru berstatus PUBLISHED yang otomatis tampil di Landing Page
  const featuredSlotById = useMemo(() => {
    const publishedSorted = testimonials
      .filter((t) => t.publicationStatus === "PUBLISHED")
      .sort(
        (a, b) =>
          new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime(),
      );
    const map = new Map<string, number>();
    publishedSorted
      .slice(0, LANDING_TESTIMONIAL_LIMIT)
      .forEach((item, idx) => map.set(item.id, idx + 1));
    return map;
  }, [testimonials]);

  const counts = useMemo(
    () => ({
      pending: testimonials.filter((t) => t.publicationStatus === "PENDING")
        .length,
      published: testimonials.filter((t) => t.publicationStatus === "PUBLISHED")
        .length,
      activeQr: feedbackLinks.filter((fl) => fl.status === "ACTIVE").length,
    }),
    [testimonials, feedbackLinks],
  );

  function openPublicQrModal() {
    setQrModalTarget({
      heading: "Formulir Ulasan Publik AK Bakery",
      subtitle:
        "Pelanggan memilih sendiri sumber informasi (Event aktif, Media Sosial, Website, atau Lainnya).",
      url: buildGeneralFeedbackPublicUrl(),
      fileSlug: "publik-ak-bakery",
      badgeLabel: "QR Feedback Publik",
    });
  }

  function openCreateQrModal() {
    const firstAvailable = periodOptions.find((p) => !p.hasActiveQr);
    setSelectedPeriodId(
      firstAvailable?.periodId ?? periodOptions[0]?.periodId ?? "",
    );
    setCreateQrError(null);
    setCreateQrOpen(true);
  }

  function handleCreateQrSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedPeriodId) {
      setCreateQrError("Pilih periode event terlebih dahulu.");
      return;
    }
    const chosen = periodOptions.find((p) => p.periodId === selectedPeriodId);
    if (!chosen) {
      setCreateQrError("Periode event tidak ditemukan.");
      return;
    }
    if (chosen.hasActiveQr) {
      setCreateQrError(
        "Periode ini sudah memiliki tautan QR aktif. Cabut tautan lama terlebih dahulu jika ingin membuat baru.",
      );
      return;
    }

    setCreateQrOpen(false);
    setConfirmConfig({
      title: `Terbitkan QR ulasan untuk "${chosen.eventName}"?`,
      description:
        "Pelanggan yang memindai QR di booth akan langsung melihat nama event terisi otomatis di kolom sumber informasi.",
      confirmLabel: "Buat QR Event",
      onBack: () => setCreateQrOpen(true),
      changes: [
        { field: "Event", before: null, after: chosen.eventName },
        { field: "Periode", before: null, after: chosen.dateRange },
        { field: "Lokasi", before: null, after: chosen.location },
      ],
      onConfirm: async () =>
        setFeedback(await createFeedbackLink(chosen.periodId)),
    });
  }

  const testimonialColumns: DataTableColumn<SuperadminTestimonial>[] = [
    {
      id: "customer",
      header: "Pelanggan & Ulasan",
      initialWidth: 340,
      minWidth: 240,
      sortValue: (t) => t.customerName,
      cell: (t) => (
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-ink">{t.customerName}</span>
            <span className="inline-flex items-center gap-0.5 type-meta font-bold tabular-nums text-ink">
              <Star
                aria-hidden="true"
                className="size-3.5 fill-warning text-warning"
              />
              {t.rating}/5
            </span>
            {t.publicationStatus === "PENDING" && (
              <span className="rounded-full bg-warning px-2 py-0.5 type-meta font-bold text-ink">
                Baru · Perlu Ditinjau
              </span>
            )}
            {t.publicationStatus === "PUBLISHED" &&
              (featuredSlotById.has(t.id) ? (
                <span className="rounded-full bg-success/15 px-2 py-0.5 type-meta font-bold text-success tabular-nums">
                  Beranda #{featuredSlotById.get(t.id)}
                </span>
              ) : (
                <Tooltip label="Landing page hanya menampilkan 6 ulasan terbaru yang berstatus Ditampilkan. Ulasan ini tetap aktif namun tergeser oleh ulasan lebih baru.">
                  <span className="rounded-full border border-ink/20 bg-surface-subtle px-2 py-0.5 type-meta font-bold text-muted">
                    Tergeser (&gt;{LANDING_TESTIMONIAL_LIMIT} terbaru)
                  </span>
                </Tooltip>
              ))}
          </div>
          <p className="mt-1 type-secondary text-ink">&ldquo;{t.quote}&rdquo;</p>
          <p className="mt-1 type-meta text-muted">
            Sumber: {t.sourceLabel}
            {t.moderatedBy ? ` · Ditinjau oleh ${t.moderatedBy}` : ""}
          </p>
        </div>
      ),
    },
    {
      id: "status",
      header: "Visibilitas",
      initialWidth: 165,
      sortValue: (t) => t.publicationStatus,
      cell: (t) => {
        const isPublished = t.publicationStatus === "PUBLISHED";
        return (
          <VisibilitySwitch
            checked={isPublished}
            busy={busyToggleId === t.id}
            compact
            label={`${isPublished ? "Sembunyikan" : "Tampilkan"} ulasan ${t.customerName}`}
            onToggle={async () => {
              setBusyToggleId(t.id);
              try {
                setFeedback(
                  await setTestimonialStatus(
                    t.id,
                    isPublished ? "HIDDEN" : "PUBLISHED",
                  ),
                );
              } finally {
                setBusyToggleId(null);
              }
            }}
          />
        );
      },
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 96,
      cell: (t) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <Tooltip label="Hapus ulasan (soft-delete)">
            <button
              type="button"
              onClick={() =>
                setConfirmConfig({
                  title: `Hapus ulasan "${t.customerName}"?`,
                  description:
                    "Ulasan akan dihapus dari daftar testimoni (soft-delete, tercatat di Audit Log).",
                  confirmLabel: "Hapus",
                  tone: "danger",
                  changes: [
                    {
                      field: "Ulasan",
                      before: t.customerName,
                      after: "Dihapus",
                    },
                    {
                      field: "Status sebelumnya",
                      before: STATUS_LABELS[t.publicationStatus],
                      after: "Dihapus",
                    },
                  ],
                  onConfirm: async () =>
                    setFeedback(await deleteTestimonial(t.id)),
                })
              }
              aria-label={`Hapus ulasan ${t.customerName}`}
              className="hit-target inline-flex items-center gap-1 rounded-control border border-danger/40 bg-surface-card px-2.5 type-meta font-bold text-danger hover:bg-danger hover:text-cream"
            >
              <Trash2 aria-hidden="true" className="size-3.5 shrink-0" />
              <span>Hapus</span>
            </button>
          </Tooltip>
        </div>
      ),
    },
  ];

  const qrLinkColumns: DataTableColumn<SuperadminFeedbackLink>[] = [
    {
      id: "event",
      header: "Event & Periode",
      initialWidth: 320,
      minWidth: 230,
      sortValue: (fl) => fl.eventName,
      cell: (fl) => (
        <div>
          <p className="font-bold text-ink">{fl.eventName}</p>
          <p className="mt-0.5 type-meta text-muted">
            {formatEventDateRangeShort(fl.startsAt, fl.endsAt)} · {fl.location}
          </p>
          <p className="mt-0.5 type-meta font-mono text-muted">
            /feedback/{fl.publicCode}
          </p>
          {fl.revokeReason && (
            <p className="mt-1 type-meta font-bold text-danger">
              Alasan dicabut: {fl.revokeReason}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      initialWidth: 150,
      sortValue: (fl) => fl.status,
      cell: (fl) => (
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
            fl.status === "ACTIVE"
              ? "bg-secondary text-cream"
              : fl.status === "NOT_STARTED"
                ? "bg-surface-warm text-ink"
                : fl.status === "REVOKED"
                  ? "border border-danger/40 bg-surface-card text-danger"
                  : "border border-ink/25 bg-surface-subtle text-muted",
          )}
        >
          {QR_STATUS_LABELS[fl.status]}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 230,
      cell: (fl) => (
        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() =>
              setQrModalTarget({
                heading: fl.eventName,
                subtitle: `${formatEventDateRangeShort(fl.startsAt, fl.endsAt)} · ${fl.location}`,
                url: buildFeedbackPublicUrl(fl.publicCode),
                fileSlug: fl.publicCode,
                badgeLabel: "QR Event",
              })
            }
            className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-3 type-meta font-bold text-cream hover:bg-primary-hover"
          >
            <QrCode aria-hidden="true" className="size-3.5" />
            Lihat &amp; Cetak QR
          </button>
          {fl.status !== "REVOKED" && (
            <Tooltip label="Cabut permanen tautan QR ini">
              <button
                type="button"
                onClick={() =>
                  setConfirmConfig({
                    title: `Cabut tautan QR "${fl.eventName}"?`,
                    description:
                      "Pencabutan bersifat permanen. Pelanggan yang memindai QR lama tidak akan bisa mengirim ulasan baru.",
                    confirmLabel: "Cabut QR",
                    tone: "danger",
                    requireReason: true,
                    reasonLabel: "Alasan pencabutan (opsional)",
                    reasonPlaceholder:
                      "Contoh: Event selesai lebih awal atau QR perlu diganti…",
                    changes: [
                      {
                        field: "Status QR",
                        before: QR_STATUS_LABELS[fl.status],
                        after: "Dicabut",
                      },
                    ],
                    onConfirm: async (reason) =>
                      setFeedback(await revokeFeedbackLink(fl.id, reason ?? "")),
                  })
                }
                aria-label={`Cabut tautan QR ${fl.eventName}`}
                className="hit-target inline-flex items-center gap-1 rounded-control border border-danger/40 bg-surface-card px-2.5 type-meta font-bold text-danger hover:bg-danger hover:text-cream"
              >
                <Ban aria-hidden="true" className="size-3.5" />
                Cabut
              </button>
            </Tooltip>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="type-heading text-ink">Testimoni &amp; QR Feedback</h1>
          <p className="mt-1 type-secondary text-muted">
            Bagikan QR ulasan publik (/feedback) atau terbitkan QR khusus per
            event (juga tersedia langsung di menu Event &amp; SPG), lalu pilih
            ulasan yang tampil di Landing Page.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Tooltip label="Lihat, salin link, atau cetak QR formulir ulasan publik (umum)">
            <button
              type="button"
              onClick={openPublicQrModal}
              className="hit-target inline-flex items-center gap-1.5 rounded-control border border-secondary bg-surface-card px-3.5 type-secondary font-bold text-secondary hover:bg-secondary hover:text-cream"
            >
              <Globe aria-hidden="true" className="size-4" />
              QR &amp; Link Publik
            </button>
          </Tooltip>
          <button
            type="button"
            onClick={openCreateQrModal}
            className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
          >
            <QrCode aria-hidden="true" className="size-4" />
            Buat QR Event
          </button>
        </div>
      </div>

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      {counts.published > LANDING_TESTIMONIAL_LIMIT && (
        <aside
          role="status"
          className="flex items-start gap-2.5 rounded-panel border border-secondary/35 bg-surface-warm/60 px-4 py-3 text-ink"
        >
          <Info
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-primary"
          />
          <p className="type-secondary text-ink">
            <strong>Rotasi 6 Ulasan Terbaru:</strong> Saat ini ada{" "}
            <strong>{counts.published} ulasan</strong> berstatus Ditampilkan.
            Landing page hanya menampilkan{" "}
            <strong>{LANDING_TESTIMONIAL_LIMIT} ulasan terbaru</strong>{" "}
            (ditandai <em>Beranda #1–#{LANDING_TESTIMONIAL_LIMIT}</em>); ulasan
            aktif yang lebih lama otomatis tergeser dan tidak terhapus.
          </p>
        </aside>
      )}

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:gap-4">
        <div className="col-span-2 min-w-0 rounded-panel border border-warning bg-surface-warm p-3 sm:col-span-1 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-ink md:flex-row md:items-center md:gap-1.5">
            <Clock
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span>Perlu Ditinjau</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-primary md:text-2xl">
            {counts.pending}{" "}
            <span className="type-meta font-normal text-ink/80 md:type-secondary">
              Ulasan
            </span>
          </p>
        </div>
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Eye aria-hidden="true" className="size-4 shrink-0 text-success" />
            <span>Ditampilkan</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-success md:text-2xl">
            {counts.published}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Ulasan
            </span>
          </p>
        </div>
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <QrCode
              aria-hidden="true"
              className="size-4 shrink-0 text-secondary"
            />
            <span>QR Event Aktif</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {counts.activeQr}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Tautan
            </span>
          </p>
        </div>
      </div>

      <Tabs
        label="Manajemen testimoni dan QR feedback"
        defaultTabId="reviews"
        variant="underline"
        tabs={[
          {
            id: "reviews",
            label: `Ulasan Pelanggan (${testimonials.length})`,
            content: (
              <SuperadminDataTable
                rows={filteredTestimonials}
                getRowId={(t) => t.id}
                columns={testimonialColumns}
                caption="Daftar testimoni pelanggan AK Bakery"
                searchPlaceholder="Cari nama pelanggan, isi ulasan, atau sumber…"
                searchFilter={(t, q) =>
                  t.customerName.toLowerCase().includes(q) ||
                  t.quote.toLowerCase().includes(q) ||
                  t.sourceLabel.toLowerCase().includes(q)
                }
                hasActiveExternalFilters={statusFilter !== "all"}
                onResetExternalFilters={() => setStatusFilter("all")}
                rowHighlight={(t) =>
                  t.publicationStatus === "PENDING"
                    ? "warning"
                    : t.publicationStatus === "HIDDEN"
                      ? "muted"
                      : "default"
                }
                emptyTitle="Belum ada ulasan masuk"
                emptyDescription="Bagikan QR Feedback Publik atau QR Feedback Event agar pelanggan dapat mengisi ulasan."
                filterControls={
                  <select
                    aria-label="Filter status ulasan"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
                  >
                    <option value="all">Semua status</option>
                    <option value="PENDING">Perlu Ditinjau</option>
                    <option value="PUBLISHED">Ditampilkan</option>
                    <option value="HIDDEN">Disembunyikan</option>
                  </select>
                }
              />
            ),
          },
          {
            id: "qr-links",
            label: `QR Khusus Event (${feedbackLinks.length})`,
            content: (
              <SuperadminDataTable
                rows={filteredLinks}
                getRowId={(fl) => fl.id}
                columns={qrLinkColumns}
                caption="Daftar tautan QR ulasan per periode event"
                searchPlaceholder="Cari nama event, lokasi, atau kode QR…"
                searchFilter={(fl, q) =>
                  fl.eventName.toLowerCase().includes(q) ||
                  fl.location.toLowerCase().includes(q) ||
                  fl.publicCode.toLowerCase().includes(q)
                }
                hasActiveExternalFilters={qrStatusFilter !== "all"}
                onResetExternalFilters={() => setQrStatusFilter("all")}
                rowHighlight={(fl) =>
                  fl.status === "REVOKED"
                    ? "danger"
                    : fl.status === "EXPIRED"
                      ? "muted"
                      : "default"
                }
                emptyTitle="Belum ada tautan QR Event"
                emptyDescription="Buat QR khusus event di sini atau langsung pada tiap kartu periode di menu Event & SPG."
                emptyAction={
                  <button
                    type="button"
                    onClick={openCreateQrModal}
                    className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
                  >
                    <QrCode aria-hidden="true" className="size-4" />
                    Buat QR Event
                  </button>
                }
                filterControls={
                  <select
                    aria-label="Filter status tautan QR"
                    value={qrStatusFilter}
                    onChange={(e) => setQrStatusFilter(e.target.value)}
                    className="hit-target rounded-control border border-ink/50 bg-surface-card px-3 type-secondary text-ink"
                  >
                    <option value="all">Semua status</option>
                    <option value="ACTIVE">Aktif</option>
                    <option value="NOT_STARTED">Belum Mulai</option>
                    <option value="EXPIRED">Periode Berakhir</option>
                    <option value="REVOKED">Dicabut</option>
                  </select>
                }
              />
            ),
          },
        ]}
      />

      {/* Modal Terbitkan QR Feedback Event */}
      <FormModalDialog
        open={createQrOpen}
        title="Buat QR Feedback Event"
        subtitle="Pilih periode event untuk menerbitkan tautan QR yang otomatis mengunci nama event."
        onClose={() => setCreateQrOpen(false)}
      >
        <form onSubmit={handleCreateQrSubmit} noValidate className="space-y-4">
          <div>
            <label className="block type-secondary font-bold text-ink">
              Periode Event <span className="text-danger">*</span>
            </label>
            <select
              value={selectedPeriodId}
              onChange={(e) => {
                setSelectedPeriodId(e.target.value);
                setCreateQrError(null);
              }}
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                createQrError ? "border-danger" : "border-ink/50",
              )}
            >
              {periodOptions.length === 0 && (
                <option value="">Belum ada periode event tersedia</option>
              )}
              {periodOptions.map((opt) => (
                <option key={opt.periodId} value={opt.periodId}>
                  {opt.eventName} · {opt.dateRange}
                  {opt.hasActiveQr ? " (Sudah ada QR)" : ""}
                </option>
              ))}
            </select>
            {createQrError && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {createQrError}
              </p>
            )}
            <p className="mt-1.5 type-meta text-muted">
              Tip: Anda juga dapat langsung membuat &amp; mencetak QR di tiap
              periode pada menu <strong>Event &amp; SPG</strong>.
            </p>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setCreateQrOpen(false)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={periodOptions.length === 0}
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover disabled:opacity-50"
            >
              Terbitkan QR
            </button>
          </div>
        </form>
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
