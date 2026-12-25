import {
  PAYMENT_METHOD_LABELS as PAYMENT_LABELS,
  SALES_CHANNEL_LABELS,
} from "@/lib/domain-labels";
import { fetchAllPaginatedItems } from "@/lib/api-client";
import { env } from "@/lib/env";
import {
  fetchServerFinancialSummary,
  fetchServerProductSales,
  fetchServerSalesBreakdown,
  type ServerFinancialSummaryResponse,
  type ServerProductSalesResponse,
  type ServerSalesBreakdownResponse,
} from "../../api";
import type {
  ExpenseReportTreatment,
  IncomeClass,
  PaymentMethod,
  SalesChannel,
  SuperadminExpense,
  SuperadminIncome,
} from "../../types";

export const MAX_EXPORT_RANGE_DAYS = 366;

export type ReportPeriodType = "WEEKLY" | "MONTHLY" | "YEARLY" | "CUSTOM";
export type ExportFileFormat = "PDF" | "EXCEL";

export const REPORT_CHANNEL_LABELS = SALES_CHANNEL_LABELS;

/**
 * Label akuntansi baku Bahasa Indonesia untuk klasifikasi pengeluaran (tanpa kode enum sistem).
 */
export const ACCOUNTING_EXPENSE_TREATMENT_LABELS: Record<
  ExpenseReportTreatment,
  string
> = {
  OPERATING_EXPENSE: "Beban Operasional",
  COGS_PURCHASE: "Pembelian Bahan Baku & Kemasan",
  OWNER_DRAW_OR_PETTY_CASH: "Prive Pemilik & Kas Kecil",
  UNCLASSIFIED: "Belum Diklasifikasi",
};

export const ACCOUNTING_INCOME_CLASS_LABELS: Record<IncomeClass, string> = {
  OTHER_REVENUE: "Pendapatan Usaha Lainnya",
  CAPITAL: "Setoran Modal Pemilik",
};

export const MONTH_NAMES_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
] as const;

const SHORT_MONTH_NAMES_ID = [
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
] as const;

export interface ResolvedReportPeriod {
  type: ReportPeriodType;
  typeLabel: string;
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
  displayLabel: string;
  fileSlug: string;
  reportCode: string;
}

export interface FinanceReportSummary {
  salesRevenue: number;
  otherRevenue: number;
  capitalInflow: number;
  nonSaleRevenue: number;
  operatingRevenue: number; // salesRevenue + otherRevenue
  totalIncome: number; // total kas masuk (termasuk capitalInflow)
  estimatedHpp: number;
  grossProfit: number;
  grossMarginPct: number;
  operatingExpense: number; // hanya OPERATING_EXPENSE (bebas double-count COGS & prive)
  cogsPurchaseExpense: number; // COGS_PURCHASE (bahan baku / kemasan)
  ownerDrawExpense: number; // OWNER_DRAW_OR_PETTY_CASH
  unclassifiedExpense: number; // UNCLASSIFIED
  totalExpense: number; // seluruh kas keluar aktif
  operatingProfit: number; // grossProfit + otherRevenue - operatingExpense
  operatingMarginPct: number;
  cogsRatioPct: number; // estimatedHpp / salesRevenue * 100
  opexRatioPct: number; // operatingExpense / operatingRevenue * 100
  averageOrderValue: number; // rata-rata nominal per transaksi penjualan aktif
  operatingCashflow: number; // Arus kas bersih dari aktivitas operasi
  financingCashflow: number; // Arus kas bersih dari aktivitas pendanaan (setoran modal - prive)
  netCashflow: number; // operatingCashflow + financingCashflow (= totalIncome - totalExpense)
  activeSalesCount: number;
  activeNonSaleCount: number;
  totalItemsSold: number;
  activeExpenseCount: number;
  voidIncomeCount: number;
  voidIncomeAmount: number;
  voidExpenseCount: number;
  voidExpenseAmount: number;
}

export interface ChannelBreakdownRow {
  channel: SalesChannel;
  label: string;
  txCount: number;
  totalQty: number;
  revenue: number;
  hpp: number;
  grossProfit: number;
  marginPct: number;
  sharePct: number;
}

export interface PaymentBreakdownRow {
  method: PaymentMethod;
  label: string;
  txCount: number;
  amount: number;
  sharePct: number;
}

export interface ExpenseCategoryRow {
  category: string;
  treatment: ExpenseReportTreatment;
  treatmentLabel: string;
  txCount: number;
  amount: number;
  sharePct: number;
}

export interface ExpenseScopeRow {
  scopeKey: "GENERAL" | "EVENT" | "CONSIGNMENT";
  label: string;
  txCount: number;
  amount: number;
  sharePct: number;
}

export interface PeriodicRecapRow {
  key: string;
  label: string;
  income: number;
  hpp: number;
  expense: number;
  netCashflow: number;
  operatingProfit: number;
  txCount: number;
}

