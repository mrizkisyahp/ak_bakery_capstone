"use client";

import {
  ArrowLeft,
  ArrowUp,
  CalendarDays,
  CheckCircle2,
  Minus,
  Plus,
  ReceiptText,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmPulseButton } from "@/components/ui/confirm-pulse-button";
import { ExpandableFilterChips } from "@/components/ui/expandable-filter-chips";
import { ClientPaginationBar } from "@/components/ui/pagination-bar";
import { SafeImage } from "@/components/ui/safe-image";
import { formatPhoneId } from "@/features/superadmin/lib/input-formatters";
import { cn } from "@/lib/cn";
import { enumEntries } from "@/lib/domain-labels";
import { formatRupiah } from "@/lib/format";
import { useSpgStore } from "../context/spg-store";
import { PAYMENT_LABELS, createClientRequestKey } from "../lib/format-spg";
import type { PaymentMethod, SpgDailyStock } from "../types";

const PAYMENT_OPTIONS: PaymentMethod[] = enumEntries(PAYMENT_LABELS).map(
  ([key]) => key,
);
const POS_PAGE_SIZE = 12;

interface CartLineItem {
  stock: SpgDailyStock;
  quantity: number;
  subtotal: number;
}

interface LastReceipt {
  totalQuantity: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  changeAmount: number | null;
}

function parseNumericInput(raw: string): number {
  const digits = raw.replace(/\D/g, "");
  return digits ? Number.parseInt(digits, 10) : 0;
}

function formatThousandDots(value: number): string {
  if (!value) return "";
  return new Intl.NumberFormat("id-ID").format(value);
}

interface PosCheckoutPanelProps {
  items: CartLineItem[];
  totalQuantity: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  onPaymentMethodChange: (method: PaymentMethod) => void;
  customerName: string;
  onCustomerNameChange: (value: string) => void;
  customerWhatsapp: string;
  onCustomerWhatsappChange: (value: string) => void;
  cashReceivedRaw: string;
  onCashReceivedChange: (raw: string) => void;
  onUpdateQuantity: (productId: string, delta: number) => void;
  onClearCart: () => void;
  onSubmit: () => void;
  isSubmitting: boolean;
  submitError: string | null;
  onCloseDialog?: () => void;
  idPrefix: string;
}

