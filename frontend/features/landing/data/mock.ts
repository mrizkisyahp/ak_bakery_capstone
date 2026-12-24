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
  { slug: "salt-bread", label: "Salt bread" },
  { slug: "sourdough", label: "Sourdough" },
  { slug: "roti-tawar", label: "Roti tawar" },
  { slug: "roti-gulung", label: "Roti gulung" },
  { slug: "bolu-cake", label: "Bolu & cake" },
  { slug: "pastry-pie", label: "Pastry & pie" },
  { slug: "kue-tradisional", label: "Kue tradisional" },
  { slug: "hampers-gift", label: "Hampers & gift" },
  { slug: "roti-gurih", label: "Roti gurih" },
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
    galleryImages: [
      "/images/products/choco-banana.webp",
      "/images/best/choco-banana.webp",
    ],
  },
  {
    id: "double-choco",
    name: "Double Choco Salt Bread",
    category: "salt-bread",
    composition: "tepung terigu, telur, dark chocolate, butter salted",
    description:
      "Salt bread renyah di bagian bawah dengan isian dark chocolate lumer luar dalam.",
    price: 16000,
    isAvailable: true,
    imageUrl: "/images/products/double-choco.webp",
    galleryImages: [
      "/images/products/double-choco.webp",
      "/images/best/double-choco.webp",
      "/images/hero/double-choco.webp",
    ],
  },
  {
    id: "roti-coklat",
    name: "Roti Coklat Klasik",
    category: "roti-manis",
    composition: "tepung terigu, telur, cokelat, susu",
    description:
      "Roti manis dengan isian cokelat klasik. Cocok untuk sarapan atau camilan rapat.",
    price: 8000,
    isAvailable: true,
    imageUrl: "/images/products/roti-coklat.webp",
  },
  {
    id: "roti-abon",
    name: "Roti Abon Sapi",
    category: "roti-gurih",
    composition: "tepung terigu, telur, abon sapi, mayones",
    description:
      "Roti manis lembut dengan taburan abon sapi gurih melimpah dan saus mayones spesial.",
    price: 11000,
    isAvailable: true,
    imageUrl: "/images/products/roti-abon.webp",
  },
  {
    id: "cranberry-cheese",
    name: "Cranberry Cheese Sourdough",
    category: "sourdough",
    composition: "tepung terigu, ragi alami, cranberry, cream cheese",
    description:
      "Roti sourdough fermentasi alami dengan isian cranberry segar dan keju lembut.",
    price: 15000,
    isAvailable: true,
    imageUrl: "/images/products/cranberry-cheese.webp",
  },
  {
    id: "smoke-beef-sourdough",
    name: "Smoke Beef Sourdough",
    category: "sourdough",
    composition: "tepung terigu, ragi alami, smoked beef, keju cheddar",
    description:
      "Sourdough renyah di luar dan lembut di dalam dengan isian smoked beef gurih.",
    price: 18000,
    isAvailable: true,
    imageUrl: "/images/products/smoke-beef-sourdough.webp",
  },
  {
    id: "garlic-bread",
    name: "Garlic Butter Salt Bread",
    category: "salt-bread",
    composition: "tepung terigu, mentega, bawang putih panggang, peterseli",
    description:
      "Salt bread renyah dengan olesan mentega bawang putih harum yang menggugah selera.",
    price: 12000,
    isAvailable: true,
    imageUrl: "/images/products/garlic-bread.webp",
  },
  {
    id: "original-salt-bread",
    name: "Original Salt Bread",
    category: "salt-bread",
    composition: "tepung terigu, butter New Zealand, garam laut",
    description:
      "Salt bread klasik bertekstur renyah di bagian bawah dan lembut bermentega di dalam.",
    price: 10000,
    isAvailable: true,
    imageUrl: "/images/products/original-salt-bread.webp",
  },
  {
    id: "roti-sosis",
    name: "Roti Sosis Sapi",
    category: "roti-gurih",
    composition: "tepung terigu, telur, sosis sapi halal, saus tomat",
    description:
      "Roti lembut dengan sosis sapi panggang. Praktis untuk bekal dan snack box instansi.",
    price: 10000,
    isAvailable: true,
    imageUrl: "/images/products/roti-sosis.webp",
  },
  {
    id: "roti-milk-cheese-loaf",
    name: "Milk Cheese Loaf",
    category: "roti-tawar",
    composition: "tepung terigu, susu segar, mentega, keju cheddar",
    description:
      "Roti tawar susu lembut dengan isian keju gurih untuk dinikmati bersama keluarga.",
    price: 22000,
    isAvailable: true,
    imageUrl: "/images/products/roti-milk-cheese-loaf.webp",
  },
  {
    id: "black-cranberry-loaf",
    name: "Black Cranberry Loaf",
    category: "roti-tawar",
    composition: "charcoal food grade, cranberry kering, tepung gandum pilihan",
    description:
      "Roti tawar lembut berwarna hitam alami dengan taburan buah cranberry segar.",
    price: 26000,
    isAvailable: true,
    imageUrl: "/images/products/black-cranberry-loaf.webp",
  },
  {
    id: "raisin-cheese-loaf",
    name: "Raisin Cheese Loaf",
    category: "roti-tawar",
    composition: "tepung terigu, kismis pilihan, keju cheddar, susu segar",
    description:
      "Roti tawar hangat dengan perpaduan kismis manis dan gurihnya potongan keju.",
    price: 24000,
    isAvailable: true,
    imageUrl: "/images/products/raisin-cheese-loaf.webp",
  },
  {
    id: "roti-smoke-beef-loaf",
    name: "Smoke Beef Loaf",
    category: "roti-tawar",
    composition: "tepung terigu, smoked beef halal, keju parut, butter",
    description:
      "Roti tawar gurih berlapis smoked beef dan keju, cocok dipanggang untuk sarapan.",
    price: 28000,
    isAvailable: true,
    imageUrl: "/images/products/roti-smoke-beef-loaf.webp",
  },
  {
    id: "smoke-beef-cheese-salt-bread",
    name: "Smoke Beef Cheese Salt Bread",
    category: "salt-bread",
    composition: "tepung protein tinggi, butter, smoked beef, keju meleleh",
    description:
      "Salt bread premium dengan isian smoked beef dan lelehan keju cheddar gurih.",
    price: 17000,
    isAvailable: true,
    imageUrl: "/images/products/smoke-beef-cheese-salt-bread.webp",
  },
  {
    id: "cranberry-choco-sourdough",
    name: "Cranberry Choco Sourdough",
    category: "sourdough",
    composition: "ragi alami sourdough, dark chocolate, cranberry kering",
    description:
      "Kombinasi asam-segar cranberry dan cokelat hitam pada adonan sourdough artisanal.",
    price: 19000,
    isAvailable: true,
    imageUrl: "/images/products/cranberry-choco-sourdough.webp",
  },
  {
    id: "roti-coklat-keju",
    name: "Roti Coklat Keju",
    category: "roti-manis",
    composition: "tepung terigu, cokelat meses, keju cheddar parut, susu",
    description:
      "Roti manis empuk dengan dua isian favorit: cokelat pekat dan keju cheddar melimpah.",
    price: 11000,
    isAvailable: true,
    imageUrl: "/images/products/roti-coklat-keju.webp",
  },
  {
    id: "roti-mesis",
    name: "Roti Mesis Klasik",
    category: "roti-manis",
    composition: "tepung terigu, mentega krim, cokelat meses premium",
    description:
      "Roti manis jadul dengan olesan buttercream ringan dan taburan meses melimpah.",
    price: 9000,
    isAvailable: true,
    imageUrl: "/images/products/roti-mesis.webp",
  },
  {
    id: "strawberry-cheese",
    name: "Strawberry Cheese Roll",
    category: "roti-gulung",
    composition: "selai stroberi homemade, cream cheese lembut, roti gulung susu",
    description:
      "Roti gulung lembut berpadu selai stroberi segar dan cream cheese halus.",
    price: 12000,
    isAvailable: true,
    imageUrl: "/images/products/strawberry-cheese.webp",
  },
  {
    id: "smoke-beef-personal",
    name: "Smoke Beef Personal Roll",
    category: "roti-gulung",
    composition: "roti gulung susu, smoked beef, saus keju, peterseli",
    description:
      "Roti gulung gurih ukuran personal, favorit utama untuk konsumsi seminar & bazar.",
    price: 14000,
    isAvailable: true,
    imageUrl: "/images/products/smoke-beef-personal.webp",
  },
  {
    id: "whole-chocochips",
    name: "Whole Chocochips Bolu",
    category: "bolu-cake",
    composition: "tepung pilihan, telur omega, butter, chocochips panggang",
    description:
      "Bolu lembut beraroma mentega dengan taburan chocochips renyah di seluruh bagian.",
    price: 38000,
    isAvailable: true,
    imageUrl: "/images/products/whole-chocochips.webp",
  },
  {
    id: "croissant-butter-pie",
    name: "Danish Butter Pastry",
    category: "pastry-pie",
    composition: "pastry berlapis butter, gula aren organik, wijen",
    description:
      "Pastry berlapis renyah dengan aroma mentega panggang yang harum untuk teman kopi.",
    price: 15000,
    isAvailable: true,
    imageUrl: "/images/products/original-salt-bread.webp",
  },
  {
    id: "lemper-ayam-tradisional",
    name: "Lemper Ayam Spesial",
    category: "kue-tradisional",
    composition: "beras ketan pulen, suwiran ayam bumbu rempah, santan segar",
    description:
      "Kue tradisional ketan gurih isi ayam suwir melimpah, dibungkus daun pisang wangi.",
    price: 7500,
    isAvailable: true,
    imageUrl: "/images/products/roti-abon.webp",
  },
  {
    id: "hampers-signature-ak",
    name: "Hampers Signature AK Bakery",
    category: "hampers-gift",
    composition: "4 salt bread pilihan, 1 milk cheese loaf, kartu ucapan eksklusif",
    description:
      "Paket hantaran elegan khas AK Bakery untuk rekan bisnis, keluarga, dan hari raya.",
    price: 145000,
    isAvailable: true,
    imageUrl: "/images/products/double-choco.webp",
  },
];

