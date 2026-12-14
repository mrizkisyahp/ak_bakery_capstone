/**
 * Kontrak data Overall Dashboard Owner (Adis Kirani Bakery)
 * Selaras 100% dengan dokumen handover Data Science (2026-12-13).
 * Catatan: saat ini disuplai oleh agregator mock lokal dengan fallback siap-sambung
 * ketika endpoint /api/v1/reports/dashboard-overview* tersedia di backend.
 */

export type DashboardPeriodMode =
  | "all"
  | "this_month"
  | "last_3_months"
  | "year"
  | "custom";

export type TrendGranularity = "week" | "day" | "month";

export type DashboardTabId = "keuangan" | "produk" | "ulasan" | "prediksi";

export type ChannelKind = "CONSIGNMENT" | "EVENT" | "ONLINE" | "DIRECT";

export type ExpenseTreatment =
  | "OPERATING_EXPENSE"
  | "COGS_PURCHASE"
  | "OWNER_DRAW_OR_PETTY_CASH"
  | "UNCLASSIFIED";

export type ExpenseScopeType = "ALL" | "GENERAL" | "EVENT" | "CONSIGNMENT";

export type PaymentMethod = "TUNAI" | "QRIS" | "TRANSFER";

export type ParetoTier = "TOP_CORE" | "CORE_80" | "TAIL";

export type ForecastPredictionMode =
  | "ml_adaptive_ridge_fs02"
  | "historical_median_fallback"
  | "not_supported_unknown_sku";

export interface DashboardPeriodFilter {
  period: DashboardPeriodMode;
  year: number;
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
}

export interface DateRangeMeta {
  fromDate: string | null;
  toDate: string | null;
  label: string;
}

export interface DashboardMeta {
  period: DashboardPeriodMode;
  trendGranularity: TrendGranularity;
  resolvedRange: DateRangeMeta;
  comparisonRange: DateRangeMeta | null;
  availableYears: number[];
}

export interface DashboardKpiGroups {
  finance: {
    cashflow: {
      netCashflow: number;
      totalIncome: number;
      totalExpense: number;
      activeTransactions: number;
      netCashflowDeltaPct: number | null;
      incomeDeltaPct: number | null;
      expenseDeltaPct: number | null;
      expenseShareRatio: {
        cogs: number;
        operating: number;
        pettyCash: number;
        netPositive: number;
      };
    };
    operatingProfit: {
      estimatedOperatingProfit: number;
      estimatedGrossProfit: number;
      grossMarginPct: number | null;
      totalHpp: number;
      operatingExpense: number;
      unclassifiedExpenseCount: number;
      unclassifiedExpenseAmount: number;
      operatingProfitDeltaPct: number | null;
      miniBars: number[];
    };
  };
  productAndSnackbox: {
    productVolume: {
      totalRealUnits: number;
      standaloneUnits: number;
      snackboxComponentUnits: number;
      deltaPct: number | null;
      topProduct: {
        productId: string;
        productName: string;
        realUnits: number;
      } | null;
    };
    snackboxVolume: {
      totalPackagesSold: number;
      deltaPct: number | null;
      topSnackbox: {
        snackboxId: string;
        snackboxName: string;
        packagesSold: number;
      } | null;
      miniBars: number[];
    };
  };
  customerSatisfaction: {
    averageRating: number | null;
    totalReviews: number;
    lowRatingCount: number;
    deltaPoints: number | null;
  };
}

export interface TrendSeriesPoint {
  bucketKey: string;
  label: string;
  fromDate: string;
  toDate: string;
  income: number;
  expense: number;
  netCashflow: number;
}

export interface ChannelRevenueSlice {
  channelKey: string;
  channelKind: ChannelKind | null;
  label: string;
  revenue: number;
  sharePct: number;
  grossProfit: number;
  grossMarginPct: number | null;
  txCount: number;
  isOthers: boolean;
}

export interface TopExpenseCategoryItem {
  categoryId: string;
  categoryName: string;
  reportTreatment: ExpenseTreatment;
  amount: number;
  sharePct: number;
  txCount: number;
  avgPerTx: number;
}

export interface ProductParetoItem {
  rank: number;
  productId: string;
  productName: string;
  shortName: string;
  realUnits: number;
  standaloneUnits: number;
  snackboxComponentUnits: number;
  sharePct: number;
  cumPct: number;
  tier: ParetoTier;
}

export interface SnackboxPerformanceItem {
  rank: number;
  snackboxId: string;
  snackboxName: string;
  packagesSold: number;
  revenue: number;
  grossProfit: number;
  grossMarginPct: number | null;
  txCount: number;
  avgPackagesPerTx: number;
}

