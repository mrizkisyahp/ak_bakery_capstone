import type { ReactNode } from 'react';
import { LocalBusinessJsonLd } from "@/components/seo/local-business-json-ld";
import { CookieConsentBanner } from "@/components/shared/cookie-consent-banner";
import { ScrollToTopButton } from "@/components/shared/scroll-to-top";
import { ChatLauncher } from "@/features/chatbot/components/chat-launcher";
import { ContactFooter } from "@/features/landing/components/contact-footer";
import { Navbar } from "@/features/landing/components/navbar";

export default function PublicLayout({ children }: { children: ReactNode }) {
    return (
        <>
            <a
                href="#konten-utama"
                className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-primary focus:px-4 focus:py-3 focus:text-cream"
            >
                Lewati ke konten utama
            </a>

            <Navbar />

            <main id="konten-utama" tabIndex={-1} className="mx-auto w-full max-w-7xl">
                {children}
            </main>

            <ContactFooter />
            <ScrollToTopButton />
            <CookieConsentBanner />
            <ChatLauncher />
            <LocalBusinessJsonLd />
        </>
    );
}