"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useAuthSession } from "@/features/auth/components/internal-auth-guard";
import type { AuthRole } from "@/features/auth/types";
import { ApiError, isApiErrorCode } from "@/lib/api-client";
import { SALES_CHANNEL_LABELS } from "@/lib/domain-labels";
import { env } from "@/lib/env";
import { formatRupiah } from "@/lib/format";
import {
  deleteEntityGalleryImage,
  deleteSuperadminEvent,
  deleteSuperadminEventPeriod,
  deleteSuperadminFaq,
  deleteSuperadminProductCategory,
  deleteSuperadminTestimonial,
  fetchEntityGalleryImages,
  fetchProductPriceHistories,
  fetchSnackBoxVersions,
  fetchSuperadminDailyStockHistory,
  fetchSuperadminRemoteBundle,
  patchEntityGalleryImage,
  patchSuperadminConsignmentBranch,
  patchSuperadminConsignmentPartner,
  patchSuperadminEvent,
  patchSuperadminEventAssignment,
  patchSuperadminEventPeriod,
  patchSuperadminExpense,
  patchSuperadminExpenseCategory,
  patchSuperadminFaq,
  patchSuperadminIncome,
  patchSuperadminIncomeCategory,
  patchSuperadminProduct,
  patchSuperadminProductCategory,
  patchSuperadminSale,
  patchSuperadminSalesChannel,
  patchSuperadminSnackBox,
  patchSuperadminTestimonialStatus,
  patchSuperadminUser,
  postCancelDeliveryItem,
  postConfirmDeliveryItemByOwner,
  postEntityGalleryImage,
  postProcessSyncJobs,
  postRescheduleDeliveryItem,
  postRetrySyncJob,
  postReviseDeliveryItem,
  postRevokeEventAssignment,
  postRevokeSuperadminFeedbackLink,
  postSuperadminConsignmentBranch,
  postSuperadminConsignmentPartner,
  postSuperadminCorrectDailyStock,
  postSuperadminEvent,
  postSuperadminEventAssignment,
  postSuperadminEventPeriod,
  postSuperadminExpense,
  postSuperadminExpenseCategory,
  postSuperadminFaq,
  postSuperadminFeedbackLink,
  postSuperadminIncomeCategory,
  postSuperadminManualSale,
  postSuperadminNonSaleIncome,
  postSuperadminProduct,
  postSuperadminProductCategory,
  postSuperadminResetUserPassword,
  postSuperadminSalesChannel,
  postSuperadminSnackBox,
  postSuperadminStockDelivery,
  postSuperadminUser,
  postVoidExpense,
  postVoidSaleOrIncome,
  putSuperadminHeroSlides,
  type NamedRef,
} from "../api";
import {
  EXPENSE_CATEGORIES,
  PRODUCT_CATEGORY_OPTIONS,
  type SuperadminInitialMockData,
} from "../data/mock";
import type {
  ActionFeedback,
  AuditActionType,
  AuditDiffItem,
  AuditModule,
  ConsignmentBranch,
  ConsignmentPartner,
  EntityGalleryImage,
  ExpenseReportTreatment,
  FeedbackStatus,
  IncomeClass,
  IncomeSaleLineItem,
  OwnerProfile,
  PaymentMethod,
  ProductPriceHistoryItem,
  SalesChannel,
  SalesChannelKind,
  SnackBoxVersionRecord,
  SuperadminAuditLog,
  SuperadminDailyStock,
  SuperadminDailyStockHistoryItem,
  SuperadminEvent,
  SuperadminExpense,
  SuperadminExpenseCategory,
  SuperadminFaq,
  SuperadminFeedbackLink,
  SuperadminHeroSlide,
  SuperadminIncome,
  SuperadminIncomeCategory,
  SuperadminProduct,
  SuperadminProductCategory,
  SuperadminSalesChannel,
  SuperadminSnackBox,
  SuperadminSnackItem,
  SuperadminStockDelivery,
  SuperadminTestimonial,
  SuperadminUser,
} from "../types";

export interface CreateHeroSlideInput {
  title: string;
  altText: string;
  imageUrl: string | null;
  isPublished: boolean;
}

export interface CreateProductInput {
  name: string;
  categorySlug: string;
  categoryLabel: string;
  unitPrice: number;
  hpp: number;
  composition: string;
  description: string;
  imageUrl: string | null;
  isAvailable: boolean;
  isBestSeller?: boolean;
  isPublished: boolean;
  canSellIndividually?: boolean;
}

export interface CreateSnackBoxInput {
  name: string;
  pricePerPiece: number;
  packagingCost: number;
  contents: string[];
  description: string;
  imageUrl: string | null;
  isPublished: boolean;
}

export interface CreateSnackItemInput {
  name: string;
  unitCost: number;
  imageUrl: string | null;
  isPublished: boolean;
  canSellIndividually?: boolean;
}

export interface CreateFaqInput {
  question: string;
  answer: string;
  isActive: boolean;
}

export interface CreateIncomeInput {
  dateKey: string;
  /** Jam transaksi WIB opsional (HH:MM). Bila diisi -> timing_basis: "EXACT" */
  transactionTime?: string;
  kind: "SALE" | "NON_SALE";
  categoryId?: string | null;
  channel: SalesChannel;
  branchId?: string | null;
  branchName?: string | null;
  periodId?: string | null;
  eventName?: string | null;
  referenceLabel: string;
  itemsSummary: string;
  lineItems?: IncomeSaleLineItem[];
  quantity: number;
  totalAmount: number;
  estimatedHppTotal: number;
  paymentMethod: PaymentMethod;
}

export interface UpdateIncomeInput {
  dateKey: string;
  paymentMethod: PaymentMethod;
  reason: string;
  // Khusus NON_SALE
  categoryId?: string;
  amount?: number;
  description?: string;
  // Khusus SALE
  customerName?: string | null;
  customerWhatsapp?: string | null;
  branchId?: string | null;
  branchName?: string | null;
}

export interface CreateExpenseInput {
  dateKey: string;
  category: string;
  amount: number;
  paymentMethod?: PaymentMethod;
  periodId?: string | null;
  eventName: string | null;
  branchId?: string | null;
  branchName?: string | null;
  notes: string;
}

export interface UpdateExpenseInput {
  dateKey: string;
  category: string;
  amount: number;
  paymentMethod: PaymentMethod;
  periodId?: string | null;
  eventName: string | null;
  branchId?: string | null;
  branchName?: string | null;
  notes: string;
  reason: string;
}

export interface CreateEventInput {
  name: string;
  description: string;
  imageUrl: string | null;
  isPublished: boolean;
  firstPeriodStartsAt: string;
  firstPeriodEndsAt: string;
  firstPeriodLocation: string;
}

export interface UpdateEventInput {
  name: string;
  description: string;
  imageUrl: string | null;
  isPublished: boolean;
}

export interface AddEventPeriodInput {
  startsAt: string;
  endsAt: string;
  location: string;
}

export interface UpdateEventAssignmentInput {
  startsAt: string;
  endsAt: string;
}

export interface DispatchStockBatchInput {
  eventId: string;
  periodId: string;
  targetDate: string;
  spgName: string;
  dispatchNote: string;
  items: Array<{ productId: string; quantity: number }>;
}

export interface CorrectDailyStockInput {
  initialStock?: number;
  realTimeStock?: number;
  reason: string;
}

export interface CreateUserInput {
  fullName: string;
  username: string;
  email: string;
  phoneNumber: string;
  address: string;
  role: AuthRole;
  temporaryPassword?: string;
}

export interface UpdateUserInput {
  fullName: string;
  email: string;
  phoneNumber: string;
  address: string;
  role: AuthRole;
}

interface SuperadminStoreValue {
  todayKey: string;
  /** Daftar tahun transaksi riil dari backend (`meta.available_years`) atau mock, urut terbaru. */
  availableTransactionYears: number[];
  profile: OwnerProfile;
  heroSlides: SuperadminHeroSlide[];
  productCategories: SuperadminProductCategory[];
  expenseCategories: SuperadminExpenseCategory[];
  incomeCategories: SuperadminIncomeCategory[];
  salesChannelRecords: SuperadminSalesChannel[];
  consignmentPartners: ConsignmentPartner[];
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
  dailyStocks: SuperadminDailyStock[];
  stockDeliveries: SuperadminStockDelivery[];
  users: SuperadminUser[];
  auditLogs: SuperadminAuditLog[];
  pendingStockReviewCount: number;
  pendingTestimonialCount: number;
  isLoading: boolean;
  loadError: string | null;
  refreshData: () => Promise<void>;
  // Hero Slides
  createHeroSlide: (input: CreateHeroSlideInput) => Promise<ActionFeedback>;
  updateHeroSlide: (
    id: string,
    input: CreateHeroSlideInput,
  ) => Promise<ActionFeedback>;
  toggleHeroSlideVisibility: (id: string) => Promise<ActionFeedback>;
  moveHeroSlide: (
    id: string,
    direction: "up" | "down",
  ) => Promise<ActionFeedback>;
  deleteHeroSlide: (id: string) => Promise<ActionFeedback>;
  // Products
  createProduct: (input: CreateProductInput) => Promise<ActionFeedback>;
  updateProduct: (
    id: string,
    input: CreateProductInput,
  ) => Promise<ActionFeedback>;
  toggleProductVisibility: (id: string) => Promise<ActionFeedback>;
  deleteProduct: (id: string) => Promise<ActionFeedback>;
  // Snack Box & Items
  createSnackBox: (input: CreateSnackBoxInput) => Promise<ActionFeedback>;
  updateSnackBox: (
    id: string,
    input: CreateSnackBoxInput,
  ) => Promise<ActionFeedback>;
  toggleSnackBoxVisibility: (id: string) => Promise<ActionFeedback>;
  deleteSnackBox: (id: string) => Promise<ActionFeedback>;
  createSnackItem: (input: CreateSnackItemInput) => Promise<ActionFeedback>;
  updateSnackItem: (
    id: string,
    input: CreateSnackItemInput,
  ) => Promise<ActionFeedback>;
  toggleSnackItemVisibility: (id: string) => Promise<ActionFeedback>;
  // Testimonials & QR Feedback Links
  createFeedbackLink: (periodId: string) => Promise<ActionFeedback>;
  revokeFeedbackLink: (
    id: string,
    reason: string,
  ) => Promise<ActionFeedback>;
  setTestimonialStatus: (
    id: string,
    status: FeedbackStatus,
  ) => Promise<ActionFeedback>;
  deleteTestimonial: (id: string) => Promise<ActionFeedback>;
  // FAQs & AI Sync Jobs
  createFaq: (input: CreateFaqInput) => Promise<ActionFeedback>;
  updateFaq: (id: string, input: CreateFaqInput) => Promise<ActionFeedback>;
  toggleFaqActive: (id: string) => Promise<ActionFeedback>;
  deleteFaq: (id: string) => Promise<ActionFeedback>;
  retryFaqSyncJob: (faqId: string, jobId?: string) => Promise<ActionFeedback>;
  processPendingSyncJobs: () => Promise<ActionFeedback>;
  // Finance
  createIncome: (input: CreateIncomeInput) => Promise<ActionFeedback>;
  updateIncome: (
    id: string,
    input: UpdateIncomeInput,
    targetRecord?: SuperadminIncome,
  ) => Promise<ActionFeedback>;
  voidIncome: (
    id: string,
    reason: string,
    targetRecord?: SuperadminIncome,
  ) => Promise<ActionFeedback>;
  createExpense: (input: CreateExpenseInput) => Promise<ActionFeedback>;
  updateExpense: (
    id: string,
    input: UpdateExpenseInput,
    targetRecord?: SuperadminExpense,
  ) => Promise<ActionFeedback>;
  voidExpense: (
    id: string,
    reason: string,
    targetRecord?: SuperadminExpense,
  ) => Promise<ActionFeedback>;
  // Events & SPG
  createEvent: (input: CreateEventInput) => Promise<ActionFeedback>;
  updateEvent: (id: string, input: UpdateEventInput) => Promise<ActionFeedback>;
  toggleEventVisibility: (id: string) => Promise<ActionFeedback>;
  addEventPeriod: (
    eventId: string,
    input: AddEventPeriodInput,
  ) => Promise<ActionFeedback>;
  updateEventPeriod: (
    eventId: string,
    periodId: string,
    input: AddEventPeriodInput,
  ) => Promise<ActionFeedback>;
  deleteEvent: (eventId: string, reason: string) => Promise<ActionFeedback>;
  deleteEventPeriod: (
    eventId: string,
    periodId: string,
    reason: string,
  ) => Promise<ActionFeedback>;
  assignSpgToPeriod: (
    eventId: string,
    periodId: string,
    userId: string,
    range?: UpdateEventAssignmentInput,
  ) => Promise<ActionFeedback>;
  updateSpgAssignment: (
    eventId: string,
    periodId: string,
    assignmentId: string,
    input: UpdateEventAssignmentInput,
  ) => Promise<ActionFeedback>;
  removeSpgAssignment: (
    eventId: string,
    periodId: string,
    assignmentId: string,
  ) => Promise<ActionFeedback>;
  // Stock & Daily Stocks
  dispatchStockBatch: (
    input: DispatchStockBatchInput,
  ) => Promise<ActionFeedback>;
  confirmDeliveryByOwner: (
    deliveryId: string,
    reason: string,
  ) => Promise<ActionFeedback>;
  rescheduleDeliveryItem: (
    deliveryId: string,
    targetDate: string,
    reason: string,
  ) => Promise<ActionFeedback>;
  reviseDiscrepancyDelivery: (
    deliveryId: string,
    revisedQty: number,
    note: string,
  ) => Promise<ActionFeedback>;
  resolveDiscrepancyDelivery: (
    deliveryId: string,
    acceptedQty: number,
    note: string,
  ) => Promise<ActionFeedback>;
  cancelPendingDelivery: (
    deliveryId: string,
    reason: string,
  ) => Promise<ActionFeedback>;
  correctDailyStock: (
    dailyStockId: string,
    input: CorrectDailyStockInput,
  ) => Promise<ActionFeedback>;
  loadDailyStockHistory: (
    dailyStockId: string,
  ) => Promise<SuperadminDailyStockHistoryItem[]>;
  // Master Referensi
  createProductCategory: (name: string) => Promise<ActionFeedback>;
  updateProductCategory: (
    id: string,
    input: { name?: string; isActive?: boolean },
  ) => Promise<ActionFeedback>;
  deleteProductCategory: (id: string) => Promise<ActionFeedback>;
  createExpenseCategory: (input: {
    name: string;
    reportTreatment: ExpenseReportTreatment;
  }) => Promise<ActionFeedback>;
  updateExpenseCategory: (
    id: string,
    input: {
      name?: string;
      reportTreatment?: ExpenseReportTreatment;
      isActive?: boolean;
    },
  ) => Promise<ActionFeedback>;
  createIncomeCategory: (input: {
    name: string;
    incomeClass: IncomeClass;
  }) => Promise<ActionFeedback>;
  updateIncomeCategory: (
    id: string,
    input: { name?: string; incomeClass?: IncomeClass; isActive?: boolean },
  ) => Promise<ActionFeedback>;
  createConsignmentPartner: (name: string) => Promise<ActionFeedback>;
  updateConsignmentPartner: (
    id: string,
    input: { name?: string; isActive?: boolean },
  ) => Promise<ActionFeedback>;
  createConsignmentBranch: (input: {
    partnerId: string;
    name: string;
    city?: string;
    address?: string;
    branchCode?: string;
  }) => Promise<ActionFeedback>;
  updateConsignmentBranch: (
    id: string,
    input: {
      partnerId?: string;
      name?: string;
      city?: string;
      address?: string;
      branchCode?: string;
      isActive?: boolean;
    },
  ) => Promise<ActionFeedback>;
  createSalesChannel: (input: {
    name: string;
    channelKind: SalesChannelKind;
  }) => Promise<ActionFeedback>;
  updateSalesChannel: (
    id: string,
    input: {
      name?: string;
      channelKind?: SalesChannelKind;
      isActive?: boolean;
    },
  ) => Promise<ActionFeedback>;
  // Multi-Foto Galeri & Riwayat Harga / Versi
  loadEntityGallery: (
    entity: "products" | "snackboxes",
    entityId: string,
  ) => Promise<EntityGalleryImage[]>;
  uploadEntityGalleryPhoto: (
    entity: "products" | "snackboxes",
    entityId: string,
    file: File | Blob,
    dataUrlPreview: string,
    isPrimary: boolean,
  ) => Promise<ActionFeedback>;
  updateEntityGalleryPhoto: (
    entity: "products" | "snackboxes",
    entityId: string,
    imageId: string,
    patch: { isPrimary?: boolean; position?: number },
  ) => Promise<ActionFeedback>;
  removeEntityGalleryPhoto: (
    entity: "products" | "snackboxes",
    entityId: string,
    imageId: string,
  ) => Promise<ActionFeedback>;
  loadProductPriceHistories: (
    productId: string,
  ) => Promise<ProductPriceHistoryItem[]>;
  loadSnackBoxVersions: (snackBoxId: string) => Promise<SnackBoxVersionRecord[]>;
  // Users
  createUser: (input: CreateUserInput) => Promise<ActionFeedback>;
  updateUser: (id: string, input: UpdateUserInput) => Promise<ActionFeedback>;
  toggleUserActive: (id: string) => Promise<ActionFeedback>;
  resetUserPassword: (id: string) => Promise<ActionFeedback>;
}

const SuperadminStoreContext = createContext<SuperadminStoreValue | null>(null);

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

function nowWibIso(): string {
  const now = new Date();
  const datePart = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const timePart = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(now);
  return `${datePart}T${timePart}+07:00`;
}

/**
 * Menggeser tanggal YYYY-MM-DD maju 1 hari untuk batas atas eksklusif [starts_at, ends_at)
 * sesuai konvensi half-open WIB backend pada event_periods & event_assignments.
 */
function nextDayIso(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map((v) => Number.parseInt(v, 10));
  if (!y || !m || !d) return dateKey;
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return next.toISOString().slice(0, 10);
}

const FEEDBACK_STATUS_LABEL: Record<FeedbackStatus, string> = {
  PENDING: "Perlu Ditinjau",
  PUBLISHED: "Ditampilkan",
  HIDDEN: "Disembunyikan",
};

const CHANNEL_LABEL = SALES_CHANNEL_LABELS;