function PosCheckoutPanel({
  items,
  totalQuantity,
  totalAmount,
  paymentMethod,
  onPaymentMethodChange,
  customerName,
  onCustomerNameChange,
  customerWhatsapp,
  onCustomerWhatsappChange,
  cashReceivedRaw,
  onCashReceivedChange,
  onUpdateQuantity,
  onClearCart,
  onSubmit,
  isSubmitting,
  submitError,
  onCloseDialog,
  idPrefix,
}: PosCheckoutPanelProps) {
  const cashReceived = parseNumericInput(cashReceivedRaw);
  const hasCashInput = cashReceivedRaw.trim().length > 0;
  const isCashInsufficient =
    paymentMethod === "TUNAI" && hasCashInput && cashReceived < totalAmount;
  const changeAmount =
    paymentMethod === "TUNAI" && hasCashInput && cashReceived >= totalAmount
      ? cashReceived - totalAmount
      : null;

  const canSubmit = items.length > 0 && !isSubmitting && !isCashInsufficient;

  const quickCashOptions = useMemo(() => {
    const base = [
      { label: "Uang Pas", amount: totalAmount },
      { label: "Rp 50.000", amount: 50000 },
      { label: "Rp 100.000", amount: 100000 },
    ];
    return base.filter((opt) => opt.amount > 0);
  }, [totalAmount]);

  return (
    <div className="flex flex-col gap-4">
      {/* Header panel */}
      <div className="flex items-center justify-between gap-2 border-b border-ink/12 pb-3">
        <div className="flex items-center gap-2">
          <ShoppingBag
            aria-hidden="true"
            className="size-4 shrink-0 text-primary"
          />
          <h2 className="type-heading text-ink">Detail Transaksi</h2>
        </div>
        <div className="flex items-center gap-1">
          {items.length > 0 && !onCloseDialog && (
            <button
              type="button"
              onClick={onClearCart}
              className="hit-target inline-flex items-center gap-1 rounded-control px-2.5 type-secondary font-bold text-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-danger"
            >
              <Trash2 aria-hidden="true" className="size-4" />
              Kosongkan
            </button>
          )}
          {onCloseDialog && (
            <button
              type="button"
              onClick={onCloseDialog}
              aria-label="Tutup detail transaksi"
              className="hit-target inline-flex items-center justify-center rounded-control text-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<ShoppingBag aria-hidden="true" className="size-7" />}
          title="Keranjang masih kosong"
          message="Tekan tombol + pada produk di sebelah kiri untuk mulai mencatat pesanan pembeli."
        />
      ) : (
        <>
          {/* Daftar item terpilih */}
          <ul className="max-h-56 divide-y divide-ink/12 overflow-y-auto pr-1">
            {items.map(({ stock, quantity, subtotal }) => (
              <li
                key={stock.productId}
                className="flex items-start justify-between gap-3 py-2.5 first:pt-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="type-label text-ink">{stock.productName}</p>
                  <p className="mt-0.5 type-secondary text-muted tabular-nums">
                    {quantity} × {formatRupiah(stock.unitPrice)}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <p className="type-label text-ink tabular-nums">
                    {formatRupiah(subtotal)}
                  </p>
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onUpdateQuantity(stock.productId, -1)}
                      aria-label={`Kurangi ${stock.productName}`}
                      className="hit-target inline-flex items-center justify-center rounded-full border border-ink/50 bg-surface-card text-ink transition-colors duration-150 hover:bg-surface-subtle"
                    >
                      <Minus aria-hidden="true" className="size-4" />
                    </button>
                    <span className="min-w-6 text-center type-label text-ink tabular-nums">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateQuantity(stock.productId, 1)}
                      disabled={quantity >= stock.realTimeStock}
                      aria-label={`Tambah ${stock.productName}`}
                      className="hit-target inline-flex items-center justify-center rounded-full bg-primary text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted"
                    >
                      <Plus aria-hidden="true" className="size-4" />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {/* Ringkasan total */}
          <div className="rounded-control bg-surface-subtle px-3.5 py-3">
            <div className="flex items-center justify-between type-secondary text-muted">
              <span>Total item</span>
              <span className="font-bold text-ink tabular-nums">
                {totalQuantity} item
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between border-t border-ink/12 pt-2">
              <span className="type-label text-ink">Total Bayar</span>
              <span className="type-heading text-primary tabular-nums">
                {formatRupiah(totalAmount)}
              </span>
            </div>
          </div>

          {/* Metode pembayaran */}
          <fieldset className="space-y-2">
            <legend className="type-secondary font-bold text-ink">
              Metode Bayar
            </legend>
            <div className="grid grid-cols-3 gap-2">
              {PAYMENT_OPTIONS.map((method) => {
                const isSelected = paymentMethod === method;
                const inputId = `${idPrefix}-pay-${method}`;
                return (
                  <label
                    key={method}
                    htmlFor={inputId}
                    className={cn(
                      "hit-target flex cursor-pointer items-center justify-center rounded-control border px-2 text-center type-secondary font-bold transition-colors duration-150 focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-secondary",
                      isSelected
                        ? "border-primary bg-primary text-cream"
                        : "border-ink/50 bg-surface-card text-ink hover:bg-surface-subtle",
                    )}
                  >
                    <input
                      id={inputId}
                      type="radio"
                      name={`${idPrefix}-payment-method`}
                      value={method}
                      checked={isSelected}
                      onChange={() => onPaymentMethodChange(method)}
                      className="sr-only"
                    />
                    {PAYMENT_LABELS[method]}
                  </label>
                );
              })}
            </div>
          </fieldset>

          {/* Kolom opsional pembeli */}
          <div className="space-y-2.5 border-t border-ink/12 pt-3">
            <p className="type-secondary font-bold text-muted">
              Data Pembeli (Opsional)
            </p>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              <div>
                <label
                  htmlFor={`${idPrefix}-customer-name`}
                  className="mb-1 block type-meta font-bold text-ink"
                >
                  Nama Pelanggan
                </label>
                <input
                  id={`${idPrefix}-customer-name`}
                  type="text"
                  autoComplete="off"
                  value={customerName}
                  onChange={(e) => onCustomerNameChange(e.target.value)}
                  placeholder="Mis. Siti"
                  className="hit-target w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink placeholder:text-muted"
                />
              </div>
              <div>
                <label
                  htmlFor={`${idPrefix}-customer-wa`}
                  className="mb-1 block type-meta font-bold text-ink"
                >
                  Nomor WhatsApp
                </label>
                <input
                  id={`${idPrefix}-customer-wa`}
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  value={customerWhatsapp}
                  onChange={(e) =>
                    onCustomerWhatsappChange(formatPhoneId(e.target.value))
                  }
                  onPaste={(e) => {
                    e.preventDefault();
                    const pasted = e.clipboardData.getData("text");
                    onCustomerWhatsappChange(formatPhoneId(pasted));
                  }}
                  placeholder="Mis. 0899-7935-662"
                  className="hit-target w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink tabular-nums placeholder:text-muted"
                />
              </div>
            </div>
          </div>

          {/* Kalkulator kembalian khusus Tunai */}
          {paymentMethod === "TUNAI" && (
            <div className="space-y-2.5 border-t border-ink/12 pt-3">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={`${idPrefix}-cash-received`}
                  className="type-secondary font-bold text-ink"
                >
                  Hitung Kembalian (Opsional)
                </label>
                {hasCashInput && (
                  <button
                    type="button"
                    onClick={() => onCashReceivedChange("")}
                    className="hit-target inline-flex items-center px-2 type-meta font-bold text-muted underline underline-offset-4 hover:text-ink"
                  >
                    Hapus nominal
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {quickCashOptions.map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() =>
                      onCashReceivedChange(formatThousandDots(opt.amount))
                    }
                    className="hit-target rounded-full border border-ink/50 bg-surface-card px-3.5 type-secondary font-bold text-ink tabular-nums transition-colors duration-150 hover:bg-surface-warm"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2.5">
                <span className="type-secondary font-bold text-muted">
                  Diterima:
                </span>
                <div className="relative flex-1">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 type-secondary font-bold text-muted"
                  >
                    Rp
                  </span>
                  <input
                    id={`${idPrefix}-cash-received`}
                    type="text"
                    inputMode="numeric"
                    value={cashReceivedRaw}
                    onChange={(e) => {
                      const num = parseNumericInput(e.target.value);
                      onCashReceivedChange(
                        num > 0 ? formatThousandDots(num) : "",
                      );
                    }}
                    placeholder="0"
                    className="hit-target w-full rounded-control border border-ink/50 bg-surface-card pl-9 pr-3 text-right type-body font-bold text-ink tabular-nums placeholder:text-muted"
                  />
                </div>
              </div>

              {isCashInsufficient && (
                <p
                  role="alert"
                  className="rounded-control border border-danger bg-surface-card px-3 py-2 type-secondary font-bold text-danger tabular-nums"
                >
                  Uang diterima kurang{" "}
                  {formatRupiah(totalAmount - cashReceived)}.
                </p>
              )}

              {changeAmount !== null && (
                <div
                  aria-live="polite"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-control border-2 border-success bg-surface-card px-3 py-2.5"
                >
                  <span className="type-secondary font-bold text-ink">
                    Kembalian
                  </span>
                  <span className="type-secondary text-muted tabular-nums">
                    {formatThousandDots(cashReceived)} -{" "}
                    {formatThousandDots(totalAmount)} ={" "}
                    <strong className="type-label text-success">
                      {formatRupiah(changeAmount)}
                    </strong>
                  </span>
                </div>
              )}
            </div>
          )}

          {submitError && (
            <p
              role="alert"
              className="rounded-control border border-danger bg-surface-card px-3 py-2 type-secondary font-bold text-danger"
            >
              {submitError}
            </p>
          )}

          <ConfirmPulseButton
            type="button"
            pulseTone="primary"
            onClick={onSubmit}
            disabled={!canSubmit}
            aria-busy={isSubmitting}
            className="hit-target w-full rounded-control bg-primary px-4 py-3 type-label text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted"
          >
            {isSubmitting ? "Menyimpan transaksi…" : "Selesaikan Transaksi"}
          </ConfirmPulseButton>
        </>
      )}
    </div>
  );
}

export function SpgPosView() {
  const { activeAssignment, dailyStocks, recordPosSale } = useSpgStore();
  const baseId = useId();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("semua");
  const [page, setPage] = useState(1);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("TUNAI");
  const [customerName, setCustomerName] = useState("");
  const [customerWhatsapp, setCustomerWhatsapp] = useState("");
  const [cashReceivedRaw, setCashReceivedRaw] = useState("");
  const requestKeyRef = useRef<string | null>(null);

  const [isMobileDialogOpen, setIsMobileDialogOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<LastReceipt | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);

  const mobileDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    function handleScroll() {
      setShowScrollTop(window.scrollY > 240);
    }
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    const dialog = mobileDialogRef.current;
    if (!dialog) return;
    if (isMobileDialogOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isMobileDialogOpen && dialog.open) {
      dialog.close();
    }
  }, [isMobileDialogOpen]);

  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const stock of dailyStocks) {
      if (!seen.has(stock.categorySlug)) {
        seen.set(stock.categorySlug, stock.categoryLabel);
      }
    }
    return [...seen.entries()].map(([slug, label]) => ({ slug, label }));
  }, [dailyStocks]);

  const filteredStocks = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    return dailyStocks.filter((stock) => {
      if (
        selectedCategory !== "semua" &&
        stock.categorySlug !== selectedCategory
      ) {
        return false;
      }
      if (
        normalizedQuery &&
        !stock.productName.toLowerCase().includes(normalizedQuery)
      ) {
        return false;
      }
      return true;
    });
  }, [dailyStocks, searchQuery, selectedCategory]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredStocks.length / POS_PAGE_SIZE),
  );
  const safePage = Math.min(page, totalPages);
  const paginatedStocks = useMemo(
    () =>
      filteredStocks.slice(
        (safePage - 1) * POS_PAGE_SIZE,
        safePage * POS_PAGE_SIZE,
      ),
    [filteredStocks, safePage],
  );

  const cartItems = useMemo<CartLineItem[]>(() => {
    const list: CartLineItem[] = [];
    for (const stock of dailyStocks) {
      const qty = quantities[stock.productId] ?? 0;
      if (qty > 0) {
        const clamped = Math.min(qty, stock.realTimeStock);
        if (clamped > 0) {
          list.push({
            stock,
            quantity: clamped,
            subtotal: clamped * stock.unitPrice,
          });
        }
      }
    }
    return list;
  }, [dailyStocks, quantities]);

  const totalQuantity = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems],
  );

  const totalAmount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.subtotal, 0),
    [cartItems],
  );

  function updateQuantity(productId: string, delta: number) {
    const stock = dailyStocks.find((s) => s.productId === productId);
    if (!stock) return;
    setSubmitError(null);
    setQuantities((prev) => {
      const current = prev[productId] ?? 0;
      const next = Math.max(0, Math.min(stock.realTimeStock, current + delta));
      if (next === 0) {
        const rest = { ...prev };
        delete rest[productId];
        return rest;
      }
      return { ...prev, [productId]: next };
    });
  }

  function resetCartAndForm() {
    setQuantities({});
    setCustomerName("");
    setCustomerWhatsapp("");
    setCashReceivedRaw("");
    setPaymentMethod("TUNAI");
    setSubmitError(null);
    requestKeyRef.current = null;
    setIsMobileDialogOpen(false);
  }

  async function handleSubmitSale() {
    if (cartItems.length === 0 || isSubmitting) return;

    const parsedCash = parseNumericInput(cashReceivedRaw);
    const hasCashInput = cashReceivedRaw.trim().length > 0;
    if (paymentMethod === "TUNAI" && hasCashInput && parsedCash < totalAmount) {
      setSubmitError(
        `Uang diterima kurang ${formatRupiah(totalAmount - parsedCash)}.`,
      );
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    if (!requestKeyRef.current) {
      requestKeyRef.current = createClientRequestKey();
    }

    const result = await recordPosSale({
      items: cartItems.map((item) => ({
        productId: item.stock.productId,
        quantity: item.quantity,
      })),
      paymentMethod,
      customerName: customerName.trim() || undefined,
      customerWhatsapp: customerWhatsapp.trim() || undefined,
      requestKey: requestKeyRef.current,
    });

    setIsSubmitting(false);

    if (!result.ok) {
      setSubmitError(result.message);
      return;
    }

    setLastReceipt({
      totalQuantity,
      totalAmount,
      paymentMethod,
      changeAmount:
        paymentMethod === "TUNAI" && hasCashInput
          ? parsedCash - totalAmount
          : null,
    });
    resetCartAndForm();
  }

  if (!activeAssignment) {
    return (
      <div className="space-y-4">
        <Link
          href="/spg"
          className="hit-target inline-flex items-center gap-1.5 type-secondary font-bold text-primary hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Kembali ke Dashboard
        </Link>
        <EmptyState
          icon={<CalendarDays aria-hidden="true" className="size-8" />}
          title="Tidak ada event aktif hari ini"
          message="Pencatatan transaksi hanya dapat dilakukan saat Anda sedang bertugas di jadwal event aktif."
          action={
            <Link
              href="/spg/jadwal"
              className="hit-target inline-flex items-center justify-center rounded-control bg-primary px-4 type-label text-cream transition-colors duration-150 hover:bg-primary-hover"
            >
              Lihat jadwal event
            </Link>
          }
        />
      </div>
    );
  }

  function scrollBackToTop() {
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    window.scrollTo({
      top: 0,
      behavior: prefersReduced ? "auto" : "smooth",
    });
  }

  return (
    <div className="space-y-4 pb-32 md:space-y-5 xl:pb-6">
      {/* Sticky Compact POS Header di Mobile: tombol Kembali selalu terlihat tanpa harus scroll ke atas */}
      <div className="sticky top-0 z-20 -mx-3 flex items-center justify-between gap-2.5 border-b border-ink/12 bg-surface-card/95 px-3 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] backdrop-blur-sm md:static md:mx-0 md:flex-wrap md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
        <div className="flex min-w-0 items-center gap-2 md:block">
          <Link
            href="/spg"
            aria-label="Kembali ke Dashboard SPG"
            className="hit-target inline-flex shrink-0 items-center gap-1 rounded-control border border-ink/15 bg-surface-app px-2.5 type-secondary font-bold text-primary transition-colors duration-150 hover:bg-surface-subtle md:min-h-0 md:min-w-0 md:border-0 md:bg-transparent md:px-0 md:hover:bg-transparent md:hover:underline"
          >
            <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
            <span className="hidden sm:inline">Dashboard</span>
            <span className="sm:hidden">Kembali</span>
          </Link>
          <div className="min-w-0 md:mt-1">
            <h1 className="truncate type-heading text-ink">Catat Transaksi</h1>
            <p className="truncate type-meta text-muted md:hidden">
              {activeAssignment.eventName}
            </p>
          </div>
        </div>
        <div className="hidden items-center gap-2 rounded-full bg-primary px-3.5 py-1.5 type-secondary font-bold text-cream md:inline-flex">
          <span
            aria-hidden="true"
            className="size-2 rounded-full bg-warning"
          />
          {activeAssignment.eventName}
        </div>
      </div>

      {/* Banner konfirmasi transaksi baru tercatat */}
      {lastReceipt && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-panel border-2 border-success bg-surface-card px-4 py-3 text-ink"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2
              aria-hidden="true"
              className="size-5 shrink-0 text-success"
            />
            <div>
              <p className="type-label text-ink">
                Transaksi tercatat ({lastReceipt.totalQuantity} item ·{" "}
                <span className="tabular-nums">
                  {formatRupiah(lastReceipt.totalAmount)}
                </span>{" "}
                · {PAYMENT_LABELS[lastReceipt.paymentMethod]})
              </p>
              {lastReceipt.changeAmount !== null && (
                <p className="type-secondary text-muted tabular-nums">
                  Kembalian pembeli: {formatRupiah(lastReceipt.changeAmount)}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/spg/transaksi"
              className="hit-target inline-flex items-center gap-1.5 rounded-control bg-secondary px-3.5 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-secondary-hover"
            >
              <ReceiptText aria-hidden="true" className="size-4" />
              Lihat riwayat
            </Link>
            <button
              type="button"
              onClick={() => setLastReceipt(null)}
              aria-label="Tutup notifikasi transaksi"
              className="hit-target inline-flex items-center justify-center rounded-control text-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* Split Layout: Kiri Katalog POS, Kanan Detail Transaksi persisten di Desktop (xl:) */}
      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_24rem] xl:items-start xl:gap-6">
        {/* Kolom Kiri: Pencarian + Filter + Grid Produk */}
        <section aria-label="Daftar produk booth" className="space-y-4">
          {/* Search & Category */}
          <div className="space-y-3 rounded-panel border border-ink/12 bg-surface-card p-4">
            <div className="relative">
              <label htmlFor={`${baseId}-search`} className="sr-only">
                Cari nama produk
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
                placeholder="Cari nama produk…"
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

            {/* Mobile: dropdown kategori */}
            <div className="flex items-center justify-between gap-2 md:hidden">
              <label
                htmlFor={`${baseId}-category-select`}
                className="type-secondary text-muted"
              >
                Kategori
              </label>
              <select
                id={`${baseId}-category-select`}
                value={selectedCategory}
                onChange={(e) => {
                  setSelectedCategory(e.target.value);
                  setPage(1);
                }}
                className="hit-target rounded-full bg-primary px-4 type-secondary font-bold text-cream"
              >
                <option value="semua">Semua</option>
                {categories.map((cat) => (
                  <option key={cat.slug} value={cat.slug}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Tablet & Desktop: 7 chip awal + chevron expand di bawah */}
            <ExpandableFilterChips
              ariaLabel="Filter kategori produk"
              options={categories.map((cat) => ({
                value: cat.slug,
                label: cat.label,
              }))}
              value={selectedCategory}
              onChange={(nextValue) => {
                setSelectedCategory(nextValue);
                setPage(1);
              }}
              allValue="semua"
              allLabel="Semua"
              maxVisible={7}
              size="sm"
              className="hidden md:block"
            />
          </div>

          {/* Grid produk */}
          {filteredStocks.length === 0 ? (
            <EmptyState
              title="Produk tidak ditemukan"
              message="Coba ubah kata kunci pencarian atau pilih kategori Semua."
            />
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 md:gap-3">
                {paginatedStocks.map((stock) => {
                const qty = quantities[stock.productId] ?? 0;
                const isOutOfStock = stock.realTimeStock === 0;
                const isLowStock =
                  stock.realTimeStock > 0 && stock.realTimeStock <= 3;

                return (
                  <article
                    key={stock.id}
                    className={cn(
                      "flex flex-col rounded-panel border bg-surface-card p-2.5 transition-colors duration-150 md:p-3",
                      qty > 0
                        ? "border-2 border-secondary"
                        : "border-ink/12",
                      isOutOfStock && "opacity-65",
                    )}
                  >
                    <div className="relative aspect-4/3 overflow-hidden rounded-control bg-surface-subtle md:aspect-square">
                      <SafeImage
                        src={stock.imageUrl}
                        alt={stock.productName}
                        fill
                        sizes="(max-width: 767px) 46vw, (max-width: 1279px) 28vw, 220px"
                        className="object-cover"
                      />

                      {/* Badge sisa stok */}
                      <span
                        className={cn(
                          "absolute left-1.5 top-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums md:left-2 md:top-2 md:px-2.5 md:type-meta",
                          isOutOfStock
                            ? "bg-danger text-cream"
                            : isLowStock
                              ? "bg-warning text-ink"
                              : "bg-ink text-cream",
                        )}
                      >
                        {isOutOfStock ? "Habis" : `Sisa ${stock.realTimeStock}`}
                      </span>

                      {/* Badge jumlah di keranjang */}
                      {qty > 0 && (
                        <span className="absolute right-1.5 top-1.5 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-bold text-cream tabular-nums md:right-2 md:top-2 md:px-2.5 md:type-meta">
                          {qty}x
                        </span>
                      )}
                    </div>

                    <h2
                      title={stock.productName}
                      className="mt-2 line-clamp-2 min-h-[2.25rem] type-label leading-snug text-ink md:mt-2.5 md:min-h-[2.5rem]"
                    >
                      {stock.productName}
                    </h2>
                    <p className="mt-0.5 type-label text-primary tabular-nums">
                      {formatRupiah(stock.unitPrice)}
                    </p>

                    <div className="mt-auto flex items-center justify-between gap-1.5 pt-2.5 md:gap-2 md:pt-3">
                      <button
                        type="button"
                        onClick={() => updateQuantity(stock.productId, -1)}
                        disabled={qty === 0}
                        aria-label={`Kurangi ${stock.productName}`}
                        className="hit-target inline-flex items-center justify-center rounded-full border border-ink/50 bg-surface-card text-ink transition-colors duration-150 hover:bg-surface-subtle disabled:cursor-not-allowed disabled:border-ink/12 disabled:bg-surface-subtle disabled:text-muted"
                      >
                        <Minus aria-hidden="true" className="size-4" />
                      </button>

                      <span className="min-w-6 text-center type-label text-ink tabular-nums">
                        {qty}
                      </span>

                      <button
                        type="button"
                        onClick={() => updateQuantity(stock.productId, 1)}
                        disabled={isOutOfStock || qty >= stock.realTimeStock}
                        aria-label={`Tambah ${stock.productName}`}
                        className="hit-target inline-flex items-center justify-center rounded-full bg-primary text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted"
                      >
                        <Plus aria-hidden="true" className="size-4" />
                      </button>
                    </div>
                  </article>
                );
              })}
              </div>

              <ClientPaginationBar
                ariaLabel="Navigasi halaman katalog POS SPG"
                currentPage={safePage}
                totalItems={filteredStocks.length}
                pageSize={POS_PAGE_SIZE}
                itemLabel="produk"
                onPageChange={setPage}
              />
            </div>
          )}
        </section>

        {/* Kolom Kanan (Desktop xl:): Split POS Checkout Panel persisten */}
        <aside
          aria-label="Ringkasan dan pembayaran transaksi"
          className="hidden rounded-panel border border-ink/12 bg-surface-card p-5 xl:sticky xl:top-6 xl:block"
        >
          <PosCheckoutPanel
            items={cartItems}
            totalQuantity={totalQuantity}
            totalAmount={totalAmount}
            paymentMethod={paymentMethod}
            onPaymentMethodChange={setPaymentMethod}
            customerName={customerName}
            onCustomerNameChange={setCustomerName}
            customerWhatsapp={customerWhatsapp}
            onCustomerWhatsappChange={setCustomerWhatsapp}
            cashReceivedRaw={cashReceivedRaw}
            onCashReceivedChange={setCashReceivedRaw}
            onUpdateQuantity={updateQuantity}
            onClearCart={resetCartAndForm}
            onSubmit={handleSubmitSale}
            isSubmitting={isSubmitting}
            submitError={submitError}
            idPrefix={`${baseId}-desktop`}
          />
        </aside>
      </div>

      {/* Tombol Kembali ke Atas mengambang di atas bottom bar saat daftar produk di-scroll jauh */}
      {showScrollTop && (
        <button
          type="button"
          onClick={scrollBackToTop}
          aria-label="Kembali ke atas daftar produk"
          className="hit-target fixed bottom-[calc(6.75rem+env(safe-area-inset-bottom))] right-3 z-25 inline-flex items-center gap-1.5 rounded-full border border-ink/20 bg-surface-card/95 px-3.5 type-meta font-bold text-ink shadow-md backdrop-blur-sm transition-colors duration-150 hover:border-primary hover:bg-surface-warm hover:text-primary xl:hidden"
        >
          <ArrowUp aria-hidden="true" className="size-4 text-primary" />
          <span>Ke Atas</span>
        </button>
      )}

      {/* Mobile & Tablet (< xl): Sticky Bottom Checkout Bar dengan tombol Kembali / Batal cerdas */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-primary bg-surface-card px-3.5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-6px_20px_rgba(0,0,0,0.08)] md:left-64 md:px-4 xl:hidden">
        <div className="mx-auto max-w-2xl space-y-2">
          <div className="flex items-baseline justify-between">
            <span className="type-label text-ink tabular-nums">
              {totalQuantity} Item
            </span>
            <span className="type-heading text-primary tabular-nums">
              {formatRupiah(totalAmount)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {totalQuantity === 0 ? (
              <Link
                href="/spg"
                className="hit-target inline-flex items-center justify-center gap-1.5 rounded-control border border-ink/40 bg-surface-card px-3 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
              >
                <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
                <span>Keluar POS</span>
              </Link>
            ) : (
              <button
                type="button"
                onClick={resetCartAndForm}
                className="hit-target rounded-control border border-danger/50 bg-surface-card px-3 type-secondary font-bold text-danger transition-colors duration-150 hover:bg-danger hover:text-cream"
              >
                Kosongkan
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsMobileDialogOpen(true)}
              disabled={totalQuantity === 0}
              className="hit-target rounded-control bg-primary px-3 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted"
            >
              Lanjut Bayar
            </button>
          </div>
        </div>
      </div>

      {/* Mobile & Tablet (< xl): Native <dialog> Detail Transaksi */}
      <dialog
        ref={mobileDialogRef}
        onCancel={(event) => {
          event.preventDefault();
          setIsMobileDialogOpen(false);
        }}
        onClick={(event) => {
          if (event.target === mobileDialogRef.current) {
            setIsMobileDialogOpen(false);
          }
        }}
        aria-label="Detail Transaksi"
        className="dialog-stage m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto overscroll-contain rounded-panel border border-ink/12 bg-surface-card p-5 text-ink shadow-[0_16px_42px_rgb(31_28_24/0.22)]"
      >
        <PosCheckoutPanel
          items={cartItems}
          totalQuantity={totalQuantity}
          totalAmount={totalAmount}
          paymentMethod={paymentMethod}
          onPaymentMethodChange={setPaymentMethod}
          customerName={customerName}
          onCustomerNameChange={setCustomerName}
          customerWhatsapp={customerWhatsapp}
          onCustomerWhatsappChange={setCustomerWhatsapp}
          cashReceivedRaw={cashReceivedRaw}
          onCashReceivedChange={setCashReceivedRaw}
          onUpdateQuantity={updateQuantity}
          onClearCart={resetCartAndForm}
          onSubmit={handleSubmitSale}
          isSubmitting={isSubmitting}
          submitError={submitError}
          onCloseDialog={() => setIsMobileDialogOpen(false)}
          idPrefix={`${baseId}-mobile`}
        />
      </dialog>
    </div>
  );
}
