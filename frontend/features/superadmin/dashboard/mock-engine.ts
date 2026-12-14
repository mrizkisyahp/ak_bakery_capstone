import {
  formatDateRangeLabelId,
  formatShortWeekRangeId,
} from "./formatters";
import type {
  ChannelKind,
  ChannelRevenueSlice,
  DashboardOverviewData,
  DashboardPeriodFilter,
  DateRangeMeta,
  DemandForecastData,
  ExpenseScopeType,
  ExpenseTreatment,
  FeedbackDrilldownData,
  FeedbackRatingFilter,
  FeedbackSourceRow,
  FeedbackSourceSlice,
  FinanceExpenseDrilldown,
  FinanceIncomeDrilldown,
  ForecastPredictionItem,
  ParetoTier,
  PaymentMethod,
  PriceHistoryDrilldownData,
  ProductDrilldownData,
  ProductParetoItem,
  RecentPriceChangeItem,
  SnackboxPerformanceItem,
  TopExpenseCategoryItem,
  TrendGranularity,
  TrendSeriesPoint,
} from "./types";
import { EXPENSE_SCOPE_LABELS } from "./types";

// =============================================================================
// Raw 7-Dataset Seed Structures (Deterministik & SSR-safe, bebas Math.random)
// =============================================================================

interface RawProduct {
  id: string;
  code: string | null;
  name: string;
  shortName: string;
  categoryId: string;
  categoryName: string;
  retailPrice: number;
  hpp: number;
}

interface RawSnackbox {
  id: string;
  name: string;
  price: number;
  hpp: number; // termasuk biaya kemasan
  components: { productId: string; qtyPerPackage: number }[];
}

interface RawSaleLine {
  saleId: string;
  date: string; // YYYY-MM-DD
  channelKind: ChannelKind;
  channelName: string;
  branchId?: string;
  branchName?: string;
  branchCity?: string;
  periodId?: string;
  eventName?: string;
  periodLocation?: string;
  itemType: "PRODUCT" | "SNACKBOX";
  productId?: string;
  snackboxId?: string;
  quantity: number;
  subtotal: number;
  hppTotal: number;
  paymentMethod: PaymentMethod;
}

interface RawExpense {
  id: string;
  date: string;
  categoryId: string;
  categoryName: string;
  treatment: ExpenseTreatment;
  scopeType: "GENERAL" | "EVENT" | "CONSIGNMENT";
  scopeDetailId?: string;
  scopeDetailLabel?: string;
  paymentMethod: PaymentMethod;
  description: string;
  amount: number;
}

interface RawPriceEntry {
  id: string;
  productId: string;
  effectiveAt: string;
  retailPrice: number;
  hpp: number;
}

interface RawFeedback {
  id: string;
  submittedAt: string;
  isEventFeedback: boolean;
  periodId?: string;
  eventLabel?: string;
  sourceText: string;
  customerName: string;
  rating: number;
  review: string;
}

const CATEGORIES = [
  { categoryId: "cat-salt-bread", categoryName: "Salt Bread" },
  { categoryId: "cat-sweet-bun", categoryName: "Sweet Bun" },
  { categoryId: "cat-savory", categoryName: "Savory" },
  { categoryId: "cat-loaf", categoryName: "Loaf & Sourdough" },
  { categoryId: "cat-pastry", categoryName: "Pastry & Croissant" },
] as const;

const PRODUCTS: RawProduct[] = [
  {
    id: "prod-salt-bread",
    code: "P006",
    name: "Original Salt Bread",
    shortName: "Salt Bread",
    categoryId: "cat-salt-bread",
    categoryName: "Salt Bread",
    retailPrice: 19000,
    hpp: 10800,
  },
  {
    id: "prod-double-choco",
    code: "P007",
    name: "Double Choco Salt Bread",
    shortName: "Dbl Choco",
    categoryId: "cat-salt-bread",
    categoryName: "Salt Bread",
    retailPrice: 16000,
    hpp: 9280,
  },
  {
    id: "prod-choco-banana",
    code: "P011",
    name: "Choco Banana Sweet Bread",
    shortName: "Choco Bnn",
    categoryId: "cat-sweet-bun",
    categoryName: "Sweet Bun",
    retailPrice: 15000,
    hpp: 8700,
  },
  {
    id: "prod-garlic-cheese",
    code: "P014",
    name: "Garlic Cheese Bread",
    shortName: "Garlic Chs",
    categoryId: "cat-savory",
    categoryName: "Savory",
    retailPrice: 18000,
    hpp: 10080,
  },
  {
    id: "prod-roti-abon",
    code: "P018",
    name: "Roti Abon Sapi",
    shortName: "Roti Abon",
    categoryId: "cat-savory",
    categoryName: "Savory",
    retailPrice: 16500,
    hpp: 9500,
  },
  {
    id: "prod-cranberry-loaf",
    code: "P021",
    name: "Cranberry Cheese Loaf",
    shortName: "Cranberry",
    categoryId: "cat-loaf",
    categoryName: "Loaf & Sourdough",
    retailPrice: 31500,
    hpp: 20500,
  },
  {
    id: "prod-smoked-beef",
    code: "P024",
    name: "Smoked Beef Personal",
    shortName: "Smoke Bf",
    categoryId: "cat-savory",
    categoryName: "Savory",
    retailPrice: 17500,
    hpp: 10200,
  },
  {
    id: "prod-sourdough-cheese",
    code: "P027",
    name: "Double Cheese Sourdough",
    shortName: "Sourdough",
    categoryId: "cat-loaf",
    categoryName: "Loaf & Sourdough",
    retailPrice: 34000,
    hpp: 20100,
  },
  {
    id: "prod-strawberry-cheese",
    code: "P030",
    name: "Strawberry Cheese Bun",
    shortName: "Strw Chs",
    categoryId: "cat-sweet-bun",
    categoryName: "Sweet Bun",
    retailPrice: 15500,
    hpp: 8900,
  },
  {
    id: "prod-cheese-croissant",
    code: "P032",
    name: "Butter Cheese Croissant",
    shortName: "Croissant",
    categoryId: "cat-pastry",
    categoryName: "Pastry & Croissant",
    retailPrice: 21000,
    hpp: 12400,
  },
  {
    id: "prod-tawar-jadul",
    code: "P035",
    name: "Roti Tawar Jadul",
    shortName: "Tawar Jdl",
    categoryId: "cat-loaf",
    categoryName: "Loaf & Sourdough",
    retailPrice: 22000,
    hpp: 12800,
  },
  {
    id: "prod-mocha-roll",
    code: "P039",
    name: "Mocha Nougat Roll",
    shortName: "Mocha Roll",
    categoryId: "cat-sweet-bun",
    categoryName: "Sweet Bun",
    retailPrice: 28000,
    hpp: 16200,
  },
];

const PRODUCT_MAP = new Map(PRODUCTS.map((p) => [p.id, p]));

const SNACKBOXES: RawSnackbox[] = [
  {
    id: "sb-meeting-a",
    name: "Paket Meeting A",
    price: 38000,
    hpp: 23200,
    components: [
      { productId: "prod-salt-bread", qtyPerPackage: 1 },
      { productId: "prod-choco-banana", qtyPerPackage: 1 },
      { productId: "prod-roti-abon", qtyPerPackage: 1 },
    ],
  },
  {
    id: "sb-arisan-b",
    name: "Paket Arisan B",
    price: 35000,
    hpp: 21500,
    components: [
      { productId: "prod-double-choco", qtyPerPackage: 1 },
      { productId: "prod-garlic-cheese", qtyPerPackage: 1 },
    ],
  },
  {
    id: "sb-kantor-c",
    name: "Paket Kantor C",
    price: 42000,
    hpp: 25600,
    components: [
      { productId: "prod-salt-bread", qtyPerPackage: 1 },
      { productId: "prod-smoked-beef", qtyPerPackage: 1 },
      { productId: "prod-strawberry-cheese", qtyPerPackage: 1 },
    ],
  },
  {
    id: "sb-pengajian-d",
    name: "Paket Pengajian D",
    price: 32000,
    hpp: 19800,
    components: [
      { productId: "prod-choco-banana", qtyPerPackage: 1 },
      { productId: "prod-roti-abon", qtyPerPackage: 1 },
    ],
  },
  {
    id: "sb-ultah-e",
    name: "Paket Ulang Tahun E",
    price: 45000,
    hpp: 27400,
    components: [
      { productId: "prod-double-choco", qtyPerPackage: 1 },
      { productId: "prod-cheese-croissant", qtyPerPackage: 1 },
      { productId: "prod-mocha-roll", qtyPerPackage: 1 },
    ],
  },
];

const SNACKBOX_MAP = new Map(SNACKBOXES.map((s) => [s.id, s]));

const CONSIGNMENT_BRANCHES = [
  { branchId: "br-buahbatu", branchName: "Transmart Buah Batu", branchCity: "Bandung" },
  { branchId: "br-tsm", branchName: "Transmart Trans Studio", branchCity: "Bandung" },
  { branchId: "br-cipadung", branchName: "Transmart Cipadung", branchCity: "Bandung" },
  { branchId: "br-cibubur", branchName: "Transmart Cibubur", branchCity: "Depok" },
] as const;

const EVENT_PERIODS = [
  {
    periodId: "ep-pemkot-des",
    eventId: "ev-pemkot",
    eventName: "Bazar Pemkot",
    periodLocation: "Balai Kota Bandung",
    startsAt: "2026-12-01T08:00:00+07:00",
    endsAt: "2026-12-07T21:00:00+07:00",
  },
  {
    periodId: "ep-pvj-des",
    eventId: "ev-pvj",
    eventName: "Festival Kuliner",
    periodLocation: "PVJ Bandung",
    startsAt: "2026-12-08T09:00:00+07:00",
    endsAt: "2026-12-13T21:00:00+07:00",
  },
  {
    periodId: "ep-dago-nov",
    eventId: "ev-cfd",
    eventName: "Car Free Day",
    periodLocation: "Dago Bandung",
    startsAt: "2026-11-15T06:00:00+07:00",
    endsAt: "2026-11-22T12:00:00+07:00",
  },
  {
    periodId: "ep-itb-okt",
    eventId: "ev-kampus",
    eventName: "Bazar Kampus",
    periodLocation: "ITB Ganesha",
    startsAt: "2026-10-10T08:00:00+07:00",
    endsAt: "2026-10-14T18:00:00+07:00",
  },
] as const;

const EXPENSE_CATEGORIES: {
  categoryId: string;
  categoryName: string;
  treatment: ExpenseTreatment;
}[] = [
  { categoryId: "exp-bahan", categoryName: "Bahan Baku", treatment: "COGS_PURCHASE" },
  { categoryId: "exp-gaji", categoryName: "Gaji Tim", treatment: "OPERATING_EXPENSE" },
  { categoryId: "exp-sewa", categoryName: "Sewa Event", treatment: "OPERATING_EXPENSE" },
  { categoryId: "exp-kemasan", categoryName: "Kemasan & Dus", treatment: "COGS_PURCHASE" },
  { categoryId: "exp-kas-kecil", categoryName: "Kas Kecil", treatment: "OWNER_DRAW_OR_PETTY_CASH" },
  { categoryId: "exp-utilitas", categoryName: "Listrik & Gas LPG", treatment: "OPERATING_EXPENSE" },
];

