export function formatRupiah(rupiah: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(rupiah);
}

export function formatPriceShort(rupiah: number): string {
  if (rupiah % 1000 === 0) return `${rupiah / 1000}K`;
  return formatRupiah(rupiah);
}

export function formatDateLong(isoDate: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "long",
    timeZone: "Asia/Jakarta",
  }).format(new Date(isoDate));
}
