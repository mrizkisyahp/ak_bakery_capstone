"use client";

import { ArrowUp } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";

/**
 * Tombol halus untuk kembali ke atas halaman publik.
 * Diposisikan di kanan bawah tepat di atas tombol AI Chatbot (klaster utilitas kanan)
 * agar nyaman dijangkau ibu jari kanan di mobile dan sisi kiri konten teks tetap 100% bersih.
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
        "hit-target fixed bottom-[calc(max(1rem,env(safe-area-inset-bottom))+3.75rem)] right-[max(1rem,env(safe-area-inset-right))] z-30 grid size-11 place-items-center rounded-full border border-ink/18 bg-surface-card text-primary shadow-md transition-[opacity,transform,background-color,color,border-color] duration-200 hover:border-primary hover:bg-primary hover:text-cream md:bottom-[5.25rem] md:right-6",
        visible
          ? "translate-y-0 opacity-100"
          : "pointer-events-none translate-y-2 opacity-0",
      )}
    >
      <ArrowUp aria-hidden="true" className="size-5" />
    </button>
  );
}
