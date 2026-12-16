import { apiClient, unwrapData } from "@/lib/api-client";
import { dataUrlToFile } from "./image-webp";

export type StandaloneMediaFolder = "events" | "hero";

function toMultipartFile(
  input: File | Blob | string,
  baseName: string,
): File {
  if (typeof input === "string") {
    return dataUrlToFile(input, baseName);
  }
  if (input instanceof File) {
    return input;
  }
  const ext =
    input.type === "image/png"
      ? "png"
      : input.type === "image/jpeg"
        ? "jpg"
        : "webp";
  return new File([input], `${baseName}.${ext}`, {
    type: input.type || "image/webp",
  });
}

/**
 * Mengunggah gambar standalone (Poster Hero atau Foto Event) ke Cloudinary
 * melalui POST /api/v1/media/upload (multipart/form-data: image + folder).
 * Privat: hanya dipanggil lewat `resolveStandaloneImageUrl` saat form benar-benar disubmit.
 */
async function uploadStandaloneCmsMedia(
  input: File | Blob | string,
  folder: StandaloneMediaFolder,
): Promise<string> {
  const formData = new FormData();
  formData.append("image", toMultipartFile(input, `ak-${folder}`));
  formData.append("folder", folder);

  const { data } = await apiClient.post<{
    media?: { url: string; public_id?: string };
  }>("/media/upload", formData, {
    timeout: 30_000,
  });

  const unwrapped = unwrapData<{ media?: { url: string } }>(data);
  if (!unwrapped.media?.url) {
    throw new Error("URL gambar tidak dikembalikan oleh server.");
  }
  return unwrapped.media.url;
}

/**
 * Jika nilai imageUrl masih berupa data URL (data:image/...), unggah dulu ke
 * Cloudinary sebelum disimpan ke backend. Jika sudah URL HTTPS/path lokal, kembalikan langsung.
 */
export async function resolveStandaloneImageUrl(
  imageUrl: string | null | undefined,
  folder: StandaloneMediaFolder,
): Promise<string | null> {
  if (!imageUrl) return null;
  if (!imageUrl.startsWith("data:image/")) return imageUrl;
  return uploadStandaloneCmsMedia(imageUrl, folder);
}

/**
 * Mengunggah foto utama Produk ke Cloudinary melalui POST /api/v1/products/{id}/images.
 */
export async function uploadProductPrimaryImage(
  productId: string,
  input: File | Blob | string,
): Promise<string | null> {
  const formData = new FormData();
  formData.append("image", toMultipartFile(input, `product-${productId}`));
  formData.append("is_primary", "true");

  const { data } = await apiClient.post<{
    image?: { url: string };
  }>(`/products/${encodeURIComponent(productId)}/images`, formData, {
    timeout: 30_000,
  });

  return unwrapData<{ image?: { url: string } }>(data).image?.url ?? null;
}

/**
 * Mengunggah foto utama Paket Snack Box ke Cloudinary melalui POST /api/v1/snackboxes/{id}/images.
 */
export async function uploadSnackBoxPrimaryImage(
  snackBoxId: string,
  input: File | Blob | string,
): Promise<string | null> {
  const formData = new FormData();
  formData.append("image", toMultipartFile(input, `snackbox-${snackBoxId}`));
  formData.append("is_primary", "true");

  const { data } = await apiClient.post<{
    image?: { url: string };
  }>(`/snackboxes/${encodeURIComponent(snackBoxId)}/images`, formData, {
    timeout: 30_000,
  });

  return unwrapData<{ image?: { url: string } }>(data).image?.url ?? null;
}
