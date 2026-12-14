"use client";

import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  Loader2,
  Lock,
  MapPin,
  Send,
  Star,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { FeedbackFormSkeleton } from "@/components/ui/skeleton";
import { formatEventDateRangeShort } from "@/features/spg/lib/format-spg";
import { cn } from "@/lib/cn";
import {
  fetchActiveEventsForFeedback,
  fetchPublicFeedbackLink,
  submitPublicEventFeedback,
  submitPublicGeneralFeedback,
  type ActiveEventOption,
  type PublicFeedbackLinkInfo,
} from "../api";

const RATING_LABELS: Record<number, string> = {
  1: "Sangat Kurang",
  2: "Kurang",
  3: "Cukup",
  4: "Puas",
  5: "Sangat Puas",
};

const STATIC_SOURCES = [
  { value: "Media Sosial (Instagram / TikTok)", label: "Media Sosial (Instagram / TikTok)" },
  { value: "Website AK Bakery", label: "Website AK Bakery" },
  { value: "Rekomendasi Teman / Instansi", label: "Rekomendasi Teman / Instansi" },
] as const;

interface PublicFeedbackFormProps {
  /** Kosongkan untuk form Feedback Publik (/feedback), isi code untuk form Tied-to-Event (/feedback/[code]). */
  code?: string;
}

