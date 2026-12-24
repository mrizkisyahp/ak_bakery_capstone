"use client";

import { ArrowDown, Check, Package, SlidersHorizontal } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { SectionError } from "@/components/shared/section-error";
import { ClientPaginationBar } from "@/components/ui/pagination-bar";
import { PriceTag } from "@/components/ui/price-tag";
import { SafeImage } from "@/components/ui/safe-image";
import { siteConfig } from "@/config/site";
import type { SnackItem, SnackPackage } from "@/features/landing/types";
import { cn } from "@/lib/cn";
import { formatPriceShort, formatRupiah } from "@/lib/format";
import {
  MAX_ITEMS_PER_BOX,
  changeQuantity,
  countItems,
  type BoxSelection,
} from "../lib/custom-box";
import {
  PAYMENT_METHOD_OPTIONS,
  buildCustomBoxMessage,
  buildPackageOrderMessage,
  buildWhatsAppUrl,
  type PaymentMethod,
} from "../lib/whatsapp";
import { CustomBoxBuilder } from "./custom-box-builder";

interface SnackBoxOrdererProps {
  packages: SnackPackage[] | null;
  items: SnackItem[] | null;
  todayDateKey: string;
  whatsappNumber?: string;
}

type FieldName = "selection" | "customerName" | "boxCount" | "eventDate" | "paymentMethod";
type FormErrors = Partial<Record<FieldName, string>>;

const MAX_BOX_COUNT = 500;
const PACKAGES_PAGE_SIZE = 8;

function parsePositiveInt(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return parsed > 0 ? parsed : null;
}

