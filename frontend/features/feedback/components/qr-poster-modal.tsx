"use client";

import { Check, Copy, Download, ExternalLink, Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { BRAND_LOGO_MARK_SRC, BrandMark } from "@/components/ui/brand-logo";
import { FormModalDialog } from "@/features/superadmin/components/confirm-dialog";
import {
  generateQrPngDataUrl,
  generateQrSvgString,
} from "../lib/qr-local";

export interface QrPosterTarget {
  heading: string;
  subtitle: string;
  url: string;
  fileSlug: string;
  badgeLabel?: string;
}

/**
 * Modal pratinjau, salin tautan, unduh PNG/SVG, dan cetak Kartu QR 100% lokal
 * tanpa API pihak ke-3. Digunakan bersama untuk QR Feedback Publik (/feedback)
 * maupun QR Feedback Tied-to-Event (/feedback/[code]).
 */
export function QrPosterModal({
  target,
  onClose,
}: {
  target: QrPosterTarget | null;
  onClose: () => void;
}) {
  const [svgMarkup, setSvgMarkup] = useState("");
  const [pngDataUrl, setPngDataUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState<"png" | "svg" | null>(null);

  useEffect(() => {
    if (!target?.url) return;
    let active = true;
    async function renderQr() {
      const [svg, png] = await Promise.all([
        generateQrSvgString(target!.url),
        generateQrPngDataUrl(target!.url, 768),
      ]);
      if (active) {
        setSvgMarkup(svg);
        setPngDataUrl(png);
      }
    }
    void renderQr();
    return () => {
      active = false;
    };
  }, [target]);

  async function handleCopy() {
    if (!target?.url) return;
    try {
      await navigator.clipboard.writeText(target.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Abaikan bila clipboard diblokir browser
    }
  }

  async function handleDownloadPng() {
    if (!target) return;
    setDownloading("png");
    try {
      const dataUrl = await generateQrPngDataUrl(target.url, 960);
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `qr-feedback-${target.fileSlug}.png`;
      a.click();
    } finally {
      setDownloading(null);
    }
  }

  function handleDownloadSvg() {
    if (!target || !svgMarkup) return;
    setDownloading("svg");
    try {
      const blob = new Blob([svgMarkup], {
        type: "image/svg+xml;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `qr-feedback-${target.fileSlug}.svg`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(null);
    }
  }

  function handlePrintPoster() {
    if (!target || !svgMarkup) return;
    const printWindow = window.open("", "_blank", "width=640,height=840");
    if (!printWindow) {
      window.print();
      return;
    }
    const safeHeading = target.heading.replace(/[<>&"]/g, "");
    const safeSub = target.subtitle.replace(/[<>&"]/g, "");
    const safeUrl = target.url.replace(/[<>&"]/g, "");
    const markUrl = `${window.location.origin}${BRAND_LOGO_MARK_SRC}`;

    printWindow.document.write(`<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>QR Ulasan · ${safeHeading}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: system-ui, -apple-system, sans-serif;
      background: #FFFDF7;
      color: #471A15;
      display: flex;
      min-height: 100vh;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .card {
      width: 100%;
      max-width: 440px;
      border: 3px solid #962221;
      border-radius: 20px;
      padding: 32px 28px;
      text-align: center;
      background: #FFFDF7;
    }
    .logo { width: 64px; height: 64px; margin: 0 auto 10px; display: block; object-fit: contain; }
    .brand { font-size: 13px; letter-spacing: 0.14em; font-weight: 700; color: #962221; text-transform: uppercase; }
    h1 { margin-top: 8px; font-size: 24px; line-height: 1.25; }
    .sub { margin-top: 6px; font-size: 14px; color: #6E564F; }
    .qr { width: 260px; height: 260px; margin: 22px auto; padding: 12px; border: 1px solid rgba(71,26,21,0.18); border-radius: 14px; background: #FFFDF7; }
    .qr svg { width: 100%; height: 100%; display: block; }
    .event { font-size: 16px; font-weight: 700; }
    .meta { margin-top: 4px; font-size: 13px; color: #6E564F; }
    .url { margin-top: 14px; font-size: 11px; color: #6E564F; word-break: break-all; }
    @media print {
      body { padding: 0; }
      .card { border-width: 2px; }
    }
  </style>
</head>
<body>
  <div class="card">
    <img src="${markUrl}" alt="Logo AK Bakery" class="logo" />
    <p class="brand">AK Bakery · Adis Kirani Bakery</p>
    <h1>Scan untuk Beri Ulasan</h1>
    <p class="sub">Masukan Anda sangat berarti untuk kualitas roti &amp; layanan kami</p>
    <div class="qr">${svgMarkup}</div>
    <p class="event">${safeHeading}</p>
    <p class="meta">${safeSub}</p>
    <p class="url">${safeUrl}</p>
  </div>
  <script>window.onload = function () { window.focus(); window.print(); };</script>
</body>
</html>`);
    printWindow.document.close();
  }

  return (
    <FormModalDialog
      open={Boolean(target)}
      title={target?.badgeLabel ? `Kartu QR · ${target.badgeLabel}` : "Kartu QR Feedback"}
      subtitle="Dibuat 100% lokal di perangkat Anda tanpa pihak ke-3. Siap ditampilkan, diunduh, atau dicetak."
      onClose={onClose}
    >
      {target && (
        <div className="space-y-4">
          <div className="mx-auto max-w-sm rounded-panel border-2 border-primary bg-surface-card p-5 text-center">
            <div className="mb-2 flex justify-center">
              <BrandMark size="md" />
            </div>
            <p className="type-meta font-bold uppercase tracking-widest text-primary">
              AK Bakery
            </p>
            <h3 className="mt-1 type-heading text-ink">
              Scan untuk Beri Ulasan
            </h3>
            <p className="mt-0.5 type-meta text-muted">
              Arahkan kamera HP ke kode QR di bawah ini
            </p>

            <div className="mx-auto my-4 flex size-56 items-center justify-center rounded-panel border border-ink/15 bg-surface-card p-3">
              {pngDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={pngDataUrl}
                  alt={`Kode QR formulir ulasan untuk ${target.heading}`}
                  className="size-full object-contain"
                />
              ) : (
                <span className="type-meta text-muted">Menyiapkan QR…</span>
              )}
            </div>

            <p className="type-secondary font-bold text-ink">{target.heading}</p>
            <p className="mt-0.5 type-meta text-muted">{target.subtitle}</p>
          </div>

          <div className="flex items-center gap-2 rounded-control border border-ink/20 bg-surface-subtle px-3 py-2">
            <code className="min-w-0 flex-1 truncate type-meta text-ink">
              {target.url}
            </code>
            <button
              type="button"
              onClick={handleCopy}
              className="hit-target inline-flex shrink-0 items-center gap-1.5 rounded-control border border-ink/35 bg-surface-card px-3 type-meta font-bold text-ink hover:bg-surface"
            >
              {copied ? (
                <>
                  <Check aria-hidden="true" className="size-3.5 text-success" />
                  Tersalin
                </>
              ) : (
                <>
                  <Copy aria-hidden="true" className="size-3.5" />
                  Salin Link
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ink/12 pt-4">
            <a
              href={target.url}
              target="_blank"
              rel="noopener noreferrer"
              className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/40 bg-surface-card px-3.5 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              <ExternalLink aria-hidden="true" className="size-4" />
              Buka Form
            </a>
            <button
              type="button"
              disabled={!svgMarkup || downloading !== null}
              onClick={handleDownloadSvg}
              className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/40 bg-surface-card px-3.5 type-secondary font-bold text-ink hover:bg-surface-subtle disabled:opacity-50"
            >
              <Download aria-hidden="true" className="size-4" />
              SVG
            </button>
            <button
              type="button"
              disabled={!target.url || downloading !== null}
              onClick={handleDownloadPng}
              className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/40 bg-surface-card px-3.5 type-secondary font-bold text-ink hover:bg-surface-subtle disabled:opacity-50"
            >
              <Download aria-hidden="true" className="size-4" />
              PNG
            </button>
            <button
              type="button"
              disabled={!svgMarkup}
              onClick={handlePrintPoster}
              className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover disabled:opacity-50"
            >
              <Printer aria-hidden="true" className="size-4" />
              Cetak Kartu QR
            </button>
          </div>
        </div>
      )}
    </FormModalDialog>
  );
}
