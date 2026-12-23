"use client";

import { ChevronLeft, ChevronRight, Images, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SafeImage } from "@/components/ui/safe-image";
import { apiClient, unwrapData } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { env } from "@/lib/env";
import { formatRupiah } from "@/lib/format";
import type { Product } from "../types";

interface ProductGalleryThumbProps {
  product: Product;
  aspectClassName?: string;
}

/**
 * Thumbnail produk interaktif pada katalog publik.
 * Saat diklik, membuka pratinjau galeri multi-foto produk (mendukung perpindahan foto & fetch lazy dari backend di mode API).
 */
export function ProductGalleryThumb({
  product,
  aspectClassName = "aspect-square",
}: ProductGalleryThumbProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const initialImages =
    product.galleryImages && product.galleryImages.length > 0
      ? product.galleryImages
      : product.imageUrl
        ? [product.imageUrl]
        : [];

  const [open, setOpen] = useState(false);
  const [images, setImages] = useState<string[]>(initialImages);
  const [activeIndex, setActiveIndex] = useState(0);
  const [fetchedRemote, setFetchedRemote] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  async function handleOpen() {
    setActiveIndex(0);
    setOpen(true);

    if (env.dataSource === "api" && !fetchedRemote) {
      setFetchedRemote(true);
      try {
        const { data } = await apiClient.get<{
          product?: { images?: Array<{ url: string; position?: number }> };
          images?: Array<{ url: string; position?: number }>;
        }>(`/public/catalog/products/${encodeURIComponent(product.id)}`);
        const unwrapped = unwrapData<{
          product?: { images?: Array<{ url: string; position?: number }> };
          images?: Array<{ url: string; position?: number }>;
        }>(data);
        const rawList = unwrapped.product?.images ?? unwrapped.images ?? [];
        const urls = rawList
          .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
          .map((img) => img.url)
          .filter(Boolean);
        if (urls.length > 0) {
          setImages(urls);
        }
      } catch {
        // Pertahankan foto utama yang sudah ada bila detail gagal dimuat
      }
    }
  }

  const safeIndex = Math.min(activeIndex, Math.max(0, images.length - 1));
  const activeUrl = images[safeIndex] ?? product.imageUrl;
  const hasMultiple = images.length > 1;

  return (
    <>
      <button
        type="button"
        onClick={() => void handleOpen()}
        aria-label={`Lihat foto ${product.name}${hasMultiple ? ` (${images.length} foto)` : ""}`}
        className={cn(
          "group relative w-full overflow-hidden rounded-control bg-surface-subtle text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
          aspectClassName,
        )}
      >
        <SafeImage
          src={product.imageUrl}
          alt={product.name}
          width={256}
          height={256}
          sizes="120px"
          className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.04]"
        />
        {hasMultiple && (
          <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-ink/80 px-2 py-0.5 text-[10px] font-bold tabular-nums text-cream shadow-sm">
            <Images aria-hidden="true" className="size-3" />
            {images.length}
          </span>
        )}
      </button>

      {open && (
        <dialog
          ref={dialogRef}
          aria-label={`Galeri foto ${product.name}`}
          onCancel={(event) => {
            event.preventDefault();
            setOpen(false);
          }}
          onClick={(event) => {
            if (event.target === dialogRef.current) setOpen(false);
          }}
          className="dialog-stage m-auto max-h-[90dvh] w-[min(34rem,calc(100vw-2rem))] overflow-y-auto rounded-panel border border-ink/20 bg-surface-card p-0 text-ink shadow-2xl"
        >
          <div>
            <div className="flex items-center justify-between gap-3 border-b border-ink/12 px-4 py-3">
              <div className="min-w-0">
                <h3 className="truncate type-heading text-ink">
                  {product.name}
                </h3>
                <p className="type-meta font-bold text-primary">
                  {formatRupiah(product.price)}
                  {hasMultiple
                    ? ` · Foto ${safeIndex + 1} dari ${images.length}`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Tutup galeri produk"
                className="hit-target grid shrink-0 place-items-center rounded-control text-muted hover:bg-surface-subtle hover:text-ink"
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-control bg-surface-subtle">
                <SafeImage
                  src={activeUrl}
                  alt={`${product.name} foto ${safeIndex + 1}`}
                  fill
                  sizes="(max-width: 640px) 95vw, 520px"
                  className="object-cover"
                />
                {hasMultiple && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveIndex((prev) =>
                          prev === 0 ? images.length - 1 : prev - 1,
                        )
                      }
                      aria-label="Foto sebelumnya"
                      className="hit-target absolute left-2 top-1/2 grid -translate-y-1/2 place-items-center rounded-full bg-surface-card/90 text-ink shadow hover:bg-surface-card"
                    >
                      <ChevronLeft aria-hidden="true" className="size-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveIndex((prev) => (prev + 1) % images.length)
                      }
                      aria-label="Foto berikutnya"
                      className="hit-target absolute right-2 top-1/2 grid -translate-y-1/2 place-items-center rounded-full bg-surface-card/90 text-ink shadow hover:bg-surface-card"
                    >
                      <ChevronRight aria-hidden="true" className="size-5" />
                    </button>
                  </>
                )}
              </div>

              {hasMultiple && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {images.map((url, idx) => (
                    <button
                      key={`${url}-${idx}`}
                      type="button"
                      onClick={() => setActiveIndex(idx)}
                      aria-label={`Pilih foto ${idx + 1}`}
                      className={cn(
                        "relative size-16 shrink-0 overflow-hidden rounded-control border-2 transition-opacity",
                        idx === safeIndex
                          ? "border-primary opacity-100"
                          : "border-transparent opacity-65 hover:opacity-100",
                      )}
                    >
                      <SafeImage
                        src={url}
                        alt={`${product.name} thumbnail ${idx + 1}`}
                        fill
                        sizes="64px"
                        className="object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}

              {product.composition && (
                <p className="type-meta font-bold text-secondary">
                  Komposisi: {product.composition}
                </p>
              )}
              {product.description && (
                <p className="type-secondary text-muted">
                  {product.description}
                </p>
              )}
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
