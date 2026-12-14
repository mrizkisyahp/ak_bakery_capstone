"use client";

import { useEffect, useState } from "react";
import { BrandFullLogo } from "@/components/ui/brand-logo";
import { cn } from "@/lib/cn";

const SESSION_KEY = "ak_bakery_splash_seen_v1";

type SplashPhase = "idle" | "active" | "fading" | "gone";

/**
 * Splash screen pembuka sesi dengan logo resmi AK Bakery dan progressive loading bar.
 * - Hanya tampil 1x per sesi browser agar tidak mengganggu reload/navigasi berulang.
 * - Tidak merusak SSR/SEO (halaman utama tetap ter-render penuh di bawahnya).
 * - Otomatis dilewati bila pengguna mengaktifkan prefers-reduced-motion.
 */
export function SplashScreen() {
  const [phase, setPhase] = useState<SplashPhase>("idle");
  const [progress, setProgress] = useState(14);
  const [caption, setCaption] = useState("Menyiapkan sajian AK Bakery…");

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let alreadySeen = false;
    try {
      alreadySeen = window.sessionStorage.getItem(SESSION_KEY) === "1";
    } catch {
      alreadySeen = false;
    }

    const timers: number[] = [];

    const rafId = window.requestAnimationFrame(() => {
      if (prefersReduced || alreadySeen) {
        setPhase("gone");
        return;
      }

      try {
        window.sessionStorage.setItem(SESSION_KEY, "1");
      } catch {
        // Abaikan bila mode privasi memblokir sessionStorage
      }

      setPhase("active");
      setProgress(24);

      timers.push(
        window.setTimeout(() => {
          setProgress(58);
          setCaption("Menghangatkan katalog roti & snack box…");
        }, 220),
      );
      timers.push(
        window.setTimeout(() => {
          setProgress(88);
          setCaption("Hampir siap…");
        }, 560),
      );
      timers.push(
        window.setTimeout(() => {
          setProgress(100);
        }, 820),
      );
      timers.push(
        window.setTimeout(() => {
          setPhase("fading");
        }, 980),
      );
      timers.push(
        window.setTimeout(() => {
          setPhase("gone");
        }, 1280),
      );
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      for (const t of timers) {
        window.clearTimeout(t);
      }
    };
  }, []);

  if (phase === "gone" || phase === "idle") return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Memuat AK Bakery"
      className={cn(
        "fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-surface px-6 transition-opacity duration-300",
        phase === "fading" ? "pointer-events-none opacity-0" : "opacity-100",
      )}
    >
      <div
        aria-hidden="true"
        style={{ backgroundImage: "url('/images/mascots/bakery-pattern.webp')" }}
        className="pointer-events-none absolute inset-0 bg-[length:380px_auto] bg-repeat opacity-[0.05] mix-blend-multiply"
      />
      <div className="splash-brand-enter relative z-10 flex w-full max-w-xs flex-col items-center text-center">
        <BrandFullLogo
          width={210}
          height={186}
          priority
          className="w-44 md:w-52"
        />

        {/* Progressive Loading Bar di bawah logo */}
        <div className="mt-7 w-full max-w-[230px]">
          <div
            role="progressbar"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Progres pemuatan halaman"
            className="h-1.5 w-full overflow-hidden rounded-full bg-ink/12"
          >
            <div
              style={{ width: `${progress}%` }}
              className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
            />
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 type-meta text-muted">
            <span className="truncate">{caption}</span>
            <span className="shrink-0 font-bold tabular-nums text-primary">
              {progress}%
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
