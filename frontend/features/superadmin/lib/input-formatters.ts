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
 * Otomatis membersihkan karakter pemisah/spasi/tanda kurung saat pengguna
 * mengetik maupun menempel (paste) nomor dari clipboard.
 * Contoh:
 *  - "08997935662"     -> "0899-7935-662"
 *  - "(0899) 7935 662" -> "0899-7935-662"
 *  - "+628997935662"   -> "+62-8997-9356-62"
 *  - "628997935662"    -> "+62-8997-9356-62"
 */
export function formatPhoneId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  const digits = stripNonDigits(trimmed).slice(0, 15);
  if (!digits) {
    return trimmed.startsWith("+") ? "+" : "";
  }

  const startsWithCountryCode =
    trimmed.startsWith("+62") ||
    (digits.startsWith("62") && digits.length >= 10);

  if (startsWithCountryCode && digits.startsWith("62")) {
    const rest = digits.slice(2);
    if (!rest) return "+62";
    const grouped = rest.match(/.{1,4}/g)?.join("-") ?? rest;
    return `+62-${grouped}`;
  }

  return digits.match(/.{1,4}/g)?.join("-") ?? digits;
}
