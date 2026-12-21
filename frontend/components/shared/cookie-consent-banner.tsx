"use client";

import { ChevronDown, Cookie, ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { SmoothExpand } from "@/components/ui/smooth-expand";
import { cn } from "@/lib/cn";
import {
  COOKIE_CONSENT_EVENT,
  readCookieConsent,
  requestOpenCookiePreferences,
  saveCookieConsent,
  type CookieConsentLevel,
} from "@/lib/cookie-consent";

const SCROLL_TRIGGER_PX = 220;
const IDLE_FALLBACK_MS = 6_000;

/**
 * Cookie Notice non-blocking berbasis UX ramah pengguna:
 * - Tidak langsung memblokir Hero/Splash Screen di detik 0.
 * - Muncul halus setelah pengguna mulai scroll (>= 220px) atau setelah jeda 6 detik
 *   bila belum pernah memilih.
 * - Posisi kiri bawah di desktop (tidak menabrak launcher AKIRA di kanan bawah).
 * - Menyediakan pilihan setara (Hanya Esensial vs Setuju Semua) tanpa dark pattern.
 */
export function CookieConsentBanner() {
  const [visible, setVisible] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [savedLevel, setSavedLevel] = useState<CookieConsentLevel | null>(null);

  useEffect(() => {
    const existing = readCookieConsent();

    function handleOpenPreferences() {
      const latest = readCookieConsent();
      setSavedLevel(latest?.level ?? null);
      setShowDetails(true);
      setVisible(true);
    }

    window.addEventListener(COOKIE_CONSENT_EVENT, handleOpenPreferences);

    if (existing) {
      return () => {
        window.removeEventListener(COOKIE_CONSENT_EVENT, handleOpenPreferences);
      };
    }

    let triggered = false;
    function revealOnce() {
      if (triggered) return;
      triggered = true;
      setVisible(true);
      window.removeEventListener("scroll", handleScroll);
      window.clearTimeout(fallbackTimer);
    }

    function handleScroll() {
      if (window.scrollY >= SCROLL_TRIGGER_PX) {
        revealOnce();
      }
    }

    window.addEventListener("scroll", handleScroll, { passive: true });
    const fallbackTimer = window.setTimeout(revealOnce, IDLE_FALLBACK_MS);

    return () => {
      window.removeEventListener(COOKIE_CONSENT_EVENT, handleOpenPreferences);
      window.removeEventListener("scroll", handleScroll);
      window.clearTimeout(fallbackTimer);
    };
  }, []);

  function handleSelect(level: CookieConsentLevel) {
    const saved = saveCookieConsent(level);
    setSavedLevel(saved.level);
    setVisible(false);
    setShowDetails(false);
  }

  if (!visible) return null;

  return (
    <aside
      role="region"
      aria-label="Pemberitahuan cookie dan privasi"
      className={cn(
        "content-arrive fixed z-40 rounded-panel border border-ink/15 bg-surface-card/98 p-4 text-ink shadow-[0_14px_36px_rgb(31_28_24/0.2)] backdrop-blur-sm",
        "inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] md:inset-x-auto md:bottom-6 md:left-6 md:w-[25rem]",
      )}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-control bg-surface-warm text-primary"
          >
            <Cookie className="size-4" />
          </span>
          <div>
            <h2 className="type-label text-ink">Privasi &amp; Cookie</h2>
            {savedLevel && (
              <p className="text-[11px] font-bold text-secondary">
                Pilihan aktif:{" "}
                {savedLevel === "all" ? "Semua cookie" : "Hanya esensial"}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleSelect(savedLevel ?? "essential")}
          aria-label="Tutup dan gunakan hanya cookie esensial"
          className="grid size-8 shrink-0 place-items-center rounded-control text-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>

      <p className="mt-2.5 type-meta leading-relaxed text-muted">
        Kami memakai cookie esensial untuk menjaga riwayat chat AKIRA dan fungsi
        dasar situs, tanpa cookie iklan pihak ketiga. Baca selengkapnya di{" "}
        <Link
          href="/kebijakan-privasi"
          onClick={() => setVisible(false)}
          className="font-bold text-primary underline underline-offset-4 hover:text-primary-hover"
        >
          Kebijakan Privasi
        </Link>
        .
      </p>

      {/* Rincian lipat opsional untuk transparansi */}
      <div className="mt-2.5">
        <button
          type="button"
          aria-expanded={showDetails}
          onClick={() => setShowDetails((prev) => !prev)}
          className="inline-flex items-center gap-1 type-meta font-bold text-secondary transition-colors duration-150 hover:text-ink"
        >
          <ShieldCheck aria-hidden="true" className="size-3.5" />
          <span>{showDetails ? "Sembunyikan rincian" : "Lihat rincian cookie"}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-3.5 transition-transform duration-150",
              showDetails && "rotate-180",
            )}
          />
        </button>

        <SmoothExpand open={showDetails}>
          <ul className="mt-2 space-y-2 rounded-control border border-ink/10 bg-surface-subtle/75 p-2.5 text-xs text-ink">
            <li>
              <p className="font-bold text-ink">
                1. Cookie Esensial (Selalu Aktif)
              </p>
              <p className="text-muted">
                Menjaga sesi obrolan asisten AI AKIRA (<code>ak_chat_session</code>)
                agar tidak hilang saat refresh serta menyimpan pilihan cookie Anda.
              </p>
            </li>
            <li>
              <p className="font-bold text-ink">
                2. Konten Eksternal &amp; Preferensi (Opsional)
              </p>
              <p className="text-muted">
                Mendukung interaksi peta Google Maps lokasi AK Kitchen dan
                kenyamanan navigasi situs.
              </p>
            </li>
          </ul>
        </SmoothExpand>
      </div>

      {/* Pilihan setara tanpa dark pattern */}
      <div className="mt-3.5 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => handleSelect("essential")}
          className="hit-target rounded-control border border-ink/30 bg-surface-card px-3 type-meta font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
        >
          Hanya Esensial
        </button>
        <button
          type="button"
          onClick={() => handleSelect("all")}
          className="hit-target rounded-control bg-primary px-3 type-meta font-bold text-cream transition-colors duration-150 hover:bg-primary-hover"
        >
          Setuju Semua
        </button>
      </div>
    </aside>
  );
}

interface CookiePreferencesTriggerProps {
  className?: string;
  label?: string;
}

/**
 * Tombol pembuka kembali panel preferensi cookie (dipakai di Footer & halaman Kebijakan Privasi).
 */
export function CookiePreferencesTrigger({
  className,
  label = "Preferensi Cookie",
}: CookiePreferencesTriggerProps) {
  return (
    <button
      type="button"
      onClick={requestOpenCookiePreferences}
      className={className}
    >
      {label}
    </button>
  );
}
