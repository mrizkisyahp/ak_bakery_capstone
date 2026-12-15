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
import { env } from "@/lib/env";
import { formatRupiah } from "@/lib/format";
import {
  deleteSuperadminFaq,
  deleteSuperadminTestimonial,
  fetchSuperadminRemoteBundle,
  patchSuperadminEvent,
  patchSuperadminFaq,
  patchSuperadminProduct,
  patchSuperadminSnackBox,
  patchSuperadminTestimonialStatus,
  patchSuperadminUser,
  postCancelDeliveryItem,
  postProcessSyncJobs,
  postRetrySyncJob,
  postReviseDeliveryItem,
  postRevokeEventAssignment,
  postRevokeSuperadminFeedbackLink,
  postSuperadminEvent,
  postSuperadminEventAssignment,
  postSuperadminEventPeriod,
  postSuperadminExpense,
  postSuperadminFaq,
  postSuperadminFeedbackLink,
  postSuperadminManualSale,
  postSuperadminNonSaleIncome,
  postSuperadminProduct,
  postSuperadminResetUserPassword,
  postSuperadminSnackBox,
  postSuperadminStockDelivery,
  postSuperadminUser,
  postVoidExpense,
  postVoidSaleOrIncome,
  putSuperadminHeroSlides,
  type NamedRef,
} from "../api";
import type { SuperadminInitialMockData } from "../data/mock";
import type {
  ActionFeedback,
  AuditActionType,
  AuditDiffItem,
  AuditModule,
  ConsignmentBranch,
  FeedbackStatus,
  IncomeSaleLineItem,
  OwnerProfile,
  PaymentMethod,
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
  isBestSeller: boolean;
  isPublished: boolean;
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
}

export interface CreateFaqInput {
  question: string;
  answer: string;
  isActive: boolean;
}