export function SuperadminStoreProvider({
  initialData,
  children,
}: {
  initialData: SuperadminInitialMockData;
  children: ReactNode;
}) {
  const authUser = useAuthSession();
  const isApiMode = env.dataSource === "api";

  const [heroSlides, setHeroSlides] = useState<SuperadminHeroSlide[]>(() =>
    isApiMode ? [] : initialData.heroSlides,
  );
  const [heroSettingVersion, setHeroSettingVersion] = useState<
    number | undefined
  >(undefined);
  const [productCategories, setProductCategories] = useState<
    SuperadminProductCategory[]
  >(() =>
    isApiMode
      ? []
      : PRODUCT_CATEGORY_OPTIONS.map((c) => ({
          id: c.slug,
          version: 1,
          name: c.label,
          isActive: true,
        })),
  );
  const [salesChannels, setSalesChannels] = useState<NamedRef[]>([]);
  const [consignmentPartners, setConsignmentPartners] = useState<
    ConsignmentPartner[]
  >(() =>
    isApiMode
      ? []
      : [{ id: "partner-transmart", version: 1, name: "Transmart", isActive: true }],
  );
  const [incomeCategories, setIncomeCategories] = useState<
    SuperadminIncomeCategory[]
  >(() =>
    isApiMode
      ? []
      : [
          {
            id: "inc-cat-other",
            version: 1,
            name: "Pendapatan Lain-Lain",
            incomeClass: "OTHER_REVENUE",
            isActive: true,
          },
          {
            id: "inc-cat-capital",
            version: 1,
            name: "Setoran Modal Owner",
            incomeClass: "CAPITAL",
            isActive: true,
          },
        ],
  );
  const [expenseCategories, setExpenseCategories] = useState<
    SuperadminExpenseCategory[]
  >(() =>
    isApiMode
      ? []
      : EXPENSE_CATEGORIES.map((name, idx) => ({
          id: `exp-cat-${idx + 1}`,
          version: 1,
          name,
          reportTreatment:
            name.toLowerCase().includes("bahan") ||
            name.toLowerCase().includes("kemasan")
              ? "COGS_PURCHASE"
              : "OPERATING_EXPENSE",
          isActive: true,
        })),
  );
  const [products, setProducts] = useState<SuperadminProduct[]>(() =>
    isApiMode ? [] : initialData.products,
  );
  const [snackBoxes, setSnackBoxes] = useState<SuperadminSnackBox[]>(() =>
    isApiMode ? [] : initialData.snackBoxes,
  );
  const [snackItems, setSnackItems] = useState<SuperadminSnackItem[]>(() =>
    isApiMode ? [] : initialData.snackItems,
  );
  const [testimonials, setTestimonials] = useState<SuperadminTestimonial[]>(() =>
    isApiMode ? [] : initialData.testimonials,
  );
  const [feedbackLinks, setFeedbackLinks] = useState<SuperadminFeedbackLink[]>(
    () => (isApiMode ? [] : initialData.feedbackLinks),
  );
  const [faqs, setFaqs] = useState<SuperadminFaq[]>(() =>
    isApiMode ? [] : initialData.faqs,
  );
  const [incomes, setIncomes] = useState<SuperadminIncome[]>(() =>
    isApiMode ? [] : initialData.incomes,
  );
  const [expenses, setExpenses] = useState<SuperadminExpense[]>(() =>
    isApiMode ? [] : initialData.expenses,
  );
  const [events, setEvents] = useState<SuperadminEvent[]>(() =>
    isApiMode ? [] : initialData.events,
  );
  const [salesChannelRecords, setSalesChannelRecords] = useState<
    SuperadminSalesChannel[]
  >(() =>
    isApiMode
      ? []
      : [
          {
            id: "ch-event",
            version: 1,
            name: "Event Booth",
            channelKind: "EVENT",
            isActive: true,
          },
          {
            id: "ch-transmart",
            version: 1,
            name: "Transmart",
            channelKind: "CONSIGNMENT",
            isActive: true,
          },
          {
            id: "ch-whatsapp",
            version: 1,
            name: "WhatsApp / B2B",
            channelKind: "DIRECT",
            isActive: true,
          },
          {
            id: "ch-gofood",
            version: 1,
            name: "GoFood",
            channelKind: "ONLINE",
            isActive: true,
          },
          {
            id: "ch-grabfood",
            version: 1,
            name: "GrabFood",
            channelKind: "ONLINE",
            isActive: true,
          },
          {
            id: "ch-shopeefood",
            version: 1,
            name: "ShopeeFood",
            channelKind: "ONLINE",
            isActive: true,
          },
        ],
  );
  const [mockGalleries, setMockGalleries] = useState<
    Record<string, EntityGalleryImage[]>
  >((): Record<string, EntityGalleryImage[]> =>
    isApiMode
      ? {}
      : {
          "products:10000000-0000-4000-8000-000000000001": [
            {
              id: "img-p1-1",
              url: "/images/products/double-choco.webp",
              position: 0,
              isPrimary: true,
            },
            {
              id: "img-p1-2",
              url: "/images/best/double-choco.webp",
              position: 1,
              isPrimary: false,
            },
            {
              id: "img-p1-3",
              url: "/images/hero/double-choco.webp",
              position: 2,
              isPrimary: false,
            },
          ],
          "products:10000000-0000-4000-8000-000000000002": [
            {
              id: "img-p2-1",
              url: "/images/products/original-salt-bread.webp",
              position: 0,
              isPrimary: true,
            },
            {
              id: "img-p2-2",
              url: "/images/products/garlic-bread.webp",
              position: 1,
              isPrimary: false,
            },
            {
              id: "img-p2-3",
              url: "/images/hero/garlic-cheese.webp",
              position: 2,
              isPrimary: false,
            },
          ],
          "products:10000000-0000-4000-8000-000000000005": [
            {
              id: "img-p5-1",
              url: "/images/products/choco-banana.webp",
              position: 0,
              isPrimary: true,
            },
            {
              id: "img-p5-2",
              url: "/images/best/choco-banana.webp",
              position: 1,
              isPrimary: false,
            },
          ],
          "snackboxes:20000000-0000-4000-8000-000000000001": [
            {
              id: "img-sb1-1",
              url: "/images/products/roti-coklat.webp",
              position: 0,
              isPrimary: true,
            },
            {
              id: "img-sb1-2",
              url: "/images/products/whole-chocochips.webp",
              position: 1,
              isPrimary: false,
            },
            {
              id: "img-sb1-3",
              url: "/images/products/roti-abon.webp",
              position: 2,
              isPrimary: false,
            },
          ],
          "snackboxes:20000000-0000-4000-8000-000000000002": [
            {
              id: "img-sb2-1",
              url: "/images/products/smoke-beef-personal.webp",
              position: 0,
              isPrimary: true,
            },
            {
              id: "img-sb2-2",
              url: "/images/products/roti-sosis.webp",
              position: 1,
              isPrimary: false,
            },
          ],
        },
  );
  const [consignmentBranches, setConsignmentBranches] = useState<
    ConsignmentBranch[]
  >(() => (isApiMode ? [] : initialData.consignmentBranches));
  const [dailyStocks, setDailyStocks] = useState<SuperadminDailyStock[]>(() => {
    if (isApiMode) return [];
    const byKey = new Map<string, SuperadminDailyStock>();
    for (const del of initialData.stockDeliveries) {
      if (del.status === "CANCELLED") continue;
      const key = `${del.periodId}|${del.targetDate}|${del.productId}`;
      const existing = byKey.get(key);
      const addInitial = del.dispatchedQty;
      const addReceived = del.status === "RECEIVED" ? del.dispatchedQty : 0;
      const addInTransit = del.status === "IN_TRANSIT" ? del.dispatchedQty : 0;
      const addNeedsReview = del.status === "NEEDS_REVIEW" ? del.dispatchedQty : 0;
      const mockSold = del.status === "RECEIVED" ? Math.floor(del.dispatchedQty * 0.65) : 0;
      if (existing) {
        existing.initialStock += addInitial;
        existing.receivedStock += addReceived;
        existing.inTransitQty += addInTransit;
        existing.needsReviewQty += addNeedsReview;
        existing.soldQty += mockSold;
        existing.realTimeStock = Math.max(0, existing.receivedStock - existing.soldQty);
        existing.sellThroughPct =
          existing.receivedStock > 0
            ? Math.round((existing.soldQty / existing.receivedStock) * 1000) / 10
            : null;
      } else {
        const prod = initialData.products.find((p) => p.id === del.productId);
        const realTime = Math.max(0, addReceived - mockSold);
        byKey.set(key, {
          id: `ds-${del.id}`,
          version: 1,
          eventId: del.eventId,
          eventName: del.eventName,
          periodId: del.periodId,
          periodLocation: del.periodLabel,
          stockDate: del.targetDate,
          productId: del.productId,
          productName: del.productName,
          categoryName: prod?.categoryLabel ?? "Produk",
          initialStock: addInitial,
          realTimeStock: realTime,
          receivedStock: addReceived,
          inTransitQty: addInTransit,
          needsReviewQty: addNeedsReview,
          soldQty: mockSold,
          manualAdjustment: 0,
          sellThroughPct:
            addReceived > 0
              ? Math.round((mockSold / addReceived) * 1000) / 10
              : null,
        });
      }
    }
    return [...byKey.values()].sort((a, b) =>
      b.stockDate.localeCompare(a.stockDate),
    );
  });
  const [stockDeliveries, setStockDeliveries] = useState<
    SuperadminStockDelivery[]
  >(() => (isApiMode ? [] : initialData.stockDeliveries));
  const [users, setUsers] = useState<SuperadminUser[]>(() =>
    isApiMode ? [] : initialData.users,
  );
  const [auditLogs, setAuditLogs] = useState<SuperadminAuditLog[]>(() =>
    isApiMode ? [] : initialData.auditLogs,
  );
  const [remoteAvailableYears, setRemoteAvailableYears] = useState<number[]>(
    [],
  );
  const [isLoading, setIsLoading] = useState<boolean>(isApiMode);
  const [loadError, setLoadError] = useState<string | null>(null);

  const profile = useMemo<OwnerProfile>(
    () =>
      authUser
        ? {
            id: authUser.id,
            fullName: authUser.fullName,
            username: authUser.username,
            email: authUser.email,
            phoneNumber:
              authUser.phoneNumber ??
              (isApiMode ? "" : initialData.profile.phoneNumber),
            address:
              authUser.address ?? (isApiMode ? "" : initialData.profile.address),
            role: "SUPERADMIN",
          }
        : initialData.profile,
    [authUser, isApiMode, initialData.profile],
  );

  const applyRemoteBundle = useCallback(
    (bundle: Awaited<ReturnType<typeof fetchSuperadminRemoteBundle>>) => {
      setLoadError(null);
      setHeroSlides(bundle.heroSlides);
      setHeroSettingVersion(bundle.heroSettingVersion);
      setProductCategories(bundle.productCategories);
      setSalesChannels(bundle.salesChannels);
      setSalesChannelRecords(bundle.salesChannelRecords);
      setConsignmentPartners(bundle.consignmentPartners);
      setIncomeCategories(bundle.incomeCategories);
      setExpenseCategories(bundle.expenseCategories);
      setProducts(bundle.products);
      setSnackBoxes(bundle.snackBoxes);
      setSnackItems(bundle.snackItems);
      setTestimonials(bundle.testimonials);
      setFeedbackLinks(bundle.feedbackLinks);
      setFaqs(bundle.faqs);
      setIncomes(bundle.incomes);
      setExpenses(bundle.expenses);
      setEvents(bundle.events);
      setConsignmentBranches(bundle.consignmentBranches);
      setDailyStocks(bundle.dailyStocks);
      setStockDeliveries(bundle.stockDeliveries);
      setUsers(bundle.users);
      setAuditLogs(bundle.auditLogs);
      setRemoteAvailableYears(bundle.availableYears);
    },
    [],
  );

  const loadFromApi = useCallback(async () => {
    if (!isApiMode) return;
    try {
      const bundle = await fetchSuperadminRemoteBundle();
      applyRemoteBundle(bundle);
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "Gagal memuat data panel Owner dari server.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [isApiMode, applyRemoteBundle]);

  useEffect(() => {
    if (!isApiMode) return;
    let active = true;
    async function bootstrap() {
      try {
        const bundle = await fetchSuperadminRemoteBundle();
        if (!active) return;
        applyRemoteBundle(bundle);
      } catch (error) {
        if (!active) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "Gagal memuat data panel Owner dari server.",
        );
      } finally {
        if (active) setIsLoading(false);
      }
    }
    void bootstrap();
    return () => {
      active = false;
    };
  }, [isApiMode, applyRemoteBundle]);

  const refreshData = useCallback(async () => {
    if (!isApiMode) return;
    setIsLoading(true);
    setLoadError(null);
    await loadFromApi();
  }, [isApiMode, loadFromApi]);

  const runApiMutation = useCallback(
    async (
      fn: () => Promise<void>,
      successMsg: string,
    ): Promise<ActionFeedback> => {
      try {
        await fn();
        await loadFromApi();
        return { ok: true, message: successMsg };
      } catch (error) {
        if (isApiErrorCode(error, "STALE_VERSION")) {
          await loadFromApi();
          return {
            ok: false,
            message:
              "Data baru saja diubah di sesi lain. Tampilan telah disegarkan, silakan ulangi bila diperlukan.",
          };
        }
        return {
          ok: false,
          message:
            error instanceof ApiError
              ? error.message
              : "Operasi gagal diproses oleh server.",
        };
      }
    },
    [loadFromApi],
  );

  const appendAudit = useCallback(
    (entry: {
      action: AuditActionType;
      module: AuditModule;
      entityName: string;
      summary: string;
      changes: AuditDiffItem[];
      reason?: string;
    }) => {
      const log: SuperadminAuditLog = {
        id: makeId("audit"),
        occurredAt: nowWibIso(),
        actorName: profile.fullName,
        actorRole: "SUPERADMIN",
        ...entry,
      };
      setAuditLogs((prev) => [log, ...prev]);
    },
    [profile.fullName],
  );

  const resolveCategoryId = useCallback(
    (slugOrId: string, label: string): string => {
      const byId = productCategories.find((c) => c.id === slugOrId);
      if (byId) return byId.id;
      const byName = productCategories.find(
        (c) => c.name.toLowerCase() === label.toLowerCase(),
      );
      return byName?.id ?? productCategories[0]?.id ?? slugOrId;
    },
    [productCategories],
  );

  const resolveChannelId = useCallback(
    (channel: SalesChannel): string => {
      const activeRecords = salesChannelRecords.filter((c) => c.isActive);
      const pool =
        activeRecords.length > 0 ? activeRecords : salesChannelRecords;

      if (channel === "EVENT") {
        const byKind = pool.find(
          (c) =>
            c.channelKind === "EVENT" ||
            c.name.toUpperCase().includes("EVENT"),
        );
        if (byKind) return byKind.id;
      } else if (channel === "TRANSMART") {
        const byKind = pool.find(
          (c) =>
            c.channelKind === "CONSIGNMENT" ||
            c.name.toUpperCase().includes("TRANSMART") ||
            c.name.toUpperCase().includes("MITRA"),
        );
        if (byKind) return byKind.id;
      } else if (channel === "GOFOOD") {
        const byName = pool.find(
          (c) =>
            c.name.toUpperCase().includes("GOFOOD") ||
            c.name.toUpperCase().includes("GOJEK"),
        );
        if (byName) return byName.id;
      } else if (channel === "GRABFOOD") {
        const byName = pool.find((c) =>
          c.name.toUpperCase().includes("GRAB"),
        );
        if (byName) return byName.id;
      } else if (channel === "SHOPEEFOOD") {
        const byName = pool.find((c) =>
          c.name.toUpperCase().includes("SHOPEE"),
        );
        if (byName) return byName.id;
      } else if (channel === "WHATSAPP") {
        const byName = pool.find(
          (c) =>
            c.name.toUpperCase().includes("WHATSAPP") ||
            c.name.toUpperCase().includes("B2B") ||
            c.channelKind === "DIRECT",
        );
        if (byName) return byName.id;
      }

      const fallbackByName = salesChannels.find(
        (c) =>
          (c.code ?? c.name).toUpperCase().includes(channel) ||
          c.name.toUpperCase().includes(channel),
      );
      if (fallbackByName) return fallbackByName.id;

      const nonEventFallback = pool.find((c) => c.channelKind !== "EVENT");
      return nonEventFallback?.id ?? salesChannels[0]?.id ?? "";
    },
    [salesChannelRecords, salesChannels],
  );

  // --- HERO SLIDES ---
  const createHeroSlide = useCallback(
    async (input: CreateHeroSlideInput): Promise<ActionFeedback> => {
      const nextOrder =
        heroSlides.reduce((max, s) => Math.max(max, s.sortOrder), 0) + 1;
      const created: SuperadminHeroSlide = {
        id: makeId("hero"),
        version: 1,
        ...input,
        sortOrder: nextOrder,
        updatedAt: nowWibIso(),
      };
      const nextSlides = [...heroSlides, created];

      if (isApiMode) {
        return runApiMutation(async () => {
          const nextVer = await putSuperadminHeroSlides(
            nextSlides,
            heroSettingVersion,
          );
          setHeroSettingVersion(nextVer);
        }, `Poster "${created.title}" berhasil ditambahkan.`);
      }

      setHeroSlides(nextSlides);
      appendAudit({
        action: "CREATE",
        module: "Poster Hero",
        entityName: created.title,
        summary: `Menambahkan poster hero "${created.title}" pada urutan ke-${created.sortOrder}.`,
        changes: [
          { field: "Judul poster", before: null, after: created.title },
          {
            field: "Visibilitas",
            before: null,
            after: created.isPublished ? "Ditampilkan" : "Disembunyikan",
          },
        ],
      });
      return { ok: true, message: `Poster "${created.title}" berhasil ditambahkan.` };
    },
    [heroSlides, heroSettingVersion, isApiMode, runApiMutation, appendAudit],
  );

  const updateHeroSlide = useCallback(
    async (id: string, input: CreateHeroSlideInput): Promise<ActionFeedback> => {
      const target = heroSlides.find((s) => s.id === id);
      if (!target) return { ok: false, message: "Poster hero tidak ditemukan." };
      const nextSlides = heroSlides.map((s) =>
        s.id === id
          ? { ...s, ...input, version: s.version + 1, updatedAt: nowWibIso() }
          : s,
      );

      if (isApiMode) {
        return runApiMutation(async () => {
          const nextVer = await putSuperadminHeroSlides(
            nextSlides,
            heroSettingVersion,
          );
          setHeroSettingVersion(nextVer);
        }, `Perubahan poster "${input.title}" berhasil disimpan.`);
      }

      setHeroSlides(nextSlides);
      appendAudit({
        action: "UPDATE",
        module: "Poster Hero",
        entityName: input.title,
        summary: `Memperbarui poster hero "${input.title}".`,
        changes: [
          { field: "Judul poster", before: target.title, after: input.title },
          {
            field: "Visibilitas",
            before: target.isPublished ? "Ditampilkan" : "Disembunyikan",
            after: input.isPublished ? "Ditampilkan" : "Disembunyikan",
          },
        ],
      });
      return {
        ok: true,
        message: `Perubahan poster "${input.title}" berhasil disimpan.`,
      };
    },
    [heroSlides, heroSettingVersion, isApiMode, runApiMutation, appendAudit],
  );

  const toggleHeroSlideVisibility = useCallback(
    async (id: string): Promise<ActionFeedback> => {
      const target = heroSlides.find((s) => s.id === id);
      if (!target) return { ok: false, message: "Poster hero tidak ditemukan." };
      const next = !target.isPublished;
      const nextSlides = heroSlides.map((s) =>
        s.id === id
          ? {
              ...s,
              isPublished: next,
              version: s.version + 1,
              updatedAt: nowWibIso(),
            }
          : s,
      );
      const msg = `Poster "${target.title}" kini ${next ? "ditampilkan" : "disembunyikan"}.`;

      if (isApiMode) {
        return runApiMutation(async () => {
          const nextVer = await putSuperadminHeroSlides(
            nextSlides,
            heroSettingVersion,
          );
          setHeroSettingVersion(nextVer);
        }, msg);
      }

      setHeroSlides(nextSlides);
      appendAudit({
        action: "VISIBILITY",
        module: "Poster Hero",
        entityName: target.title,
        summary: `${next ? "Menampilkan" : "Menyembunyikan"} poster hero "${target.title}".`,
        changes: [
          {
            field: "Visibilitas",
            before: target.isPublished ? "Ditampilkan" : "Disembunyikan",
            after: next ? "Ditampilkan" : "Disembunyikan",
          },
        ],
      });
      return { ok: true, message: msg };
    },
    [heroSlides, heroSettingVersion, isApiMode, runApiMutation, appendAudit],
  );

  const moveHeroSlide = useCallback(
    async (id: string, direction: "up" | "down"): Promise<ActionFeedback> => {
      const ordered = [...heroSlides].sort((a, b) => a.sortOrder - b.sortOrder);
      const index = ordered.findIndex((s) => s.id === id);
      if (index === -1) return { ok: false, message: "Poster tidak ditemukan." };
      const swapIndex = direction === "up" ? index - 1 : index + 1;
      if (swapIndex < 0 || swapIndex >= ordered.length) {
        return { ok: false, message: "Urutan sudah berada di batas." };
      }

      const current = ordered[index];
      const neighbor = ordered[swapIndex];
      const now = nowWibIso();
      const nextSlides = heroSlides.map((s) => {
        if (s.id === current.id) {
          return {
            ...s,
            sortOrder: neighbor.sortOrder,
            version: s.version + 1,
            updatedAt: now,
          };
        }
        if (s.id === neighbor.id) {
          return {
            ...s,
            sortOrder: current.sortOrder,
            version: s.version + 1,
            updatedAt: now,
          };
        }
        return s;
      });
      const msg = `Urutan "${current.title}" dipindahkan ke slide #${neighbor.sortOrder}.`;

      if (isApiMode) {
        return runApiMutation(async () => {
          const nextVer = await putSuperadminHeroSlides(
            nextSlides,
            heroSettingVersion,
          );
          setHeroSettingVersion(nextVer);
        }, msg);
      }

      setHeroSlides(nextSlides);
      appendAudit({
        action: "UPDATE",
        module: "Poster Hero",
        entityName: current.title,
        summary: `Mengubah urutan tampil poster "${current.title}" dari posisi ${current.sortOrder} ke ${neighbor.sortOrder}.`,
        changes: [
          {
            field: "Urutan slide",
            before: `Slide #${current.sortOrder}`,
            after: `Slide #${neighbor.sortOrder}`,
          },
        ],
      });
      return { ok: true, message: msg };
    },
    [heroSlides, heroSettingVersion, isApiMode, runApiMutation, appendAudit],
  );

  const deleteHeroSlide = useCallback(
    async (id: string): Promise<ActionFeedback> => {
      const target = heroSlides.find((s) => s.id === id);
      if (!target) return { ok: false, message: "Poster tidak ditemukan." };
      const remaining = heroSlides
        .filter((s) => s.id !== id)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((s, idx) => ({ ...s, sortOrder: idx + 1 }));
      const msg = `Poster "${target.title}" berhasil dihapus.`;

      if (isApiMode) {
        return runApiMutation(async () => {
          const nextVer = await putSuperadminHeroSlides(
            remaining,
            heroSettingVersion,
          );
          setHeroSettingVersion(nextVer);
        }, msg);
      }

      setHeroSlides(remaining);
      appendAudit({
        action: "DELETE",
        module: "Poster Hero",
        entityName: target.title,
        summary: `Menghapus poster hero "${target.title}".`,
        changes: [{ field: "Status data", before: "Aktif", after: "Dihapus" }],
      });
      return { ok: true, message: msg };
    },
    [heroSlides, heroSettingVersion, isApiMode, runApiMutation, appendAudit],
  );

  // --- PRODUCTS ---
  const createProduct = useCallback(
    async (input: CreateProductInput): Promise<ActionFeedback> => {
      const canSellIndividually = input.canSellIndividually ?? true;
      if (isApiMode) {
        return runApiMutation(
          () =>
            postSuperadminProduct(
              {
                product_category_id: resolveCategoryId(
                  input.categorySlug,
                  input.categoryLabel,
                ),
                name: input.name,
                retail_price: input.unitPrice,
                hpp: input.hpp,
                composition: input.composition,
                description: input.description,
                is_active: input.isAvailable,
                can_sell_individually: canSellIndividually,
                is_published: input.isPublished,
              },
              input.imageUrl,
            ),
          canSellIndividually
            ? `Produk "${input.name}" berhasil ditambahkan.`
            : `"${input.name}" ditambahkan sebagai isian custom Snack Box.`,
        );
      }

      const now = nowWibIso();
      if (!canSellIndividually) {
        const createdItem: SuperadminSnackItem = {
          id: makeId("sitem"),
          version: 1,
          name: input.name,
          unitCost: input.hpp || input.unitPrice,
          imageUrl: input.imageUrl,
          isPublished: input.isPublished,
          updatedAt: now,
        };
        setSnackItems((prev) => [createdItem, ...prev]);
        appendAudit({
          action: "CREATE",
          module: "Snack Box",
          entityName: `Isian Custom · ${createdItem.name}`,
          summary: `Menambahkan "${createdItem.name}" sebagai khusus isian custom Snack Box.`,
          changes: [
            { field: "Tujuan penjualan", before: null, after: "Khusus Isian Snack Box" },
            { field: "HPP", before: null, after: formatRupiah(createdItem.unitCost) },
          ],
        });
        return {
          ok: true,
          message: `"${createdItem.name}" ditambahkan sebagai isian custom Snack Box.`,
        };
      }

      const created: SuperadminProduct = {
        id: makeId("prod"),
        version: 1,
        ...input,
        isBestSeller: input.isBestSeller ?? false,
        updatedAt: now,
      };
      setProducts((prev) => [created, ...prev]);
      appendAudit({
        action: "CREATE",
        module: "Produk",
        entityName: created.name,
        summary: `Menambahkan produk "${created.name}" (${created.categoryLabel}) dengan harga ${formatRupiah(created.unitPrice)}.`,
        changes: [
          { field: "Kategori", before: null, after: created.categoryLabel },
          {
            field: "Harga jual",
            before: null,
            after: formatRupiah(created.unitPrice),
          },
          { field: "HPP", before: null, after: formatRupiah(created.hpp) },
          {
            field: "Visibilitas",
            before: null,
            after: created.isPublished ? "Ditampilkan" : "Disembunyikan",
          },
        ],
      });
      return {
        ok: true,
        message: `Produk "${created.name}" berhasil ditambahkan.`,
      };
    },
    [isApiMode, runApiMutation, resolveCategoryId, appendAudit],
  );

  const updateProduct = useCallback(
    async (id: string, input: CreateProductInput): Promise<ActionFeedback> => {
      const target = products.find((p) => p.id === id);
      if (!target) return { ok: false, message: "Produk tidak ditemukan." };
      const canSellIndividually = input.canSellIndividually ?? true;

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminProduct(
              id,
              {
                product_category_id: resolveCategoryId(
                  input.categorySlug,
                  input.categoryLabel,
                ),
                name: input.name,
                retail_price: input.unitPrice,
                hpp: input.hpp,
                composition: input.composition,
                description: input.description,
                is_active: input.isAvailable,
                can_sell_individually: canSellIndividually,
                is_published: input.isPublished,
                version: target.version,
              },
              input.imageUrl,
            ),
          canSellIndividually
            ? `Perubahan produk "${input.name}" berhasil disimpan.`
            : `"${input.name}" dipindahkan ke daftar Isian Custom Snack Box.`,
        );
      }

      const now = nowWibIso();
      if (!canSellIndividually) {
        setProducts((prev) => prev.filter((p) => p.id !== id));
        setSnackItems((prev) => [
          {
            id: target.id,
            version: target.version + 1,
            name: input.name,
            unitCost: input.hpp || input.unitPrice,
            imageUrl: input.imageUrl,
            isPublished: input.isPublished,
            updatedAt: now,
          },
          ...prev.filter((i) => i.id !== id),
        ]);
        appendAudit({
          action: "UPDATE",
          module: "Snack Box",
          entityName: input.name,
          summary: `Memindahkan "${input.name}" menjadi khusus isian custom Snack Box.`,
          changes: [
            {
              field: "Tujuan penjualan",
              before: "Produk Katalog Satuan",
              after: "Khusus Isian Snack Box",
            },
          ],
        });
        return {
          ok: true,
          message: `"${input.name}" dipindahkan ke daftar Isian Custom Snack Box.`,
        };
      }

      const changes: AuditDiffItem[] = [];
      if (target.name !== input.name) {
        changes.push({
          field: "Nama produk",
          before: target.name,
          after: input.name,
        });
      }
      if (target.unitPrice !== input.unitPrice) {
        changes.push({
          field: "Harga jual",
          before: formatRupiah(target.unitPrice),
          after: formatRupiah(input.unitPrice),
        });
      }
      if (target.hpp !== input.hpp) {
        changes.push({
          field: "HPP",
          before: formatRupiah(target.hpp),
          after: formatRupiah(input.hpp),
        });
      }
      if (changes.length === 0) {
        changes.push({
          field: "Detail konten",
          before: "Versi lama",
          after: "Diperbarui",
        });
      }

      setProducts((prev) =>
        prev.map((p) =>
          p.id === id
            ? {
                ...p,
                ...input,
                isBestSeller: input.isBestSeller ?? p.isBestSeller,
                version: p.version + 1,
                updatedAt: now,
              }
            : p,
        ),
      );
      appendAudit({
        action: "UPDATE",
        module: "Produk",
        entityName: input.name,
        summary: `Memperbarui data produk "${input.name}".`,
        changes,
      });
      return {
        ok: true,
        message: `Perubahan produk "${input.name}" berhasil disimpan.`,
      };
    },
    [products, isApiMode, runApiMutation, resolveCategoryId, appendAudit],
  );

  const toggleProductVisibility = useCallback(
    async (id: string): Promise<ActionFeedback> => {
      const target = products.find((p) => p.id === id);
      if (!target) return { ok: false, message: "Produk tidak ditemukan." };
      const nextPublished = !target.isPublished;
      const msg = `"${target.name}" kini ${nextPublished ? "ditampilkan" : "disembunyikan"} di Landing Page.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminProduct(id, {
              is_published: nextPublished,
              version: target.version,
            }),
          msg,
        );
      }

      const now = nowWibIso();
      setProducts((prev) =>
        prev.map((p) =>
          p.id === id
            ? {
                ...p,
                isPublished: nextPublished,
                version: p.version + 1,
                updatedAt: now,
              }
            : p,
        ),
      );
      appendAudit({
        action: "VISIBILITY",
        module: "Produk",
        entityName: target.name,
        summary: `${nextPublished ? "Menampilkan" : "Menyembunyikan"} produk "${target.name}" di Landing Page.`,
        changes: [
          {
            field: "Visibilitas",
            before: target.isPublished ? "Ditampilkan" : "Disembunyikan",
            after: nextPublished ? "Ditampilkan" : "Disembunyikan",
          },
        ],
      });
      return { ok: true, message: msg };
    },
    [products, isApiMode, runApiMutation, appendAudit],
  );

  const deleteProduct = useCallback(
    async (id: string): Promise<ActionFeedback> => {
      const target = products.find((p) => p.id === id);
      if (!target) return { ok: false, message: "Produk tidak ditemukan." };

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminProduct(id, {
              is_active: false,
              is_published: false,
              version: target.version,
            }),
          `Produk "${target.name}" dinonaktifkan dari katalog aktif.`,
        );
      }

      setProducts((prev) => prev.filter((p) => p.id !== id));
      appendAudit({
        action: "DELETE",
        module: "Produk",
        entityName: target.name,
        summary: `Menghapus produk "${target.name}" dari daftar aktif katalog.`,
        changes: [
          { field: "Status data", before: "Aktif", after: "Dihapus (Soft Delete)" },
        ],
      });
      return { ok: true, message: `Produk "${target.name}" berhasil dihapus.` };
    },
    [products, isApiMode, runApiMutation, appendAudit],
  );

  // --- SNACK BOX & ITEMS ---
  const createSnackBox = useCallback(
    async (input: CreateSnackBoxInput): Promise<ActionFeedback> => {
      if (isApiMode) {
        const matchedItems = input.contents
          .map((label) => {
            const found =
              snackItems.find(
                (i) => i.name.toLowerCase() === label.toLowerCase(),
              ) ??
              products.find(
                (p) => p.name.toLowerCase() === label.toLowerCase(),
              );
            return found ? { product_id: found.id, quantity: 1 } : null;
          })
          .filter(
            (x): x is { product_id: string; quantity: number } => x !== null,
          );

        const fallbackItem = snackItems[0] ?? products[0];
        const itemsPayload =
          matchedItems.length > 0
            ? matchedItems
            : fallbackItem
              ? [{ product_id: fallbackItem.id, quantity: 1 }]
              : [];

        return runApiMutation(
          () =>
            postSuperadminSnackBox(
              {
                name: input.name,
                packaging_cost: input.packagingCost,
                description: input.description,
                is_published: input.isPublished,
                items: itemsPayload,
              },
              input.imageUrl,
            ),
          `Paket "${input.name}" berhasil ditambahkan.`,
        );
      }

      const created: SuperadminSnackBox = {
        id: makeId("sbox"),
        version: 1,
        ...input,
        updatedAt: nowWibIso(),
      };
      setSnackBoxes((prev) => [created, ...prev]);
      appendAudit({
        action: "CREATE",
        module: "Snack Box",
        entityName: created.name,
        summary: `Menambahkan paket snack box "${created.name}" (${formatRupiah(created.pricePerPiece)}/box).`,
        changes: [
          {
            field: "Harga/box",
            before: null,
            after: formatRupiah(created.pricePerPiece),
          },
          { field: "Isi paket", before: null, after: created.contents.join(", ") },
        ],
      });
      return {
        ok: true,
        message: `Paket "${created.name}" berhasil ditambahkan.`,
      };
    },
    [isApiMode, snackItems, products, runApiMutation, appendAudit],
  );

  const updateSnackBox = useCallback(
    async (id: string, input: CreateSnackBoxInput): Promise<ActionFeedback> => {
      const target = snackBoxes.find((b) => b.id === id);
      if (!target) return { ok: false, message: "Paket tidak ditemukan." };

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminSnackBox(
              id,
              {
                name: input.name,
                packaging_cost: input.packagingCost,
                description: input.description,
                is_published: input.isPublished,
                version: target.version,
              },
              input.imageUrl,
            ),
          `Perubahan paket "${input.name}" berhasil disimpan.`,
        );
      }

      setSnackBoxes((prev) =>
        prev.map((b) =>
          b.id === id
            ? { ...b, ...input, version: b.version + 1, updatedAt: nowWibIso() }
            : b,
        ),
      );
      appendAudit({
        action: "UPDATE",
        module: "Snack Box",
        entityName: input.name,
        summary: `Memperbarui paket snack box "${input.name}".`,
        changes: [
          { field: "Nama paket", before: target.name, after: input.name },
          {
            field: "Harga/box",
            before: formatRupiah(target.pricePerPiece),
            after: formatRupiah(input.pricePerPiece),
          },
        ],
      });
      return {
        ok: true,
        message: `Perubahan paket "${input.name}" berhasil disimpan.`,
      };
    },
    [snackBoxes, isApiMode, runApiMutation, appendAudit],
  );

  const toggleSnackBoxVisibility = useCallback(
    async (id: string): Promise<ActionFeedback> => {
      const target = snackBoxes.find((b) => b.id === id);
      if (!target) return { ok: false, message: "Paket tidak ditemukan." };
      const next = !target.isPublished;
      const msg = `Paket "${target.name}" kini ${next ? "ditampilkan" : "disembunyikan"}.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminSnackBox(id, {
              is_published: next,
              version: target.version,
            }),
          msg,
        );
      }

      setSnackBoxes((prev) =>
        prev.map((b) =>
          b.id === id
            ? {
                ...b,
                isPublished: next,
                version: b.version + 1,
                updatedAt: nowWibIso(),
              }
            : b,
        ),
      );
      appendAudit({
        action: "VISIBILITY",
        module: "Snack Box",
        entityName: target.name,
        summary: `${next ? "Menampilkan" : "Menyembunyikan"} paket "${target.name}" di Landing Page.`,
        changes: [
          {
            field: "Visibilitas",
            before: target.isPublished ? "Ditampilkan" : "Disembunyikan",
            after: next ? "Ditampilkan" : "Disembunyikan",
          },
        ],
      });
      return { ok: true, message: msg };
    },
    [snackBoxes, isApiMode, runApiMutation, appendAudit],
  );

  const deleteSnackBox = useCallback(
    async (id: string): Promise<ActionFeedback> => {
      const target = snackBoxes.find((b) => b.id === id);
      if (!target) return { ok: false, message: "Paket tidak ditemukan." };

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminSnackBox(id, {
              is_active: false,
              is_published: false,
              version: target.version,
            }),
          `Paket "${target.name}" dinonaktifkan dari daftar aktif.`,
        );
      }

      setSnackBoxes((prev) => prev.filter((b) => b.id !== id));
      appendAudit({
        action: "DELETE",
        module: "Snack Box",
        entityName: target.name,
        summary: `Menghapus paket snack box "${target.name}".`,
        changes: [{ field: "Status data", before: "Aktif", after: "Dihapus" }],
      });
      return { ok: true, message: `Paket "${target.name}" berhasil dihapus.` };
    },
    [snackBoxes, isApiMode, runApiMutation, appendAudit],
  );

  const createSnackItem = useCallback(
    async (input: CreateSnackItemInput): Promise<ActionFeedback> => {
      if (isApiMode) {
        return runApiMutation(
          () =>
            postSuperadminProduct(
              {
                product_category_id: productCategories[0]?.id ?? "",
                name: input.name,
                retail_price: input.unitCost,
                hpp: input.unitCost,
                is_active: true,
                can_sell_individually: false,
                is_published: input.isPublished,
              },
              input.imageUrl,
            ),
          `Isian "${input.name}" berhasil ditambahkan.`,
        );
      }

      const created: SuperadminSnackItem = {
        id: makeId("sitem"),
        version: 1,
        ...input,
        updatedAt: nowWibIso(),
      };
      setSnackItems((prev) => [created, ...prev]);
      appendAudit({
        action: "CREATE",
        module: "Snack Box",
        entityName: `Isian Custom · ${created.name}`,
        summary: `Menambahkan isian custom snack box "${created.name}".`,
        changes: [
          {
            field: "Estimasi biaya/pcs",
            before: null,
            after: formatRupiah(created.unitCost),
          },
        ],
      });
      return { ok: true, message: `Isian "${created.name}" berhasil ditambahkan.` };
    },
    [isApiMode, productCategories, runApiMutation, appendAudit],
  );

  const updateSnackItem = useCallback(
    async (
      id: string,
      input: CreateSnackItemInput,
    ): Promise<ActionFeedback> => {
      const target = snackItems.find((i) => i.id === id);
      if (!target) return { ok: false, message: "Isian tidak ditemukan." };
      const moveToCatalog = input.canSellIndividually === true;

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminProduct(
              id,
              {
                name: input.name,
                hpp: input.unitCost,
                is_published: input.isPublished,
                ...(input.canSellIndividually !== undefined
                  ? { can_sell_individually: input.canSellIndividually }
                  : {}),
                version: target.version,
              },
              input.imageUrl,
            ),
          moveToCatalog
            ? `"${input.name}" dipindahkan ke Produk Katalog Satuan.`
            : `Isian "${input.name}" berhasil disimpan.`,
        );
      }

      if (moveToCatalog) {
        const now = nowWibIso();
        setSnackItems((prev) => prev.filter((i) => i.id !== id));
        setProducts((prev) => [
          {
            id: target.id,
            version: target.version + 1,
            name: input.name,
            categorySlug: productCategories[0]?.id ?? "kue-tradisional",
            categoryLabel: productCategories[0]?.name ?? "Kue tradisional",
            unitPrice: Math.max(input.unitCost, 1000),
            hpp: input.unitCost,
            composition: "-",
            description: `Produk ${input.name} AK Bakery.`,
            imageUrl: input.imageUrl,
            isAvailable: true,
            isBestSeller: false,
            isPublished: input.isPublished,
            updatedAt: now,
          },
          ...prev.filter((p) => p.id !== id),
        ]);
        appendAudit({
          action: "UPDATE",
          module: "Produk",
          entityName: input.name,
          summary: `Memindahkan isian "${input.name}" ke Produk Katalog Satuan.`,
          changes: [
            {
              field: "Tujuan penjualan",
              before: "Khusus Isian Snack Box",
              after: "Produk Katalog Satuan",
            },
          ],
        });
        return {
          ok: true,
          message: `"${input.name}" dipindahkan ke Produk Katalog Satuan.`,
        };
      }

      setSnackItems((prev) =>
        prev.map((i) =>
          i.id === id
            ? { ...i, ...input, version: i.version + 1, updatedAt: nowWibIso() }
            : i,
        ),
      );
      appendAudit({
        action: "UPDATE",
        module: "Snack Box",
        entityName: `Isian Custom · ${input.name}`,
        summary: `Memperbarui isian custom "${input.name}".`,
        changes: [
          { field: "Nama isian", before: target.name, after: input.name },
          {
            field: "Estimasi biaya/pcs",
            before: formatRupiah(target.unitCost),
            after: formatRupiah(input.unitCost),
          },
        ],
      });
      return { ok: true, message: `Isian "${input.name}" berhasil disimpan.` };
    },
    [snackItems, productCategories, isApiMode, runApiMutation, appendAudit],
  );

  const toggleSnackItemVisibility = useCallback(
    async (id: string): Promise<ActionFeedback> => {
      const target = snackItems.find((i) => i.id === id);
      if (!target) return { ok: false, message: "Isian tidak ditemukan." };
      const next = !target.isPublished;
      const msg = `Isian "${target.name}" kini ${next ? "ditampilkan" : "disembunyikan"}.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminProduct(id, {
              is_published: next,
              version: target.version,
            }),
          msg,
        );
      }

      setSnackItems((prev) =>
        prev.map((i) =>
          i.id === id
            ? {
                ...i,
                isPublished: next,
                version: i.version + 1,
                updatedAt: nowWibIso(),
              }
            : i,
        ),
      );
      appendAudit({
        action: "VISIBILITY",
        module: "Snack Box",
        entityName: `Isian Custom · ${target.name}`,
        summary: `${next ? "Menampilkan" : "Menyembunyikan"} isian custom "${target.name}".`,
        changes: [
          {
            field: "Visibilitas",
            before: target.isPublished ? "Ditampilkan" : "Disembunyikan",
            after: next ? "Ditampilkan" : "Disembunyikan",
          },
        ],
      });
      return { ok: true, message: msg };
    },
    [snackItems, isApiMode, runApiMutation, appendAudit],
  );

  // --- TESTIMONIALS & QR FEEDBACK LINKS ---
  const createFeedbackLink = useCallback(
    async (periodId: string): Promise<ActionFeedback> => {
      let targetEvent: SuperadminEvent | undefined;
      let targetPeriod: SuperadminEvent["periods"][number] | undefined;
      for (const evt of events) {
        const found = evt.periods.find((p) => p.id === periodId);
        if (found) {
          targetEvent = evt;
          targetPeriod = found;
          break;
        }
      }
      if (!targetEvent || !targetPeriod) {
        return { ok: false, message: "Periode event tidak ditemukan." };
      }

      if (isApiMode) {
        return runApiMutation(
          () => postSuperadminFeedbackLink(periodId),
          `Tautan QR ulasan untuk "${targetEvent.name}" berhasil dibuat.`,
        );
      }

      const existingActive = feedbackLinks.find(
        (fl) => fl.periodId === periodId && fl.status !== "REVOKED",
      );
      if (existingActive) {
        return {
          ok: false,
          message: `Periode "${targetEvent.name}" sudah memiliki tautan QR aktif.`,
        };
      }

      const now = nowWibIso();
      const slugPart = targetEvent.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 24);
      const codeSuffix = makeId("qr").replace(/[^a-z0-9]/gi, "").slice(0, 8);
      const publicCode = `akb-${slugPart || "event"}-${codeSuffix}`;
      const startKey = targetPeriod.startsAt.slice(0, 10);
      const endKey = targetPeriod.endsAt.slice(0, 10);
      const derivedStatus =
        initialData.todayKey < startKey
          ? "NOT_STARTED"
          : initialData.todayKey >= endKey
            ? "EXPIRED"
            : "ACTIVE";

      const created: SuperadminFeedbackLink = {
        id: makeId("fblink"),
        periodId: targetPeriod.id,
        eventId: targetEvent.id,
        eventName: targetEvent.name,
        location: targetPeriod.location,
        startsAt: targetPeriod.startsAt,
        endsAt: targetPeriod.endsAt,
        publicCode,
        status: derivedStatus,
        isAcceptingFeedback: derivedStatus === "ACTIVE",
        createdBy: profile.fullName,
        createdAt: now,
        revokedAt: null,
        revokeReason: null,
      };
      setFeedbackLinks((prev) => [created, ...prev]);
      appendAudit({
        action: "CREATE",
        module: "Testimoni",
        entityName: `QR Ulasan · ${targetEvent.name}`,
        summary: `Menerbitkan tautan QR ulasan (${publicCode}) untuk event "${targetEvent.name}".`,
        changes: [
          { field: "Kode QR", before: null, after: publicCode },
          { field: "Lokasi periode", before: null, after: targetPeriod.location },
        ],
      });
      return {
        ok: true,
        message: `Tautan QR ulasan untuk "${targetEvent.name}" berhasil diterbitkan.`,
      };
    },
    [
      events,
      feedbackLinks,
      initialData.todayKey,
      isApiMode,
      runApiMutation,
      appendAudit,
      profile.fullName,
    ],
  );

  const revokeFeedbackLink = useCallback(
    async (id: string, reason: string): Promise<ActionFeedback> => {
      const target = feedbackLinks.find((fl) => fl.id === id);
      if (!target) {
        return { ok: false, message: "Tautan QR tidak ditemukan." };
      }
      const msg = `Tautan QR untuk "${target.eventName}" berhasil dicabut.`;

      if (isApiMode) {
        return runApiMutation(
          () => postRevokeSuperadminFeedbackLink(id, reason),
          msg,
        );
      }

      const now = nowWibIso();
      setFeedbackLinks((prev) =>
        prev.map((fl) =>
          fl.id === id
            ? {
                ...fl,
                status: "REVOKED",
                isAcceptingFeedback: false,
                revokedAt: now,
                revokeReason: reason.trim() || "Dicabut oleh Owner",
              }
            : fl,
        ),
      );
      appendAudit({
        action: "VOID",
        module: "Testimoni",
        entityName: `QR Ulasan · ${target.eventName}`,
        summary: `Mencabut tautan QR ulasan (${target.publicCode}) pada "${target.eventName}".`,
        changes: [
          { field: "Status QR", before: target.status, after: "REVOKED" },
        ],
        reason: reason.trim() || undefined,
      });
      return { ok: true, message: msg };
    },
    [feedbackLinks, isApiMode, runApiMutation, appendAudit],
  );

  const setTestimonialStatus = useCallback(
    async (id: string, status: FeedbackStatus): Promise<ActionFeedback> => {
      const target = testimonials.find((t) => t.id === id);
      if (!target) return { ok: false, message: "Testimoni tidak ditemukan." };
      const msg = `Testimoni "${target.customerName}" kini berstatus ${FEEDBACK_STATUS_LABEL[status]}.`;

      if (isApiMode) {
        return runApiMutation(
          () => patchSuperadminTestimonialStatus(id, status, target.version),
          msg,
        );
      }

      const now = nowWibIso();
      setTestimonials((prev) =>
        prev.map((t) =>
          t.id === id
            ? {
                ...t,
                publicationStatus: status,
                moderatedBy: profile.fullName,
                moderatedAt: now,
                version: t.version + 1,
              }
            : t,
        ),
      );
      appendAudit({
        action: "VISIBILITY",
        module: "Testimoni",
        entityName: `Ulasan ${target.customerName}`,
        summary: `Mengubah status ulasan "${target.customerName}" menjadi ${FEEDBACK_STATUS_LABEL[status]}.`,
        changes: [
          {
            field: "Status publikasi",
            before: FEEDBACK_STATUS_LABEL[target.publicationStatus],
            after: FEEDBACK_STATUS_LABEL[status],
          },
        ],
      });
      return { ok: true, message: msg };
    },
    [testimonials, isApiMode, runApiMutation, appendAudit, profile.fullName],
  );

  const deleteTestimonial = useCallback(
    async (id: string): Promise<ActionFeedback> => {
      const target = testimonials.find((t) => t.id === id);
      if (!target) return { ok: false, message: "Testimoni tidak ditemukan." };
      const msg = `Testimoni "${target.customerName}" berhasil dihapus.`;

      if (isApiMode) {
        return runApiMutation(
          () => deleteSuperadminTestimonial(id, target.version),
          msg,
        );
      }

      setTestimonials((prev) => prev.filter((t) => t.id !== id));
      appendAudit({
        action: "DELETE",
        module: "Testimoni",
        entityName: `Ulasan ${target.customerName}`,
        summary: `Menghapus testimoni "${target.customerName}".`,
        changes: [{ field: "Status data", before: "Aktif", after: "Dihapus" }],
      });
      return { ok: true, message: msg };
    },
    [testimonials, isApiMode, runApiMutation, appendAudit],
  );

  // --- FAQ ---
  const createFaq = useCallback(
    async (input: CreateFaqInput): Promise<ActionFeedback> => {
      if (isApiMode) {
        return runApiMutation(
          () =>
            postSuperadminFaq({
              question: input.question,
              answer: input.answer,
              is_active: input.isActive,
            }),
          "FAQ baru ditambahkan dan masuk antrean sinkronisasi chatbot.",
        );
      }

      const now = nowWibIso();
      const created: SuperadminFaq = {
        id: makeId("faq"),
        version: 1,
        ...input,
        syncStatus: "PENDING",
        createdAt: now,
        updatedAt: now,
      };
      setFaqs((prev) => [created, ...prev]);
      appendAudit({
        action: "CREATE",
        module: "FAQ",
        entityName: created.question,
        summary: `Menambahkan entri FAQ baru dan menjadwalkan sinkronisasi chatbot (RAG).`,
        changes: [
          {
            field: "Status aktif",
            before: null,
            after: created.isActive ? "Aktif" : "Nonaktif",
          },
        ],
      });
      return {
        ok: true,
        message: "FAQ baru ditambahkan dan masuk antrean sinkronisasi chatbot.",
      };
    },
    [isApiMode, runApiMutation, appendAudit],
  );

  const updateFaq = useCallback(
    async (id: string, input: CreateFaqInput): Promise<ActionFeedback> => {
      const target = faqs.find((f) => f.id === id);
      if (!target) return { ok: false, message: "FAQ tidak ditemukan." };

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminFaq(id, {
              question: input.question,
              answer: input.answer,
              is_active: input.isActive,
              version: target.version,
            }),
          "Perubahan FAQ disimpan dan dijadwalkan untuk sinkronisasi.",
        );
      }

      setFaqs((prev) =>
        prev.map((f) =>
          f.id === id
            ? {
                ...f,
                ...input,
                syncStatus: "PENDING",
                version: f.version + 1,
                updatedAt: nowWibIso(),
              }
            : f,
        ),
      );
      appendAudit({
        action: "UPDATE",
        module: "FAQ",
        entityName: input.question,
        summary: `Memperbarui jawaban FAQ "${input.question}".`,
        changes: [
          { field: "Pertanyaan", before: target.question, after: input.question },
        ],
      });
      return {
        ok: true,
        message: "Perubahan FAQ disimpan dan dijadwalkan untuk sinkronisasi.",
      };
    },
    [faqs, isApiMode, runApiMutation, appendAudit],
  );

  const toggleFaqActive = useCallback(
    async (id: string): Promise<ActionFeedback> => {
      const target = faqs.find((f) => f.id === id);
      if (!target) return { ok: false, message: "FAQ tidak ditemukan." };
      const next = !target.isActive;
      const msg = `FAQ berhasil ${next ? "diaktifkan" : "dinonaktifkan"}.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminFaq(id, {
              is_active: next,
              version: target.version,
            }),
          msg,
        );
      }

      setFaqs((prev) =>
        prev.map((f) =>
          f.id === id
            ? {
                ...f,
                isActive: next,
                syncStatus: "PENDING",
                version: f.version + 1,
                updatedAt: nowWibIso(),
              }
            : f,
        ),
      );
      appendAudit({
        action: "STATUS",
        module: "FAQ",
        entityName: target.question,
        summary: `${next ? "Mengaktifkan" : "Menonaktifkan"} FAQ untuk basis pengetahuan chatbot.`,
        changes: [
          {
            field: "Status aktif",
            before: target.isActive ? "Aktif" : "Nonaktif",
            after: next ? "Aktif" : "Nonaktif",
          },
        ],
      });
      return { ok: true, message: msg };
    },
    [faqs, isApiMode, runApiMutation, appendAudit],
  );

  const deleteFaq = useCallback(
    async (id: string): Promise<ActionFeedback> => {
      const target = faqs.find((f) => f.id === id);
      if (!target) return { ok: false, message: "FAQ tidak ditemukan." };

      if (isApiMode) {
        return runApiMutation(
          () => deleteSuperadminFaq(id),
          "Entri FAQ berhasil dihapus.",
        );
      }

      setFaqs((prev) => prev.filter((f) => f.id !== id));
      appendAudit({
        action: "DELETE",
        module: "FAQ",
        entityName: target.question,
        summary: `Menghapus entri FAQ "${target.question}".`,
        changes: [{ field: "Status data", before: "Aktif", after: "Dihapus" }],
      });
      return { ok: true, message: "Entri FAQ berhasil dihapus." };
    },
    [faqs, isApiMode, runApiMutation, appendAudit],
  );

  const retryFaqSyncJob = useCallback(
    async (faqId: string, jobId?: string): Promise<ActionFeedback> => {
      const target = faqs.find((f) => f.id === faqId);
      const resolvedJobId = jobId ?? target?.latestSyncJob?.id;

      if (isApiMode) {
        if (resolvedJobId) {
          return runApiMutation(
            () => postRetrySyncJob(resolvedJobId),
            "Sinkronisasi ulang FAQ berhasil diproses ke AI RAG.",
          );
        }
        return runApiMutation(
          () => postProcessSyncJobs(20),
          "Antrean sinkronisasi FAQ berhasil diproses ke AI RAG.",
        );
      }

      setFaqs((prev) =>
        prev.map((f) =>
          f.id === faqId
            ? { ...f, syncStatus: "SYNCED", updatedAt: nowWibIso() }
            : f,
        ),
      );
      return {
        ok: true,
        message: "Sinkronisasi ulang FAQ berhasil diselesaikan (mode mock).",
      };
    },
    [faqs, isApiMode, runApiMutation],
  );

  const processPendingSyncJobs = useCallback(async (): Promise<ActionFeedback> => {
    if (isApiMode) {
      return runApiMutation(
        () => postProcessSyncJobs(20),
        "Antrean sinkronisasi FAQ berhasil diproses ke AI Service.",
      );
    }

    setFaqs((prev) =>
      prev.map((f) =>
        f.syncStatus !== "SYNCED"
          ? { ...f, syncStatus: "SYNCED", updatedAt: nowWibIso() }
          : f,
      ),
    );
    return {
      ok: true,
      message: "Seluruh antrean FAQ berhasil disinkronkan (mode mock).",
    };
  }, [isApiMode, runApiMutation]);

  // --- FINANCE ---
  const createIncome = useCallback(
    async (input: CreateIncomeInput): Promise<ActionFeedback> => {
      const msg = `Pemasukan ${formatRupiah(input.totalAmount)} berhasil dicatat.`;

      if (isApiMode) {
        if (input.kind === "NON_SALE") {
          const matchedIncCat = incomeCategories.find(
            (c) =>
              c.id === input.categoryId ||
              c.name.toLowerCase() === input.referenceLabel.toLowerCase(),
          );
          return runApiMutation(
            () =>
              postSuperadminNonSaleIncome({
                category_id:
                  matchedIncCat?.id ??
                  input.categoryId ??
                  incomeCategories[0]?.id ??
                  "",
                transaction_date: input.dateKey,
                amount: input.totalAmount,
                payment_method: input.paymentMethod,
                description: input.itemsSummary || input.referenceLabel,
              }),
            msg,
          );
        }

        const isEventBackfill = input.channel === "EVENT";
        const isConsignment = input.channel === "TRANSMART";

        const saleItemsPayload: Array<{
          product_id?: string;
          snackbox_id?: string;
          quantity: number;
          unit_price?: number;
          unit_hpp?: number;
        }> = [];

        for (const line of input.lineItems ?? []) {
          const matchedProduct = products.find(
            (p) => p.name.toLowerCase() === line.name.toLowerCase(),
          );
          if (matchedProduct) {
            saleItemsPayload.push({
              product_id: matchedProduct.id,
              quantity: line.quantity,
              unit_price: line.unitPrice,
              unit_hpp: line.unitHpp,
            });
            continue;
          }
          const matchedSnackBox = snackBoxes.find(
            (sb) => sb.name.toLowerCase() === line.name.toLowerCase(),
          );
          if (matchedSnackBox) {
            saleItemsPayload.push({
              snackbox_id: matchedSnackBox.id,
              quantity: line.quantity,
              unit_price: line.unitPrice,
              unit_hpp: line.unitHpp,
            });
            continue;
          }
          return {
            ok: false,
            message: `Item "${line.name}" belum terdaftar di master Produk atau Paket Snack Box. Pilih dari katalog yang tersedia terlebih dahulu.`,
          };
        }

        const trimmedTime = input.transactionTime?.trim();
        const hasExactTime = Boolean(
          trimmedTime && /^\d{2}:\d{2}$/.test(trimmedTime),
        );
        // Konversi WIB (+07:00) ke ISO 8601 UTC standar (akhiran Z) agar selaras 100% dengan timestamptz server
        const utcTransactionAt = hasExactTime
          ? new Date(`${input.dateKey}T${trimmedTime}:00+07:00`).toISOString()
          : undefined;

        return runApiMutation(
          () =>
            postSuperadminManualSale({
              entry_mode: isEventBackfill
                ? "OWNER_EVENT_BACKFILL"
                : "OWNER_MANUAL",
              timing_basis: hasExactTime ? "EXACT" : "DATE_ONLY",
              transaction_at: utcTransactionAt,
              channel_id: resolveChannelId(input.channel),
              branch_id: isConsignment ? input.branchId ?? null : null,
              period_id: isEventBackfill ? input.periodId ?? null : null,
              transaction_date: input.dateKey,
              payment_method: input.paymentMethod,
              customer_name:
                !isConsignment && !isEventBackfill
                  ? input.referenceLabel
                  : undefined,
              entry_reason: isEventBackfill
                ? input.referenceLabel || input.itemsSummary
                : input.itemsSummary,
              items: saleItemsPayload,
            }),
          msg,
        );
      }

      const trimmedMockTime = input.transactionTime?.trim();
      const hasMockExactTime = Boolean(
        trimmedMockTime && /^\d{2}:\d{2}$/.test(trimmedMockTime),
      );
      const recordedAt = hasMockExactTime
        ? new Date(`${input.dateKey}T${trimmedMockTime}:00+07:00`).toISOString()
        : `${input.dateKey}T00:00:00+07:00`;
      const created: SuperadminIncome = {
        id: makeId("inc"),
        version: 1,
        ...input,
        recordedAt,
        timingBasis: hasMockExactTime ? "EXACT" : "DATE_ONLY",
        recordedBy: profile.fullName,
        status: "POSTED",
        voidReason: null,
      };
      setIncomes((prev) => [created, ...prev]);
      appendAudit({
        action: "CREATE",
        module: "Keuangan",
        entityName: `${CHANNEL_LABEL[created.channel]} · ${created.referenceLabel}`,
        summary: `Mencatat pemasukan ${formatRupiah(created.totalAmount)} dari kanal ${CHANNEL_LABEL[created.channel]}.`,
        changes: [
          {
            field: "Nominal",
            before: null,
            after: formatRupiah(created.totalAmount),
          },
          { field: "Jumlah item", before: null, after: `${created.quantity} pcs` },
          { field: "Metode bayar", before: null, after: created.paymentMethod },
        ],
      });
      return { ok: true, message: msg };
    },
    [
      isApiMode,
      incomeCategories,
      products,
      snackBoxes,
      resolveChannelId,
      runApiMutation,
      appendAudit,
      profile.fullName,
    ],
  );

  const updateIncome = useCallback(
    async (
      id: string,
      input: UpdateIncomeInput,
      targetRecord?: SuperadminIncome,
    ): Promise<ActionFeedback> => {
      const target = targetRecord ?? incomes.find((i) => i.id === id);
      if (!target) {
        return { ok: false, message: "Catatan pemasukan tidak ditemukan." };
      }
      if (target.status === "VOID") {
        return {
          ok: false,
          message: "Catatan yang sudah dibatalkan (Void) tidak dapat diubah.",
        };
      }
      const trimmedReason = input.reason.trim();
      if (trimmedReason.length < 5) {
        return {
          ok: false,
          message: "Alasan koreksi wajib diisi minimal 5 karakter.",
        };
      }
      const msg = "Koreksi catatan pemasukan berhasil disimpan.";

      if (isApiMode) {
        if (target.kind === "NON_SALE") {
          return runApiMutation(
            () =>
              patchSuperadminIncome(id, {
                version: target.version,
                reason: trimmedReason,
                category_id: input.categoryId ?? target.categoryId ?? undefined,
                transaction_date: input.dateKey,
                amount:
                  input.amount !== undefined
                    ? input.amount.toFixed(2)
                    : undefined,
                payment_method: input.paymentMethod,
                description: input.description ?? null,
              }),
            msg,
          );
        }
        return runApiMutation(
          () =>
            patchSuperadminSale(id, {
              version: target.version,
              reason: trimmedReason,
              transaction_date: input.dateKey,
              payment_method: input.paymentMethod,
              customer_name: input.customerName ?? null,
              customer_whatsapp: input.customerWhatsapp ?? null,
              ...(target.channel === "TRANSMART"
                ? { branch_id: input.branchId ?? null }
                : {}),
            }),
          msg,
        );
      }

      const matchedCat = incomeCategories.find((c) => c.id === input.categoryId);
      setIncomes((prev) =>
        prev.map((i) =>
          i.id === id
            ? {
                ...i,
                dateKey: input.dateKey,
                paymentMethod: input.paymentMethod,
                ...(i.kind === "NON_SALE"
                  ? {
                      categoryId: input.categoryId ?? i.categoryId,
                      referenceLabel: matchedCat?.name ?? i.referenceLabel,
                      totalAmount: input.amount ?? i.totalAmount,
                      itemsSummary: input.description ?? i.itemsSummary,
                    }
                  : {
                      customerName: input.customerName ?? i.customerName,
                      customerWhatsapp:
                        input.customerWhatsapp ?? i.customerWhatsapp,
                      branchId:
                        i.channel === "TRANSMART"
                          ? (input.branchId ?? i.branchId)
                          : i.branchId,
                      branchName:
                        i.channel === "TRANSMART"
                          ? (input.branchName ?? i.branchName)
                          : i.branchName,
                      referenceLabel:
                        i.channel === "TRANSMART"
                          ? (input.branchName ?? i.referenceLabel)
                          : (input.customerName?.trim() || i.referenceLabel),
                    }),
                version: i.version + 1,
              }
            : i,
        ),
      );
      appendAudit({
        action: "UPDATE",
        module: "Keuangan",
        entityName: `${CHANNEL_LABEL[target.channel]} · ${target.referenceLabel}`,
        summary: `Mengoreksi catatan pemasukan (${target.kind === "SALE" ? "Penjualan" : "Non-Penjualan"}).`,
        changes: [
          { field: "Tanggal", before: target.dateKey, after: input.dateKey },
          {
            field: "Metode bayar",
            before: target.paymentMethod,
            after: input.paymentMethod,
          },
        ],
        reason: trimmedReason,
      });
      return { ok: true, message: msg };
    },
    [incomes, incomeCategories, isApiMode, runApiMutation, appendAudit],
  );

  const voidIncome = useCallback(
    async (
      id: string,
      reason: string,
      targetRecord?: SuperadminIncome,
    ): Promise<ActionFeedback> => {
      const target = targetRecord ?? incomes.find((i) => i.id === id);
      if (!target) {
        return { ok: false, message: "Catatan pemasukan tidak ditemukan." };
      }
      if (target.status === "VOID") {
        return { ok: false, message: "Catatan ini sudah dibatalkan (Void)." };
      }
      const trimmedReason = reason.trim();
      if (trimmedReason.length < 5) {
        return {
          ok: false,
          message: "Alasan pembatalan wajib diisi minimal 5 karakter.",
        };
      }
      const msg = `Catatan pemasukan ${formatRupiah(target.totalAmount)} dibatalkan (Void).`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            postVoidSaleOrIncome(
              target.kind,
              id,
              target.version,
              trimmedReason,
            ),
          msg,
        );
      }

      setIncomes((prev) =>
        prev.map((i) =>
          i.id === id
            ? {
                ...i,
                status: "VOID",
                voidReason: trimmedReason,
                version: i.version + 1,
              }
            : i,
        ),
      );
      appendAudit({
        action: "VOID",
        module: "Keuangan",
        entityName: `${CHANNEL_LABEL[target.channel]} · ${target.referenceLabel}`,
        summary: `Membatalkan (Void) catatan pemasukan sebesar ${formatRupiah(target.totalAmount)}.`,
        changes: [
          {
            field: "Status catatan",
            before: "Aktif (Posted)",
            after: "Dibatalkan (Void)",
          },
        ],
        reason: trimmedReason,
      });
      return { ok: true, message: msg };
    },
    [incomes, isApiMode, runApiMutation, appendAudit],
  );

  const createExpense = useCallback(
    async (input: CreateExpenseInput): Promise<ActionFeedback> => {
      const msg = `Pengeluaran ${formatRupiah(input.amount)} berhasil dicatat.`;

      if (isApiMode) {
        const matchedCat = expenseCategories.find(
          (c) =>
            c.id === input.category ||
            c.name.toLowerCase() === input.category.toLowerCase(),
        );
        return runApiMutation(
          () =>
            postSuperadminExpense({
              category_id: matchedCat?.id ?? expenseCategories[0]?.id ?? "",
              transaction_date: input.dateKey,
              amount: input.amount,
              payment_method: input.paymentMethod ?? "TRANSFER",
              period_id: input.periodId ?? null,
              branch_id: input.branchId ?? null,
              description: input.notes,
            }),
          msg,
        );
      }

      const created: SuperadminExpense = {
        id: makeId("exp"),
        version: 1,
        ...input,
        recordedAt: nowWibIso(),
        recordedBy: profile.fullName,
        status: "POSTED",
        voidReason: null,
      };
      setExpenses((prev) => [created, ...prev]);
      const scopeTarget = created.eventName
        ? `Event: ${created.eventName}`
        : created.branchName
          ? `Transmart: ${created.branchName}`
          : "Umum (Central Kitchen)";
      appendAudit({
        action: "CREATE",
        module: "Keuangan",
        entityName: `Pengeluaran · ${created.category}`,
        summary: `Mencatat pengeluaran ${created.category} (${scopeTarget}) sebesar ${formatRupiah(created.amount)}.`,
        changes: [
          { field: "Nominal", before: null, after: formatRupiah(created.amount) },
          { field: "Kategori", before: null, after: created.category },
          { field: "Cakupan", before: null, after: scopeTarget },
        ],
      });
      return { ok: true, message: msg };
    },
    [isApiMode, expenseCategories, runApiMutation, appendAudit, profile.fullName],
  );

  const updateExpense = useCallback(
    async (
      id: string,
      input: UpdateExpenseInput,
      targetRecord?: SuperadminExpense,
    ): Promise<ActionFeedback> => {
      const target = targetRecord ?? expenses.find((e) => e.id === id);
      if (!target) {
        return { ok: false, message: "Catatan pengeluaran tidak ditemukan." };
      }
      if (target.status === "VOID") {
        return {
          ok: false,
          message: "Catatan yang sudah dibatalkan (Void) tidak dapat diubah.",
        };
      }
      const trimmedReason = input.reason.trim();
      if (trimmedReason.length < 5) {
        return {
          ok: false,
          message: "Alasan koreksi wajib diisi minimal 5 karakter.",
        };
      }
      const matchedCat = expenseCategories.find(
        (c) =>
          c.id === input.category ||
          c.name.toLowerCase() === input.category.toLowerCase(),
      );
      const msg = `Koreksi pengeluaran ${formatRupiah(input.amount)} berhasil disimpan.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminExpense(id, {
              version: target.version,
              reason: trimmedReason,
              category_id: matchedCat?.id ?? target.categoryId ?? undefined,
              transaction_date: input.dateKey,
              amount: input.amount.toFixed(2),
              payment_method: input.paymentMethod,
              description: input.notes,
              period_id: input.periodId ?? null,
              branch_id: input.branchId ?? null,
            }),
          msg,
        );
      }

      setExpenses((prev) =>
        prev.map((e) =>
          e.id === id
            ? {
                ...e,
                dateKey: input.dateKey,
                categoryId: matchedCat?.id ?? e.categoryId,
                category: matchedCat?.name ?? input.category,
                amount: input.amount,
                paymentMethod: input.paymentMethod,
                periodId: input.periodId ?? null,
                eventName: input.eventName,
                branchId: input.branchId ?? null,
                branchName: input.branchName ?? null,
                notes: input.notes,
                version: e.version + 1,
              }
            : e,
        ),
      );
      appendAudit({
        action: "UPDATE",
        module: "Keuangan",
        entityName: `Pengeluaran · ${matchedCat?.name ?? input.category}`,
        summary: `Mengoreksi pengeluaran dari ${formatRupiah(target.amount)} menjadi ${formatRupiah(input.amount)}.`,
        changes: [
          {
            field: "Nominal",
            before: formatRupiah(target.amount),
            after: formatRupiah(input.amount),
          },
          { field: "Kategori", before: target.category, after: input.category },
        ],
        reason: trimmedReason,
      });
      return { ok: true, message: msg };
    },
    [expenses, expenseCategories, isApiMode, runApiMutation, appendAudit],
  );

  const voidExpense = useCallback(
    async (
      id: string,
      reason: string,
      targetRecord?: SuperadminExpense,
    ): Promise<ActionFeedback> => {
      const target = targetRecord ?? expenses.find((e) => e.id === id);
      if (!target) {
        return { ok: false, message: "Catatan pengeluaran tidak ditemukan." };
      }
      if (target.status === "VOID") {
        return { ok: false, message: "Catatan ini sudah dibatalkan (Void)." };
      }
      const trimmedReason = reason.trim();
      if (trimmedReason.length < 5) {
        return {
          ok: false,
          message: "Alasan pembatalan wajib diisi minimal 5 karakter.",
        };
      }
      const msg = `Catatan pengeluaran ${formatRupiah(target.amount)} dibatalkan (Void).`;

      if (isApiMode) {
        return runApiMutation(
          () => postVoidExpense(id, target.version, trimmedReason),
          msg,
        );
      }

      setExpenses((prev) =>
        prev.map((e) =>
          e.id === id
            ? {
                ...e,
                status: "VOID",
                voidReason: trimmedReason,
                version: e.version + 1,
              }
            : e,
        ),
      );
      appendAudit({
        action: "VOID",
        module: "Keuangan",
        entityName: `Pengeluaran · ${target.category}`,
        summary: `Membatalkan (Void) pengeluaran ${target.category} sebesar ${formatRupiah(target.amount)}.`,
        changes: [
          {
            field: "Status catatan",
            before: "Aktif (Posted)",
            after: "Dibatalkan (Void)",
          },
        ],
        reason: trimmedReason,
      });
      return { ok: true, message: msg };
    },
    [expenses, isApiMode, runApiMutation, appendAudit],
  );

  // --- EVENTS & SPG ---
  const createEvent = useCallback(
    async (input: CreateEventInput): Promise<ActionFeedback> => {
      const msg = `Event "${input.name}" berhasil ditambahkan.`;

      if (isApiMode) {
        return runApiMutation(async () => {
          const eventId = await postSuperadminEvent({
            name: input.name,
            description: input.description,
            image_url: input.imageUrl,
            is_published: input.isPublished,
          });
          if (eventId) {
            await postSuperadminEventPeriod({
              event_id: eventId,
              starts_at: `${input.firstPeriodStartsAt}T00:00:00+07:00`,
              ends_at: `${nextDayIso(input.firstPeriodEndsAt)}T00:00:00+07:00`,
              location: input.firstPeriodLocation,
            });
          }
        }, msg);
      }

      const now = nowWibIso();
      const created: SuperadminEvent = {
        id: makeId("evt"),
        version: 1,
        name: input.name,
        description: input.description,
        imageUrl: input.imageUrl,
        isPublished: input.isPublished,
        updatedAt: now,
        periods: [
          {
            id: makeId("per"),
            version: 1,
            startsAt: `${input.firstPeriodStartsAt}T00:00:00+07:00`,
            endsAt: `${nextDayIso(input.firstPeriodEndsAt)}T00:00:00+07:00`,
            location: input.firstPeriodLocation,
            assignments: [],
          },
        ],
      };
      setEvents((prev) => [created, ...prev]);
      appendAudit({
        action: "CREATE",
        module: "Event & SPG",
        entityName: created.name,
        summary: `Menambahkan event "${created.name}" dengan 1 periode jadwal awal.`,
        changes: [
          {
            field: "Lokasi periode",
            before: null,
            after: input.firstPeriodLocation,
          },
        ],
      });
      return { ok: true, message: msg };
    },
    [isApiMode, runApiMutation, appendAudit],
  );

  const updateEvent = useCallback(
    async (id: string, input: UpdateEventInput): Promise<ActionFeedback> => {
      const target = events.find((e) => e.id === id);
      if (!target) return { ok: false, message: "Event tidak ditemukan." };
      const msg = `Perubahan event "${input.name}" berhasil disimpan.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminEvent(id, {
              name: input.name,
              description: input.description,
              image_url: input.imageUrl,
              is_published: input.isPublished,
              version: target.version,
            }),
          msg,
        );
      }

      setEvents((prev) =>
        prev.map((e) =>
          e.id === id
            ? { ...e, ...input, version: e.version + 1, updatedAt: nowWibIso() }
            : e,
        ),
      );
      appendAudit({
        action: "UPDATE",
        module: "Event & SPG",
        entityName: input.name,
        summary: `Memperbarui informasi event "${input.name}".`,
        changes: [
          { field: "Nama event", before: target.name, after: input.name },
        ],
      });
      return { ok: true, message: msg };
    },
    [events, isApiMode, runApiMutation, appendAudit],
  );

  const toggleEventVisibility = useCallback(
    async (id: string): Promise<ActionFeedback> => {
      const target = events.find((e) => e.id === id);
      if (!target) return { ok: false, message: "Event tidak ditemukan." };
      const next = !target.isPublished;
      const msg = `Event "${target.name}" kini ${next ? "ditampilkan" : "disembunyikan"} di Landing Page.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminEvent(id, {
              is_published: next,
              version: target.version,
            }),
          msg,
        );
      }

      setEvents((prev) =>
        prev.map((e) =>
          e.id === id
            ? {
                ...e,
                isPublished: next,
                version: e.version + 1,
                updatedAt: nowWibIso(),
              }
            : e,
        ),
      );
      appendAudit({
        action: "VISIBILITY",
        module: "Event & SPG",
        entityName: target.name,
        summary: `${next ? "Menampilkan" : "Menyembunyikan"} event "${target.name}" di Landing Page (operasional SPG tetap berjalan).`,
        changes: [
          {
            field: "Visibilitas",
            before: target.isPublished ? "Ditampilkan" : "Disembunyikan",
            after: next ? "Ditampilkan" : "Disembunyikan",
          },
        ],
      });
      return { ok: true, message: msg };
    },
    [events, isApiMode, runApiMutation, appendAudit],
  );

  const addEventPeriod = useCallback(
    async (
      eventId: string,
      input: AddEventPeriodInput,
    ): Promise<ActionFeedback> => {
      const target = events.find((e) => e.id === eventId);
      if (!target) return { ok: false, message: "Event tidak ditemukan." };
      const msg = `Periode baru ditambahkan ke "${target.name}".`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            postSuperadminEventPeriod({
              event_id: eventId,
              starts_at: `${input.startsAt}T00:00:00+07:00`,
              ends_at: `${nextDayIso(input.endsAt)}T00:00:00+07:00`,
              location: input.location,
            }),
          msg,
        );
      }

      const newPeriod = {
        id: makeId("per"),
        version: 1,
        startsAt: `${input.startsAt}T00:00:00+07:00`,
        endsAt: `${nextDayIso(input.endsAt)}T00:00:00+07:00`,
        location: input.location,
        assignments: [],
      };
      setEvents((prev) =>
        prev.map((e) =>
          e.id === eventId
            ? {
                ...e,
                periods: [newPeriod, ...e.periods],
                version: e.version + 1,
                updatedAt: nowWibIso(),
              }
            : e,
        ),
      );
      appendAudit({
        action: "CREATE",
        module: "Event & SPG",
        entityName: `${target.name} · Periode Baru`,
        summary: `Menambahkan periode jadwal baru (${input.startsAt} s.d. ${input.endsAt}) pada event "${target.name}".`,
        changes: [{ field: "Lokasi", before: null, after: input.location }],
      });
      return { ok: true, message: msg };
    },
    [events, isApiMode, runApiMutation, appendAudit],
  );

  const deleteEvent = useCallback(
    async (eventId: string, reason: string): Promise<ActionFeedback> => {
      const targetEvent = events.find((e) => e.id === eventId);
      if (!targetEvent) {
        return { ok: false, message: "Event tidak ditemukan." };
      }
      const trimmedReason = reason.trim();
      if (trimmedReason.length < 5) {
        return {
          ok: false,
          message: "Alasan penghapusan wajib diisi minimal 5 karakter.",
        };
      }
      const hasTx = targetEvent.periods.some((p) =>
        p.assignments.some((a) => a.salesCount > 0 || a.revenue > 0),
      );
      if (hasTx) {
        return {
          ok: false,
          message:
            "Event ini sudah memiliki riwayat transaksi sehingga tidak dapat dihapus permanen. Sembunyikan event dari Landing Page untuk menonaktifkannya secara aman.",
        };
      }
      const msg = `Event "${targetEvent.name}" beserta seluruh periode terkait berhasil dihapus.`;
      if (isApiMode) {
        return runApiMutation(
          () => deleteSuperadminEvent(eventId, trimmedReason),
          msg,
        );
      }

      const periodIds = new Set(targetEvent.periods.map((p) => p.id));
      setEvents((prev) => prev.filter((e) => e.id !== eventId));
      setDailyStocks((prev) => prev.filter((s) => !periodIds.has(s.periodId)));
      setStockDeliveries((prev) =>
        prev.filter((d) => !periodIds.has(d.periodId)),
      );
      setFeedbackLinks((prev) =>
        prev.filter((fl) => !periodIds.has(fl.periodId)),
      );
      appendAudit({
        action: "DELETE",
        module: "Event & SPG",
        entityName: targetEvent.name,
        summary: `Menghapus permanen event "${targetEvent.name}" (tanpa riwayat transaksi).`,
        changes: [
          {
            field: "Event",
            before: `${targetEvent.name} (${targetEvent.periods.length} periode)`,
            after: "Dihapus permanen",
          },
        ],
        reason: trimmedReason,
      });
      return { ok: true, message: msg };
    },
    [events, isApiMode, runApiMutation, appendAudit],
  );

  const deleteEventPeriod = useCallback(
    async (
      eventId: string,
      periodId: string,
      reason: string,
    ): Promise<ActionFeedback> => {
      const targetEvent = events.find((e) => e.id === eventId);
      const targetPeriod = targetEvent?.periods.find((p) => p.id === periodId);
      if (!targetEvent || !targetPeriod) {
        return { ok: false, message: "Periode event tidak ditemukan." };
      }
      const trimmedReason = reason.trim();
      if (trimmedReason.length < 5) {
        return {
          ok: false,
          message: "Alasan penghapusan periode wajib diisi minimal 5 karakter.",
        };
      }
      const msg = `Periode event "${targetEvent.name}" (${targetPeriod.location}) dan seluruh data turunannya berhasil dihapus.`;

      if (isApiMode) {
        return runApiMutation(
          () => deleteSuperadminEventPeriod(periodId, trimmedReason),
          msg,
        );
      }

      setEvents((prev) =>
        prev.map((e) =>
          e.id === eventId
            ? {
                ...e,
                periods: e.periods.filter((p) => p.id !== periodId),
                updatedAt: nowWibIso(),
              }
            : e,
        ),
      );
      setDailyStocks((prev) => prev.filter((s) => s.periodId !== periodId));
      setStockDeliveries((prev) => prev.filter((d) => d.periodId !== periodId));
      setFeedbackLinks((prev) => prev.filter((fl) => fl.periodId !== periodId));
      setIncomes((prev) => prev.filter((inc) => inc.periodId !== periodId));
      setExpenses((prev) => prev.filter((exp) => exp.periodId !== periodId));
      appendAudit({
        action: "DELETE",
        module: "Event & SPG",
        entityName: `${targetEvent.name} · ${targetPeriod.location}`,
        summary: `Menghapus permanen (cascade) periode event "${targetEvent.name}" beserta penugasan SPG, stok harian, QR, dan transaksi periode tersebut.`,
        changes: [
          {
            field: "Periode",
            before: `${targetPeriod.startsAt.slice(0, 10)} s.d. ${targetPeriod.endsAt.slice(0, 10)} · ${targetPeriod.location}`,
            after: "Dihapus permanen (cascade)",
          },
        ],
        reason: trimmedReason,
      });
      return { ok: true, message: msg };
    },
    [events, isApiMode, runApiMutation, appendAudit],
  );

  const updateEventPeriod = useCallback(
    async (
      eventId: string,
      periodId: string,
      input: AddEventPeriodInput,
    ): Promise<ActionFeedback> => {
      const targetEvent = events.find((e) => e.id === eventId);
      const targetPeriod = targetEvent?.periods.find((p) => p.id === periodId);
      if (!targetEvent || !targetPeriod) {
        return { ok: false, message: "Periode event tidak ditemukan." };
      }
      const msg = `Periode event "${targetEvent.name}" berhasil diperbarui.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminEventPeriod(periodId, {
              version: targetPeriod.version,
              starts_at: `${input.startsAt}T00:00:00+07:00`,
              ends_at: `${nextDayIso(input.endsAt)}T00:00:00+07:00`,
              location: input.location,
            }),
          msg,
        );
      }

      setEvents((prev) =>
        prev.map((e) =>
          e.id === eventId
            ? {
                ...e,
                periods: e.periods.map((p) =>
                  p.id === periodId
                    ? {
                        ...p,
                        startsAt: `${input.startsAt}T00:00:00+07:00`,
                        endsAt: `${nextDayIso(input.endsAt)}T00:00:00+07:00`,
                        location: input.location,
                        version: p.version + 1,
                      }
                    : p,
                ),
                updatedAt: nowWibIso(),
              }
            : e,
        ),
      );
      appendAudit({
        action: "UPDATE",
        module: "Event & SPG",
        entityName: `${targetEvent.name} · Periode`,
        summary: `Memperbarui jadwal/lokasi periode event "${targetEvent.name}".`,
        changes: [
          {
            field: "Lokasi",
            before: targetPeriod.location,
            after: input.location,
          },
          {
            field: "Jadwal",
            before: `${targetPeriod.startsAt.slice(0, 10)} s.d. ${targetPeriod.endsAt.slice(0, 10)}`,
            after: `${input.startsAt} s.d. ${input.endsAt}`,
          },
        ],
      });
      return { ok: true, message: msg };
    },
    [events, isApiMode, runApiMutation, appendAudit],
  );

  const assignSpgToPeriod = useCallback(
    async (
      eventId: string,
      periodId: string,
      userId: string,
      range?: UpdateEventAssignmentInput,
    ): Promise<ActionFeedback> => {
      const evt = events.find((e) => e.id === eventId);
      const period = evt?.periods.find((p) => p.id === periodId);
      const spg = users.find((u) => u.id === userId && u.role === "SPG");
      if (!evt || !period || !spg) {
        return {
          ok: false,
          message: "Event, periode, atau SPG tidak ditemukan.",
        };
      }
      if (!spg.isActive) {
        return {
          ok: false,
          message: `Akun SPG "${spg.fullName}" sedang nonaktif.`,
        };
      }
      if (period.assignments.some((a) => a.userId === userId)) {
        return {
          ok: false,
          message: `${spg.fullName} sudah ditugaskan pada periode ini.`,
        };
      }
      const msg = `${spg.fullName} berhasil ditugaskan ke "${evt.name}".`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            postSuperadminEventAssignment({
              period_id: periodId,
              user_id: userId,
              ...(range?.startsAt
                ? { starts_at: `${range.startsAt}T00:00:00+07:00` }
                : {}),
              ...(range?.endsAt
                ? { ends_at: `${nextDayIso(range.endsAt)}T00:00:00+07:00` }
                : {}),
            }),
          msg,
        );
      }

      const newAssignment = {
        id: makeId("asg"),
        version: 1,
        userId: spg.id,
        spgName: spg.fullName,
        startsAt: range?.startsAt
          ? `${range.startsAt}T00:00:00+07:00`
          : period.startsAt,
        endsAt: range?.endsAt
          ? `${nextDayIso(range.endsAt)}T00:00:00+07:00`
          : period.endsAt,
        salesCount: 0,
        itemsSold: 0,
        revenue: 0,
        remainingStockPcs: 0,
        pendingConfirmations: 0,
      };
      setEvents((prev) =>
        prev.map((e) =>
          e.id === eventId
            ? {
                ...e,
                periods: e.periods.map((p) =>
                  p.id === periodId
                    ? { ...p, assignments: [...p.assignments, newAssignment] }
                    : p,
                ),
                updatedAt: nowWibIso(),
              }
            : e,
        ),
      );
      appendAudit({
        action: "ASSIGN",
        module: "Event & SPG",
        entityName: `${evt.name} · ${spg.fullName}`,
        summary: `Menugaskan SPG ${spg.fullName} ke event "${evt.name}".`,
        changes: [
          {
            field: "Penugasan SPG",
            before: "Belum ditugaskan",
            after: spg.fullName,
          },
        ],
      });
      return { ok: true, message: msg };
    },
    [events, users, isApiMode, runApiMutation, appendAudit],
  );

  const updateSpgAssignment = useCallback(
    async (
      eventId: string,
      periodId: string,
      assignmentId: string,
      input: UpdateEventAssignmentInput,
    ): Promise<ActionFeedback> => {
      const evt = events.find((e) => e.id === eventId);
      const period = evt?.periods.find((p) => p.id === periodId);
      const target = period?.assignments.find((a) => a.id === assignmentId);
      if (!evt || !period || !target) {
        return { ok: false, message: "Penugasan SPG tidak ditemukan." };
      }
      const msg = `Rentang tugas ${target.spgName} berhasil diperbarui.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminEventAssignment(assignmentId, {
              version: target.version ?? 1,
              starts_at: `${input.startsAt}T00:00:00+07:00`,
              ends_at: `${nextDayIso(input.endsAt)}T00:00:00+07:00`,
            }),
          msg,
        );
      }

      setEvents((prev) =>
        prev.map((e) =>
          e.id === eventId
            ? {
                ...e,
                periods: e.periods.map((p) =>
                  p.id === periodId
                    ? {
                        ...p,
                        assignments: p.assignments.map((a) =>
                          a.id === assignmentId
                            ? {
                                ...a,
                                startsAt: `${input.startsAt}T00:00:00+07:00`,
                                endsAt: `${nextDayIso(input.endsAt)}T00:00:00+07:00`,
                                version: (a.version ?? 1) + 1,
                              }
                            : a,
                        ),
                      }
                    : p,
                ),
                updatedAt: nowWibIso(),
              }
            : e,
        ),
      );
      appendAudit({
        action: "UPDATE",
        module: "Event & SPG",
        entityName: `${evt.name} · ${target.spgName}`,
        summary: `Memperbarui rentang shift SPG ${target.spgName} (${input.startsAt} s.d. ${input.endsAt}).`,
        changes: [
          {
            field: "Rentang shift",
            before: target.startsAt
              ? `${target.startsAt.slice(0, 10)} s.d. ${(target.endsAt ?? "").slice(0, 10)}`
              : "Penuh periode",
            after: `${input.startsAt} s.d. ${input.endsAt}`,
          },
        ],
      });
      return { ok: true, message: msg };
    },
    [events, isApiMode, runApiMutation, appendAudit],
  );

  const removeSpgAssignment = useCallback(
    async (
      eventId: string,
      periodId: string,
      assignmentId: string,
    ): Promise<ActionFeedback> => {
      const evt = events.find((e) => e.id === eventId);
      const period = evt?.periods.find((p) => p.id === periodId);
      const target = period?.assignments.find((a) => a.id === assignmentId);
      if (!evt || !period || !target) {
        return { ok: false, message: "Penugasan SPG tidak ditemukan." };
      }
      const msg = `Penugasan ${target.spgName} berhasil dicabut.`;

      if (isApiMode) {
        return runApiMutation(
          () => postRevokeEventAssignment(assignmentId, target.version ?? 1),
          msg,
        );
      }

      setEvents((prev) =>
        prev.map((e) =>
          e.id === eventId
            ? {
                ...e,
                periods: e.periods.map((p) =>
                  p.id === periodId
                    ? {
                        ...p,
                        assignments: p.assignments.filter(
                          (a) => a.id !== assignmentId,
                        ),
                      }
                    : p,
                ),
                updatedAt: nowWibIso(),
              }
            : e,
        ),
      );
      appendAudit({
        action: "DELETE",
        module: "Event & SPG",
        entityName: `${evt.name} · ${target.spgName}`,
        summary: `Mencabut penugasan SPG ${target.spgName} dari event "${evt.name}".`,
        changes: [
          { field: "Penugasan SPG", before: target.spgName, after: "Dicabut" },
        ],
      });
      return { ok: true, message: msg };
    },
    [events, isApiMode, runApiMutation, appendAudit],
  );

  // --- STOCK & DAILY STOCKS ---
  const dispatchStockBatch = useCallback(
    async (input: DispatchStockBatchInput): Promise<ActionFeedback> => {
      const evt = events.find((e) => e.id === input.eventId);
      const period = evt?.periods.find((p) => p.id === input.periodId);
      if (!evt || !period) {
        return { ok: false, message: "Event atau periode tidak ditemukan." };
      }
      if (input.items.length === 0) {
        return {
          ok: false,
          message: "Tambahkan minimal 1 produk untuk dikirim.",
        };
      }
      const totalPcs = input.items.reduce((s, item) => s + item.quantity, 0);
      const msg = `Kiriman ${input.items.length} varian (${totalPcs} pcs) untuk ${input.targetDate} berhasil dicatat.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            postSuperadminStockDelivery({
              period_id: input.periodId,
              target_date: input.targetDate,
              dispatch_note: input.dispatchNote,
              items: input.items.map((i) => ({
                product_id: i.productId,
                quantity: i.quantity,
              })),
            }),
          msg,
        );
      }

      const createdItems: SuperadminStockDelivery[] = [];
      for (const line of input.items) {
        const prod = products.find((p) => p.id === line.productId);
        if (!prod) continue;
        createdItems.push({
          id: makeId("stk"),
          version: 1,
          eventId: evt.id,
          eventName: evt.name,
          periodId: period.id,
          periodLabel: period.location.split(",")[0] ?? period.location,
          targetDate: input.targetDate,
          productId: prod.id,
          productName: prod.name,
          dispatchedQty: line.quantity,
          reportedQty: null,
          status: "IN_TRANSIT",
          spgName: input.spgName || "SPG Bertugas",
          sentAt: nowWibIso(),
          confirmedAt: null,
          dispatchNote: input.dispatchNote,
          reviewNote: null,
          cancelReason: null,
        });
      }
      setStockDeliveries((prev) => [...createdItems, ...prev]);
      setDailyStocks((prev) => {
        const next = [...prev];
        for (const created of createdItems) {
          const idx = next.findIndex(
            (ds) =>
              ds.periodId === created.periodId &&
              ds.stockDate === created.targetDate &&
              ds.productId === created.productId,
          );
          if (idx >= 0) {
            next[idx] = {
              ...next[idx],
              initialStock: next[idx].initialStock + created.dispatchedQty,
              inTransitQty: next[idx].inTransitQty + created.dispatchedQty,
              version: next[idx].version + 1,
            };
          } else {
            const prod = products.find((p) => p.id === created.productId);
            next.unshift({
              id: makeId("ds"),
              version: 1,
              eventId: evt.id,
              eventName: evt.name,
              periodId: period.id,
              periodLocation: created.periodLabel,
              stockDate: created.targetDate,
              productId: created.productId,
              productName: created.productName,
              categoryName: prod?.categoryLabel ?? "Produk",
              initialStock: created.dispatchedQty,
              realTimeStock: 0,
              receivedStock: 0,
              inTransitQty: created.dispatchedQty,
              needsReviewQty: 0,
              soldQty: 0,
              manualAdjustment: 0,
              sellThroughPct: null,
            });
          }
        }
        return next;
      });
      appendAudit({
        action: "DISPATCH",
        module: "Stok",
        entityName: `${evt.name} · ${input.targetDate}`,
        summary: `Mengirim ${createdItems.length} produk (${totalPcs} pcs) ke booth ${evt.name} untuk tanggal ${input.targetDate}.`,
        changes: createdItems.slice(0, 5).map((item) => ({
          field: item.productName,
          before: null,
          after: `${item.dispatchedQty} pcs`,
        })),
      });
      return { ok: true, message: msg };
    },
    [events, products, isApiMode, runApiMutation, appendAudit],
  );

  const confirmDeliveryByOwner = useCallback(
    async (deliveryId: string, reason: string): Promise<ActionFeedback> => {
      const target = stockDeliveries.find((d) => d.id === deliveryId);
      if (!target) {
        return { ok: false, message: "Data kiriman stok tidak ditemukan." };
      }
      if (target.status !== "IN_TRANSIT") {
        return {
          ok: false,
          message:
            "Hanya kiriman berstatus Menunggu SPG (IN_TRANSIT) yang dapat dikonfirmasi.",
        };
      }
      const trimmedReason = reason.trim();
      if (trimmedReason.length < 5) {
        return {
          ok: false,
          message: "Alasan konfirmasi Owner wajib diisi minimal 5 karakter.",
        };
      }
      const msg = `Kiriman ${target.dispatchedQty} pcs ${target.productName} dikonfirmasi diterima oleh Owner.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            postConfirmDeliveryItemByOwner(
              deliveryId,
              target.version,
              trimmedReason,
            ),
          msg,
        );
      }

      setStockDeliveries((prev) =>
        prev.map((d) =>
          d.id === deliveryId
            ? {
                ...d,
                status: "RECEIVED",
                confirmedAt: nowWibIso(),
                version: d.version + 1,
              }
            : d,
        ),
      );
      setDailyStocks((prev) =>
        prev.map((ds) =>
          ds.periodId === target.periodId &&
          ds.stockDate === target.targetDate &&
          ds.productId === target.productId
            ? {
                ...ds,
                realTimeStock: ds.realTimeStock + target.dispatchedQty,
                receivedStock: ds.receivedStock + target.dispatchedQty,
                inTransitQty: Math.max(0, ds.inTransitQty - target.dispatchedQty),
                version: ds.version + 1,
              }
            : ds,
        ),
      );
      appendAudit({
        action: "STATUS",
        module: "Stok",
        entityName: `${target.productName} · ${target.eventName}`,
        summary: `Owner mengonfirmasi penerimaan ${target.dispatchedQty} pcs ${target.productName} (${target.targetDate}).`,
        changes: [
          {
            field: "Status kiriman",
            before: "Menunggu SPG",
            after: "Diterima (Konfirmasi Owner)",
          },
        ],
        reason: trimmedReason,
      });
      return { ok: true, message: msg };
    },
    [stockDeliveries, isApiMode, runApiMutation, appendAudit],
  );

  const rescheduleDeliveryItem = useCallback(
    async (
      deliveryId: string,
      targetDate: string,
      reason: string,
    ): Promise<ActionFeedback> => {
      const target = stockDeliveries.find((d) => d.id === deliveryId);
      if (!target) {
        return { ok: false, message: "Data kiriman stok tidak ditemukan." };
      }
      if (target.status !== "IN_TRANSIT" && target.status !== "NEEDS_REVIEW") {
        return {
          ok: false,
          message: "Hanya kiriman pending yang dapat dipindahkan tanggalnya.",
        };
      }
      const trimmedReason = reason.trim();
      if (trimmedReason.length < 5) {
        return {
          ok: false,
          message: "Alasan pindah tanggal wajib diisi minimal 5 karakter.",
        };
      }
      const msg = `Tanggal target ${target.productName} dipindahkan ke ${targetDate}.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            postRescheduleDeliveryItem(
              deliveryId,
              target.version,
              targetDate,
              trimmedReason,
            ),
          msg,
        );
      }

      setStockDeliveries((prev) =>
        prev.map((d) =>
          d.id === deliveryId
            ? { ...d, targetDate, version: d.version + 1 }
            : d,
        ),
      );
      appendAudit({
        action: "UPDATE",
        module: "Stok",
        entityName: `${target.productName} · ${target.eventName}`,
        summary: `Memindahkan target tanggal kiriman ${target.productName} dari ${target.targetDate} ke ${targetDate}.`,
        changes: [
          { field: "Tanggal target", before: target.targetDate, after: targetDate },
        ],
        reason: trimmedReason,
      });
      return { ok: true, message: msg };
    },
    [stockDeliveries, isApiMode, runApiMutation, appendAudit],
  );

  const correctDailyStock = useCallback(
    async (
      dailyStockId: string,
      input: CorrectDailyStockInput,
    ): Promise<ActionFeedback> => {
      const target = dailyStocks.find((ds) => ds.id === dailyStockId);
      if (!target) {
        return { ok: false, message: "Data stok harian tidak ditemukan." };
      }
      const trimmedReason = input.reason.trim();
      if (trimmedReason.length < 5) {
        return {
          ok: false,
          message: "Alasan koreksi stok wajib diisi minimal 5 karakter.",
        };
      }
      const msg = `Koreksi stok harian ${target.productName} (${target.stockDate}) berhasil disimpan.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            postSuperadminCorrectDailyStock(dailyStockId, {
              version: target.version,
              initial_stock: input.initialStock,
              real_time_stock: input.realTimeStock,
              reason: trimmedReason,
            }),
          msg,
        );
      }

      const nextInitial = input.initialStock ?? target.initialStock;
      const nextAvailable = input.realTimeStock ?? target.realTimeStock;
      const deltaAvail = nextAvailable - target.realTimeStock;
      setDailyStocks((prev) =>
        prev.map((ds) =>
          ds.id === dailyStockId
            ? {
                ...ds,
                initialStock: nextInitial,
                realTimeStock: nextAvailable,
                manualAdjustment: ds.manualAdjustment + deltaAvail,
                version: ds.version + 1,
              }
            : ds,
        ),
      );
      appendAudit({
        action: "UPDATE",
        module: "Stok",
        entityName: `${target.productName} · ${target.stockDate}`,
        summary: `Koreksi saldo stok harian ${target.productName} di ${target.eventName}.`,
        changes: [
          {
            field: "Alokasi awal",
            before: `${target.initialStock} pcs`,
            after: `${nextInitial} pcs`,
          },
          {
            field: "Stok tersedia (sisa)",
            before: `${target.realTimeStock} pcs`,
            after: `${nextAvailable} pcs`,
          },
        ],
        reason: trimmedReason,
      });
      return { ok: true, message: msg };
    },
    [dailyStocks, isApiMode, runApiMutation, appendAudit],
  );

  const loadDailyStockHistory = useCallback(
    async (dailyStockId: string): Promise<SuperadminDailyStockHistoryItem[]> => {
      if (isApiMode) {
        return fetchSuperadminDailyStockHistory(dailyStockId);
      }
      const target = dailyStocks.find((ds) => ds.id === dailyStockId);
      if (!target) return [];
      return [
        {
          id: `${dailyStockId}-h1`,
          dailyStockId,
          action: "DELIVERY_DISPATCH",
          initialBefore: 0,
          initialAfter: target.initialStock,
          availableBefore: 0,
          availableAfter: 0,
          actorUsername: profile.username,
          reason: "Pengiriman stok pagi ke booth event (mode mock)",
          occurredAt: `${target.stockDate}T08:00:00+07:00`,
        },
        {
          id: `${dailyStockId}-h2`,
          dailyStockId,
          action: "DELIVERY_RECEIVE",
          initialBefore: target.initialStock,
          initialAfter: target.initialStock,
          availableBefore: 0,
          availableAfter: target.receivedStock,
          actorUsername: "spg",
          reason: "Konfirmasi penerimaan barang di booth",
          occurredAt: `${target.stockDate}T08:30:00+07:00`,
        },
      ];
    },
    [isApiMode, dailyStocks, profile.username],
  );

  // --- MASTER REFERENSI (KATEGORI & MITRA/CABANG KONSINYASI) ---
  const createProductCategory = useCallback(
    async (name: string): Promise<ActionFeedback> => {
      const trimmed = name.trim();
      const msg = `Kategori produk "${trimmed}" berhasil ditambahkan.`;
      if (isApiMode) {
        return runApiMutation(
          () => postSuperadminProductCategory({ name: trimmed, is_active: true }),
          msg,
        );
      }
      setProductCategories((prev) => [
        ...prev,
        { id: makeId("pcat"), version: 1, name: trimmed, isActive: true },
      ]);
      return { ok: true, message: msg };
    },
    [isApiMode, runApiMutation],
  );

  const updateProductCategory = useCallback(
    async (
      id: string,
      input: { name?: string; isActive?: boolean },
    ): Promise<ActionFeedback> => {
      const target = productCategories.find((c) => c.id === id);
      if (!target) {
        return { ok: false, message: "Kategori produk tidak ditemukan." };
      }
      const msg = `Kategori produk "${input.name?.trim() || target.name}" berhasil diperbarui.`;
      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminProductCategory(id, {
              version: target.version,
              name: input.name?.trim(),
              is_active: input.isActive,
            }),
          msg,
        );
      }
      setProductCategories((prev) =>
        prev.map((c) =>
          c.id === id
            ? {
                ...c,
                name: input.name?.trim() ?? c.name,
                isActive: input.isActive ?? c.isActive,
                version: c.version + 1,
              }
            : c,
        ),
      );
      return { ok: true, message: msg };
    },
    [productCategories, isApiMode, runApiMutation],
  );

  const deleteProductCategory = useCallback(
    async (id: string): Promise<ActionFeedback> => {
      const target = productCategories.find((c) => c.id === id);
      if (!target) {
        return { ok: false, message: "Kategori produk tidak ditemukan." };
      }
      const msg = `Kategori produk "${target.name}" berhasil dihapus.`;
      if (isApiMode) {
        return runApiMutation(() => deleteSuperadminProductCategory(id), msg);
      }
      setProductCategories((prev) => prev.filter((c) => c.id !== id));
      return { ok: true, message: msg };
    },
    [productCategories, isApiMode, runApiMutation],
  );

  const createExpenseCategory = useCallback(
    async (input: {
      name: string;
      reportTreatment: ExpenseReportTreatment;
    }): Promise<ActionFeedback> => {
      const trimmed = input.name.trim();
      const msg = `Kategori pengeluaran "${trimmed}" berhasil ditambahkan.`;
      if (isApiMode) {
        return runApiMutation(
          () =>
            postSuperadminExpenseCategory({
              name: trimmed,
              report_treatment:
                input.reportTreatment === "UNCLASSIFIED"
                  ? null
                  : input.reportTreatment,
              is_active: true,
            }),
          msg,
        );
      }
      setExpenseCategories((prev) => [
        ...prev,
        {
          id: makeId("ecat"),
          version: 1,
          name: trimmed,
          reportTreatment: input.reportTreatment,
          isActive: true,
        },
      ]);
      return { ok: true, message: msg };
    },
    [isApiMode, runApiMutation],
  );

  const updateExpenseCategory = useCallback(
    async (
      id: string,
      input: {
        name?: string;
        reportTreatment?: ExpenseReportTreatment;
        isActive?: boolean;
      },
    ): Promise<ActionFeedback> => {
      const target = expenseCategories.find((c) => c.id === id);
      if (!target) {
        return { ok: false, message: "Kategori pengeluaran tidak ditemukan." };
      }
      const msg = `Kategori pengeluaran "${input.name?.trim() || target.name}" berhasil diperbarui.`;
      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminExpenseCategory(id, {
              version: target.version,
              name: input.name?.trim(),
              report_treatment:
                input.reportTreatment === undefined
                  ? undefined
                  : input.reportTreatment === "UNCLASSIFIED"
                    ? null
                    : input.reportTreatment,
              is_active: input.isActive,
            }),
          msg,
        );
      }
      setExpenseCategories((prev) =>
        prev.map((c) =>
          c.id === id
            ? {
                ...c,
                name: input.name?.trim() ?? c.name,
                reportTreatment: input.reportTreatment ?? c.reportTreatment,
                isActive: input.isActive ?? c.isActive,
                version: c.version + 1,
              }
            : c,
        ),
      );
      return { ok: true, message: msg };
    },
    [expenseCategories, isApiMode, runApiMutation],
  );

  const createIncomeCategory = useCallback(
    async (input: {
      name: string;
      incomeClass: IncomeClass;
    }): Promise<ActionFeedback> => {
      const trimmed = input.name.trim();
      const msg = `Kategori pemasukan "${trimmed}" berhasil ditambahkan.`;
      if (isApiMode) {
        return runApiMutation(
          () =>
            postSuperadminIncomeCategory({
              name: trimmed,
              income_class: input.incomeClass,
              is_active: true,
            }),
          msg,
        );
      }
      setIncomeCategories((prev) => [
        ...prev,
        {
          id: makeId("icat"),
          version: 1,
          name: trimmed,
          incomeClass: input.incomeClass,
          isActive: true,
        },
      ]);
      return { ok: true, message: msg };
    },
    [isApiMode, runApiMutation],
  );

  const updateIncomeCategory = useCallback(
    async (
      id: string,
      input: { name?: string; incomeClass?: IncomeClass; isActive?: boolean },
    ): Promise<ActionFeedback> => {
      const target = incomeCategories.find((c) => c.id === id);
      if (!target) {
        return { ok: false, message: "Kategori pemasukan tidak ditemukan." };
      }
      const msg = `Kategori pemasukan "${input.name?.trim() || target.name}" berhasil diperbarui.`;
      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminIncomeCategory(id, {
              version: target.version,
              name: input.name?.trim(),
              income_class: input.incomeClass,
              is_active: input.isActive,
            }),
          msg,
        );
      }
      setIncomeCategories((prev) =>
        prev.map((c) =>
          c.id === id
            ? {
                ...c,
                name: input.name?.trim() ?? c.name,
                incomeClass: input.incomeClass ?? c.incomeClass,
                isActive: input.isActive ?? c.isActive,
                version: c.version + 1,
              }
            : c,
        ),
      );
      return { ok: true, message: msg };
    },
    [incomeCategories, isApiMode, runApiMutation],
  );

  const createConsignmentPartner = useCallback(
    async (name: string): Promise<ActionFeedback> => {
      const trimmed = name.trim();
      const msg = `Mitra konsinyasi "${trimmed}" berhasil ditambahkan.`;
      if (isApiMode) {
        return runApiMutation(
          () =>
            postSuperadminConsignmentPartner({ name: trimmed, is_active: true }),
          msg,
        );
      }
      setConsignmentPartners((prev) => [
        ...prev,
        { id: makeId("partner"), version: 1, name: trimmed, isActive: true },
      ]);
      return { ok: true, message: msg };
    },
    [isApiMode, runApiMutation],
  );

  const updateConsignmentPartner = useCallback(
    async (
      id: string,
      input: { name?: string; isActive?: boolean },
    ): Promise<ActionFeedback> => {
      const target = consignmentPartners.find((p) => p.id === id);
      if (!target) {
        return { ok: false, message: "Mitra konsinyasi tidak ditemukan." };
      }
      const msg = `Mitra konsinyasi "${input.name?.trim() || target.name}" berhasil diperbarui.`;
      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminConsignmentPartner(id, {
              version: target.version,
              name: input.name?.trim(),
              is_active: input.isActive,
            }),
          msg,
        );
      }
      setConsignmentPartners((prev) =>
        prev.map((p) =>
          p.id === id
            ? {
                ...p,
                name: input.name?.trim() ?? p.name,
                isActive: input.isActive ?? p.isActive,
                version: p.version + 1,
              }
            : p,
        ),
      );
      return { ok: true, message: msg };
    },
    [consignmentPartners, isApiMode, runApiMutation],
  );

  const createConsignmentBranch = useCallback(
    async (input: {
      partnerId: string;
      name: string;
      city?: string;
      address?: string;
      branchCode?: string;
    }): Promise<ActionFeedback> => {
      const trimmed = input.name.trim();
      const partner = consignmentPartners.find((p) => p.id === input.partnerId);
      const msg = `Cabang "${trimmed}" berhasil ditambahkan.`;
      if (isApiMode) {
        return runApiMutation(
          () =>
            postSuperadminConsignmentBranch({
              partner_id: input.partnerId,
              name: trimmed,
              city: input.city?.trim() || null,
              address: input.address?.trim() || null,
              branch_code: input.branchCode?.trim() || null,
              is_active: true,
            }),
          msg,
        );
      }
      setConsignmentBranches((prev) => [
        ...prev,
        {
          id: makeId("branch"),
          version: 1,
          partnerId: input.partnerId,
          partnerName: partner?.name ?? "Transmart",
          name: trimmed,
          city: input.city?.trim() ?? "",
          address: input.address?.trim() || null,
          branchCode: input.branchCode?.trim() || null,
          isActive: true,
        },
      ]);
      return { ok: true, message: msg };
    },
    [consignmentPartners, isApiMode, runApiMutation],
  );

  const updateConsignmentBranch = useCallback(
    async (
      id: string,
      input: {
        partnerId?: string;
        name?: string;
        city?: string;
        address?: string;
        branchCode?: string;
        isActive?: boolean;
      },
    ): Promise<ActionFeedback> => {
      const target = consignmentBranches.find((b) => b.id === id);
      if (!target) {
        return { ok: false, message: "Cabang konsinyasi tidak ditemukan." };
      }
      const partner = consignmentPartners.find(
        (p) => p.id === (input.partnerId ?? target.partnerId),
      );
      const msg = `Cabang "${input.name?.trim() || target.name}" berhasil diperbarui.`;
      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminConsignmentBranch(id, {
              version: target.version ?? 1,
              partner_id: input.partnerId,
              name: input.name?.trim(),
              city: input.city?.trim() || null,
              address: input.address?.trim() || null,
              branch_code: input.branchCode?.trim() || null,
              is_active: input.isActive,
            }),
          msg,
        );
      }
      setConsignmentBranches((prev) =>
        prev.map((b) =>
          b.id === id
            ? {
                ...b,
                partnerId: input.partnerId ?? b.partnerId,
                partnerName: partner?.name ?? b.partnerName,
                name: input.name?.trim() ?? b.name,
                city: input.city?.trim() ?? b.city,
                address:
                  input.address !== undefined
                    ? input.address.trim() || null
                    : b.address,
                branchCode:
                  input.branchCode !== undefined
                    ? input.branchCode.trim() || null
                    : b.branchCode,
                isActive: input.isActive ?? b.isActive,
                version: (b.version ?? 1) + 1,
              }
            : b,
        ),
      );
      return { ok: true, message: msg };
    },
    [consignmentBranches, consignmentPartners, isApiMode, runApiMutation],
  );

  const reviseDiscrepancyDelivery = useCallback(
    async (
      deliveryId: string,
      revisedQty: number,
      note: string,
    ): Promise<ActionFeedback> => {
      const target = stockDeliveries.find((d) => d.id === deliveryId);
      if (!target) {
        return { ok: false, message: "Data kiriman stok tidak ditemukan." };
      }
      if (target.status !== "NEEDS_REVIEW") {
        return {
          ok: false,
          message:
            "Hanya kiriman berstatus Perlu Ditinjau yang dapat direvisi.",
        };
      }
      const msg = `Kiriman direvisi menjadi ${revisedQty} pcs dan dikirim ulang ke ${target.spgName}.`;

      if (isApiMode) {
        return runApiMutation(async () => {
          await postReviseDeliveryItem(
            deliveryId,
            target.version,
            revisedQty,
            note.trim() || "Penyesuaian jumlah kiriman berdasarkan laporan SPG",
          );
        }, msg);
      }

      setStockDeliveries((prev) =>
        prev.map((d) =>
          d.id === deliveryId
            ? {
                ...d,
                dispatchedQty: revisedQty,
                reportedQty: null,
                status: "IN_TRANSIT",
                reviewNote: null,
                dispatchNote: note.trim() || d.dispatchNote,
                version: d.version + 1,
              }
            : d,
        ),
      );
      appendAudit({
        action: "REVISE",
        module: "Stok",
        entityName: `${target.productName} · ${target.eventName}`,
        summary: `Merevisi jumlah kiriman ${target.productName} dari ${target.dispatchedQty} pcs menjadi ${revisedQty} pcs dan mengirim ulang untuk konfirmasi SPG.`,
        changes: [
          {
            field: "Jumlah dikirim",
            before: `${target.dispatchedQty} pcs`,
            after: `${revisedQty} pcs`,
          },
        ],
        reason: note.trim() || undefined,
      });
      return { ok: true, message: msg };
    },
    [stockDeliveries, isApiMode, runApiMutation, appendAudit],
  );

  const resolveDiscrepancyDelivery = useCallback(
    async (
      deliveryId: string,
      acceptedQty: number,
      note: string,
    ): Promise<ActionFeedback> => {
      const target = stockDeliveries.find((d) => d.id === deliveryId);
      if (!target) {
        return { ok: false, message: "Data kiriman stok tidak ditemukan." };
      }
      if (target.status !== "NEEDS_REVIEW") {
        return {
          ok: false,
          message:
            "Hanya kiriman berstatus Perlu Ditinjau (Selisih) yang dapat diselesaikan.",
        };
      }
      const trimmedNote =
        note.trim() ||
        `Selisih diselesaikan langsung oleh Owner sesuai hitungan fisik (${acceptedQty} pcs).`;
      const msg = `Selisih diselesaikan: ${acceptedQty} pcs ${target.productName} langsung diterima & masuk stok booth.`;

      if (isApiMode) {
        return runApiMutation(async () => {
          const nextVersion = await postReviseDeliveryItem(
            deliveryId,
            target.version,
            acceptedQty,
            trimmedNote,
          );
          await postConfirmDeliveryItemByOwner(
            deliveryId,
            nextVersion,
            trimmedNote,
          );
        }, msg);
      }

      const delta = acceptedQty - target.dispatchedQty;
      setStockDeliveries((prev) =>
        prev.map((d) =>
          d.id === deliveryId
            ? {
                ...d,
                dispatchedQty: acceptedQty,
                reportedQty: null,
                status: "RECEIVED",
                reviewNote: null,
                confirmedAt: nowWibIso(),
                version: d.version + 2,
              }
            : d,
        ),
      );
      setDailyStocks((prev) =>
        prev.map((ds) =>
          ds.periodId === target.periodId &&
          ds.stockDate === target.targetDate &&
          ds.productId === target.productId
            ? {
                ...ds,
                initialStock: Math.max(0, ds.initialStock + delta),
                receivedStock: ds.receivedStock + acceptedQty,
                realTimeStock: ds.realTimeStock + acceptedQty,
                needsReviewQty: Math.max(
                  0,
                  ds.needsReviewQty - target.dispatchedQty,
                ),
                version: ds.version + 1,
              }
            : ds,
        ),
      );
      appendAudit({
        action: "REVISE",
        module: "Stok",
        entityName: `${target.productName} · ${target.eventName}`,
        summary: `Menyelesaikan selisih ${target.productName} (${target.dispatchedQty} → ${acceptedQty} pcs) dan langsung mengonfirmasi diterima ke stok booth.`,
        changes: [
          {
            field: "Jumlah diterima",
            before: `${target.dispatchedQty} pcs (selisih)`,
            after: `${acceptedQty} pcs (diterima)`,
          },
        ],
        reason: trimmedNote,
      });
      return { ok: true, message: msg };
    },
    [stockDeliveries, isApiMode, runApiMutation, appendAudit],
  );

  const cancelPendingDelivery = useCallback(
    async (deliveryId: string, reason: string): Promise<ActionFeedback> => {
      const target = stockDeliveries.find((d) => d.id === deliveryId);
      if (!target) {
        return { ok: false, message: "Data kiriman stok tidak ditemukan." };
      }
      if (target.status !== "IN_TRANSIT" && target.status !== "NEEDS_REVIEW") {
        return {
          ok: false,
          message:
            "Kiriman yang sudah diterima atau dibatalkan tidak dapat dibatalkan ulang.",
        };
      }
      const trimmedReason = reason.trim();
      if (trimmedReason.length < 5) {
        return {
          ok: false,
          message: "Alasan pembatalan wajib diisi minimal 5 karakter.",
        };
      }
      const msg = `Kiriman ${target.productName} berhasil dibatalkan.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            postCancelDeliveryItem(deliveryId, target.version, trimmedReason),
          msg,
        );
      }

      setStockDeliveries((prev) =>
        prev.map((d) =>
          d.id === deliveryId
            ? {
                ...d,
                status: "CANCELLED",
                cancelReason: trimmedReason,
                version: d.version + 1,
              }
            : d,
        ),
      );
      appendAudit({
        action: "VOID",
        module: "Stok",
        entityName: `${target.productName} · ${target.eventName}`,
        summary: `Membatalkan kiriman ${target.dispatchedQty} pcs ${target.productName} untuk ${target.spgName}.`,
        changes: [
          { field: "Status kiriman", before: target.status, after: "Dibatalkan" },
        ],
        reason: trimmedReason,
      });
      return { ok: true, message: msg };
    },
    [stockDeliveries, isApiMode, runApiMutation, appendAudit],
  );

  // --- KANAL PENJUALAN (SALES CHANNELS) ---
  const createSalesChannel = useCallback(
    async (input: {
      name: string;
      channelKind: SalesChannelKind;
    }): Promise<ActionFeedback> => {
      const trimmed = input.name.trim();
      const msg = `Kanal penjualan "${trimmed}" berhasil ditambahkan.`;
      if (isApiMode) {
        return runApiMutation(
          () =>
            postSuperadminSalesChannel({
              name: trimmed,
              channel_kind: input.channelKind,
              is_active: true,
            }),
          msg,
        );
      }
      setSalesChannelRecords((prev) => [
        ...prev,
        {
          id: makeId("ch"),
          version: 1,
          name: trimmed,
          channelKind: input.channelKind,
          isActive: true,
        },
      ]);
      appendAudit({
        action: "CREATE",
        module: "Keuangan",
        entityName: trimmed,
        summary: `Menambahkan kanal penjualan "${trimmed}" (${input.channelKind}).`,
        changes: [{ field: "Kanal penjualan", before: null, after: trimmed }],
      });
      return { ok: true, message: msg };
    },
    [isApiMode, runApiMutation, appendAudit],
  );

  const updateSalesChannel = useCallback(
    async (
      id: string,
      input: {
        name?: string;
        channelKind?: SalesChannelKind;
        isActive?: boolean;
      },
    ): Promise<ActionFeedback> => {
      const target = salesChannelRecords.find((c) => c.id === id);
      if (!target) {
        return { ok: false, message: "Kanal penjualan tidak ditemukan." };
      }
      const nextName = input.name?.trim() || target.name;
      const msg = `Kanal penjualan "${nextName}" berhasil diperbarui.`;
      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminSalesChannel(id, {
              version: target.version,
              ...(input.name ? { name: nextName } : {}),
              ...(input.channelKind ? { channel_kind: input.channelKind } : {}),
              ...(input.isActive !== undefined
                ? { is_active: input.isActive }
                : {}),
            }),
          msg,
        );
      }
      setSalesChannelRecords((prev) =>
        prev.map((c) =>
          c.id === id
            ? {
                ...c,
                name: nextName,
                channelKind: input.channelKind ?? c.channelKind,
                isActive: input.isActive ?? c.isActive,
                version: c.version + 1,
              }
            : c,
        ),
      );
      appendAudit({
        action: "UPDATE",
        module: "Keuangan",
        entityName: nextName,
        summary: `Memperbarui kanal penjualan "${nextName}".`,
        changes: [
          {
            field: "Status",
            before: target.isActive ? "Aktif" : "Nonaktif",
            after: (input.isActive ?? target.isActive) ? "Aktif" : "Nonaktif",
          },
        ],
      });
      return { ok: true, message: msg };
    },
    [salesChannelRecords, isApiMode, runApiMutation, appendAudit],
  );

  // --- MULTI-FOTO GALERI & RIWAYAT HARGA / VERSI ---
  const loadEntityGallery = useCallback(
    async (
      entity: "products" | "snackboxes",
      entityId: string,
    ): Promise<EntityGalleryImage[]> => {
      if (isApiMode) {
        try {
          return await fetchEntityGalleryImages(entity, entityId);
        } catch {
          return [];
        }
      }
      const key = `${entity}:${entityId}`;
      if (mockGalleries[key]) return mockGalleries[key];
      const existingUrl =
        entity === "products"
          ? products.find((p) => p.id === entityId)?.imageUrl
          : snackBoxes.find((b) => b.id === entityId)?.imageUrl;
      if (!existingUrl) return [];
      return [
        {
          id: `img-${entityId}-primary`,
          url: existingUrl,
          position: 0,
          isPrimary: true,
        },
      ];
    },
    [isApiMode, mockGalleries, products, snackBoxes],
  );

  const uploadEntityGalleryPhoto = useCallback(
    async (
      entity: "products" | "snackboxes",
      entityId: string,
      file: File | Blob,
      dataUrlPreview: string,
      isPrimary: boolean,
    ): Promise<ActionFeedback> => {
      const msg = "Foto baru berhasil ditambahkan ke galeri.";
      if (isApiMode) {
        return runApiMutation(async () => {
          await postEntityGalleryImage(entity, entityId, file, { isPrimary });
        }, msg);
      }
      const key = `${entity}:${entityId}`;
      const existingUrl =
        entity === "products"
          ? products.find((p) => p.id === entityId)?.imageUrl
          : snackBoxes.find((b) => b.id === entityId)?.imageUrl;
      const baseList =
        mockGalleries[key] ??
        (existingUrl
          ? [
              {
                id: `img-${entityId}-primary`,
                url: existingUrl,
                position: 0,
                isPrimary: true,
              },
            ]
          : []);
      const makePrimary = isPrimary || baseList.length === 0;
      const nextImg: EntityGalleryImage = {
        id: makeId("img"),
        url: dataUrlPreview,
        position: baseList.length,
        isPrimary: makePrimary,
        createdAt: nowWibIso(),
      };
      const nextList = [
        ...baseList.map((img) =>
          makePrimary ? { ...img, isPrimary: false } : img,
        ),
        nextImg,
      ];
      setMockGalleries((prev) => ({ ...prev, [key]: nextList }));
      if (makePrimary) {
        if (entity === "products") {
          setProducts((prev) =>
            prev.map((p) =>
              p.id === entityId ? { ...p, imageUrl: dataUrlPreview } : p,
            ),
          );
        } else {
          setSnackBoxes((prev) =>
            prev.map((b) =>
              b.id === entityId ? { ...b, imageUrl: dataUrlPreview } : b,
            ),
          );
        }
      }
      return { ok: true, message: msg };
    },
    [isApiMode, runApiMutation, mockGalleries, products, snackBoxes],
  );

  const updateEntityGalleryPhoto = useCallback(
    async (
      entity: "products" | "snackboxes",
      entityId: string,
      imageId: string,
      patch: { isPrimary?: boolean; position?: number },
    ): Promise<ActionFeedback> => {
      const msg = patch.isPrimary
        ? "Foto utama berhasil diperbarui."
        : "Urutan foto galeri diperbarui.";
      if (isApiMode) {
        return runApiMutation(async () => {
          await patchEntityGalleryImage(entity, entityId, imageId, {
            ...(patch.isPrimary !== undefined
              ? { is_primary: patch.isPrimary }
              : {}),
            ...(patch.position !== undefined
              ? { position: patch.position }
              : {}),
          });
        }, msg);
      }
      const key = `${entity}:${entityId}`;
      const existingUrl =
        entity === "products"
          ? products.find((p) => p.id === entityId)?.imageUrl
          : snackBoxes.find((b) => b.id === entityId)?.imageUrl;
      const baseList =
        mockGalleries[key] ??
        (existingUrl
          ? [
              {
                id: `img-${entityId}-primary`,
                url: existingUrl,
                position: 0,
                isPrimary: true,
              },
            ]
          : []);
      const nextList = baseList
        .map((img) => {
          if (img.id === imageId) {
            return {
              ...img,
              isPrimary: patch.isPrimary ?? img.isPrimary,
              position: patch.position ?? img.position,
            };
          }
          return patch.isPrimary ? { ...img, isPrimary: false } : img;
        })
        .sort((a, b) => a.position - b.position)
        .map((img, idx) => ({ ...img, position: idx }));
      setMockGalleries((prev) => ({ ...prev, [key]: nextList }));
      const primaryUrl =
        nextList.find((img) => img.isPrimary)?.url ?? nextList[0]?.url ?? null;
      if (entity === "products") {
        setProducts((prev) =>
          prev.map((p) =>
            p.id === entityId ? { ...p, imageUrl: primaryUrl } : p,
          ),
        );
      } else {
        setSnackBoxes((prev) =>
          prev.map((b) =>
            b.id === entityId ? { ...b, imageUrl: primaryUrl } : b,
          ),
        );
      }
      return { ok: true, message: msg };
    },
    [isApiMode, runApiMutation, mockGalleries, products, snackBoxes],
  );

  const removeEntityGalleryPhoto = useCallback(
    async (
      entity: "products" | "snackboxes",
      entityId: string,
      imageId: string,
    ): Promise<ActionFeedback> => {
      const msg = "Foto berhasil dihapus dari galeri.";
      if (isApiMode) {
        return runApiMutation(async () => {
          await deleteEntityGalleryImage(entity, entityId, imageId);
        }, msg);
      }
      const key = `${entity}:${entityId}`;
      const baseList = mockGalleries[key] ?? [];
      const remaining = baseList
        .filter((img) => img.id !== imageId)
        .map((img, idx) => ({ ...img, position: idx }));
      if (remaining.length > 0 && !remaining.some((img) => img.isPrimary)) {
        remaining[0] = { ...remaining[0], isPrimary: true };
      }
      setMockGalleries((prev) => ({ ...prev, [key]: remaining }));
      const primaryUrl =
        remaining.find((img) => img.isPrimary)?.url ?? remaining[0]?.url ?? null;
      if (entity === "products") {
        setProducts((prev) =>
          prev.map((p) =>
            p.id === entityId ? { ...p, imageUrl: primaryUrl } : p,
          ),
        );
      } else {
        setSnackBoxes((prev) =>
          prev.map((b) =>
            b.id === entityId ? { ...b, imageUrl: primaryUrl } : b,
          ),
        );
      }
      return { ok: true, message: msg };
    },
    [isApiMode, runApiMutation, mockGalleries],
  );

  const loadProductPriceHistories = useCallback(
    async (productId: string): Promise<ProductPriceHistoryItem[]> => {
      if (isApiMode) {
        try {
          return await fetchProductPriceHistories(productId);
        } catch {
          return [];
        }
      }
      const prod = products.find((p) => p.id === productId);
      if (!prod) return [];
      const prevPrice = Math.max(5000, prod.unitPrice - 1000);
      const prevHpp = Math.max(2500, prod.hpp - 500);
      return [
        {
          id: `ph-cur-${prod.id}`,
          productId: prod.id,
          retailPrice: prod.unitPrice,
          hpp: prod.hpp,
          effectiveAt: prod.updatedAt,
          changedByUsername: profile.username,
        },
        {
          id: `ph-prev-${prod.id}`,
          productId: prod.id,
          retailPrice: prevPrice,
          hpp: prevHpp,
          effectiveAt: "2026-10-01T08:30:00+07:00",
          changedByUsername: profile.username,
        },
      ];
    },
    [isApiMode, products, profile.username],
  );

  const loadSnackBoxVersions = useCallback(
    async (snackBoxId: string): Promise<SnackBoxVersionRecord[]> => {
      if (isApiMode) {
        try {
          return await fetchSnackBoxVersions(snackBoxId);
        } catch {
          return [];
        }
      }
      const box = snackBoxes.find((b) => b.id === snackBoxId);
      if (!box) return [];
      return [
        {
          id: `sbv-cur-${box.id}`,
          snackboxId: box.id,
          packagingCost: box.packagingCost,
          effectiveAt: box.updatedAt,
          changedByUsername: profile.username,
          items: box.contents.map((name) => ({
            productName: name,
            quantity: 1,
          })),
        },
        {
          id: `sbv-prev-${box.id}`,
          snackboxId: box.id,
          packagingCost: Math.max(1500, box.packagingCost - 300),
          effectiveAt: "2026-09-15T09:00:00+07:00",
          changedByUsername: profile.username,
          items: box.contents.slice(0, Math.max(1, box.contents.length - 1)).map((name) => ({
            productName: name,
            quantity: 1,
          })),
        },
      ];
    },
    [isApiMode, snackBoxes, profile.username],
  );

  // --- USERS ---
  const createUser = useCallback(
    async (input: CreateUserInput): Promise<ActionFeedback> => {
      const msg = `Akun "${input.fullName}" dibuat. Pengguna wajib mengganti kata sandi saat login pertama.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            postSuperadminUser({
              full_name: input.fullName,
              username: input.username,
              email: input.email,
              phone_number: input.phoneNumber,
              address: input.address,
              role: input.role,
              temporary_password: input.temporaryPassword ?? "TempPass!123",
            }),
          msg,
        );
      }

      const created: SuperadminUser = {
        id: makeId("usr"),
        version: 1,
        fullName: input.fullName,
        username: input.username,
        email: input.email,
        phoneNumber: input.phoneNumber,
        address: input.address,
        role: input.role,
        isActive: true,
        mustChangePassword: true,
        lastActiveAt: null,
        createdAt: nowWibIso(),
      };
      setUsers((prev) => [created, ...prev]);
      appendAudit({
        action: "CREATE",
        module: "Pengguna",
        entityName: `${created.fullName} (${created.username})`,
        summary: `Menambahkan akun ${created.role} baru untuk ${created.fullName} dengan kata sandi sementara.`,
        changes: [
          { field: "Peran", before: null, after: created.role },
          { field: "Email", before: null, after: created.email },
        ],
      });
      return { ok: true, message: msg };
    },
    [isApiMode, runApiMutation, appendAudit],
  );

  const updateUser = useCallback(
    async (id: string, input: UpdateUserInput): Promise<ActionFeedback> => {
      const target = users.find((u) => u.id === id);
      if (!target) return { ok: false, message: "Pengguna tidak ditemukan." };

      if (
        target.role === "SUPERADMIN" &&
        input.role !== "SUPERADMIN" &&
        target.isActive
      ) {
        const activeSuperadmins = users.filter(
          (u) => u.role === "SUPERADMIN" && u.isActive,
        );
        if (activeSuperadmins.length <= 1) {
          return {
            ok: false,
            message:
              "Tidak dapat mengubah peran satu-satunya Superadmin (Owner) aktif. Tambahkan Superadmin lain terlebih dahulu.",
          };
        }
      }
      const msg = `Profil akun "${input.fullName}" berhasil disimpan.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminUser(id, {
              full_name: input.fullName,
              email: input.email,
              phone_number: input.phoneNumber,
              address: input.address,
              role: input.role,
              version: target.version,
            }),
          msg,
        );
      }

      setUsers((prev) =>
        prev.map((u) =>
          u.id === id ? { ...u, ...input, version: u.version + 1 } : u,
        ),
      );
      appendAudit({
        action: "UPDATE",
        module: "Pengguna",
        entityName: `${input.fullName} (${target.username})`,
        summary: `Memperbarui profil akun "${input.fullName}".`,
        changes: [
          {
            field: "Nama lengkap",
            before: target.fullName,
            after: input.fullName,
          },
          { field: "Peran", before: target.role, after: input.role },
        ],
      });
      return { ok: true, message: msg };
    },
    [users, isApiMode, runApiMutation, appendAudit],
  );

  const toggleUserActive = useCallback(
    async (id: string): Promise<ActionFeedback> => {
      const target = users.find((u) => u.id === id);
      if (!target) return { ok: false, message: "Pengguna tidak ditemukan." };

      if (target.isActive && target.role === "SUPERADMIN") {
        const activeSuperadmins = users.filter(
          (u) => u.role === "SUPERADMIN" && u.isActive,
        );
        if (activeSuperadmins.length <= 1) {
          return {
            ok: false,
            message:
              "Sistem mewajibkan minimal 1 akun Superadmin aktif. Akun ini tidak dapat dinonaktifkan.",
          };
        }
      }

      const nextActive = !target.isActive;
      const msg = `Akun "${target.fullName}" kini ${nextActive ? "aktif" : "nonaktif"}.`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminUser(id, {
              is_active: nextActive,
              version: target.version,
            }),
          msg,
        );
      }

      setUsers((prev) =>
        prev.map((u) =>
          u.id === id
            ? { ...u, isActive: nextActive, version: u.version + 1 }
            : u,
        ),
      );
      appendAudit({
        action: "STATUS",
        module: "Pengguna",
        entityName: `${target.fullName} (${target.username})`,
        summary: `${nextActive ? "Mengaktifkan kembali" : "Menonaktifkan"} akun ${target.fullName} (${target.role}).`,
        changes: [
          {
            field: "Status akun",
            before: target.isActive ? "Aktif" : "Nonaktif",
            after: nextActive ? "Aktif" : "Nonaktif",
          },
        ],
      });
      return { ok: true, message: msg };
    },
    [users, isApiMode, runApiMutation, appendAudit],
  );

  const resetUserPassword = useCallback(
    async (id: string): Promise<ActionFeedback> => {
      const target = users.find((u) => u.id === id);
      if (!target) return { ok: false, message: "Pengguna tidak ditemukan." };

      if (isApiMode) {
        return runApiMutation(async () => {
          await postSuperadminResetUserPassword(id);
        }, `Tautan reset kata sandi telah dikirim ke email ${target.email} (${target.fullName}).`);
      }

      setUsers((prev) =>
        prev.map((u) =>
          u.id === id
            ? { ...u, mustChangePassword: true, version: u.version + 1 }
            : u,
        ),
      );
      appendAudit({
        action: "STATUS",
        module: "Pengguna",
        entityName: `${target.fullName} (${target.username})`,
        summary: `Mereset kata sandi sementara untuk ${target.fullName} (wajib ganti saat login berikutnya).`,
        changes: [
          {
            field: "Wajib ganti sandi",
            before: target.mustChangePassword ? "Ya" : "Tidak",
            after: "Ya (reset oleh Owner)",
          },
        ],
      });
      return {
        ok: true,
        message: `Kata sandi sementara untuk "${target.fullName}" berhasil direset.`,
      };
    },
    [users, isApiMode, runApiMutation, appendAudit],
  );

  const availableTransactionYears = useMemo(() => {
    const currentYear =
      Number(initialData.todayKey.slice(0, 4)) || new Date().getFullYear();
    const yearSet = new Set<number>([currentYear]);

    if (isApiMode) {
      for (const yr of remoteAvailableYears) {
        if (Number.isInteger(yr) && yr >= 2000 && yr <= 2100) {
          yearSet.add(yr);
        }
      }
    } else {
      for (const inc of incomes) {
        const y = Number(inc.dateKey.slice(0, 4));
        if (Number.isInteger(y) && y >= 2000 && y <= 2100) yearSet.add(y);
      }
      for (const exp of expenses) {
        const y = Number(exp.dateKey.slice(0, 4));
        if (Number.isInteger(y) && y >= 2000 && y <= 2100) yearSet.add(y);
      }
      for (const log of auditLogs) {
        const y = Number(log.occurredAt.slice(0, 4));
        if (Number.isInteger(y) && y >= 2000 && y <= 2100) yearSet.add(y);
      }
    }

    return [...yearSet].sort((a, b) => b - a);
  }, [
    initialData.todayKey,
    isApiMode,
    remoteAvailableYears,
    incomes,
    expenses,
    auditLogs,
  ]);

  const pendingStockReviewCount = useMemo(
    () =>
      stockDeliveries.filter(
        (d) => d.status === "NEEDS_REVIEW" || d.status === "IN_TRANSIT",
      ).length,
    [stockDeliveries],
  );

  const pendingTestimonialCount = useMemo(
    () => testimonials.filter((t) => t.publicationStatus === "PENDING").length,
    [testimonials],
  );

  const value = useMemo<SuperadminStoreValue>(
    () => ({
      todayKey: initialData.todayKey,
      profile,
      heroSlides,
      productCategories,
      expenseCategories,
      incomeCategories,
      salesChannelRecords,
      consignmentPartners,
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
      dailyStocks,
      stockDeliveries,
      users,
      auditLogs,
      availableTransactionYears,
      pendingStockReviewCount,
      pendingTestimonialCount,
      isLoading,
      loadError,
      refreshData,
      createHeroSlide,
      updateHeroSlide,
      toggleHeroSlideVisibility,
      moveHeroSlide,
      deleteHeroSlide,
      createProduct,
      updateProduct,
      toggleProductVisibility,
      deleteProduct,
      createSnackBox,
      updateSnackBox,
      toggleSnackBoxVisibility,
      deleteSnackBox,
      createSnackItem,
      updateSnackItem,
      toggleSnackItemVisibility,
      createFeedbackLink,
      revokeFeedbackLink,
      setTestimonialStatus,
      deleteTestimonial,
      createFaq,
      updateFaq,
      toggleFaqActive,
      deleteFaq,
      retryFaqSyncJob,
      processPendingSyncJobs,
      createIncome,
      updateIncome,
      voidIncome,
      createExpense,
      updateExpense,
      voidExpense,
      createEvent,
      updateEvent,
      toggleEventVisibility,
      addEventPeriod,
      updateEventPeriod,
      deleteEvent,
      deleteEventPeriod,
      assignSpgToPeriod,
      updateSpgAssignment,
      removeSpgAssignment,
      dispatchStockBatch,
      confirmDeliveryByOwner,
      rescheduleDeliveryItem,
      reviseDiscrepancyDelivery,
      resolveDiscrepancyDelivery,
      cancelPendingDelivery,
      correctDailyStock,
      loadDailyStockHistory,
      createProductCategory,
      updateProductCategory,
      deleteProductCategory,
      createExpenseCategory,
      updateExpenseCategory,
      createIncomeCategory,
      updateIncomeCategory,
      createConsignmentPartner,
      updateConsignmentPartner,
      createConsignmentBranch,
      updateConsignmentBranch,
      createSalesChannel,
      updateSalesChannel,
      loadEntityGallery,
      uploadEntityGalleryPhoto,
      updateEntityGalleryPhoto,
      removeEntityGalleryPhoto,
      loadProductPriceHistories,
      loadSnackBoxVersions,
      createUser,
      updateUser,
      toggleUserActive,
      resetUserPassword,
    }),
    [
      initialData.todayKey,
      profile,
      heroSlides,
      productCategories,
      expenseCategories,
      incomeCategories,
      salesChannelRecords,
      consignmentPartners,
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
      dailyStocks,
      stockDeliveries,
      users,
      auditLogs,
      availableTransactionYears,
      pendingStockReviewCount,
      pendingTestimonialCount,
      isLoading,
      loadError,
      refreshData,
      createHeroSlide,
      updateHeroSlide,
      toggleHeroSlideVisibility,
      moveHeroSlide,
      deleteHeroSlide,
      createProduct,
      updateProduct,
      toggleProductVisibility,
      deleteProduct,
      createSnackBox,
      updateSnackBox,
      toggleSnackBoxVisibility,
      deleteSnackBox,
      createSnackItem,
      updateSnackItem,
      toggleSnackItemVisibility,
      createFeedbackLink,
      revokeFeedbackLink,
      setTestimonialStatus,
      deleteTestimonial,
      createFaq,
      updateFaq,
      toggleFaqActive,
      deleteFaq,
      retryFaqSyncJob,
      processPendingSyncJobs,
      createIncome,
      updateIncome,
      voidIncome,
      createExpense,
      updateExpense,
      voidExpense,
      createEvent,
      updateEvent,
      toggleEventVisibility,
      addEventPeriod,
      updateEventPeriod,
      deleteEvent,
      deleteEventPeriod,
      assignSpgToPeriod,
      updateSpgAssignment,
      removeSpgAssignment,
      dispatchStockBatch,
      confirmDeliveryByOwner,
      rescheduleDeliveryItem,
      reviseDiscrepancyDelivery,
      resolveDiscrepancyDelivery,
      cancelPendingDelivery,
      correctDailyStock,
      loadDailyStockHistory,
      createProductCategory,
      updateProductCategory,
      deleteProductCategory,
      createExpenseCategory,
      updateExpenseCategory,
      createIncomeCategory,
      updateIncomeCategory,
      createConsignmentPartner,
      updateConsignmentPartner,
      createConsignmentBranch,
      updateConsignmentBranch,
      createSalesChannel,
      updateSalesChannel,
      loadEntityGallery,
      uploadEntityGalleryPhoto,
      updateEntityGalleryPhoto,
      removeEntityGalleryPhoto,
      loadProductPriceHistories,
      loadSnackBoxVersions,
      createUser,
      updateUser,
      toggleUserActive,
      resetUserPassword,
    ],
  );

  return (
    <SuperadminStoreContext.Provider value={value}>
      {children}
    </SuperadminStoreContext.Provider>
  );
}

export function useSuperadminStore(): SuperadminStoreValue {
  const ctx = useContext(SuperadminStoreContext);
  if (!ctx) {
    throw new Error(
      "useSuperadminStore harus digunakan di dalam SuperadminStoreProvider.",
    );
  }
  return ctx;
}
