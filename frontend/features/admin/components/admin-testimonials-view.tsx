"use client";

import {
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Globe,
  MessageSquareQuote,
  Search,
  Star,
  X,
} from "lucide-react";
import { useId, useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { ClientPaginationBar } from "@/components/ui/pagination-bar";
import { Tooltip } from "@/components/ui/tooltip";
import {
  QrPosterModal,
  type QrPosterTarget,
} from "@/features/feedback/components/qr-poster-modal";
import { buildGeneralFeedbackPublicUrl } from "@/features/feedback/lib/qr-local";
import { formatWibDateTimeShort } from "@/features/spg/lib/format-spg";
import { cn } from "@/lib/cn";
import { useAdminStore } from "../context/admin-store";
import type { FeedbackPublicationStatus } from "../types";
import { AdminFeedbackBanner, AdminOwnerApprovalNote } from "./admin-ui";

type FilterState = "SEMUA" | FeedbackPublicationStatus;

const STATUS_STYLE: Record<
  FeedbackPublicationStatus,
  { label: string; cardClass: string; badgeClass: string }
> = {
  PENDING: {
    label: "Perlu Ditinjau",
    cardClass: "border-2 border-warning bg-surface-warm text-ink",
    badgeClass: "bg-warning text-ink",
  },
  PUBLISHED: {
    label: "Ditampilkan",
    cardClass: "border border-ink/15 bg-surface-card text-ink",
    badgeClass: "bg-success text-cream",
  },
  HIDDEN: {
    label: "Disembunyikan",
    cardClass: "border border-ink/12 bg-surface-subtle text-ink",
    badgeClass: "border border-ink/15 bg-surface-card text-muted",
  },
};

const TESTIMONIALS_PAGE_SIZE = 8;
const LANDING_TESTIMONIAL_LIMIT = 6;

export function AdminTestimonialsView() {
  const { feedbacks, setFeedbackPublicationStatus } = useAdminStore();
  const baseId = useId();

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<FilterState>("SEMUA");
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [qrModalTarget, setQrModalTarget] = useState<QrPosterTarget | null>(
    null,
  );
  const [feedback, setFeedback] = useState<{
    message: string;
    undoTarget: { id: string; previousStatus: FeedbackPublicationStatus } | null;
  } | null>(null);

  const featuredSlotById = useMemo(() => {
    const publishedSorted = feedbacks
      .filter((item) => item.publicationStatus === "PUBLISHED")
      .sort(
        (a, b) =>
          new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime(),
      );
    const map = new Map<string, number>();
    publishedSorted
      .slice(0, LANDING_TESTIMONIAL_LIMIT)
      .forEach((item, idx) => map.set(item.id, idx + 1));
    return map;
  }, [feedbacks]);

  const counts = useMemo(() => {
    let pending = 0;
    let published = 0;
    let hidden = 0;
    for (const item of feedbacks) {
      if (item.publicationStatus === "PENDING") pending += 1;
      else if (item.publicationStatus === "PUBLISHED") published += 1;
      else hidden += 1;
    }
    return { total: feedbacks.length, pending, published, hidden };
  }, [feedbacks]);

  const hasActiveFilter =
    searchQuery.trim().length > 0 || statusFilter !== "SEMUA";

  const filteredFeedbacks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = feedbacks.filter((item) => {
      if (
        statusFilter !== "SEMUA" &&
        item.publicationStatus !== statusFilter
      ) {
        return false;
      }
      if (
        q &&
        !item.customerName.toLowerCase().includes(q) &&
        !item.quote.toLowerCase().includes(q) &&
        !item.sourceLabel.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    // Tampilkan ulasan baru (Perlu Ditinjau) paling atas agar cepat diperiksa
    const rank: Record<FeedbackPublicationStatus, number> = {
      PENDING: 0,
      PUBLISHED: 1,
      HIDDEN: 2,
    };
    return [...list].sort((a, b) => {
      const rankDiff = rank[a.publicationStatus] - rank[b.publicationStatus];
      if (rankDiff !== 0) return rankDiff;
      return (
        new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
      );
    });
  }, [feedbacks, searchQuery, statusFilter]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredFeedbacks.length / TESTIMONIALS_PAGE_SIZE),
  );
  const safePage = Math.min(page, totalPages);
  const paginatedFeedbacks = useMemo(
    () =>
      filteredFeedbacks.slice(
        (safePage - 1) * TESTIMONIALS_PAGE_SIZE,
        safePage * TESTIMONIALS_PAGE_SIZE,
      ),
    [filteredFeedbacks, safePage],
  );

  function resetFilters() {
    setSearchQuery("");
    setStatusFilter("SEMUA");
    setPage(1);
  }

  async function handleReview(
    feedbackId: string,
    previousStatus: FeedbackPublicationStatus,
    nextStatus: FeedbackPublicationStatus,
    allowUndo = true,
  ) {
    setBusyId(feedbackId);
    const res = await setFeedbackPublicationStatus(feedbackId, nextStatus);
    setBusyId(null);
    setFeedback({
      message: res.message,
      undoTarget:
        allowUndo && res.ok ? { id: feedbackId, previousStatus } : null,
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="type-heading text-ink">
            Visibilitas Testimoni &amp; Ulasan
          </h1>
          <p className="mt-1 type-secondary text-muted">
            Pilih ulasan pelanggan yang ingin ditampilkan di Landing Page atau
            bagikan QR formulir ulasan publik.
          </p>
        </div>
        <Tooltip label="Lihat, salin link, atau cetak QR formulir ulasan publik (/feedback)">
          <button
            type="button"
            onClick={() =>
              setQrModalTarget({
                heading: "Formulir Ulasan Publik AK Bakery",
                subtitle:
                  "Pelanggan memilih sendiri sumber informasi (Event aktif, Media Sosial, Website, atau Lainnya).",
                url: buildGeneralFeedbackPublicUrl(),
                fileSlug: "publik-ak-bakery",
                badgeLabel: "QR Feedback Publik",
              })
            }
            className="hit-target inline-flex items-center gap-1.5 rounded-control border border-secondary bg-surface-card px-3.5 type-secondary font-bold text-secondary hover:bg-secondary hover:text-cream"
          >
            <Globe aria-hidden="true" className="size-4" />
            QR &amp; Link Publik
          </button>
        </Tooltip>
      </div>

      {/* Ringkasan KPI 4 kolom dengan satuan jelas */}
      <section
        aria-label="Ringkasan status ulasan pelanggan"
        className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4"
      >
        <div className="rounded-panel border border-ink/15 bg-surface-card p-4">
          <p className="inline-flex items-center gap-1.5 type-meta font-bold text-muted">
            <MessageSquareQuote
              aria-hidden="true"
              className="size-4 text-primary"
            />
            Total
          </p>
          <p className="mt-1.5 type-heading text-ink tabular-nums">
            {counts.total}{" "}
            <span className="type-secondary font-normal text-muted">
              Ulasan
            </span>
          </p>
        </div>

        <div
          className={cn(
            "rounded-panel p-4",
            counts.pending > 0
              ? "border-2 border-warning bg-surface-warm"
              : "border border-ink/15 bg-surface-card",
          )}
        >
          <p className="inline-flex items-center gap-1.5 type-meta font-bold text-ink">
            <Clock aria-hidden="true" className="size-4 text-primary" />
            Perlu Ditinjau
          </p>
          <p className="mt-1.5 type-heading text-ink tabular-nums">
            {counts.pending}{" "}
            <span className="type-secondary font-normal text-ink">Ulasan</span>
          </p>
        </div>

        <div className="rounded-panel border border-ink/15 bg-surface-card p-4">
          <p className="inline-flex items-center gap-1.5 type-meta font-bold text-muted">
            <Eye aria-hidden="true" className="size-4 text-success" />
            Ditampilkan
          </p>
          <p className="mt-1.5 type-heading text-success tabular-nums">
            {counts.published}{" "}
            <span className="type-secondary font-normal text-muted">
              Ulasan
            </span>
          </p>
        </div>

        <div className="rounded-panel border border-ink/15 bg-surface-card p-4">
          <p className="inline-flex items-center gap-1.5 type-meta font-bold text-muted">
            <EyeOff aria-hidden="true" className="size-4 text-muted" />
            Disembunyikan
          </p>
          <p className="mt-1.5 type-heading text-ink tabular-nums">
            {counts.hidden}{" "}
            <span className="type-secondary font-normal text-muted">
              Ulasan
            </span>
          </p>
        </div>
      </section>

      <AdminFeedbackBanner
        message={feedback?.message ?? null}
        onDismiss={() => setFeedback(null)}
        undoBusy={busyId !== null}
        onUndo={
          feedback?.undoTarget
            ? () => {
                const target = feedback.undoTarget;
                if (target) {
                  void handleReview(
                    target.id,
                    target.previousStatus,
                    target.previousStatus,
                    false,
                  );
                }
              }
            : undefined
        }
      />

      {/* Pencarian & Filter */}
      <div className="space-y-3 rounded-panel border border-ink/15 bg-surface-card p-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="relative flex-1">
            <label htmlFor={`${baseId}-search`} className="sr-only">
              Cari nama pelanggan atau isi ulasan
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
              placeholder="Cari nama pelanggan, isi ulasan, atau sumber…"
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
            aria-label="Filter status ulasan"
            className="flex flex-wrap gap-2"
          >
            {(
              [
                { id: "SEMUA", label: "Semua" },
                { id: "PENDING", label: `Perlu Ditinjau (${counts.pending})` },
                { id: "PUBLISHED", label: "Ditampilkan" },
                { id: "HIDDEN", label: "Disembunyikan" },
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
                    "hit-target rounded-full px-4 type-secondary font-bold transition-colors duration-150 tabular-nums",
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
              <strong className="text-ink">{filteredFeedbacks.length}</strong>{" "}
              dari {feedbacks.length} ulasan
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

      {/* Daftar Ulasan */}
      {filteredFeedbacks.length === 0 ? (
        <EmptyState
          icon={<MessageSquareQuote aria-hidden="true" className="size-8" />}
          title="Tidak ada ulasan ditemukan"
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
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {paginatedFeedbacks.map((item) => {
            const style = STATUS_STYLE[item.publicationStatus];
            const isBusy = busyId === item.id;

            return (
              <article
                key={item.id}
                className={cn(
                  "flex flex-col gap-3.5 rounded-panel p-5",
                  style.cardClass,
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="type-label text-ink">{item.customerName}</h2>
                    <p className="mt-0.5 type-meta text-muted">
                      {item.sourceLabel} ·{" "}
                      {formatWibDateTimeShort(item.submittedAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <span
                      className={cn(
                        "rounded-full px-3 py-0.5 type-meta font-bold",
                        style.badgeClass,
                      )}
                    >
                      {style.label}
                    </span>
                    {item.publicationStatus === "PUBLISHED" &&
                      (featuredSlotById.has(item.id) ? (
                        <span className="rounded-full bg-success/15 px-2.5 py-0.5 type-meta font-bold text-success tabular-nums">
                          Beranda #{featuredSlotById.get(item.id)}
                        </span>
                      ) : (
                        <Tooltip label="Landing page hanya menampilkan 6 ulasan terbaru; ulasan aktif yang lebih lama otomatis tergeser.">
                          <span className="rounded-full border border-ink/20 bg-surface-subtle px-2.5 py-0.5 type-meta font-bold text-muted">
                            Tergeser (&gt;{LANDING_TESTIMONIAL_LIMIT})
                          </span>
                        </Tooltip>
                      ))}
                  </div>
                </div>

                {/* Rating bintang 1..5 */}
                <div
                  className="inline-flex items-center gap-1"
                  aria-label={`Rating ${item.rating} dari 5 bintang`}
                >
                  {Array.from({ length: 5 }, (_, idx) => (
                    <Star
                      key={idx}
                      aria-hidden="true"
                      className={cn(
                        "size-4",
                        idx < item.rating
                          ? "fill-warning text-warning"
                          : "text-ink/25",
                      )}
                    />
                  ))}
                  <span className="ml-1 type-meta font-bold text-ink tabular-nums">
                    {item.rating}/5
                  </span>
                </div>

                {/* Ulasan asli (read-only) */}
                <blockquote
                  className={cn(
                    "rounded-control border border-ink/12 p-3.5 type-body text-ink",
                    item.publicationStatus === "PUBLISHED"
                      ? "bg-surface-subtle"
                      : "bg-surface-card",
                  )}
                >
                  “{item.quote}”
                </blockquote>

                {item.moderatedBy && item.moderatedAt && (
                  <p className="type-meta text-muted">
                    Ditinjau oleh{" "}
                    <strong className="text-ink">{item.moderatedBy}</strong> ·{" "}
                    {formatWibDateTimeShort(item.moderatedAt)}
                  </p>
                )}

                {/* Tombol aksi pilih tampil / sembunyi */}
                <div className="mt-auto flex flex-wrap items-center justify-end gap-2 border-t border-ink/12 pt-3.5">
                  {item.publicationStatus !== "HIDDEN" && (
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-busy={isBusy}
                      onClick={() =>
                        handleReview(
                          item.id,
                          item.publicationStatus,
                          "HIDDEN",
                          true,
                        )
                      }
                      className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/25 bg-surface-card px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <EyeOff aria-hidden="true" className="size-4" />
                      {isBusy ? "Menyimpan…" : "Sembunyikan"}
                    </button>
                  )}

                  {item.publicationStatus !== "PUBLISHED" && (
                    <ConfirmPulseButton
                      type="button"
                      pulseTone="primary"
                      disabled={isBusy}
                      aria-busy={isBusy}
                      onClick={() =>
                        handleReview(
                          item.id,
                          item.publicationStatus,
                          "PUBLISHED",
                          true,
                        )
                      }
                      className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-label text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted"
                    >
                      <CheckCircle2 aria-hidden="true" className="size-4" />
                      {isBusy ? "Menyimpan…" : "Tampilkan"}
                    </ConfirmPulseButton>
                  )}
                </div>
              </article>
            );
          })}
          </div>

          <ClientPaginationBar
            ariaLabel="Navigasi halaman ulasan Admin"
            currentPage={safePage}
            totalItems={filteredFeedbacks.length}
            pageSize={TESTIMONIALS_PAGE_SIZE}
            itemLabel="ulasan"
            onPageChange={setPage}
          />
        </div>
      )}

      <AdminOwnerApprovalNote />

      <QrPosterModal
        target={qrModalTarget}
        onClose={() => setQrModalTarget(null)}
      />
    </div>
  );
}
