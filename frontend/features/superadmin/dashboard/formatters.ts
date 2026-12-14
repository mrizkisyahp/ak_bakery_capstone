import type { DashboardPeriodFilter } from "./types";

/**
 * Token warna grafik yang diikat ketat ke `frontend/app/globals.css`.
 */
export const DASHBOARD_CHART_COLORS = {
  primary: "#9a1d22", // Maroon — Pemasukan / Kontributor Utama
  secondary: "#355d67", // Teal — Pengeluaran / Core 80% / HPP
  warning: "#e0a03f", // Gold — Sorotan / Rentang Aman
  success: "#1f6f4a", // Forest — Positif / Naik Baik
  danger: "#b42318", // Crimson — Negatif / Perlu Perhatian
  neutralBar: "#c8c3ba", // Tail / Belum Diklasifikasi
  slate: "#6b7280", // Lainnya
  ink: "#1f1c18",
  muted: "#6b6258",
  surfaceWarm: "#fff4b3",
  gridLine: "rgba(31, 28, 24, 0.10)",
  tooltipBg: "#fffdf4",
  tooltipBorder: "rgba(31, 28, 24, 0.16)",
} as const;

const ID_INT_FORMAT = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 0,
});

const MONTH_SHORT_ID = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

export function formatIntegerId(value: number): string {
  return ID_INT_FORMAT.format(Math.round(value));
}

export function formatRupiahFull(value: number): string {
  const abs = Math.abs(Math.round(value));
  const formatted = `Rp ${ID_INT_FORMAT.format(abs)}`;
  if (value < 0) return `-${formatted}`;
  return formatted;
}

export function formatSignedRupiah(value: number): string {
  const abs = Math.abs(Math.round(value));
  const formatted = `Rp ${ID_INT_FORMAT.format(abs)}`;
  if (value > 0) return `+${formatted}`;
  if (value < 0) return `-${formatted}`;
  return formatted;
}

export function formatCompactRupiahId(value: number): string {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) {
    const num = (abs / 1_000_000_000).toFixed(1).replace(".", ",");
    return `${sign}Rp ${num} M`;
  }
  if (abs >= 1_000_000) {
    const raw = abs / 1_000_000;
    const str = raw >= 100 ? Math.round(raw).toString() : raw.toFixed(1).replace(".", ",");
    return `${sign}Rp ${str} jt`;
  }
  if (abs >= 1_000) {
    const raw = abs / 1_000;
    const str = Number.isInteger(raw)
      ? raw.toString()
      : raw.toFixed(1).replace(".", ",").replace(/,0$/, "");
    return `${sign}Rp ${str} rb`;
  }
  return `${sign}Rp ${Math.round(abs)}`;
}

export function formatCompactRupiahAxis(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs === 0) return "0";
  if (abs >= 1_000_000) {
    const raw = abs / 1_000_000;
    const str = Number.isInteger(raw)
      ? raw.toString()
      : raw.toFixed(1).replace(".", ",").replace(/,0$/, "");
    return `${sign}${str} jt`;
  }
  if (abs >= 1_000) {
    return `${sign}${Math.round(abs / 1_000)} rb`;
  }
  return `${sign}${Math.round(abs)}`;
}

export function formatPercentId(
  value: number | null | undefined,
  decimals = 1,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "–";
  }
  return `${value.toFixed(decimals).replace(".", ",")}%`;
}

export function formatDecimalId(
  value: number | null | undefined,
  decimals = 1,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "–";
  }
  return value.toFixed(decimals).replace(".", ",");
}

export function formatDateShortId(isoOrYmd: string): string {
  const ymd = isoOrYmd.slice(0, 10);
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return isoOrYmd;
  return `${String(d).padStart(2, "0")} ${MONTH_SHORT_ID[m - 1] ?? ""}`;
}

export function formatDateFullId(isoOrYmd: string): string {
  const ymd = isoOrYmd.slice(0, 10);
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return isoOrYmd;
  return `${String(d).padStart(2, "0")} ${MONTH_SHORT_ID[m - 1] ?? ""} ${y}`;
}

export function formatDateRangeLabelId(fromYmd: string, toYmd: string): string {
  const [y1, m1, d1] = fromYmd.slice(0, 10).split("-").map(Number);
  const [y2, m2, d2] = toYmd.slice(0, 10).split("-").map(Number);
  if (!y1 || !y2) return `${fromYmd} – ${toYmd}`;

  const mon1 = MONTH_SHORT_ID[m1 - 1] ?? "";
  const mon2 = MONTH_SHORT_ID[m2 - 1] ?? "";

  if (y1 === y2 && m1 === m2) {
    if (d1 === d2) return `${d1} ${mon1} ${y1}`;
    return `${d1}–${d2} ${mon1} ${y1}`;
  }
  if (y1 === y2) {
    return `${d1} ${mon1}–${d2} ${mon2} ${y1}`;
  }
  return `${d1} ${mon1} ${y1}–${d2} ${mon2} ${y2}`;
}

export function formatShortWeekRangeId(fromYmd: string, toYmd: string): string {
  const [, m1, d1] = fromYmd.slice(0, 10).split("-").map(Number);
  const [, m2, d2] = toYmd.slice(0, 10).split("-").map(Number);
  if (!m1 || !m2) return `${fromYmd}–${toYmd}`;
  const mon1 = MONTH_SHORT_ID[m1 - 1] ?? "";
  const mon2 = MONTH_SHORT_ID[m2 - 1] ?? "";
  if (m1 === m2) return `${d1}–${d2} ${mon1}`;
  return `${d1} ${mon1}–${d2} ${mon2}`;
}

/**
 * Membangun query string untuk meneruskan Filter Periode Global ke halaman detail CTA (`Lihat Detail ->`).
 */
export function buildDetailHref(
  basePath: string,
  filter: DashboardPeriodFilter,
  extraParams?: Record<string, string>,
): string {
  const params = new URLSearchParams();
  if (extraParams) {
    for (const [k, v] of Object.entries(extraParams)) {
      params.set(k, v);
    }
  }
  params.set("period", filter.period);
  if (filter.period === "year") {
    params.set("year", String(filter.year));
  } else if (filter.period === "custom" && filter.fromDate && filter.toDate) {
    params.set("from_date", filter.fromDate);
    params.set("to_date", filter.toDate);
  }
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/**
 * Mengonversi nilai untuk penulisan CSV aman (menghindari Excel formula injection).
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
