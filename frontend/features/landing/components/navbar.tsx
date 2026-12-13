"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type MouseEvent } from "react";
import { BrandMark } from "@/components/ui/brand-logo";
import { IconCrossfade } from "@/components/ui/icon-crossfade";
import { siteConfig } from "@/config/site";

export function Navbar() {
  const menuRef = useRef<HTMLUListElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  function handleNavClick(event: MouseEvent<HTMLAnchorElement>, href: string) {
    menuRef.current?.hidePopover();

    // Smooth scroll terkelola saat berada di halaman tujuan agar tidak meloncat instan
    const hashIndex = href.indexOf("#");
    if (hashIndex === -1) return;

    const targetPath = href.slice(0, hashIndex) || "/";
    const targetId = href.slice(hashIndex + 1);
    if (window.location.pathname !== targetPath) return;

    const targetEl = document.getElementById(targetId);
    if (!targetEl) return;

    event.preventDefault();
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    targetEl.scrollIntoView({
      behavior: prefersReduced ? "auto" : "smooth",
      block: "start",
    });
    window.history.replaceState(null, "", href);
  }

  return (
    <header className="sticky top-0 z-20 border-b border-ink/10 bg-surface pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-2 md:px-8">
        <Link
          href="/"
          aria-label="AK Bakery, ke beranda"
          className="hit-target inline-flex items-center gap-2.5 type-display"
        >
          <BrandMark size="sm" priority />
          <span>AK BAKERY</span>
        </Link>

        <nav aria-label="Navigasi Utama">
          <button
            type="button"
            popoverTarget="site-menu"
            aria-controls="site-menu"
            aria-expanded={menuOpen}
            className="hit-target inline-flex items-center gap-2 rounded-control px-3 type-label text-ink transition-colors duration-150 hover:bg-surface-subtle md:hidden"
          >
            <IconCrossfade
              active={menuOpen}
              inactiveIcon={<Menu className="size-6" />}
              activeIcon={<X className="size-6 text-primary" />}
            />
            <span>{menuOpen ? "Tutup" : "Menu"}</span>
          </button>

          <ul
            id="site-menu"
            ref={menuRef}
            popover="auto"
            onToggle={(e) => setMenuOpen(e.currentTarget.matches(":popover-open"))}
            className="site-menu"
          >
            {siteConfig.navLinks.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  onClick={(event) => handleNavClick(event, link.href)}
                  className="hit-target flex items-center rounded-control px-3 transition-colors duration-150 hover:text-primary"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}