export interface RecentPriceChangeItem {
  priceHistoryId: string;
  productId: string;
  productName: string;
  effectiveAt: string;
  oldRetailPrice: number;
  newRetailPrice: number;
  oldHpp: number;
  newHpp: number;
  hppChangePct: number | null;
  oldMarginPct: number | null;
  newMarginPct: number | null;
  marginDeltaPp: number | null;
}

export interface FeedbackSourceSlice {
  sourceLabel: string;
  count: number;
  sharePct: number;
  avgRating: number;
  isOthers: boolean;
}

export interface FeedbackSourceRow {
  sourceLabel: string;
  count: number;
  sharePct: number;
  avgRating: number;
}

export interface DashboardDrilldownOptions {
  consignmentBranches: {
    branchId: string;
    branchName: string;
    branchCity: string;
  }[];
  eventPeriods: {
    periodId: string;
    eventId: string;
    eventName: string;
    periodLocation: string;
    startsAt: string;
    endsAt: string;
  }[];
  onlineDirectChannels: {
    channelKind: "ONLINE" | "DIRECT";
    channelName: string;
  }[];
  productCategories: {
    categoryId: string;
    categoryName: string;
  }[];
  expenseCategories: {
    categoryId: string;
    categoryName: string;
  }[];
  feedbackSources: string[];
}

export interface DashboardOverviewData {
  meta: DashboardMeta;
  kpiGroups: DashboardKpiGroups;
  incomeExpenseTrend: {
    granularity: TrendGranularity;
    totalIncome: number;
    totalExpense: number;
    series: TrendSeriesPoint[];
  };
  channelRevenueShare: {
    totalRevenue: number;
    slices: ChannelRevenueSlice[];
  };
  topExpenseCategories: {
    totalExpense: number;
    items: TopExpenseCategoryItem[];
  };
  productPareto: {
    thresholdPct: number;
    totalRealUnits: number;
    cutoffRank: number | null;
    cutoffProductName: string | null;
    cutoffCumPct: number | null;
    items: ProductParetoItem[];
  };
  snackboxPerformance: {
    totalPackagesSold: number;
    totalRevenue: number;
    items: SnackboxPerformanceItem[];
  };
  recentPriceChanges: {
    items: RecentPriceChangeItem[];
  };
  customerFeedback: {
    totalReviews: number;
    ratingDistribution: { rating: number; count: number; sharePct: number }[];
    eventVsGeneral: {
      event: { avgRating: number | null; count: number };
      general: { avgRating: number | null; count: number };
    };
    sources: {
      donutSlices: FeedbackSourceSlice[];
      tableRows: FeedbackSourceRow[];
    };
  };
  drilldownOptions: DashboardDrilldownOptions;
}

// =============================================================================
// Drill-Down Payloads
// =============================================================================

export interface FinanceIncomeDrilldownItem {
  periodId: string | null;
  label: string;
  sublabel: string;
  revenue: number;
  grossProfit: number;
  grossMarginPct: number | null;
  activeDays: number | null;
  avgDailyRevenue: number | null;
  paymentMix: Record<PaymentMethod, number>;
}

export interface FinanceIncomeDrilldown {
  section: "income";
  channelKind: ChannelKind;
  items: FinanceIncomeDrilldownItem[];
}

export interface FinanceExpenseDrilldown {
  section: "expense";
  scopeBreakdown: {
    scopeType: string;
    scopeLabel: string;
    amount: number;
    sharePct: number;
    txCount: number;
  }[];
  paymentSummary: {
    paymentMethod: PaymentMethod;
    amount: number;
    sharePct: number;
    txCount: number;
  }[];
  topTransactions: {
    expenseId: string;
    transactionDate: string;
    categoryName: string;
    scopeLabel: string;
    paymentMethod: PaymentMethod;
    description: string;
    amount: number;
  }[];
}

export interface ProductDrilldownData {
  totalScopeUnits: number;
  items: {
    rank: number;
    productId: string;
    productName: string;
    categoryName: string;
    realUnits: number;
    standaloneUnits: number;
    snackboxComponentUnits: number;
    sharePct: number;
  }[];
}

export interface PriceHistoryPoint {
  effectiveAt: string;
  retailPrice: number;
  hpp: number;
  marginPct: number | null;
  marginDeltaPp: number | null;
}

export interface PriceHistoryDrilldownData {
  productId: string;
  productName: string;
  history: PriceHistoryPoint[];
}

