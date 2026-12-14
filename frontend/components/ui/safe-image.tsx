"use client";

import { ImageOff } from "lucide-react";
import Image, { type ImageProps } from "next/image";
import { useState } from "react";
import { cn } from "@/lib/cn";

type SafeImageProps = Omit<ImageProps, "src"> & {
  src: string | null | undefined;
};

/**
 * Komponen gambar aman dengan placeholder fallback, skeleton shimmer saat memuat,
 * dan transisi "Reveal with Mask" (clip-path + opacity settle) begitu gambar selesai dimuat.
 * Gambar `priority` (LCP hero) tampil langsung tanpa menahan paint awal.
 */
export function SafeImage({
  src,
  alt,
  className,
  onLoad,
  priority,
  fill,
  ...imageProps
}: SafeImageProps) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);

  if (!src) {
    const isDecorative = alt === "";
    return (
      <div
        role={isDecorative ? undefined : "img"}
        aria-label={isDecorative ? undefined : alt}
        aria-hidden={isDecorative ? true : undefined}
        className={cn(
          "grid place-items-center bg-surface-subtle text-muted",
          fill && "absolute inset-0",
          className,
        )}
      >
        <ImageOff aria-hidden="true" className="size-8 max-h-1/2 max-w-1/2" />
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
        fetchPriority={priority ? "high" : undefined}
        decoding={priority ? "sync" : "async"}
        fill={fill}
        onLoad={(event) => {
          setLoadedSrc(src);
          onLoad?.(event);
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
