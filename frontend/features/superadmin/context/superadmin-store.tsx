"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { AuthRole } from "@/features/auth/types";
import { formatRupiah } from "@/lib/format";
import type { SuperadminInitialMockData } from "../data/mock";
import type {
  ActionFeedback,
  AuditActionType,
  AuditDiffItem,
  AuditModule,
  FeedbackStatus,
  IncomeSaleLineItem,
  OwnerProfile,
  PaymentMethod,
  SalesChannel,
  SuperadminAuditLog,
  SuperadminEvent,
  SuperadminExpense,
  SuperadminFaq,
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

export interface CreateTestimonialInput {
  customerName: string;
  rating: number;
  quote: string;
  sourceLabel: string;
  publicationStatus: FeedbackStatus;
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
  eventName: string | null;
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
  products: SuperadminProduct[];
  snackBoxes: SuperadminSnackBox[];
  snackItems: SuperadminSnackItem[];
  testimonials: SuperadminTestimonial[];
  faqs: SuperadminFaq[];
  incomes: SuperadminIncome[];
  expenses: SuperadminExpense[];
  events: SuperadminEvent[];
  stockDeliveries: SuperadminStockDelivery[];
  users: SuperadminUser[];
  auditLogs: SuperadminAuditLog[];
  pendingStockReviewCount: number;
  pendingTestimonialCount: number;
  // Hero Slides
  createHeroSlide: (input: CreateHeroSlideInput) => ActionFeedback;
  updateHeroSlide: (id: string, input: CreateHeroSlideInput) => ActionFeedback;
  toggleHeroSlideVisibility: (id: string) => ActionFeedback;
  moveHeroSlide: (id: string, direction: "up" | "down") => ActionFeedback;
  deleteHeroSlide: (id: string) => ActionFeedback;
  // Products
  createProduct: (input: CreateProductInput) => ActionFeedback;
  updateProduct: (id: string, input: CreateProductInput) => ActionFeedback;
  toggleProductVisibility: (id: string) => ActionFeedback;
  deleteProduct: (id: string) => ActionFeedback;
  // Snack Box & Items
  createSnackBox: (input: CreateSnackBoxInput) => ActionFeedback;
  updateSnackBox: (id: string, input: CreateSnackBoxInput) => ActionFeedback;
  toggleSnackBoxVisibility: (id: string) => ActionFeedback;
  deleteSnackBox: (id: string) => ActionFeedback;
  createSnackItem: (input: CreateSnackItemInput) => ActionFeedback;
  updateSnackItem: (id: string, input: CreateSnackItemInput) => ActionFeedback;
  toggleSnackItemVisibility: (id: string) => ActionFeedback;
  // Testimonials
  createTestimonial: (input: CreateTestimonialInput) => ActionFeedback;
  setTestimonialStatus: (id: string, status: FeedbackStatus) => ActionFeedback;
  deleteTestimonial: (id: string) => ActionFeedback;
  // FAQs
  createFaq: (input: CreateFaqInput) => ActionFeedback;
  updateFaq: (id: string, input: CreateFaqInput) => ActionFeedback;
  toggleFaqActive: (id: string) => ActionFeedback;
  deleteFaq: (id: string) => ActionFeedback;
  // Finance
  createIncome: (input: CreateIncomeInput) => ActionFeedback;
  voidIncome: (id: string, reason: string) => ActionFeedback;
  createExpense: (input: CreateExpenseInput) => ActionFeedback;
  voidExpense: (id: string, reason: string) => ActionFeedback;
  // Events & SPG
  createEvent: (input: CreateEventInput) => ActionFeedback;
  updateEvent: (id: string, input: UpdateEventInput) => ActionFeedback;
  toggleEventVisibility: (id: string) => ActionFeedback;
  addEventPeriod: (eventId: string, input: AddEventPeriodInput) => ActionFeedback;
  assignSpgToPeriod: (
    eventId: string,
    periodId: string,
    userId: string,
  ) => ActionFeedback;
  removeSpgAssignment: (
    eventId: string,
    periodId: string,
    assignmentId: string,
  ) => ActionFeedback;
  // Stock
  dispatchStock: (input: DispatchStockInput) => ActionFeedback;
  reviseDiscrepancyDelivery: (
    deliveryId: string,
    revisedQty: number,
    note: string,
  ) => ActionFeedback;
  cancelPendingDelivery: (deliveryId: string, reason: string) => ActionFeedback;
  // Users
  createUser: (input: CreateUserInput) => ActionFeedback;
  updateUser: (id: string, input: UpdateUserInput) => ActionFeedback;
  toggleUserActive: (id: string) => ActionFeedback;
  resetUserPassword: (id: string) => ActionFeedback;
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
  const [heroSlides, setHeroSlides] = useState<SuperadminHeroSlide[]>(
    initialData.heroSlides,
  );
  const [products, setProducts] = useState<SuperadminProduct[]>(
    initialData.products,
  );
  const [snackBoxes, setSnackBoxes] = useState<SuperadminSnackBox[]>(
    initialData.snackBoxes,
  );
  const [snackItems, setSnackItems] = useState<SuperadminSnackItem[]>(
    initialData.snackItems,
  );
  const [testimonials, setTestimonials] = useState<SuperadminTestimonial[]>(
    initialData.testimonials,
  );
  const [faqs, setFaqs] = useState<SuperadminFaq[]>(initialData.faqs);
  const [incomes, setIncomes] = useState<SuperadminIncome[]>(
    initialData.incomes,
  );
  const [expenses, setExpenses] = useState<SuperadminExpense[]>(
    initialData.expenses,
  );
  const [events, setEvents] = useState<SuperadminEvent[]>(initialData.events);
  const [stockDeliveries, setStockDeliveries] = useState<
    SuperadminStockDelivery[]
  >(initialData.stockDeliveries);
  const [users, setUsers] = useState<SuperadminUser[]>(initialData.users);
  const [auditLogs, setAuditLogs] = useState<SuperadminAuditLog[]>(
    initialData.auditLogs,
  );

  const profile = initialData.profile;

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

  // --- HERO SLIDES ---
  const createHeroSlide = useCallback(
    (input: CreateHeroSlideInput): ActionFeedback => {
      const nextOrder =
        heroSlides.reduce((max, s) => Math.max(max, s.sortOrder), 0) + 1;
      const created: SuperadminHeroSlide = {
        id: makeId("hero"),
        version: 1,
        ...input,
        sortOrder: nextOrder,
        updatedAt: nowWibIso(),
      };
      setHeroSlides((prev) => [...prev, created]);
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
    [heroSlides, appendAudit],
  );

  const updateHeroSlide = useCallback(
    (id: string, input: CreateHeroSlideInput): ActionFeedback => {
      const target = heroSlides.find((s) => s.id === id);
      if (!target) return { ok: false, message: "Poster hero tidak ditemukan." };
      setHeroSlides((prev) =>
        prev.map((s) =>
          s.id === id
            ? { ...s, ...input, version: s.version + 1, updatedAt: nowWibIso() }
            : s,
        ),
      );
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
      return { ok: true, message: `Perubahan poster "${input.title}" berhasil disimpan.` };
    },
    [heroSlides, appendAudit],
  );

  const toggleHeroSlideVisibility = useCallback(
    (id: string): ActionFeedback => {
      const target = heroSlides.find((s) => s.id === id);
      if (!target) return { ok: false, message: "Poster hero tidak ditemukan." };
      const next = !target.isPublished;
      setHeroSlides((prev) =>
        prev.map((s) =>
          s.id === id
            ? {
                ...s,
                isPublished: next,
                version: s.version + 1,
                updatedAt: nowWibIso(),
              }
            : s,
        ),
      );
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
      return {
        ok: true,
        message: `Poster "${target.title}" kini ${next ? "ditampilkan" : "disembunyikan"}.`,
      };
    },
    [heroSlides, appendAudit],
  );

  const moveHeroSlide = useCallback(
    (id: string, direction: "up" | "down"): ActionFeedback => {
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
      setHeroSlides((prev) =>
        prev.map((s) => {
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
        }),
      );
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
      return {
        ok: true,
        message: `Urutan "${current.title}" dipindahkan ke slide #${neighbor.sortOrder}.`,
      };
    },
    [heroSlides, appendAudit],
  );

  const deleteHeroSlide = useCallback(
    (id: string): ActionFeedback => {
      const target = heroSlides.find((s) => s.id === id);
      if (!target) return { ok: false, message: "Poster tidak ditemukan." };
      const remaining = heroSlides
        .filter((s) => s.id !== id)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((s, idx) => ({ ...s, sortOrder: idx + 1 }));
      setHeroSlides(remaining);
      appendAudit({
        action: "DELETE",
        module: "Poster Hero",
        entityName: target.title,
        summary: `Menghapus poster hero "${target.title}".`,
        changes: [{ field: "Status data", before: "Aktif", after: "Dihapus" }],
      });
      return { ok: true, message: `Poster "${target.title}" berhasil dihapus.` };
    },
    [heroSlides, appendAudit],
  );

  // --- PRODUCTS ---
  const createProduct = useCallback(
    (input: CreateProductInput): ActionFeedback => {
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
          { field: "Harga jual", before: null, after: formatRupiah(created.unitPrice) },
          { field: "HPP", before: null, after: formatRupiah(created.hpp) },
          {
            field: "Visibilitas",
            before: null,
            after: created.isPublished ? "Ditampilkan" : "Disembunyikan",
          },
        ],
      });
      return { ok: true, message: `Produk "${created.name}" berhasil ditambahkan.` };
    },
    [appendAudit],
  );

  const updateProduct = useCallback(
    (id: string, input: CreateProductInput): ActionFeedback => {
      const target = products.find((p) => p.id === id);
      if (!target) return { ok: false, message: "Produk tidak ditemukan." };

      const changes: AuditDiffItem[] = [];
      if (target.name !== input.name) {
        changes.push({ field: "Nama produk", before: target.name, after: input.name });
      }
      if (target.categoryLabel !== input.categoryLabel) {
        changes.push({ field: "Kategori", before: target.categoryLabel, after: input.categoryLabel });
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
      if (target.isAvailable !== input.isAvailable) {
        changes.push({
          field: "Ketersediaan",
          before: target.isAvailable ? "Tersedia" : "Habis",
          after: input.isAvailable ? "Tersedia" : "Habis",
        });
      }
      if (target.isBestSeller !== input.isBestSeller) {
        changes.push({
          field: "Produk terlaris",
          before: target.isBestSeller ? "Ya" : "Tidak",
          after: input.isBestSeller ? "Ya" : "Tidak",
        });
      }
      if (target.isPublished !== input.isPublished) {
        changes.push({
          field: "Visibilitas",
          before: target.isPublished ? "Ditampilkan" : "Disembunyikan",
          after: input.isPublished ? "Ditampilkan" : "Disembunyikan",
        });
      }
      if (changes.length === 0) {
        changes.push({ field: "Detail konten", before: "Versi lama", after: "Diperbarui" });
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
      return { ok: true, message: `Perubahan produk "${input.name}" berhasil disimpan.` };
    },
    [products, appendAudit],
  );

  const toggleProductVisibility = useCallback(
    (id: string): ActionFeedback => {
      const target = products.find((p) => p.id === id);
      if (!target) return { ok: false, message: "Produk tidak ditemukan." };
      const nextPublished = !target.isPublished;
      const now = nowWibIso();
      setProducts((prev) =>
        prev.map((p) =>
          p.id === id
            ? { ...p, isPublished: nextPublished, version: p.version + 1, updatedAt: now }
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
      return {
        ok: true,
        message: `"${target.name}" kini ${nextPublished ? "ditampilkan" : "disembunyikan"} di Landing Page.`,
      };
    },
    [products, appendAudit],
  );

  const deleteProduct = useCallback(
    (id: string): ActionFeedback => {
      const target = products.find((p) => p.id === id);
      if (!target) return { ok: false, message: "Produk tidak ditemukan." };
      setProducts((prev) => prev.filter((p) => p.id !== id));
      appendAudit({
        action: "DELETE",
        module: "Produk",
        entityName: target.name,
        summary: `Menghapus produk "${target.name}" dari daftar aktif katalog.`,
        changes: [{ field: "Status data", before: "Aktif", after: "Dihapus (Soft Delete)" }],
      });
      return { ok: true, message: `Produk "${target.name}" berhasil dihapus.` };
    },
    [products, appendAudit],
  );

  // --- SNACK BOX & ITEMS ---
  const createSnackBox = useCallback(
    (input: CreateSnackBoxInput): ActionFeedback => {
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
          { field: "Harga/box", before: null, after: formatRupiah(created.pricePerPiece) },
          { field: "Isi paket", before: null, after: created.contents.join(", ") },
        ],
      });
      return { ok: true, message: `Paket "${created.name}" berhasil ditambahkan.` };
    },
    [appendAudit],
  );

  const updateSnackBox = useCallback(
    (id: string, input: CreateSnackBoxInput): ActionFeedback => {
      const target = snackBoxes.find((b) => b.id === id);
      if (!target) return { ok: false, message: "Paket tidak ditemukan." };
      const changes: AuditDiffItem[] = [];
      if (target.name !== input.name) {
        changes.push({ field: "Nama paket", before: target.name, after: input.name });
      }
      if (target.pricePerPiece !== input.pricePerPiece) {
        changes.push({
          field: "Harga/box",
          before: formatRupiah(target.pricePerPiece),
          after: formatRupiah(input.pricePerPiece),
        });
      }
      if (target.contents.join(", ") !== input.contents.join(", ")) {
        changes.push({
          field: "Isi paket",
          before: target.contents.join(", "),
          after: input.contents.join(", "),
        });
      }
      if (target.isPublished !== input.isPublished) {
        changes.push({
          field: "Visibilitas",
          before: target.isPublished ? "Ditampilkan" : "Disembunyikan",
          after: input.isPublished ? "Ditampilkan" : "Disembunyikan",
        });
      }
      if (changes.length === 0) {
        changes.push({ field: "Detail paket", before: "Versi lama", after: "Diperbarui" });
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
        changes,
      });
      return { ok: true, message: `Perubahan paket "${input.name}" berhasil disimpan.` };
    },
    [snackBoxes, appendAudit],
  );

  const toggleSnackBoxVisibility = useCallback(
    (id: string): ActionFeedback => {
      const target = snackBoxes.find((b) => b.id === id);
      if (!target) return { ok: false, message: "Paket tidak ditemukan." };
      const next = !target.isPublished;
      setSnackBoxes((prev) =>
        prev.map((b) =>
          b.id === id
            ? { ...b, isPublished: next, version: b.version + 1, updatedAt: nowWibIso() }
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
      return {
        ok: true,
        message: `Paket "${target.name}" kini ${next ? "ditampilkan" : "disembunyikan"}.`,
      };
    },
    [snackBoxes, appendAudit],
  );

  const deleteSnackBox = useCallback(
    (id: string): ActionFeedback => {
      const target = snackBoxes.find((b) => b.id === id);
      if (!target) return { ok: false, message: "Paket tidak ditemukan." };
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
    [snackBoxes, appendAudit],
  );

  const createSnackItem = useCallback(
    (input: CreateSnackItemInput): ActionFeedback => {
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
          { field: "Estimasi biaya/pcs", before: null, after: formatRupiah(created.unitCost) },
          {
            field: "Visibilitas",
            before: null,
            after: created.isPublished ? "Ditampilkan" : "Disembunyikan",
          },
        ],
      });
      return { ok: true, message: `Isian "${created.name}" berhasil ditambahkan.` };
    },
    [appendAudit],
  );

  const updateSnackItem = useCallback(
    (id: string, input: CreateSnackItemInput): ActionFeedback => {
      const target = snackItems.find((i) => i.id === id);
      if (!target) return { ok: false, message: "Isian tidak ditemukan." };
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
    [snackItems, appendAudit],
  );

  const toggleSnackItemVisibility = useCallback(
    (id: string): ActionFeedback => {
      const target = snackItems.find((i) => i.id === id);
      if (!target) return { ok: false, message: "Isian tidak ditemukan." };
      const next = !target.isPublished;
      setSnackItems((prev) =>
        prev.map((i) =>
          i.id === id
            ? { ...i, isPublished: next, version: i.version + 1, updatedAt: nowWibIso() }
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
      return {
        ok: true,
        message: `Isian "${target.name}" kini ${next ? "ditampilkan" : "disembunyikan"}.`,
      };
    },
    [snackItems, appendAudit],
  );

  // --- TESTIMONIALS ---
  const createTestimonial = useCallback(
    (input: CreateTestimonialInput): ActionFeedback => {
      const now = nowWibIso();
      const created: SuperadminTestimonial = {
        id: makeId("testi"),
        version: 1,
        ...input,
        submittedAt: now,
        moderatedBy: input.publicationStatus === "PENDING" ? null : profile.fullName,
        moderatedAt: input.publicationStatus === "PENDING" ? null : now,
      };
      setTestimonials((prev) => [created, ...prev]);
      appendAudit({
        action: "CREATE",
        module: "Testimoni",
        entityName: `Ulasan ${created.customerName}`,
        summary: `Menambahkan testimoni pelanggan "${created.customerName}" (${created.rating}/5).`,
        changes: [
          {
            field: "Status publikasi",
            before: null,
            after: FEEDBACK_STATUS_LABEL[created.publicationStatus],
          },
        ],
      });
      return { ok: true, message: `Testimoni dari "${created.customerName}" berhasil ditambahkan.` };
    },
    [appendAudit, profile.fullName],
  );

  const setTestimonialStatus = useCallback(
    (id: string, status: FeedbackStatus): ActionFeedback => {
      const target = testimonials.find((t) => t.id === id);
      if (!target) return { ok: false, message: "Testimoni tidak ditemukan." };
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
      return {
        ok: true,
        message: `Testimoni "${target.customerName}" kini berstatus ${FEEDBACK_STATUS_LABEL[status]}.`,
      };
    },
    [testimonials, appendAudit, profile.fullName],
  );

  const deleteTestimonial = useCallback(
    (id: string): ActionFeedback => {
      const target = testimonials.find((t) => t.id === id);
      if (!target) return { ok: false, message: "Testimoni tidak ditemukan." };
      setTestimonials((prev) => prev.filter((t) => t.id !== id));
      appendAudit({
        action: "DELETE",
        module: "Testimoni",
        entityName: `Ulasan ${target.customerName}`,
        summary: `Menghapus testimoni "${target.customerName}".`,
        changes: [{ field: "Status data", before: "Aktif", after: "Dihapus" }],
      });
      return { ok: true, message: `Testimoni "${target.customerName}" berhasil dihapus.` };
    },
    [testimonials, appendAudit],
  );

  // --- FAQ ---
  const createFaq = useCallback(
    (input: CreateFaqInput): ActionFeedback => {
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
          { field: "Status aktif", before: null, after: created.isActive ? "Aktif" : "Nonaktif" },
          { field: "Sinkron RAG", before: null, after: "Menunggu Sinkron" },
        ],
      });
      return { ok: true, message: "FAQ baru ditambahkan dan masuk antrean sinkronisasi chatbot." };
    },
    [appendAudit],
  );

  const updateFaq = useCallback(
    (id: string, input: CreateFaqInput): ActionFeedback => {
      const target = faqs.find((f) => f.id === id);
      if (!target) return { ok: false, message: "FAQ tidak ditemukan." };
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
          { field: "Sinkron RAG", before: target.syncStatus, after: "PENDING" },
        ],
      });
      return { ok: true, message: "Perubahan FAQ disimpan dan dijadwalkan untuk sinkronisasi." };
    },
    [faqs, appendAudit],
  );

  const toggleFaqActive = useCallback(
    (id: string): ActionFeedback => {
      const target = faqs.find((f) => f.id === id);
      if (!target) return { ok: false, message: "FAQ tidak ditemukan." };
      const next = !target.isActive;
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
      return { ok: true, message: `FAQ berhasil ${next ? "diaktifkan" : "dinonaktifkan"}.` };
    },
    [faqs, appendAudit],
  );

  const deleteFaq = useCallback(
    (id: string): ActionFeedback => {
      const target = faqs.find((f) => f.id === id);
      if (!target) return { ok: false, message: "FAQ tidak ditemukan." };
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
    [faqs, appendAudit],
  );

  // --- FINANCE ---
  const createIncome = useCallback(
    (input: CreateIncomeInput): ActionFeedback => {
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
          { field: "Nominal", before: null, after: formatRupiah(created.totalAmount) },
          { field: "Jumlah item", before: null, after: `${created.quantity} pcs` },
          { field: "Metode bayar", before: null, after: created.paymentMethod },
        ],
      });
      return {
        ok: true,
        message: `Pemasukan ${formatRupiah(created.totalAmount)} berhasil dicatat.`,
      };
    },
    [appendAudit, profile.fullName],
  );

  const voidIncome = useCallback(
    (id: string, reason: string): ActionFeedback => {
      const target = incomes.find((i) => i.id === id);
      if (!target) return { ok: false, message: "Catatan pemasukan tidak ditemukan." };
      if (target.status === "VOID") {
        return { ok: false, message: "Catatan ini sudah dibatalkan (Void)." };
      }
      const trimmedReason = reason.trim();
      if (trimmedReason.length < 5) {
        return { ok: false, message: "Alasan pembatalan wajib diisi minimal 5 karakter." };
      }
      setIncomes((prev) =>
        prev.map((i) =>
          i.id === id
            ? { ...i, status: "VOID", voidReason: trimmedReason, version: i.version + 1 }
            : i,
        ),
      );
      appendAudit({
        action: "VOID",
        module: "Keuangan",
        entityName: `${CHANNEL_LABEL[target.channel]} · ${target.referenceLabel}`,
        summary: `Membatalkan (Void) catatan pemasukan sebesar ${formatRupiah(target.totalAmount)}.`,
        changes: [
          { field: "Status catatan", before: "Aktif (Posted)", after: "Dibatalkan (Void)" },
        ],
        reason: trimmedReason,
      });
      return {
        ok: true,
        message: `Catatan pemasukan ${formatRupiah(target.totalAmount)} dibatalkan (Void).`,
      };
    },
    [incomes, appendAudit],
  );

  const createExpense = useCallback(
    (input: CreateExpenseInput): ActionFeedback => {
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
      appendAudit({
        action: "CREATE",
        module: "Keuangan",
        entityName: `Pengeluaran · ${created.category}`,
        summary: `Mencatat pengeluaran ${created.category} sebesar ${formatRupiah(created.amount)}.`,
        changes: [
          { field: "Nominal", before: null, after: formatRupiah(created.amount) },
          { field: "Kategori", before: null, after: created.category },
          { field: "Event terkait", before: null, after: created.eventName ?? "Umum (Non-event)" },
        ],
      });
      return {
        ok: true,
        message: `Pengeluaran ${formatRupiah(created.amount)} berhasil dicatat.`,
      };
    },
    [appendAudit, profile.fullName],
  );

  const voidExpense = useCallback(
    (id: string, reason: string): ActionFeedback => {
      const target = expenses.find((e) => e.id === id);
      if (!target) return { ok: false, message: "Catatan pengeluaran tidak ditemukan." };
      if (target.status === "VOID") {
        return { ok: false, message: "Catatan ini sudah dibatalkan (Void)." };
      }
      const trimmedReason = reason.trim();
      if (trimmedReason.length < 5) {
        return { ok: false, message: "Alasan pembatalan wajib diisi minimal 5 karakter." };
      }
      setExpenses((prev) =>
        prev.map((e) =>
          e.id === id
            ? { ...e, status: "VOID", voidReason: trimmedReason, version: e.version + 1 }
            : e,
        ),
      );
      appendAudit({
        action: "VOID",
        module: "Keuangan",
        entityName: `Pengeluaran · ${target.category}`,
        summary: `Membatalkan (Void) pengeluaran ${target.category} sebesar ${formatRupiah(target.amount)}.`,
        changes: [
          { field: "Status catatan", before: "Aktif (Posted)", after: "Dibatalkan (Void)" },
        ],
        reason: trimmedReason,
      });
      return {
        ok: true,
        message: `Catatan pengeluaran ${formatRupiah(target.amount)} dibatalkan (Void).`,
      };
    },
    [expenses, appendAudit],
  );

  // --- EVENTS & SPG ---
  const createEvent = useCallback(
    (input: CreateEventInput): ActionFeedback => {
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
          { field: "Lokasi periode", before: null, after: input.firstPeriodLocation },
          {
            field: "Visibilitas",
            before: null,
            after: created.isPublished ? "Ditampilkan" : "Disembunyikan",
          },
        ],
      });
      return { ok: true, message: `Event "${created.name}" berhasil ditambahkan.` };
    },
    [appendAudit],
  );

  const updateEvent = useCallback(
    (id: string, input: UpdateEventInput): ActionFeedback => {
      const target = events.find((e) => e.id === id);
      if (!target) return { ok: false, message: "Event tidak ditemukan." };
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
          {
            field: "Visibilitas",
            before: target.isPublished ? "Ditampilkan" : "Disembunyikan",
            after: input.isPublished ? "Ditampilkan" : "Disembunyikan",
          },
        ],
      });
      return { ok: true, message: `Perubahan event "${input.name}" berhasil disimpan.` };
    },
    [events, appendAudit],
  );

  const toggleEventVisibility = useCallback(
    (id: string): ActionFeedback => {
      const target = events.find((e) => e.id === id);
      if (!target) return { ok: false, message: "Event tidak ditemukan." };
      const next = !target.isPublished;
      setEvents((prev) =>
        prev.map((e) =>
          e.id === id
            ? { ...e, isPublished: next, version: e.version + 1, updatedAt: nowWibIso() }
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
      return {
        ok: true,
        message: `Event "${target.name}" kini ${next ? "ditampilkan" : "disembunyikan"} di Landing Page.`,
      };
    },
    [events, appendAudit],
  );

  const addEventPeriod = useCallback(
    (eventId: string, input: AddEventPeriodInput): ActionFeedback => {
      const target = events.find((e) => e.id === eventId);
      if (!target) return { ok: false, message: "Event tidak ditemukan." };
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
        changes: [
          { field: "Tanggal mulai", before: null, after: input.startsAt },
          { field: "Tanggal selesai", before: null, after: input.endsAt },
          { field: "Lokasi", before: null, after: input.location },
        ],
      });
      return { ok: true, message: `Periode baru ditambahkan ke "${target.name}".` };
    },
    [events, appendAudit],
  );

  const assignSpgToPeriod = useCallback(
    (eventId: string, periodId: string, userId: string): ActionFeedback => {
      const evt = events.find((e) => e.id === eventId);
      const period = evt?.periods.find((p) => p.id === periodId);
      const spg = users.find((u) => u.id === userId && u.role === "SPG");
      if (!evt || !period || !spg) {
        return { ok: false, message: "Event, periode, atau SPG tidak ditemukan." };
      }
      if (!spg.isActive) {
        return { ok: false, message: `Akun SPG "${spg.fullName}" sedang nonaktif.` };
      }
      if (period.assignments.some((a) => a.userId === userId)) {
        return { ok: false, message: `${spg.fullName} sudah ditugaskan pada periode ini.` };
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
        changes: [{ field: "Penugasan SPG", before: "Belum ditugaskan", after: spg.fullName }],
      });
      return { ok: true, message: `${spg.fullName} berhasil ditugaskan ke "${evt.name}".` };
    },
    [events, users, appendAudit],
  );

  const removeSpgAssignment = useCallback(
    (eventId: string, periodId: string, assignmentId: string): ActionFeedback => {
      const evt = events.find((e) => e.id === eventId);
      const period = evt?.periods.find((p) => p.id === periodId);
      const target = period?.assignments.find((a) => a.id === assignmentId);
      if (!evt || !period || !target) {
        return { ok: false, message: "Penugasan SPG tidak ditemukan." };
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
                        assignments: p.assignments.filter((a) => a.id !== assignmentId),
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
        changes: [{ field: "Penugasan SPG", before: target.spgName, after: "Dicabut" }],
      });
      return { ok: true, message: `Penugasan ${target.spgName} berhasil dicabut.` };
    },
    [events, appendAudit],
  );

  // --- STOCK ---
  const dispatchStock = useCallback(
    (input: DispatchStockInput): ActionFeedback => {
      const evt = events.find((e) => e.id === input.eventId);
      const period = evt?.periods.find((p) => p.id === input.periodId);
      const prod = products.find((p) => p.id === input.productId);
      if (!evt || !period || !prod) {
        return { ok: false, message: "Event, periode, atau produk tidak ditemukan." };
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
          { field: "Jumlah dikirim", before: null, after: `${input.dispatchedQty} pcs` },
          { field: "SPG penerima", before: null, after: input.spgName },
          { field: "Status kiriman", before: null, after: "Dalam Pengiriman" },
        ],
      });
      return {
        ok: true,
        message: `Kiriman ${input.dispatchedQty} pcs ${prod.name} dicatat (menunggu konfirmasi SPG).`,
      };
    },
    [events, products, appendAudit],
  );

  const reviseDiscrepancyDelivery = useCallback(
    (deliveryId: string, revisedQty: number, note: string): ActionFeedback => {
      const target = stockDeliveries.find((d) => d.id === deliveryId);
      if (!target) return { ok: false, message: "Data kiriman stok tidak ditemukan." };
      if (target.status !== "NEEDS_REVIEW") {
        return { ok: false, message: "Hanya kiriman berstatus Perlu Ditinjau yang dapat direvisi." };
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
          { field: "Jumlah dikirim", before: `${target.dispatchedQty} pcs`, after: `${revisedQty} pcs` },
          { field: "Status kiriman", before: "Perlu Ditinjau (Selisih)", after: "Dalam Pengiriman" },
        ],
        reason: note.trim() || undefined,
      });
      return {
        ok: true,
        message: `Kiriman direvisi menjadi ${revisedQty} pcs dan dikirim ulang ke ${target.spgName}.`,
      };
    },
    [stockDeliveries, appendAudit],
  );

  const cancelPendingDelivery = useCallback(
    (deliveryId: string, reason: string): ActionFeedback => {
      const target = stockDeliveries.find((d) => d.id === deliveryId);
      if (!target) return { ok: false, message: "Data kiriman stok tidak ditemukan." };
      if (target.status !== "IN_TRANSIT" && target.status !== "NEEDS_REVIEW") {
        return {
          ok: false,
          message: "Kiriman yang sudah diterima atau dibatalkan tidak dapat dibatalkan ulang.",
        };
      }
      const trimmedReason = reason.trim();
      if (trimmedReason.length < 5) {
        return { ok: false, message: "Alasan pembatalan wajib diisi minimal 5 karakter." };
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
        changes: [{ field: "Status kiriman", before: target.status, after: "Dibatalkan" }],
        reason: trimmedReason,
      });
      return { ok: true, message: `Kiriman ${target.productName} berhasil dibatalkan.` };
    },
    [stockDeliveries, appendAudit],
  );

  // --- USERS ---
  const createUser = useCallback(
    (input: CreateUserInput): ActionFeedback => {
      const created: SuperadminUser = {
        id: makeId("usr"),
        version: 1,
        ...input,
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
          { field: "Wajib ganti sandi", before: null, after: "Ya (login pertama)" },
        ],
      });
      return {
        ok: true,
        message: `Akun "${created.fullName}" dibuat. Pengguna wajib mengganti kata sandi saat login pertama.`,
      };
    },
    [appendAudit],
  );

  const updateUser = useCallback(
    (id: string, input: UpdateUserInput): ActionFeedback => {
      const target = users.find((u) => u.id === id);
      if (!target) return { ok: false, message: "Pengguna tidak ditemukan." };

      // Guard: jangan ubah role satu-satunya SUPERADMIN aktif
      if (target.role === "SUPERADMIN" && input.role !== "SUPERADMIN" && target.isActive) {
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

      const changes: AuditDiffItem[] = [];
      if (target.fullName !== input.fullName) {
        changes.push({ field: "Nama lengkap", before: target.fullName, after: input.fullName });
      }
      if (target.role !== input.role) {
        changes.push({ field: "Peran", before: target.role, after: input.role });
      }
      if (target.email !== input.email) {
        changes.push({ field: "Email", before: target.email, after: input.email });
      }
      if (target.phoneNumber !== input.phoneNumber) {
        changes.push({ field: "No. telepon", before: target.phoneNumber, after: input.phoneNumber });
      }
      if (changes.length === 0) {
        changes.push({ field: "Profil pengguna", before: "Versi lama", after: "Diperbarui" });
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
        changes,
      });
      return { ok: true, message: `Profil akun "${input.fullName}" berhasil disimpan.` };
    },
    [users, appendAudit],
  );

  const toggleUserActive = useCallback(
    (id: string): ActionFeedback => {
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
      setUsers((prev) =>
        prev.map((u) =>
          u.id === id ? { ...u, isActive: nextActive, version: u.version + 1 } : u,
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
      return {
        ok: true,
        message: `Akun "${target.fullName}" kini ${nextActive ? "aktif" : "nonaktif"}.`,
      };
    },
    [users, appendAudit],
  );

  const resetUserPassword = useCallback(
    (id: string): ActionFeedback => {
      const target = users.find((u) => u.id === id);
      if (!target) return { ok: false, message: "Pengguna tidak ditemukan." };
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
    [users, appendAudit],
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
      products,
      snackBoxes,
      snackItems,
      testimonials,
      faqs,
      incomes,
      expenses,
      events,
      stockDeliveries,
      users,
      auditLogs,
      pendingStockReviewCount,
      pendingTestimonialCount,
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
      createTestimonial,
      setTestimonialStatus,
      deleteTestimonial,
      createFaq,
      updateFaq,
      toggleFaqActive,
      deleteFaq,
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
      products,
      snackBoxes,
      snackItems,
      testimonials,
      faqs,
      incomes,
      expenses,
      events,
      stockDeliveries,
      users,
      auditLogs,
      pendingStockReviewCount,
      pendingTestimonialCount,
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
      createTestimonial,
      setTestimonialStatus,
      deleteTestimonial,
      createFaq,
      updateFaq,
      toggleFaqActive,
      deleteFaq,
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