export type FeedbackRatingFilter = "all" | "low" | "5" | "4" | "3" | "2" | "1";

export interface FeedbackDrilldownData {
  viewMode: "event" | "source";
  comparisonBars: {
    key: string;
    label: string;
    avgRating: number;
    count: number;
  }[];
  reviews: {
    feedbackId: string;
    submittedAt: string;
    customerName: string;
    rating: number;
    sourceLabel: string;
    eventLabel: string | null;
    review: string;
  }[];
}

// =============================================================================
// Tab 4: Prediksi Produksi
// =============================================================================

export interface ForecastWeeklyHistoryPoint {
  weekStart: string;
  weekEnd: string;
  actualQty: number;
}

export interface ForecastPredictionItem {
  productId: string;
  productCode: string | null;
  productName: string;
  categoryName: string;
  targetWeekStart: string;
  targetWeekEnd: string;
  eligible: boolean;
  predictionMode: ForecastPredictionMode;
  predictedWeeklyQtyW4: number | null;
  lowerBoundP10: number | null;
  upperBoundP90: number | null;
  rollingMean4: number | null;
  note: string;
  recentWeeklyHistory: ForecastWeeklyHistoryPoint[];
}

export interface DemandForecastData {
  modelName: string;
  modelVersion: string;
  channelKind: "CONSIGNMENT";
  weekDefinition: "W-TUE";
  leadTimeDays: number;
  asOfDate: string;
  originWeekStart: string;
  originWeekEnd: string;
  targetWeekStart: string;
  targetWeekEnd: string;
  generatedAt: string;
  summary: {
    totalPredictedQty: number;
    totalLowerP10: number;
    totalUpperP90: number;
    eligibleCount: number;
    fallbackCount: number;
    unsupportedCount: number;
    topSku: {
      productId: string;
      productName: string;
      predictedWeeklyQtyW4: number;
    } | null;
  };
  predictions: ForecastPredictionItem[];
}

// =============================================================================
// Kamus Copywriting Baku (Handover §8.1 & §8.2 — Ramah Owner 30–50 Tahun)
// =============================================================================

export const CHANNEL_KIND_LABELS: Record<ChannelKind, string> = {
  CONSIGNMENT: "Konsinyasi (Transmart)",
  EVENT: "Event / Bazar",
  ONLINE: "Online (GoFood/GrabFood/ShopeeFood)",
  DIRECT: "Direct / WhatsApp & B2B",
};

export const EXPENSE_TREATMENT_LABELS: Record<ExpenseTreatment, string> = {
  COGS_PURCHASE: "Belanja Bahan & Kemasan",
  OPERATING_EXPENSE: "Biaya Operasional",
  OWNER_DRAW_OR_PETTY_CASH: "Kas Kecil / Penarikan",
  UNCLASSIFIED: "Belum Diklasifikasi",
};

export const EXPENSE_SCOPE_LABELS: Record<ExpenseScopeType, string> = {
  ALL: "Semua Lingkup",
  GENERAL: "Umum / Dapur Pusat",
  EVENT: "Khusus Event",
  CONSIGNMENT: "Khusus Konsinyasi",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  TRANSFER: "Transfer",
  TUNAI: "Tunai",
  QRIS: "QRIS",
};

export const FORECAST_MODE_LABELS: Record<ForecastPredictionMode, string> = {
  ml_adaptive_ridge_fs02: "Prediksi Utama",
  historical_median_fallback: "Estimasi Historis",
  not_supported_unknown_sku: "Belum Tersedia",
};

