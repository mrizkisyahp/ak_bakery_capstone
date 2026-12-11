const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,32}$/;
const PHONE_ID_REGEX = /^(\+62|62|0)[0-9\s-]{8,15}$/;

export function validateRequiredText(
  value: string,
  fieldLabel: string,
  minLength = 2,
  maxLength = 160,
): string | null {
  const trimmed = value.trim();
  if (!trimmed) return `${fieldLabel} wajib diisi.`;
  if (trimmed.length < minLength) {
    return `${fieldLabel} minimal ${minLength} karakter.`;
  }
  if (trimmed.length > maxLength) {
    return `${fieldLabel} maksimal ${maxLength} karakter.`;
  }
  return null;
}

export function validateDuplicate(
  value: string,
  existingValues: string[],
  fieldLabel: string,
): string | null {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;
  const exists = existingValues.some(
    (item) => item.trim().toLowerCase() === normalized,
  );
  return exists ? `${fieldLabel} "${value.trim()}" sudah terdaftar.` : null;
}

export function validateNonNegativeInt(
  raw: string,
  fieldLabel: string,
): { value: number | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null, error: `${fieldLabel} wajib diisi.` };
  if (!/^\d+$/.test(trimmed)) {
    return { value: null, error: `${fieldLabel} harus berupa angka bulat.` };
  }
  const num = Number.parseInt(trimmed, 10);
  if (num < 0) {
    return { value: null, error: `${fieldLabel} tidak boleh negatif.` };
  }
  return { value: num, error: null };
}

export function validatePositiveInt(
  raw: string,
  fieldLabel: string,
  max?: number,
): { value: number | null; error: string | null } {
  const res = validateNonNegativeInt(raw, fieldLabel);
  if (res.error || res.value === null) return res;
  if (res.value <= 0) {
    return { value: null, error: `${fieldLabel} harus lebih dari 0.` };
  }
  if (max !== undefined && res.value > max) {
    return { value: null, error: `${fieldLabel} maksimal ${max}.` };
  }
  return res;
}

export function validateEmail(
  value: string,
  existingEmails: string[] = [],
): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Email wajib diisi.";
  if (!EMAIL_REGEX.test(trimmed)) {
    return "Format email tidak valid (contoh: nama@akbakery.id).";
  }
  return validateDuplicate(trimmed, existingEmails, "Email");
}

export function validateUsername(
  value: string,
  existingUsernames: string[] = [],
): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Username wajib diisi.";
  if (!USERNAME_REGEX.test(trimmed)) {
    return "Username hanya boleh berisi huruf, angka, titik, underscore, atau strip (3–32 karakter).";
  }
  return validateDuplicate(trimmed, existingUsernames, "Username");
}

export function validateIndonesianPhone(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Nomor telepon wajib diisi.";
  if (!PHONE_ID_REGEX.test(trimmed)) {
    return "Format nomor telepon tidak valid (contoh: 0812-3456-7890).";
  }
  return null;
}

export function validateDateRange(
  startDate: string,
  endDate: string,
): string | null {
  if (!startDate || !endDate) return "Tanggal mulai dan selesai wajib diisi.";
  if (endDate < startDate) {
    return "Tanggal selesai tidak boleh lebih awal dari tanggal mulai.";
  }
  return null;
}
