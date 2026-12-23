"use client";

import {
  ArrowLeft,
  ArrowRight,
  ImagePlus,
  Loader2,
  Star,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { SafeImage } from "@/components/ui/safe-image";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { useSuperadminStore } from "../context/superadmin-store";
import {
  ACCEPTED_IMAGE_MIME_TYPES,
  MAX_IMAGE_UPLOAD_BYTES,
  convertImageFileToWebp,
  formatFileSize,
} from "../lib/image-webp";
import type { ActionFeedback, EntityGalleryImage } from "../types";
import { FormModalDialog } from "./confirm-dialog";

interface EntityGalleryModalProps {
  open: boolean;
  entity: "products" | "snackboxes";
  entityId: string | null;
  entityName: string;
  onClose: () => void;
  onFeedback?: (fb: ActionFeedback) => void;
}

/**
 * Modal manajemen multi-foto galeri untuk Produk & Paket Snack Box:
 * unggah banyak foto (konversi WebP otomatis), pilih foto utama, ubah urutan, dan hapus.
 */
export function EntityGalleryModal({
  open,
  entity,
  entityId,
  entityName,
  onClose,
  onFeedback,
}: EntityGalleryModalProps) {
  const {
    loadEntityGallery,
    uploadEntityGalleryPhoto,
    updateEntityGalleryPhoto,
    removeEntityGalleryPhoto,
  } = useSuperadminStore();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<EntityGalleryImage[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const activeKey = open && entityId ? `${entity}:${entityId}` : null;
  const loading = Boolean(activeKey && loadedKey !== activeKey);

  const fetchGallery = useCallback(
    async (id: string) => {
      setLocalError(null);
      const list = await loadEntityGallery(entity, id);
      setImages(list);
      setLoadedKey(`${entity}:${id}`);
    },
    [entity, loadEntityGallery],
  );

  useEffect(() => {
    if (!open || !entityId) return;
    let active = true;
    const key = `${entity}:${entityId}`;
    void loadEntityGallery(entity, entityId).then((list) => {
      if (!active) return;
      setImages(list);
      setLoadedKey(key);
    });
    return () => {
      active = false;
    };
  }, [open, entity, entityId, loadEntityGallery]);

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !entityId) return;
    setLocalError(null);

    if (
      !ACCEPTED_IMAGE_MIME_TYPES.includes(
        file.type as (typeof ACCEPTED_IMAGE_MIME_TYPES)[number],
      )
    ) {
      setLocalError("Format gambar harus PNG, JPG, atau WebP.");
      event.target.value = "";
      return;
    }
    if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
      setLocalError(
        `Ukuran gambar (${formatFileSize(file.size)}) melebihi batas 5 MB.`,
      );
      event.target.value = "";
      return;
    }

    setUploading(true);
    try {
      const converted = await convertImageFileToWebp(file);
      const res = await uploadEntityGalleryPhoto(
        entity,
        entityId,
        converted.blob,
        converted.dataUrl,
        images.length === 0,
      );
      if (!res.ok) {
        setLocalError(res.message);
      } else {
        onFeedback?.(res);
        await fetchGallery(entityId);
      }
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Gagal mengunggah foto ke galeri.",
      );
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  }

  async function handleSetPrimary(imageId: string) {
    if (!entityId) return;
    setBusyId(imageId);
    setLocalError(null);
    const res = await updateEntityGalleryPhoto(entity, entityId, imageId, {
      isPrimary: true,
    });
    setBusyId(null);
    if (!res.ok) {
      setLocalError(res.message);
      return;
    }
    onFeedback?.(res);
    await fetchGallery(entityId);
  }

  async function handleMove(index: number, direction: -1 | 1) {
    if (!entityId) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= images.length) return;
    const current = images[index];
    setBusyId(current.id);
    setLocalError(null);
    const res = await updateEntityGalleryPhoto(entity, entityId, current.id, {
      position: targetIdx,
    });
    setBusyId(null);
    if (!res.ok) {
      setLocalError(res.message);
      return;
    }
    onFeedback?.(res);
    await fetchGallery(entityId);
  }

  async function handleDelete(imageId: string) {
    if (!entityId) return;
    setBusyId(imageId);
    setLocalError(null);
    const res = await removeEntityGalleryPhoto(entity, entityId, imageId);
    setBusyId(null);
    if (!res.ok) {
      setLocalError(res.message);
      return;
    }
    onFeedback?.(res);
    await fetchGallery(entityId);
  }

  return (
    <FormModalDialog
      open={open}
      title="Galeri Multi-Foto"
      subtitle={`${entityName} · Foto utama tampil di kartu katalog, foto lainnya sebagai galeri detail.`}
      maxWidthClass="w-[min(46rem,calc(100vw-2rem))]"
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-ink/15 bg-surface-subtle p-3.5">
          <div className="type-secondary text-ink">
            <strong>{images.length} foto</strong> tersimpan · Format JPG/PNG/WebP
            maks. 5 MB (otomatis dikonversi ke WebP).
          </div>
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void handleFileSelect(e)}
              className="sr-only"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-3.5 type-secondary font-bold text-cream hover:bg-primary-hover disabled:opacity-50"
            >
              {uploading ? (
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              ) : (
                <ImagePlus aria-hidden="true" className="size-4" />
              )}
              {uploading ? "Mengunggah…" : "Tambah Foto"}
            </button>
          </div>
        </div>

        {localError && (
          <p
            role="alert"
            className="rounded-control border border-danger/40 bg-danger/10 px-3 py-2 type-secondary font-bold text-danger"
          >
            {localError}
          </p>
        )}

        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="h-44 animate-pulse rounded-control bg-surface-subtle" />
            <div className="h-44 animate-pulse rounded-control bg-surface-subtle" />
            <div className="h-44 animate-pulse rounded-control bg-surface-subtle" />
          </div>
        ) : images.length === 0 ? (
          <div className="rounded-panel border border-dashed border-ink/25 bg-surface-subtle/50 p-8 text-center">
            <p className="type-secondary font-bold text-ink">
              Belum ada foto di galeri
            </p>
            <p className="mt-1 type-meta text-muted">
              Klik Tambah Foto untuk mengunggah foto pertama (otomatis menjadi
              foto utama).
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
            {images.map((img, idx) => {
              const isBusy = busyId === img.id;
              return (
                <div
                  key={img.id}
                  className={cn(
                    "overflow-hidden rounded-control border bg-surface-card",
                    img.isPrimary ? "border-primary ring-1 ring-primary" : "border-ink/15",
                  )}
                >
                  <div className="relative aspect-[4/3] bg-surface-subtle">
                    <SafeImage
                      src={img.url}
                      alt={`${entityName} foto #${idx + 1}`}
                      fill
                      sizes="240px"
                      unoptimized={img.url.startsWith("data:")}
                      className="object-cover"
                    />
                    <span className="absolute left-2 top-2 rounded-full bg-ink/75 px-2 py-0.5 text-[11px] font-bold tabular-nums text-cream">
                      #{idx + 1}
                    </span>
                    {img.isPrimary && (
                      <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-cream">
                        <Star aria-hidden="true" className="size-3 fill-cream" />
                        Utama
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-1 border-t border-ink/12 p-2">
                    <div className="flex items-center gap-1">
                      <Tooltip label="Geser lebih awal">
                        <button
                          type="button"
                          disabled={idx === 0 || isBusy}
                          onClick={() => void handleMove(idx, -1)}
                          aria-label={`Geser kiri foto #${idx + 1}`}
                          className="hit-target grid place-items-center rounded-control border border-ink/20 bg-surface-card text-ink hover:bg-surface-subtle disabled:opacity-35"
                        >
                          <ArrowLeft aria-hidden="true" className="size-3.5" />
                        </button>
                      </Tooltip>
                      <Tooltip label="Geser lebih akhir">
                        <button
                          type="button"
                          disabled={idx === images.length - 1 || isBusy}
                          onClick={() => void handleMove(idx, 1)}
                          aria-label={`Geser kanan foto #${idx + 1}`}
                          className="hit-target grid place-items-center rounded-control border border-ink/20 bg-surface-card text-ink hover:bg-surface-subtle disabled:opacity-35"
                        >
                          <ArrowRight aria-hidden="true" className="size-3.5" />
                        </button>
                      </Tooltip>
                    </div>

                    <div className="flex items-center gap-1">
                      {!img.isPrimary && (
                        <Tooltip label="Jadikan foto utama">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSetPrimary(img.id)}
                            className="hit-target inline-flex items-center gap-1 rounded-control border border-primary/40 bg-surface-card px-2.5 text-[11px] font-bold text-primary hover:bg-primary hover:text-cream disabled:opacity-45"
                          >
                            <Star aria-hidden="true" className="size-3" />
                            Utama
                          </button>
                        </Tooltip>
                      )}
                      <Tooltip label="Hapus foto ini">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(img.id)}
                          aria-label={`Hapus foto #${idx + 1}`}
                          className="hit-target grid place-items-center rounded-control border border-danger/35 bg-surface-card text-danger hover:bg-danger hover:text-cream disabled:opacity-45"
                        >
                          <Trash2 aria-hidden="true" className="size-3.5" />
                        </button>
                      </Tooltip>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex justify-end border-t border-ink/12 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
          >
            Tutup
          </button>
        </div>
      </div>
    </FormModalDialog>
  );
}
