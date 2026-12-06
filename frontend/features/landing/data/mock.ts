import type {
  BestSeller,
  EventItem,
  HeroSlide,
  Product,
  ProductCategory,
  SnackItem,
  SnackPackage,
  Testimonial,
} from "../types";

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  { slug: "roti-manis", label: "Roti manis" },
  { slug: "sourdough", label: "Sourdough" },
  { slug: "salt-bread", label: "Salt bread" },
  { slug: "roti-tawar", label: "Roti tawar" },
];

export const PRODUCTS: Product[] = [
  {
    id: "choco-banana",
    name: "Choco Banana",
    category: "roti-manis",
    composition: "tepung terigu, telur, cokelat, pisang",
    description:
      "Roti lembut berisikan cokelat lumer dengan pisang. Dibaluri dengan mentega serta potongan keju di atasnya.",
    price: 9000,
    isAvailable: true,
    imageUrl: "/images/products/choco-banana.webp",
  },
  {
    id: "double-choco",
    name: "Double Choco",
    category: "roti-manis",
    composition: "tepung terigu, telur, cokelat",
    description:
      "Roti cokelat dengan baluran cokelat. Penuh cokelat luar dalam.",
    price: 12000,
    isAvailable: true,
    imageUrl: "/images/products/double-choco.webp",
  },
  {
    id: "roti-coklat",
    name: "Roti Coklat",
    category: "roti-manis",
    composition: "tepung terigu, telur, cokelat",
    description:
      "Roti manis dengan isian cokelat klasik. Cocok untuk sarapan atau camilan.",
    price: 8000,
    isAvailable: true,
    imageUrl: "/images/products/roti-coklat.webp",
  },
  {
    id: "roti-abon",
    name: "Roti Abon",
    category: "roti-manis",
    composition: "tepung terigu, telur, abon sapi, mayones",
    description:
      "Roti manis lembut dengan taburan abon sapi gurih melimpah.",
    price: 11000,
    isAvailable: true,
    imageUrl: "/images/products/roti-abon.webp",
  },
  {
    id: "cranberry-cheese",
    name: "Cranberry Cheese",
    category: "sourdough",
    composition: "tepung terigu, ragi alami, cranberry, keju",
    description:
      "Roti sourdough dengan isian cranberry dan keju. Cocok untuk sarapan atau camilan.",
    price: 15000,
    isAvailable: true,
    imageUrl: "/images/products/cranberry-cheese.webp",
  },
  {
    id: "smoke-beef-sourdough",
    name: "Smoke Beef Sourdough",
    category: "sourdough",
    composition: "tepung terigu, ragi alami, smoked beef, keju",
    description:
      "Sourdough renyah di luar dan lembut di dalam dengan isian smoked beef gurih.",
    price: 18000,
    isAvailable: true,
    imageUrl: "/images/products/smoke-beef-sourdough.webp",
  },
  {
    id: "garlic-bread",
    name: "Garlic Bread",
    category: "salt-bread",
    composition: "tepung terigu, mentega, bawang putih, peterseli",
    description:
      "Salt bread renyah dengan olesan mentega bawang putih harum.",
    price: 12000,
    isAvailable: true,
    imageUrl: "/images/products/garlic-bread.webp",
  },
  {
    id: "original-salt-bread",
    name: "Original Salt Bread",
    category: "salt-bread",
    composition: "tepung terigu, mentega, garam laut",
    description:
      "Salt bread klasik bertekstur renyah di bagian bawah dan lembut bermentega di dalam.",
    price: 10000,
    isAvailable: true,
    imageUrl: "/images/products/original-salt-bread.webp",
  },
  {
    id: "roti-sosis",
    name: "Roti Sosis",
    category: "roti-tawar",
    composition: "tepung terigu, telur, sosis",
    description:
      "Roti lembut dengan isian sosis. Praktis untuk bekal dan snack box.",
    price: 10000,
    isAvailable: true,
    imageUrl: "/images/products/roti-sosis.webp",
  },
  {
    id: "roti-milk-cheese-loaf",
    name: "Milk Cheese Loaf",
    category: "roti-tawar",
    composition: "tepung terigu, susu, mentega, keju",
    description:
      "Roti tawar susu lembut dengan isian keju gurih untuk dinikmati bersama keluarga.",
    price: 22000,
    isAvailable: true,
    imageUrl: "/images/products/roti-milk-cheese-loaf.webp",
  },
];

export const BEST_SELLERS: BestSeller[] = [
  {
    id: "double-choco",
    name: "Double Choco Roti Manis",
    description:
      "Roti cokelat dengan baluran cokelat. Penuh cokelat luar dalam.",
    imageUrl: "/images/best/double-choco.webp",
  },
  {
    id: "choco-banana",
    name: "Choco Banana Roti Manis",
    description:
      "Roti lembut berisikan cokelat lumer dengan pisang. Dibaluri dengan mentega serta potongan keju di atasnya.",
    imageUrl: "/images/best/choco-banana.webp",
  },
];

