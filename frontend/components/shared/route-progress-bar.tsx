"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";

/**
 * Indikator navigasi tipis (2.5px) di puncak viewport yang memberi umpan balik
 * instan saat berpindah rute atau mengganti filter URL.
 */
export function RouteProgressBar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams.toString()}`;

  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const trickleRef = useRef<number | null>(null);
  const finishRef = useRef<number | null>(null);
  const lastRouteRef = useRef(routeKey);

  // Selesaikan progress saat routeKey benar-benar berubah
  useEffect(() => {
    if (lastRouteRef.current === routeKey) return;
    lastRouteRef.current = routeKey;

    if (trickleRef.current !== null) {
      window.clearInterval(trickleRef.current);
      trickleRef.current = null;
    }

    const rafId = window.requestAnimationFrame(() => {
      setProgress(100);
      finishRef.current = window.setTimeout(() => {
        setVisible(false);
        setProgress(0);
      }, 220);
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      if (finishRef.current !== null) {
        window.clearTimeout(finishRef.current);
        finishRef.current = null;
      }
    };
  }, [routeKey]);

  // Deteksi klik pada tautan internal untuk memulai bar secara instan
  useEffect(() => {
    function handleClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const rawHref = anchor.getAttribute("href");
      if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:")) {
        return;
      }

      let nextUrl: URL;
      try {
        nextUrl = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }

      if (nextUrl.origin !== window.location.origin) return;
      const currentFull = `${window.location.pathname}${window.location.search}`;
      const nextFull = `${nextUrl.pathname}${nextUrl.search}`;
      if (currentFull === nextFull) return;

      if (finishRef.current !== null) {
        window.clearTimeout(finishRef.current);
        finishRef.current = null;
      }
      if (trickleRef.current !== null) {
        window.clearInterval(trickleRef.current);
      }

      setVisible(true);
      setProgress(22);

      trickleRef.current = window.setInterval(() => {
        setProgress((prev) => {
          if (prev >= 86) return prev;
          const step = prev < 50 ? 12 : prev < 75 ? 6 : 2;
          return Math.min(86, prev + step);
        });
      }, 240);
    }

    document.addEventListener("click", handleClick, true);
    return () => {
      document.removeEventListener("click", handleClick, true);
      if (trickleRef.current !== null) {
        window.clearInterval(trickleRef.current);
      }
      if (finishRef.current !== null) {
        window.clearTimeout(finishRef.current);
      }
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px] transition-opacity duration-200",
        visible ? "opacity-100" : "opacity-0",
      )}
    >
      <div
        style={{ width: `${progress}%` }}
        className="h-full bg-gradient-to-r from-primary via-warning to-primary transition-[width] duration-200 ease-out"
      />
    </div>
  );
}
