/**
 * Utilitas pemformatan input angka nominal Rupiah (titik ribuan)
 * dan nomor telepon Indonesia (pemisahan tiap 4 digit) untuk meringankan
 * beban kognitif pengguna saat mengetik.
 */

export function stripNonDigits(raw: string): string {
  return raw.replace(/\D/g, "");
}

export function formatThousandsId(raw: string | number): string {
  const digits = stripNonDigits(String(raw));
  if (!digits) return "";
  const normalized = digits.replace(/^0+(?=\d)/, "");
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function parseFormattedNumber(raw: string): number {
  const digits = stripNonDigits(raw);
  if (!digits) return 0;
  return Number.parseInt(digits, 10);
}

/**
 * Memformat nomor telepon Indonesia menjadi kelompok 4 digit dengan tanda strip.
 * Contoh: "081234567890" -> "0812-3456-7890"
 * Contoh: "+6281234567890" -> "+62 8123-4567-890"
 */
export function formatPhoneId(raw: string): string {
  const trimmed = raw.trim();
  const hasPlus62 = trimmed.startsWith("+62");
  const digits = stripNonDigits(trimmed).slice(0, 15);
  if (!digits) return "";

  if (hasPlus62 && digits.startsWith("62")) {
    const rest = digits.slice(2);
    if (!rest) return "+62";
    const grouped = rest.match(/.{1,4}/g)?.join("-") ?? rest;
    return `+62 ${grouped}`;
  }

  return digits.match(/.{1,4}/g)?.join("-") ?? digits;
}
