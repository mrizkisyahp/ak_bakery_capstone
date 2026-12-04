import { siteConfig } from "@/config/site";
import { env } from "@/lib/env";

export function LocalBusinessJsonLd() {
    const { kitchen } = siteConfig;
    const data = {
        "@context": "https://schema.org",
        "@type": "Bakery",
        name: siteConfig.name,
        alternateName: ["Adiskirani Bakery", "AK Bakery", "AK Snack Box"],
        url: env.siteUrl,
        description: siteConfig.description,
        telephone: `+${siteConfig.whatsappNumber}`,
        address: {
            "@type": "PostalAddress",
            streetAddress: kitchen.street,
            addressLocality: kitchen.city,
            addressRegion: kitchen.province,
            postalCode: kitchen.postalCode,
            addressCountry: "ID",
        },
    };

    return (
        <script type="application/ld+json" dangerouslySetInnerHTML={{__html: JSON.stringify(data).replace(/</g, "\\u003c" )}} />
    )
}