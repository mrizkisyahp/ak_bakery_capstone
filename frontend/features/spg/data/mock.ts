import type {
  SpgDailyStock,
  SpgDelivery,
  SpgEventAssignment,
  SpgProfile,
  SpgSale,
  SpgStockHistoryEntry,
} from "../types";

const JAKARTA_TZ = "Asia/Jakarta";

export function getJakartaDateKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: JAKARTA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function addDaysToDateKey(dateKey: string, offsetDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const day = String(utc.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function dateKeyToWibIso(dateKey: string, time = "00:00:00"): string {
  return `${dateKey}T${time}+07:00`;
}

export const SPG_MOCK_PROFILE: SpgProfile = {
  id: "a1b2c3d4-0001-4000-8000-000000000001",
  fullName: "Caitlin Putri",
  username: "caitlin.spg",
  email: "caitlin@akbakery.id",
  phoneNumber: "0812-8844-2210",
  address: "Jl. Cinere Raya No. 18, Cinere, Kota Depok, Jawa Barat",
  role: "SPG",
};

export interface SpgInitialMockData {
  todayKey: string;
  profile: SpgProfile;
  assignments: SpgEventAssignment[];
  dailyStocks: SpgDailyStock[];
  stockHistory: SpgStockHistoryEntry[];
  deliveries: SpgDelivery[];
  sales: SpgSale[];
}

export function buildSpgMockData(now: Date = new Date()): SpgInitialMockData {
  const todayKey = getJakartaDateKey(now);
  const yesterdayKey = addDaysToDateKey(todayKey, -1);
  const plus3Key = addDaysToDateKey(todayKey, 3); // exclusive end -> 4 hari event (H-1 s/d H+2)

  const activePeriodId = "p0000001-0000-4000-8000-000000000001";

  const assignments: SpgEventAssignment[] = [
    {
      id: "asg-001",
      periodId: activePeriodId,
      eventId: "evt-mega-syariah",
      eventName: "Bazar Bank Mega Syariah",
      startsAt: dateKeyToWibIso(yesterdayKey),
      endsAt: dateKeyToWibIso(plus3Key),
      location:
        "Gedung Smesco lantai 3, Jl. Jenderal Gatot Subroto Kav. 94, Pancoran, Jakarta Selatan 12780",
      isActiveNow: true,
    },
    {
      id: "asg-002",
      periodId: "p0000002-0000-4000-8000-000000000002",
      eventId: "evt-bjb",
      eventName: "Bazar Bank BJB",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 4)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 7)),
      location:
        "Menara Bank BJB, Jl. Gatot Subroto Kav. 24, Jakarta Selatan 12930",
      isActiveNow: false,
    },
    {
      id: "asg-003",
      periodId: "p0000003-0000-4000-8000-000000000003",
      eventId: "evt-kemenkop",
      eventName: "Pekan UMKM Kemenkop",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 11)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 14)),
      location:
        "Jl. H. R. Rasuna Said Kav. 3-4, Kuningan Timur, Setiabudi, Jakarta Selatan 12950",
      isActiveNow: false,
    },
    {
      id: "asg-004",
      periodId: "p0000004-0000-4000-8000-000000000004",
      eventId: "evt-depok-expo",
      eventName: "Expo Kuliner Kota Depok",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 18)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 21)),
      location:
        "Balai Kota Depok, Jl. Margonda Raya No. 54, Pancoran Mas, Kota Depok 16431",
      isActiveNow: false,
    },
    {
      id: "asg-005",
      periodId: "p0000005-0000-4000-8000-000000000005",
      eventId: "evt-banteng",
      eventName: "Bazar UMKM Lapangan Banteng",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 24)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 27)),
      location: "Kompleks Lapangan Banteng Timur, Sawah Besar, Jakarta Pusat",
      isActiveNow: false,
    },
    {
      id: "asg-006",
      periodId: "p0000006-0000-4000-8000-000000000006",
      eventId: "evt-cinere",
      eventName: "Pop-Up Booth Cinere Bellevue",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 31)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 34)),
      location: "Cinere Bellevue Mall Atrium Utama, Cinere, Kota Depok",
      isActiveNow: false,
    },
    {
      id: "asg-007",
      periodId: "p0000007-0000-4000-8000-000000000007",
      eventId: "evt-mandiri",
      eventName: "Mandiri Culinary Friday",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 38)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 40)),
      location: "Plaza Mandiri, Jl. Gatot Subroto Kav. 36-38, Jakarta Selatan",
      isActiveNow: false,
    },
    {
      id: "asg-008",
      periodId: "p0000008-0000-4000-8000-000000000008",
      eventId: "evt-telkom",
      eventName: "Telkom Landmark Culinary Day",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 45)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 48)),
      location: "Telkom Landmark Tower, Jl. Gatot Subroto Kav. 52, Jakarta Selatan",
      isActiveNow: false,
    },
    {
      id: "asg-009",
      periodId: "p0000009-0000-4000-8000-000000000009",
      eventId: "evt-ui",
      eventName: "UI Entrepreneurship Bazaar",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 52)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 55)),
      location: "Balairung Universitas Indonesia, Beji, Kota Depok",
      isActiveNow: false,
    },
    {
      id: "asg-010",
      periodId: "p0000010-0000-4000-8000-000000000010",
      eventId: "evt-kemenperin",
      eventName: "Pameran Pangan Olahan Kemenperin",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 60)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 63)),
      location: "Plaza Industri Kemenperin, Jl. Gatot Subroto Kav. 52-53",
      isActiveNow: false,
    },
    {
      id: "asg-011",
      periodId: "p0000011-0000-4000-8000-000000000011",
      eventId: "evt-margo",
      eventName: "Festival Roti Margo City",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 68)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 71)),
      location: "Margo City Main Atrium, Jl. Margonda Raya No. 358, Kota Depok",
      isActiveNow: false,
    },
    {
      id: "asg-012",
      periodId: "p0000012-0000-4000-8000-000000000012",
      eventId: "evt-pim",
      eventName: "Healthy Lifestyle Expo Pondok Indah",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 76)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 79)),
      location: "Pondok Indah Mall 2 Atrium, Kebayoran Lama, Jakarta Selatan",
      isActiveNow: false,
    },
    {
      id: "asg-013",
      periodId: "p0000013-0000-4000-8000-000000000013",
      eventId: "evt-prapanca",
      eventName: "Pekan Koperasi Jakarta Selatan",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 84)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 87)),
      location: "Kantor Wali Kota Jakarta Selatan, Jl. Prapanca Raya No. 9",
      isActiveNow: false,
    },
    {
      id: "asg-014",
      periodId: "p0000014-0000-4000-8000-000000000014",
      eventId: "evt-bri",
      eventName: "BRI UMKM Brilian Fair",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 92)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 95)),
      location: "Menara BRILiaN, Jl. Gatot Subroto No. 177A, Jakarta Selatan",
      isActiveNow: false,
    },
    {
      id: "asg-015",
      periodId: "p0000015-0000-4000-8000-000000000015",
      eventId: "evt-senayan",
      eventName: "Jakarta Bakery & Coffee Week",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 100)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 103)),
      location: "Senayan City Main Hall, Jl. Asia Afrika Lot 19, Jakarta Pusat",
      isActiveNow: false,
    },
  ];

  const dailyStocks: SpgDailyStock[] = [
    {
      id: "stk-001",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "double-choco",
      productName: "Double Choco Salt Bread",
      categorySlug: "salt-bread",
      categoryLabel: "Salt bread",
      unitPrice: 16000,
      imageUrl: "/images/products/double-choco.webp",
      initialStock: 25,
      confirmedOpeningStock: 10,
      restockedReceived: 6,
      inTransitQuantity: 9,
      realTimeStock: 4,
    },
    {
      id: "stk-002",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "smoke-beef-personal",
      productName: "Smoke Beef Personal Roll",
      categorySlug: "roti-gulung",
      categoryLabel: "Roti gulung",
      unitPrice: 14000,
      imageUrl: "/images/products/smoke-beef-personal.webp",
      initialStock: 12,
      confirmedOpeningStock: 10,
      restockedReceived: 0,
      inTransitQuantity: 2,
      realTimeStock: 8,
    },
    {
      id: "stk-003",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "choco-banana",
      productName: "Choco Banana",
      categorySlug: "roti-manis",
      categoryLabel: "Roti manis",
      unitPrice: 9000,
      imageUrl: "/images/products/choco-banana.webp",
      initialStock: 15,
      confirmedOpeningStock: 15,
      restockedReceived: 0,
      inTransitQuantity: 0,
      realTimeStock: 2,
    },
    {
      id: "stk-004",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "original-salt-bread",
      productName: "Original Salt Bread",
      categorySlug: "salt-bread",
      categoryLabel: "Salt bread",
      unitPrice: 10000,
      imageUrl: "/images/products/original-salt-bread.webp",
      initialStock: 18,
      confirmedOpeningStock: 14,
      restockedReceived: 4,
      inTransitQuantity: 0,
      realTimeStock: 9,
    },
    {
      id: "stk-005",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "cranberry-cheese",
      productName: "Cranberry Cheese Sourdough",
      categorySlug: "sourdough",
      categoryLabel: "Sourdough",
      unitPrice: 15000,
      imageUrl: "/images/products/cranberry-cheese.webp",
      initialStock: 10,
      confirmedOpeningStock: 10,
      restockedReceived: 0,
      inTransitQuantity: 0,
      realTimeStock: 5,
    },
    {
      id: "stk-006",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "roti-abon",
      productName: "Roti Abon Sapi",
      categorySlug: "roti-gurih",
      categoryLabel: "Roti gurih",
      unitPrice: 11000,
      imageUrl: "/images/products/roti-abon.webp",
      initialStock: 10,
      confirmedOpeningStock: 10,
      restockedReceived: 0,
      inTransitQuantity: 0,
      realTimeStock: 0,
    },
    {
      id: "stk-007",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "garlic-bread",
      productName: "Garlic Butter Salt Bread",
      categorySlug: "salt-bread",
      categoryLabel: "Salt bread",
      unitPrice: 12000,
      imageUrl: "/images/products/garlic-bread.webp",
      initialStock: 14,
      confirmedOpeningStock: 14,
      restockedReceived: 0,
      inTransitQuantity: 0,
      realTimeStock: 7,
    },
    {
      id: "stk-008",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "smoke-beef-sourdough",
      productName: "Smoke Beef Sourdough",
      categorySlug: "sourdough",
      categoryLabel: "Sourdough",
      unitPrice: 18000,
      imageUrl: "/images/products/smoke-beef-sourdough.webp",
      initialStock: 10,
      confirmedOpeningStock: 8,
      restockedReceived: 2,
      inTransitQuantity: 0,
      realTimeStock: 6,
    },
    {
      id: "stk-009",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "roti-milk-cheese-loaf",
      productName: "Milk Cheese Loaf",
      categorySlug: "roti-tawar",
      categoryLabel: "Roti tawar",
      unitPrice: 22000,
      imageUrl: "/images/products/roti-milk-cheese-loaf.webp",
      initialStock: 8,
      confirmedOpeningStock: 8,
      restockedReceived: 0,
      inTransitQuantity: 0,
      realTimeStock: 4,
    },
    {
      id: "stk-010",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "black-cranberry-loaf",
      productName: "Black Cranberry Loaf",
      categorySlug: "roti-tawar",
      categoryLabel: "Roti tawar",
      unitPrice: 26000,
      imageUrl: "/images/products/black-cranberry-loaf.webp",
      initialStock: 6,
      confirmedOpeningStock: 6,
      restockedReceived: 0,
      inTransitQuantity: 0,
      realTimeStock: 3,
    },
    {
      id: "stk-011",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "roti-coklat-keju",
      productName: "Roti Coklat Keju",
      categorySlug: "roti-manis",
      categoryLabel: "Roti manis",
      unitPrice: 11000,
      imageUrl: "/images/products/roti-coklat-keju.webp",
      initialStock: 12,
      confirmedOpeningStock: 12,
      restockedReceived: 0,
      inTransitQuantity: 0,
      realTimeStock: 6,
    },
    {
      id: "stk-012",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "roti-sosis",
      productName: "Roti Sosis Sapi",
      categorySlug: "roti-gurih",
      categoryLabel: "Roti gurih",
      unitPrice: 10000,
      imageUrl: "/images/products/roti-sosis.webp",
      initialStock: 12,
      confirmedOpeningStock: 12,
      restockedReceived: 0,
      inTransitQuantity: 0,
      realTimeStock: 5,
    },
    {
      id: "stk-013",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "strawberry-cheese",
      productName: "Strawberry Cheese Roll",
      categorySlug: "roti-gulung",
      categoryLabel: "Roti gulung",
      unitPrice: 12000,
      imageUrl: "/images/products/strawberry-cheese.webp",
      initialStock: 10,
      confirmedOpeningStock: 10,
      restockedReceived: 0,
      inTransitQuantity: 0,
      realTimeStock: 4,
    },
    {
      id: "stk-014",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "whole-chocochips",
      productName: "Whole Chocochips Bolu",
      categorySlug: "bolu-cake",
      categoryLabel: "Bolu & cake",
      unitPrice: 38000,
      imageUrl: "/images/products/whole-chocochips.webp",
      initialStock: 6,
      confirmedOpeningStock: 6,
      restockedReceived: 0,
      inTransitQuantity: 0,
      realTimeStock: 3,
    },
    {
      id: "stk-015",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "croissant-butter-pie",
      productName: "Danish Butter Pastry",
      categorySlug: "pastry-pie",
      categoryLabel: "Pastry & pie",
      unitPrice: 15000,
      imageUrl: "/images/products/original-salt-bread.webp",
      initialStock: 10,
      confirmedOpeningStock: 10,
      restockedReceived: 0,
      inTransitQuantity: 0,
      realTimeStock: 7,
    },
    {
      id: "stk-016",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "lemper-ayam-tradisional",
      productName: "Lemper Ayam Spesial",
      categorySlug: "kue-tradisional",
      categoryLabel: "Kue tradisional",
      unitPrice: 7500,
      imageUrl: "/images/products/roti-abon.webp",
      initialStock: 20,
      confirmedOpeningStock: 20,
      restockedReceived: 0,
      inTransitQuantity: 0,
      realTimeStock: 11,
    },
  ];

  const stockHistory: SpgStockHistoryEntry[] = [
    {
      id: "hist-001",
      dailyStockId: "stk-001",
      productId: "double-choco",
      productName: "Double Choco Salt Bread",
      action: "OPENING",
      delta: 10,
      availableBefore: 0,
      availableAfter: 10,
      occurredAt: dateKeyToWibIso(todayKey, "07:45:00"),
      note: "Stok pembukaan booth pagi",
    },
    {
      id: "hist-002",
      dailyStockId: "stk-001",
      productId: "double-choco",
      productName: "Double Choco Salt Bread",
      action: "REPLENISHMENT_RECEIVED",
      delta: 6,
      availableBefore: 10,
      availableAfter: 16,
      occurredAt: dateKeyToWibIso(todayKey, "08:20:00"),
      note: "Tambahan stok dari Owner dikonfirmasi sampai",
    },
    {
      id: "hist-003",
      dailyStockId: "stk-001",
      productId: "double-choco",
      productName: "Double Choco Salt Bread",
      action: "SALE",
      delta: -9,
      availableBefore: 16,
      availableAfter: 7,
      occurredAt: dateKeyToWibIso(todayKey, "10:51:00"),
      note: "Penjualan POS (Transfer)",
    },
    {
      id: "hist-004",
      dailyStockId: "stk-001",
      productId: "double-choco",
      productName: "Double Choco Salt Bread",
      action: "SALE",
      delta: -3,
      availableBefore: 7,
      availableAfter: 4,
      occurredAt: dateKeyToWibIso(todayKey, "11:25:00"),
      note: "Penjualan POS (QRIS)",
    },
    ...Array.from({ length: 12 }, (_, i): SpgStockHistoryEntry => {
      const stock = dailyStocks[(i + 1) % dailyStocks.length]!;
      const isSale = i % 3 !== 0;
      const delta = isSale ? -(2 + (i % 4)) : 4;
      const hour = String(8 + Math.floor(i / 2)).padStart(2, "0");
      const min = String(10 + ((i * 11) % 48)).padStart(2, "0");
      return {
        id: `hist-${String(i + 5).padStart(3, "0")}`,
        dailyStockId: stock.id,
        productId: stock.productId,
        productName: stock.productName,
        action: isSale ? "SALE" : "REPLENISHMENT_RECEIVED",
        delta,
        availableBefore: stock.realTimeStock - delta,
        availableAfter: stock.realTimeStock,
        occurredAt: dateKeyToWibIso(todayKey, `${hour}:${min}:00`),
        note: isSale
          ? `Penjualan POS (${i % 2 === 0 ? "QRIS" : "Tunai"})`
          : "Tambahan stok batch siang diterima utuh",
      };
    }),
  ];

  const deliveries: SpgDelivery[] = [
    {
      id: "del-002",
      periodId: activePeriodId,
      sentByName: "Owner",
      sentAt: dateKeyToWibIso(todayKey, "09:30:00"),
      dispatchNote: "Restock siang untuk stok yang cepat habis di booth.",
      items: [
        {
          id: "del-002-i1",
          dailyStockId: "stk-001",
          productId: "double-choco",
          productName: "Double Choco Salt Bread",
          quantity: 9,
          status: "IN_TRANSIT",
          reportedQuantity: null,
          reviewNote: null,
        },
        {
          id: "del-002-i2",
          dailyStockId: "stk-002",
          productId: "smoke-beef-personal",
          productName: "Smoke Beef Personal Roll",
          quantity: 2,
          status: "IN_TRANSIT",
          reportedQuantity: null,
          reviewNote: null,
        },
      ],
    },
    {
      id: "del-001",
      periodId: activePeriodId,
      sentByName: "Owner",
      sentAt: dateKeyToWibIso(todayKey, "08:15:00"),
      dispatchNote: "Tambahan pagi setelah jam buka bazar.",
      items: [
        {
          id: "del-001-i1",
          dailyStockId: "stk-001",
          productId: "double-choco",
          productName: "Double Choco Salt Bread",
          quantity: 6,
          status: "RECEIVED",
          reportedQuantity: 6,
          reviewNote: null,
        },
      ],
    },
    ...Array.from({ length: 13 }, (_, i): SpgDelivery => {
      const stock = dailyStocks[(i + 2) % dailyStocks.length]!;
      const isPending = i === 0;
      const isReview = i === 1;
      const qty = 6 + (i % 7) * 2;
      const dayKey = i < 5 ? todayKey : yesterdayKey;
      const hour = String(8 + (i % 8)).padStart(2, "0");
      return {
        id: `del-${String(i + 3).padStart(3, "0")}`,
        periodId: activePeriodId,
        sentByName: i % 3 === 0 ? "Owner" : "Nadia (Admin)",
        sentAt: dateKeyToWibIso(dayKey, `${hour}:20:00`),
        dispatchNote: `Pengiriman batch #${i + 3} untuk etalase utama booth.`,
        items: [
          {
            id: `del-${i + 3}-i1`,
            dailyStockId: stock.id,
            productId: stock.productId,
            productName: stock.productName,
            quantity: qty,
            status: isPending
              ? "IN_TRANSIT"
              : isReview
                ? "NEEDS_REVIEW"
                : "RECEIVED",
            reportedQuantity: isPending ? null : isReview ? qty - 1 : qty,
            reviewNote: isReview
              ? "Kurang 1 pcs saat pengecekan fisik di meja booth."
              : null,
          },
        ],
      };
    }),
  ];

  const extraCustomerNames = [
    "Dina",
    "Pak Hendra",
    "Nadia",
    "Bapak Irfan",
    null,
    "Ibu Dewi",
    "Rizky",
    null,
    "Salsabila",
    "Bagas",
    "Ibu Ratna",
  ];

  const sales: SpgSale[] = [
    {
      id: "sale-today-3",
      periodId: activePeriodId,
      transactionDate: todayKey,
      transactionAt: dateKeyToWibIso(todayKey, "11:25:00"),
      paymentMethod: "QRIS",
      customerName: null,
      customerWhatsapp: null,
      totalAmount: 76000,
      totalQuantity: 5,
      requestKey: "seed-today-3",
      items: [
        {
          id: "si-t3-1",
          productId: "double-choco",
          productName: "Double Choco Salt Bread",
          imageUrl: "/images/products/double-choco.webp",
          quantity: 3,
          unitPrice: 16000,
          subtotal: 48000,
        },
        {
          id: "si-t3-2",
          productId: "smoke-beef-personal",
          productName: "Smoke Beef Personal Roll",
          imageUrl: "/images/products/smoke-beef-personal.webp",
          quantity: 2,
          unitPrice: 14000,
          subtotal: 28000,
        },
      ],
    },
    {
      id: "sale-today-2",
      periodId: activePeriodId,
      transactionDate: todayKey,
      transactionAt: dateKeyToWibIso(todayKey, "10:51:00"),
      paymentMethod: "TRANSFER",
      customerName: "Amrul",
      customerWhatsapp: "0858-8779-3290",
      totalAmount: 144000,
      totalQuantity: 9,
      requestKey: "seed-today-2",
      items: [
        {
          id: "si-t2-1",
          productId: "double-choco",
          productName: "Double Choco Salt Bread",
          imageUrl: "/images/products/double-choco.webp",
          quantity: 9,
          unitPrice: 16000,
          subtotal: 144000,
        },
      ],
    },
    {
      id: "sale-today-1",
      periodId: activePeriodId,
      transactionDate: todayKey,
      transactionAt: dateKeyToWibIso(todayKey, "09:40:00"),
      paymentMethod: "TUNAI",
      customerName: "Siti",
      customerWhatsapp: null,
      totalAmount: 42000,
      totalQuantity: 4,
      requestKey: "seed-today-1",
      items: [
        {
          id: "si-t1-1",
          productId: "choco-banana",
          productName: "Choco Banana",
          imageUrl: "/images/products/choco-banana.webp",
          quantity: 3,
          unitPrice: 9000,
          subtotal: 27000,
        },
        {
          id: "si-t1-2",
          productId: "cranberry-cheese",
          productName: "Cranberry Cheese Sourdough",
          imageUrl: "/images/products/cranberry-cheese.webp",
          quantity: 1,
          unitPrice: 15000,
          subtotal: 15000,
        },
      ],
    },
    {
      id: "sale-yest-2",
      periodId: activePeriodId,
      transactionDate: yesterdayKey,
      transactionAt: dateKeyToWibIso(yesterdayKey, "15:10:00"),
      paymentMethod: "QRIS",
      customerName: "Ibu Rina — Divisi HR",
      customerWhatsapp: "0813-2201-9981",
      totalAmount: 90000,
      totalQuantity: 7,
      requestKey: "seed-yest-2",
      items: [
        {
          id: "si-y2-1",
          productId: "cranberry-cheese",
          productName: "Cranberry Cheese Sourdough",
          imageUrl: "/images/products/cranberry-cheese.webp",
          quantity: 4,
          unitPrice: 15000,
          subtotal: 60000,
        },
        {
          id: "si-y2-2",
          productId: "original-salt-bread",
          productName: "Original Salt Bread",
          imageUrl: "/images/products/original-salt-bread.webp",
          quantity: 3,
          unitPrice: 10000,
          subtotal: 30000,
        },
      ],
    },
    {
      id: "sale-yest-1",
      periodId: activePeriodId,
      transactionDate: yesterdayKey,
      transactionAt: dateKeyToWibIso(yesterdayKey, "11:05:00"),
      paymentMethod: "TUNAI",
      customerName: null,
      customerWhatsapp: null,
      totalAmount: 64000,
      totalQuantity: 4,
      requestKey: "seed-yest-1",
      items: [
        {
          id: "si-y1-1",
          productId: "double-choco",
          productName: "Double Choco Salt Bread",
          imageUrl: "/images/products/double-choco.webp",
          quantity: 4,
          unitPrice: 16000,
          subtotal: 64000,
        },
      ],
    },
    ...Array.from({ length: 11 }, (_, i): SpgSale => {
      const isToday = i < 6;
      const dayKey = isToday ? todayKey : yesterdayKey;
      const stockA = dailyStocks[(i + 3) % dailyStocks.length]!;
      const stockB = dailyStocks[(i + 7) % dailyStocks.length]!;
      const qtyA = 2 + (i % 3);
      const qtyB = 1 + (i % 2);
      const subtotalA = qtyA * stockA.unitPrice;
      const subtotalB = qtyB * stockB.unitPrice;
      const method =
        i % 3 === 0 ? "QRIS" : i % 3 === 1 ? "TUNAI" : "TRANSFER";
      const hour = String(9 + (i % 7)).padStart(2, "0");
      const min = String(12 + ((i * 7) % 45)).padStart(2, "0");
      const cust = extraCustomerNames[i % extraCustomerNames.length] ?? null;

      return {
        id: `sale-extra-${i + 1}`,
        periodId: activePeriodId,
        transactionDate: dayKey,
        transactionAt: dateKeyToWibIso(dayKey, `${hour}:${min}:00`),
        paymentMethod: method,
        customerName: cust,
        customerWhatsapp: cust ? `0812-7700-10${String(i + 10)}` : null,
        totalAmount: subtotalA + subtotalB,
        totalQuantity: qtyA + qtyB,
        requestKey: `seed-extra-${i + 1}`,
        items: [
          {
            id: `si-ex-${i + 1}-a`,
            productId: stockA.productId,
            productName: stockA.productName,
            imageUrl: stockA.imageUrl,
            quantity: qtyA,
            unitPrice: stockA.unitPrice,
            subtotal: subtotalA,
          },
          {
            id: `si-ex-${i + 1}-b`,
            productId: stockB.productId,
            productName: stockB.productName,
            imageUrl: stockB.imageUrl,
            quantity: qtyB,
            unitPrice: stockB.unitPrice,
            subtotal: subtotalB,
          },
        ],
      };
    }),
  ];

  return {
    todayKey,
    profile: SPG_MOCK_PROFILE,
    assignments,
    dailyStocks,
    stockHistory,
    deliveries,
    sales,
  };
}
