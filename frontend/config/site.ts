import { env } from "@/lib/env";

export const siteConfig = {
  name: "AK Bakery",
  description:
    "Roti, kue, dan snack box dari central kitchen AK Bakery (Adiskirani Bakery) di Depok. Melayani pesanan untuk acara, kantor, dan instansi.",
  /** Ringkasan <= 125 karakter agar pratinjau Open Graph / Twitter tidak terpotong di mobile */
  shortDescription:
    "Roti segar, roti gulung, dan snack box dari AK Bakery Depok. Pesan untuk acara, kantor, & keluarga hingga 500 box.",
  whatsappNumber: env.whatsappNumber || "628997935662",
  copyrightYear: 2026,
  phoneDisplay: "+62-899-7935-662",
  kitchen: {
    name: "AK Kitchen",
    street: "Jl. H. Terin 2 No. 2, RT.03/RW.03, Pangkalan Jati Baru",
    district: "Kecamatan Cinere",
    city: "Kota Depok",
    province: "Jawa Barat",
    postalCode: "16513",
    mapsUrl: "https://maps.app.goo.gl/ExzsaE6b92ByV2XD6",
  },
  socialLinks: [
    { label: "Instagram", href: "https://www.instagram.com/adiskirani_bakery" },
    { label: "TikTok", href: "https://www.tiktok.com/@adiskirani_bakery" },
    { label: "YouTube", href: "https://www.youtube.com/@adiskirani_bakery" },
    {
      label: "GoFood",
      href: "https://gofood.co.id/jakarta/restaurant/adiskirani-bakery-roti-cake-cookies-abdf9821-7151-41a5-9385-2e82529c4156",
    },
    {
      label: "GrabFood",
      href: "https://food.grab.com/id/id/restaurant/adiskirani-bakery---pangkalan-jati-baru/6-C6E1BBNWEBKBJJ",
    },
    { label: "Shopee", href: "https://shopee.co.id/nia_kurniati8104" },
  ],
  navLinks: [
    { label: "Terlaris", href: "/#terlaris" },
    { label: "Katalog", href: "/#katalog" },
    { label: "Event", href: "/#event" },
    { label: "Testimoni", href: "/#testimoni" },
    { label: "Snack Box", href: "/#snackbox" },
    { label: "Kontak", href: "/#kontak" },
  ],
} as const;