export const DASHBOARD_INFO_COPY = {
  kpiCashflow: {
    title: "Arus Kas (Keluar-Masuk Uang Riil)",
    description:
      "Menampilkan selisih uang masuk murni dari omzet penjualan aktif dikurangi seluruh uang keluar yang dicatat pada periode ini. Karena mencakup belanja stok bahan baku dan kas kecil (serta belum memasukkan setoran modal atau pemasukan non-penjualan di halaman detail Keuangan), selisih ini menunjukkan arus kas operasional riil, bukan laba bersih usaha.",
  },
  kpiOperatingProfit: {
    title: "Estimasi Laba Usaha",
    description:
      "Dihitung dari omzet penjualan dikurangi modal bahan produk terjual (HPP) dan Biaya Operasional (seperti gaji, sewa, dan listrik). Belanja stok bahan baku dan kas kecil tidak ikut dikurangi di sini agar tidak terhitung dua kali.",
  },
  kpiProductVolume: {
    title: "Produk Terjual (Unit Riil)",
    description:
      "Menghitung jumlah roti riil yang keluar dari dapur, yaitu gabungan penjualan satuan dan seluruh isi roti di dalam paket Snackbox, selaras dengan grafik Pareto Produk.",
  },
  kpiSnackboxVolume: {
    title: "Paket Snackbox",
    description:
      "Menampilkan jumlah paket Snackbox yang terjual lintas seluruh kanal beserta nama paket yang paling banyak dipesan pada periode terpilih.",
  },
  kpiSatisfaction: {
    title: "Kepuasan Pelanggan",
    description:
      "Rata-rata penilaian bintang (skala 1–5) dari seluruh ulasan pelanggan aktif yang masuk pada periode terpilih, baik dari acara bazar/event maupun saluran umum.",
  },
  chartTrend: {
    title: "Tren Pemasukan vs Pengeluaran",
    description:
      "Membandingkan pergerakan uang masuk dari seluruh kanal penjualan dan total pengeluaran usaha pada tiap hari, pekan, atau bulan.",
  },
  groupIncomeChannel: {
    title: "Pemasukan & Komposisi Kanal",
    description:
      "Menunjukkan kontribusi omzet tiap kanal penjualan (di luar 4 besar digabung ke Lainnya) beserta rincian performa cabang konsinyasi, lokasi event (rata-rata per hari transaksi aktif), atau platform online/direct.",
  },
  groupExpenseScope: {
    title: "Pengeluaran & Lingkup Biaya",
    description:
      "Menampilkan 5 kategori pengeluaran terbesar menurut jenis biayanya beserta pemecahan lingkup pemakaian (umum, event, atau cabang konsinyasi) dan transaksi terbesarnya.",
  },
  chartProductPerformance: {
    title: "Performa Produk & Paket Snackbox",
    description:
      "Pada mode Produk, grafik mengurutkan produk menurut jumlah unit terjual riil (satuan ditambah isi Snackbox) dengan garis kumulatif batas 80% untuk memantau kebutuhan produksi dapur. Pada mode Paket Snackbox, grafik menampilkan paket terlaris beserta omzet dan margin kotor aktual yang sudah memperhitungkan biaya kemasan.",
  },
  panelPriceChanges: {
    title: "Pantauan Perubahan Harga & HPP Terbaru",
    description:
      "Daftar produk aktif yang baru mengalami penyesuaian harga jual atau biaya modal bahan (HPP), lengkap dengan perubahan margin keuntungannya.",
  },
  drilldownTopProducts: {
    title: "Top 5 / Top 10 Produk Terlaris per Kanal & Lokasi",
    description:
      "Menampilkan urutan produk paling laris dalam unit riil (satuan ditambah isi Snackbox bila ada) pada kanal, cabang, atau lokasi event tertentu.",
  },
  panelFeedback: {
    title: "Suara & Kepuasan Pelanggan",
    description:
      "Sebaran nilai bintang dari seluruh ulasan aktif beserta perbandingan rata-rata rating Event vs Umum dan rincian sumber masuknya ulasan.",
  },
  drilldownRatingCompare: {
    title: "Perbandingan Rating per Event / Lokasi & Sumber",
    description:
      "Membandingkan rata-rata penilaian bintang dan jumlah ulasan antar lokasi event bazar atau antar saluran ulasan umum.",
  },
  drilldownReviews: {
    title: "Eksplorasi Ulasan Pelanggan (Terfilter)",
    description:
      "Daftar komentar pelanggan yang dapat disaring menurut tingkat bintang maupun sumber/event untuk menindaklanjuti masukan secara langsung.",
  },
  tabForecastScope: {
    title: "Cakupan Prediksi Produksi",
    description:
      "Perkiraan ini membantu perencanaan produksi mingguan (Rabu–Selasa) khusus pengiriman Konsinyasi Transmart. Angka perlu disesuaikan kembali secara manual apabila ada pesanan Snackbox B2B mendadak atau jadwal event baru.",
  },
  chartForecastDemand: {
    title: "Perkiraan Permintaan Pekan Depan per Produk",
    description:
      "Menampilkan perkiraan jumlah unit terjual untuk pekan target berikutnya beserta Rentang Aman (Min–Maks) sebagai panduan batas bawah dan batas atas produksi.",
  },
  drilldownForecastTrend: {
    title: "Tren Aktual vs Prediksi 1 Produk",
    description:
      "Membandingkan penjualan aktual 4–6 pekan terakhir (per pekan Rabu–Selasa) dengan titik perkiraan dan Rentang Aman untuk produk terpilih.",
  },
} as const;