// =============================================================================
// Date Utilities (UTC Calendar Math agar 100% deterministik antara SSR & Client)
// =============================================================================

function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function toYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDaysYmd(ymd: string, deltaDays: number): string {
  const dt = parseYmd(ymd);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return toYmd(dt);
}

function daysBetweenInclusive(fromYmd: string, toYmdVal: string): number {
  const ms = parseYmd(toYmdVal).getTime() - parseYmd(fromYmd).getTime();
  return Math.max(1, Math.floor(ms / 86_400_000) + 1);
}

function clampDayInMonth(year: number, monthIndex0: number, day: number): string {
  const lastDay = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
  const clamped = Math.min(day, lastDay);
  return toYmd(new Date(Date.UTC(year, monthIndex0, clamped)));
}

function getIsoMondayYmd(ymd: string): string {
  const dt = parseYmd(ymd);
  const dow = dt.getUTCDay(); // 0=Min, 1=Sen, ..., 6=Sab
  const diff = dow === 0 ? -6 : 1 - dow;
  dt.setUTCDate(dt.getUTCDate() + diff);
  return toYmd(dt);
}

function normalizeFeedbackSource(isEvent: boolean, sourceText: string): string {
  if (isEvent) return "Event";
  const cleaned = sourceText.trim();
  if (!cleaned) return "Sumber Lainnya";
  const lower = cleaned.toLowerCase();
  if (lower === "ig" || lower === "instagram") return "Instagram";
  if (lower === "wa" || lower === "whatsapp") return "WhatsApp";
  if (lower === "web" || lower === "website" || lower === "landing page") {
    return "Website";
  }
  return cleaned
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function calcDeltaPct(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return round1(((current - previous) / Math.abs(previous)) * 100);
}

// =============================================================================
// Deterministic Multi-Year Seed Generator (2025-01-01 s/d todayKey)
// =============================================================================

interface MockDataset {
  todayKey: string;
  sales: RawSaleLine[];
  expenses: RawExpense[];
  priceHistory: RawPriceEntry[];
  feedbacks: RawFeedback[];
}

const DATASET_CACHE = new Map<string, MockDataset>();

function buildDeterministicDataset(todayKey: string): MockDataset {
  const cached = DATASET_CACHE.get(todayKey);
  if (cached) return cached;

  const sales: RawSaleLine[] = [];
  const expenses: RawExpense[] = [];
  let saleSeq = 1;
  let expSeq = 1;

  // Bangun transaksi realistis dari Jan 2025 hingga todayKey
  const startDate = "2025-01-03";
  let cursor = startDate;
  let dayIdx = 0;

  while (cursor <= todayKey) {
    const dt = parseYmd(cursor);
    const year = dt.getUTCFullYear();
    const month = dt.getUTCMonth() + 1;
    const day = dt.getUTCDate();
    const dow = dt.getUTCDay();
    // Pertumbuhan realistis 2026 vs 2025 (~12%) dan puncak Desember
    const yearScale = year === 2026 ? 1.12 : 1.0;
    const seasonScale = month === 12 ? 1.14 : month === 11 ? 1.04 : 0.96;
    const scale = yearScale * seasonScale;

    // 1. Konsinyasi Transmart (4 cabang, rutin setiap 2 hari atau akhir pekan)
    if (dayIdx % 2 === 0 || dow === 0 || dow === 6) {
      const branchWeights = [1.45, 0.92, 0.65, 0.44];
      CONSIGNMENT_BRANCHES.forEach((br, bIdx) => {
        if (bIdx >= 2 && dayIdx % 4 !== 0) return;
        const saleId = `sale-cons-${saleSeq++}`;
        const pickedIndices = [0, 1, 2, 3, 4, 5, (dayIdx + bIdx) % PRODUCTS.length];
        const uniquePicked = [...new Set(pickedIndices)];
        uniquePicked.forEach((pIdx, rankInSale) => {
          const prod = PRODUCTS[pIdx];
          const baseQty = Math.max(
            2,
            Math.round((13 - rankInSale * 1.6) * branchWeights[bIdx] * scale * 0.72),
          );
          sales.push({
            saleId,
            date: cursor,
            channelKind: "CONSIGNMENT",
            channelName: "Transmart",
            branchId: br.branchId,
            branchName: br.branchName,
            branchCity: br.branchCity,
            itemType: "PRODUCT",
            productId: prod.id,
            quantity: baseQty,
            subtotal: baseQty * prod.retailPrice,
            hppTotal: baseQty * prod.hpp,
            paymentMethod: "TRANSFER",
          });
        });
      });
    }

    // 2. Event / Bazar (aktif pada periode event atau akhir pekan)
    if (dow === 0 || dow === 5 || dow === 6 || (year === 2026 && month === 12)) {
      const ep =
        year === 2026 && month === 12 && day >= 8
          ? EVENT_PERIODS[1]
          : year === 2026 && month === 12
            ? EVENT_PERIODS[0]
            : month % 2 === 1
              ? EVENT_PERIODS[2]
              : EVENT_PERIODS[3];
      const saleId = `sale-ev-${saleSeq++}`;
      const payMethods: PaymentMethod[] = ["QRIS", "TUNAI", "TRANSFER"];
      const method = payMethods[(dayIdx + day) % 3];
      const evProducts = [0, 1, 2, 3, 6, 7];
      evProducts.forEach((pIdx, idx) => {
        const prod = PRODUCTS[pIdx];
        const qty = Math.max(2, Math.round((10 - idx * 1.2) * scale * 0.68));
        sales.push({
          saleId,
          date: cursor,
          channelKind: "EVENT",
          channelName: "Event Booth",
          periodId: ep.periodId,
          eventName: ep.eventName,
          periodLocation: ep.periodLocation,
          itemType: "PRODUCT",
          productId: prod.id,
          quantity: qty,
          subtotal: qty * prod.retailPrice,
          hppTotal: qty * prod.hpp,
          paymentMethod: method,
        });
      });
    }

    // 3. Direct / WhatsApp & B2B (termasuk Paket Snackbox)
    if (dayIdx % 3 === 0) {
      const sb = SNACKBOXES[dayIdx % SNACKBOXES.length];
      const pkgWeights = [16, 11, 8, 5, 4];
      const pkgQty = Math.max(
        2,
        Math.round(pkgWeights[dayIdx % SNACKBOXES.length] * (year === 2026 ? 1.1 : 0.96)),
      );
      sales.push({
        saleId: `sale-sb-${saleSeq++}`,
        date: cursor,
        channelKind: "DIRECT",
        channelName: "WhatsApp / B2B",
        itemType: "SNACKBOX",
        snackboxId: sb.id,
        quantity: pkgQty,
        subtotal: pkgQty * sb.price,
        hppTotal: pkgQty * sb.hpp,
        paymentMethod: dayIdx % 6 === 0 ? "QRIS" : "TRANSFER",
      });
    }

    // 4. Online (GoFood, GrabFood, ShopeeFood)
    if (dayIdx % 2 === 1) {
      const onlineChannels = ["GoFood", "GrabFood", "ShopeeFood"] as const;
      const chName = onlineChannels[dayIdx % onlineChannels.length];
      const prodA = PRODUCTS[dayIdx % 5];
      const prodB = PRODUCTS[(dayIdx + 2) % 8];
      const qtyA = Math.max(2, Math.round(6 * scale));
      const qtyB = Math.max(2, Math.round(4 * scale));
      const saleId = `sale-onl-${saleSeq++}`;
      sales.push(
        {
          saleId,
          date: cursor,
          channelKind: "ONLINE",
          channelName: chName,
          itemType: "PRODUCT",
          productId: prodA.id,
          quantity: qtyA,
          subtotal: qtyA * prodA.retailPrice,
          hppTotal: qtyA * prodA.hpp,
          paymentMethod: "QRIS",
        },
        {
          saleId,
          date: cursor,
          channelKind: "ONLINE",
          channelName: chName,
          itemType: "PRODUCT",
          productId: prodB.id,
          quantity: qtyB,
          subtotal: qtyB * prodB.retailPrice,
          hppTotal: qtyB * prodB.hpp,
          paymentMethod: "QRIS",
        },
      );
    }

    // 5. Pengeluaran (Bahan Baku, Gaji, Sewa Event, Kemasan, Kas Kecil, Utilitas)
    if (day === 1 || day === 15) {
      expenses.push({
        id: `exp-${expSeq++}`,
        date: cursor,
        categoryId: "exp-gaji",
        categoryName: "Gaji Tim",
        treatment: "OPERATING_EXPENSE",
        scopeType: "GENERAL",
        scopeDetailLabel: "Umum / Dapur Pusat",
        paymentMethod: "TRANSFER",
        description: "Gaji & lembur tim produksi dapur",
        amount: Math.round(4_500_000 * (year === 2026 ? 1.04 : 1.0)),
      });
    }
    if (day === 5 || day === 12 || day === 20 || day === 27) {
      expenses.push({
        id: `exp-${expSeq++}`,
        date: cursor,
        categoryId: "exp-bahan",
        categoryName: "Bahan Baku",
        treatment: "COGS_PURCHASE",
        scopeType: day === 12 ? "CONSIGNMENT" : "GENERAL",
        scopeDetailId: day === 12 ? "br-buahbatu" : undefined,
        scopeDetailLabel:
          day === 12 ? "Transmart Buah Batu" : "Umum / Dapur Pusat",
        paymentMethod: "TRANSFER",
        description: "Belanja tepung, butter, dan cokelat mingguan",
        amount: Math.round(3_450_000 * (day === 5 ? 1.25 : 0.95) * yearScale),
      });
    }
    if (day === 7 || day === 21) {
      expenses.push({
        id: `exp-${expSeq++}`,
        date: cursor,
        categoryId: "exp-sewa",
        categoryName: "Sewa Event",
        treatment: "OPERATING_EXPENSE",
        scopeType: "EVENT",
        scopeDetailId: day === 7 ? "ep-pemkot-des" : "ep-pvj-des",
        scopeDetailLabel:
          day === 7 ? "Bazar Pemkot · Balai Kota" : "Festival Kuliner · PVJ",
        paymentMethod: "TRANSFER",
        description:
          day === 7 ? "Sewa booth Bazar Pemkot" : "Sewa booth Festival Kuliner PVJ",
        amount: Math.round(2_650_000 * yearScale),
      });
    }
    if (day === 9 || day === 24) {
      expenses.push({
        id: `exp-${expSeq++}`,
        date: cursor,
        categoryId: "exp-kemasan",
        categoryName: "Kemasan & Dus",
        treatment: "COGS_PURCHASE",
        scopeType: day === 9 ? "GENERAL" : "CONSIGNMENT",
        scopeDetailId: day === 24 ? "br-tsm" : undefined,
        scopeDetailLabel:
          day === 24 ? "Transmart Trans Studio" : "Umum / Dapur Pusat",
        paymentMethod: "QRIS",
        description: "Dus & kemasan snackbox 500 pcs",
        amount: Math.round(1_850_000 * yearScale),
      });
    }
    if (day === 11 || day === 25) {
      expenses.push({
        id: `exp-${expSeq++}`,
        date: cursor,
        categoryId: "exp-utilitas",
        categoryName: "Listrik & Gas LPG",
        treatment: "OPERATING_EXPENSE",
        scopeType: "GENERAL",
        scopeDetailLabel: "Umum / Dapur Pusat",
        paymentMethod: "TUNAI",
        description: "Gas LPG & operasional oven dapur",
        amount: 920_000,
      });
    }
    if (day === 10 || day === 22) {
      expenses.push({
        id: `exp-${expSeq++}`,
        date: cursor,
        categoryId: "exp-kas-kecil",
        categoryName: "Kas Kecil",
        treatment: "OWNER_DRAW_OR_PETTY_CASH",
        scopeType: "GENERAL",
        scopeDetailLabel: "Umum / Dapur Pusat",
        paymentMethod: "TUNAI",
        description: "Kas kecil operasional & transportasi kurir",
        amount: 1_050_000,
      });
    }

    cursor = addDaysYmd(cursor, 1);
    dayIdx += 1;
  }

  // 6. Riwayat Perubahan Harga & HPP (Panel #5 + Drawer Drill-Down #2B)
  const priceHistory: RawPriceEntry[] = [
    // Original Salt Bread (3 entri -> perubahan terbaru 08 Des 2026)
    { id: "ph-sb-1", productId: "prod-salt-bread", effectiveAt: "2026-09-01T08:00:00+07:00", retailPrice: 18000, hpp: 9000 },
    { id: "ph-sb-2", productId: "prod-salt-bread", effectiveAt: "2026-11-01T08:00:00+07:00", retailPrice: 18000, hpp: 9500 },
    { id: "ph-sb-3", productId: "prod-salt-bread", effectiveAt: "2026-12-08T09:00:00+07:00", retailPrice: 19000, hpp: 10800 },
    // Double Choco Salt Bread
    { id: "ph-dc-1", productId: "prod-double-choco", effectiveAt: "2026-08-15T08:00:00+07:00", retailPrice: 15000, hpp: 9150 },
    { id: "ph-dc-2", productId: "prod-double-choco", effectiveAt: "2026-12-04T09:30:00+07:00", retailPrice: 16000, hpp: 9280 },
    // Cranberry Cheese Loaf
    { id: "ph-cl-1", productId: "prod-cranberry-loaf", effectiveAt: "2026-07-10T08:00:00+07:00", retailPrice: 31500, hpp: 19000 },
    { id: "ph-cl-2", productId: "prod-cranberry-loaf", effectiveAt: "2026-12-01T10:00:00+07:00", retailPrice: 31500, hpp: 20500 },
    // Garlic Cheese Bread
    { id: "ph-gc-1", productId: "prod-garlic-cheese", effectiveAt: "2026-09-10T08:00:00+07:00", retailPrice: 17000, hpp: 9850 },
    { id: "ph-gc-2", productId: "prod-garlic-cheese", effectiveAt: "2026-11-25T09:00:00+07:00", retailPrice: 18000, hpp: 10080 },
    // Butter Cheese Croissant
    { id: "ph-cr-1", productId: "prod-cheese-croissant", effectiveAt: "2026-06-01T08:00:00+07:00", retailPrice: 20000, hpp: 11200 },
    { id: "ph-cr-2", productId: "prod-cheese-croissant", effectiveAt: "2026-11-18T08:30:00+07:00", retailPrice: 21000, hpp: 12400 },
    // Roti Abon Sapi (perubahan di 2025 untuk tes filter tahun 2025)
    { id: "ph-ra-1", productId: "prod-roti-abon", effectiveAt: "2025-05-01T08:00:00+07:00", retailPrice: 15500, hpp: 8800 },
    { id: "ph-ra-2", productId: "prod-roti-abon", effectiveAt: "2025-11-12T08:00:00+07:00", retailPrice: 16500, hpp: 9500 },
  ];

  // 7. Ulasan Pelanggan (kaya variasi event, sumber umum, rating 5★–1★, dan rentang waktu)
  const feedbacks: RawFeedback[] = [
    {
      id: "fb-01",
      submittedAt: "2026-12-12T16:20:00+07:00",
      isEventFeedback: true,
      periodId: "ep-pemkot-des",
      eventLabel: "Bazar Pemkot · Balai Kota Bandung",
      sourceText: "Event",
      customerName: "Ibu Rina Wulandari",
      rating: 3,
      review:
        "Rotinya lembut dan enak, tapi antrean sore cukup lama dan Salt Bread sudah habis sebelum jam 4.",
    },
    {
      id: "fb-02",
      submittedAt: "2026-12-11T14:10:00+07:00",
      isEventFeedback: true,
      periodId: "ep-pvj-des",
      eventLabel: "Festival Kuliner · PVJ Bandung",
      sourceText: "Event",
      customerName: "Pak Hendra Wijaya",
      rating: 5,
      review:
        "Paket Snackbox untuk rapat kantor rapi, roti masih hangat dan semua peserta suka dengan rasa butternya.",
    },
    {
      id: "fb-03",
      submittedAt: "2026-12-10T19:05:00+07:00",
      isEventFeedback: false,
      sourceText: "ig",
      customerName: "Ibu Santi Kartika",
      rating: 5,
      review:
        "Original Salt Bread gurihnya pas, selalu jadi favorit keluarga setiap akhir pekan.",
    },
    {
      id: "fb-04",
      submittedAt: "2026-12-09T11:30:00+07:00",
      isEventFeedback: true,
      periodId: "ep-pvj-des",
      eventLabel: "Festival Kuliner · PVJ Bandung",
      sourceText: "Event",
      customerName: "Mba Dinda Lestari",
      rating: 5,
      review:
        "SPG di booth ramah sekali, kasih rekomendasi Double Choco Salt Bread dan ternyata nagih banget!",
    },
    {
      id: "fb-05",
      submittedAt: "2026-12-08T17:45:00+07:00",
      isEventFeedback: false,
      sourceText: "Website",
      customerName: "Pak Budi Santoso",
      rating: 4,
      review:
        "Pesan 120 box via WhatsApp dari website prosesnya cepat. Pengiriman tepat waktu, kemasan kokoh.",
    },
    {
      id: "fb-06",
      submittedAt: "2026-12-07T15:15:00+07:00",
      isEventFeedback: true,
      periodId: "ep-pemkot-des",
      eventLabel: "Bazar Pemkot · Balai Kota Bandung",
      sourceText: "Event",
      customerName: "Ibu Lilis Marlina",
      rating: 5,
      review:
        "Cranberry Cheese Loaf-nya empuk dan isian kejunya melimpah, cocok buat oleh-oleh keluarga.",
    },
    {
      id: "fb-07",
      submittedAt: "2026-12-06T13:20:00+07:00",
      isEventFeedback: false,
      sourceText: "wa",
      customerName: "Ibu Dewi Anggraini",
      rating: 5,
      review:
        "Sudah repeat order ke-3 kalinya untuk arisan RT, semua ibu-ibu tanya beli rotinya di mana.",
    },
    {
      id: "fb-08",
      submittedAt: "2026-12-05T18:00:00+07:00",
      isEventFeedback: true,
      periodId: "ep-pemkot-des",
      eventLabel: "Bazar Pemkot · Balai Kota Bandung",
      sourceText: "Event",
      customerName: "Mas Fajar Nugroho",
      rating: 4,
      review:
        "Rasa Garlic Cheese mantap, cuma area bayar QRIS sempat agak lambat sinyal di gedung.",
    },
    {
      id: "fb-09",
      submittedAt: "2026-12-04T10:40:00+07:00",
      isEventFeedback: false,
      sourceText: "Google Maps",
      customerName: "Ibu Ratna Sari",
      rating: 2,
      review:
        "Beli di rak Transmart sore hari stok varian manis tinggal sedikit, semoga restock sore ditambah.",
    },
    {
      id: "fb-10",
      submittedAt: "2026-12-03T16:50:00+07:00",
      isEventFeedback: false,
      sourceText: "TikTok",
      customerName: "Nadia Putri",
      rating: 5,
      review:
        "Lihat review Salt Bread di TikTok langsung nyobain, beneran wangi butter dan renyah di bawahnya.",
    },
    {
      id: "fb-11",
      submittedAt: "2026-12-02T12:15:00+07:00",
      isEventFeedback: true,
      periodId: "ep-pemkot-des",
      eventLabel: "Bazar Pemkot · Balai Kota Bandung",
      sourceText: "Event",
      customerName: "Pak Agus Salim",
      rating: 5,
      review:
        "Roti Abon-nya gurih tidak kemanisan, pas buat teman kopi siang di kantor.",
    },
    {
      id: "fb-12",
      submittedAt: "2026-12-01T14:55:00+07:00",
      isEventFeedback: false,
      sourceText: "Instagram",
      customerName: "Ibu Maya Puspita",
      rating: 4,
      review:
        "Kualitas roti konsisten, pengin ada pilihan paket hampers isi 6 roti untuk akhir tahun.",
    },
    // Bulan lalu (November 2026) — untuk perbandingan delta rating
    {
      id: "fb-13",
      submittedAt: "2026-11-20T10:30:00+07:00",
      isEventFeedback: true,
      periodId: "ep-dago-nov",
      eventLabel: "Car Free Day · Dago Bandung",
      sourceText: "Event",
      customerName: "Pak Taufik Hidayat",
      rating: 5,
      review:
        "Habis olahraga di CFD Dago langsung sarapan Salt Bread hangat, enak banget.",
    },
    {
      id: "fb-14",
      submittedAt: "2026-11-16T09:15:00+07:00",
      isEventFeedback: true,
      periodId: "ep-dago-nov",
      eventLabel: "Car Free Day · Dago Bandung",
      sourceText: "Event",
      customerName: "Ibu Yuniarti",
      rating: 4,
      review:
        "Rotinya enak dan harganya wajar, cuma kantong kertasnya sempat habis jadi pakai plastik biasa.",
    },
    {
      id: "fb-15",
      submittedAt: "2026-11-10T15:20:00+07:00",
      isEventFeedback: false,
      sourceText: "Website",
      customerName: "Ibu Nurul Huda",
      rating: 5,
      review:
        "Pesan snackbox pengajian 100 box semuanya rapi dan tidak ada yang penyok.",
    },
    {
      id: "fb-16",
      submittedAt: "2026-11-06T17:10:00+07:00",
      isEventFeedback: false,
      sourceText: "Instagram",
      customerName: "Pak Dedi Kurniawan",
      rating: 3,
      review:
        "Rasa oke, tapi admin WA malam agak lama balas saat tanya stok mendadak.",
    },
    {
      id: "fb-17",
      submittedAt: "2026-11-04T11:00:00+07:00",
      isEventFeedback: false,
      sourceText: "wa",
      customerName: "Ibu Fitri Handayani",
      rating: 5,
      review:
        "Choco Banana Sweet Bread kesukaan anak-anak di rumah, pasti beli lagi.",
    },
    // Oktober 2026 (Bazar Kampus ITB)
    {
      id: "fb-18",
      submittedAt: "2026-10-12T13:40:00+07:00",
      isEventFeedback: true,
      periodId: "ep-itb-okt",
      eventLabel: "Bazar Kampus · ITB Ganesha",
      sourceText: "Event",
      customerName: "Raka Pratama",
      rating: 5,
      review:
        "Harga ramah mahasiswa dan porsinya mengenyangkan, favorit banget Smoked Beef-nya.",
    },
    {
      id: "fb-19",
      submittedAt: "2026-10-11T15:00:00+07:00",
      isEventFeedback: true,
      periodId: "ep-itb-okt",
      eventLabel: "Bazar Kampus · ITB Ganesha",
      sourceText: "Event",
      customerName: "Salsabila Zahra",
      rating: 4,
      review:
        "Enak dan wangi, cuma varian keju cepat ludes siang hari.",
    },
    {
      id: "fb-20",
      submittedAt: "2025-11-18T14:25:00+07:00",
      isEventFeedback: false,
      sourceText: "Instagram",
      customerName: "Ibu Sri Wahyuni",
      rating: 4,
      review:
        "Pertama kali pesan untuk acara kantor tahun lalu, pelayanannya ramah dan rasanya konsisten.",
    },
  ];

  const dataset: MockDataset = {
    todayKey,
    sales,
    expenses,
    priceHistory,
    feedbacks,
  };
  DATASET_CACHE.set(todayKey, dataset);
  return dataset;
}

// =============================================================================
// Period Resolver (Handover §3.2 — 5 Mode Mutually Exclusive)
// =============================================================================

export function resolvePeriodRanges(
  filter: DashboardPeriodFilter,
  todayKey: string,
): { resolvedRange: DateRangeMeta; comparisonRange: DateRangeMeta | null } {
  const todayDt = parseYmd(todayKey);
  const todayYear = todayDt.getUTCFullYear();
  const todayMonth0 = todayDt.getUTCMonth();
  const todayDay = todayDt.getUTCDate();

  if (filter.period === "all") {
    return {
      resolvedRange: {
        fromDate: null,
        toDate: null,
        label: "Seluruh Data",
      },
      comparisonRange: null,
    };
  }

  if (filter.period === "this_month") {
    const fromDate = toYmd(new Date(Date.UTC(todayYear, todayMonth0, 1)));
    const toDate = todayKey;
    const prevMonthYear = todayMonth0 === 0 ? todayYear - 1 : todayYear;
    const prevMonth0 = todayMonth0 === 0 ? 11 : todayMonth0 - 1;
    const compFrom = toYmd(new Date(Date.UTC(prevMonthYear, prevMonth0, 1)));
    const compTo = clampDayInMonth(prevMonthYear, prevMonth0, todayDay);
    return {
      resolvedRange: {
        fromDate,
        toDate,
        label: formatDateRangeLabelId(fromDate, toDate),
      },
      comparisonRange: {
        fromDate: compFrom,
        toDate: compTo,
        label: formatDateRangeLabelId(compFrom, compTo),
      },
    };
  }

  if (filter.period === "last_3_months") {
    const fromDate = addDaysYmd(todayKey, -89);
    const toDate = todayKey;
    const compFrom = addDaysYmd(todayKey, -179);
    const compTo = addDaysYmd(todayKey, -90);
    return {
      resolvedRange: {
        fromDate,
        toDate,
        label: formatDateRangeLabelId(fromDate, toDate),
      },
      comparisonRange: {
        fromDate: compFrom,
        toDate: compTo,
        label: formatDateRangeLabelId(compFrom, compTo),
      },
    };
  }

  if (filter.period === "year") {
    const y = filter.year || todayYear;
    const isCurrentYear = y === todayYear;
    const fromDate = `${y}-01-01`;
    const toDate = isCurrentYear ? todayKey : `${y}-12-31`;
    const compFrom = `${y - 1}-01-01`;
    const compTo = isCurrentYear
      ? clampDayInMonth(y - 1, todayMonth0, todayDay)
      : `${y - 1}-12-31`;
    return {
      resolvedRange: {
        fromDate,
        toDate,
        label: isCurrentYear
          ? `${formatDateRangeLabelId(fromDate, toDate)} (YTD)`
          : formatDateRangeLabelId(fromDate, toDate),
      },
      comparisonRange: {
        fromDate: compFrom,
        toDate: compTo,
        label: formatDateRangeLabelId(compFrom, compTo),
      },
    };
  }

  // custom
  const fromDate = filter.fromDate || addDaysYmd(todayKey, -13);
  const toDate = filter.toDate && filter.toDate >= fromDate ? filter.toDate : todayKey;
  const duration = daysBetweenInclusive(fromDate, toDate);
  const compTo = addDaysYmd(fromDate, -1);
  const compFrom = addDaysYmd(fromDate, -duration);
  return {
    resolvedRange: {
      fromDate,
      toDate,
      label: formatDateRangeLabelId(fromDate, toDate),
    },
    comparisonRange: {
      fromDate: compFrom,
      toDate: compTo,
      label: formatDateRangeLabelId(compFrom, compTo),
    },
  };
}

function inDateRange(ymd: string, range: DateRangeMeta | null): boolean {
  if (!range) return false;
  if (!range.fromDate || !range.toDate) return true;
  return ymd >= range.fromDate && ymd <= range.toDate;
}

// =============================================================================
// Core Aggregation Helpers
// =============================================================================

function aggregateFinanceAndVolume(
  sales: RawSaleLine[],
  expenses: RawExpense[],
  feedbacks: RawFeedback[],
  range: DateRangeMeta | null,
) {
  const scopedSales = sales.filter((s) => inDateRange(s.date, range));
  const scopedExpenses = expenses.filter((e) => inDateRange(e.date, range));
  const scopedFeedbacks = feedbacks.filter((f) =>
    inDateRange(f.submittedAt.slice(0, 10), range),
  );

  const totalIncome = scopedSales.reduce((acc, s) => acc + s.subtotal, 0);
  const totalHpp = scopedSales.reduce((acc, s) => acc + s.hppTotal, 0);
  const activeTransactions = new Set(scopedSales.map((s) => s.saleId)).size;

  const totalExpense = scopedExpenses.reduce((acc, e) => acc + e.amount, 0);
  const operatingExpense = scopedExpenses
    .filter((e) => e.treatment === "OPERATING_EXPENSE")
    .reduce((acc, e) => acc + e.amount, 0);
  const cogsPurchase = scopedExpenses
    .filter((e) => e.treatment === "COGS_PURCHASE")
    .reduce((acc, e) => acc + e.amount, 0);
  const pettyCash = scopedExpenses
    .filter((e) => e.treatment === "OWNER_DRAW_OR_PETTY_CASH")
    .reduce((acc, e) => acc + e.amount, 0);
  const unclassified = scopedExpenses.filter(
    (e) => e.treatment === "UNCLASSIFIED",
  );

  const netCashflow = totalIncome - totalExpense;
  const estimatedGrossProfit = totalIncome - totalHpp;
  const estimatedOperatingProfit = estimatedGrossProfit - operatingExpense;
  const grossMarginPct =
    totalIncome > 0 ? round1((estimatedGrossProfit / totalIncome) * 100) : null;

  // Unit roti riil (satuan + komponen isi Snackbox, tanpa menggandakan nominal omzet)
  let standaloneUnits = 0;
  let snackboxComponentUnits = 0;
  let totalPackagesSold = 0;
  const productUnitsMap = new Map<
    string,
    { standalone: number; component: number }
  >();
  const snackboxMap = new Map<
    string,
    { packages: number; revenue: number; hpp: number; saleIds: Set<string> }
  >();

  for (const line of scopedSales) {
    if (line.itemType === "PRODUCT" && line.productId) {
      standaloneUnits += line.quantity;
      const cur = productUnitsMap.get(line.productId) ?? {
        standalone: 0,
        component: 0,
      };
      cur.standalone += line.quantity;
      productUnitsMap.set(line.productId, cur);
    } else if (line.itemType === "SNACKBOX" && line.snackboxId) {
      totalPackagesSold += line.quantity;
      const sbRec = snackboxMap.get(line.snackboxId) ?? {
        packages: 0,
        revenue: 0,
        hpp: 0,
        saleIds: new Set<string>(),
      };
      sbRec.packages += line.quantity;
      sbRec.revenue += line.subtotal;
      sbRec.hpp += line.hppTotal;
      sbRec.saleIds.add(line.saleId);
      snackboxMap.set(line.snackboxId, sbRec);

      const sbDef = SNACKBOX_MAP.get(line.snackboxId);
      if (sbDef) {
        for (const comp of sbDef.components) {
          const compUnits = line.quantity * comp.qtyPerPackage;
          snackboxComponentUnits += compUnits;
          const cur = productUnitsMap.get(comp.productId) ?? {
            standalone: 0,
            component: 0,
          };
          cur.component += compUnits;
          productUnitsMap.set(comp.productId, cur);
        }
      }
    }
  }

  const totalRealUnits = standaloneUnits + snackboxComponentUnits;
  const totalReviews = scopedFeedbacks.length;
  const averageRating =
    totalReviews > 0
      ? round1(
          scopedFeedbacks.reduce((acc, f) => acc + f.rating, 0) / totalReviews,
        )
      : null;
  const lowRatingCount = scopedFeedbacks.filter((f) => f.rating <= 3).length;

  return {
    scopedSales,
    scopedExpenses,
    scopedFeedbacks,
    totalIncome,
    totalHpp,
    activeTransactions,
    totalExpense,
    operatingExpense,
    cogsPurchase,
    pettyCash,
    unclassifiedCount: unclassified.length,
    unclassifiedAmount: unclassified.reduce((s, e) => s + e.amount, 0),
    netCashflow,
    estimatedGrossProfit,
    estimatedOperatingProfit,
    grossMarginPct,
    standaloneUnits,
    snackboxComponentUnits,
    totalRealUnits,
    totalPackagesSold,
    productUnitsMap,
    snackboxMap,
    totalReviews,
    averageRating,
    lowRatingCount,
  };
}

function buildTrendSeries(
  sales: RawSaleLine[],
  expenses: RawExpense[],
  range: DateRangeMeta,
  granularity: TrendGranularity,
  todayKey: string,
): TrendSeriesPoint[] {
  const fromDate =
    range.fromDate ??
    (sales.length > 0 ? sales[0].date : addDaysYmd(todayKey, -30));
  const toDate = range.toDate ?? todayKey;

  const bucketMap = new Map<
    string,
    { label: string; fromDate: string; toDate: string; income: number; expense: number }
  >();

  // Pre-fill empty buckets agar sumbu waktu tidak pernah melompat
  if (granularity === "day") {
    let cursor = fromDate;
    let guard = 0;
    while (cursor <= toDate && guard < 400) {
      const [, m, d] = cursor.split("-");
      bucketMap.set(cursor, {
        label: `${d}/${m}`,
        fromDate: cursor,
        toDate: cursor,
        income: 0,
        expense: 0,
      });
      cursor = addDaysYmd(cursor, 1);
      guard += 1;
    }
  } else if (granularity === "week") {
    let cursor = getIsoMondayYmd(fromDate);
    let guard = 0;
    while (cursor <= toDate && guard < 120) {
      const sunday = addDaysYmd(cursor, 6);
      const clampedFrom = cursor < fromDate ? fromDate : cursor;
      const clampedTo = sunday > toDate ? toDate : sunday;
      bucketMap.set(cursor, {
        label: formatShortWeekRangeId(clampedFrom, clampedTo),
        fromDate: clampedFrom,
        toDate: clampedTo,
        income: 0,
        expense: 0,
      });
      cursor = addDaysYmd(cursor, 7);
      guard += 1;
    }
  } else {
    const startDt = parseYmd(fromDate);
    const endDt = parseYmd(toDate);
    let y = startDt.getUTCFullYear();
    let m0 = startDt.getUTCMonth();
    const endY = endDt.getUTCFullYear();
    const endM0 = endDt.getUTCMonth();
    const monthNames = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "Mei",
      "Jun",
      "Jul",
      "Agu",
      "Sep",
      "Okt",
      "Nov",
      "Des",
    ];
    let guard = 0;
    while ((y < endY || (y === endY && m0 <= endM0)) && guard < 48) {
      const key = `${y}-${String(m0 + 1).padStart(2, "0")}`;
      const firstDay = `${key}-01`;
      const lastDay = toYmd(new Date(Date.UTC(y, m0 + 1, 0)));
      bucketMap.set(key, {
        label: `${monthNames[m0]} ${y}`,
        fromDate: firstDay < fromDate ? fromDate : firstDay,
        toDate: lastDay > toDate ? toDate : lastDay,
        income: 0,
        expense: 0,
      });
      m0 += 1;
      if (m0 > 11) {
        m0 = 0;
        y += 1;
      }
      guard += 1;
    }
  }

  function bucketKeyForDate(ymd: string): string {
    if (granularity === "day") return ymd;
    if (granularity === "week") return getIsoMondayYmd(ymd);
    return ymd.slice(0, 7);
  }

  for (const s of sales) {
    const key = bucketKeyForDate(s.date);
    const b = bucketMap.get(key);
    if (b) b.income += s.subtotal;
  }
  for (const e of expenses) {
    const key = bucketKeyForDate(e.date);
    const b = bucketMap.get(key);
    if (b) b.expense += e.amount;
  }

  return [...bucketMap.entries()].map(([bucketKey, b]) => ({
    bucketKey,
    label: b.label,
    fromDate: b.fromDate,
    toDate: b.toDate,
    income: b.income,
    expense: b.expense,
    netCashflow: b.income - b.expense,
  }));
}