export function SnackBoxOrderer({
  packages,
  items,
  todayDateKey,
  whatsappNumber = siteConfig.whatsappNumber,
}: SnackBoxOrdererProps) {
  const formId = useId();
  const [activeTab, setActiveTab] = useState<"package" | "custom">("package");
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(null);
  const [packagePage, setPackagePage] = useState(1);
  const [customSelection, setCustomSelection] = useState<BoxSelection>({});

  const [customerName, setCustomerName] = useState("");
  const [boxCountInput, setBoxCountInput] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | "">("");

  const [errors, setErrors] = useState<FormErrors>({});

  const orderFormRef = useRef<HTMLFormElement>(null);
  const selectionSummaryRef = useRef<HTMLDivElement>(null);
  const customerNameRef = useRef<HTMLInputElement>(null);
  const boxCountRef = useRef<HTMLInputElement>(null);
  const eventDateRef = useRef<HTMLInputElement>(null);
  const paymentFirstRadioRef = useRef<HTMLInputElement>(null);

  const customTotal = countItems(customSelection);
  const selectedPackage =
    packages?.find((pkg) => pkg.id === selectedPackageId) ?? null;

  const mode: "none" | "package" | "custom" = selectedPackage
    ? "package"
    : customTotal > 0
      ? "custom"
      : "none";

  const parsedBoxCount = parsePositiveInt(boxCountInput);

  function clearError(field: FieldName) {
    setErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function handlePackageToggle(pkgId: string) {
    if (mode === "custom") return;
    setSelectedPackageId((current) => (current === pkgId ? null : pkgId));
    clearError("selection");
  }

  function handleCustomAdjust(itemId: string, delta: number) {
    if (mode === "package") return;
    setCustomSelection((current) => changeQuantity(current, itemId, delta));
    clearError("selection");
  }

  function validateField(field: FieldName): string | undefined {
    switch (field) {
      case "selection":
        return mode === "none"
          ? "Pilih 1 paket snack box atau susun minimal 1 item custom terlebih dahulu."
          : undefined;
      case "customerName":
        return customerName.trim().length === 0
          ? "Masukkan nama Anda atau nama instansi."
          : undefined;
      case "boxCount": {
        const count = parsePositiveInt(boxCountInput);
        if (count === null) {
          return "Masukkan jumlah box berupa angka minimal 1.";
        }
        if (count > MAX_BOX_COUNT) {
          return `Maksimal pemesanan ${MAX_BOX_COUNT} box per pesanan.`;
        }
        return undefined;
      }
      case "eventDate":
        if (!eventDate) return "Pilih tanggal acara Anda.";
        if (eventDate < todayDateKey) {
          return "Tanggal acara tidak boleh sebelum hari ini.";
        }
        return undefined;
      case "paymentMethod":
        return paymentMethod === ""
          ? "Pilih salah satu metode pembayaran."
          : undefined;
    }
  }

  function handleBlur(field: Exclude<FieldName, "selection" | "paymentMethod">) {
    const errorMessage = validateField(field);
    setErrors((current) => {
      if (!errorMessage) {
        if (!current[field]) return current;
        const next = { ...current };
        delete next[field];
        return next;
      }
      return { ...current, [field]: errorMessage };
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const orderedFields: FieldName[] = [
      "selection",
      "customerName",
      "boxCount",
      "eventDate",
      "paymentMethod",
    ];
    const nextErrors: FormErrors = {};
    let firstInvalid: FieldName | null = null;

    for (const field of orderedFields) {
      const msg = validateField(field);
      if (msg) {
        nextErrors[field] = msg;
        if (!firstInvalid) firstInvalid = field;
      }
    }

    if (firstInvalid) {
      setErrors(nextErrors);
      if (firstInvalid === "selection") {
        selectionSummaryRef.current?.focus();
      } else if (firstInvalid === "customerName") {
        customerNameRef.current?.focus();
      } else if (firstInvalid === "boxCount") {
        boxCountRef.current?.focus();
      } else if (firstInvalid === "eventDate") {
        eventDateRef.current?.focus();
      } else if (firstInvalid === "paymentMethod") {
        paymentFirstRadioRef.current?.focus();
      }
      return;
    }

    if (!parsedBoxCount || paymentMethod === "") return;

    const details = {
      customerName,
      boxCount: parsedBoxCount,
      eventDate,
      paymentMethod,
    };

    const messageLines =
      mode === "package" && selectedPackage
        ? buildPackageOrderMessage(selectedPackage, details)
        : buildCustomBoxMessage(customSelection, items ?? [], details);

    const url = buildWhatsAppUrl(whatsappNumber, messageLines);
    window.open(url, "_blank", "noopener,noreferrer");
  }

  const chosenCustomItems = (items ?? []).filter(
    (item) => (customSelection[item.id] ?? 0) > 0,
  );
  const safePackagePage = Math.min(
    packagePage,
    Math.max(1, Math.ceil((packages?.length ?? 0) / PACKAGES_PAGE_SIZE)),
  );
  const visiblePackages = (packages ?? []).slice(
    (safePackagePage - 1) * PACKAGES_PAGE_SIZE,
    safePackagePage * PACKAGES_PAGE_SIZE,
  );

  function scrollToOrderForm() {
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    orderFormRef.current?.scrollIntoView({
      behavior: prefersReduced ? "auto" : "smooth",
      block: "start",
    });
  }

  return (
    <div className="space-y-5 md:space-y-7">
      {/* Langkah 1: Segmented Mode Switcher (Paket Siap Pesan vs Custom Box) — memangkas scroll mobile 50% */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Jenis pemesanan snack box"
          className="grid grid-cols-2 gap-1 rounded-panel border border-ink/15 bg-surface-subtle p-1 sm:inline-grid sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "package"}
            onClick={() => setActiveTab("package")}
            className={cn(
              "hit-target inline-flex items-center justify-center gap-1.5 rounded-control px-3 type-secondary font-bold transition-colors duration-150 sm:px-4",
              activeTab === "package"
                ? "bg-primary text-cream shadow-xs"
                : "text-ink hover:bg-surface-card",
            )}
          >
            <Package aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">Paket Siap Pesan</span>
            {mode === "package" && (
              <Check aria-hidden="true" className="size-3.5 shrink-0" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "custom"}
            onClick={() => setActiveTab("custom")}
            className={cn(
              "hit-target inline-flex items-center justify-center gap-1.5 rounded-control px-3 type-secondary font-bold transition-colors duration-150 sm:px-4",
              activeTab === "custom"
                ? "bg-primary text-cream shadow-xs"
                : "text-ink hover:bg-surface-card",
            )}
          >
            <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">Custom Box</span>
            {customTotal > 0 && (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums",
                  activeTab === "custom"
                    ? "bg-cream text-primary"
                    : "bg-secondary text-cream",
                )}
              >
                {customTotal}/{MAX_ITEMS_PER_BOX}
              </span>
            )}
          </button>
        </div>

        {mode !== "none" && (
          <button
            type="button"
            onClick={scrollToOrderForm}
            className="hit-target inline-flex items-center justify-center gap-1.5 rounded-control border border-secondary bg-surface-warm/70 px-3.5 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-warm"
          >
            <span>Lanjut Isi Detail Pesanan</span>
            <ArrowDown aria-hidden="true" className="size-4 shrink-0 text-secondary" />
          </button>
        )}
      </div>

      {/* Tab Panel 1: Pilihan Paket */}
      {activeTab === "package" && (
        <div role="tabpanel" aria-label="Paket siap pesan">
          {mode === "custom" && (
            <div
              role="status"
              className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-panel border border-ink/12 bg-surface-subtle px-3.5 py-2.5 md:px-4 md:py-3"
            >
              <p className="type-meta text-ink sm:type-secondary">
                Anda sedang menyusun snack box custom ({customTotal} item).
                Kosongkan custom jika ingin memilih paket siap pesan.
              </p>
              <button
                type="button"
                onClick={() => setCustomSelection({})}
                className="hit-target rounded-control border border-primary px-3 type-meta font-bold text-primary transition-colors duration-150 hover:bg-primary hover:text-cream sm:type-secondary"
              >
                Reset custom
              </button>
            </div>
          )}

          {!packages ? (
            <SectionError message="Daftar paket belum bisa dimuat. Coba muat ulang halaman ini." />
          ) : packages.length === 0 ? (
            <EmptyState message="Belum ada paket snack box yang tersedia." />
          ) : (
            <>
              <ul
                className={cn(
                  "grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-4 md:gap-5",
                  mode === "custom" && "opacity-60",
                )}
              >
                {visiblePackages.map((pkg) => {
                  const isSelected = selectedPackageId === pkg.id;
                  const isDisabled = mode === "custom";
                  return (
                    <li key={pkg.id}>
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        disabled={isDisabled}
                        onClick={() => handlePackageToggle(pkg.id)}
                        className={cn(
                          "group flex h-full w-full flex-col rounded-panel border-2 p-2.5 text-left transition-colors duration-150 disabled:cursor-not-allowed md:rounded-2xl md:p-3",
                          isSelected
                            ? "border-secondary bg-surface-warm/60"
                            : "border-ink/12 bg-surface-card hover:border-primary/60",
                        )}
                      >
                        <div className="relative w-full">
                          <SafeImage
                            src={pkg.imageUrl}
                            alt={`${pkg.name}: ${pkg.contents.join(", ")}`}
                            width={400}
                            height={300}
                            sizes="(min-width: 48rem) 22vw, 46vw"
                            className="aspect-4/3 w-full rounded-control object-cover md:aspect-square md:rounded-xl"
                          />
                          {isSelected && (
                            <span className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-bold text-cream shadow-xs md:right-2 md:top-2 md:px-2.5 md:py-1 md:type-meta">
                              <Check aria-hidden="true" className="size-3" />
                              Dipilih
                            </span>
                          )}
                        </div>

                        <div className="mt-2.5 flex flex-col gap-1.5 md:mt-3 md:flex-row md:items-start md:justify-between md:gap-2">
                          <h3
                            title={pkg.name}
                            className="line-clamp-2 type-label leading-snug text-ink md:type-heading"
                          >
                            {pkg.name}
                          </h3>
                          <PriceTag
                            size="sm"
                            label={`${formatPriceShort(pkg.pricePerPiece)}/pcs`}
                            className="self-start"
                          />
                        </div>

                        <p
                          title={pkg.contents.join(", ")}
                          className="mt-1.5 flex-1 line-clamp-2 type-meta text-muted md:mt-2 md:line-clamp-3 md:type-secondary"
                        >
                          {pkg.contents.join(", ")}
                        </p>

                        <span
                          className={cn(
                            "mt-2.5 inline-flex items-center justify-center rounded-control px-2.5 py-1.5 type-meta font-bold transition-colors duration-150 md:mt-3 md:px-3 md:py-2 md:type-secondary",
                            isSelected
                              ? "bg-secondary text-cream"
                              : "bg-surface-subtle text-ink group-hover:bg-primary group-hover:text-cream",
                          )}
                        >
                          {isSelected ? "Batalkan" : "Pilih paket"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <ClientPaginationBar
                ariaLabel="Navigasi halaman paket snack box"
                currentPage={safePackagePage}
                totalItems={packages.length}
                pageSize={PACKAGES_PAGE_SIZE}
                itemLabel="paket"
                onPageChange={setPackagePage}
                className="mt-4 md:mt-5"
              />
            </>
          )}
        </div>
      )}

      {/* Tab Panel 2: Pilihan Custom */}
      {activeTab === "custom" && (
        <div role="tabpanel" aria-label="Susun custom snack box">
          {mode === "package" && selectedPackage && (
            <div
              role="status"
              className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-panel border border-ink/12 bg-surface-subtle px-3.5 py-2.5 md:px-4 md:py-3"
            >
              <p className="type-meta text-ink sm:type-secondary">
                Anda sedang memilih{" "}
                <strong className="font-bold">{selectedPackage.name}</strong>.
                Lepas pilihan paket untuk menyusun custom box.
              </p>
              <button
                type="button"
                onClick={() => setSelectedPackageId(null)}
                className="hit-target rounded-control border border-primary px-3 type-meta font-bold text-primary transition-colors duration-150 hover:bg-primary hover:text-cream sm:type-secondary"
              >
                Ganti ke custom
              </button>
            </div>
          )}

          {!items ? (
            <SectionError message="Pilihan item belum bisa dimuat. Coba muat ulang halaman ini." />
          ) : items.length === 0 ? (
            <EmptyState message="Pilihan item custom belum tersedia saat ini." />
          ) : (
            <CustomBoxBuilder
              items={items}
              selection={customSelection}
              disabled={mode === "package"}
              onAdjust={handleCustomAdjust}
            />
          )}
        </div>
      )}

      {/* Langkah 2: Form Detail Pesanan sebelum ke WhatsApp */}
      <form
        ref={orderFormRef}
        noValidate
        aria-labelledby={`${formId}-heading`}
        onSubmit={handleSubmit}
        className="scroll-mt-20 rounded-panel border border-ink/15 bg-surface-card p-4 md:p-6"
      >
        <h3 id={`${formId}-heading`} className="type-heading">
          Detail pesanan snack box
        </h3>
        <p className="mt-1 type-secondary text-muted">
          Lengkapi data berikut agar pesan WhatsApp Anda langsung terisi rapi.
        </p>

        {/* Ringkasan pilihan aktif */}
        <div
          ref={selectionSummaryRef}
          tabIndex={-1}
          aria-live="polite"
          className={cn(
            "mt-4 rounded-control border px-4 py-3",
            errors.selection
              ? "border-danger bg-surface-subtle"
              : mode !== "none"
                ? "border-secondary/40 bg-surface-warm/40"
                : "border-ink/12 bg-surface-subtle",
          )}
        >
          {mode === "package" && selectedPackage ? (
            <div className="space-y-1">
              <p className="type-label text-ink">
                Pilihan Anda: {selectedPackage.name} (
                {formatPriceShort(selectedPackage.pricePerPiece)}/pcs)
              </p>
              <p className="type-secondary text-muted">
                Isi per box: {selectedPackage.contents.join(", ")}
              </p>
              {parsedBoxCount && (
                <p className="type-secondary font-bold tabular-nums text-primary">
                  Estimasi subtotal ({parsedBoxCount} box):{" "}
                  {formatRupiah(selectedPackage.pricePerPiece * parsedBoxCount)}{" "}
                  <span className="font-normal text-muted">
                    (belum termasuk ongkir)
                  </span>
                </p>
              )}
            </div>
          ) : mode === "custom" ? (
            <div className="space-y-1">
              <p className="type-label tabular-nums text-ink">
                Pilihan Anda: Snack box custom ({customTotal}/
                {MAX_ITEMS_PER_BOX} item per box)
              </p>
              <p className="type-secondary text-muted">
                {chosenCustomItems
                  .map((item) => `${item.name} x${customSelection[item.id]}`)
                  .join(", ")}
              </p>
              <p className="type-meta text-muted">
                Harga snack box custom akan dikonfirmasi langsung via WhatsApp.
              </p>
            </div>
          ) : (
            <p className="type-secondary text-muted">
              Belum ada pilihan. Pilih 1 paket atau susun minimal 1 item custom
              di atas.
            </p>
          )}

          {errors.selection && (
            <p role="alert" className="mt-2 type-secondary font-bold text-danger">
              {errors.selection}
            </p>
          )}
        </div>

        {/* Input 4 field wajib */}
        <div className="mt-6 grid gap-5 md:grid-cols-2">
          <div>
            <label
              htmlFor={`${formId}-name`}
              className="block type-secondary font-bold text-ink"
            >
              Nama / instansi <span aria-hidden="true" className="text-danger">*</span>
            </label>
            <input
              ref={customerNameRef}
              id={`${formId}-name`}
              name="customerName"
              type="text"
              required
              autoComplete="organization"
              enterKeyHint="next"
              placeholder="Contoh: PT Maju Bersama / Budi Santoso"
              value={customerName}
              aria-invalid={Boolean(errors.customerName)}
              aria-describedby={
                errors.customerName ? `${formId}-name-error` : undefined
              }
              onChange={(event) => {
                setCustomerName(event.target.value);
                if (event.target.value.trim().length > 0) {
                  clearError("customerName");
                }
              }}
              onBlur={() => handleBlur("customerName")}
              className={cn(
                "hit-target mt-1.5 w-full rounded-control border bg-surface px-3 type-body text-ink placeholder:text-muted/80",
                errors.customerName ? "border-danger" : "border-ink/60",
              )}
            />
            {errors.customerName && (
              <p
                id={`${formId}-name-error`}
                role="alert"
                className="mt-1 type-secondary text-danger"
              >
                {errors.customerName}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor={`${formId}-count`}
              className="block type-secondary font-bold text-ink"
            >
              Jumlah box <span aria-hidden="true" className="text-danger">*</span>
            </label>
            <input
              ref={boxCountRef}
              id={`${formId}-count`}
              name="boxCount"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              required
              enterKeyHint="next"
              placeholder="Contoh: 30"
              value={boxCountInput}
              aria-invalid={Boolean(errors.boxCount)}
              aria-describedby={
                errors.boxCount ? `${formId}-count-error` : undefined
              }
              onChange={(event) => {
                const digitsOnly = event.target.value.replace(/\D/g, "");
                setBoxCountInput(digitsOnly);
                const parsed = parsePositiveInt(digitsOnly);
                if (parsed !== null && parsed <= MAX_BOX_COUNT) {
                  clearError("boxCount");
                }
              }}
              onBlur={() => handleBlur("boxCount")}
              className={cn(
                "hit-target mt-1.5 w-full rounded-control border bg-surface px-3 type-body tabular-nums text-ink placeholder:text-muted/80",
                errors.boxCount ? "border-danger" : "border-ink/60",
              )}
            />
            {errors.boxCount ? (
              <p
                id={`${formId}-count-error`}
                role="alert"
                className="mt-1 type-secondary text-danger"
              >
                {errors.boxCount}
              </p>
            ) : (
              <p className="mt-1.5 type-meta text-muted">
                {parsedBoxCount === null
                  ? "Maks. 500 box · < 100 box pick up sendiri (bisa H-1) · >= 100 box layanan antar (maks. H-2)"
                  : parsedBoxCount < 100
                    ? "Di bawah 100 box: ambil sendiri (pick up) di AK Kitchen. Masih bisa pesan H-1."
                    : "Minimal 100 box terpenuhi: tersedia layanan antar. Mohon pesan maksimal H-2 sebelum acara."}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor={`${formId}-date`}
              className="block type-secondary font-bold text-ink"
            >
              Tanggal acara <span aria-hidden="true" className="text-danger">*</span>
            </label>
            <input
              ref={eventDateRef}
              id={`${formId}-date`}
              name="eventDate"
              type="date"
              min={todayDateKey}
              required
              enterKeyHint="done"
              value={eventDate}
              aria-invalid={Boolean(errors.eventDate)}
              aria-describedby={
                errors.eventDate ? `${formId}-date-error` : undefined
              }
              onChange={(event) => {
                setEventDate(event.target.value);
                if (event.target.value && event.target.value >= todayDateKey) {
                  clearError("eventDate");
                }
              }}
              onBlur={() => handleBlur("eventDate")}
              className={cn(
                "hit-target mt-1.5 w-full rounded-control border bg-surface px-3 type-body tabular-nums text-ink",
                errors.eventDate ? "border-danger" : "border-ink/60",
              )}
            />
            {errors.eventDate && (
              <p
                id={`${formId}-date-error`}
                role="alert"
                className="mt-1 type-secondary text-danger"
              >
                {errors.eventDate}
              </p>
            )}
          </div>

          <fieldset
            aria-describedby={
              errors.paymentMethod ? `${formId}-payment-error` : undefined
            }
          >
            <legend className="block type-secondary font-bold text-ink">
              Metode pembayaran{" "}
              <span aria-hidden="true" className="text-danger">*</span>
            </legend>

            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {PAYMENT_METHOD_OPTIONS.map((option, index) => {
                const radioId = `${formId}-payment-${option.value}`;
                const isChecked = paymentMethod === option.value;
                return (
                  <label
                    key={option.value}
                    htmlFor={radioId}
                    className={cn(
                      "hit-target relative flex cursor-pointer items-center justify-center rounded-control border-2 px-3 type-label transition-colors duration-150 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-secondary",
                      isChecked
                        ? "border-secondary bg-secondary text-cream"
                        : "border-ink/30 bg-surface text-ink hover:border-primary/60",
                    )}
                  >
                    <input
                      ref={index === 0 ? paymentFirstRadioRef : undefined}
                      id={radioId}
                      type="radio"
                      name="paymentMethod"
                      value={option.value}
                      checked={isChecked}
                      onChange={() => {
                        setPaymentMethod(option.value);
                        clearError("paymentMethod");
                      }}
                      className="sr-only"
                    />
                    {option.label}
                  </label>
                );
              })}
            </div>

            {errors.paymentMethod && (
              <p
                id={`${formId}-payment-error`}
                role="alert"
                className="mt-1 type-secondary text-danger"
              >
                {errors.paymentMethod}
              </p>
            )}
          </fieldset>
        </div>

        <p className="mt-4 type-meta text-muted">
          Alamat pengiriman dan request tambahan dapat Anda lengkapi langsung
          saat mengirim chat di WhatsApp.
        </p>

        <div className="mt-5">
          <button
            type="submit"
            className="hit-target inline-flex w-full items-center justify-center rounded-control bg-secondary px-6 type-label text-cream transition-colors duration-150 hover:bg-secondary-hover motion-safe:active:scale-[0.98] md:w-auto"
          >
            Pesan snack box via WhatsApp
            <span className="sr-only"> (buka di tab baru)</span>
          </button>
        </div>
      </form>
    </div>
  );
}
