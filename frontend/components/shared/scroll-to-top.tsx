"use client";

import { ArrowUp } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";

/**
 * Tombol halus untuk kembali ke atas halaman publik.
 * Diposisikan di kiri bawah agar tidak pernah bertabrakan dengan launcher AI Chatbot di kanan bawah.
 */
export function ScrollToTopButton() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    function handleScroll() {
      setVisible(window.scrollY > 480);
    }
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  function scrollToTop() {
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    window.scrollTo({
      top: 0,
      behavior: prefersReduced ? "auto" : "smooth",
    });
  }

  return (
    <button
      type="button"
      onClick={scrollToTop}
      aria-label="Kembali ke atas halaman"
      title="Kembali ke atas"
      tabIndex={visible ? 0 : -1}
      className={cn(
        "hit-target fixed bottom-4 left-4 z-30 grid size-11 place-items-center rounded-full border border-ink/20 bg-surface-card text-primary shadow-md transition-all duration-200 hover:border-primary hover:bg-primary hover:text-cream motion-safe:active:scale-95 md:bottom-6 md:left-6",
        visible
          ? "translate-y-0 opacity-100"
          : "pointer-events-none translate-y-2 opacity-0",
      )}
    >
      <ArrowUp aria-hidden="true" className="size-5" />
    </button>
  );
}