export function PublicFeedbackForm({ code }: PublicFeedbackFormProps) {
  const isEventMode = Boolean(code);
  const [linkInfo, setLinkInfo] = useState<PublicFeedbackLinkInfo | null>(null);
  const [activeEvents, setActiveEvents] = useState<ActiveEventOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Urutan field sesuai alur terbaru:
  // 1) Tahu Adis Kirani dari mana -> 2) Rating Bintang -> 3) Nama -> 4) Asal Instansi (opsional) -> 5) Deskripsi Feedback
  const [sourceChoice, setSourceChoice] = useState("");
  const [customSource, setCustomSource] = useState("");
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [organization, setOrganization] = useState("");
  const [review, setReview] = useState("");

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        if (code) {
          const info = await fetchPublicFeedbackLink(code);
          if (!active) return;
          setLinkInfo(info);
        } else {
          const evts = await fetchActiveEventsForFeedback();
          if (!active) return;
          setActiveEvents(evts);
        }
      } catch (error) {
        if (!active) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "Gagal memuat informasi formulir ulasan.",
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [code]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errs: Record<string, string> = {};
    const trimmedName = customerName.trim();
    const trimmedReview = review.trim();

    let resolvedSource = "";
    if (!isEventMode) {
      if (!sourceChoice) {
        errs.source = "Pilih dari mana Anda mengetahui Adis Kirani Bakery.";
      } else if (sourceChoice === "OTHER") {
        if (customSource.trim().length < 2) {
          errs.customSource = "Tuliskan sumber informasi minimal 2 karakter.";
        } else {
          resolvedSource = customSource.trim();
        }
      } else {
        resolvedSource = sourceChoice;
      }
    }

    if (rating < 1 || rating > 5) {
      errs.rating = "Pilih penilaian 1 sampai 5 bintang.";
    }

    if (trimmedName.length < 2) {
      errs.customerName = "Nama wajib diisi minimal 2 karakter.";
    } else if (trimmedName.length > 80) {
      errs.customerName = "Nama maksimal 80 karakter.";
    }

    if (organization.trim().length > 120) {
      errs.organization = "Asal instansi maksimal 120 karakter.";
    }

    if (trimmedReview.length < 6) {
      errs.review = "Tuliskan ulasan singkat minimal 6 karakter.";
    } else if (trimmedReview.length > 2000) {
      errs.review = "Ulasan maksimal 2000 karakter.";
    }

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      if (isEventMode && code) {
        await submitPublicEventFeedback({
          publicCode: code,
          customerName: trimmedName,
          organization: organization.trim() || undefined,
          rating,
          review: trimmedReview,
        });
      } else {
        await submitPublicGeneralFeedback({
          sourceText: resolvedSource,
          customerName: trimmedName,
          organization: organization.trim() || undefined,
          rating,
          review: trimmedReview,
        });
      }
      setSubmitted(true);
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : "Gagal mengirim ulasan. Silakan coba beberapa saat lagi.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const displayedRating = hoverRating ?? rating;

  return (
    <section className="mx-auto max-w-xl px-4 py-10 md:py-16">
      <div className="mb-5">
        <Link
          href="/"
          className="hit-target inline-flex items-center gap-1.5 type-secondary font-bold text-primary hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Kembali ke Beranda AK Bakery
        </Link>
      </div>

      {loading ? (
        <FeedbackFormSkeleton />
      ) : loadError ? (
        <div className="rounded-panel border border-danger/35 bg-surface-card p-6 text-center">
          <AlertTriangle
            aria-hidden="true"
            className="mx-auto size-8 text-danger"
          />
          <h1 className="mt-3 type-heading text-ink">
            Formulir Belum Bisa Dimuat
          </h1>
          <p className="mt-1.5 type-secondary text-muted">{loadError}</p>
        </div>
      ) : isEventMode && !linkInfo ? (
        <div className="rounded-panel border border-ink/15 bg-surface-card p-6 text-center">
          <AlertTriangle
            aria-hidden="true"
            className="mx-auto size-8 text-primary"
          />
          <h1 className="mt-3 type-heading text-ink">
            QR Ulasan Tidak Ditemukan
          </h1>
          <p className="mt-1.5 type-secondary text-muted">
            Kode QR yang Anda pindai tidak terdaftar atau sudah tidak berlaku.
            Anda tetap dapat memberikan ulasan umum melalui tombol di bawah.
          </p>
          <div className="mt-5 flex justify-center">
            <Link
              href="/feedback"
              className="hit-target inline-flex items-center justify-center rounded-control bg-primary px-5 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              Isi Formulir Ulasan Umum
            </Link>
          </div>
        </div>
      ) : submitted ? (
        <div className="content-arrive relative overflow-hidden rounded-panel border border-success/40 bg-surface-card p-7 text-center">
          <div className="relative mx-auto flex size-20 items-center justify-center rounded-full bg-surface-warm/70">
            <Image
              src="/images/mascots/croissant.webp"
              alt=""
              aria-hidden="true"
              width={64}
              height={64}
              className="size-15 object-contain"
            />
            <CheckCircle2
              aria-hidden="true"
              className="absolute -bottom-1 -right-1 size-7 rounded-full bg-surface-card text-success"
            />
          </div>
          <h1 className="mt-4 type-heading text-ink">
            Terima Kasih atas Ulasan Anda!
          </h1>
          <p className="mt-2 type-secondary text-muted">
            Masukan Anda{" "}
            {isEventMode && linkInfo ? (
              <>
                untuk kunjungan di{" "}
                <strong className="text-ink">{linkInfo.eventName}</strong>{" "}
              </>
            ) : null}
            sudah kami terima dan akan ditampilkan setelah ditinjau tim AK
            Bakery.
          </p>
          <div className="mt-6 flex justify-center">
            <Link
              href="/#katalog"
              className="hit-target inline-flex items-center justify-center rounded-control bg-primary px-5 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              Jelajahi Katalog AK Bakery
            </Link>
          </div>
        </div>
      ) : (
        <div className="content-arrive overflow-hidden rounded-panel border border-ink/15 bg-surface-card">
          {/* Header */}
          <div className="bg-primary px-5 py-6 text-cream md:px-7">
            <p className="type-meta font-bold uppercase tracking-wider text-cream/80">
              {isEventMode ? "Ulasan Pengunjung Event" : "Ulasan Pelanggan"}
            </p>
            <h1 className="mt-1 type-display text-cream">
              {isEventMode && linkInfo
                ? linkInfo.eventName
                : "Adis Kirani Bakery"}
            </h1>
            {isEventMode && linkInfo ? (
              <div className="mt-3 space-y-1 type-meta text-cream/90">
                <p className="flex items-center gap-2">
                  <CalendarDays aria-hidden="true" className="size-4 shrink-0" />
                  <span>
                    {formatEventDateRangeShort(
                      linkInfo.startsAt,
                      linkInfo.endsAt,
                    )}
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <MapPin
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0"
                  />
                  <span>{linkInfo.location}</span>
                </p>
              </div>
            ) : (
              <p className="mt-2 type-secondary text-cream/90">
                Bagikan pengalaman Anda menikmati roti, kue, atau layanan snack
                box AK Bakery.
              </p>
            )}
          </div>

          {isEventMode && linkInfo && !linkInfo.isAcceptingFeedback ? (
            <div className="p-6 text-center md:p-7">
              <AlertTriangle
                aria-hidden="true"
                className="mx-auto size-8 text-primary"
              />
              <h2 className="mt-3 type-heading text-ink">
                Formulir Ulasan Event Ditutup
              </h2>
              <p className="mt-1.5 type-secondary text-muted">
                {linkInfo.message ||
                  "Periode penerimaan ulasan untuk tautan QR ini sudah ditutup atau dicabut."}
              </p>
              <div className="mt-5 flex justify-center">
                <Link
                  href="/feedback"
                  className="hit-target inline-flex items-center justify-center rounded-control border border-ink/40 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
                >
                  Kirim Ulasan Lewat Formulir Umum
                </Link>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              noValidate
              className="space-y-5 p-5 md:p-7"
            >
              {submitError && (
                <div
                  role="alert"
                  className="rounded-control border border-danger/40 bg-surface-warm px-3.5 py-2.5 type-secondary text-danger"
                >
                  {submitError}
                </div>
              )}

              {/* 1. Tahu Adis Kirani Bakery dari mana? */}
              <div>
                <label
                  htmlFor="feedback-source"
                  className="block type-secondary font-bold text-ink"
                >
                  Tahu Adis Kirani Bakery dari mana?{" "}
                  <span className="text-danger">*</span>
                </label>

                {isEventMode && linkInfo ? (
                  <div className="mt-1.5 flex items-center gap-2 rounded-control border border-ink/25 bg-surface-subtle px-3 py-2.5 type-body font-bold text-ink">
                    <Lock
                      aria-hidden="true"
                      className="size-4 shrink-0 text-primary"
                    />
                    <span>Event: {linkInfo.eventName}</span>
                  </div>
                ) : (
                  <>
                    <select
                      id="feedback-source"
                      value={sourceChoice}
                      onChange={(e) => {
                        setSourceChoice(e.target.value);
                        setFieldErrors((prev) => ({
                          ...prev,
                          source: "",
                          customSource: "",
                        }));
                      }}
                      className={cn(
                        "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                        fieldErrors.source ? "border-danger" : "border-ink/50",
                      )}
                    >
                      <option value="">— Pilih sumber informasi —</option>
                      {activeEvents.length > 0 && (
                        <optgroup label="Event Sedang Berlangsung">
                          {activeEvents.map((evt) => (
                            <option key={evt.id} value={`Event · ${evt.name}`}>
                              Event: {evt.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label="Kanal Lainnya">
                        {STATIC_SOURCES.map((src) => (
                          <option key={src.value} value={src.value}>
                            {src.label}
                          </option>
                        ))}
                        <option value="OTHER">Lainnya (ketik sendiri…)</option>
                      </optgroup>
                    </select>
                    {fieldErrors.source && (
                      <p role="alert" className="mt-1 type-meta text-danger">
                        {fieldErrors.source}
                      </p>
                    )}

                    {sourceChoice === "OTHER" && (
                      <div className="mt-2.5">
                        <label
                          htmlFor="feedback-source-other"
                          className="block type-meta font-bold text-ink"
                        >
                          Tuliskan dari mana Anda mengetahui kami{" "}
                          <span className="text-danger">*</span>
                        </label>
                        <input
                          id="feedback-source-other"
                          type="text"
                          value={customSource}
                          onChange={(e) => {
                            setCustomSource(e.target.value);
                            setFieldErrors((prev) => ({
                              ...prev,
                              customSource: "",
                            }));
                          }}
                          placeholder="Contoh: Transmart Depok / Pameran Sekolah…"
                          className={cn(
                            "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                            fieldErrors.customSource
                              ? "border-danger"
                              : "border-ink/50",
                          )}
                        />
                        {fieldErrors.customSource && (
                          <p
                            role="alert"
                            className="mt-1 type-meta text-danger"
                          >
                            {fieldErrors.customSource}
                          </p>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* 2. Rating Bintang */}
              <fieldset>
                <legend className="block type-secondary font-bold text-ink">
                  Penilaian Anda <span className="text-danger">*</span>
                </legend>
                <div
                  className="mt-2 flex flex-wrap items-center gap-2"
                  onMouseLeave={() => setHoverRating(null)}
                >
                  {[1, 2, 3, 4, 5].map((starValue) => {
                    const active = starValue <= displayedRating;
                    return (
                      <button
                        key={starValue}
                        type="button"
                        onMouseEnter={() => setHoverRating(starValue)}
                        onClick={() => {
                          setRating(starValue);
                          setFieldErrors((prev) => ({ ...prev, rating: "" }));
                        }}
                        aria-label={`Beri ${starValue} bintang (${RATING_LABELS[starValue]})`}
                        aria-pressed={rating === starValue}
                        className={cn(
                          "hit-target grid place-items-center rounded-control border px-2 transition-all duration-150 motion-safe:active:scale-95",
                          active
                            ? "border-warning bg-surface-warm"
                            : "border-ink/20 bg-surface-card hover:bg-surface-subtle",
                        )}
                      >
                        <Star
                          aria-hidden="true"
                          className={cn(
                            "size-6 transition-colors duration-150",
                            active
                              ? "fill-warning text-warning"
                              : "text-ink/25",
                          )}
                        />
                      </button>
                    );
                  })}
                  <span className="ml-1 type-secondary font-bold text-ink">
                    {displayedRating}/5 · {RATING_LABELS[displayedRating]}
                  </span>
                </div>
                {fieldErrors.rating && (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {fieldErrors.rating}
                  </p>
                )}
              </fieldset>

              {/* 3. Nama & 4. Asal Instansi (Opsional) */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label
                    htmlFor="feedback-customer-name"
                    className="block type-secondary font-bold text-ink"
                  >
                    Nama Anda <span className="text-danger">*</span>
                  </label>
                  <input
                    id="feedback-customer-name"
                    type="text"
                    autoComplete="name"
                    value={customerName}
                    onChange={(e) => {
                      setCustomerName(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, customerName: "" }));
                    }}
                    placeholder="Contoh: Ibu Dina / Budi"
                    className={cn(
                      "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                      fieldErrors.customerName
                        ? "border-danger"
                        : "border-ink/50",
                    )}
                  />
                  {fieldErrors.customerName && (
                    <p role="alert" className="mt-1 type-meta text-danger">
                      {fieldErrors.customerName}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="feedback-organization"
                    className="block type-secondary font-bold text-ink"
                  >
                    Asal instansi{" "}
                    <span className="font-normal text-muted">(opsional)</span>
                  </label>
                  <input
                    id="feedback-organization"
                    type="text"
                    autoComplete="organization"
                    value={organization}
                    onChange={(e) => {
                      setOrganization(e.target.value);
                      setFieldErrors((prev) => ({
                        ...prev,
                        organization: "",
                      }));
                    }}
                    placeholder="Contoh: Bank Mandiri / Umum"
                    className={cn(
                      "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                      fieldErrors.organization
                        ? "border-danger"
                        : "border-ink/50",
                    )}
                  />
                  {fieldErrors.organization && (
                    <p role="alert" className="mt-1 type-meta text-danger">
                      {fieldErrors.organization}
                    </p>
                  )}
                </div>
              </div>

              {/* 5. Deskripsi Feedback */}
              <div>
                <label
                  htmlFor="feedback-review"
                  className="block type-secondary font-bold text-ink"
                >
                  Deskripsi feedback <span className="text-danger">*</span>
                </label>
                <textarea
                  id="feedback-review"
                  rows={4}
                  value={review}
                  onChange={(e) => {
                    setReview(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, review: "" }));
                  }}
                  placeholder="Ceritakan roti favorit Anda, rasa, kemasan, atau pengalaman pelayanan AK Bakery…"
                  className={cn(
                    "mt-1 w-full rounded-control border bg-surface-card p-3 type-body text-ink",
                    fieldErrors.review ? "border-danger" : "border-ink/50",
                  )}
                />
                {fieldErrors.review && (
                  <p role="alert" className="mt-1 type-meta text-danger">
                    {fieldErrors.review}
                  </p>
                )}
              </div>

              <ConfirmPulseButton
                type="submit"
                pulseTone="primary"
                disabled={submitting}
                className="hit-target inline-flex w-full items-center justify-center gap-2 rounded-control bg-primary px-5 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2
                      aria-hidden="true"
                      className="size-4 animate-spin"
                    />
                    Mengirim feedback…
                  </>
                ) : (
                  <>
                    <Send aria-hidden="true" className="size-4" />
                    Kirim Feedback
                  </>
                )}
              </ConfirmPulseButton>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