export interface CreateIncomeInput {
  dateKey: string;
  kind: "SALE" | "NON_SALE";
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

export interface CreateExpenseInput {
  dateKey: string;
  category: string;
  amount: number;
  periodId?: string | null;
  eventName: string | null;
  branchId?: string | null;
  branchName?: string | null;
  notes: string;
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

export interface DispatchStockInput {
  eventId: string;
  periodId: string;
  targetDate: string;
  productId: string;
  dispatchedQty: number;
  spgName: string;
  dispatchNote: string;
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
  profile: OwnerProfile;
  heroSlides: SuperadminHeroSlide[];
  productCategories: NamedRef[];
  expenseCategories: NamedRef[];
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
  voidIncome: (id: string, reason: string) => Promise<ActionFeedback>;
  createExpense: (input: CreateExpenseInput) => Promise<ActionFeedback>;
  voidExpense: (id: string, reason: string) => Promise<ActionFeedback>;
  // Events & SPG
  createEvent: (input: CreateEventInput) => Promise<ActionFeedback>;
  updateEvent: (id: string, input: UpdateEventInput) => Promise<ActionFeedback>;
  toggleEventVisibility: (id: string) => Promise<ActionFeedback>;
  addEventPeriod: (
    eventId: string,
    input: AddEventPeriodInput,
  ) => Promise<ActionFeedback>;
  assignSpgToPeriod: (
    eventId: string,
    periodId: string,
    userId: string,
  ) => Promise<ActionFeedback>;
  removeSpgAssignment: (
    eventId: string,
    periodId: string,
    assignmentId: string,
  ) => Promise<ActionFeedback>;
  // Stock
  dispatchStock: (input: DispatchStockInput) => Promise<ActionFeedback>;
  reviseDiscrepancyDelivery: (
    deliveryId: string,
    revisedQty: number,
    note: string,
  ) => Promise<ActionFeedback>;
  cancelPendingDelivery: (
    deliveryId: string,
    reason: string,
  ) => Promise<ActionFeedback>;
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

const FEEDBACK_STATUS_LABEL: Record<FeedbackStatus, string> = {
  PENDING: "Perlu Ditinjau",
  PUBLISHED: "Ditampilkan",
  HIDDEN: "Disembunyikan",
};

const CHANNEL_LABEL: Record<SalesChannel, string> = {
  EVENT: "Event",
  TRANSMART: "Transmart",
  WHATSAPP: "WhatsApp",
  GOFOOD: "GoFood",
  GRABFOOD: "GrabFood",
  SHOPEEFOOD: "ShopeeFood",
};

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
  const [productCategories, setProductCategories] = useState<NamedRef[]>([]);
  const [salesChannels, setSalesChannels] = useState<NamedRef[]>([]);
  const [incomeCategories, setIncomeCategories] = useState<NamedRef[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<NamedRef[]>([]);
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
  const [consignmentBranches, setConsignmentBranches] = useState<
    ConsignmentBranch[]
  >(() => (isApiMode ? [] : initialData.consignmentBranches));
  const [stockDeliveries, setStockDeliveries] = useState<
    SuperadminStockDelivery[]
  >(() => (isApiMode ? [] : initialData.stockDeliveries));
  const [users, setUsers] = useState<SuperadminUser[]>(() =>
    isApiMode ? [] : initialData.users,
  );
  const [auditLogs, setAuditLogs] = useState<SuperadminAuditLog[]>(() =>
    isApiMode ? [] : initialData.auditLogs,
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
      setStockDeliveries(bundle.stockDeliveries);
      setUsers(bundle.users);
      setAuditLogs(bundle.auditLogs);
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
      const found = salesChannels.find(
        (c) =>
          (c.code ?? c.name).toUpperCase().includes(channel) ||
          c.name.toUpperCase().includes(channel),
      );
      return found?.id ?? salesChannels[0]?.id ?? "";
    },
    [salesChannels],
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
                can_sell_individually: true,
                is_published: input.isPublished,
              },
              input.imageUrl,
            ),
          `Produk "${input.name}" berhasil ditambahkan.`,
        );
      }

      const now = nowWibIso();
      const created: SuperadminProduct = {
        id: makeId("prod"),
        version: 1,
        ...input,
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
                is_published: input.isPublished,
                version: target.version,
              },
              input.imageUrl,
            ),
          `Perubahan produk "${input.name}" berhasil disimpan.`,
        );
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

      const now = nowWibIso();
      setProducts((prev) =>
        prev.map((p) =>
          p.id === id
            ? { ...p, ...input, version: p.version + 1, updatedAt: now }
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

      if (isApiMode) {
        return runApiMutation(
          () =>
            patchSuperadminProduct(
              id,
              {
                name: input.name,
                hpp: input.unitCost,
                is_published: input.isPublished,
                version: target.version,
              },
              input.imageUrl,
            ),
          `Isian "${input.name}" berhasil disimpan.`,
        );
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
    [snackItems, isApiMode, runApiMutation, appendAudit],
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
          return runApiMutation(
            () =>
              postSuperadminNonSaleIncome({
                category_id: incomeCategories[0]?.id ?? "",
                transaction_date: input.dateKey,
                amount: input.totalAmount,
                payment_method: input.paymentMethod,
                description: `${input.referenceLabel} — ${input.itemsSummary}`,
              }),
            msg,
          );
        }

        const saleItemsPayload = (input.lineItems ?? []).map((line) => {
          const matchedProduct = products.find(
            (p) => p.name.toLowerCase() === line.name.toLowerCase(),
          );
          return matchedProduct
            ? {
                product_id: matchedProduct.id,
                quantity: line.quantity,
                unit_price: line.unitPrice,
                unit_hpp: line.unitHpp,
              }
            : {
                custom_name: line.customDetails
                  ? `${line.name} (${line.customDetails})`
                  : line.name,
                quantity: line.quantity,
                unit_price: line.unitPrice,
                unit_hpp: line.unitHpp,
              };
        });

        const isEventBackfill = input.channel === "EVENT";
        const isConsignment = input.channel === "TRANSMART";

        return runApiMutation(
          () =>
            postSuperadminManualSale({
              entry_mode: isEventBackfill
                ? "OWNER_EVENT_BACKFILL"
                : "OWNER_MANUAL",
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

      const created: SuperadminIncome = {
        id: makeId("inc"),
        version: 1,
        ...input,
        recordedAt: nowWibIso(),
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
      resolveChannelId,
      runApiMutation,
      appendAudit,
      profile.fullName,
    ],
  );

  const voidIncome = useCallback(
    async (id: string, reason: string): Promise<ActionFeedback> => {
      const target = incomes.find((i) => i.id === id);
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
              payment_method: "TRANSFER",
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

  const voidExpense = useCallback(
    async (id: string, reason: string): Promise<ActionFeedback> => {
      const target = expenses.find((e) => e.id === id);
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
              ends_at: `${input.firstPeriodEndsAt}T23:59:59+07:00`,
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
            endsAt: `${input.firstPeriodEndsAt}T00:00:00+07:00`,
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
              ends_at: `${input.endsAt}T23:59:59+07:00`,
              location: input.location,
            }),
          msg,
        );
      }

      const newPeriod = {
        id: makeId("per"),
        version: 1,
        startsAt: `${input.startsAt}T00:00:00+07:00`,
        endsAt: `${input.endsAt}T00:00:00+07:00`,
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

  const assignSpgToPeriod = useCallback(
    async (
      eventId: string,
      periodId: string,
      userId: string,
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
            }),
          msg,
        );
      }

      const newAssignment = {
        id: makeId("asg"),
        userId: spg.id,
        spgName: spg.fullName,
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
          () => postRevokeEventAssignment(assignmentId, 1),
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

  // --- STOCK ---
  const dispatchStock = useCallback(
    async (input: DispatchStockInput): Promise<ActionFeedback> => {
      const evt = events.find((e) => e.id === input.eventId);
      const period = evt?.periods.find((p) => p.id === input.periodId);
      const prod = products.find((p) => p.id === input.productId);
      if (!evt || !period || !prod) {
        return {
          ok: false,
          message: "Event, periode, atau produk tidak ditemukan.",
        };
      }
      const msg = `Kiriman ${input.dispatchedQty} pcs ${prod.name} dicatat (menunggu konfirmasi SPG).`;

      if (isApiMode) {
        return runApiMutation(
          () =>
            postSuperadminStockDelivery({
              period_id: input.periodId,
              target_date: input.targetDate,
              dispatch_note: input.dispatchNote,
              items: [
                { product_id: input.productId, quantity: input.dispatchedQty },
              ],
            }),
          msg,
        );
      }

      const created: SuperadminStockDelivery = {
        id: makeId("stk"),
        version: 1,
        eventId: evt.id,
        eventName: evt.name,
        periodId: period.id,
        periodLabel: period.location.split(",")[0] ?? period.location,
        targetDate: input.targetDate,
        productId: prod.id,
        productName: prod.name,
        dispatchedQty: input.dispatchedQty,
        reportedQty: null,
        status: "IN_TRANSIT",
        spgName: input.spgName,
        sentAt: nowWibIso(),
        confirmedAt: null,
        dispatchNote: input.dispatchNote,
        reviewNote: null,
        cancelReason: null,
      };
      setStockDeliveries((prev) => [created, ...prev]);
      appendAudit({
        action: "DISPATCH",
        module: "Stok",
        entityName: `${prod.name} · ${evt.name}`,
        summary: `Mengirim ${input.dispatchedQty} pcs ${prod.name} ke ${input.spgName} (${evt.name}).`,
        changes: [
          {
            field: "Jumlah dikirim",
            before: null,
            after: `${input.dispatchedQty} pcs`,
          },
          { field: "SPG penerima", before: null, after: input.spgName },
        ],
      });
      return { ok: true, message: msg };
    },
    [events, products, isApiMode, runApiMutation, appendAudit],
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
        return runApiMutation(
          () =>
            postReviseDeliveryItem(
              deliveryId,
              target.version,
              revisedQty,
              note.trim() || "Penyesuaian jumlah kiriman berdasarkan laporan SPG",
            ),
          msg,
        );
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
      voidIncome,
      createExpense,
      voidExpense,
      createEvent,
      updateEvent,
      toggleEventVisibility,
      addEventPeriod,
      assignSpgToPeriod,
      removeSpgAssignment,
      dispatchStock,
      reviseDiscrepancyDelivery,
      cancelPendingDelivery,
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
      voidIncome,
      createExpense,
      voidExpense,
      createEvent,
      updateEvent,
      toggleEventVisibility,
      addEventPeriod,
      assignSpgToPeriod,
      removeSpgAssignment,
      dispatchStock,
      reviseDiscrepancyDelivery,
      cancelPendingDelivery,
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
