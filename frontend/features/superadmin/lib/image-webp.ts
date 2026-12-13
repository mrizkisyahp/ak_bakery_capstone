export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const ACCEPTED_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

const MAX_DIMENSION_PX = 1600;
const WEBP_QUALITY = 0.82;

export interface WebpConversionResult {
  dataUrl: string;
  blob: Blob;
  originalBytes: number;
  outputBytes: number;
  width: number;
  height: number;
  convertedToWebp: boolean;
}

export function dataUrlToFile(dataUrl: string, baseName = "upload"): File {
  const [header, base64Body] = dataUrl.split(",");
  const mimeMatch = /data:([^;]+);base64/i.exec(header ?? "");
  const mimeType = mimeMatch?.[1] ?? "image/webp";
  const ext =
    mimeType === "image/png"
      ? "png"
      : mimeType === "image/jpeg"
        ? "jpg"
        : "webp";
  const binary = atob(base64Body ?? "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], `${baseName}.${ext}`, { type: mimeType });
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2).replace(".", ",")} MB`;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Gagal membaca hasil konversi gambar."));
      }
    };
    reader.onerror = () =>
      reject(new Error("Gagal membaca hasil konversi gambar."));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("File gambar tidak dapat dibaca."));
    };
    img.src = objectUrl;
  });
}

/**
 * Mengonversi gambar PNG/JPG/WebP ke format WebP terkompresi di sisi browser
 * menggunakan Canvas API (tanpa library eksternal) serta membatasi dimensi
 * maksimum 1600px agar ringan dimuat di Landing Page & panel internal.
 */
export async function convertImageFileToWebp(
  file: File,
): Promise<WebpConversionResult> {
  const img = await loadImageElement(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;

  const scale = Math.min(1, MAX_DIMENSION_PX / Math.max(srcWidth, srcHeight));
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    const fallbackUrl = await blobToDataUrl(file);
    return {
      dataUrl: fallbackUrl,
      blob: file,
      originalBytes: file.size,
      outputBytes: file.size,
      width: srcWidth,
      height: srcHeight,
      convertedToWebp: false,
    };
  }

  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const webpBlob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/webp", WEBP_QUALITY);
  });

  // Fallback jika browser tidak mendukung encoding WebP atau hasil WebP lebih besar dari file WebP asli
  if (
    !webpBlob ||
    webpBlob.type !== "image/webp" ||
    (file.type === "image/webp" && scale === 1 && webpBlob.size >= file.size)
  ) {
    const fallbackUrl = await blobToDataUrl(file);
    return {
      dataUrl: fallbackUrl,
      blob: file,
      originalBytes: file.size,
      outputBytes: file.size,
      width: srcWidth,
      height: srcHeight,
      convertedToWebp: file.type === "image/webp",
    };
  }

  const dataUrl = await blobToDataUrl(webpBlob);
  return {
    dataUrl,
    blob: webpBlob,
    originalBytes: file.size,
    outputBytes: webpBlob.size,
    width: targetWidth,
    height: targetHeight,
    convertedToWebp: true,
  };
}