export const BEST_SELLERS: BestSeller[] = [
  {
    id: "double-choco",
    name: "Double Choco Salt Bread",
    description:
      "Salt bread renyah bermentega dengan isian dark chocolate lumer luar dalam yang selalu habis duluan di setiap bazar.",
    imageUrl: "/images/best/double-choco.webp",
  },
  {
    id: "choco-banana",
    name: "Choco Banana Roti Manis",
    description:
      "Roti lembut berisikan cokelat lumer dan pisang pilihan, dibaluri mentega harum serta taburan keju di atasnya.",
    imageUrl: "/images/best/choco-banana.webp",
  },
  {
    id: "original-salt-bread",
    name: "Original Salt Bread",
    description:
      "Salt bread klasik bertekstur renyah di bagian bawah dengan butter New Zealand gurih dan taburan garam laut.",
    imageUrl: "/images/products/original-salt-bread.webp",
  },
  {
    id: "cranberry-cheese",
    name: "Cranberry Cheese Sourdough",
    description:
      "Sourdough fermentasi alami berpadu manis-segar cranberry dan cream cheese lembut, favorit untuk oleh-oleh keluarga.",
    imageUrl: "/images/products/cranberry-cheese.webp",
  },
  {
    id: "smoke-beef-sourdough",
    name: "Smoke Beef Sourdough",
    description:
      "Sourdough gurih dengan potongan smoked beef tebal dan lelehan keju cheddar, cocok untuk rapat kantor dan snack box.",
    imageUrl: "/images/products/smoke-beef-sourdough.webp",
  },
];

