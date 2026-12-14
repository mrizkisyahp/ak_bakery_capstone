import { siteConfig } from "@/config/site";
import { env } from "@/lib/env";

/**
 * Structured Data (Schema.org JSON-LD) untuk identitas Bakery lokal & WebSite AK Bakery.
 * Seluruh karakter `<` di-escape menjadi `\u003c` untuk mencegah injeksi penutup tag `<script>`.
 */
export function LocalBusinessJsonLd() {
  const { kitchen } = siteConfig;
  const siteBase = env.siteUrl.replace(/\/+$/, "");

  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Bakery",
        "@id": `${siteBase}/#bakery`,
        name: siteConfig.name,
        alternateName: ["Adiskirani Bakery", "AK Bakery Depok", "AK Snack Box"],
        url: siteBase,
        logo: `${siteBase}/images/brand/logo-ak-bakery.webp`,
        image: `${siteBase}/images/hero/double-choco.webp`,
        description: siteConfig.description,
        telephone: `+${siteConfig.whatsappNumber}`,
        priceRange: "Rp 10.000 - Rp 250.000",
        servesCuisine: ["Bakery", "Pastry", "Sourdough", "Snack Box"],
        areaServed: [
          { "@type": "City", name: "Depok" },
          { "@type": "City", name: "Jakarta" },
          { "@type": "City", name: "Bogor" },
        ],
        address: {
          "@type": "PostalAddress",
          streetAddress: `${kitchen.street}, ${kitchen.district}`,
          addressLocality: kitchen.city,
          addressRegion: kitchen.province,
          postalCode: kitchen.postalCode,
          addressCountry: "ID",
        },
        contactPoint: {
          "@type": "ContactPoint",
          telephone: `+${siteConfig.whatsappNumber}`,
          contactType: "customer service",
          areaServed: "ID",
          availableLanguage: ["Indonesian"],
        },
      },
      {
        "@type": "WebSite",
        "@id": `${siteBase}/#website`,
        url: siteBase,
        name: siteConfig.name,
        inLanguage: "id-ID",
        publisher: { "@id": `${siteBase}/#bakery` },
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replace(/</g, "\\u003c"),
      }}
    />
  );
}
