import { env } from "@/lib/env";

export const siteConfig = {
  name: "AK Bakery",
  description:
    "Roti, kue, dan snack box dari central kitchen AK Bakery (Adiskirani Bakery) di Depok. Melayani pesanan untuk acara, kantor, dan instansi.",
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
  },
  socialLinks: [
    { label: "Instagram", href: "#" },
    { label: "TikTok", href: "#" },
    { label: "YouTube", href: "#" },
    { label: "GoFood", href: "#" },
    { label: "GrabFood", href: "#" },
    { label: "ShopeeFood", href: "#" },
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
