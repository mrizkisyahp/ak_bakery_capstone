import type { SnackItem, SnackPackage } from "@/features/landing/types";
import { formatDateLong, formatPriceShort, formatRupiah } from "@/lib/format";
import { MAX_ITEMS_PER_BOX, countItems, type BoxSelection } from "./custom-box";

export type PaymentMethod = "TUNAI" | "QRIS" | "TRANSFER";

export const PAYMENT_METHOD_OPTIONS: ReadonlyArray<{
  value: PaymentMethod;
  label: string;
}> = [
  { value: "TUNAI", label: "Tunai" },
  { value: "QRIS", label: "QRIS" },
  { value: "TRANSFER", label: "Transfer" },
];

export interface SnackBoxOrderDetails {
  customerName: string;
  boxCount: number;
  eventDate: string; // YYYY-MM-DD
  paymentMethod: PaymentMethod;
}

function formatPaymentLabel(method: PaymentMethod): string {
  return (
    PAYMENT_METHOD_OPTIONS.find((option) => option.value === method)?.label ??
    method
  );
}

function formatEventDateForMessage(dateValue: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) return dateValue;
  return formatDateLong(`${dateValue}T00:00:00+07:00`);
}

function buildOrderDetailLines(details: SnackBoxOrderDetails): string[] {
  return [
    "*Detail pesanan*",
    `Nama/instansi: ${details.customerName.trim()}`,
    `Jumlah box: ${details.boxCount}`,
    `Tanggal acara: ${formatEventDateForMessage(details.eventDate)}`,
    `Metode pembayaran: ${formatPaymentLabel(details.paymentMethod)}`,
    "Alamat pengiriman: ",
    "Request tambahan (jika ada): ",
  ];
}

export function buildWhatsAppUrl(
  phoneNumber: string,
  messageLines: string[],
): string {
  return `https://wa.me/${phoneNumber}?text=${encodeURIComponent(messageLines.join("\n"))}`;
}

export function buildPackageOrderMessage(
  pkg: SnackPackage,
  details: SnackBoxOrderDetails,
): string[] {
  const estimatedSubtotal = pkg.pricePerPiece * details.boxCount;
  return [
    "*PESANAN SNACK BOX PAKET*",
    "Halo AK Bakery, saya ingin memesan snack box paket berikut.",
    "",
    `*Paket dipilih:* ${pkg.name} (${formatPriceShort(pkg.pricePerPiece)}/pcs)`,
    `Isi per box: ${pkg.contents.join(", ")}`,
    `Estimasi subtotal (${details.boxCount} box): ${formatRupiah(estimatedSubtotal)} (belum termasuk ongkir)`,
    "",
    ...buildOrderDetailLines(details),
    "",
    "Mohon konfirmasi total harga akhir dan ketersediaan. Terima kasih.",
  ];
}

export function buildCustomBoxMessage(
  selection: BoxSelection,
  items: SnackItem[],
  details: SnackBoxOrderDetails,
): string[] {
  const chosen = items.filter((item) => (selection[item.id] ?? 0) > 0);
  return [
    "*PESANAN SNACK BOX CUSTOM*",
    "Halo AK Bakery, saya ingin memesan snack box custom dengan isi berikut.",
    "",
    `*Isi per box* (${countItems(selection)}/${MAX_ITEMS_PER_BOX} item):`,
    ...chosen.map(
      (item, index) => `${index + 1}. ${item.name} x${selection[item.id]}`,
    ),
    "(Isi di atas berlaku untuk setiap box.)",
    "",
    ...buildOrderDetailLines(details),
    "",
    "Mohon info total harga dan ketersediaan. Terima kasih.",
  ];
}
