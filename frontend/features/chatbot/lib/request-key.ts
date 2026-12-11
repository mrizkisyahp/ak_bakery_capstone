/**
 * Menghasilkan kunci idempotensi yang memenuhi pola backend:
 * `^[A-Za-z0-9._:-]{16,128}$` (UUID v4 36 karakter atau fallback >= 24 karakter).
 */
export function createRequestKey(): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return globalThis.crypto.randomUUID();
  }
  const ts = Date.now().toString(36);
  const randA = Math.random().toString(36).slice(2, 12);
  const randB = Math.random().toString(36).slice(2, 12);
  return `req-${ts}-${randA}-${randB}`;
}