export interface FinanceReportData {
  period: ResolvedReportPeriod;
  preparedBy: string;
  generatedAtWib: string;
  includeVoided: boolean;
  periodicGranularity: "DAILY" | "MONTHLY";
  aggregationSource: "SERVER" | "CLIENT";
  serverWarnings?: string[];
  summary: FinanceReportSummary;
  byChannel: ChannelBreakdownRow[];
  byPaymentMethod: PaymentBreakdownRow[];
  byExpenseCategory: ExpenseCategoryRow[];
  byExpenseScope: ExpenseScopeRow[];
  periodicSeries: PeriodicRecapRow[];
  incomeRows: SuperadminIncome[];
  expenseRows: SuperadminExpense[];
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function parseDateParts(dateKey: string): [number, number, number] {
  const [y, m, d] = dateKey.split("-").map(Number);
  return [y || 2026, m || 1, d || 1];
}

function toUtcDate(dateKey: string): Date {
  const [y, m, d] = parseDateParts(dateKey);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUtcDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function addDaysDateKey(dateKey: string, deltaDays: number): string {
  const d = toUtcDate(dateKey);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return fromUtcDate(d);
}

export function formatDateIdShort(dateKey: string): string {
  const [y, m, d] = parseDateParts(dateKey);
  return `${d} ${SHORT_MONTH_NAMES_ID[m - 1] ?? ""} ${y}`;
}

function getLastDayOfMonth(year: number, month1To12: number): string {
  const last = new Date(Date.UTC(year, month1To12, 0));
  return fromUtcDate(last);
}

/**
 * Menghitung rentang pekan Senin–Minggu yang mencakup `anchorDateKey` (YYYY-MM-DD).
 */
function getIsoWeekBounds(anchorDateKey: string): {
  fromDate: string;
  toDate: string;
} {
  const d = toUtcDate(anchorDateKey);
  const day = d.getUTCDay(); // 0=Min, 1=Sen, ..., 6=Sab
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() + diffToMonday);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  return {
    fromDate: fromUtcDate(monday),
    toDate: fromUtcDate(sunday),
  };
}

export function resolveReportPeriod(params: {
  type: ReportPeriodType;
  weekAnchorDate: string;
  monthYear: number;
  monthNumber: number; // 1..12
  yearNumber: number;
  customFrom: string;
  customTo: string;
}): ResolvedReportPeriod {
  if (params.type === "WEEKLY") {
    const { fromDate, toDate } = getIsoWeekBounds(params.weekAnchorDate);
    return {
      type: "WEEKLY",
      typeLabel: "Laporan Keuangan Mingguan",
      fromDate,
      toDate,
      displayLabel: `${formatDateIdShort(fromDate)} – ${formatDateIdShort(toDate)}`,
      fileSlug: `laporan-keuangan-ak-bakery-mingguan-${fromDate}-sd-${toDate}`,
      reportCode: `AKB-FIN-W-${fromDate.replace(/-/g, "")}`,
    };
  }

  if (params.type === "MONTHLY") {
    const mm = pad2(params.monthNumber);
    const fromDate = `${params.monthYear}-${mm}-01`;
    const toDate = getLastDayOfMonth(params.monthYear, params.monthNumber);
    const monthName = MONTH_NAMES_ID[params.monthNumber - 1] ?? mm;
    return {
      type: "MONTHLY",
      typeLabel: "Laporan Keuangan Bulanan",
      fromDate,
      toDate,
      displayLabel: `${monthName} ${params.monthYear} (${formatDateIdShort(fromDate)} – ${formatDateIdShort(toDate)})`,
      fileSlug: `laporan-keuangan-ak-bakery-bulanan-${params.monthYear}-${mm}`,
      reportCode: `AKB-FIN-M-${params.monthYear}${mm}`,
    };
  }

  if (params.type === "YEARLY") {
    const fromDate = `${params.yearNumber}-01-01`;
    const toDate = `${params.yearNumber}-12-31`;
    return {
      type: "YEARLY",
      typeLabel: "Laporan Keuangan Tahunan",
      fromDate,
      toDate,
      displayLabel: `Tahun Buku ${params.yearNumber} (1 Jan – 31 Des ${params.yearNumber})`,
      fileSlug: `laporan-keuangan-ak-bakery-tahunan-${params.yearNumber}`,
      reportCode: `AKB-FIN-Y-${params.yearNumber}`,
    };
  }

  const fromDate =
    params.customFrom <= params.customTo ? params.customFrom : params.customTo;
  const toDate =
    params.customFrom <= params.customTo ? params.customTo : params.customFrom;

  return {
    type: "CUSTOM",
    typeLabel: "Laporan Keuangan Periode Kustom",
    fromDate,
    toDate,
    displayLabel: `${formatDateIdShort(fromDate)} – ${formatDateIdShort(toDate)}`,
    fileSlug: `laporan-keuangan-ak-bakery-${fromDate}-sd-${toDate}`,
    reportCode: `AKB-FIN-C-${fromDate.replace(/-/g, "")}`,
  };
}

export function daysBetweenInclusive(fromDate: string, toDate: string): number {
  const diffMs = toUtcDate(toDate).getTime() - toUtcDate(fromDate).getTime();
  return Math.max(1, Math.round(diffMs / 86_400_000) + 1);
}

/**
 * Menentukan klasifikasi perlakuan biaya secara konsisten dengan backend
 * `expense_categories.report_treatment` (dan inferensi aman untuk mode mock).
 */
export function resolveExpenseTreatment(
  exp: SuperadminExpense,
): ExpenseReportTreatment {
  if (exp.reportTreatment) return exp.reportTreatment;
  const cat = exp.category.toLowerCase();
  if (cat.includes("bahan") || cat.includes("kemasan") || cat.includes("box")) {
    return "COGS_PURCHASE";
  }
  if (cat.includes("prive") || cat.includes("kas kecil") || cat.includes("owner")) {
    return "OWNER_DRAW_OR_PETTY_CASH";
  }
  return "OPERATING_EXPENSE";
}

function resolveIncomeClass(inc: SuperadminIncome): IncomeClass {
  if (inc.incomeClass) return inc.incomeClass;
  const label = `${inc.referenceLabel} ${inc.itemsSummary}`.toLowerCase();
  if (label.includes("modal") || label.includes("capital")) {
    return "CAPITAL";
  }
  return "OTHER_REVENUE";
}

function nowWibDisplay(): string {
  const now = new Date();
  const datePart = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(now);
  const timePart = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(now)
    .replace(".", ":");
  return `${datePart}, ${timePart} WIB`;
}

function mapChannelCode(
  channelKind?: string | null,
  channelName?: string | null,
): SalesChannel {
  const kind = (channelKind ?? "").toUpperCase();
  const name = (channelName ?? "").toUpperCase();
  if (kind === "EVENT" || name.includes("EVENT") || name.includes("POS")) {
    return "EVENT";
  }
  if (
    kind === "CONSIGNMENT" ||
    name.includes("TRANSMART") ||
    name.includes("CONSIGN")
  ) {
    return "TRANSMART";
  }
  if (name.includes("GOFOOD") || name.includes("GOJEK")) return "GOFOOD";
  if (name.includes("GRAB")) return "GRABFOOD";
  if (name.includes("SHOPEE")) return "SHOPEEFOOD";
  return "WHATSAPP";
}

/**
 * Mengambil seluruh baris pemasukan & pengeluaran untuk rentang tanggal tertentu.
 * Pada mode `api`, memuat seluruh halaman dari backend agar laporan bulanan/tahunan lengkap
 * (tidak terpotong limit tampilan 100 baris). Pada mode `mock` atau jika gagal, memakai store lokal.
 */
export async function fetchFinanceRecordsForPeriod(
  fromDate: string,
  toDate: string,
  fallbackIncomes: SuperadminIncome[],
  fallbackExpenses: SuperadminExpense[],
): Promise<{
  incomes: SuperadminIncome[];
  expenses: SuperadminExpense[];
  serverFinancialSummary?: ServerFinancialSummaryResponse | null;
  serverSalesBreakdown?: ServerSalesBreakdownResponse | null;
  serverProductSales?: ServerProductSalesResponse | null;
}> {
  if (env.dataSource !== "api") {
    return {
      incomes: fallbackIncomes.filter(
        (i) => i.dateKey >= fromDate && i.dateKey <= toDate,
      ),
      expenses: fallbackExpenses.filter(
        (e) => e.dateKey >= fromDate && e.dateKey <= toDate,
      ),
      serverFinancialSummary: null,
      serverSalesBreakdown: null,
      serverProductSales: null,
    };
  }

  try {
    function fetchAllPages<T>(
      path: string,
      listKey: string,
      extraParams: Record<string, unknown>,
    ): Promise<T[]> {
      return fetchAllPaginatedItems<T>(
        path,
        (payload) => payload[listKey] as T[] | undefined,
        {
          from_date: fromDate,
          to_date: toDate,
          ...extraParams,
        },
        { allowNotFoundOrForbidden: false },
      );
    }

    const [
      rawSales,
      rawNonSaleIncomes,
      rawExpenses,
      serverFinancialSummary,
      serverSalesBreakdown,
      serverProductSales,
    ] = await Promise.all([
      fetchAllPages<{
        id: string;
        version: number;
        transaction_date: string;
        transaction_at?: string | null;
        timing_basis?: "EXACT" | "DATE_ONLY";
        channel_code?: string | null;
        channel_kind?: string | null;
        channel_name?: string | null;
        event_name?: string | null;
        period_id?: string | null;
        branch_id?: string | null;
        branch_name?: string | null;
        customer_name?: string | null;
        total_amount: string | number;
        total_hpp?: string | number;
        payment_method: PaymentMethod;
        created_by_username?: string | null;
        recorded_by_name?: string | null;
        recorded_by_username?: string | null;
        status: "POSTED" | "VOID";
        void_reason?: string | null;
        items?: Array<{ product_name?: string; quantity: number }>;
      }>("/sales", "sales", { include_items: true }),
      fetchAllPages<{
        id: string;
        version: number;
        transaction_date: string;
        category_name?: string | null;
        income_class?: IncomeClass | null;
        description?: string | null;
        amount: string | number;
        payment_method: PaymentMethod;
        created_by_username?: string | null;
        recorded_by_name?: string | null;
        status: "POSTED" | "VOID";
        void_reason?: string | null;
        created_at?: string;
      }>("/incomes", "incomes", {}),
      fetchAllPages<{
        id: string;
        version: number;
        transaction_date: string;
        category_name?: string | null;
        category_report_treatment?:
          | "OPERATING_EXPENSE"
          | "COGS_PURCHASE"
          | "OWNER_DRAW_OR_PETTY_CASH"
          | null;
        payment_method?: PaymentMethod;
        amount: string | number;
        period_id?: string | null;
        event_name?: string | null;
        branch_id?: string | null;
        branch_name?: string | null;
        description?: string | null;
        created_by_username?: string | null;
        recorded_by_name?: string | null;
        status: "POSTED" | "VOID";
        void_reason?: string | null;
        created_at?: string;
      }>("/expenses", "expenses", {}),
      fetchServerFinancialSummary(fromDate, toDate).catch(() => null),
      fetchServerSalesBreakdown(fromDate, toDate).catch(() => null),
      fetchServerProductSales(fromDate, toDate).catch(() => null),
    ]);

    const mappedSales: SuperadminIncome[] = rawSales.map((s) => {
      const qty = (s.items ?? []).reduce((sum, item) => sum + item.quantity, 0) || 1;
      const summary =
        (s.items ?? [])
          .map((item) => `${item.product_name ?? "Produk"} (${item.quantity}x)`)
          .join(", ") || "Penjualan produk";
      const ref =
        s.event_name ||
        s.branch_name ||
        s.customer_name ||
        s.channel_name ||
        "Penjualan";
      return {
        id: s.id,
        version: s.version,
        dateKey: s.transaction_date,
        recordedAt: s.transaction_at ?? `${s.transaction_date}T00:00:00+07:00`,
        timingBasis: s.timing_basis ?? (s.transaction_at ? "EXACT" : "DATE_ONLY"),
        kind: "SALE",
        channel: mapChannelCode(s.channel_kind ?? s.channel_code, s.channel_name),
        branchId: s.branch_id ?? null,
        branchName: s.branch_name ?? null,
        periodId: s.period_id ?? null,
        eventName: s.event_name ?? null,
        referenceLabel: ref,
        itemsSummary: summary,
        quantity: qty,
        totalAmount: Number(s.total_amount ?? 0),
        estimatedHppTotal: Number(s.total_hpp ?? 0),
        paymentMethod: s.payment_method,
        recordedBy:
          s.recorded_by_name ??
          s.created_by_username ??
          s.recorded_by_username ??
          "Sistem",
        status: s.status,
        voidReason: s.void_reason ?? null,
      };
    });

    const mappedNonSales: SuperadminIncome[] = rawNonSaleIncomes.map((inc) => ({
      id: inc.id,
      version: inc.version,
      dateKey: inc.transaction_date,
      recordedAt: inc.created_at ?? `${inc.transaction_date}T00:00:00+07:00`,
      kind: "NON_SALE",
      incomeClass: inc.income_class ?? "OTHER_REVENUE",
      channel: "WHATSAPP",
      referenceLabel: inc.category_name ?? "Pemasukan Non-Penjualan",
      itemsSummary: inc.description ?? "Pemasukan tambahan",
      quantity: 1,
      totalAmount: Number(inc.amount ?? 0),
      estimatedHppTotal: 0,
      paymentMethod: inc.payment_method,
      recordedBy: inc.recorded_by_name ?? inc.created_by_username ?? "Owner",
      status: inc.status,
      voidReason: inc.void_reason ?? null,
    }));

    const mappedExpenses: SuperadminExpense[] = rawExpenses.map((exp) => ({
      id: exp.id,
      version: exp.version,
      dateKey: exp.transaction_date,
      recordedAt: exp.created_at ?? `${exp.transaction_date}T00:00:00+07:00`,
      category: exp.category_name ?? "Operasional",
      reportTreatment: exp.category_report_treatment ?? "UNCLASSIFIED",
      paymentMethod: exp.payment_method ?? "TRANSFER",
      amount: Number(exp.amount ?? 0),
      periodId: exp.period_id ?? null,
      eventName: exp.event_name ?? null,
      branchId: exp.branch_id ?? null,
      branchName: exp.branch_name ?? null,
      notes: exp.description ?? "",
      recordedBy: exp.recorded_by_name ?? exp.created_by_username ?? "Owner",
      status: exp.status,
      voidReason: exp.void_reason ?? null,
    }));

    return {
      incomes: [...mappedSales, ...mappedNonSales],
      expenses: mappedExpenses,
      serverFinancialSummary,
      serverSalesBreakdown,
      serverProductSales,
    };
  } catch {
    return {
      incomes: fallbackIncomes.filter(
        (i) => i.dateKey >= fromDate && i.dateKey <= toDate,
      ),
      expenses: fallbackExpenses.filter(
        (e) => e.dateKey >= fromDate && e.dateKey <= toDate,
      ),
      serverFinancialSummary: null,
      serverSalesBreakdown: null,
      serverProductSales: null,
    };
  }
}

export function buildFinanceReportData(options: {
  period: ResolvedReportPeriod;
  incomes: SuperadminIncome[];
  expenses: SuperadminExpense[];
  preparedBy: string;
  includeVoided: boolean;
  serverFinancialSummary?: ServerFinancialSummaryResponse | null;
  serverSalesBreakdown?: ServerSalesBreakdownResponse | null;
  serverProductSales?: ServerProductSalesResponse | null;
}): FinanceReportData {
  const { period, preparedBy, includeVoided } = options;

  const periodIncomes = options.incomes
    .filter((i) => i.dateKey >= period.fromDate && i.dateKey <= period.toDate)
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));

  const periodExpenses = options.expenses
    .filter((e) => e.dateKey >= period.fromDate && e.dateKey <= period.toDate)
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));

  const postedIncomes = periodIncomes.filter((i) => i.status === "POSTED");
  const voidIncomes = periodIncomes.filter((i) => i.status === "VOID");
  const postedExpenses = periodExpenses.filter((e) => e.status === "POSTED");
  const voidExpenses = periodExpenses.filter((e) => e.status === "VOID");

  let salesRevenue = 0;
  let otherRevenue = 0;
  let capitalInflow = 0;
  let estimatedHpp = 0;
  let activeSalesCount = 0;
  let activeNonSaleCount = 0;
  let totalItemsSold = 0;

  for (const inc of postedIncomes) {
    if (inc.kind === "SALE") {
      salesRevenue += inc.totalAmount;
      estimatedHpp += inc.estimatedHppTotal;
      activeSalesCount += 1;
      totalItemsSold += inc.quantity;
    } else {
      const cls = resolveIncomeClass(inc);
      if (cls === "CAPITAL") {
        capitalInflow += inc.totalAmount;
      } else {
        otherRevenue += inc.totalAmount;
      }
      activeNonSaleCount += 1;
    }
  }

  let operatingExpense = 0;
  let cogsPurchaseExpense = 0;
  let ownerDrawExpense = 0;
  let unclassifiedExpense = 0;

  for (const exp of postedExpenses) {
    const treatment = resolveExpenseTreatment(exp);
    if (treatment === "OPERATING_EXPENSE") operatingExpense += exp.amount;
    else if (treatment === "COGS_PURCHASE") cogsPurchaseExpense += exp.amount;
    else if (treatment === "OWNER_DRAW_OR_PETTY_CASH")
      ownerDrawExpense += exp.amount;
    else unclassifiedExpense += exp.amount;
  }

  const nonSaleRevenue = otherRevenue + capitalInflow;
  const operatingRevenue = salesRevenue + otherRevenue;
  const totalIncome = salesRevenue + nonSaleRevenue;
  const grossProfit = salesRevenue - estimatedHpp;
  const grossMarginPct = salesRevenue > 0 ? (grossProfit / salesRevenue) * 100 : 0;
  const totalExpense =
    operatingExpense +
    cogsPurchaseExpense +
    ownerDrawExpense +
    unclassifiedExpense;
  const operatingProfit = grossProfit + otherRevenue - operatingExpense;
  const operatingMarginPct =
    operatingRevenue > 0 ? (operatingProfit / operatingRevenue) * 100 : 0;
  const cogsRatioPct =
    salesRevenue > 0 ? (estimatedHpp / salesRevenue) * 100 : 0;
  const opexRatioPct =
    operatingRevenue > 0 ? (operatingExpense / operatingRevenue) * 100 : 0;
  const averageOrderValue =
    activeSalesCount > 0 ? salesRevenue / activeSalesCount : 0;
  const operatingCashflow =
    salesRevenue +
    otherRevenue -
    cogsPurchaseExpense -
    operatingExpense -
    unclassifiedExpense;
  const financingCashflow = capitalInflow - ownerDrawExpense;
  const netCashflow = operatingCashflow + financingCashflow;

  const summary: FinanceReportSummary = {
    salesRevenue,
    otherRevenue,
    capitalInflow,
    nonSaleRevenue,
    operatingRevenue,
    totalIncome,
    estimatedHpp,
    grossProfit,
    grossMarginPct,
    operatingExpense,
    cogsPurchaseExpense,
    ownerDrawExpense,
    unclassifiedExpense,
    totalExpense,
    operatingProfit,
    operatingMarginPct,
    cogsRatioPct,
    opexRatioPct,
    averageOrderValue,
    operatingCashflow,
    financingCashflow,
    netCashflow,
    activeSalesCount,
    activeNonSaleCount,
    totalItemsSold,
    activeExpenseCount: postedExpenses.length,
    voidIncomeCount: voidIncomes.length,
    voidIncomeAmount: voidIncomes.reduce((s, i) => s + i.totalAmount, 0),
    voidExpenseCount: voidExpenses.length,
    voidExpenseAmount: voidExpenses.reduce((s, e) => s + e.amount, 0),
  };

  // 1. Breakdown per Kanal Penjualan
  const channelAcc = new Map<
    SalesChannel,
    { txCount: number; totalQty: number; revenue: number; hpp: number }
  >();
  for (const inc of postedIncomes) {
    const cur = channelAcc.get(inc.channel) ?? {
      txCount: 0,
      totalQty: 0,
      revenue: 0,
      hpp: 0,
    };
    cur.txCount += 1;
    cur.totalQty += inc.quantity;
    cur.revenue += inc.totalAmount;
    cur.hpp += inc.estimatedHppTotal;
    channelAcc.set(inc.channel, cur);
  }

  const byChannel: ChannelBreakdownRow[] = [...channelAcc.entries()]
    .map(([channel, v]) => {
      const gp = v.revenue - v.hpp;
      return {
        channel,
        label: REPORT_CHANNEL_LABELS[channel],
        txCount: v.txCount,
        totalQty: v.totalQty,
        revenue: v.revenue,
        hpp: v.hpp,
        grossProfit: gp,
        marginPct: v.revenue > 0 ? (gp / v.revenue) * 100 : 0,
        sharePct: totalIncome > 0 ? (v.revenue / totalIncome) * 100 : 0,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);

  // 2. Breakdown per Metode Pembayaran
  const paymentAcc = new Map<PaymentMethod, { txCount: number; amount: number }>();
  for (const inc of postedIncomes) {
    const cur = paymentAcc.get(inc.paymentMethod) ?? { txCount: 0, amount: 0 };
    cur.txCount += 1;
    cur.amount += inc.totalAmount;
    paymentAcc.set(inc.paymentMethod, cur);
  }
  const byPaymentMethod: PaymentBreakdownRow[] = (
    ["TRANSFER", "QRIS", "TUNAI"] as PaymentMethod[]
  )
    .filter((method) => paymentAcc.has(method))
    .map((method) => {
      const v = paymentAcc.get(method)!;
      return {
        method,
        label: PAYMENT_LABELS[method],
        txCount: v.txCount,
        amount: v.amount,
        sharePct: totalIncome > 0 ? (v.amount / totalIncome) * 100 : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  // 3. Breakdown Pengeluaran per Kategori (disertai klasifikasi akuntansi baku)
  const expCatAcc = new Map<
    string,
    { txCount: number; amount: number; treatment: ExpenseReportTreatment }
  >();
  for (const exp of postedExpenses) {
    const treatment = resolveExpenseTreatment(exp);
    const cur = expCatAcc.get(exp.category) ?? {
      txCount: 0,
      amount: 0,
      treatment,
    };
    cur.txCount += 1;
    cur.amount += exp.amount;
    expCatAcc.set(exp.category, cur);
  }
  const byExpenseCategory: ExpenseCategoryRow[] = [...expCatAcc.entries()]
    .map(([category, v]) => ({
      category,
      treatment: v.treatment,
      treatmentLabel: ACCOUNTING_EXPENSE_TREATMENT_LABELS[v.treatment],
      txCount: v.txCount,
      amount: v.amount,
      sharePct: totalExpense > 0 ? (v.amount / totalExpense) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  // 4. Breakdown Pengeluaran per Cakupan Biaya
  const scopeAcc: Record<
    "GENERAL" | "EVENT" | "CONSIGNMENT",
    { label: string; txCount: number; amount: number }
  > = {
    GENERAL: { label: "Umum (Central Kitchen)", txCount: 0, amount: 0 },
    EVENT: { label: "Event Booth", txCount: 0, amount: 0 },
    CONSIGNMENT: { label: "Cabang Transmart", txCount: 0, amount: 0 },
  };
  for (const exp of postedExpenses) {
    const key = exp.eventName
      ? "EVENT"
      : exp.branchName
        ? "CONSIGNMENT"
        : "GENERAL";
    scopeAcc[key].txCount += 1;
    scopeAcc[key].amount += exp.amount;
  }
  const byExpenseScope: ExpenseScopeRow[] = (
    ["GENERAL", "EVENT", "CONSIGNMENT"] as const
  )
    .filter((k) => scopeAcc[k].txCount > 0)
    .map((k) => ({
      scopeKey: k,
      label: scopeAcc[k].label,
      txCount: scopeAcc[k].txCount,
      amount: scopeAcc[k].amount,
      sharePct: totalExpense > 0 ? (scopeAcc[k].amount / totalExpense) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  // 5. Rekap Periodik (Harian vs Bulanan)
  const totalDays = daysBetweenInclusive(period.fromDate, period.toDate);
  const periodicGranularity: "DAILY" | "MONTHLY" =
    period.type === "YEARLY" || totalDays > 62 ? "MONTHLY" : "DAILY";

  const bucketMap = new Map<
    string,
    {
      label: string;
      income: number;
      operatingRevenue: number;
      hpp: number;
      expense: number;
      operatingExpense: number;
      txCount: number;
    }
  >();

  if (period.type === "YEARLY") {
    const year = period.fromDate.slice(0, 4);
    for (let m = 1; m <= 12; m += 1) {
      const key = `${year}-${pad2(m)}`;
      bucketMap.set(key, {
        label: `${MONTH_NAMES_ID[m - 1]} ${year}`,
        income: 0,
        operatingRevenue: 0,
        hpp: 0,
        expense: 0,
        operatingExpense: 0,
        txCount: 0,
      });
    }
  } else if (period.type === "WEEKLY") {
    for (let offset = 0; offset < 7; offset += 1) {
      const key = addDaysDateKey(period.fromDate, offset);
      bucketMap.set(key, {
        label: formatDateIdShort(key),
        income: 0,
        operatingRevenue: 0,
        hpp: 0,
        expense: 0,
        operatingExpense: 0,
        txCount: 0,
      });
    }
  }

  function ensureBucket(dateKey: string) {
    const key =
      periodicGranularity === "MONTHLY" ? dateKey.slice(0, 7) : dateKey;
    let bucket = bucketMap.get(key);
    if (!bucket) {
      const [y, m] = parseDateParts(dateKey);
      const label =
        periodicGranularity === "MONTHLY"
          ? `${MONTH_NAMES_ID[m - 1] ?? pad2(m)} ${y}`
          : formatDateIdShort(dateKey);
      bucket = {
        label,
        income: 0,
        operatingRevenue: 0,
        hpp: 0,
        expense: 0,
        operatingExpense: 0,
        txCount: 0,
      };
      bucketMap.set(key, bucket);
    }
    return bucket;
  }

  for (const inc of postedIncomes) {
    const bucket = ensureBucket(inc.dateKey);
    bucket.income += inc.totalAmount;
    if (inc.kind === "SALE" || resolveIncomeClass(inc) !== "CAPITAL") {
      bucket.operatingRevenue += inc.totalAmount;
    }
    bucket.hpp += inc.estimatedHppTotal;
    bucket.txCount += 1;
  }
  for (const exp of postedExpenses) {
    const bucket = ensureBucket(exp.dateKey);
    bucket.expense += exp.amount;
    if (resolveExpenseTreatment(exp) === "OPERATING_EXPENSE") {
      bucket.operatingExpense += exp.amount;
    }
    bucket.txCount += 1;
  }

  const periodicSeries: PeriodicRecapRow[] = [...bucketMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, b]) => ({
      key,
      label: b.label,
      income: b.income,
      hpp: b.hpp,
      expense: b.expense,
      netCashflow: b.income - b.expense,
      operatingProfit: b.operatingRevenue - b.hpp - b.operatingExpense,
      txCount: b.txCount,
    }));

  // Rekonsiliasi angka utama dari agregasi server-side (/reports/financial-summary, /sales-breakdown, /product-sales) bila tersedia
  const srvFin = options.serverFinancialSummary ?? null;
  const srvBrk = options.serverSalesBreakdown ?? null;
  const srvProd = options.serverProductSales ?? null;
  const aggregationSource: "SERVER" | "CLIENT" = srvFin ? "SERVER" : "CLIENT";

  if (srvFin) {
    const sSalesRev = Number(
      srvFin.cash_flow.cash_in.sales_revenue ?? salesRevenue,
    );
    const sOtherRev = Number(
      srvFin.cash_flow.cash_in.other_revenue ?? otherRevenue,
    );
    const sCapIn = Number(
      srvFin.cash_flow.cash_in.capital_inflow ?? capitalInflow,
    );
    const sTotalIn = Number(
      srvFin.cash_flow.cash_in.total_cash_in ?? sSalesRev + sOtherRev + sCapIn,
    );
    const sHpp = Number(srvFin.sales_gross_profit.total_hpp ?? estimatedHpp);
    const sGross = Number(
      srvFin.sales_gross_profit.gross_profit ?? sSalesRev - sHpp,
    );
    const sOpExp = Number(
      srvFin.cash_flow.cash_out.operating_expense ?? operatingExpense,
    );
    const sCogsExp = Number(
      srvFin.cash_flow.cash_out.cogs_purchase ?? cogsPurchaseExpense,
    );
    const sDrawExp = Number(
      srvFin.cash_flow.cash_out.owner_draw_or_petty_cash ?? ownerDrawExpense,
    );
    const sUnclassExp = Number(
      srvFin.cash_flow.cash_out.unclassified_expense ?? unclassifiedExpense,
    );
    const sTotalOut = Number(
      srvFin.cash_flow.cash_out.total_cash_out ??
        sOpExp + sCogsExp + sDrawExp + sUnclassExp,
    );
    const sOpProfit = Number(
      srvFin.operating_profit_estimate.estimated_operating_profit ??
        sGross + sOtherRev - sOpExp,
    );
    const sNetCash = Number(
      srvFin.cash_flow.net_cash_flow ?? sTotalIn - sTotalOut,
    );
    const sOpRev = sSalesRev + sOtherRev;

    summary.salesRevenue = sSalesRev;
    summary.otherRevenue = sOtherRev;
    summary.capitalInflow = sCapIn;
    summary.nonSaleRevenue = sOtherRev + sCapIn;
    summary.operatingRevenue = sOpRev;
    summary.totalIncome = sTotalIn;
    summary.estimatedHpp = sHpp;
    summary.grossProfit = sGross;
    summary.grossMarginPct =
      srvFin.sales_gross_profit.gross_margin_pct ??
      (sSalesRev > 0 ? (sGross / sSalesRev) * 100 : 0);
    summary.operatingExpense = sOpExp;
    summary.cogsPurchaseExpense = sCogsExp;
    summary.ownerDrawExpense = sDrawExp;
    summary.unclassifiedExpense = sUnclassExp;
    summary.totalExpense = sTotalOut;
    summary.operatingProfit = sOpProfit;
    summary.operatingMarginPct = sOpRev > 0 ? (sOpProfit / sOpRev) * 100 : 0;
    summary.cogsRatioPct = sSalesRev > 0 ? (sHpp / sSalesRev) * 100 : 0;
    summary.opexRatioPct = sOpRev > 0 ? (sOpExp / sOpRev) * 100 : 0;
    summary.operatingCashflow =
      sSalesRev + sOtherRev - sCogsExp - sOpExp - sUnclassExp;
    summary.financingCashflow = sCapIn - sDrawExp;
    summary.netCashflow = sNetCash;
    summary.activeSalesCount = srvFin.sales_gross_profit.posted_transactions;
    summary.averageOrderValue =
      summary.activeSalesCount > 0 ? sSalesRev / summary.activeSalesCount : 0;
    if (srvProd?.reconciliation) {
      summary.totalItemsSold =
        (srvProd.reconciliation.standalone_units_total ?? 0) +
        (srvProd.snackboxes ?? []).reduce(
          (s, b) => s + (b.packages_sold ?? 0),
          0,
        );
    }
  }

  const resolvedByChannel: ChannelBreakdownRow[] =
    srvBrk && srvBrk.by_channel.length > 0
      ? (() => {
          const totalRev = srvBrk.by_channel.reduce(
            (s, c) => s + Number(c.total_revenue ?? 0),
            0,
          );
          return srvBrk.by_channel
            .map((c) => {
              const rev = Number(c.total_revenue ?? 0);
              const hpp = Number(c.total_hpp ?? 0);
              const gp = Number(c.gross_profit ?? rev - hpp);
              const code = mapChannelCode(c.channel_kind, c.channel_name);
              const clientMatch = byChannel.find((x) => x.channel === code);
              return {
                channel: code,
                label: c.channel_name || REPORT_CHANNEL_LABELS[code],
                txCount: c.posted_transactions,
                totalQty: clientMatch?.totalQty ?? c.posted_transactions,
                revenue: rev,
                hpp,
                grossProfit: gp,
                marginPct:
                  c.gross_margin_pct ?? (rev > 0 ? (gp / rev) * 100 : 0),
                sharePct: totalRev > 0 ? (rev / totalRev) * 100 : 0,
              };
            })
            .sort((a, b) => b.revenue - a.revenue);
        })()
      : byChannel;

  const resolvedByExpenseCategory: ExpenseCategoryRow[] =
    srvFin && srvFin.operating_profit_estimate.expenses_by_category.length > 0
      ? (() => {
          const totalOut = summary.totalExpense;
          return srvFin.operating_profit_estimate.expenses_by_category
            .map((ec) => {
              const amt = Number(ec.total_amount ?? 0);
              const treatment: ExpenseReportTreatment =
                ec.report_treatment ?? "UNCLASSIFIED";
              return {
                category: ec.category_name,
                treatment,
                treatmentLabel: ACCOUNTING_EXPENSE_TREATMENT_LABELS[treatment],
                txCount: ec.posted_transactions,
                amount: amt,
                sharePct: totalOut > 0 ? (amt / totalOut) * 100 : 0,
              };
            })
            .sort((a, b) => b.amount - a.amount);
        })()
      : byExpenseCategory;

  return {
    period,
    preparedBy,
    generatedAtWib: nowWibDisplay(),
    includeVoided,
    periodicGranularity,
    aggregationSource,
    serverWarnings: srvFin?.warnings ?? [],
    summary,
    byChannel: resolvedByChannel,
    byPaymentMethod,
    byExpenseCategory: resolvedByExpenseCategory,
    byExpenseScope,
    periodicSeries,
    incomeRows: includeVoided ? periodIncomes : postedIncomes,
    expenseRows: includeVoided ? periodExpenses : postedExpenses,
  };
}