export const HERO_SLIDES: HeroSlide[] = [
  {
    id: "poster-1",
    imageUrl: "/images/hero/double-choco.webp",
    alt: "Poster promo snack box AK Bakery",
  },
  {
    id: "poster-2",
    imageUrl: "/images/hero/garlic-cheese.webp",
    alt: "Poster promo roti AK Bakery",
  },
];

function jakartaDateOffsetIso(baseDate: Date, offsetDays: number): string {
  const wibFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const [year, month, day] = wibFormatter.format(baseDate).split("-").map(Number);
  const utcDate = new Date(Date.UTC(year, month - 1, day + offsetDays));
  const y = utcDate.getUTCFullYear();
  const m = String(utcDate.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utcDate.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}T00:00:00+07:00`;
}

export function buildMockEvents(now: Date = new Date()): EventItem[] {
  return [
    {
      id: "bazar-mega-syariah",
      title: "Bazar Mega Syariah",
      startDate: jakartaDateOffsetIso(now, 0),
      endDate: jakartaDateOffsetIso(now, 3),
      location:
        "Gedung Smesco (Smesco Indonesia) lantai 3, Jl. Jenderal Gatot Subroto Kav. 94, Pancoran, Jakarta Selatan, DKI Jakarta 12780",
      imageUrl: null,
      imageAlt: "Booth AK Bakery pada Bazar Mega Syariah di Gedung Smesco",
      periods: [
        {
          id: "mega-syariah-p2",
          startDate: jakartaDateOffsetIso(now, 0),
          endDate: jakartaDateOffsetIso(now, 3),
          location:
            "Gedung Smesco (Smesco Indonesia) lantai 3, Jl. Jenderal Gatot Subroto Kav. 94, Pancoran, Jakarta Selatan, DKI Jakarta 12780",
        },
        {
          id: "mega-syariah-p1",
          startDate: "2026-08-18T00:00:00+07:00",
          endDate: "2026-08-21T00:00:00+07:00",
          location:
            "Menara Mega Syariah, Jl. HR Rasuna Said, Kuningan, Jakarta Selatan",
        },
      ],
    },
    {
      id: "bazar-smesco",
      title: "Bazar Smesco",
      startDate: jakartaDateOffsetIso(now, 1),
      endDate: jakartaDateOffsetIso(now, 4),
      location:
        "Gedung Smesco (Smesco Indonesia) lantai 3, Jl. Jenderal Gatot Subroto Kav. 94, Pancoran, Jakarta Selatan, DKI Jakarta 12780",
      imageUrl: null,
      imageAlt: "Booth AK Bakery pada Bazar Smesco Jakarta",
      periods: [
        {
          id: "smesco-p3",
          startDate: jakartaDateOffsetIso(now, 1),
          endDate: jakartaDateOffsetIso(now, 4),
          location:
            "Gedung Smesco (Smesco Indonesia) lantai 3, Jl. Jenderal Gatot Subroto Kav. 94, Pancoran, Jakarta Selatan, DKI Jakarta 12780",
        },
        {
          id: "smesco-p2",
          startDate: "2026-08-03T00:00:00+07:00",
          endDate: "2026-08-08T00:00:00+07:00",
          location:
            "Gedung Smesco lantai 1, di depan eskalator menuju lantai 2, Jl. Jenderal Gatot Subroto Kav. 94, Jakarta Selatan 12780",
        },
        {
          id: "smesco-p1",
          startDate: "2026-04-14T00:00:00+07:00",
          endDate: "2026-04-17T00:00:00+07:00",
          location:
            "Gedung Smesco lantai 1, area lobby utama, Jl. Jenderal Gatot Subroto Kav. 94, Jakarta Selatan 12780",
        },
      ],
    },
    {
      id: "bazar-kementerian-keuangan",
      title: "Bazar UMKM Lapangan Banteng",
      startDate: jakartaDateOffsetIso(now, 4),
      endDate: jakartaDateOffsetIso(now, 6),
      location:
        "Kompleks Lapangan Banteng Timur, Pasar Baru, Sawah Besar, Jakarta Pusat 10710",
      imageUrl: null,
      imageAlt: "Booth AK Bakery pada Bazar UMKM Lapangan Banteng",
      periods: [
        {
          id: "banteng-p1",
          startDate: jakartaDateOffsetIso(now, 4),
          endDate: jakartaDateOffsetIso(now, 6),
          location:
            "Kompleks Lapangan Banteng Timur, Pasar Baru, Sawah Besar, Jakarta Pusat 10710",
        },
      ],
    },
    {
      id: "hut-jakarta-70",
      title: "Ulang Tahun Jakarta Raya ke-70",
      startDate: "2026-02-11T00:00:00+07:00",
      endDate: "2026-02-12T00:00:00+07:00",
      location:
        "Aula Masyarakat 12, Jalan Bungur, Kebayoran Lama Utara, Jakarta Selatan (12240)",
      imageUrl: null,
      imageAlt: "Booth AK Bakery dengan snack box di acara HUT Jakarta",
      topProducts: [
        {
          id: "double-choco",
          name: "Double Choco",
          imageUrl: "/images/products/double-choco.webp",
        },
        {
          id: "choco-banana",
          name: "Choco Banana",
          imageUrl: "/images/products/choco-banana.webp",
        },
      ],
    },
    {
      id: "expo-umkm-depok-2026",
      title: "Expo UMKM Kota Depok 2026",
      startDate: "2026-05-15T00:00:00+07:00",
      endDate: "2026-05-18T00:00:00+07:00",
      location:
        "Balai Kota Depok, Jl. Margonda Raya No. 54, Pancoran Mas, Kota Depok (16431)",
      imageUrl: null,
      imageAlt: "Dokumentasi booth AK Bakery di Expo UMKM Kota Depok",
      topProducts: [
        {
          id: "garlic-bread",
          name: "Garlic Bread",
          imageUrl: "/images/products/garlic-bread.webp",
        },
        {
          id: "cranberry-cheese",
          name: "Cranberry Cheese",
          imageUrl: "/images/products/cranberry-cheese.webp",
        },
      ],
    },
    {
      id: "bazar-kemenkop-2026",
      title: "Pekan Kuliner Nusantara Kemenkop",
      startDate: "2026-07-08T00:00:00+07:00",
      endDate: "2026-07-11T00:00:00+07:00",
      location:
        "Jl. H. R. Rasuna Said Kav. 3–4, Kuningan Timur, Setiabudi, Jakarta Selatan (12950)",
      imageUrl: null,
      imageAlt: "Booth AK Bakery pada Pekan Kuliner Nusantara",
      topProducts: [
        {
          id: "original-salt-bread",
          name: "Original Salt Bread",
          imageUrl: "/images/products/original-salt-bread.webp",
        },
        {
          id: "roti-abon",
          name: "Roti Abon",
          imageUrl: "/images/products/roti-abon.webp",
        },
      ],
    },
    {
      id: "festival-roti-cinere-2026",
      title: "Festival Kuliner Cinere",
      startDate: "2026-09-19T00:00:00+07:00",
      endDate: "2026-09-21T00:00:00+07:00",
      location:
        "Cinere Bellevue Suites, Jl. Merawan No. 23, Pangkalan Jati, Cinere, Kota Depok (16514)",
      imageUrl: null,
      imageAlt: "Booth AK Bakery di Festival Kuliner Cinere",
      topProducts: [
        {
          id: "smoke-beef-sourdough",
          name: "Smoke Beef Sourdough",
          imageUrl: "/images/products/smoke-beef-sourdough.webp",
        },
        {
          id: "double-choco",
          name: "Double Choco",
          imageUrl: "/images/products/double-choco.webp",
        },
      ],
    },
  ];
}

export const EVENTS: EventItem[] = buildMockEvents();

export const TESTIMONIALS: Testimonial[] = [
  {
    id: "t1",
    author: "Dian Puspitasari",
    quote:
      "Sudah berkali-kali pesan snack box di sini. Selalu cocok karena rasanya enak dan beda dari yang lain.",
    rating: 5,
  },
  {
    id: "t2",
    author: "Madiana Kartika Simanjuntak",
    quote:
      "Sourdoughnya enak, roti manisnya juga. Harga sesuai dengan kualitas.",
    rating: 5,
  },
  {
    id: "t3",
    author: "Sarah Oktaviana",
    quote:
      "Pelayanannya ramah, dan kualitas produknya konsisten baik. Sangat direkomendasikan.",
    rating: 5,
  },
];

export const SNACK_PACKAGES: SnackPackage[] = [
  {
    id: "paket-1",
    name: "Paket 1",
    pricePerPiece: 18000,
    contents: ["Bolu slice", "Roti manis", "Lemper", "Risol"],
    imageUrl: null,
  },
  {
    id: "paket-2",
    name: "Paket 2",
    pricePerPiece: 20000,
    contents: ["Pastel", "Onde-onde", "Sosis solo", "Muffin", "Lemper"],
    imageUrl: null,
  },
  {
    id: "paket-3",
    name: "Paket 3",
    pricePerPiece: 25000,
    contents: ["Bolu slice", "Roti manis", "Lemper", "Risol"],
    imageUrl: null,
  },
  {
    id: "paket-4",
    name: "Paket 4",
    pricePerPiece: 33000,
    contents: ["Pastel", "Onde-onde", "Sosis solo", "Muffin", "Lemper"],
    imageUrl: null,
  },
];

export const SNACK_ITEMS: SnackItem[] = [
  "Roti manis",
  "Muffin",
  "Bolu slice",
  "Sosis Solo",
  "Risol mayo",
  "Pastel",
  "Lemper",
  "Onde-onde",
].map((name) => ({
  id: name.toLowerCase().replace(/\s+/g, "-"),
  name,
  imageUrl: null,
}));
