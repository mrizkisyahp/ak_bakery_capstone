"use client";

import {
  ArrowLeft,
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
import { SafeImage } from "@/components/ui/safe-image";
import { cn } from "@/lib/cn";
import { formatRupiah } from "@/lib/format";
import { useSpgStore } from "../context/spg-store";
import { PAYMENT_LABELS, createClientRequestKey } from "../lib/format-spg";
import type { PaymentMethod, SpgDailyStock } from "../types";

const PAYMENT_OPTIONS: PaymentMethod[] = ["TUNAI", "QRIS", "TRANSFER"];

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

  const canSubmit =
    items.length > 0 && !isSubmitting && !isCashInsufficient;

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
      <div className="flex items-center justify-between gap-2 border-b border-ink/10 pb-3">
        <div className="flex items-center gap-2">
          <ShoppingBag
            aria-hidden="true"
            className="size-4 shrink-0 text-primary"
          />
          <h2 className="type-card-title text-ink">Detail Transaksi</h2>
        </div>
        <div className="flex items-center gap-1">
          {items.length > 0 && !onCloseDialog && (
            <button
              type="button"
              onClick={onClearCart}
              className="hit-target inline-flex items-center gap-1 rounded-control px-2.5 type-secondary text-ink-subtle transition-colors duration-150 hover:bg-surface-warm/60 hover:text-danger"
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
              Kosongkan
            </button>
          )}
          {onCloseDialog && (
            <button
              type="button"
              onClick={onCloseDialog}
              aria-label="Tutup detail transaksi"
              className="hit-target inline-flex items-center justify-center rounded-full text-ink-muted transition-colors duration-150 hover:bg-surface-warm/60 hover:text-ink"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-control border border-dashed border-ink/15 bg-surface-app px-4 py-10 text-center">
          <ShoppingBag
            aria-hidden="true"
            className="mb-2 size-7 text-ink-subtle"
          />
          <p className="type-body font-bold text-ink">Keranjang masih kosong</p>
          <p className="mt-1 type-secondary text-ink-muted">
            Tekan tombol + pada produk di sebelah kiri untuk mulai mencatat
            pesanan pembeli.
          </p>
        </div>
      ) : (
        <>
          {/* Daftar item terpilih */}
          <ul className="max-h-56 divide-y divide-ink/10 overflow-y-auto pr-1">
            {items.map(({ stock, quantity, subtotal }) => (
              <li
                key={stock.productId}
                className="flex items-start justify-between gap-3 py-2.5 first:pt-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="type-body font-bold leading-snug text-ink">
                    {stock.productName}
                  </p>
                  <p className="mt-0.5 type-secondary text-ink-muted tabular-nums">
                    {quantity} × {formatRupiah(stock.unitPrice)}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <p className="type-body font-bold text-ink tabular-nums">
                    {formatRupiah(subtotal)}
                  </p>
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onUpdateQuantity(stock.productId, -1)}
                      aria-label={`Kurangi ${stock.productName}`}
                      className="inline-flex size-7 items-center justify-center rounded-full border border-ink/20 text-ink transition-colors duration-150 hover:bg-surface-warm/60"
                    >
                      <Minus aria-hidden="true" className="size-3.5" />
                    </button>
                    <span className="min-w-5 text-center type-secondary font-bold text-ink tabular-nums">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateQuantity(stock.productId, 1)}
                      disabled={quantity >= stock.realTimeStock}
                      aria-label={`Tambah ${stock.productName}`}
                      className="inline-flex size-7 items-center justify-center rounded-full bg-primary text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Plus aria-hidden="true" className="size-3.5" />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {/* Ringkasan total */}
          <div className="rounded-control bg-surface-app px-3.5 py-3">
            <div className="flex items-center justify-between type-secondary text-ink-muted">
              <span>Total item</span>
              <span className="font-bold text-ink tabular-nums">
                {totalQuantity} item
              </span>
            </div>
            <div className="mt-1.5 flex items-baseline justify-between border-t border-ink/10 pt-2">
              <span className="type-body font-bold text-ink">Total Bayar</span>
              <span className="text-lg font-bold text-primary tabular-nums">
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
                      "hit-target flex cursor-pointer items-center justify-center rounded-control border px-2 text-center type-secondary font-bold transition-colors duration-150 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary",
                      isSelected
                        ? "border-primary bg-primary text-cream"
                        : "border-ink/15 bg-surface-app text-ink hover:bg-surface-warm/50",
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
          <div className="space-y-2 border-t border-ink/10 pt-3">
            <p className="type-secondary font-bold text-ink-muted">
              Data Pembeli (Opsional)
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={`${idPrefix}-customer-name`}
                  className="mb-1 block type-caption text-ink-muted"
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
                  className="hit-target w-full rounded-control border border-ink/15 bg-surface-app px-3 type-secondary text-ink placeholder:text-ink-subtle"
                />
              </div>
              <div>
                <label
                  htmlFor={`${idPrefix}-customer-wa`}
                  className="mb-1 block type-caption text-ink-muted"
                >
                  Nomor WhatsApp
                </label>
                <input
                  id={`${idPrefix}-customer-wa`}
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  value={customerWhatsapp}
                  onChange={(e) => onCustomerWhatsappChange(e.target.value)}
                  placeholder="Mis. 081234567890"
                  className="hit-target w-full rounded-control border border-ink/15 bg-surface-app px-3 type-secondary text-ink placeholder:text-ink-subtle tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Kalkulator kembalian khusus Tunai */}
          {paymentMethod === "TUNAI" && (
            <div className="space-y-2.5 border-t border-ink/10 pt-3">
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
                    className="type-caption font-bold text-ink-subtle underline hover:text-ink"
                  >
                    Hapus nominal
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {quickCashOptions.map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() =>
                      onCashReceivedChange(formatThousandDots(opt.amount))
                    }
                    className="rounded-pill border border-ink/15 bg-surface-app px-2.5 py-1 type-caption font-bold text-ink transition-colors duration-150 hover:border-primary hover:bg-surface-warm/60 tabular-nums"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <span className="type-secondary font-bold text-ink-muted">
                  Diterima:
                </span>
                <div className="relative flex-1">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 type-secondary font-bold text-ink-muted"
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
                    className="hit-target w-full rounded-control border border-ink/15 bg-surface-app pl-9 pr-3 text-right type-body font-bold text-ink tabular-nums placeholder:text-ink-subtle"
                  />
                </div>
              </div>

              {isCashInsufficient && (
                <p
                  role="alert"
                  className="rounded-control border border-danger/30 bg-danger/10 px-3 py-2 type-secondary font-bold text-danger tabular-nums"
                >
                  Uang diterima kurang{" "}
                  {formatRupiah(totalAmount - cashReceived)}.
                </p>
              )}

              {changeAmount !== null && (
                <div
                  aria-live="polite"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-secondary/30 bg-secondary/10 px-3 py-2"
                >
                  <span className="type-secondary font-bold text-ink">
                    Kembalian
                  </span>
                  <span className="type-secondary text-ink-muted tabular-nums">
                    {formatThousandDots(cashReceived)} -{" "}
                    {formatThousandDots(totalAmount)} ={" "}
                    <strong className="text-base font-bold text-secondary">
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
              className="rounded-control border border-danger/30 bg-danger/10 px-3 py-2 type-secondary font-bold text-danger"
            >
              {submitError}
            </p>
          )}

          <button
            type="button"
            onClick={onSubmit}
            disabled={!canSubmit}
            aria-busy={isSubmitting}
            className="hit-target w-full rounded-control bg-primary px-4 py-3 type-body font-bold text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? "Menyimpan transaksi…" : "Selesaikan Transaksi"}
          </button>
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

  const mobileDialogRef = useRef<HTMLDialogElement>(null);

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
        <section className="rounded-panel border border-ink/15 bg-surface-card p-6 text-center">
          <CalendarDays
            aria-hidden="true"
            className="mx-auto mb-3 size-8 text-ink-subtle"
          />
          <h1 className="type-card-title text-ink">
            Tidak ada event aktif hari ini
          </h1>
          <p className="mt-1 type-body text-ink-muted">
            Pencatatan transaksi hanya dapat dilakukan saat Anda sedang bertugas
            di jadwal event aktif.
          </p>
          <Link
            href="/spg/jadwal"
            className="hit-target mt-4 inline-flex items-center justify-center rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
          >
            Lihat jadwal event
          </Link>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-32 lg:pb-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/spg"
            className="inline-flex items-center gap-1.5 type-secondary font-bold text-primary hover:underline"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            Dashboard
          </Link>
          <h1 className="mt-1 type-section-title text-ink">Catat Transaksi</h1>
        </div>
        <div className="inline-flex items-center gap-2 rounded-pill bg-primary px-3.5 py-1.5 type-secondary font-bold text-cream">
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
          className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-secondary/40 bg-secondary/10 px-4 py-3 text-ink"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2
              aria-hidden="true"
              className="mt-0.5 size-5 shrink-0 text-secondary"
            />
            <div>
              <p className="type-body font-bold text-ink">
                Transaksi tercatat ({lastReceipt.totalQuantity} item ·{" "}
                <span className="tabular-nums">
                  {formatRupiah(lastReceipt.totalAmount)}
                </span>{" "}
                · {PAYMENT_LABELS[lastReceipt.paymentMethod]})
              </p>
              {lastReceipt.changeAmount !== null && (
                <p className="type-secondary text-ink-muted tabular-nums">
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
              className="hit-target inline-flex items-center justify-center rounded-full text-ink-muted hover:bg-surface-card hover:text-ink"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* Split Layout: Kiri Katalog POS, Kanan Detail Transaksi persisten di Desktop */}
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start lg:gap-6 xl:grid-cols-[minmax(0,1fr)_25rem]">
        {/* Kolom Kiri: Pencarian + Filter + Grid Produk */}
        <section aria-label="Daftar produk booth" className="space-y-4">
          {/* Search & Category */}
          <div className="space-y-3 rounded-panel border border-ink/10 bg-surface-card p-3.5 sm:p-4">
            <div className="relative">
              <label htmlFor={`${baseId}-search`} className="sr-only">
                Cari nama produk
              </label>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-subtle"
              />
              <input
                id={`${baseId}-search`}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama produk…"
                className="hit-target w-full rounded-control border border-ink/15 bg-surface-app pl-10 pr-10 type-body text-ink placeholder:text-ink-subtle"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Hapus pencarian"
                  className="absolute right-2 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-ink-subtle hover:bg-surface-warm/60 hover:text-ink"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              )}
            </div>

            {/* Mobile: dropdown kategori */}
            <div className="flex items-center justify-between gap-2 md:hidden">
              <label
                htmlFor={`${baseId}-category-select`}
                className="type-secondary text-ink-muted"
              >
                Kategori
              </label>
              <select
                id={`${baseId}-category-select`}
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="hit-target rounded-pill bg-primary px-4 type-secondary font-bold text-cream"
              >
                <option value="semua">Semua</option>
                {categories.map((cat) => (
                  <option key={cat.slug} value={cat.slug}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Tablet & Desktop: horizontal toggle chips */}
            <div
              role="group"
              aria-label="Filter kategori produk"
              className="hidden flex-wrap gap-2 md:flex"
            >
              <button
                type="button"
                aria-pressed={selectedCategory === "semua"}
                onClick={() => setSelectedCategory("semua")}
                className={cn(
                  "rounded-pill border px-3.5 py-1.5 type-secondary font-bold transition-colors duration-150",
                  selectedCategory === "semua"
                    ? "border-primary bg-primary text-cream"
                    : "border-ink/15 bg-surface-app text-ink hover:bg-surface-warm/50",
                )}
              >
                Semua
              </button>
              {categories.map((cat) => {
                const isActive = selectedCategory === cat.slug;
                return (
                  <button
                    key={cat.slug}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() =>
                      setSelectedCategory(isActive ? "semua" : cat.slug)
                    }
                    className={cn(
                      "rounded-pill border px-3.5 py-1.5 type-secondary font-bold transition-colors duration-150",
                      isActive
                        ? "border-primary bg-primary text-cream"
                        : "border-ink/15 bg-surface-app text-ink hover:bg-surface-warm/50",
                    )}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Grid produk */}
          {filteredStocks.length === 0 ? (
            <div className="rounded-panel border border-ink/10 bg-surface-card p-8 text-center">
              <p className="type-body font-bold text-ink">
                Produk tidak ditemukan
              </p>
              <p className="mt-1 type-secondary text-ink-muted">
                Coba ubah kata kunci pencarian atau pilih kategori Semua.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
              {filteredStocks.map((stock) => {
                const qty = quantities[stock.productId] ?? 0;
                const isOutOfStock = stock.realTimeStock === 0;
                const isLowStock =
                  stock.realTimeStock > 0 && stock.realTimeStock <= 3;

                return (
                  <article
                    key={stock.id}
                    className={cn(
                      "flex flex-col rounded-panel border bg-surface-card p-2.5 transition-colors duration-150 sm:p-3",
                      qty > 0
                        ? "border-secondary ring-2 ring-secondary/25"
                        : "border-ink/12",
                      isOutOfStock && "opacity-70",
                    )}
                  >
                    <div className="relative aspect-square overflow-hidden rounded-control bg-surface-warm/40">
                      <SafeImage
                        src={stock.imageUrl}
                        alt={stock.productName}
                        fill
                        sizes="(max-width: 640px) 46vw, (max-width: 1024px) 30vw, 220px"
                        className="object-cover"
                      />

                      {/* Badge sisa stok */}
                      <span
                        className={cn(
                          "absolute left-2 top-2 rounded-pill px-2 py-0.5 text-xs font-bold tabular-nums",
                          isOutOfStock
                            ? "bg-danger text-cream"
                            : isLowStock
                              ? "bg-warning text-ink"
                              : "bg-ink/80 text-cream",
                        )}
                      >
                        {isOutOfStock ? "Habis" : `Sisa ${stock.realTimeStock}`}
                      </span>

                      {/* Badge jumlah di keranjang */}
                      {qty > 0 && (
                        <span className="absolute right-2 top-2 rounded-full bg-secondary px-2 py-0.5 text-xs font-bold text-cream tabular-nums shadow-sm">
                          {qty}x
                        </span>
                      )}
                    </div>

                    <h2 className="mt-2.5 line-clamp-2 min-h-[2.5rem] text-sm font-bold leading-snug text-ink">
                      {stock.productName}
                    </h2>
                    <p className="mt-0.5 text-sm font-bold text-primary tabular-nums">
                      {formatRupiah(stock.unitPrice)}
                    </p>

                    <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                      <button
                        type="button"
                        onClick={() => updateQuantity(stock.productId, -1)}
                        disabled={qty === 0}
                        aria-label={`Kurangi ${stock.productName}`}
                        className="hit-target inline-flex size-11 items-center justify-center rounded-full border border-ink/15 bg-surface-app text-ink transition-colors duration-150 hover:bg-surface-warm/60 disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <Minus aria-hidden="true" className="size-4" />
                      </button>

                      <span className="min-w-6 text-center text-sm font-bold text-ink tabular-nums">
                        {qty}
                      </span>

                      <button
                        type="button"
                        onClick={() => updateQuantity(stock.productId, 1)}
                        disabled={isOutOfStock || qty >= stock.realTimeStock}
                        aria-label={`Tambah ${stock.productName}`}
                        className="hit-target inline-flex size-11 items-center justify-center rounded-full bg-primary text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <Plus aria-hidden="true" className="size-4" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Kolom Kanan (Desktop): Split POS Checkout Panel persisten */}
        <aside
          aria-label="Ringkasan dan pembayaran transaksi"
          className="hidden rounded-panel border border-ink/12 bg-surface-card p-5 lg:sticky lg:top-6 lg:block"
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

      {/* Mobile & Tablet (< lg): Sticky Bottom Checkout Bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-primary bg-surface-card px-4 py-3 shadow-[0_-6px_20px_rgba(30,27,24,0.08)] md:left-64 lg:hidden">
        <div className="mx-auto max-w-2xl space-y-2.5">
          <div className="flex items-baseline justify-between">
            <span className="type-body font-bold text-ink tabular-nums">
              {totalQuantity} Item
            </span>
            <span className="text-lg font-bold text-primary tabular-nums">
              {formatRupiah(totalAmount)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={resetCartAndForm}
              disabled={totalQuantity === 0}
              className="hit-target rounded-control border border-ink/15 bg-surface-app px-3 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-warm/50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              Batalkan Transaksi
            </button>
            <button
              type="button"
              onClick={() => setIsMobileDialogOpen(true)}
              disabled={totalQuantity === 0}
              className="hit-target rounded-control bg-primary px-3 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-45"
            >
              Lanjutkan Transaksi
            </button>
          </div>
        </div>
      </div>

      {/* Mobile & Tablet (< lg): Native <dialog> Detail Transaksi */}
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
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-panel border border-primary/40 bg-surface-card p-5 text-ink shadow-xl backdrop:bg-ink/50"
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