export const HERO_SLIDES: HeroSlide[] = [
  {
    id: "poster-1",
    imageUrl: "/images/hero/double-choco.webp",
    alt: "Double Choco Salt Bread — Favorit Bazar AK Bakery",
  },
  {
    id: "poster-2",
    imageUrl: "/images/hero/garlic-cheese.webp",
    alt: "Garlic Butter & Cheese — Dipanggang Hangat Setiap Hari",
  },
  {
    id: "poster-3",
    imageUrl: "/images/products/original-salt-bread.webp",
    alt: "Original Salt Bread — Renyah Bermentega Khas AK Kitchen",
  },
  {
    id: "poster-4",
    imageUrl: "/images/products/cranberry-cheese.webp",
    alt: "Cranberry Cheese Sourdough — Fermentasi Alami Lembut",
  },
  {
    id: "poster-5",
    imageUrl: "/images/products/choco-banana.webp",
    alt: "Paket Snack Box Instansi & Keluarga — Siap Pesan hingga 500 Box",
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
        "Gedung Smesco (Smesco Indonesia) lantai 3, Jl. Jenderal Gatot Subroto Kav. 94, Pancoran, Jakarta Selatan 12780",
      imageUrl: null,
      imageAlt: "Booth AK Bakery pada Bazar Mega Syariah di Gedung Smesco",
      periods: [
        {
          id: "mega-syariah-p1",
          startDate: jakartaDateOffsetIso(now, 0),
          endDate: jakartaDateOffsetIso(now, 3),
          location:
            "Gedung Smesco lantai 3, Jl. Jenderal Gatot Subroto Kav. 94, Jakarta Selatan 12780",
        },
        ...Array.from({ length: 29 }, (_, extraIdx) => {
          const isUpcoming = extraIdx < 2;
          const startOffset = isUpcoming
            ? 10 + extraIdx * 14
            : -((extraIdx - 1) * 14 + 5);
          const endOffset = startOffset + (extraIdx % 2 === 0 ? 4 : 3);
          const spots = [
            "Gedung Smesco lantai 1, depan eskalator menuju lantai 2, Jakarta Selatan",
            "Gedung Smesco lantai 3, Koridor Utama Booth B-12, Jakarta Selatan",
            "Gedung Smesco Exhibition Hall A, Jl. Gatot Subroto Kav. 94, Jakarta Selatan",
            "Gedung Smesco Lobby Selatan, Area Bazar Karyawan, Jakarta Selatan",
            "Gedung Smesco lantai 2, Zona Kuliner UMKM, Jakarta Selatan",
          ];
          return {
            id: `mega-syariah-p${extraIdx + 2}`,
            startDate: jakartaDateOffsetIso(now, startOffset),
            endDate: jakartaDateOffsetIso(now, endOffset),
            location: spots[extraIdx % spots.length]!,
          };
        }),
      ],
    },
    ...Array.from({ length: 28 }, (_, i): EventItem => {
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
      const title = `${baseTitle}${batch}`;
      const startDate = jakartaDateOffsetIso(now, -(i % 3));
      const endDate = jakartaDateOffsetIso(now, 1 + (i % 4));
      return {
        id: `ongoing-mock-event-${i + 1}`,
        title,
        startDate,
        endDate,
        location,
        imageUrl: null,
        imageAlt: `Booth AK Bakery pada ${title}`,
        periods: [
          {
            id: `ongoing-mock-period-${i + 1}`,
            startDate,
            endDate,
            location,
          },
        ],
      };
    }),
    {
      id: "bazar-smesco",
      title: "Bazar Smesco UMKM",
      startDate: jakartaDateOffsetIso(now, 1),
      endDate: jakartaDateOffsetIso(now, 4),
      location:
        "Gedung Smesco (Smesco Indonesia) lantai 1, Jl. Jenderal Gatot Subroto Kav. 94, Pancoran, Jakarta Selatan 12780",
      imageUrl: null,
      imageAlt: "Booth AK Bakery pada Bazar Smesco Jakarta",
      periods: [
        {
          id: "smesco-p3",
          startDate: jakartaDateOffsetIso(now, 1),
          endDate: jakartaDateOffsetIso(now, 4),
          location:
            "Gedung Smesco lantai 1, Jl. Jenderal Gatot Subroto Kav. 94, Jakarta Selatan 12780",
        },
        {
          id: "smesco-p2",
          startDate: "2026-08-03T00:00:00+07:00",
          endDate: "2026-08-08T00:00:00+07:00",
          location:
            "Gedung Smesco lantai 1 depan eskalator, Jakarta Selatan 12780",
        },
        {
          id: "smesco-p1",
          startDate: "2026-04-14T00:00:00+07:00",
          endDate: "2026-04-17T00:00:00+07:00",
          location: "Gedung Smesco area lobby utama, Jakarta Selatan 12780",
        },
      ],
    },
    {
      id: "bazar-lapangan-banteng",
      title: "Bazar UMKM Lapangan Banteng",
      startDate: jakartaDateOffsetIso(now, 3),
      endDate: jakartaDateOffsetIso(now, 6),
      location:
        "Kompleks Lapangan Banteng Timur, Pasar Baru, Sawah Besar, Jakarta Pusat 10710",
      imageUrl: null,
      imageAlt: "Booth AK Bakery pada Bazar UMKM Lapangan Banteng",
      periods: [
        {
          id: "banteng-p1",
          startDate: jakartaDateOffsetIso(now, 3),
          endDate: jakartaDateOffsetIso(now, 6),
          location:
            "Kompleks Lapangan Banteng Timur, Pasar Baru, Jakarta Pusat 10710",
        },
      ],
    },
    {
      id: "bazar-bank-bjb",
      title: "Bazar Karyawan Bank BJB",
      startDate: jakartaDateOffsetIso(now, 4),
      endDate: jakartaDateOffsetIso(now, 7),
      location:
        "Menara Bank BJB, Jl. Jenderal Gatot Subroto Kav. 24, Jakarta Selatan 12930",
      imageUrl: null,
      imageAlt: "Booth AK Bakery pada Bazar Bank BJB",
      periods: [
        {
          id: "bjb-p1",
          startDate: jakartaDateOffsetIso(now, 4),
          endDate: jakartaDateOffsetIso(now, 7),
          location:
            "Menara Bank BJB, Jl. Jenderal Gatot Subroto Kav. 24, Jakarta Selatan",
        },
      ],
    },
    {
      id: "pekan-kuliner-cinere-mall",
      title: "Pop-Up Booth Cinere Bellevue",
      startDate: jakartaDateOffsetIso(now, -1),
      endDate: jakartaDateOffsetIso(now, 2),
      location:
        "Cinere Bellevue Mall Atrium Utama, Jl. Merawan No. 23, Cinere, Kota Depok 16514",
      imageUrl: null,
      imageAlt: "Pop-Up Booth AK Bakery di Cinere Bellevue Mall",
      periods: [
        {
          id: "cinere-mall-p1",
          startDate: jakartaDateOffsetIso(now, -1),
          endDate: jakartaDateOffsetIso(now, 2),
          location: "Cinere Bellevue Mall Atrium Utama, Cinere, Kota Depok",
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
          name: "Double Choco Salt Bread",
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
          name: "Garlic Butter Salt Bread",
          imageUrl: "/images/products/garlic-bread.webp",
        },
        {
          id: "cranberry-cheese",
          name: "Cranberry Cheese Sourdough",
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
          name: "Roti Abon Sapi",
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
          name: "Double Choco Salt Bread",
          imageUrl: "/images/products/double-choco.webp",
        },
      ],
    },
    {
      id: "bazar-ui-depok-2026",
      title: "UI Entrepreneurship Bazaar 2026",
      startDate: "2026-03-04T00:00:00+07:00",
      endDate: "2026-03-06T00:00:00+07:00",
      location: "Balairung Universitas Indonesia, Pondok Cina, Beji, Kota Depok",
      imageUrl: null,
      imageAlt: "Booth AK Bakery di Balairung UI Depok",
      topProducts: [
        {
          id: "choco-banana",
          name: "Choco Banana",
          imageUrl: "/images/products/choco-banana.webp",
        },
        {
          id: "roti-coklat-keju",
          name: "Roti Coklat Keju",
          imageUrl: "/images/products/roti-coklat-keju.webp",
        },
      ],
    },
    {
      id: "bazar-kemenperin-2026",
      title: "Pameran Pangan Olahan Kemenperin",
      startDate: "2026-04-02T00:00:00+07:00",
      endDate: "2026-04-05T00:00:00+07:00",
      location: "Plaza Industri Kemenperin, Jl. Gatot Subroto Kav. 52-53, Jakarta Selatan",
      imageUrl: null,
      imageAlt: "Booth AK Bakery di Kemenperin",
      topProducts: [
        {
          id: "roti-milk-cheese-loaf",
          name: "Milk Cheese Loaf",
          imageUrl: "/images/products/roti-milk-cheese-loaf.webp",
        },
        {
          id: "smoke-beef-cheese-salt-bread",
          name: "Smoke Beef Cheese Salt Bread",
          imageUrl: "/images/products/smoke-beef-cheese-salt-bread.webp",
        },
      ],
    },
    {
      id: "bazar-ramadhan-margo-2026",
      title: "Bazar Ramadhan Margo City",
      startDate: "2026-03-18T00:00:00+07:00",
      endDate: "2026-03-25T00:00:00+07:00",
      location: "Margo City Main Atrium, Jl. Margonda Raya No. 358, Kota Depok",
      imageUrl: null,
      imageAlt: "Booth Ramadhan AK Bakery di Margo City",
      topProducts: [
        {
          id: "double-choco",
          name: "Double Choco Salt Bread",
          imageUrl: "/images/products/double-choco.webp",
        },
        {
          id: "black-cranberry-loaf",
          name: "Black Cranberry Loaf",
          imageUrl: "/images/products/black-cranberry-loaf.webp",
        },
      ],
    },
    {
      id: "bazar-mandiri-sudirman-2026",
      title: "Mandiri Culinary Friday",
      startDate: "2026-06-12T00:00:00+07:00",
      endDate: "2026-06-14T00:00:00+07:00",
      location: "Plaza Mandiri, Jl. Jenderal Gatot Subroto Kav. 36-38, Jakarta Selatan",
      imageUrl: null,
      imageAlt: "Booth AK Bakery di Plaza Mandiri",
      topProducts: [
        {
          id: "original-salt-bread",
          name: "Original Salt Bread",
          imageUrl: "/images/products/original-salt-bread.webp",
        },
        {
          id: "garlic-bread",
          name: "Garlic Butter Salt Bread",
          imageUrl: "/images/products/garlic-bread.webp",
        },
      ],
    },
    {
      id: "pekan-koperasi-jaksel-2026",
      title: "Pekan Koperasi Jakarta Selatan",
      startDate: "2026-07-24T00:00:00+07:00",
      endDate: "2026-07-26T00:00:00+07:00",
      location: "Kantor Wali Kota Jakarta Selatan, Jl. Prapanca Raya No. 9",
      imageUrl: null,
      imageAlt: "Booth AK Bakery di Kantor Wali Kota Jakarta Selatan",
      topProducts: [
        {
          id: "roti-sosis",
          name: "Roti Sosis Sapi",
          imageUrl: "/images/products/roti-sosis.webp",
        },
        {
          id: "roti-abon",
          name: "Roti Abon Sapi",
          imageUrl: "/images/products/roti-abon.webp",
        },
      ],
    },
    {
      id: "bazar-rs-pondok-indah-2026",
      title: "Healthy Lifestyle Expo Pondok Indah",
      startDate: "2026-08-28T00:00:00+07:00",
      endDate: "2026-08-30T00:00:00+07:00",
      location: "Pondok Indah Mall 2 Atrium, Kebayoran Lama, Jakarta Selatan",
      imageUrl: null,
      imageAlt: "Booth Sourdough AK Bakery di Pondok Indah",
      topProducts: [
        {
          id: "cranberry-cheese",
          name: "Cranberry Cheese Sourdough",
          imageUrl: "/images/products/cranberry-cheese.webp",
        },
        {
          id: "cranberry-choco-sourdough",
          name: "Cranberry Choco Sourdough",
          imageUrl: "/images/products/cranberry-choco-sourdough.webp",
        },
      ],
    },
    {
      id: "bazar-telkom-hub-2026",
      title: "Telkom Landmark Culinary Day",
      startDate: "2026-10-08T00:00:00+07:00",
      endDate: "2026-10-10T00:00:00+07:00",
      location: "Telkom Landmark Tower, Jl. Gatot Subroto Kav. 52, Jakarta Selatan",
      imageUrl: null,
      imageAlt: "Booth AK Bakery di Telkom Landmark Tower",
      topProducts: [
        {
          id: "smoke-beef-personal",
          name: "Smoke Beef Personal Roll",
          imageUrl: "/images/products/smoke-beef-personal.webp",
        },
        {
          id: "double-choco",
          name: "Double Choco Salt Bread",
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
    author: "Dian Puspitasari · PT Nusantara Energi",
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
    author: "Sarah Oktaviana · Kemenperin",
    quote:
      "Pelayanannya ramah, dan kualitas produknya konsisten baik. Sangat direkomendasikan untuk acara kantor.",
    rating: 5,
  },
  {
    id: "t4",
    author: "Rina Wulandari · Divisi Umum",
    quote:
      "Pesan 200 box untuk rapat kerja, datang tepat pukul 07.00 WIB dalam keadaan masih hangat dan rapi.",
    rating: 5,
  },
  {
    id: "t5",
    author: "Hendra Kusuma · Cinere",
    quote:
      "Double Choco Salt Bread-nya lumer banget, anak-anak di rumah langsung habis dalam 10 menit.",
    rating: 5,
  },
  {
    id: "t6",
    author: "Fajar Pratama · Bank Mega Syariah",
    quote:
      "Coba di booth Bazar Smesco, langsung repeat order Milk Cheese Loaf dan Smoke Beef Sourdough untuk keluarga.",
    rating: 5,
  },
  {
    id: "t7",
    author: "Lestari Handayani · Universitas Indonesia",
    quote:
      "Panitia seminar kami puas sekali dengan Paket 3. Isiannya mengenyangkan dan kemasannya terlihat elegan.",
    rating: 5,
  },
  {
    id: "t8",
    author: "Budi Santoso · Depok",
    quote:
      "Roti tawar susu dan cranberry loaf-nya empuk tanpa pengawet, jadi tenang kasih buat sarapan anak.",
    rating: 5,
  },
  {
    id: "t9",
    author: "Nabila Azzahra · Bank BJB",
    quote:
      "Garlic Butter Salt Bread harum banget! Setiap bazar di kantor pasti antre paling depan.",
    rating: 5,
  },
  {
    id: "t10",
    author: "Yusuf Maulana · PT Adhi Karya",
    quote:
      "Respon admin WhatsApp cepat, invoice resmi langsung disiapkan untuk keperluan SPJ kantor.",
    rating: 5,
  },
  {
    id: "t11",
    author: "Siti Rahma · RS Cinere",
    quote:
      "Pesan 120 snack box custom untuk akreditasi rumah sakit, semua dokter dan tamu memuji rasa bolu dan risolnya.",
    rating: 5,
  },
  {
    id: "t12",
    author: "Andi Wijaya · Transmart Cilandak",
    quote:
      "Sering beli Choco Banana dan Roti Abon saat belanja mingguan. Teksturnya konsisten lembut sampai besok pagi.",
    rating: 5,
  },
  {
    id: "t13",
    author: "Dewi Anggraini · Kemenkop UKM",
    quote:
      "Produk UMKM lokal dengan kualitas sekelas bakery hotel. Packaging rapi dan higienis.",
    rating: 5,
  },
  {
    id: "t14",
    author: "Reza Mahendra · Pancoran",
    quote:
      "Cranberry Cheese Sourdough-nya pas banget buat teman kopi pagi, tidak terlalu asam dan kejunya royal.",
    rating: 5,
  },
  {
    id: "t15",
    author: "Kartika Sari · SMA Negeri Depok",
    quote:
      "Langganan konsumsi rapat komite sekolah. Bisa pilih isian custom sesuai anggaran tanpa ribet.",
    rating: 5,
  },
];

export const SNACK_PACKAGES: SnackPackage[] = [
  {
    id: "paket-1",
    name: "Paket 1 — Klasik Kantor",
    pricePerPiece: 18000,
    contents: ["Bolu slice", "Roti manis", "Lemper", "Risol"],
    imageUrl: null,
  },
  {
    id: "paket-2",
    name: "Paket 2 — Rapat Instansi",
    pricePerPiece: 20000,
    contents: ["Pastel", "Onde-onde", "Sosis solo", "Muffin", "Lemper"],
    imageUrl: null,
  },
  {
    id: "paket-3",
    name: "Paket 3 — Seminar Premium",
    pricePerPiece: 25000,
    contents: ["Bolu slice", "Roti manis", "Lemper", "Risol mayo", "Air mineral"],
    imageUrl: null,
  },
  {
    id: "paket-4",
    name: "Paket 4 — VIP Executive",
    pricePerPiece: 33000,
    contents: ["Double Choco Salt Bread", "Pastel", "Sosis solo", "Muffin", "Air mineral"],
    imageUrl: null,
  },
  {
    id: "paket-5",
    name: "Paket 5 — Hemat Pengajian",
    pricePerPiece: 16000,
    contents: ["Roti coklat klasik", "Lemper", "Onde-onde", "Air mineral"],
    imageUrl: null,
  },
  {
    id: "paket-6",
    name: "Paket 6 — Coffee Break Pagi",
    pricePerPiece: 22000,
    contents: ["Original Salt Bread", "Bolu slice", "Risol mayo", "Kacang telur"],
    imageUrl: null,
  },
  {
    id: "paket-7",
    name: "Paket 7 — Workshop Kampus",
    pricePerPiece: 19000,
    contents: ["Choco Banana", "Pastel", "Sosis solo", "Air mineral"],
    imageUrl: null,
  },
  {
    id: "paket-8",
    name: "Paket 8 — Signature Salt Bread",
    pricePerPiece: 28000,
    contents: ["Garlic Butter Salt Bread", "Roti abon", "Brownies potong", "Air mineral"],
    imageUrl: null,
  },
  {
    id: "paket-9",
    name: "Paket 9 — Sourdough Wellness",
    pricePerPiece: 35000,
    contents: ["Cranberry Cheese Sourdough", "Pie buah", "Kroket kentang", "Jus kotak"],
    imageUrl: null,
  },
  {
    id: "paket-10",
    name: "Paket 10 — Arisan Keluarga",
    pricePerPiece: 21000,
    contents: ["Roti coklat keju", "Kue sus vla", "Lemper ayam", "Dadar gulung"],
    imageUrl: null,
  },
  {
    id: "paket-11",
    name: "Paket 11 — Rapat Direksi",
    pricePerPiece: 38000,
    contents: ["Smoke Beef Cheese Salt Bread", "Danish pastry", "Pie buah", "Kue sus vla", "Air mineral"],
    imageUrl: null,
  },
  {
    id: "paket-12",
    name: "Paket 12 — Syukuran & Tahlilan",
    pricePerPiece: 17500,
    contents: ["Roti mesis klasik", "Bolu gulung slice", "Pastel", "Air mineral"],
    imageUrl: null,
  },
  {
    id: "paket-13",
    name: "Paket 13 — Pelatihan Seharian",
    pricePerPiece: 26000,
    contents: ["Smoke Beef Personal Roll", "Muffin cokelat", "Sosis solo", "Kroket kentang", "Air mineral"],
    imageUrl: null,
  },
  {
    id: "paket-14",
    name: "Paket 14 — Kids & School Event",
    pricePerPiece: 18500,
    contents: ["Roti sosis sapi", "Choco Banana", "Donat mini", "Susu UHT mini"],
    imageUrl: null,
  },
  {
    id: "paket-15",
    name: "Paket 15 — Gala & Tamu VVIP",
    pricePerPiece: 45000,
    contents: ["Smoke Beef Sourdough", "Double Choco Salt Bread", "Pie buah segar", "Brownies panggang", "Teh kotak premium"],
    imageUrl: null,
  },
];

export const SNACK_ITEMS: SnackItem[] = [
  "Roti manis",
  "Muffin cokelat",
  "Bolu slice",
  "Sosis Solo",
  "Risol mayo",
  "Pastel sayur",
  "Lemper ayam",
  "Onde-onde",
  "Kue sus vla",
  "Pie buah segar",
  "Kroket kentang",
  "Brownies potong",
  "Dadar gulung",
  "Bolu gulung slice",
  "Donat mini glaze",
  "Air mineral cup",
].map((name) => ({
  id: name.toLowerCase().replace(/\s+/g, "-"),
  name,
  imageUrl: null,
}));
