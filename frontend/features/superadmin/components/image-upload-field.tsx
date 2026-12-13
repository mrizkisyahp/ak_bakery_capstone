"use client";

import { CheckCircle2, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { useId, useRef, useState, type ChangeEvent } from "react";
import { SafeImage } from "@/components/ui/safe-image";
import { env } from "@/lib/env";
import {
  ACCEPTED_IMAGE_MIME_TYPES,
  MAX_IMAGE_UPLOAD_BYTES,
  convertImageFileToWebp,
  formatFileSize,
} from "../lib/image-webp";
import {
  uploadStandaloneCmsMedia,
  type StandaloneMediaFolder,
} from "../lib/media-upload";

interface ImageUploadFieldProps {
  label: string;
  value: string | null;
  onChange: (nextUrl: string | null) => void;
  helperText?: string;
  /** Bila diisi ("events" | "hero") dan mode data adalah "api", langsung unggah ke Cloudinary via POST /media/upload. */
  uploadFolder?: StandaloneMediaFolder;
}

export function ImageUploadField({
  label,
  value,
  onChange,
  helperText = "Format PNG, JPG, atau WebP (maks. 5 MB) — otomatis dikonversi ke WebP.",
  uploadFolder,
}: ImageUploadFieldProps) {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<"idle" | "converting" | "uploading">(
    "idle",
  );
  const [optimizationNote, setOptimizationNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isBusy = phase !== "idle";

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    setOptimizationNote(null);

    if (
      !ACCEPTED_IMAGE_MIME_TYPES.includes(
        file.type as (typeof ACCEPTED_IMAGE_MIME_TYPES)[number],
      )
    ) {
      setError("Format gambar harus PNG, JPG, atau WebP.");
      event.target.value = "";
      return;
    }

    if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
      setError(
        `Ukuran gambar (${formatFileSize(file.size)}) melebihi batas maksimal 5 MB.`,
      );
      event.target.value = "";
      return;
    }

    setPhase("converting");
    try {
      const result = await convertImageFileToWebp(file);
      const sizeLabel = result.convertedToWebp
        ? `WebP · ${formatFileSize(result.originalBytes)} → ${formatFileSize(result.outputBytes)} · ${result.width}×${result.height}px`
        : `${formatFileSize(result.outputBytes)} · ${result.width}×${result.height}px`;

      if (env.dataSource === "api" && uploadFolder) {
        setPhase("uploading");
        const remoteUrl = await uploadStandaloneCmsMedia(
          result.blob,
          uploadFolder,
        );
        onChange(remoteUrl);
        setOptimizationNote(`Terunggah ke Cloudinary (${sizeLabel})`);
      } else {
        onChange(result.dataUrl);
        setOptimizationNote(`Siap (${sizeLabel})`);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal memproses atau mengunggah gambar. Coba pilih file lain.",
      );
      event.target.value = "";
    } finally {
      setPhase("idle");
    }
  }

  function handleRemove() {
    setError(null);
    setOptimizationNote(null);
    onChange(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  return (
    <div>
      <span className="block type-secondary font-bold text-ink">{label}</span>

      <div className="mt-1.5 flex flex-col gap-3 rounded-control border border-ink/20 bg-surface-subtle p-3 md:flex-row md:items-center">
        <div className="relative size-20 shrink-0 overflow-hidden rounded-control border border-ink/15 bg-surface-card">
          <SafeImage
            src={value}
            alt={label}
            fill
            sizes="80px"
            unoptimized={Boolean(value?.startsWith("data:"))}
            className="object-cover"
          />
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              id={inputId}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={isBusy}
              onChange={handleFileChange}
              className="sr-only"
            />
            <label
              htmlFor={inputId}
              aria-disabled={isBusy}
              className="hit-target inline-flex cursor-pointer items-center gap-1.5 rounded-control border border-ink/50 bg-surface-card px-3.5 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface"
            >
              {isBusy ? (
                <Loader2
                  aria-hidden="true"
                  className="size-4 animate-spin text-primary"
                />
              ) : (
                <ImagePlus aria-hidden="true" className="size-4 text-primary" />
              )}
              {phase === "uploading"
                ? "Mengunggah ke Cloudinary…"
                : phase === "converting"
                  ? "Mengonversi ke WebP…"
                  : value
                    ? "Ganti Foto"
                    : "Unggah Foto"}
            </label>

            {value && !isBusy && (
              <button
                type="button"
                onClick={handleRemove}
                className="hit-target inline-flex items-center gap-1 rounded-control border border-danger/40 bg-surface-card px-3 type-meta font-bold text-danger transition-colors duration-150 hover:bg-danger hover:text-cream"
              >
                <Trash2 aria-hidden="true" className="size-3.5" />
                Hapus Foto
              </button>
            )}
          </div>

          <p className="type-meta text-muted">{helperText}</p>
          {optimizationNote && (
            <p
              role="status"
              className="inline-flex items-center gap-1.5 type-meta font-bold text-success"
            >
              <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{optimizationNote}</span>
            </p>
          )}
          {error && (
            <p role="alert" className="type-meta font-bold text-danger">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
