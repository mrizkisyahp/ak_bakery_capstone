import type { SnackItem } from "@/features/landing/types";
import { MAX_ITEMS_PER_BOX, countItems, type BoxSelection } from "./custom-box";

export function buildWhatsAppUrl(
  phoneNumber: string,
  messageLines: string[],
): string {
  return `https://wa.me/${phoneNumber}?text=${encodeURIComponent(messageLines.join("\n"))}`;
}

export function buildCustomBoxMessage(
  selection: BoxSelection,
  items: SnackItem[],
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
    "*Detail pesanan* (mohon dilengkapi)",
    "Nama/instansi: ",
    "Jumlah box: ",
    "Tanggal acara: ",
    "Alamat pengiriman: ",
    "Metode pembayaran (Tunai/QRIS/Transfer): ",
    "Request tambahan (jika ada): ",
    "",
    "Mohon info total harga dan ketersediaan. Terima kasih.",
  ];
}
