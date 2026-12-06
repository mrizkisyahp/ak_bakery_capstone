import { ButtonLink } from "@/components/ui/button-link";
import { siteConfig } from "@/config/site";

export function ContactFooter() {
  return (
    <footer
      id="kontak"
      aria-labelledby="kontak-title"
      className="bg-maroon-deep text-cream"
    >
      <div className="mx-auto max-w-7xl px-4 py-12 md:px-8">
        <h2 id="kontak-title" className="type-display">
          Kontak
        </h2>

        <p className="mt-2 max-w-prose">
          Ingin memesan item di luar katalog atau konsultasi snack box untuk
          acara Anda? Hubungi kami secara langsung.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-4">
          <a
            href={`tel:+${siteConfig.whatsappNumber}`}
            className="hit-target inline-flex items-center underline underline-offset-4 transition-opacity duration-150 hover:opacity-85 focus-visible:outline-cream"
          >
            AK Bakery: {siteConfig.phoneDisplay}
          </a>

          <ButtonLink
            href={`https://wa.me/${siteConfig.whatsappNumber}`}
            variant="inverse"
            external
          >
            Chat lewat WhatsApp
          </ButtonLink>
        </div>

        <p className="mt-8 border-t border-cream/30 pt-4 text-center type-meta">
          &copy; {siteConfig.copyrightYear} AK Bakery
        </p>
      </div>
    </footer>
  );
}
