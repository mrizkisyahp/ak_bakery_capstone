import type {
  AdminEventItem,
  AdminFeedbackItem,
  AdminHeroSlideItem,
  AdminProductItem,
  AdminProfile,
  AdminSnackBoxItem,
  AdminSnackItem,
} from "../types";

const JAKARTA_TZ = "Asia/Jakarta";

function getJakartaDateKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: JAKARTA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function addDays(dateKey: string, offsetDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const day = String(utc.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function wibIso(dateKey: string, time = "09:00:00"): string {
  return `${dateKey}T${time}+07:00`;
}

export const ADMIN_MOCK_PROFILE: AdminProfile = {
  id: "b2c3d4e5-0002-4000-8000-000000000002",
  fullName: "Nadia Kartika",
  username: "nadia.admin",
  email: "nadia.admin@akbakery.id",
  phoneNumber: "0813-7720-9410",
  address: "Jl. Margonda Raya No. 112, Beji, Kota Depok, Jawa Barat",
  role: "ADMIN",
};

export interface AdminInitialMockData {
  todayKey: string;
  profile: AdminProfile;
  heroSlides: AdminHeroSlideItem[];
  products: AdminProductItem[];
  snackBoxes: AdminSnackBoxItem[];
  snackItems: AdminSnackItem[];
  events: AdminEventItem[];
  feedbacks: AdminFeedbackItem[];
}

export function buildAdminMockData(now: Date = new Date()): AdminInitialMockData {
  const todayKey = getJakartaDateKey(now);
  const yesterdayKey = addDays(todayKey, -1);

  const heroSlides: AdminHeroSlideItem[] = [
    {
      id: "05000000-0000-4000-8000-000000000001",
      version: 2,
      title: "Poster Promo Snack Box & Double Choco",
      altText: "Poster promo snack box dan roti Double Choco AK Bakery",
      imageUrl: "/images/hero/double-choco.webp",
      sortOrder: 1,
      isPublished: true,
      updatedAt: wibIso(yesterdayKey, "10:00:00"),
    },
    {
      id: "05000000-0000-4000-8000-000000000002",
      version: 1,
      title: "Poster Garlic Cheese & Roti Hangat Harian",
      altText: "Poster promo roti Garlic Cheese AK Bakery",
      imageUrl: "/images/hero/garlic-cheese.webp",
      sortOrder: 2,
      isPublished: true,
      updatedAt: wibIso(addDays(todayKey, -2), "15:30:00"),
    },
    {
      id: "05000000-0000-4000-8000-000000000003",
      version: 1,
      title: "Draft Poster Promo Bazar Akhir Pekan",
      altText: "Poster promo bazar akhir pekan AK Bakery",
      imageUrl: null,
      sortOrder: 3,
      isPublished: false,
      updatedAt: wibIso(addDays(todayKey, -3), "11:20:00"),
    },
  ];

  const products: AdminProductItem[] = [
    {
      id: "10000000-0000-4000-8000-000000000001",
      version: 3,
      name: "Double Choco Salt Bread",
      categorySlug: "salt-bread",
      categoryLabel: "Salt bread",
      unitPrice: 16000,
      imageUrl: "/images/products/double-choco.webp",
      isBestSeller: true,
      isPublished: true,
      updatedAt: wibIso(yesterdayKey, "14:20:00"),
    },
    {
      id: "10000000-0000-4000-8000-000000000002",
      version: 2,
      name: "Original Salt Bread",
      categorySlug: "salt-bread",
      categoryLabel: "Salt bread",
      unitPrice: 10000,
      imageUrl: "/images/products/original-salt-bread.webp",
      isBestSeller: false,
      isPublished: true,
      updatedAt: wibIso(yesterdayKey, "14:15:00"),
    },
    {
      id: "10000000-0000-4000-8000-000000000003",
      version: 2,
      name: "Garlic Bread",
      categorySlug: "salt-bread",
      categoryLabel: "Salt bread",
      unitPrice: 12000,
      imageUrl: "/images/products/garlic-bread.webp",
      isBestSeller: false,
      isPublished: true,
      updatedAt: wibIso(yesterdayKey, "11:05:00"),
    },
    {
      id: "10000000-0000-4000-8000-000000000004",
      version: 4,
      name: "Choco Banana",
      categorySlug: "roti-manis",
      categoryLabel: "Roti manis",
      unitPrice: 9000,
      imageUrl: "/images/products/choco-banana.webp",
      isBestSeller: true,
      isPublished: true,
      updatedAt: wibIso(yesterdayKey, "10:40:00"),
    },
    {
      id: "10000000-0000-4000-8000-000000000005",
      version: 1,
      name: "Roti Abon",
      categorySlug: "roti-manis",
      categoryLabel: "Roti manis",
      unitPrice: 11000,
      imageUrl: "/images/products/roti-abon.webp",
      isBestSeller: false,
      isPublished: true,
      updatedAt: wibIso(addDays(todayKey, -3), "16:00:00"),
    },
    {
      id: "10000000-0000-4000-8000-000000000006",
      version: 2,
      name: "Strawberry Cheese",
      categorySlug: "roti-manis",
      categoryLabel: "Roti manis",
      unitPrice: 11000,
      imageUrl: "/images/products/strawberry-cheese.webp",
      isBestSeller: false,
      isPublished: false,
      updatedAt: wibIso(addDays(todayKey, -4), "09:30:00"),
    },
    {
      id: "10000000-0000-4000-8000-000000000007",
      version: 3,
      name: "Smoke Beef Sourdough",
      categorySlug: "sourdough",
      categoryLabel: "Sourdough",
      unitPrice: 18000,
      imageUrl: "/images/products/smoke-beef-sourdough.webp",
      isBestSeller: false,
      isPublished: true,
      updatedAt: wibIso(addDays(todayKey, -2), "15:10:00"),
    },
    {
      id: "10000000-0000-4000-8000-000000000008",
      version: 1,
      name: "Cranberry Cheese Sourdough",
      categorySlug: "sourdough",
      categoryLabel: "Sourdough",
      unitPrice: 15000,
      imageUrl: "/images/products/cranberry-cheese.webp",
      isBestSeller: false,
      isPublished: true,
      updatedAt: wibIso(addDays(todayKey, -5), "13:00:00"),
    },
    {
      id: "10000000-0000-4000-8000-000000000009",
      version: 1,
      name: "Roti Milk Cheese Loaf",
      categorySlug: "roti-tawar",
      categoryLabel: "Roti tawar",
      unitPrice: 24000,
      imageUrl: "/images/products/roti-milk-cheese-loaf.webp",
      isBestSeller: false,
      isPublished: true,
      updatedAt: wibIso(addDays(todayKey, -2), "08:45:00"),
    },
    {
      id: "10000000-0000-4000-8000-000000000010",
      version: 1,
      name: "Black Cranberry Loaf",
      categorySlug: "roti-tawar",
      categoryLabel: "Roti tawar",
      unitPrice: 26000,
      imageUrl: "/images/products/black-cranberry-loaf.webp",
      isBestSeller: false,
      isPublished: false,
      updatedAt: wibIso(addDays(todayKey, -6), "17:20:00"),
    },
  ];

  const snackBoxes: AdminSnackBoxItem[] = [
    {
      id: "20000000-0000-4000-8000-000000000001",
      version: 2,
      name: "Paket 1 — Klasik Kantor",
      pricePerPiece: 18000,
      contents: ["Bolu slice", "Roti manis", "Lemper", "Risol"],
      imageUrl: null,
      isPublished: true,
      updatedAt: wibIso(yesterdayKey, "10:15:00"),
    },
    {
      id: "20000000-0000-4000-8000-000000000002",
      version: 2,
      name: "Paket 2 — Rapat Instansi",
      pricePerPiece: 20000,
      contents: ["Pastel", "Onde-onde", "Sosis solo", "Muffin", "Lemper"],
      imageUrl: null,
      isPublished: true,
      updatedAt: wibIso(yesterdayKey, "10:20:00"),
    },
    {
      id: "20000000-0000-4000-8000-000000000003",
      version: 1,
      name: "Paket 3 — Seminar Premium",
      pricePerPiece: 25000,
      contents: ["Bolu slice", "Roti manis", "Lemper", "Risol"],
      imageUrl: null,
      isPublished: true,
      updatedAt: wibIso(addDays(todayKey, -3), "11:00:00"),
    },
    {
      id: "20000000-0000-4000-8000-000000000004",
      version: 1,
      name: "Paket 4 — VIP Executive",
      pricePerPiece: 33000,
      contents: ["Pastel", "Onde-onde", "Sosis solo", "Muffin", "Lemper"],
      imageUrl: null,
      isPublished: false,
      updatedAt: wibIso(addDays(todayKey, -5), "14:40:00"),
    },
  ];

  const snackItems: AdminSnackItem[] = [
    {
      id: "21000000-0000-4000-8000-000000000001",
      version: 1,
      name: "Roti manis",
      imageUrl: "/images/products/roti-coklat.webp",
      isPublished: true,
      updatedAt: wibIso(yesterdayKey, "10:15:00"),
    },
    {
      id: "21000000-0000-4000-8000-000000000002",
      version: 1,
      name: "Muffin",
      imageUrl: null,
      isPublished: true,
      updatedAt: wibIso(yesterdayKey, "10:15:00"),
    },
    {
      id: "21000000-0000-4000-8000-000000000003",
      version: 1,
      name: "Bolu slice",
      imageUrl: null,
      isPublished: true,
      updatedAt: wibIso(yesterdayKey, "10:15:00"),
    },
    {
      id: "21000000-0000-4000-8000-000000000004",
      version: 1,
      name: "Sosis Solo",
      imageUrl: null,
      isPublished: true,
      updatedAt: wibIso(yesterdayKey, "10:15:00"),
    },
    {
      id: "21000000-0000-4000-8000-000000000005",
      version: 1,
      name: "Risol mayo",
      imageUrl: null,
      isPublished: true,
      updatedAt: wibIso(yesterdayKey, "10:15:00"),
    },
    {
      id: "21000000-0000-4000-8000-000000000006",
      version: 1,
      name: "Pastel",
      imageUrl: null,
      isPublished: true,
      updatedAt: wibIso(yesterdayKey, "10:15:00"),
    },
    {
      id: "21000000-0000-4000-8000-000000000007",
      version: 1,
      name: "Lemper",
      imageUrl: null,
      isPublished: true,
      updatedAt: wibIso(yesterdayKey, "10:15:00"),
    },
    {
      id: "21000000-0000-4000-8000-000000000008",
      version: 2,
      name: "Onde-onde",
      imageUrl: null,
      isPublished: false,
      updatedAt: wibIso(addDays(todayKey, -3), "14:00:00"),
    },
  ];

  const events: AdminEventItem[] = [
    {
      id: "30000000-0000-4000-8000-000000000001",
      version: 2,
      name: "Bazar Bank Mega Syariah",
      location:
        "Gedung Smesco lantai 3, Jl. Jenderal Gatot Subroto Kav. 94, Jakarta Selatan",
      startsAt: wibIso(yesterdayKey, "00:00:00"),
      endsAt: wibIso(addDays(todayKey, 3), "00:00:00"),
      periodCount: 3,
      imageUrl: null,
      isPublished: true,
      updatedAt: wibIso(yesterdayKey, "08:30:00"),
    },
    {
      id: "30000000-0000-4000-8000-000000000002",
      version: 1,
      name: "Bazar Bank BJB",
      location:
        "Menara Bank BJB, Jl. Gatot Subroto Kav. 24, Jakarta Selatan",
      startsAt: wibIso(addDays(todayKey, 4), "00:00:00"),
      endsAt: wibIso(addDays(todayKey, 7), "00:00:00"),
      periodCount: 2,
      imageUrl: null,
      isPublished: true,
      updatedAt: wibIso(addDays(todayKey, -2), "16:15:00"),
    },
    {
      id: "30000000-0000-4000-8000-000000000003",
      version: 1,
      name: "Pekan UMKM Kemenkop",
      location:
        "Jl. H. R. Rasuna Said Kav. 3–4, Setiabudi, Jakarta Selatan",
      startsAt: wibIso(addDays(todayKey, 14), "00:00:00"),
      endsAt: wibIso(addDays(todayKey, 17), "00:00:00"),
      periodCount: 1,
      imageUrl: null,
      isPublished: false,
      updatedAt: wibIso(addDays(todayKey, -1), "13:10:00"),
    },
    {
      id: "30000000-0000-4000-8000-000000000004",
      version: 3,
      name: "Ulang Tahun Jakarta Raya ke-70",
      location:
        "Aula Masyarakat 12, Jalan Bungur, Kebayoran Lama Utara, Jakarta Selatan",
      startsAt: "2026-02-11T00:00:00+07:00",
      endsAt: "2026-02-12T00:00:00+07:00",
      periodCount: 1,
      imageUrl: null,
      isPublished: true,
      updatedAt: "2026-02-13T10:00:00+07:00",
    },
    {
      id: "30000000-0000-4000-8000-000000000005",
      version: 2,
      name: "Expo UMKM Kota Depok 2026",
      location:
        "Balai Kota Depok, Jl. Margonda Raya No. 54, Pancoran Mas, Kota Depok",
      startsAt: "2026-05-15T00:00:00+07:00",
      endsAt: "2026-05-18T00:00:00+07:00",
      periodCount: 2,
      imageUrl: null,
      isPublished: true,
      updatedAt: "2026-05-19T11:30:00+07:00",
    },
  ];

  const feedbacks: AdminFeedbackItem[] = [
    {
      id: "40000000-0000-4000-8000-000000000001",
      version: 1,
      customerName: "Rina Wulandari",
      rating: 5,
      quote:
        "Pesan 150 snack box untuk rapat kementerian, roti masih hangat dan pengemasan rapi tepat waktu.",
      sourceLabel: "QR Event · Bazar Bank Mega Syariah",
      submittedAt: wibIso(todayKey, "10:12:00"),
      publicationStatus: "PENDING",
      moderatedBy: null,
      moderatedAt: null,
    },
    {
      id: "40000000-0000-4000-8000-000000000002",
      version: 1,
      customerName: "Hendra Kusuma",
      rating: 5,
      quote:
        "Double Choco Salt Bread-nya lumer banget, anak-anak di rumah langsung habis dalam 10 menit.",
      sourceLabel: "QR Event · Bazar Bank Mega Syariah",
      submittedAt: wibIso(yesterdayKey, "15:40:00"),
      publicationStatus: "PENDING",
      moderatedBy: null,
      moderatedAt: null,
    },
    {
      id: "40000000-0000-4000-8000-000000000003",
      version: 2,
      customerName: "Dian Puspitasari",
      rating: 5,
      quote:
        "Sudah berkali-kali pesan snack box di sini. Selalu cocok karena rasanya enak dan beda dari yang lain.",
      sourceLabel: "WhatsApp Pelanggan",
      submittedAt: wibIso(addDays(todayKey, -7), "11:00:00"),
      publicationStatus: "PUBLISHED",
      moderatedBy: "Nadia Kartika",
      moderatedAt: wibIso(addDays(todayKey, -6), "09:15:00"),
    },
    {
      id: "40000000-0000-4000-8000-000000000004",
      version: 2,
      customerName: "Madiana Kartika Simanjuntak",
      rating: 5,
      quote:
        "Sourdoughnya enak, roti manisnya juga. Harga sesuai dengan kualitas.",
      sourceLabel: "QR Event · Expo UMKM Kota Depok",
      submittedAt: wibIso(addDays(todayKey, -10), "14:20:00"),
      publicationStatus: "PUBLISHED",
      moderatedBy: "Nadia Kartika",
      moderatedAt: wibIso(addDays(todayKey, -9), "10:05:00"),
    },
    {
      id: "40000000-0000-4000-8000-000000000005",
      version: 2,
      customerName: "Anonim",
      rating: 4,
      quote: "Enak tapi antrean booth pas jam istirahat agak ramai.",
      sourceLabel: "QR Event · Expo UMKM Kota Depok",
      submittedAt: wibIso(addDays(todayKey, -12), "12:50:00"),
      publicationStatus: "HIDDEN",
      moderatedBy: "Nadia Kartika",
      moderatedAt: wibIso(addDays(todayKey, -11), "08:40:00"),
    },
  ];

  return {
    todayKey,
    profile: ADMIN_MOCK_PROFILE,
    heroSlides,
    products,
    snackBoxes,
    snackItems,
    events,
    feedbacks,
  };
}
