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
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 10)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 13)),
      location:
        "Menara Bank BJB, Jl. Gatot Subroto Kav. 24, Jakarta Selatan 12930",
      isActiveNow: false,
    },
    {
      id: "asg-003",
      periodId: "p0000003-0000-4000-8000-000000000003",
      eventId: "evt-kemenkop",
      eventName: "Pekan UMKM Kemenkop",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 28)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 31)),
      location:
        "Jl. H. R. Rasuna Said Kav. 3-4, Kuningan Timur, Setiabudi, Jakarta Selatan 12950",
      isActiveNow: false,
    },
    {
      id: "asg-004",
      periodId: "p0000004-0000-4000-8000-000000000004",
      eventId: "evt-depok-expo",
      eventName: "Expo Kuliner Kota Depok",
      startsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 52)),
      endsAt: dateKeyToWibIso(addDaysToDateKey(todayKey, 55)),
      location:
        "Balai Kota Depok, Jl. Margonda Raya No. 54, Pancoran Mas, Kota Depok 16431",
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
      initialStock: 25, // 10 awal + 6 restock diterima + 9 IN_TRANSIT
      confirmedOpeningStock: 10,
      restockedReceived: 6,
      inTransitQuantity: 9,
      realTimeStock: 4, // 16 diterima - 12 terjual
    },
    {
      id: "stk-002",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "smoke-beef-personal",
      productName: "Smoke Beef Personal Sweet Bread",
      categorySlug: "roti-manis",
      categoryLabel: "Roti manis",
      unitPrice: 14000,
      imageUrl: "/images/products/smoke-beef-personal.webp",
      initialStock: 12, // 10 awal + 2 IN_TRANSIT
      confirmedOpeningStock: 10,
      restockedReceived: 0,
      inTransitQuantity: 2,
      realTimeStock: 8, // 10 diterima - 2 terjual
    },
    {
      id: "stk-003",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "choco-banana",
      productName: "Choco Banana Sweet Bread",
      categorySlug: "roti-manis",
      categoryLabel: "Roti manis",
      unitPrice: 9000,
      imageUrl: "/images/products/choco-banana.webp",
      initialStock: 10,
      confirmedOpeningStock: 10,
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
      unitPrice: 12000,
      imageUrl: "/images/products/original-salt-bread.webp",
      initialStock: 12,
      confirmedOpeningStock: 12,
      restockedReceived: 0,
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
      unitPrice: 18000,
      imageUrl: "/images/products/cranberry-cheese.webp",
      initialStock: 8,
      confirmedOpeningStock: 8,
      restockedReceived: 0,
      inTransitQuantity: 0,
      realTimeStock: 5,
    },
    {
      id: "stk-006",
      periodId: activePeriodId,
      stockDate: todayKey,
      productId: "roti-abon",
      productName: "Roti Abon Sweet Bread",
      categorySlug: "roti-manis",
      categoryLabel: "Roti manis",
      unitPrice: 11000,
      imageUrl: "/images/products/roti-abon.webp",
      initialStock: 10,
      confirmedOpeningStock: 10,
      restockedReceived: 0,
      inTransitQuantity: 0,
      realTimeStock: 0, // Habis — untuk uji indikator stok habis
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
          productName: "Smoke Beef Personal Sweet Bread",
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
  ];

  const sales: SpgSale[] = [
    // Hari ini (sedang berjalan)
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
          productName: "Smoke Beef Personal Sweet Bread",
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
      totalAmount: 45000,
      totalQuantity: 4,
      requestKey: "seed-today-1",
      items: [
        {
          id: "si-t1-1",
          productId: "choco-banana",
          productName: "Choco Banana Sweet Bread",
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
          unitPrice: 18000,
          subtotal: 18000,
        },
      ],
    },
    // Kemarin (Rekap Hari Selesai)
    {
      id: "sale-yest-2",
      periodId: activePeriodId,
      transactionDate: yesterdayKey,
      transactionAt: dateKeyToWibIso(yesterdayKey, "15:10:00"),
      paymentMethod: "QRIS",
      customerName: "Ibu Rina — Divisi HR",
      customerWhatsapp: "0813-2201-9981",
      totalAmount: 108000,
      totalQuantity: 6,
      requestKey: "seed-yest-2",
      items: [
        {
          id: "si-y2-1",
          productId: "cranberry-cheese",
          productName: "Cranberry Cheese Sourdough",
          imageUrl: "/images/products/cranberry-cheese.webp",
          quantity: 4,
          unitPrice: 18000,
          subtotal: 72000,
        },
        {
          id: "si-y2-2",
          productId: "original-salt-bread",
          productName: "Original Salt Bread",
          imageUrl: "/images/products/original-salt-bread.webp",
          quantity: 3,
          unitPrice: 12000,
          subtotal: 36000,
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
