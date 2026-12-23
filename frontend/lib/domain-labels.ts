import type {
  ExpenseReportTreatment,
  IncomeClass,
  PaymentMethod,
  SalesChannel,
  SalesChannelKind,
} from "@/features/superadmin/types";

export type ExpenseScopeValue = "GENERAL" | "EVENT" | "CONSIGNMENT";
export type ExpenseScopeFilterValue = "ALL" | ExpenseScopeValue;

/**
 * Kamus tunggal (single source of truth) untuk seluruh enum domain dari database.
 * Menggunakan `Record<EnumType, string>` agar TypeScript wajib memverifikasi
 * setiap nilai enum memiliki label manusiawi.
 */
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  TUNAI: "Tunai",
  QRIS: "QRIS",
  TRANSFER: "Transfer",
};

export const CHANNEL_KIND_LABELS: Record<SalesChannelKind, string> = {
  CONSIGNMENT: "Konsinyasi (Transmart)",
  EVENT: "Event / Bazar",
  ONLINE: "Online (GoFood/GrabFood/ShopeeFood)",
  DIRECT: "Direct / WhatsApp & B2B",
};

export const SALES_CHANNEL_LABELS: Record<SalesChannel, string> = {
  EVENT: "Event Booth",
  TRANSMART: "Transmart (Konsinyasi)",
  WHATSAPP: "WhatsApp / B2B",
  GOFOOD: "GoFood",
  GRABFOOD: "GrabFood",
  SHOPEEFOOD: "ShopeeFood",
};

export const EXPENSE_TREATMENT_LABELS: Record<ExpenseReportTreatment, string> = {
  COGS_PURCHASE: "Belanja Bahan & Kemasan",
  OPERATING_EXPENSE: "Biaya Operasional",
  OWNER_DRAW_OR_PETTY_CASH: "Kas Kecil / Penarikan",
  UNCLASSIFIED: "Belum Diklasifikasi",
};

export const EXPENSE_SCOPE_LABELS: Record<ExpenseScopeFilterValue, string> = {
  ALL: "Semua Lingkup",
  GENERAL: "Umum / Dapur Pusat",
  EVENT: "Khusus Event",
  CONSIGNMENT: "Khusus Konsinyasi",
};

export const EXPENSE_SCOPE_FORM_LABELS: Record<ExpenseScopeValue, string> = {
  GENERAL: "Umum (Central Kitchen)",
  EVENT: "Event Booth",
  CONSIGNMENT: "Cabang Transmart",
};

export const INCOME_CLASS_LABELS: Record<IncomeClass, string> = {
  OTHER_REVENUE: "Pendapatan Lain",
  CAPITAL: "Modal / Investasi",
};

/**
 * Mengubah Record<K, string> menjadi array pasangan [key, label] bertipe kuat
 * agar komponen tidak perlu menulis ulang array enum secara manual.
 */
export function enumEntries<K extends string>(
  map: Record<K, string>,
): Array<[K, string]> {
  return Object.entries(map) as Array<[K, string]>;
}

/**
 * Mengubah kode enum mentah yang belum terdaftar di kamus statis
 * (mis. enum baru dari database) menjadi label kapitalisasi yang tetap terbaca.
 */
export function formatFallbackEnumLabel(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/**
 * Membaca label dari kamus Record<> dengan fallback aman jika database
 * suatu saat mengirim nilai enum baru di luar union TypeScript saat ini.
 */
export function getEnumLabel<K extends string>(
  map: Record<K, string>,
  value: string | null | undefined,
  fallback = "—",
): string {
  if (!value) return fallback;
  const known = (map as Record<string, string | undefined>)[value];
  return known ?? formatFallbackEnumLabel(value);
}

/**
 * Menggabungkan entri kamus Record<> dengan nilai enum dinamis yang mungkin
 * baru hadir di data respons backend, sehingga filter & legend selalu sinkron DB.
 */
export function buildDynamicEnumOptions<K extends string>(
  map: Record<K, string>,
  observedValues?: ReadonlyArray<string | null | undefined>,
): Array<{ value: string; label: string }> {
  const seen = new Set<string>();
  const options: Array<{ value: string; label: string }> = [];

  for (const [value, label] of enumEntries(map)) {
    seen.add(value);
    options.push({ value, label });
  }

  if (observedValues) {
    for (const raw of observedValues) {
      if (!raw || seen.has(raw)) continue;
      seen.add(raw);
      options.push({ value: raw, label: formatFallbackEnumLabel(raw) });
    }
  }

  return options;
}
