export type CookieConsentLevel = "essential" | "all";

export interface CookieConsentRecord {
  level: CookieConsentLevel;
  updatedAt: string;
  version: number;
}

export const COOKIE_CONSENT_STORAGE_KEY = "ak_bakery_cookie_consent_v1";
export const COOKIE_CONSENT_EVENT = "ak-open-cookie-preferences";
const CURRENT_CONSENT_VERSION = 1;

export function readCookieConsent(): CookieConsentRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      ((parsed as CookieConsentRecord).level === "all" ||
        (parsed as CookieConsentRecord).level === "essential") &&
      typeof (parsed as CookieConsentRecord).updatedAt === "string"
    ) {
      return parsed as CookieConsentRecord;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCookieConsent(
  level: CookieConsentLevel,
): CookieConsentRecord {
  const record: CookieConsentRecord = {
    level,
    updatedAt: new Date().toISOString(),
    version: CURRENT_CONSENT_VERSION,
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        COOKIE_CONSENT_STORAGE_KEY,
        JSON.stringify(record),
      );
    } catch {
      // Abaikan jika browser memblokir localStorage
    }
  }
  return record;
}

export function requestOpenCookiePreferences(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_EVENT));
}
