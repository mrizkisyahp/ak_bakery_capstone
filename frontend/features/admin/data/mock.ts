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

  const heroSlideSeeds: Array<[string, string, string | null, boolean]> = [
    [
      "Poster Promo Snack Box & Double Choco",
      "Poster promo snack box dan roti Double Choco AK Bakery",
      "/images/hero/double-choco.webp",
      true,
    ],
    [
      "Poster Garlic Cheese & Roti Hangat Harian",
      "Poster promo roti Garlic Cheese AK Bakery",
      "/images/hero/garlic-cheese.webp",
      true,
    ],
    [
      "Draft Poster Promo Bazar Akhir Pekan",
      "Poster promo bazar akhir pekan AK Bakery",
      "/images/products/smoke-beef-sourdough.webp",
      false,
    ],
    [
      "Banner Paket Seminar & Rapat Kantor 100+ Box",
      "Layanan pengantaran gratis mulai 100 box area Depok dan Jakarta",
      "/images/products/choco-banana.webp",
      true,
    ],
    [
      "Koleksi Sourdough Ragi Alami AK Kitchen",
      "Sourdough Cranberry Cheese dan Smoke Beef panggang segar setiap pagi",
      "/images/products/cranberry-cheese.webp",
      true,
    ],
    [
      "Menu Roti Tawar Keluarga Tanpa Pengawet",
      "Milk Cheese Loaf dan Black Cranberry Loaf untuk sarapan sehat",
      "/images/products/roti-milk-cheese-loaf.webp",
      true,
    ],
    [
      "Edisi Hampers & Hantaran Korporat",
      "Paket hantaran elegan khas AK Bakery untuk rekan bisnis",
      "/images/products/black-cranberry-loaf.webp",
      false,
    ],
    [
      "Jadwal Booth Bazar Smesco Minggu Ini",
      "Kunjungi booth AK Bakery di Gedung Smesco lantai 3",
      "/images/products/original-salt-bread.webp",
      true,
    ],
    [
      "Promo Bundling 4 Salt Bread Favorit",
      "Paket hemat 4 varian Salt Bread panggang hangat",
      "/images/products/smoke-beef-cheese-salt-bread.webp",
      false,
    ],
    [
      "Varian Roti Gulung Personal untuk Coffee Break",
      "Strawberry Cheese Roll dan Smoke Beef Personal Roll",
      "/images/products/smoke-beef-personal.webp",
      true,
    ],
    [
      "Bolu Whole Chocochips Spesial Akhir Pekan",
      "Bolu mentega tabur chocochips renyah untuk keluarga",
      "/images/products/whole-chocochips.webp",
      false,
    ],
    [
      "Ketersediaan Produk di Transmart Cilandak & Depok",
      "Temukan roti segar AK Bakery di rak bakery Transmart terdekat",
      "/images/products/roti-coklat-keju.webp",
      true,
    ],
    [
      "Custom Snack Box Mulai Rp 16.000 per Box",
      "Susun kombinasi roti dan kue tradisional sesuai anggaran acara",
      "/images/products/roti-abon.webp",
      false,
    ],
    [
      "Pesan Cepat via WhatsApp Resmi AK Bakery",
      "Konsultasi pesanan B2B dan pengiriman terjadwal",
      "/images/products/garlic-bread.webp",
      false,
    ],
    [
      "Draft Poster Ramadhan & Lebaran 2027",
      "Persiapan katalog hampers musiman AK Bakery",
      "/images/products/raisin-cheese-loaf.webp",
      false,
    ],
  ];

  const heroSlides: AdminHeroSlideItem[] = heroSlideSeeds.map(
    ([title, altText, imageUrl, isPublished], idx) => ({
      id: `05000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      version: idx < 2 ? 2 : 1,
      title,
      altText,
      imageUrl,
      sortOrder: idx + 1,
      isPublished,
      updatedAt: wibIso(addDays(todayKey, -(idx + 1)), "10:15:00"),
    }),
  );

  const productSeeds: Array<
    [string, string, string, number, string, boolean, boolean]
  > = [
    ["Double Choco Salt Bread", "salt-bread", "Salt bread", 16000, "/images/products/double-choco.webp", true, true],
    ["Original Salt Bread", "salt-bread", "Salt bread", 10000, "/images/products/original-salt-bread.webp", false, true],
    ["Garlic Butter Salt Bread", "salt-bread", "Salt bread", 12000, "/images/products/garlic-bread.webp", false, true],
    ["Smoke Beef Cheese Salt Bread", "salt-bread", "Salt bread", 17000, "/images/products/smoke-beef-cheese-salt-bread.webp", true, true],
    ["Choco Banana", "roti-manis", "Roti manis", 9000, "/images/products/choco-banana.webp", true, true],
    ["Roti Coklat Klasik", "roti-manis", "Roti manis", 8000, "/images/products/roti-coklat.webp", false, true],
    ["Roti Coklat Keju", "roti-manis", "Roti manis", 11000, "/images/products/roti-coklat-keju.webp", false, true],
    ["Roti Mesis Klasik", "roti-manis", "Roti manis", 9000, "/images/products/roti-mesis.webp", false, true],
    ["Roti Abon Sapi", "roti-gurih", "Roti gurih", 11000, "/images/products/roti-abon.webp", false, true],
    ["Roti Sosis Sapi", "roti-gurih", "Roti gurih", 10000, "/images/products/roti-sosis.webp", false, true],
    ["Smoke Beef Sourdough", "sourdough", "Sourdough", 18000, "/images/products/smoke-beef-sourdough.webp", false, true],
    ["Cranberry Cheese Sourdough", "sourdough", "Sourdough", 15000, "/images/products/cranberry-cheese.webp", false, true],
    ["Cranberry Choco Sourdough", "sourdough", "Sourdough", 19000, "/images/products/cranberry-choco-sourdough.webp", false, true],
    ["Milk Cheese Loaf", "roti-tawar", "Roti tawar", 22000, "/images/products/roti-milk-cheese-loaf.webp", false, true],
    ["Black Cranberry Loaf", "roti-tawar", "Roti tawar", 26000, "/images/products/black-cranberry-loaf.webp", false, false],
    ["Raisin Cheese Loaf", "roti-tawar", "Roti tawar", 24000, "/images/products/raisin-cheese-loaf.webp", false, true],
    ["Smoke Beef Loaf", "roti-tawar", "Roti tawar", 28000, "/images/products/roti-smoke-beef-loaf.webp", false, true],
    ["Strawberry Cheese Roll", "roti-gulung", "Roti gulung", 12000, "/images/products/strawberry-cheese.webp", false, false],
    ["Smoke Beef Personal Roll", "roti-gulung", "Roti gulung", 14000, "/images/products/smoke-beef-personal.webp", false, true],
    ["Whole Chocochips Bolu", "bolu-cake", "Bolu & cake", 38000, "/images/products/whole-chocochips.webp", false, true],
    ["Danish Butter Pastry", "pastry-pie", "Pastry & pie", 15000, "/images/products/original-salt-bread.webp", false, true],
    ["Lemper Ayam Spesial", "kue-tradisional", "Kue tradisional", 7500, "/images/products/roti-abon.webp", false, true],
    ["Hampers Signature AK Bakery", "hampers-gift", "Hampers & gift", 145000, "/images/products/double-choco.webp", false, true],
  ];

  const products: AdminProductItem[] = productSeeds.map(
    ([name, categorySlug, categoryLabel, unitPrice, imageUrl, isBestSeller, isPublished], idx) => ({
      id: `10000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      version: (idx % 3) + 1,
      name,
      categorySlug,
      categoryLabel,
      unitPrice,
      imageUrl,
      isBestSeller,
      isPublished,
      updatedAt: wibIso(addDays(todayKey, -((idx % 7) + 1)), "14:10:00"),
    }),
  );

  const snackBoxSeeds: Array<[string, number, string[], boolean]> = [
    ["Paket 1 — Klasik Kantor", 18000, ["Bolu slice", "Roti manis", "Lemper", "Risol"], true],
    ["Paket 2 — Rapat Instansi", 20000, ["Pastel", "Onde-onde", "Sosis solo", "Muffin", "Lemper"], true],
    ["Paket 3 — Seminar Premium", 25000, ["Bolu slice", "Roti manis", "Lemper", "Risol mayo", "Air mineral"], true],
    ["Paket 4 — VIP Executive", 33000, ["Double Choco Salt Bread", "Pastel", "Sosis solo", "Muffin", "Air mineral"], false],
    ["Paket 5 — Hemat Pengajian", 16000, ["Roti coklat klasik", "Lemper", "Onde-onde", "Air mineral"], true],
    ["Paket 6 — Coffee Break Pagi", 22000, ["Original Salt Bread", "Bolu slice", "Risol mayo", "Kacang telur"], true],
    ["Paket 7 — Workshop Kampus", 19000, ["Choco Banana", "Pastel", "Sosis solo", "Air mineral"], true],
    ["Paket 8 — Signature Salt Bread", 28000, ["Garlic Butter Salt Bread", "Roti abon", "Brownies potong", "Air mineral"], true],
    ["Paket 9 — Sourdough Wellness", 35000, ["Cranberry Cheese Sourdough", "Pie buah", "Kroket kentang", "Jus kotak"], true],
    ["Paket 10 — Arisan Keluarga", 21000, ["Roti coklat keju", "Kue sus vla", "Lemper ayam", "Dadar gulung"], true],
    ["Paket 11 — Rapat Direksi", 38000, ["Smoke Beef Cheese Salt Bread", "Danish pastry", "Pie buah", "Kue sus vla", "Air mineral"], true],
    ["Paket 12 — Syukuran & Tahlilan", 17500, ["Roti mesis klasik", "Bolu gulung slice", "Pastel", "Air mineral"], true],
    ["Paket 13 — Pelatihan Seharian", 26000, ["Smoke Beef Personal Roll", "Muffin cokelat", "Sosis solo", "Kroket kentang", "Air mineral"], true],
    ["Paket 14 — Kids & School Event", 18500, ["Roti sosis sapi", "Choco Banana", "Donat mini", "Susu UHT mini"], false],
    ["Paket 15 — Gala & Tamu VVIP", 45000, ["Smoke Beef Sourdough", "Double Choco Salt Bread", "Pie buah segar", "Brownies panggang", "Teh kotak"], true],
  ];

  const snackBoxes: AdminSnackBoxItem[] = snackBoxSeeds.map(
    ([name, pricePerPiece, contents, isPublished], idx) => ({
      id: `20000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      version: idx < 3 ? 2 : 1,
      name,
      pricePerPiece,
      contents,
      imageUrl: null,
      isPublished,
      updatedAt: wibIso(addDays(todayKey, -((idx % 6) + 1)), "10:20:00"),
    }),
  );

  const snackItemSeeds: Array<[string, string | null, boolean]> = [
    ["Roti manis", "/images/products/roti-coklat.webp", true],
    ["Muffin cokelat", null, true],
    ["Bolu slice", null, true],
    ["Sosis Solo", null, true],
    ["Risol mayo", null, true],
    ["Pastel sayur", null, true],
    ["Lemper ayam", null, true],
    ["Onde-onde", null, false],
    ["Kue sus vla", null, true],
    ["Pie buah segar", null, true],
    ["Kroket kentang", null, true],
    ["Brownies potong", null, true],
    ["Dadar gulung", null, true],
    ["Bolu gulung slice", null, true],
    ["Donat mini glaze", null, false],
    ["Air mineral cup", null, true],
  ];

  const snackItems: AdminSnackItem[] = snackItemSeeds.map(
    ([name, imageUrl, isPublished], idx) => ({
      id: `21000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      version: 1,
      name,
      imageUrl,
      isPublished,
      updatedAt: wibIso(yesterdayKey, "10:15:00"),
    }),
  );

  const eventSeeds: Array<[string, string, number, number, number, boolean]> = [
    ["Bazar Bank Mega Syariah", "Gedung Smesco lantai 3, Jl. Jenderal Gatot Subroto Kav. 94, Jakarta Selatan", -1, 3, 30, true],
    ["Bazar Bank BJB", "Menara Bank BJB, Jl. Gatot Subroto Kav. 24, Jakarta Selatan", 4, 7, 2, true],
    ["Pekan UMKM Kemenkop", "Jl. H. R. Rasuna Said Kav. 3–4, Setiabudi, Jakarta Selatan", 14, 17, 1, false],
    ["Pop-Up Booth Cinere Bellevue", "Cinere Bellevue Mall Atrium Utama, Cinere, Kota Depok", -1, 2, 2, true],
    ["Bazar UMKM Lapangan Banteng", "Kompleks Lapangan Banteng Timur, Sawah Besar, Jakarta Pusat", 3, 6, 1, true],
    ["Ulang Tahun Jakarta Raya ke-70", "Aula Masyarakat 12, Jalan Bungur, Kebayoran Lama Utara, Jakarta Selatan", -300, -299, 1, true],
    ["Expo UMKM Kota Depok 2026", "Balai Kota Depok, Jl. Margonda Raya No. 54, Pancoran Mas, Kota Depok", -210, -207, 2, true],
    ["UI Entrepreneurship Bazaar 2026", "Balairung Universitas Indonesia, Pondok Cina, Beji, Kota Depok", -280, -278, 1, true],
    ["Pameran Pangan Olahan Kemenperin", "Plaza Industri Kemenperin, Jl. Gatot Subroto Kav. 52-53, Jakarta Selatan", -250, -247, 2, true],
    ["Bazar Ramadhan Margo City", "Margo City Main Atrium, Jl. Margonda Raya No. 358, Kota Depok", -265, -258, 1, true],
    ["Mandiri Culinary Friday", "Plaza Mandiri, Jl. Jenderal Gatot Subroto Kav. 36-38, Jakarta Selatan", -180, -178, 2, true],
    ["Pekan Koperasi Jakarta Selatan", "Kantor Wali Kota Jakarta Selatan, Jl. Prapanca Raya No. 9", -140, -138, 1, true],
    ["Healthy Lifestyle Expo Pondok Indah", "Pondok Indah Mall 2 Atrium, Kebayoran Lama, Jakarta Selatan", -105, -103, 1, false],
    ["Festival Kuliner Cinere", "Cinere Bellevue Suites, Jl. Merawan No. 23, Cinere, Kota Depok", -85, -83, 2, true],
    ["Telkom Landmark Culinary Day", "Telkom Landmark Tower, Jl. Gatot Subroto Kav. 52, Jakarta Selatan", -65, -63, 1, true],
    // 28 event tambahan yang sedang berlangsung (total 30 event berlangsung termasuk 2 event awal)
    ...Array.from({ length: 28 }, (_, i): [string, string, number, number, number, boolean] => {
      const venues: Array<[string, string]> = [
        ["Bazar Gedung BRI II", "Gedung BRI II Lobby Utama, Jl. Jenderal Sudirman Kav. 44-46, Jakarta Pusat"],
        ["Pop-Up Mall Kota Kasablanka", "Kota Kasablanka LG Floor, Jl. Casablanca Raya Kav. 88, Jakarta Selatan"],
        ["Bazar Menara Mandiri", "Menara Mandiri Lobby Selatan, Jl. Jenderal Sudirman Kav. 54-55, Jakarta Selatan"],
        ["Culinary Week Gandaria City", "Gandaria City Main Atrium, Jl. Sultan Iskandar Muda, Jakarta Selatan"],
        ["Bazar Pegawai Kementerian PUPR", "Halaman Gedung Utama Kementerian PUPR, Jl. Pattimura No. 20, Jakarta Selatan"],
        ["Pop-Up Booth Pesona Square", "Pesona Square Atrium Utama, Jl. Ir. H. Juanda No. 99, Kota Depok"],
        ["Bazar UMKM Cilandak Town Square", "Cilandak Town Square Corridor Tengah, Jl. TB Simatupang Kav. 17, Jakarta Selatan"],
        ["Festival Roti Pondok Indah Mall", "Pondok Indah Mall 1 North Skywalk, Kebayoran Lama, Jakarta Selatan"],
        ["Bazar Karyawan Bank Syariah Indonesia", "The Tower BSI Lobby, Jl. Jenderal Gatot Subroto Kav. 27, Jakarta Selatan"],
        ["Pop-Up Corner AEON Mall Tanjung Barat", "AEON Mall Tanjung Barat GF, Jl. Raya Tanjung Barat No. 163, Jakarta Selatan"],
        ["Bazar Kuliner Wisma BNI 46", "Wisma BNI 46 Food Court Plaza, Jl. Jenderal Sudirman Kav. 1, Jakarta Pusat"],
        ["Pekan UMKM Transpark Juanda", "Transpark Mall Juanda Atrium, Jl. Ir. H. Juanda, Bekasi Timur"],
        ["Pop-Up Booth Bintaro Jaya Xchange", "Bintaro Jaya Xchange Mall LG, Pondok Aren, Tangerang Selatan"],
        ["Bazar Instansi Kementerian Keuangan", "Gedung Djuanda I Kementerian Keuangan, Lapangan Banteng Timur, Jakarta Pusat"],
      ];
      const [baseTitle, location] = venues[i % venues.length]!;
      const batch = i < venues.length ? "" : ` · Seri ${Math.floor(i / venues.length) + 1}`;
      return [
        `${baseTitle}${batch}`,
        location,
        -(i % 3),
        1 + (i % 4),
        1,
        i % 9 !== 8,
      ];
    }),
  ];

  const events: AdminEventItem[] = eventSeeds.map(
    ([name, location, startOffset, endOffset, periodCount, isPublished], idx) => ({
      id: `30000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      version: idx < 5 ? 2 : 1,
      name,
      location,
      startsAt: wibIso(addDays(todayKey, startOffset), "00:00:00"),
      endsAt: wibIso(addDays(todayKey, endOffset), "00:00:00"),
      periodCount,
      imageUrl: null,
      isPublished,
      updatedAt: wibIso(addDays(todayKey, -((idx % 8) + 1)), "09:30:00"),
    }),
  );

  const feedbackSeeds: Array<
    [string, number, string, string, "PENDING" | "PUBLISHED" | "HIDDEN"]
  > = [
    ["Rina Wulandari · Kemenperin", 5, "Pesan 150 snack box untuk rapat kementerian, roti masih hangat dan pengemasan rapi tepat waktu.", "QR Event · Bazar Bank Mega Syariah", "PENDING"],
    ["Hendra Kusuma", 5, "Double Choco Salt Bread-nya lumer banget, anak-anak di rumah langsung habis dalam 10 menit.", "QR Event · Bazar Bank Mega Syariah", "PENDING"],
    ["Dian Puspitasari · PT Nusantara Energi", 5, "Sudah berkali-kali pesan snack box di sini. Selalu cocok karena rasanya enak dan beda dari yang lain.", "Website AK Bakery", "PUBLISHED"],
    ["Madiana Kartika Simanjuntak", 5, "Sourdoughnya enak, roti manisnya juga. Harga sesuai dengan kualitas.", "QR Event · Expo UMKM Kota Depok", "PUBLISHED"],
    ["Anonim", 4, "Enak tapi antrean booth pas jam istirahat agak ramai.", "QR Event · Expo UMKM Kota Depok", "HIDDEN"],
    ["Sarah Oktaviana · Divisi Umum", 5, "Pelayanannya ramah, dan kualitas produknya konsisten baik. Sangat direkomendasikan.", "Media Sosial (Instagram)", "PUBLISHED"],
    ["Fajar Pratama · Bank Mega Syariah", 5, "Coba di booth Bazar Smesco, langsung repeat order Milk Cheese Loaf untuk keluarga di rumah.", "QR Event · Bazar Bank Mega Syariah", "PUBLISHED"],
    ["Lestari Handayani · Universitas Indonesia", 5, "Panitia seminar kami puas sekali dengan Paket 3. Isiannya mengenyangkan dan elegan.", "Website AK Bakery", "PUBLISHED"],
    ["Budi Santoso", 5, "Roti tawar susu dan cranberry loaf-nya empuk tanpa pengawet, aman buat sarapan anak.", "QR Event · Pop-Up Booth Cinere Bellevue", "PENDING"],
    ["Nabila Azzahra · Bank BJB", 5, "Garlic Butter Salt Bread harum banget! Setiap bazar pasti antre paling depan.", "QR Event · Bazar Bank BJB", "PUBLISHED"],
    ["Yusuf Maulana · PT Adhi Karya", 5, "Respon admin WhatsApp cepat, invoice resmi langsung disiapkan untuk keperluan SPJ.", "Website AK Bakery", "PUBLISHED"],
    ["Siti Rahma · RS Cinere", 5, "Pesan 120 snack box custom untuk akreditasi rumah sakit, semua dokter memuji rasa bolunya.", "Media Sosial (Instagram)", "PENDING"],
    ["Andi Wijaya", 4, "Sering beli Choco Banana di Transmart Cilandak, teksturnya lembut sampai besok pagi.", "Transmart Cilandak", "PUBLISHED"],
    ["Dewi Anggraini · Kemenkop UKM", 5, "Produk UMKM lokal dengan kualitas sekelas bakery hotel. Packaging rapi dan higienis.", "QR Event · Pekan UMKM Kemenkop", "PUBLISHED"],
    ["Bagus Triyono", 3, "Varian strawberry cheese sempat habis di siang hari, semoga stoknya ditambah lagi.", "QR Event · Bazar Bank Mega Syariah", "HIDDEN"],
    ["Kartika Sari · SMA Negeri Depok", 5, "Langganan konsumsi rapat komite sekolah. Bisa pilih isian custom sesuai anggaran.", "Website AK Bakery", "PUBLISHED"],
  ];

  const feedbacks: AdminFeedbackItem[] = feedbackSeeds.map(
    ([customerName, rating, quote, sourceLabel, publicationStatus], idx) => ({
      id: `40000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      version: publicationStatus === "PENDING" ? 1 : 2,
      customerName,
      rating,
      quote,
      sourceLabel,
      submittedAt: wibIso(addDays(todayKey, -idx), "10:15:00"),
      publicationStatus,
      moderatedBy: publicationStatus === "PENDING" ? null : "Nadia Kartika",
      moderatedAt:
        publicationStatus === "PENDING"
          ? null
          : wibIso(addDays(todayKey, -idx), "14:20:00"),
    }),
  );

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
