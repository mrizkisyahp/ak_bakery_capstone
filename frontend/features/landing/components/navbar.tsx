"use client";

import { Menu } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import { BrandMark } from "@/components/ui/brand-logo";
import { siteConfig } from "@/config/site";

export function Navbar() {
    const menuRef = useRef<HTMLUListElement>(null);

    return (
        <header className="sticky top-0 z-20 border-b border-ink/10 bg-surface pt-[env(safe-area-inset-top)]">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-2 md:px-8">
                <Link href="/" aria-label="AK Bakery, ke beranda" className="hit-target inline-flex items-center gap-2.5 type-display">
                    <BrandMark size="sm" priority />
                    <span>AK BAKERY</span>
                </Link>

                <nav aria-label="Navigasi Utama">
                    <button
                     type="button"
                     popoverTarget="site-menu"
                     aria-controls="site-menu"
                     className="hit-target inline-flex items-center gap-2 px-3 md:hidden"
                    >
                        <Menu aria-hidden="true" className="size-6" />
                        Menu
                    </button>

                    <ul id="site-menu" ref={menuRef} popover="auto" className="site-menu">
                        {siteConfig.navLinks.map((link) => (
                            <li key={link.href}>
                                <Link
                                    href={link.href}
                                    onClick={() => menuRef.current?.hidePopover()}
                                    className="hit-target flex items-center px-3"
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