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
    id: "crenberie-cheese",
    name: "Cranberry Cheese",
    category: "sourdough",
    composition: "tepung terigu, telur, cranberry, keju",
    description:
      "Roti sourdough dengan isian cranberry dan keju. Cocok untuk sarapan atau camilan.",
    price: 15000,
    isAvailable: true,
    imageUrl: "/images/products/crenberie-cheese.webp",
  },
  {
    id: "garlic-bread",
    name: "Garlic Bread",
    category: "salt-bread",
    composition: "tepung terigu, telur, bawang putih, mentega",
    description:
      "Roti lembut dengan isian bawang putih dan mentega. Cocok untuk sarapan atau camilan.",
    price: 12000,
    isAvailable: true,
    imageUrl: "/images/products/garlic-bread.webp",
  },
  {
    id: "roti-coklat",
    name: "Roti Coklat",
    category: "roti-manis",
    composition: "tepung terigu, telur, cokelat",
    description:
      "Roti manis dengan isian cokelat. Cocok untuk sarapan atau camilan.",
    price: 8000,
    isAvailable: true,
    imageUrl: "/images/products/roti-coklat.webp",
  },
  {
    id: "roti-sosis",
    name: "Roti Sosis",
    category: "roti-tawar",
    composition: "tepung terigu, telur, sosis",
    description:
      "Roti lembut dengan isian sosis. Cocok untuk sarapan atau camilan.",
    price: 10000,
    isAvailable: true,
    imageUrl: "/images/products/roti-sosis.webp",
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

export const EVENTS: EventItem[] = [
  {
    id: "hut-jakarta-70",
    title: "Ulang Tahun Jakarta Raya ke-70",
    startDate: "2026-02-11T00:00:00+07:00",
    endDate: "2026-02-12T00:00:00+07:00",
    location:
      "Aula Masyarakat 12, Jalan Bungur, Kebayoran Lama Utara, Jakarta (12240)",
    imageUrl: null, // TODO: isi setelah foto dokumentasi event di public/images/events/ tersedia
    imageAlt: "Booth AK Bakery dengan snack box di acara HUT Jakarta",
  },
  {
    id: "hut-jakarta-71",
    title: "Ulang Tahun Jakarta Raya ke-71",
    startDate: "2027-02-11T00:00:00+07:00",
    endDate: "2027-02-12T00:00:00+07:00",
    location:
      "Aula Masyarakat 12, Jalan Bungur, Kebayoran Lama Utara, Jakarta (12240)",
    imageUrl: null,
    imageAlt: "Booth AK Bakery dengan snack box di acara HUT Jakarta",
  },
];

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
    imageUrl: null, // TODO: isi setelah foto di public/images/snackbox/ tersedia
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
  imageUrl: null, // TODO: isi setelah foto di public/images/snack-items/ tersedia
}));