// =============================================================================
// Public Mock Query Functions (Mirroring Backend Handover Contract)
// =============================================================================

export function getMockDashboardOverview(
  filter: DashboardPeriodFilter,
  granularity: TrendGranularity,
  todayKey: string,
): DashboardOverviewData {
  const ds = buildDeterministicDataset(todayKey);
  const { resolvedRange, comparisonRange } = resolvePeriodRanges(filter, todayKey);

  const cur = aggregateFinanceAndVolume(
    ds.sales,
    ds.expenses,
    ds.feedbacks,
    resolvedRange,
  );
  const prev = comparisonRange
    ? aggregateFinanceAndVolume(
        ds.sales,
        ds.expenses,
        ds.feedbacks,
        comparisonRange,
      )
    : null;

  // Mini bars KPI (5 titik terakhir dari tren)
  const trendSeries = buildTrendSeries(
    cur.scopedSales,
    cur.scopedExpenses,
    resolvedRange,
    granularity,
    todayKey,
  );
  const miniProfitBars = trendSeries
    .slice(-5)
    .map((p) => Math.max(0, p.income - p.expense));
  const miniSnackboxBars = [22, 31, 28, 39, Math.max(12, cur.totalPackagesSold)];

  // Top Product & Top Snackbox
  const sortedProducts = [...cur.productUnitsMap.entries()]
    .map(([productId, u]) => {
      const def = PRODUCT_MAP.get(productId);
      return {
        productId,
        productName: def?.name ?? productId,
        shortName: def?.shortName ?? productId,
        standaloneUnits: u.standalone,
        snackboxComponentUnits: u.component,
        realUnits: u.standalone + u.component,
      };
    })
    .sort((a, b) => b.realUnits - a.realUnits);

  const sortedSnackboxes = [...cur.snackboxMap.entries()]
    .map(([snackboxId, rec]) => {
      const def = SNACKBOX_MAP.get(snackboxId);
      const grossProfit = rec.revenue - rec.hpp;
      return {
        snackboxId,
        snackboxName: def?.name ?? snackboxId,
        packagesSold: rec.packages,
        revenue: rec.revenue,
        grossProfit,
        grossMarginPct:
          rec.revenue > 0 ? round1((grossProfit / rec.revenue) * 100) : null,
        txCount: rec.saleIds.size,
        avgPackagesPerTx:
          rec.saleIds.size > 0 ? round1(rec.packages / rec.saleIds.size) : 0,
      };
    })
    .sort((a, b) => b.packagesSold - a.packagesSold);

  // Chart #2: Channel Revenue Share (Max Top 4 + Lainnya)
  const channelAgg = new Map<
    string,
    {
      channelKind: ChannelKind;
      label: string;
      revenue: number;
      hpp: number;
      saleIds: Set<string>;
    }
  >();
  for (const s of cur.scopedSales) {
    const key =
      s.channelKind === "CONSIGNMENT"
        ? "Transmart"
        : s.channelKind === "EVENT"
          ? "Event Booth"
          : s.channelKind === "DIRECT"
            ? "WhatsApp / B2B"
            : s.channelName;
    const rec = channelAgg.get(key) ?? {
      channelKind: s.channelKind,
      label: key,
      revenue: 0,
      hpp: 0,
      saleIds: new Set<string>(),
    };
    rec.revenue += s.subtotal;
    rec.hpp += s.hppTotal;
    rec.saleIds.add(s.saleId);
    channelAgg.set(key, rec);
  }
  const allChannels = [...channelAgg.entries()]
    .map(([channelKey, rec]) => {
      const grossProfit = rec.revenue - rec.hpp;
      return {
        channelKey,
        channelKind: rec.channelKind as ChannelKind | null,
        label: rec.label,
        revenue: rec.revenue,
        sharePct:
          cur.totalIncome > 0 ? round1((rec.revenue / cur.totalIncome) * 100) : 0,
        grossProfit,
        grossMarginPct:
          rec.revenue > 0 ? round1((grossProfit / rec.revenue) * 100) : null,
        txCount: rec.saleIds.size,
        isOthers: false,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);

  let channelSlices: ChannelRevenueSlice[];
  if (allChannels.length <= 5) {
    channelSlices = allChannels;
  } else {
    const top4 = allChannels.slice(0, 4);
    const rest = allChannels.slice(4);
    const restRev = rest.reduce((acc, r) => acc + r.revenue, 0);
    const restGp = rest.reduce((acc, r) => acc + r.grossProfit, 0);
    const restTx = rest.reduce((acc, r) => acc + r.txCount, 0);
    channelSlices = [
      ...top4,
      {
        channelKey: "OTHERS",
        channelKind: null,
        label: "Lainnya",
        revenue: restRev,
        sharePct:
          cur.totalIncome > 0 ? round1((restRev / cur.totalIncome) * 100) : 0,
        grossProfit: restGp,
        grossMarginPct: restRev > 0 ? round1((restGp / restRev) * 100) : null,
        txCount: restTx,
        isOthers: true,
      },
    ];
  }

  // Chart #3: Top 5 Expense Categories
  const expCatAgg = new Map<
    string,
    {
      categoryName: string;
      treatment: ExpenseTreatment;
      amount: number;
      txCount: number;
    }
  >();
  for (const e of cur.scopedExpenses) {
    const rec = expCatAgg.get(e.categoryId) ?? {
      categoryName: e.categoryName,
      treatment: e.treatment,
      amount: 0,
      txCount: 0,
    };
    rec.amount += e.amount;
    rec.txCount += 1;
    expCatAgg.set(e.categoryId, rec);
  }
  const topExpenseItems: TopExpenseCategoryItem[] = [...expCatAgg.entries()]
    .map(([categoryId, rec]) => ({
      categoryId,
      categoryName: rec.categoryName,
      reportTreatment: rec.treatment,
      amount: rec.amount,
      sharePct:
        cur.totalExpense > 0 ? round1((rec.amount / cur.totalExpense) * 100) : 0,
      txCount: rec.txCount,
      avgPerTx: rec.txCount > 0 ? Math.round(rec.amount / rec.txCount) : 0,
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);

  // Chart #4 Mode Produk: Pareto 80% (max 10 batang)
  let runningUnits = 0;
  let cutoffRank: number | null = null;
  let cutoffProductName: string | null = null;
  let cutoffCumPct: number | null = null;

  const fullPareto: ProductParetoItem[] = sortedProducts.map((p, idx) => {
    runningUnits += p.realUnits;
    const sharePct =
      cur.totalRealUnits > 0 ? round1((p.realUnits / cur.totalRealUnits) * 100) : 0;
    const cumPct =
      cur.totalRealUnits > 0
        ? Math.min(100, round1((runningUnits / cur.totalRealUnits) * 100))
        : 0;
    const rank = idx + 1;

    if (cutoffRank === null && cumPct >= 80) {
      cutoffRank = rank;
      cutoffProductName = p.shortName;
      cutoffCumPct = cumPct;
    }

    let tier: ParetoTier;
    if (rank <= 3) {
      tier = "TOP_CORE";
    } else if (cutoffRank === null || rank <= cutoffRank) {
      tier = "CORE_80";
    } else {
      tier = "TAIL";
    }

    return {
      rank,
      productId: p.productId,
      productName: p.productName,
      shortName: p.shortName,
      realUnits: p.realUnits,
      standaloneUnits: p.standaloneUnits,
      snackboxComponentUnits: p.snackboxComponentUnits,
      sharePct,
      cumPct,
      tier,
    };
  });

  const paretoDisplayLimit =
    cutoffRank !== null ? Math.min(10, Math.max(7, cutoffRank + 2)) : 8;
  const paretoItems = fullPareto.slice(0, paretoDisplayLimit);

  // Chart #4 Mode Snackbox: Top 5 Paket
  const snackboxItems: SnackboxPerformanceItem[] = sortedSnackboxes
    .slice(0, 5)
    .map((sb, idx) => ({
      rank: idx + 1,
      ...sb,
    }));

  // Panel #5: Perubahan Harga & HPP Nyata (maks 5 terbaru pada periode terpilih)
  const historyByProd = new Map<string, RawPriceEntry[]>();
  for (const ph of ds.priceHistory) {
    const arr = historyByProd.get(ph.productId) ?? [];
    arr.push(ph);
    historyByProd.set(ph.productId, arr);
  }
  const realChanges: RecentPriceChangeItem[] = [];
  for (const [productId, entries] of historyByProd.entries()) {
    const sorted = [...entries].sort((a, b) =>
      a.effectiveAt.localeCompare(b.effectiveAt),
    );
    const prod = PRODUCT_MAP.get(productId);
    for (let i = 1; i < sorted.length; i += 1) {
      const prevEntry = sorted[i - 1];
      const curEntry = sorted[i];
      if (
        prevEntry.retailPrice === curEntry.retailPrice &&
        prevEntry.hpp === curEntry.hpp
      ) {
        continue;
      }
      if (!inDateRange(curEntry.effectiveAt.slice(0, 10), resolvedRange)) {
        continue;
      }
      const oldMarginPct =
        prevEntry.retailPrice > 0
          ? round1(
              ((prevEntry.retailPrice - prevEntry.hpp) / prevEntry.retailPrice) *
                100,
            )
          : null;
      const newMarginPct =
        curEntry.retailPrice > 0
          ? round1(
              ((curEntry.retailPrice - curEntry.hpp) / curEntry.retailPrice) * 100,
            )
          : null;
      const hppChangePct =
        prevEntry.hpp > 0
          ? round1(((curEntry.hpp - prevEntry.hpp) / prevEntry.hpp) * 100)
          : null;

      realChanges.push({
        priceHistoryId: curEntry.id,
        productId,
        productName: prod?.name ?? productId,
        effectiveAt: curEntry.effectiveAt,
        oldRetailPrice: prevEntry.retailPrice,
        newRetailPrice: curEntry.retailPrice,
        oldHpp: prevEntry.hpp,
        newHpp: curEntry.hpp,
        hppChangePct,
        oldMarginPct,
        newMarginPct,
        marginDeltaPp:
          oldMarginPct !== null && newMarginPct !== null
            ? round1(newMarginPct - oldMarginPct)
            : null,
      });
    }
  }
  const recentPriceItems = realChanges
    .sort((a, b) => b.effectiveAt.localeCompare(a.effectiveAt))
    .slice(0, 5);

  // Panel #6: Customer Feedback
  const ratingDistribution = [5, 4, 3, 2, 1].map((rating) => {
    const count = cur.scopedFeedbacks.filter((f) => f.rating === rating).length;
    return {
      rating,
      count,
      sharePct:
        cur.totalReviews > 0 ? round1((count / cur.totalReviews) * 100) : 0,
    };
  });

  const eventFbs = cur.scopedFeedbacks.filter((f) => f.isEventFeedback);
  const generalFbs = cur.scopedFeedbacks.filter((f) => !f.isEventFeedback);

  const sourceMap = new Map<string, { count: number; sumRating: number }>();
  for (const fb of cur.scopedFeedbacks) {
    const label = normalizeFeedbackSource(fb.isEventFeedback, fb.sourceText);
    const rec = sourceMap.get(label) ?? { count: 0, sumRating: 0 };
    rec.count += 1;
    rec.sumRating += fb.rating;
    sourceMap.set(label, rec);
  }
  const tableRows: FeedbackSourceRow[] = [...sourceMap.entries()]
    .map(([sourceLabel, rec]) => ({
      sourceLabel,
      count: rec.count,
      sharePct:
        cur.totalReviews > 0 ? round1((rec.count / cur.totalReviews) * 100) : 0,
      avgRating: rec.count > 0 ? round1(rec.sumRating / rec.count) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  let donutSlices: FeedbackSourceSlice[];
  if (tableRows.length <= 5) {
    donutSlices = tableRows.map((r) => ({ ...r, isOthers: false }));
  } else {
    const top4 = tableRows.slice(0, 4).map((r) => ({ ...r, isOthers: false }));
    const rest = tableRows.slice(4);
    const restCount = rest.reduce((s, r) => s + r.count, 0);
    const restWeighted = rest.reduce((s, r) => s + r.avgRating * r.count, 0);
    donutSlices = [
      ...top4,
      {
        sourceLabel: "Lainnya",
        count: restCount,
        sharePct:
          cur.totalReviews > 0 ? round1((restCount / cur.totalReviews) * 100) : 0,
        avgRating: restCount > 0 ? round1(restWeighted / restCount) : 0,
        isOthers: true,
      },
    ];
  }

  const cashBase = Math.max(1, cur.totalIncome);
  return {
    meta: {
      period: filter.period,
      trendGranularity: granularity,
      resolvedRange,
      comparisonRange,
      availableYears: [2026, 2025],
    },
    kpiGroups: {
      finance: {
        cashflow: {
          netCashflow: cur.netCashflow,
          totalIncome: cur.totalIncome,
          totalExpense: cur.totalExpense,
          activeTransactions: cur.activeTransactions,
          netCashflowDeltaPct: prev
            ? calcDeltaPct(cur.netCashflow, prev.netCashflow)
            : null,
          incomeDeltaPct: prev
            ? calcDeltaPct(cur.totalIncome, prev.totalIncome)
            : null,
          expenseDeltaPct: prev
            ? calcDeltaPct(cur.totalExpense, prev.totalExpense)
            : null,
          expenseShareRatio: {
            cogs: Math.min(100, Math.round((cur.cogsPurchase / cashBase) * 100)),
            operating: Math.min(
              100,
              Math.round((cur.operatingExpense / cashBase) * 100),
            ),
            pettyCash: Math.min(
              100,
              Math.round((cur.pettyCash / cashBase) * 100),
            ),
            netPositive: Math.max(
              0,
              Math.round((Math.max(0, cur.netCashflow) / cashBase) * 100),
            ),
          },
        },
        operatingProfit: {
          estimatedOperatingProfit: cur.estimatedOperatingProfit,
          estimatedGrossProfit: cur.estimatedGrossProfit,
          grossMarginPct: cur.grossMarginPct,
          totalHpp: cur.totalHpp,
          operatingExpense: cur.operatingExpense,
          unclassifiedExpenseCount: cur.unclassifiedCount,
          unclassifiedExpenseAmount: cur.unclassifiedAmount,
          operatingProfitDeltaPct: prev
            ? calcDeltaPct(
                cur.estimatedOperatingProfit,
                prev.estimatedOperatingProfit,
              )
            : null,
          miniBars: miniProfitBars.length > 0 ? miniProfitBars : [1, 2, 3, 4],
        },
      },
      productAndSnackbox: {
        productVolume: {
          totalRealUnits: cur.totalRealUnits,
          standaloneUnits: cur.standaloneUnits,
          snackboxComponentUnits: cur.snackboxComponentUnits,
          deltaPct: prev
            ? calcDeltaPct(cur.totalRealUnits, prev.totalRealUnits)
            : null,
          topProduct: sortedProducts[0]
            ? {
                productId: sortedProducts[0].productId,
                productName: sortedProducts[0].shortName,
                realUnits: sortedProducts[0].realUnits,
              }
            : null,
        },
        snackboxVolume: {
          totalPackagesSold: cur.totalPackagesSold,
          deltaPct: prev
            ? calcDeltaPct(cur.totalPackagesSold, prev.totalPackagesSold)
            : null,
          topSnackbox: sortedSnackboxes[0]
            ? {
                snackboxId: sortedSnackboxes[0].snackboxId,
                snackboxName: sortedSnackboxes[0].snackboxName,
                packagesSold: sortedSnackboxes[0].packagesSold,
              }
            : null,
          miniBars: miniSnackboxBars,
        },
      },
      customerSatisfaction: {
        averageRating: cur.averageRating,
        totalReviews: cur.totalReviews,
        lowRatingCount: cur.lowRatingCount,
        deltaPoints:
          prev && cur.averageRating !== null && prev.averageRating !== null
            ? round1(cur.averageRating - prev.averageRating)
            : null,
      },
    },
    incomeExpenseTrend: {
      granularity,
      totalIncome: cur.totalIncome,
      totalExpense: cur.totalExpense,
      series: trendSeries,
    },
    channelRevenueShare: {
      totalRevenue: cur.totalIncome,
      slices: channelSlices,
    },
    topExpenseCategories: {
      totalExpense: cur.totalExpense,
      items: topExpenseItems,
    },
    productPareto: {
      thresholdPct: 80,
      totalRealUnits: cur.totalRealUnits,
      cutoffRank,
      cutoffProductName,
      cutoffCumPct,
      items: paretoItems,
    },
    snackboxPerformance: {
      totalPackagesSold: cur.totalPackagesSold,
      totalRevenue: sortedSnackboxes.reduce((s, i) => s + i.revenue, 0),
      items: snackboxItems,
    },
    recentPriceChanges: {
      items: recentPriceItems,
    },
    customerFeedback: {
      totalReviews: cur.totalReviews,
      ratingDistribution,
      eventVsGeneral: {
        event: {
          avgRating:
            eventFbs.length > 0
              ? round1(
                  eventFbs.reduce((s, f) => s + f.rating, 0) / eventFbs.length,
                )
              : null,
          count: eventFbs.length,
        },
        general: {
          avgRating:
            generalFbs.length > 0
              ? round1(
                  generalFbs.reduce((s, f) => s + f.rating, 0) /
                    generalFbs.length,
                )
              : null,
          count: generalFbs.length,
        },
      },
      sources: {
        donutSlices,
        tableRows,
      },
    },
    drilldownOptions: {
      consignmentBranches: [...CONSIGNMENT_BRANCHES],
      eventPeriods: [...EVENT_PERIODS],
      onlineDirectChannels: [
        { channelKind: "ONLINE", channelName: "GoFood" },
        { channelKind: "ONLINE", channelName: "GrabFood" },
        { channelKind: "ONLINE", channelName: "ShopeeFood" },
        { channelKind: "DIRECT", channelName: "WhatsApp / B2B" },
      ],
      productCategories: [...CATEGORIES],
      expenseCategories: EXPENSE_CATEGORIES.map((c) => ({
        categoryId: c.categoryId,
        categoryName: c.categoryName,
      })),
      feedbackSources: [
        "Event",
        "Instagram",
        "Website",
        "WhatsApp",
        "Google Maps",
        "TikTok",
      ],
    },
  };
}

// =============================================================================
// Drill-Down #1A (Finance Income Sub-Channels)
// =============================================================================

export function getMockFinanceIncomeDrilldown(
  filter: DashboardPeriodFilter,
  channelKind: ChannelKind,
  todayKey: string,
): FinanceIncomeDrilldown {
  const ds = buildDeterministicDataset(todayKey);
  const { resolvedRange } = resolvePeriodRanges(filter, todayKey);
  const scoped = ds.sales.filter(
    (s) => inDateRange(s.date, resolvedRange) && s.channelKind === channelKind,
  );

  const grouped = new Map<
    string,
    {
      periodId: string | null;
      label: string;
      sublabel: string;
      revenue: number;
      hpp: number;
      days: Set<string>;
      paymentMix: Record<PaymentMethod, number>;
    }
  >();

  for (const s of scoped) {
    let key: string;
    let label: string;
    let sublabel: string;
    let periodId: string | null = null;

    if (channelKind === "CONSIGNMENT") {
      key = s.branchId ?? "unknown";
      label = s.branchName ?? "Cabang Konsinyasi";
      sublabel = s.branchCity ?? "Bandung";
    } else if (channelKind === "EVENT") {
      key = s.periodId ?? "unknown";
      periodId = s.periodId ?? null;
      label = s.eventName ?? "Event Booth";
      sublabel = s.periodLocation ?? "-";
    } else {
      key = s.channelName;
      label = s.channelName;
      sublabel = channelKind === "ONLINE" ? "Platform Online" : "Pesanan Langsung";
    }

    const rec = grouped.get(key) ?? {
      periodId,
      label,
      sublabel,
      revenue: 0,
      hpp: 0,
      days: new Set<string>(),
      paymentMix: { TUNAI: 0, QRIS: 0, TRANSFER: 0 },
    };
    rec.revenue += s.subtotal;
    rec.hpp += s.hppTotal;
    rec.days.add(s.date);
    rec.paymentMix[s.paymentMethod] += s.subtotal;
    grouped.set(key, rec);
  }

  const items = [...grouped.values()]
    .map((rec) => {
      const grossProfit = rec.revenue - rec.hpp;
      const activeDays = channelKind === "EVENT" ? rec.days.size : null;
      return {
        periodId: rec.periodId,
        label: rec.label,
        sublabel: rec.sublabel,
        revenue: rec.revenue,
        grossProfit,
        grossMarginPct:
          rec.revenue > 0 ? round1((grossProfit / rec.revenue) * 100) : null,
        activeDays,
        avgDailyRevenue:
          activeDays && activeDays > 0
            ? Math.round(rec.revenue / activeDays)
            : null,
        paymentMix: rec.paymentMix,
      };
    })
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);

  return { section: "income", channelKind, items };
}

// =============================================================================
// Drill-Down #1B (Finance Expense Scope & Top Transactions)
// =============================================================================

export function getMockFinanceExpenseDrilldown(
  filter: DashboardPeriodFilter,
  categoryId: string | "ALL",
  scopeType: ExpenseScopeType,
  todayKey: string,
): FinanceExpenseDrilldown {
  const ds = buildDeterministicDataset(todayKey);
  const { resolvedRange } = resolvePeriodRanges(filter, todayKey);
  const scoped = ds.expenses.filter((e) => {
    if (!inDateRange(e.date, resolvedRange)) return false;
    if (categoryId !== "ALL" && e.categoryId !== categoryId) return false;
    if (scopeType !== "ALL" && e.scopeType !== scopeType) return false;
    return true;
  });

  const totalAmount = scoped.reduce((s, e) => s + e.amount, 0);

  // Scope breakdown
  const scopeMap = new Map<
    string,
    { scopeLabel: string; amount: number; txCount: number }
  >();
  for (const e of scoped) {
    const key =
      scopeType === "ALL"
        ? e.scopeType
        : e.scopeDetailId ?? e.scopeDetailLabel ?? e.scopeType;
    const label =
      scopeType === "ALL"
        ? EXPENSE_SCOPE_LABELS[e.scopeType]
        : e.scopeDetailLabel ?? EXPENSE_SCOPE_LABELS[e.scopeType];
    const rec = scopeMap.get(key) ?? { scopeLabel: label, amount: 0, txCount: 0 };
    rec.amount += e.amount;
    rec.txCount += 1;
    scopeMap.set(key, rec);
  }
  const sortedScopes = [...scopeMap.entries()]
    .map(([scopeKey, rec]) => ({
      scopeType: scopeKey,
      scopeLabel: rec.scopeLabel,
      amount: rec.amount,
      sharePct: totalAmount > 0 ? round1((rec.amount / totalAmount) * 100) : 0,
      txCount: rec.txCount,
    }))
    .sort((a, b) => b.amount - a.amount);

  let scopeBreakdown = sortedScopes;
  if (scopeType !== "ALL" && sortedScopes.length > 5) {
    const top5 = sortedScopes.slice(0, 5);
    const rest = sortedScopes.slice(5);
    const restAmt = rest.reduce((s, r) => s + r.amount, 0);
    scopeBreakdown = [
      ...top5,
      {
        scopeType: "OTHERS",
        scopeLabel: "Lainnya",
        amount: restAmt,
        sharePct: totalAmount > 0 ? round1((restAmt / totalAmount) * 100) : 0,
        txCount: rest.reduce((s, r) => s + r.txCount, 0),
      },
    ];
  }

  // Payment summary
  const payMap = new Map<PaymentMethod, { amount: number; txCount: number }>();
  for (const e of scoped) {
    const rec = payMap.get(e.paymentMethod) ?? { amount: 0, txCount: 0 };
    rec.amount += e.amount;
    rec.txCount += 1;
    payMap.set(e.paymentMethod, rec);
  }
  const paymentSummary = [...payMap.entries()]
    .map(([paymentMethod, rec]) => ({
      paymentMethod,
      amount: rec.amount,
      sharePct: totalAmount > 0 ? round1((rec.amount / totalAmount) * 100) : 0,
      txCount: rec.txCount,
    }))
    .sort((a, b) => b.amount - a.amount);

  const topTransactions = [...scoped]
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 8)
    .map((e) => ({
      expenseId: e.id,
      transactionDate: e.date,
      categoryName: e.categoryName,
      scopeLabel: e.scopeDetailLabel ?? EXPENSE_SCOPE_LABELS[e.scopeType],
      paymentMethod: e.paymentMethod,
      description: e.description,
      amount: e.amount,
    }));

  return {
    section: "expense",
    scopeBreakdown,
    paymentSummary,
    topTransactions,
  };
}

// =============================================================================
// Drill-Down #2A (Top 5 / Top 10 Products per Channel & Location)
// =============================================================================

export function getMockProductDrilldown(
  filter: DashboardPeriodFilter,
  params: {
    channelKind: "ALL" | ChannelKind;
    locationKey: string; // "ALL" | branchId | periodId | channelName
    categoryId: string; // "ALL" | categoryId
    limit: 5 | 10;
  },
  todayKey: string,
): ProductDrilldownData {
  const ds = buildDeterministicDataset(todayKey);
  const { resolvedRange } = resolvePeriodRanges(filter, todayKey);

  const filteredSales = ds.sales.filter((s) => {
    if (!inDateRange(s.date, resolvedRange)) return false;
    if (params.channelKind !== "ALL" && s.channelKind !== params.channelKind) {
      return false;
    }
    if (params.locationKey !== "ALL") {
      if (
        params.channelKind === "CONSIGNMENT" &&
        s.branchId !== params.locationKey
      ) {
        return false;
      }
      if (params.channelKind === "EVENT" && s.periodId !== params.locationKey) {
        return false;
      }
      if (
        (params.channelKind === "ONLINE" || params.channelKind === "DIRECT") &&
        s.channelName !== params.locationKey
      ) {
        return false;
      }
    }
    return true;
  });

  const acc = new Map<string, { standalone: number; component: number }>();

  for (const s of filteredSales) {
    if (s.itemType === "PRODUCT" && s.productId) {
      const def = PRODUCT_MAP.get(s.productId);
      if (
        params.categoryId !== "ALL" &&
        def?.categoryId !== params.categoryId
      ) {
        continue;
      }
      const rec = acc.get(s.productId) ?? { standalone: 0, component: 0 };
      rec.standalone += s.quantity;
      acc.set(s.productId, rec);
    } else if (s.itemType === "SNACKBOX" && s.snackboxId) {
      const sbDef = SNACKBOX_MAP.get(s.snackboxId);
      if (!sbDef) continue;
      for (const comp of sbDef.components) {
        const prodDef = PRODUCT_MAP.get(comp.productId);
        if (
          params.categoryId !== "ALL" &&
          prodDef?.categoryId !== params.categoryId
        ) {
          continue;
        }
        const rec = acc.get(comp.productId) ?? { standalone: 0, component: 0 };
        rec.component += s.quantity * comp.qtyPerPackage;
        acc.set(comp.productId, rec);
      }
    }
  }

  const allItems = [...acc.entries()]
    .map(([productId, rec]) => {
      const def = PRODUCT_MAP.get(productId);
      const realUnits = rec.standalone + rec.component;
      return {
        productId,
        productName: def?.name ?? productId,
        categoryName: def?.categoryName ?? "Produk",
        realUnits,
        standaloneUnits: rec.standalone,
        snackboxComponentUnits: rec.component,
      };
    })
    .sort((a, b) => b.realUnits - a.realUnits);

  const totalScopeUnits = allItems.reduce((s, i) => s + i.realUnits, 0);

  return {
    totalScopeUnits,
    items: allItems.slice(0, params.limit).map((item, idx) => ({
      rank: idx + 1,
      ...item,
      sharePct:
        totalScopeUnits > 0
          ? round1((item.realUnits / totalScopeUnits) * 100)
          : 0,
    })),
  };
}

// =============================================================================
// Drill-Down #2B (Drawer Riwayat Harga vs HPP 1 Produk)
// =============================================================================

export function getMockPriceHistoryDrilldown(
  productId: string,
  todayKey: string,
): PriceHistoryDrilldownData {
  const ds = buildDeterministicDataset(todayKey);
  const prod = PRODUCT_MAP.get(productId);
  const entries = ds.priceHistory
    .filter((ph) => ph.productId === productId)
    .sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt))
    .slice(-12);

  const history = entries.map((entry, idx) => {
    const marginPct =
      entry.retailPrice > 0
        ? round1(((entry.retailPrice - entry.hpp) / entry.retailPrice) * 100)
        : null;
    const prev = idx > 0 ? entries[idx - 1] : null;
    const prevMargin =
      prev && prev.retailPrice > 0
        ? round1(((prev.retailPrice - prev.hpp) / prev.retailPrice) * 100)
        : null;
    return {
      effectiveAt: entry.effectiveAt,
      retailPrice: entry.retailPrice,
      hpp: entry.hpp,
      marginPct,
      marginDeltaPp:
        marginPct !== null && prevMargin !== null
          ? round1(marginPct - prevMargin)
          : null,
    };
  });

  return {
    productId,
    productName: prod?.name ?? "Produk",
    history,
  };
}

// =============================================================================
// Drill-Down #3A & #3B (Perbandingan Rating & Eksplorasi Ulasan)
// =============================================================================

export function getMockFeedbackDrilldown(
  filter: DashboardPeriodFilter,
  params: {
    viewMode: "event" | "source";
    ratingFilter: FeedbackRatingFilter;
    sourceLabel: string; // "ALL" | normalized source
    periodId: string | null;
  },
  todayKey: string,
): FeedbackDrilldownData {
  const ds = buildDeterministicDataset(todayKey);
  const { resolvedRange } = resolvePeriodRanges(filter, todayKey);
  const scoped = ds.feedbacks.filter((f) =>
    inDateRange(f.submittedAt.slice(0, 10), resolvedRange),
  );

  // Drill-Down #3A Comparison Bars
  const barMap = new Map<string, { label: string; sum: number; count: number }>();
  if (params.viewMode === "event") {
    for (const f of scoped) {
      if (!f.isEventFeedback || !f.periodId) continue;
      const rec = barMap.get(f.periodId) ?? {
        label: f.eventLabel ?? "Event",
        sum: 0,
        count: 0,
      };
      rec.sum += f.rating;
      rec.count += 1;
      barMap.set(f.periodId, rec);
    }
  } else {
    for (const f of scoped) {
      const label = normalizeFeedbackSource(f.isEventFeedback, f.sourceText);
      const rec = barMap.get(label) ?? { label, sum: 0, count: 0 };
      rec.sum += f.rating;
      rec.count += 1;
      barMap.set(label, rec);
    }
  }

  const comparisonBars = [...barMap.entries()]
    .map(([key, rec]) => ({
      key,
      label: rec.label,
      avgRating: rec.count > 0 ? round1(rec.sum / rec.count) : 0,
      count: rec.count,
    }))
    .sort((a, b) => b.avgRating - a.avgRating || b.count - a.count)
    .slice(0, 10);

  // Drill-Down #3B Filtered Reviews
  const filteredReviews = scoped
    .filter((f) => {
      if (params.ratingFilter === "low" && f.rating > 3) return false;
      if (
        params.ratingFilter !== "all" &&
        params.ratingFilter !== "low" &&
        f.rating !== Number(params.ratingFilter)
      ) {
        return false;
      }
      if (params.periodId && f.periodId !== params.periodId) return false;
      if (params.sourceLabel !== "ALL") {
        const normalized = normalizeFeedbackSource(
          f.isEventFeedback,
          f.sourceText,
        );
        if (normalized !== params.sourceLabel) return false;
      }
      return true;
    })
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
    .slice(0, 10)
    .map((f) => ({
      feedbackId: f.id,
      submittedAt: f.submittedAt,
      customerName: f.customerName,
      rating: f.rating,
      sourceLabel: normalizeFeedbackSource(f.isEventFeedback, f.sourceText),
      eventLabel: f.eventLabel ?? null,
      review: f.review,
    }));

  return {
    viewMode: params.viewMode,
    comparisonBars,
    reviews: filteredReviews,
  };
}

// =============================================================================
// Tab 4: Mock Demand Forecast (W-TUE / Konsinyasi Transmart)
// =============================================================================

export function getMockDemandForecast(todayKey: string): DemandForecastData {
  // Pekan target Rabu–Selasa berikutnya (contoh: 16–22 Des 2026)
  const targetStart = "2026-12-16";
  const targetEnd = "2026-12-22";

  const coreSpecs: {
    productId: string;
    predicted: number;
    p10: number;
    p90: number;
    history: number[];
  }[] = [
    { productId: "prod-salt-bread", predicted: 35, p10: 22, p90: 47, history: [28, 31, 29, 32] },
    { productId: "prod-double-choco", predicted: 28, p10: 18, p90: 38, history: [24, 26, 25, 29] },
    { productId: "prod-choco-banana", predicted: 24, p10: 15, p90: 33, history: [21, 22, 20, 25] },
    { productId: "prod-garlic-cheese", predicted: 20, p10: 12, p90: 28, history: [18, 19, 17, 22] },
    { productId: "prod-roti-abon", predicted: 16, p10: 10, p90: 23, history: [15, 14, 16, 17] },
    { productId: "prod-cranberry-loaf", predicted: 13, p10: 8, p90: 19, history: [11, 12, 13, 12] },
    { productId: "prod-smoked-beef", predicted: 11, p10: 7, p90: 16, history: [10, 11, 9, 12] },
    { productId: "prod-sourdough-cheese", predicted: 10, p10: 6, p90: 15, history: [9, 10, 9, 11] },
    { productId: "prod-strawberry-cheese", predicted: 9, p10: 5, p90: 14, history: [8, 9, 8, 10] },
    { productId: "prod-tawar-jadul", predicted: 8, p10: 5, p90: 12, history: [7, 8, 8, 9] },
    { productId: "prod-mocha-roll", predicted: 7, p10: 4, p90: 11, history: [6, 7, 6, 8] },
    { productId: "prod-cheese-croissant", predicted: 5, p10: 3, p90: 8, history: [5, 4, 5, 6] },
  ];

  const histWeeks = [
    { weekStart: "2026-11-11", weekEnd: "2026-11-17" },
    { weekStart: "2026-11-18", weekEnd: "2026-11-24" },
    { weekStart: "2026-11-25", weekEnd: "2026-12-01" },
    { weekStart: "2026-12-02", weekEnd: "2026-12-08" },
  ];

  const coreItems: ForecastPredictionItem[] = coreSpecs.map((spec) => {
    const prod = PRODUCT_MAP.get(spec.productId);
    const avg4 = round1(
      spec.history.reduce((s, n) => s + n, 0) / spec.history.length,
    );
    return {
      productId: spec.productId,
      productCode: prod?.code ?? null,
      productName: prod?.name ?? spec.productId,
      categoryName: prod?.categoryName ?? "Produk",
      targetWeekStart: targetStart,
      targetWeekEnd: targetEnd,
      eligible: true,
      predictionMode: "ml_adaptive_ridge_fs02",
      predictedWeeklyQtyW4: spec.predicted,
      lowerBoundP10: spec.p10,
      upperBoundP90: spec.p90,
      rollingMean4: avg4,
      note: "Prediksi berbasis model utama.",
      recentWeeklyHistory: histWeeks.map((w, idx) => ({
        weekStart: w.weekStart,
        weekEnd: w.weekEnd,
        actualQty: spec.history[idx] ?? 0,
      })),
    };
  });

  // Produk pendukung (Estimasi Historis + 1 produk baru Belum Tersedia)
  const fallbackItems: ForecastPredictionItem[] = [
    {
      productId: "prod-choco-cheese-roll",
      productCode: "P041",
      productName: "Choco Cheese Roll",
      categoryName: "Sweet Bun",
      targetWeekStart: targetStart,
      targetWeekEnd: targetEnd,
      eligible: false,
      predictionMode: "historical_median_fallback",
      predictedWeeklyQtyW4: 9,
      lowerBoundP10: 5,
      upperBoundP90: 14,
      rollingMean4: 9,
      note: "Estimasi menggunakan median historis karena data penjualan belum sepanjang produk utama.",
      recentWeeklyHistory: histWeeks.map((w, idx) => ({
        weekStart: w.weekStart,
        weekEnd: w.weekEnd,
        actualQty: [8, 9, 10, 9][idx] ?? 8,
      })),
    },
    {
      productId: "prod-pandan-kaya",
      productCode: "P044",
      productName: "Pandan Kaya Bun",
      categoryName: "Sweet Bun",
      targetWeekStart: targetStart,
      targetWeekEnd: targetEnd,
      eligible: false,
      predictionMode: "historical_median_fallback",
      predictedWeeklyQtyW4: 7,
      lowerBoundP10: 4,
      upperBoundP90: 11,
      rollingMean4: 7.3,
      note: "Estimasi menggunakan median historis.",
      recentWeeklyHistory: histWeeks.map((w, idx) => ({
        weekStart: w.weekStart,
        weekEnd: w.weekEnd,
        actualQty: [6, 8, 7, 8][idx] ?? 7,
      })),
    },
    {
      productId: "prod-beef-floss-bun",
      productCode: "P047",
      productName: "Spicy Beef Floss Bun",
      categoryName: "Savory",
      targetWeekStart: targetStart,
      targetWeekEnd: targetEnd,
      eligible: false,
      predictionMode: "historical_median_fallback",
      predictedWeeklyQtyW4: 6,
      lowerBoundP10: 3,
      upperBoundP90: 10,
      rollingMean4: 6.0,
      note: "Estimasi menggunakan median historis.",
      recentWeeklyHistory: histWeeks.map((w, idx) => ({
        weekStart: w.weekStart,
        weekEnd: w.weekEnd,
        actualQty: [5, 7, 6, 6][idx] ?? 6,
      })),
    },
    {
      productId: "prod-matcha-brioche",
      productCode: null,
      productName: "Matcha Brioche (Baru)",
      categoryName: "Pastry & Croissant",
      targetWeekStart: targetStart,
      targetWeekEnd: targetEnd,
      eligible: false,
      predictionMode: "not_supported_unknown_sku",
      predictedWeeklyQtyW4: null,
      lowerBoundP10: null,
      upperBoundP90: null,
      rollingMean4: null,
      note: "Produk baru belum memiliki riwayat penjualan konsinyasi.",
      recentWeeklyHistory: [],
    },
  ];

  const predictions = [...coreItems, ...fallbackItems];
  const validItems = predictions.filter(
    (p): p is ForecastPredictionItem & { predictedWeeklyQtyW4: number } =>
      p.predictedWeeklyQtyW4 !== null,
  );
  const topSku = [...validItems].sort(
    (a, b) => b.predictedWeeklyQtyW4 - a.predictedWeeklyQtyW4,
  )[0];

  return {
    modelName: "Adaptive50+Ridge(a=50.0) log1p",
    modelVersion: "1.1.0",
    channelKind: "CONSIGNMENT",
    weekDefinition: "W-TUE",
    leadTimeDays: 6,
    asOfDate: todayKey,
    originWeekStart: "2026-12-09",
    originWeekEnd: "2026-12-15",
    targetWeekStart: targetStart,
    targetWeekEnd: targetEnd,
    generatedAt: `${todayKey}T09:00:00+07:00`,
    summary: {
      totalPredictedQty: validItems.reduce(
        (s, p) => s + p.predictedWeeklyQtyW4,
        0,
      ),
      totalLowerP10: validItems.reduce((s, p) => s + (p.lowerBoundP10 ?? 0), 0),
      totalUpperP90: validItems.reduce((s, p) => s + (p.upperBoundP90 ?? 0), 0),
      eligibleCount: predictions.filter(
        (p) => p.predictionMode === "ml_adaptive_ridge_fs02",
      ).length,
      fallbackCount: predictions.filter(
        (p) => p.predictionMode === "historical_median_fallback",
      ).length,
      unsupportedCount: predictions.filter(
        (p) => p.predictionMode === "not_supported_unknown_sku",
      ).length,
      topSku: topSku
        ? {
            productId: topSku.productId,
            productName: topSku.productName,
            predictedWeeklyQtyW4: topSku.predictedWeeklyQtyW4,
          }
        : null,
    },
    predictions,
  };
}
