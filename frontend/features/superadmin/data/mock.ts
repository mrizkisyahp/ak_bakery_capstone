import type {
  ConsignmentBranch,
  OwnerProfile,
  SalesChannel,
  SuperadminAuditLog,
  SuperadminEvent,
  SuperadminExpense,
  SuperadminFaq,
  SuperadminFeedbackLink,
  SuperadminHeroSlide,
  SuperadminIncome,
  SuperadminProduct,
  SuperadminSnackBox,
  SuperadminSnackItem,
  SuperadminStockDelivery,
  SuperadminTestimonial,
  SuperadminUser,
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

export const OWNER_MOCK_PROFILE: OwnerProfile = {
  id: "a1b2c3d4-0001-4000-8000-000000000001",
  fullName: "Rina Adiskirani",
  username: "owner.ak",
  email: "owner@akbakery.id",
  phoneNumber: "0812-8800-1910",
  address: "Jl. Margonda Raya No. 88, Beji, Kota Depok, Jawa Barat",
  role: "SUPERADMIN",
};

export const PRODUCT_CATEGORY_OPTIONS = [
  { slug: "salt-bread", label: "Salt bread" },
  { slug: "roti-manis", label: "Roti manis" },
  { slug: "sourdough", label: "Sourdough" },
  { slug: "roti-tawar", label: "Roti tawar" },
  { slug: "roti-gulung", label: "Roti gulung" },
  { slug: "bolu-cake", label: "Bolu & cake" },
  { slug: "pastry-pie", label: "Pastry & pie" },
  { slug: "kue-tradisional", label: "Kue tradisional" },
  { slug: "hampers-gift", label: "Hampers & gift" },
  { slug: "roti-gurih", label: "Roti gurih" },
] as const;

export const EXPENSE_CATEGORIES = [
  "Bahan Baku",
  "Kemasan & Box",
  "Sewa Booth Event",
  "Operasional SPG",
  "Transportasi & Kirim",
  "Utilitas & Produksi",
  "Lainnya",
] as const;

export interface SuperadminInitialMockData {
  todayKey: string;
  profile: OwnerProfile;
  heroSlides: SuperadminHeroSlide[];
  products: SuperadminProduct[];
  snackBoxes: SuperadminSnackBox[];
  snackItems: SuperadminSnackItem[];
  testimonials: SuperadminTestimonial[];
  feedbackLinks: SuperadminFeedbackLink[];
  faqs: SuperadminFaq[];
  incomes: SuperadminIncome[];
  expenses: SuperadminExpense[];
  events: SuperadminEvent[];
  consignmentBranches: ConsignmentBranch[];
  stockDeliveries: SuperadminStockDelivery[];
  users: SuperadminUser[];
  auditLogs: SuperadminAuditLog[];
}

export function buildSuperadminMockData(
  now: Date = new Date(),
): SuperadminInitialMockData {
  const todayKey = getJakartaDateKey(now);
  const yesterdayKey = addDays(todayKey, -1);
  const twoDaysAgo = addDays(todayKey, -2);

  const heroSlideSeeds: Array<[string, string, string | null, boolean]> = [
    ["Poster Promo Snack Box & Double Choco", "Poster promo snack box dan roti Double Choco AK Bakery", "/images/hero/double-choco.webp", true],
    ["Poster Garlic Cheese & Roti Hangat Harian", "Poster promo roti Garlic Cheese AK Bakery", "/images/hero/garlic-cheese.webp", true],
    ["Draft Poster Promo Bazar Akhir Pekan", "Poster promo bazar akhir pekan AK Bakery", "/images/products/smoke-beef-sourdough.webp", false],
    ["Banner Paket Seminar & Rapat Kantor 100+ Box", "Layanan pengantaran gratis mulai 100 box area Depok dan Jakarta", "/images/products/choco-banana.webp", true],
    ["Koleksi Sourdough Ragi Alami AK Kitchen", "Sourdough Cranberry Cheese dan Smoke Beef panggang segar setiap pagi", "/images/products/cranberry-cheese.webp", true],
    ["Menu Roti Tawar Keluarga Tanpa Pengawet", "Milk Cheese Loaf dan Black Cranberry Loaf untuk sarapan sehat", "/images/products/roti-milk-cheese-loaf.webp", true],
    ["Edisi Hampers & Hantaran Korporat", "Paket hantaran elegan khas AK Bakery untuk rekan bisnis", "/images/products/black-cranberry-loaf.webp", false],
    ["Jadwal Booth Bazar Smesco Minggu Ini", "Kunjungi booth AK Bakery di Gedung Smesco lantai 3", "/images/products/original-salt-bread.webp", true],
    ["Promo Bundling 4 Salt Bread Favorit", "Paket hemat 4 varian Salt Bread panggang hangat", "/images/products/smoke-beef-cheese-salt-bread.webp", false],
    ["Varian Roti Gulung Personal untuk Coffee Break", "Strawberry Cheese Roll dan Smoke Beef Personal Roll", "/images/products/smoke-beef-personal.webp", true],
    ["Bolu Whole Chocochips Spesial Akhir Pekan", "Bolu mentega tabur chocochips renyah untuk keluarga", "/images/products/whole-chocochips.webp", false],
    ["Ketersediaan Produk di Transmart Cilandak & Depok", "Temukan roti segar AK Bakery di rak bakery Transmart terdekat", "/images/products/roti-coklat-keju.webp", true],
    ["Custom Snack Box Mulai Rp 16.000 per Box", "Susun kombinasi roti dan kue tradisional sesuai anggaran acara", "/images/products/roti-abon.webp", false],
    ["Pesan Cepat via WhatsApp Resmi AK Bakery", "Konsultasi pesanan B2B dan pengiriman terjadwal", "/images/products/garlic-bread.webp", false],
    ["Draft Poster Ramadhan & Lebaran 2027", "Persiapan katalog hampers musiman AK Bakery", "/images/products/raisin-cheese-loaf.webp", false],
  ];

  const heroSlides: SuperadminHeroSlide[] = heroSlideSeeds.map(
    ([title, altText, imageUrl, isPublished], idx) => ({
      id: `05000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      version: idx < 2 ? 2 : 1,
      title,
      altText,
      imageUrl,
      sortOrder: idx + 1,
      isPublished,
      updatedAt: wibIso(addDays(todayKey, -(idx + 1)), "10:00:00"),
    }),
  );

  // 20 produk dengan variasi harga & HPP realistis (bagus untuk pengujian tabel & ECharts Quadrant Chart)
  const productSeeds: Array<
    [string, string, string, number, number, string, string, string, boolean, boolean, boolean]
  > = [
    ["Double Choco Salt Bread", "salt-bread", "Salt bread", 16000, 7600, "Tepung protein tinggi, butter salted, dark chocolate ganache", "Salt bread renyah di luar dengan isian dark chocolate lumer khas AK Bakery.", "/images/products/double-choco.webp", true, true, true],
    ["Original Salt Bread", "salt-bread", "Salt bread", 10000, 5600, "Tepung protein tinggi, butter New Zealand, garam laut halus", "Roti mentega lembut dengan dasar renyah dan aroma gurih butter.", "/images/products/original-salt-bread.webp", true, true, true],
    ["Garlic Butter Salt Bread", "salt-bread", "Salt bread", 12000, 5800, "Tepung protein tinggi, mentega bawang putih panggang, peterseli", "Salt bread berbalut olesan garlic butter harum yang gurih.", "/images/products/garlic-bread.webp", true, false, true],
    ["Smoke Beef Cheese Salt Bread", "salt-bread", "Salt bread", 17000, 8200, "Butter salted, smoked beef halal, keju cheddar meleleh", "Salt bread premium dengan isian smoked beef dan lelehan keju.", "/images/products/smoke-beef-cheese-salt-bread.webp", true, true, true],
    ["Choco Banana", "roti-manis", "Roti manis", 9000, 5200, "Pisang raja matang, cokelat filling, adonan roti manis susu", "Perpaduan klasik pisang raja manis dan cokelat lembut favorit keluarga.", "/images/products/choco-banana.webp", true, true, true],
    ["Roti Coklat Klasik", "roti-manis", "Roti manis", 8000, 4900, "Tepung terigu, cokelat klasik, susu segar", "Roti manis isian cokelat klasik cocok untuk sarapan dan snack box.", "/images/products/roti-coklat.webp", true, false, true],
    ["Roti Coklat Keju", "roti-manis", "Roti manis", 11000, 5700, "Cokelat meses, keju cheddar parut, roti susu lembut", "Dua isian favorit cokelat dan keju cheddar melimpah.", "/images/products/roti-coklat-keju.webp", true, false, true],
    ["Roti Mesis Klasik", "roti-manis", "Roti manis", 9000, 4400, "Buttercream ringan, cokelat meses premium", "Roti manis jadul lembut dengan taburan meses melimpah.", "/images/products/roti-mesis.webp", true, false, true],
    ["Roti Abon Sapi", "roti-gurih", "Roti gurih", 11000, 6200, "Abon sapi manis-gurih, mayones spesial, wijen sangrai", "Roti manis empuk dengan taburan abon sapi melimpah.", "/images/products/roti-abon.webp", true, false, true],
    ["Roti Sosis Sapi", "roti-gurih", "Roti gurih", 10000, 5900, "Sosis sapi halal panggang, saus tomat, oregano", "Roti gurih praktis untuk bekal anak dan paket rapat.", "/images/products/roti-sosis.webp", true, false, true],
    ["Smoke Beef Sourdough", "sourdough", "Sourdough", 18000, 8900, "Ragi alami sourdough, daging asap halal, keju cheddar", "Sourdough fermentasi alami dengan isian smoke beef dan keju gurih.", "/images/products/smoke-beef-sourdough.webp", true, false, true],
    ["Cranberry Cheese Sourdough", "sourdough", "Sourdough", 15000, 7100, "Ragi alami sourdough, cranberry kering, cream cheese", "Asam-manis cranberry dan gurih cream cheese dalam balutan sourdough.", "/images/products/cranberry-cheese.webp", true, false, true],
    ["Cranberry Choco Sourdough", "sourdough", "Sourdough", 19000, 9200, "Ragi alami sourdough, dark chocolate, cranberry kering", "Sourdough artisanal dengan paduan cokelat pekat dan buah cranberry.", "/images/products/cranberry-choco-sourdough.webp", true, false, true],
    ["Milk Cheese Loaf", "roti-tawar", "Roti tawar", 24000, 12800, "Susu segar, potongan keju cheddar, mentega tawar", "Roti tawar susu empuk dengan lelehan keju di setiap irisan.", "/images/products/roti-milk-cheese-loaf.webp", true, false, true],
    ["Black Cranberry Loaf", "roti-tawar", "Roti tawar", 26000, 15200, "Charcoal food grade, cranberry kering, tepung gandum pilihan", "Loaf lembut berwarna hitam alami dengan taburan buah cranberry.", "/images/products/black-cranberry-loaf.webp", true, false, false],
    ["Raisin Cheese Loaf", "roti-tawar", "Roti tawar", 24000, 13400, "Kismis pilihan, keju cheddar, susu segar", "Roti tawar lembut dengan taburan kismis manis dan keju gurih.", "/images/products/raisin-cheese-loaf.webp", true, false, true],
    ["Smoke Beef Loaf", "roti-tawar", "Roti tawar", 28000, 14900, "Smoked beef halal, keju parut, butter", "Roti tawar gurih berlapis smoked beef cocok untuk sarapan keluarga.", "/images/products/roti-smoke-beef-loaf.webp", true, false, true],
    ["Strawberry Cheese Roll", "roti-gulung", "Roti gulung", 12000, 5600, "Selai stroberi homemade, cream cheese lembut, roti gulung susu", "Rasa segar selai stroberi berpadu cream cheese lembut.", "/images/products/strawberry-cheese.webp", false, false, false],
    ["Smoke Beef Personal Roll", "roti-gulung", "Roti gulung", 14000, 6800, "Roti gulung susu, smoked beef, saus keju", "Roti gulung gurih ukuran personal favorit acara seminar.", "/images/products/smoke-beef-personal.webp", true, false, true],
    ["Whole Chocochips Bolu", "bolu-cake", "Bolu & cake", 38000, 17500, "Tepung pilihan, telur omega, butter, chocochips panggang", "Bolu mentega lembut bertabur chocochips renyah.", "/images/products/whole-chocochips.webp", true, false, true],
    ["Danish Butter Pastry", "pastry-pie", "Pastry & pie", 15000, 7400, "Pastry berlapis butter, gula aren organik", "Pastry renyah berlapis mentega harum untuk teman kopi.", "/images/products/original-salt-bread.webp", true, false, true],
    ["Lemper Ayam Spesial", "kue-tradisional", "Kue tradisional", 7500, 4100, "Beras ketan pulen, suwiran ayam bumbu rempah", "Lemper ayam tradisional gurih bungkus daun pisang.", "/images/products/roti-abon.webp", true, false, true],
    ["Hampers Signature AK Bakery", "hampers-gift", "Hampers & gift", 145000, 74000, "4 salt bread pilihan, 1 milk cheese loaf, kartu ucapan", "Paket hantaran eksklusif untuk rekan bisnis dan hari raya.", "/images/products/double-choco.webp", true, false, true],
  ];

  const products: SuperadminProduct[] = productSeeds.map(
    ([name, categorySlug, categoryLabel, unitPrice, hpp, composition, description, imageUrl, isAvailable, isBestSeller, isPublished], idx) => ({
      id: `10000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      version: (idx % 4) + 1,
      name,
      categorySlug,
      categoryLabel,
      unitPrice,
      hpp,
      composition,
      description,
      imageUrl,
      isAvailable,
      isBestSeller,
      isPublished,
      updatedAt: wibIso(addDays(todayKey, -((idx % 7) + 1)), "14:20:00"),
    }),
  );

  const snackBoxSeeds: Array<[string, number, number, string[], string, boolean]> = [
    ["Paket 1 — Klasik Kantor", 18000, 2200, ["Bolu slice", "Roti manis", "Lemper", "Risol"], "Pilihan ekonomis dan rapi untuk rapat rutin kantor.", true],
    ["Paket 2 — Rapat Instansi", 20000, 2500, ["Pastel", "Onde-onde", "Sosis solo", "Muffin", "Lemper"], "Kombinasi 5 kue manis dan gurih untuk seminar setengah hari.", true],
    ["Paket 3 — Seminar Premium", 25000, 3000, ["Bolu slice", "Roti manis", "Lemper", "Risol mayo", "Air mineral"], "Paket lengkap dengan kemasan kraft premium dan air mineral.", true],
    ["Paket 4 — VIP Executive", 33000, 3800, ["Double Choco Salt Bread", "Pastel", "Sosis solo", "Muffin", "Air mineral"], "Paket unggulan untuk tamu pimpinan dan acara seremonial.", false],
    ["Paket 5 — Hemat Pengajian", 16000, 2000, ["Roti coklat klasik", "Lemper", "Onde-onde", "Air mineral"], "Paket ramah anggaran untuk pengajian dan kegiatan warga.", true],
    ["Paket 6 — Coffee Break Pagi", 22000, 2600, ["Original Salt Bread", "Bolu slice", "Risol mayo", "Kacang telur"], "Cocok untuk coffee break pagi perusahaan.", true],
    ["Paket 7 — Workshop Kampus", 19000, 2300, ["Choco Banana", "Pastel", "Sosis solo", "Air mineral"], "Favorit panitia seminar kampus dan pelatihan mahasiswa.", true],
    ["Paket 8 — Signature Salt Bread", 28000, 3200, ["Garlic Butter Salt Bread", "Roti abon", "Brownies potong", "Air mineral"], "Menonjolkan produk unggulan salt bread AK Bakery.", true],
    ["Paket 9 — Sourdough Wellness", 35000, 3900, ["Cranberry Cheese Sourdough", "Pie buah", "Kroket kentang", "Jus kotak"], "Menu lebih ringan dan sehat untuk rapat eksekutif.", true],
    ["Paket 10 — Arisan Keluarga", 21000, 2400, ["Roti coklat keju", "Kue sus vla", "Lemper ayam", "Dadar gulung"], "Kombinasi manis-gurih klasik untuk acara keluarga.", true],
    ["Paket 11 — Rapat Direksi", 38000, 4200, ["Smoke Beef Cheese Salt Bread", "Danish pastry", "Pie buah", "Kue sus vla", "Air mineral"], "Presentasi eksklusif dengan kotak hardbox rapi.", true],
    ["Paket 12 — Syukuran & Tahlilan", 17500, 2100, ["Roti mesis klasik", "Bolu gulung slice", "Pastel", "Air mineral"], "Pilihan hantaran syukuran dengan porsi pas.", true],
    ["Paket 13 — Pelatihan Seharian", 26000, 3000, ["Smoke Beef Personal Roll", "Muffin cokelat", "Sosis solo", "Kroket kentang", "Air mineral"], "Porsi mengenyangkan untuk peserta pelatihan penuh.", true],
    ["Paket 14 — Kids & School Event", 18500, 2200, ["Roti sosis sapi", "Choco Banana", "Donat mini", "Susu UHT mini"], "Disukai anak-anak untuk kunjungan sekolah & lomba.", false],
    ["Paket 15 — Gala & Tamu VVIP", 45000, 5000, ["Smoke Beef Sourdough", "Double Choco Salt Bread", "Pie buah segar", "Brownies panggang", "Teh kotak"], "Paket termewah AK Bakery untuk tamu kehormatan.", true],
  ];

  const snackBoxes: SuperadminSnackBox[] = snackBoxSeeds.map(
    ([name, pricePerPiece, packagingCost, contents, description, isPublished], idx) => ({
      id: `20000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      version: idx < 3 ? 2 : 1,
      name,
      pricePerPiece,
      packagingCost,
      contents,
      description,
      imageUrl:
        idx === 0
          ? "/images/products/roti-coklat.webp"
          : idx === 1
            ? "/images/products/smoke-beef-personal.webp"
            : null,
      isPublished,
      updatedAt: wibIso(addDays(todayKey, -((idx % 6) + 1)), "10:15:00"),
    }),
  );

  const snackItemSeeds: Array<[string, number, string | null, boolean]> = [
    ["Roti manis", 4500, "/images/products/roti-coklat.webp", true],
    ["Muffin cokelat", 4800, null, true],
    ["Bolu slice", 3800, null, true],
    ["Sosis Solo", 4200, null, true],
    ["Risol mayo", 4000, null, true],
    ["Pastel sayur", 4000, null, true],
    ["Lemper ayam", 3900, null, true],
    ["Onde-onde", 3500, null, false],
    ["Kue sus vla", 4100, null, true],
    ["Pie buah segar", 4900, null, true],
    ["Kroket kentang", 4300, null, true],
    ["Brownies potong", 4600, null, true],
    ["Dadar gulung", 3400, null, true],
    ["Bolu gulung slice", 4200, null, true],
    ["Donat mini glaze", 3700, null, false],
    ["Air mineral cup", 1200, null, true],
  ];

  const snackItems: SuperadminSnackItem[] = snackItemSeeds.map(
    ([name, unitCost, imageUrl, isPublished], idx) => ({
      id: `21000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      version: 1,
      name,
      unitCost,
      imageUrl,
      isPublished,
      updatedAt: wibIso(yesterdayKey, "10:15:00"),
    }),
  );

  const testimonialSeeds: Array<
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

  const testimonials: SuperadminTestimonial[] = testimonialSeeds.map(
    ([customerName, rating, quote, sourceLabel, publicationStatus], idx) => ({
      id: `40000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      version: publicationStatus === "PENDING" ? 1 : 2,
      customerName,
      rating,
      quote,
      sourceLabel,
      submittedAt: wibIso(addDays(todayKey, -idx), "10:12:00"),
      publicationStatus,
      moderatedBy: publicationStatus === "PENDING" ? null : "Nadia Kartika",
      moderatedAt:
        publicationStatus === "PENDING"
          ? null
          : wibIso(addDays(todayKey, -idx), "14:20:00"),
    }),
  );

  // 15 FAQ (mencakup SYNCED, PENDING, dan FAILED dengan latestSyncJob untuk uji tombol Retry)
  const faqSeeds: Array<[string, string, boolean, "SYNCED" | "PENDING" | "FAILED", string | null]> = [
    ["Apakah seluruh produk AK Bakery sudah bersertifikat halal?", "Ya, seluruh roti dan snack box AK Bakery dibuat dari bahan baku bersertifikat halal tanpa pengawet buatan.", true, "SYNCED", null],
    ["Bagaimana ketentuan pengantaran dan batas waktu pesan Snack Box?", "Minimal pengantaran 100 box; di bawah 100 box pick up di AK Kitchen. Maksimal 500 box. Pesanan > 200 box maksimal H-2, di bawah 100 box masih bisa H-1.", true, "SYNCED", null],
    ["Berapa lama daya tahan roti AK Bakery di suhu ruang?", "Karena tanpa pengawet, roti manis dan salt bread sebaiknya dinikmati dalam 2 hari di suhu ruang atau dipanaskan 2–3 menit di oven/air fryer.", true, "SYNCED", null],
    ["Apakah instansi bisa meminta invoice resmi dan faktur pesanan?", "Bisa. Saat menghubungi WhatsApp AK Bakery (+62-899-7935-662), sebutkan nama instansi agar tim kami menyiapkan invoice resmi.", true, "PENDING", null],
    ["Apakah tersedia layanan pengiriman luar Jabodetabek?", "Saat ini pengantaran menjangkau Depok dan Jabodetabek demi menjaga kesegaran produk.", false, "SYNCED", null],
    ["Apakah bisa memesan Snack Box dengan isian custom sesuai anggaran?", "Bisa. Pelanggan dapat memilih kombinasi item snack box dan roti katalog melalui fitur custom di halaman Snack Box lalu konfirmasi via WhatsApp.", true, "FAILED", "Timeout saat menghubungkan ke AI-Service RAG (port 8000)."],
    ["Di mana lokasi central kitchen AK Bakery untuk pengambilan pesanan?", "AK Kitchen berlokasi di Jl. Raya Meruyung, Cinere, Kota Depok. Titik peta tersedia di bagian Lokasi pada halaman utama.", true, "SYNCED", null],
    ["Apakah roti AK Bakery tersedia di supermarket atau retail modern?", "Ya, beberapa varian unggulan tersedia rutin di Transmart Cilandak dan Transmart Depok.", true, "SYNCED", null],
    ["Metode pembayaran apa saja yang diterima untuk pesanan B2B?", "Kami menerima Transfer Bank resmi, QRIS, serta pembayaran tunai saat pengambilan langsung di dapur.", true, "SYNCED", null],
    ["Apakah diperlukan DP (uang muka) untuk pesanan di atas 100 box?", "Ya, DP 50% diperlukan maksimal H-2 untuk mengunci slot produksi dapur dan armada pengantaran.", true, "PENDING", null],
    ["Apakah AK Bakery melayani paket hampers untuk hari raya dan korporat?", "Tersedia. Kami menyediakan Hampers Signature berisi salt bread dan roti loaf lengkap dengan kartu ucapan custom.", true, "SYNCED", null],
    ["Bagaimana cara mengetahui jadwal bazar atau pop-up booth terdekat?", "Buka halaman Jadwal Event di website ini untuk melihat kalender 7 hari kegiatan booth AK Bakery beserta lokasinya.", true, "SYNCED", null],
    ["Apakah sourdough AK Bakery menggunakan ragi komersial?", "Sourdough kami menggunakan starter ragi alami dengan fermentasi lambat sehingga teksturnya kenyal dan lebih ramah di lambung.", true, "FAILED", "Qdrant collection upsert gagal karena koneksi jaringan sementara."],
    ["Apakah tersedia menu bebas kacang atau rendah gula?", "Beberapa produk seperti Original Salt Bread, Garlic Butter Salt Bread, dan Milk Cheese Loaf dibuat tanpa kacang. Hubungi admin untuk kebutuhan diet khusus.", true, "SYNCED", null],
    ["Jam berapa operasional layanan WhatsApp admin AK Bakery?", "Admin melayani konsultasi dan pemesanan setiap hari pukul 07.00 hingga 20.00 WIB.", true, "SYNCED", null],
  ];

  const faqs: SuperadminFaq[] = faqSeeds.map(
    ([question, answer, isActive, syncStatus, lastError], idx) => ({
      id: `50000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      version: (idx % 3) + 1,
      question,
      answer,
      isActive,
      syncStatus,
      latestSyncJob:
        syncStatus === "SYNCED"
          ? null
          : {
              id: `55000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
              entityId: `50000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
              operation: "UPSERT" as const,
              status: syncStatus,
              attemptCount: syncStatus === "FAILED" ? 3 : 1,
              lastError,
              nextRetryAt: null,
              updatedAt: wibIso(todayKey, "08:45:00"),
            },
      createdAt: wibIso(addDays(todayKey, -(idx + 5)), "09:00:00"),
      updatedAt: wibIso(addDays(todayKey, -idx), "11:20:00"),
    }),
  );

  // 15 staff users (1 Owner, 3 Admin, 11 SPG)
  const userSeeds: Array<[string, string, string, string, string, "SUPERADMIN" | "ADMIN" | "SPG", boolean, boolean]> = [
    [OWNER_MOCK_PROFILE.fullName, OWNER_MOCK_PROFILE.username, OWNER_MOCK_PROFILE.email, OWNER_MOCK_PROFILE.phoneNumber, OWNER_MOCK_PROFILE.address, "SUPERADMIN", true, false],
    ["Nadia Kartika", "nadia.admin", "nadia.admin@akbakery.id", "0813-7720-9410", "Jl. Margonda Raya No. 112, Beji, Kota Depok", "ADMIN", true, false],
    ["Caitlin Aurelia", "caitlin.spg", "caitlin.spg@akbakery.id", "0857-1190-4421", "Jl. Kemakmuran No. 14, Sukmajaya, Kota Depok", "SPG", true, false],
    ["Liza Pratiwi", "liza.baru", "liza.spg@akbakery.id", "0819-4432-8871", "Jl. Nusantara Raya No. 27, Pancoran Mas, Kota Depok", "SPG", true, true],
    ["Dinda Rahmawati", "dinda.nonaktif", "dinda.spg@akbakery.id", "0856-9012-3318", "Jl. Raya Sawangan No. 45, Kota Depok", "SPG", false, false],
    ["Aulia Ramadhani", "aulia.admin", "aulia.admin@akbakery.id", "0812-6610-2201", "Jl. Juanda No. 21, Sukmajaya, Kota Depok", "ADMIN", true, false],
    ["Bagus Setiawan", "bagus.admin", "bagus.admin@akbakery.id", "0815-8831-7720", "Jl. Cinere Raya No. 64, Cinere, Kota Depok", "ADMIN", true, false],
    ["Putri Maharani", "putri.spg", "putri.spg@akbakery.id", "0852-9103-4412", "Jl. Tole Iskandar No. 9, Cilodong, Kota Depok", "SPG", true, false],
    ["Salsa Nabila", "salsa.spg", "salsa.spg@akbakery.id", "0878-4120-5590", "Jl. Raya Bogor KM 31, Cimanggis, Kota Depok", "SPG", true, false],
    ["Rani Kusumawati", "rani.spg", "rani.spg@akbakery.id", "0813-5521-8892", "Jl. Limo Raya No. 12, Limo, Kota Depok", "SPG", true, false],
    ["Tiara Puspita", "tiara.spg", "tiara.spg@akbakery.id", "0858-7712-3044", "Jl. Lenteng Agung No. 88, Jakarta Selatan", "SPG", true, false],
    ["Mega Wulandari", "mega.spg", "mega.spg@akbakery.id", "0821-9045-1182", "Jl. Cilandak KKO No. 19, Jakarta Selatan", "SPG", true, true],
    ["Fanny Oktavia", "fanny.spg", "fanny.spg@akbakery.id", "0812-3349-7120", "Jl. Jagakarsa Raya No. 33, Jakarta Selatan", "SPG", true, false],
    ["Shinta Dewi", "shinta.spg", "shinta.spg@akbakery.id", "0857-8821-0094", "Jl. Pasar Minggu No. 72, Jakarta Selatan", "SPG", false, false],
    ["Yuni Kartika", "yuni.spg", "yuni.spg@akbakery.id", "0819-6634-2188", "Jl. Kukusan Raya No. 5, Beji, Kota Depok", "SPG", true, false],
  ];

  const users: SuperadminUser[] = userSeeds.map(
    ([fullName, username, email, phoneNumber, address, role, isActive, mustChangePassword], idx) => ({
      id:
        idx === 0
          ? OWNER_MOCK_PROFILE.id
          : idx === 1
            ? "b2c3d4e5-0002-4000-8000-000000000002"
            : idx === 2
              ? "c3d4e5f6-0003-4000-8000-000000000003"
              : idx === 3
                ? "d4e5f6a7-0004-4000-8000-000000000004"
                : idx === 4
                  ? "e5f6a7b8-0005-4000-8000-000000000005"
                  : `f0000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      version: (idx % 3) + 1,
      fullName,
      username,
      email,
      phoneNumber,
      address,
      role,
      isActive,
      mustChangePassword,
      lastActiveAt: mustChangePassword
        ? null
        : wibIso(addDays(todayKey, -(idx % 10)), "10:30:00"),
      createdAt: wibIso(addDays(todayKey, -(idx * 5 + 1)), "08:30:00"),
    }),
  );

  // 15 Events (termasuk event aktif, mendatang, dan selesai + penugasan SPG)
  const eventSeeds: Array<[string, string, string, number, number, boolean, number]> = [
    ["Bazar Bank Mega Syariah", "Bazar kuliner dan UMKM karyawan di lobby dan lantai 3 Gedung Smesco.", "Gedung Smesco lantai 3, Jl. Jenderal Gatot Subroto Kav. 94, Jakarta Selatan", -1, 3, true, 972000],
    ["Pop-Up Booth Cinere Bellevue", "Booth harian AK Bakery di atrium utama Cinere Bellevue Mall.", "Cinere Bellevue Mall Atrium Utama, Cinere, Kota Depok", -1, 2, true, 845000],
    ["Bazar Bank BJB", "Bazar bulanan karyawan dan nasabah di Menara Bank BJB.", "Menara Bank BJB, Jl. Gatot Subroto Kav. 24, Jakarta Selatan", 4, 7, true, 0],
    ["Bazar UMKM Lapangan Banteng", "Pekan kuliner UMKM Jakarta Pusat di Lapangan Banteng Timur.", "Kompleks Lapangan Banteng Timur, Sawah Besar, Jakarta Pusat", 3, 6, true, 0],
    ["Pekan UMKM Kemenkop", "Pameran produk UMKM binaan Kementerian Koperasi dan UKM.", "Jl. H. R. Rasuna Said Kav. 3–4, Setiabudi, Jakarta Selatan", 14, 17, false, 0],
    ["Expo UMKM Kota Depok 2026", "Pameran kuliner unggulan Kota Depok di halaman Balai Kota.", "Balai Kota Depok, Jl. Margonda Raya No. 54, Pancoran Mas, Kota Depok", -45, -42, true, 3480000],
    ["Ulang Tahun Jakarta Raya ke-70", "Perayaan warga dan bazar UMKM Jakarta Selatan.", "Aula Masyarakat 12, Jalan Bungur, Kebayoran Lama Utara, Jakarta Selatan", -90, -89, true, 2240000],
    ["UI Entrepreneurship Bazaar 2026", "Bazar kewirausahaan mahasiswa & UMKM mitra Universitas Indonesia.", "Balairung Universitas Indonesia, Pondok Cina, Beji, Kota Depok", -72, -70, true, 2890000],
    ["Pameran Pangan Olahan Kemenperin", "Pameran produk pangan olahan halal di Plaza Industri Kemenperin.", "Plaza Industri Kemenperin, Jl. Gatot Subroto Kav. 52-53, Jakarta Selatan", -60, -57, true, 3150000],
    ["Bazar Ramadhan Margo City", "Bazar takjil & hampers roti unggulan di Atrium Margo City.", "Margo City Main Atrium, Jl. Margonda Raya No. 358, Kota Depok", -110, -103, true, 5420000],
    ["Mandiri Culinary Friday", "Bazar kuliner rutin karyawan Plaza Mandiri Sudirman.", "Plaza Mandiri, Jl. Jenderal Gatot Subroto Kav. 36-38, Jakarta Selatan", -36, -34, true, 1980000],
    ["Pekan Koperasi Jakarta Selatan", "Pameran koperasi dan UMKM kuliner binaan Wali Kota Jakarta Selatan.", "Kantor Wali Kota Jakarta Selatan, Jl. Prapanca Raya No. 9", -28, -26, true, 1760000],
    ["Healthy Lifestyle Expo Pondok Indah", "Pameran gaya hidup sehat menampilkan lini sourdough alami AK Bakery.", "Pondok Indah Mall 2 Atrium, Kebayoran Lama, Jakarta Selatan", -22, -20, false, 2610000],
    ["Festival Kuliner Cinere", "Festival kuliner tahunan warga Cinere dan Depok Barat.", "Cinere Bellevue Suites, Jl. Merawan No. 23, Cinere, Kota Depok", -16, -14, true, 2940000],
    ["Telkom Landmark Culinary Day", "Bazar karyawan Telkom Group di area lobby utama.", "Telkom Landmark Tower, Jl. Gatot Subroto Kav. 52, Jakarta Selatan", -10, -8, true, 2410000],
    // 28 event tambahan yang sedang berlangsung (total 30 event berlangsung termasuk 2 event awal)
    ...Array.from({ length: 28 }, (_, i): [string, string, string, number, number, boolean, number] => {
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
      const startOffset = -(i % 3); // 0, -1, atau -2
      const endOffset = 1 + (i % 4); // +1 s.d. +4 (selalu berlangsung hari ini)
      return [
        `${baseTitle}${batch}`,
        `Booth pop-up harian AK Bakery menyajikan salt bread, sourdough, dan roti manis segar di ${baseTitle}.`,
        location,
        startOffset,
        endOffset,
        i % 9 !== 8,
        520000 + ((i * 145000) % 1650000),
      ];
    }),
  ];

  const spgPool = users.filter((u) => u.role === "SPG" && u.isActive);

  const events: SuperadminEvent[] = eventSeeds.map(
    ([name, description, location, startOffset, endOffset, isPublished, baseRev], idx) => {
      const eventId = `30000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`;
      const periodId = `31000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`;
      const spg1 = spgPool[idx % spgPool.length]!;
      const spg2 = spgPool[(idx + 1) % spgPool.length]!;
      const isOngoing = startOffset <= 0 && endOffset > 0;
      const isUpcoming = startOffset > 0;

      return {
        id: eventId,
        version: idx < 3 ? 2 : 1,
        name,
        description,
        imageUrl: null,
        isPublished,
        updatedAt: wibIso(addDays(todayKey, -((idx % 7) + 1)), "08:30:00"),
        periods: [
          {
            id: periodId,
            version: 1,
            startsAt: wibIso(addDays(todayKey, startOffset), "00:00:00"),
            endsAt: wibIso(addDays(todayKey, endOffset), "00:00:00"),
            location,
            assignments:
              idx === 4
                ? []
                : [
                    {
                      id: `32000000-0000-4000-8000-${String(idx * 2 + 1).padStart(12, "0")}`,
                      userId: spg1.id,
                      spgName: spg1.fullName,
                      salesCount: isUpcoming ? 0 : 18 + (idx * 5) % 45,
                      itemsSold: isUpcoming ? 0 : 52 + (idx * 13) % 140,
                      revenue: baseRev,
                      remainingStockPcs: isOngoing ? 24 + (idx * 4) % 15 : 0,
                      pendingConfirmations: isOngoing ? 1 : 0,
                    },
                    ...(isOngoing || idx % 3 === 0
                      ? [
                          {
                            id: `32000000-0000-4000-8000-${String(idx * 2 + 2).padStart(12, "0")}`,
                            userId: spg2.id,
                            spgName: spg2.fullName,
                            salesCount: isUpcoming ? 0 : 14 + (idx * 3) % 28,
                            itemsSold: isUpcoming ? 0 : 38 + (idx * 7) % 90,
                            revenue: isUpcoming ? 0 : Math.round(baseRev * 0.62),
                            remainingStockPcs: isOngoing ? 30 : 0,
                            pendingConfirmations: isOngoing && idx === 0 ? 1 : 0,
                          },
                        ]
                      : []),
                  ],
          },
          ...(idx === 0
            ? Array.from({ length: 29 }, (_, extraIdx) => {
                // 2 periode mendatang (+10..+13, +24..+27) dan 27 periode selesai (mundur per 14 hari)
                const isExtraUpcoming = extraIdx < 2;
                const extraStartOffset = isExtraUpcoming
                  ? 10 + extraIdx * 14
                  : -((extraIdx - 1) * 14 + 5);
                const extraEndOffset = extraStartOffset + (extraIdx % 2 === 0 ? 4 : 3);
                const smescoSpots = [
                  "Gedung Smesco lantai 1, depan eskalator menuju lantai 2, Jakarta Selatan",
                  "Gedung Smesco lantai 3, Koridor Utama Booth B-12, Jakarta Selatan",
                  "Gedung Smesco Exhibition Hall A, Jl. Gatot Subroto Kav. 94, Jakarta Selatan",
                  "Gedung Smesco Lobby Selatan, Area Bazar Karyawan, Jakarta Selatan",
                  "Gedung Smesco lantai 2, Zona Kuliner UMKM, Jakarta Selatan",
                ];
                const extraSpg1 = spgPool[(extraIdx + 1) % spgPool.length]!;
                const extraSpg2 = spgPool[(extraIdx + 3) % spgPool.length]!;
                const hasNoSpg = extraIdx === 1 || extraIdx === 12;
                const hasTwoSpgs = !hasNoSpg && extraIdx % 3 === 0;
                const rev1 = isExtraUpcoming ? 0 : 1850000 + ((extraIdx * 275000) % 2400000);
                const rev2 = isExtraUpcoming ? 0 : Math.round(rev1 * 0.64);
                const baseAsgNum = 1000 + extraIdx * 2;

                return {
                  id: `31000000-0000-4000-8000-${String(101 + extraIdx).padStart(12, "0")}`,
                  version: 1,
                  startsAt: wibIso(addDays(todayKey, extraStartOffset), "00:00:00"),
                  endsAt: wibIso(addDays(todayKey, extraEndOffset), "00:00:00"),
                  location: smescoSpots[extraIdx % smescoSpots.length]!,
                  assignments: hasNoSpg
                    ? []
                    : [
                        {
                          id: `32000000-0000-4000-8000-${String(baseAsgNum + 1).padStart(12, "0")}`,
                          userId: extraSpg1.id,
                          spgName: extraSpg1.fullName,
                          salesCount: isExtraUpcoming ? 0 : 32 + ((extraIdx * 7) % 58),
                          itemsSold: isExtraUpcoming ? 0 : 95 + ((extraIdx * 19) % 165),
                          revenue: rev1,
                          remainingStockPcs: 0,
                          pendingConfirmations: 0,
                        },
                        ...(hasTwoSpgs
                          ? [
                              {
                                id: `32000000-0000-4000-8000-${String(baseAsgNum + 2).padStart(12, "0")}`,
                                userId: extraSpg2.id,
                                spgName: extraSpg2.fullName,
                                salesCount: isExtraUpcoming ? 0 : 21 + ((extraIdx * 5) % 40),
                                itemsSold: isExtraUpcoming ? 0 : 64 + ((extraIdx * 11) % 110),
                                revenue: rev2,
                                remainingStockPcs: 0,
                                pendingConfirmations: 0,
                              },
                            ]
                          : []),
                      ],
                };
              })
            : []),
        ],
      };
    },
  );

  // 18 Catatan Pemasukan & Penjualan lintas 7+ hari dan 6 kanal (untuk tabel + ECharts Bar & Quadrant)
  const incomeSeeds: Array<
    [number, string, "SALE" | "NON_SALE", SalesChannel, string, string, number, number, number, "TUNAI" | "QRIS" | "TRANSFER", string, "POSTED" | "VOID", string | null]
  > = [
    [0, "11:25:00", "SALE", "EVENT", "Bazar Bank Mega Syariah · Caitlin", "Double Choco Salt Bread (8), Original Salt Bread (6), Smoke Beef Sourdough (4)", 18, 260000, 130000, "QRIS", "Caitlin (SPG)", "POSTED", null],
    [0, "09:50:00", "SALE", "WHATSAPP", "Kementerian Perindustrian · 150 Box Paket 2", "Paket 2 — Rapat Instansi (150 box)", 150, 3000000, 1725000, "TRANSFER", "Rina Adiskirani", "POSTED", null],
    [0, "13:10:00", "SALE", "EVENT", "Pop-Up Booth Cinere Bellevue · Liza", "Choco Banana (18), Garlic Butter Salt Bread (14), Milk Cheese Loaf (5)", 37, 450000, 238000, "QRIS", "Liza (SPG)", "POSTED", null],
    [-1, "18:10:00", "SALE", "TRANSMART", "Transmart Cilandak · Setoran Mingguan", "Choco Banana (65), Roti Abon Sapi (48), Milk Cheese Loaf (24)", 137, 1689000, 912000, "TRANSFER", "Rina Adiskirani", "POSTED", null],
    [-1, "16:40:00", "SALE", "EVENT", "Bazar Bank Mega Syariah · Caitlin", "Double Choco Salt Bread (22), Garlic Butter Salt Bread (15), Cranberry Cheese (12)", 49, 712000, 360000, "TUNAI", "Caitlin (SPG)", "POSTED", null],
    [-1, "14:05:00", "SALE", "SHOPEEFOOD", "ShopeeFood Cinere · Rekap Harian", "Smoke Beef Cheese Salt Bread (10), Double Choco Salt Bread (12)", 22, 362000, 173200, "TRANSFER", "Rina Adiskirani", "POSTED", null],
    [-2, "15:20:00", "SALE", "GOFOOD", "GoFood Depok · Rekap Harian", "Double Choco Salt Bread (14), Choco Banana (16), Original Salt Bread (10)", 40, 468000, 245600, "TRANSFER", "Rina Adiskirani", "POSTED", null],
    [-2, "13:05:00", "SALE", "TRANSMART", "Transmart Depok · Setoran Mingguan", "Original Salt Bread (55), Choco Banana (70), Milk Cheese Loaf (18)", 143, 1612000, 868400, "TRANSFER", "Rina Adiskirani", "POSTED", null],
    [-2, "10:15:00", "SALE", "WHATSAPP", "PT Adhi Karya · 100 Box Paket 3", "Paket 3 — Seminar Premium (100 box)", 100, 2500000, 1410000, "TRANSFER", "Rina Adiskirani", "POSTED", null],
    [-3, "11:40:00", "NON_SALE", "WHATSAPP", "DP Pesanan Snack Box Seminar UI", "Uang muka 50% pesanan 200 box Paket 1", 1, 1800000, 0, "TRANSFER", "Rina Adiskirani", "POSTED", null],
    [-3, "14:12:00", "SALE", "GRABFOOD", "GrabFood Depok · Salah input nominal", "Double Choco Salt Bread (6)", 6, 960000, 45600, "TRANSFER", "Rina Adiskirani", "VOID", "Kelebihan nol saat pencatatan manual, sudah dicatat ulang."],
    [-3, "16:25:00", "SALE", "GRABFOOD", "GrabFood Depok · Rekap Harian", "Double Choco Salt Bread (15), Roti Coklat Keju (14), Roti Mesis (10)", 39, 484000, 237800, "TRANSFER", "Rina Adiskirani", "POSTED", null],
    [-4, "17:00:00", "SALE", "WHATSAPP", "RS Puri Cinere · 120 Box Paket 6", "Paket 6 — Coffee Break Pagi (120 box)", 120, 2640000, 1480000, "TRANSFER", "Rina Adiskirani", "POSTED", null],
    [-4, "15:10:00", "SALE", "GOFOOD", "GoFood Cinere · Rekap Harian", "Smoke Beef Sourdough (12), Cranberry Cheese Sourdough (14)", 26, 426000, 206200, "TRANSFER", "Rina Adiskirani", "POSTED", null],
    [-5, "18:00:00", "SALE", "TRANSMART", "Transmart Yasmin Bogor · Setoran", "Raisin Cheese Loaf (22), Smoke Beef Loaf (16), Roti Sosis Sapi (40)", 78, 1376000, 769200, "TRANSFER", "Rina Adiskirani", "POSTED", null],
    [-5, "11:30:00", "SALE", "SHOPEEFOOD", "ShopeeFood Depok · Rekap Harian", "Whole Chocochips Bolu (8), Danish Butter Pastry (14)", 22, 514000, 243600, "TRANSFER", "Rina Adiskirani", "POSTED", null],
    [-6, "14:45:00", "SALE", "WHATSAPP", "Bank BJB Cabang Depok · 80 Box Paket 8", "Paket 8 — Signature Salt Bread (80 box)", 80, 2240000, 1240000, "TRANSFER", "Rina Adiskirani", "POSTED", null],
    [-6, "12:15:00", "SALE", "GRABFOOD", "GrabFood Cilandak · Rekap Harian", "Hampers Signature AK Bakery (3), Smoke Beef Personal Roll (15)", 18, 645000, 324000, "TRANSFER", "Rina Adiskirani", "POSTED", null],
  ];

  const incomes: SuperadminIncome[] = incomeSeeds.map(
    ([dayOffset, time, kind, channel, referenceLabel, itemsSummary, quantity, totalAmount, estimatedHppTotal, paymentMethod, recordedBy, status, voidReason], idx) => {
      const dateKey = addDays(todayKey, dayOffset);
      return {
        id: `60000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
        version: status === "VOID" ? 2 : 1,
        dateKey,
        recordedAt: wibIso(dateKey, time),
        kind,
        channel,
        referenceLabel,
        itemsSummary,
        quantity,
        totalAmount,
        estimatedHppTotal,
        paymentMethod,
        recordedBy,
        status,
        voidReason,
      };
    },
  );

  // 16 Catatan Pengeluaran lintas 7+ hari
  const expenseSeeds: Array<
    [number, string, string, number, string | null, string, "POSTED" | "VOID", string | null]
  > = [
    [0, "07:30:00", "Bahan Baku", 1450000, null, "Belanja tepung protein tinggi 4 zak, butter salted, dan dark chocolate compound.", "POSTED", null],
    [0, "09:15:00", "Transportasi & Kirim", 185000, "Bazar Bank Mega Syariah", "Kurir mobil boks pengiriman stok pagi ke Gedung Smesco & Cinere.", "POSTED", null],
    [-1, "08:20:00", "Sewa Booth Event", 1200000, "Bazar Bank Mega Syariah", "Pelunasan sewa booth 4 hari di Gedung Smesco lantai 3.", "POSTED", null],
    [-1, "17:15:00", "Kemasan & Box", 420000, null, "Pembelian 300 pcs dus kraft snack box dan plastik OPP roti.", "POSTED", null],
    [-2, "10:00:00", "Operasional SPG", 350000, "Bazar Bank Mega Syariah", "Uang makan dan transport harian 2 SPG untuk 2 hari awal.", "POSTED", null],
    [-2, "14:40:00", "Bahan Baku", 980000, null, "Pembelian keju cheddar blok, smoked beef halal 6 kg, dan cranberry kering.", "POSTED", null],
    [-3, "13:45:00", "Transportasi & Kirim", 215000, null, "BBM dan tol pengantaran stok Transmart Cilandak & Depok.", "POSTED", null],
    [-3, "16:10:00", "Kemasan & Box", 420000, null, "Duplikat pencatatan pembelian dus kraft snack box.", "VOID", "Tercatat ganda dengan nota pembelian tanggal berikutnya."],
    [-3, "08:10:00", "Utilitas & Produksi", 640000, null, "Isi ulang 4 tabung gas LPG 12 kg untuk oven deck AK Kitchen.", "POSTED", null],
    [-4, "09:30:00", "Bahan Baku", 1120000, null, "Telur omega 5 peti, susu UHT full cream 4 karton, dan pisang raja.", "POSTED", null],
    [-4, "15:20:00", "Sewa Booth Event", 850000, "Pop-Up Booth Cinere Bellevue", "Biaya sewa space pop-up booth 3 hari di Cinere Bellevue Mall.", "POSTED", null],
    [-5, "11:00:00", "Kemasan & Box", 530000, null, "Cetak stiker segel logo AK Bakery 2.000 pcs dan paper bag hampers.", "POSTED", null],
    [-5, "16:45:00", "Operasional SPG", 480000, "Pop-Up Booth Cinere Bellevue", "Insentif dan uang transportasi SPG shift akhir pekan.", "POSTED", null],
    [-6, "07:50:00", "Bahan Baku", 890000, null, "Gula pasir, ragi instan, wijen sangrai, dan abon sapi 4 kg.", "POSTED", null],
    [-6, "13:20:00", "Utilitas & Produksi", 520000, null, "Token listrik bulanan dapur produksi & perawatan mixer spiral.", "POSTED", null],
    [-6, "17:00:00", "Lainnya", 240000, null, "Pembelian tisu dapur, sarung tangan food grade, dan cairan sanitasi.", "POSTED", null],
  ];

  const expenses: SuperadminExpense[] = expenseSeeds.map(
    ([dayOffset, time, category, amount, eventName, notes, status, voidReason], idx) => {
      const dateKey = addDays(todayKey, dayOffset);
      return {
        id: `65000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
        version: status === "VOID" ? 2 : 1,
        dateKey,
        recordedAt: wibIso(dateKey, time),
        category,
        amount,
        eventName,
        notes,
        recordedBy: "Rina Adiskirani",
        status,
        voidReason,
      };
    },
  );

  // 36 Kiriman Stok ke Booth Event (24 aktif: 10 NEEDS_REVIEW selisih + 14 IN_TRANSIT menunggu konfirmasi, 10 RECEIVED, 2 CANCELLED)
  // Memungkinkan simulasi langsung tampilan paginasi, filter, pencarian, dan konfirmasi massal pada panel antrean stok
  const deliveryStatuses: Array<SuperadminStockDelivery["status"]> = [
    // 10 Selisih SPG (NEEDS_REVIEW)
    "NEEDS_REVIEW",
    "NEEDS_REVIEW",
    "NEEDS_REVIEW",
    "NEEDS_REVIEW",
    "NEEDS_REVIEW",
    "NEEDS_REVIEW",
    "NEEDS_REVIEW",
    "NEEDS_REVIEW",
    "NEEDS_REVIEW",
    "NEEDS_REVIEW",
    // 14 Menunggu Konfirmasi SPG (IN_TRANSIT)
    "IN_TRANSIT",
    "IN_TRANSIT",
    "IN_TRANSIT",
    "IN_TRANSIT",
    "IN_TRANSIT",
    "IN_TRANSIT",
    "IN_TRANSIT",
    "IN_TRANSIT",
    "IN_TRANSIT",
    "IN_TRANSIT",
    "IN_TRANSIT",
    "IN_TRANSIT",
    "IN_TRANSIT",
    "IN_TRANSIT",
    // 10 Sudah Diterima + 2 Dibatalkan (untuk riwayat & stok harian aktif)
    "RECEIVED",
    "RECEIVED",
    "RECEIVED",
    "RECEIVED",
    "RECEIVED",
    "RECEIVED",
    "RECEIVED",
    "RECEIVED",
    "RECEIVED",
    "RECEIVED",
    "CANCELLED",
    "CANCELLED",
  ];

  const stockDeliveries: SuperadminStockDelivery[] = deliveryStatuses.map(
    (status, idx) => {
      const evt = events[idx % 3]!;
      const period = evt.periods[0]!;
      const prod = products[idx % products.length]!;
      const spg = spgPool[idx % spgPool.length]!;
      const dayKey =
        idx % 3 === 0 ? todayKey : idx % 3 === 1 ? yesterdayKey : twoDaysAgo;
      const dispatchedQty = 10 + ((idx * 3) % 18);
      const reportedQty =
        status === "RECEIVED"
          ? dispatchedQty
          : status === "NEEDS_REVIEW"
            ? Math.max(1, dispatchedQty - (1 + (idx % 3)))
            : null;
      const hour = String(7 + (idx % 9)).padStart(2, "0");

      return {
        id: `70000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
        version: status === "IN_TRANSIT" ? 1 : 2,
        eventId: evt.id,
        eventName: evt.name,
        periodId: period.id,
        periodLabel: `Periode Aktif · ${period.location.split(",")[0]}`,
        targetDate: dayKey,
        productId: prod.id,
        productName: prod.name,
        dispatchedQty,
        reportedQty,
        status,
        spgName: spg.fullName,
        sentAt: wibIso(dayKey, `${hour}:15:00`),
        confirmedAt:
          status === "RECEIVED" ? wibIso(dayKey, `${hour}:50:00`) : null,
        dispatchNote: `Pengiriman batch #${idx + 1} untuk etalase ${evt.name}.`,
        reviewNote:
          status === "NEEDS_REVIEW"
            ? `Diterima fisik ${reportedQty} pcs dari ${dispatchedQty} pcs tercatat di surat jalan.`
            : null,
        cancelReason:
          status === "CANCELLED"
            ? "Stok booth masih mencukupi hingga penutupan bazar."
            : null,
      };
    },
  );

  // 15 Feedback Links (QR tied-to-event)
  const feedbackLinks: SuperadminFeedbackLink[] = events.slice(0, 15).map((evt, idx) => {
    const period = evt.periods[0]!;
    const slug = evt.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 26);
    const status: SuperadminFeedbackLink["status"] =
      idx < 5 ? "ACTIVE" : idx === 12 ? "REVOKED" : "EXPIRED";

    return {
      id: `45000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      periodId: period.id,
      eventId: evt.id,
      eventName: evt.name,
      location: period.location,
      startsAt: period.startsAt,
      endsAt: period.endsAt,
      publicCode: `akb-${slug}-2026`,
      status,
      isAcceptingFeedback: status === "ACTIVE",
      createdBy: OWNER_MOCK_PROFILE.fullName,
      createdAt: wibIso(addDays(todayKey, -(idx * 2 + 1)), "08:30:00"),
      revokedAt:
        status === "REVOKED" ? wibIso(addDays(todayKey, -3), "16:00:00") : null,
      revokeReason:
        status === "REVOKED"
          ? "Kode QR diganti karena perubahan jadwal lokasi booth."
          : null,
    };
  });

  // 18 Audit Log entries lintas seluruh modul
  const auditSeeds: Array<
    [
      number,
      string,
      string,
      "SUPERADMIN" | "ADMIN" | "SPG",
      SuperadminAuditLog["action"],
      SuperadminAuditLog["module"],
      string,
      string,
      Array<{ field: string; before: string | null; after: string | null }>,
      string | undefined,
    ]
  > = [
    [0, "10:05:00", "Rina Adiskirani", "SUPERADMIN", "DISPATCH", "Stok", "Smoke Beef Sourdough · Bazar Bank Mega Syariah", "Mengirim 12 pcs Smoke Beef Sourdough ke Liza Pratiwi.", [{ field: "Jumlah dikirim", before: null, after: "12 pcs" }, { field: "Status kiriman", before: null, after: "Dalam Pengiriman" }], undefined],
    [0, "09:50:00", "Rina Adiskirani", "SUPERADMIN", "CREATE", "Keuangan", "Pemasukan WhatsApp · Kementerian Perindustrian", "Mencatat penjualan 150 box Paket 2 — Rapat Instansi sebesar Rp 3.000.000.", [{ field: "Nominal", before: null, after: "Rp 3.000.000" }, { field: "Metode bayar", before: null, after: "Transfer" }], undefined],
    [0, "08:35:00", "Caitlin Aurelia", "SPG", "STATUS", "Stok", "Double Choco Salt Bread · Bazar Bank Mega Syariah", "Melaporkan selisih kiriman stok: tercatat 20 pcs, diterima fisik 18 pcs.", [{ field: "Status kiriman", before: "Dalam Pengiriman", after: "Perlu Ditinjau" }], "2 pcs tertinggal di box kurir atau kurang saat packing."],
    [0, "08:10:00", "Rina Adiskirani", "SUPERADMIN", "CREATE", "Event & SPG", "QR Event · Bazar Bank Mega Syariah", "Menerbitkan kode QR ulasan tied-to-event akb-bazar-bank-mega-syariah-2026.", [{ field: "Kode QR", before: null, after: "akb-bazar-bank-mega-syariah-2026" }], undefined],
    [-1, "17:15:00", "Rina Adiskirani", "SUPERADMIN", "CREATE", "Keuangan", "Pengeluaran Kemasan & Box", "Mencatat pembelian 300 pcs dus kraft snack box sebesar Rp 420.000.", [{ field: "Nominal", before: null, after: "Rp 420.000" }], undefined],
    [-1, "15:00:00", "Rina Adiskirani", "SUPERADMIN", "CREATE", "Pengguna", "Liza Pratiwi (liza.baru)", "Menambahkan akun SPG baru dengan kewajiban ganti kata sandi saat login pertama.", [{ field: "Peran", before: null, after: "SPG" }], undefined],
    [-1, "14:20:00", "Nadia Kartika", "ADMIN", "VISIBILITY", "Produk", "Strawberry Cheese Roll", "Mengubah visibilitas produk Strawberry Cheese Roll menjadi Disembunyikan.", [{ field: "Landing Page", before: "Ditampilkan", after: "Disembunyikan" }], undefined],
    [-1, "13:05:00", "Rina Adiskirani", "SUPERADMIN", "UPDATE", "FAQ", "Ketentuan pengantaran dan batas waktu pesan Snack Box", "Memperbarui jawaban FAQ aturan H-2 untuk pesanan 100 box ke atas.", [{ field: "Status sinkron RAG", before: "Tersinkron", after: "Menunggu Sinkron" }], undefined],
    [-2, "16:10:00", "Aulia Ramadhani", "ADMIN", "VISIBILITY", "Poster Hero", "Banner Paket Seminar & Rapat Kantor 100+ Box", "Menampilkan poster banner snack box di hero carousel Landing Page.", [{ field: "Visibilitas", before: "Disembunyikan", after: "Ditampilkan" }], undefined],
    [-2, "14:30:00", "Rina Adiskirani", "SUPERADMIN", "UPDATE", "Produk", "Double Choco Salt Bread", "Menyesuaikan estimasi HPP dari Rp 8.500 menjadi Rp 7.600 setelah kontrak supplier cokelat.", [{ field: "HPP", before: "Rp 8.500", after: "Rp 7.600" }], undefined],
    [-2, "11:20:00", "Nadia Kartika", "ADMIN", "VISIBILITY", "Snack Box", "Paket 4 — VIP Executive", "Menyembunyikan sementara Paket 4 — VIP Executive dari Landing Page.", [{ field: "Landing Page", before: "Ditampilkan", after: "Disembunyikan" }], undefined],
    [-3, "14:20:00", "Rina Adiskirani", "SUPERADMIN", "VOID", "Keuangan", "Pemasukan GrabFood Depok · Salah input nominal", "Membatalkan (Void) catatan pemasukan Rp 960.000.", [{ field: "Status", before: "Aktif", after: "Void" }], "Kelebihan nol saat pencatatan manual, sudah dicatat ulang."],
    [-3, "11:40:00", "Rina Adiskirani", "SUPERADMIN", "CREATE", "Keuangan", "DP Pesanan Snack Box Seminar UI", "Mencatat pemasukan non-penjualan DP 50% sebesar Rp 1.800.000.", [{ field: "Nominal", before: null, after: "Rp 1.800.000" }], undefined],
    [-4, "16:00:00", "Rina Adiskirani", "SUPERADMIN", "STATUS", "Testimoni", "QR Event · Healthy Lifestyle Expo Pondok Indah", "Mencabut (Revoke) kode QR ulasan karena perubahan lokasi booth.", [{ field: "Status QR", before: "Aktif", after: "Dicabut" }], "Kode QR diganti karena perubahan jadwal lokasi booth."],
    [-4, "10:15:00", "Rina Adiskirani", "SUPERADMIN", "UPDATE", "Event & SPG", "Bazar Bank BJB", "Menugaskan Caitlin Aurelia pada periode Bazar Bank BJB.", [{ field: "SPG Ditugaskan", before: "0 SPG", after: "1 SPG (Caitlin Aurelia)" }], undefined],
    [-5, "15:10:00", "Bagus Setiawan", "ADMIN", "VISIBILITY", "Event & SPG", "Pekan UMKM Kemenkop", "Menyembunyikan Pekan UMKM Kemenkop dari kalender publik sementara menunggu jadwal final.", [{ field: "Landing Page", before: "Ditampilkan", after: "Disembunyikan" }], undefined],
    [-6, "09:15:00", "Nadia Kartika", "ADMIN", "VISIBILITY", "Testimoni", "Ulasan Dian Puspitasari", "Menampilkan testimoni Dian Puspitasari ke Landing Page.", [{ field: "Status publikasi", before: "Perlu Ditinjau", after: "Ditampilkan" }], undefined],
    [-7, "11:00:00", "Rina Adiskirani", "SUPERADMIN", "STATUS", "Pengguna", "Dinda Rahmawati (dinda.nonaktif)", "Menonaktifkan akun SPG karena masa kontrak bazar selesai.", [{ field: "Status akun", before: "Aktif", after: "Nonaktif" }], "Selesai penugasan event musiman."],
  ];

  const auditLogs: SuperadminAuditLog[] = auditSeeds.map(
    ([dayOffset, time, actorName, actorRole, action, module, entityName, summary, changes, reason], idx) => ({
      id: `80000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      occurredAt: wibIso(addDays(todayKey, dayOffset), time),
      actorName,
      actorRole,
      action,
      module,
      entityName,
      summary,
      changes,
      ...(reason ? { reason } : {}),
    }),
  );

  const consignmentBranches: ConsignmentBranch[] = [
    {
      id: "90000000-0000-4000-8000-000000000001",
      partnerName: "Transmart",
      name: "Transmart Cilandak",
      city: "Jakarta Selatan",
      branchCode: "TM-JKS-01",
      isActive: true,
    },
    {
      id: "90000000-0000-4000-8000-000000000002",
      partnerName: "Transmart",
      name: "Transmart Dewi Sartika (Depok)",
      city: "Depok",
      branchCode: "TM-DPK-01",
      isActive: true,
    },
    {
      id: "90000000-0000-4000-8000-000000000003",
      partnerName: "Transmart",
      name: "Transmart Cibubur",
      city: "Depok",
      branchCode: "TM-DPK-02",
      isActive: true,
    },
    {
      id: "90000000-0000-4000-8000-000000000004",
      partnerName: "Transmart",
      name: "Transmart Yasmin Bogor",
      city: "Bogor",
      branchCode: "TM-BGR-01",
      isActive: true,
    },
    {
      id: "90000000-0000-4000-8000-000000000005",
      partnerName: "Transmart",
      name: "Transmart Buah Batu",
      city: "Bandung",
      branchCode: "TM-BDG-01",
      isActive: true,
    },
    {
      id: "90000000-0000-4000-8000-000000000006",
      partnerName: "Transmart",
      name: "Transmart Trans Studio",
      city: "Bandung",
      branchCode: "TM-BDG-02",
      isActive: true,
    },
  ];

  return {
    todayKey,
    profile: OWNER_MOCK_PROFILE,
    heroSlides,
    products,
    snackBoxes,
    snackItems,
    testimonials,
    feedbackLinks,
    faqs,
    incomes,
    expenses,
    events,
    consignmentBranches,
    stockDeliveries,
    users,
    auditLogs,
  };
}
