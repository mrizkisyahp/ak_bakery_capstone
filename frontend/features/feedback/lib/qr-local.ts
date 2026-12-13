import QRCode from "qrcode";
import { env } from "@/lib/env";

/**
 * Bangun URL publik formulir ulasan umum (non-event) AK Bakery.
 */
export function buildGeneralFeedbackPublicUrl(): string {
  const base =
    typeof window !== "undefined" && window.location.origin
      ? window.location.origin
      : env.siteUrl;
  return `${base.replace(/\/+$/, "")}/feedback`;
}

/**
 * Bangun URL publik formulir ulasan event berdasarkan public_code.
 * Menggunakan origin browser saat di client, atau siteUrl sebagai fallback.
 */
export function buildFeedbackPublicUrl(publicCode: string): string {
  const base =
    typeof window !== "undefined" && window.location.origin
      ? window.location.origin
      : env.siteUrl;
  return `${base.replace(/\/+$/, "")}/feedback/${encodeURIComponent(publicCode)}`;
}

/**
 * Hasilkan QR Code 100% lokal di browser dalam bentuk vektor SVG (tanpa API pihak ke-3).
 */
export async function generateQrSvgString(text: string): Promise<string> {
  return QRCode.toString(text, {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 2,
    color: {
      dark: "#471A15",
      light: "#FFFDF7",
    },
  });
}

/**
 * Hasilkan QR Code 100% lokal dalam format data URL PNG resolusi tinggi
 * (siap unduh dan dicetak untuk standee meja booth).
 */
export async function generateQrPngDataUrl(
  text: string,
  width = 768,
): Promise<string> {
  return QRCode.toDataURL(text, {
    errorCorrectionLevel: "M",
    margin: 2,
    width,
    color: {
      dark: "#471A15",
      light: "#FFFDF7",
    },
  });
}
