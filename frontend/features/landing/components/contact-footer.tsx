import { ButtonLink } from "@/components/ui/button-link";
import { siteConfig } from "@/config/site";

export function ContactFooter() {
    return (
        <footer id="kontak" aria-labelledby="kontak-title" className="bg-maroon-deep text-cream">
            <div className="mx-auto max-w-7xl px-4 py-12 md:px-8">
                <h2 id="kontak-title" className="type-heading">
                    Kontak
                </h2>

                <p className="mt-2 max-w-prose">
                    Mau request item yang tidak ada di menu? Hubungi kami secara langsung.
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-4">
                    <a
                        href={`tel:+${siteConfig.whatsappNumber}`}
                        className="hit-target inline-flex items-center underline underline-offset-4 focus-visible:outline-cream"
                    >
                        AK Bakery: {siteConfig.phoneDisplay}
                    </a>

                    <ButtonLink href={`https://wa.me/${siteConfig.whatsappNumber}`} variant="outline" external>
                        Chat lewat WhatsApp
                    </ButtonLink>
                </div>

                <p className="mt-8 border-t border-cream/30 pt-4 text-center text-sm">
                    &copy; {siteConfig.copyrightYear } AK Bakery
                </p>
            </div>

        </footer>
    )
}