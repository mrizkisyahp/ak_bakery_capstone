"use client";

import Image, { type ImageProps } from "next/image";
import { useState } from "react";
import { BRAND_LOGO_MARK_SRC } from "@/components/ui/brand-logo";
import { cn } from "@/lib/cn";

type SafeImageProps = Omit<ImageProps, "src"> & {
  src: string | null | undefined;
};

/**
 * Komponen gambar aman dengan placeholder logo AK Bakery grayscale saat gambar kosong/gagal muat,
 * skeleton shimmer saat memuat, dan transisi "Reveal with Mask" (clip-path + opacity settle).
 * Gambar `priority` (LCP hero) tampil langsung tanpa menahan paint awal.
 */
export function SafeImage({
  src,
  alt,
  className,
  onLoad,
  onError,
  priority,
  fill,
  ...imageProps
}: SafeImageProps) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const hasValidSrc = Boolean(src) && failedSrc !== src;

  if (!hasValidSrc || !src) {
    const isDecorative = alt === "";
    return (
      <div
        role={isDecorative ? undefined : "img"}
        aria-label={isDecorative ? undefined : alt}
        aria-hidden={isDecorative ? true : undefined}
        className={cn(
          "grid place-items-center bg-surface-subtle p-3",
          fill && "absolute inset-0",
          className,
        )}
      >
        <Image
          src={BRAND_LOGO_MARK_SRC}
          alt=""
          aria-hidden="true"
          width={96}
          height={96}
          className="h-auto max-h-[58%] w-16 max-w-[58%] select-none object-contain grayscale opacity-35 mix-blend-multiply"
        />
      </div>
    );
  }

  const isDataUrl = src.startsWith("data:");
  const isLoaded = Boolean(priority) || isDataUrl || loadedSrc === src;

  return (
    <>
      {fill && !isLoaded && (
        <span
          aria-hidden="true"
          className="skeleton-shimmer pointer-events-none absolute inset-0"
        />
      )}
      <Image
        src={src}
        alt={alt}
        priority={priority}
        loading={priority ? "eager" : undefined}
        fetchPriority={priority ? "high" : undefined}
        decoding={priority ? "sync" : "async"}
        fill={fill}
        onLoad={(event) => {
          setLoadedSrc(src);
          onLoad?.(event);
        }}
        onError={(event) => {
          setFailedSrc(src);
          onError?.(event);
        }}
        className={cn(
          className,
          !priority && !isDataUrl && (isLoaded ? "image-mask-reveal" : "opacity-0"),
        )}
        {...imageProps}
      />
    </>
  );
}
