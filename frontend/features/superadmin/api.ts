import {
  ApiError,
  apiClient,
  fetchAllPaginatedItems,
  unwrapData,
} from "@/lib/api-client";
import { formatCategoryLabel } from "@/lib/format";
import type { AuthRole } from "@/features/auth/types";
import {
  extractFriendlyAuditDiffs,
  resolveAuditDisplay,
  resolveAuditEntityName,
} from "./lib/audit-labels";
import {
  resolveStandaloneImageUrl,
  uploadProductPrimaryImage,
  uploadSnackBoxPrimaryImage,
} from "./lib/media-upload";
import type {
  ChatRetentionCleanupResult,
  ConsignmentBranch,
  ConsignmentPartner,
  DeliveryItemStatus,
  EntityGalleryImage,
  ExpenseReportTreatment,
  FeedbackLinkStatus,
  FeedbackStatus,
  IncomeClass,
  PaymentMethod,
  ProductPriceHistoryItem,
  SalesChannel,
  SalesChannelKind,
  SnackBoxVersionRecord,
  SuperadminAuditLog,
  SuperadminChatMessage,
  SuperadminChatRequest,
  SuperadminChatSession,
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
  SuperadminSyncJob,
  SuperadminTestimonial,
  SuperadminUser,
  SyncJobStatus,
} from "./types";

export interface NamedRef {
  id: string;
  name: string;
  code?: string;
}

export interface SuperadminRemoteBundle {
  heroSlides: SuperadminHeroSlide[];
  heroSettingVersion?: number;
  productCategories: SuperadminProductCategory[];
  salesChannels: NamedRef[];
  salesChannelRecords: SuperadminSalesChannel[];
  consignmentPartners: ConsignmentPartner[];
  consignmentBranches: ConsignmentBranch[];
  incomeCategories: SuperadminIncomeCategory[];
  expenseCategories: SuperadminExpenseCategory[];
  products: SuperadminProduct[];
  snackBoxes: SuperadminSnackBox[];
  snackItems: SuperadminSnackItem[];
  testimonials: SuperadminTestimonial[];
  feedbackLinks: SuperadminFeedbackLink[];
  faqs: SuperadminFaq[];
  syncJobs: SuperadminSyncJob[];
  incomes: SuperadminIncome[];
  expenses: SuperadminExpense[];
  events: SuperadminEvent[];
  dailyStocks: SuperadminDailyStock[];
  stockDeliveries: SuperadminStockDelivery[];
  users: SuperadminUser[];
  auditLogs: SuperadminAuditLog[];
  /** Tahun kalender yang benar-benar memiliki transaksi di backend (`meta.available_years`). */
  availableYears: number[];
}

function makeIdempotencyKey(prefix: string): string {
  const randomPart =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${randomPart}`.slice(0, 120);
}

// --- Helper mappers ---

function toSlug(label: string): string {
  return (
    label
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "lainnya"
  );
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

async function safeGet<T>(
  path: string,
  params?: Record<string, unknown>,
): Promise<T | null> {
  try {
    const { data } = await apiClient.get<T>(path, { params });
    return unwrapData<T>(data);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
      return null;
    }
    throw error;
  }
}

/**
 * Mengambil seluruh halaman dari endpoint berpaginasi backend (100 item/halaman)
 * lalu menggabungkannya kembali ke bentuk objek `{ [primaryKey]: items }` agar
 * seluruh tampilan dan kalkulasi Superadmin tidak pernah terpotong di 100 data.
 */
async function safeGetAllPages<
  T extends Record<string, unknown>,
  K extends keyof T & string,
>(
  path: string,
  primaryKey: K,
  params?: Record<string, unknown>,
  fallbackKey?: keyof T & string,
): Promise<T> {
  const items = await fetchAllPaginatedItems<unknown>(
    path,
    (payload) => {
      const primary = payload[primaryKey];
      if (Array.isArray(primary)) return primary;
      if (fallbackKey && Array.isArray(payload[fallbackKey])) {
        return payload[fallbackKey] as unknown[];
      }
      return [];
    },
    params,
  );
  return { [primaryKey]: items } as T;
}

export async function fetchSuperadminRemoteBundle(): Promise<SuperadminRemoteBundle> {
  const [
    heroSetting,
    prodCatsRes,
    channelsRes,
    partnersRes,
    branchesRes,
    incCatsRes,
    expCatsRes,
    productsRes,
    snackBoxesRes,
    feedbacksRes,
    feedbackLinksRes,
    faqsRes,
    syncJobsRes,
    eventsRes,
    periodsRes,
    assignmentsRes,
    dailyStocksRes,
    stockUtilRes,
    deliveriesRes,
    usersRes,
    bestSellersRes,
    dashboardMetaRes,
  ] = await Promise.all([
    safeGet<{
      setting?: {
        version?: number;
        updated_at?: string;
        value?: {
          slides?: Array<{
            id: string;
            title?: string;
            image_url?: string | null;
            alt: string;
            sort_order?: number;
            is_published?: boolean;
            updated_at?: string;
          }>;
        };
      };
    }>("/website-settings/hero_slides"),
    safeGetAllPages<{
      categories?: Array<{
        id: string;
        version?: number;
        name: string;
        is_active?: boolean;
      }>;
    }, "categories">("/product-categories", "categories"),
    safeGetAllPages<{
      sales_channels?: Array<{
        id: string;
        version?: number;
        name: string;
        channel_kind?: SalesChannelKind;
        is_active?: boolean;
        code?: string;
      }>;
      channels?: Array<{
        id: string;
        version?: number;
        name: string;
        channel_kind?: SalesChannelKind;
        is_active?: boolean;
        code?: string;
      }>;
    }, "sales_channels">("/sales-channels", "sales_channels", undefined, "channels"),
    safeGetAllPages<{
      partners?: Array<{
        id: string;
        version?: number;
        name: string;
        is_active?: boolean;
      }>;
    }, "partners">("/consignment-partners", "partners"),
    safeGetAllPages<{
      branches?: Array<{
        id: string;
        version?: number;
        partner_id?: string;
        partner_name?: string | null;
        name: string;
        address?: string | null;
        city?: string | null;
        branch_code?: string | null;
        is_active?: boolean;
      }>;
    }, "branches">("/consignment-branches", "branches"),
    safeGetAllPages<{
      income_categories?: Array<{
        id: string;
        version?: number;
        name: string;
        income_class?: IncomeClass;
        is_active?: boolean;
      }>;
      categories?: Array<{
        id: string;
        version?: number;
        name: string;
        income_class?: IncomeClass;
        is_active?: boolean;
      }>;
    }, "income_categories">("/income-categories", "income_categories", undefined, "categories"),
    safeGetAllPages<{
      expense_categories?: Array<{
        id: string;
        version?: number;
        name: string;
        report_treatment?: ExpenseReportTreatment | null;
        is_active?: boolean;
      }>;
      categories?: Array<{
        id: string;
        version?: number;
        name: string;
        report_treatment?: ExpenseReportTreatment | null;
        is_active?: boolean;
      }>;
    }, "expense_categories">("/expense-categories", "expense_categories", undefined, "categories"),
    safeGetAllPages<{
      products?: Array<{
        id: string;
        version: number;
        name: string;
        product_category_id?: string;
        category_id?: string;
        category_name?: string;
        retail_price: string | number;
        hpp: string | number;
        composition?: string | null;
        description?: string | null;
        primary_image_url?: string | null;
        is_active?: boolean;
        can_sell_individually?: boolean;
        is_best_seller?: boolean;
        is_published: boolean;
        updated_at?: string;
      }>;
    }, "products">("/products", "products"),
    safeGetAllPages<{
      snackboxes?: Array<{
        id: string;
        version: number;
        name: string;
        suggested_retail_price?: string | number;
        packaging_cost?: string | number;
        description?: string | null;
        primary_image_url?: string | null;
        is_published: boolean;
        items?: Array<{ product_name?: string; quantity?: number }>;
        updated_at?: string;
      }>;
    }, "snackboxes">("/snackboxes", "snackboxes"),
    safeGetAllPages<{
      feedbacks?: Array<{
        id: string;
        version: number;
        customer_name: string;
        organization?: string | null;
        rating: number;
        review: string;
        source_text?: string | null;
        submitted_at?: string;
        publication_status: FeedbackStatus;
        moderated_by_name?: string | null;
        moderated_by_username?: string | null;
        moderated_at?: string | null;
      }>;
    }, "feedbacks">("/feedbacks", "feedbacks"),
    safeGetAllPages<{
      feedback_links?: Array<{
        id: string;
        period_id: string;
        event_id: string;
        event_name: string;
        location: string;
        starts_at: string;
        ends_at: string;
        public_code: string;
        status: FeedbackLinkStatus;
        is_accepting_feedback: boolean;
        created_by_name?: string | null;
        created_by_username?: string | null;
        created_by?: string | null;
        created_at: string;
        revoked_at?: string | null;
        revoke_reason?: string | null;
      }>;
    }, "feedback_links">("/feedback-links", "feedback_links"),
    safeGetAllPages<{
      faqs?: Array<{
        id: string;
        version: number;
        question: string;
        answer: string;
        is_active: boolean;
        sync_status?: "SYNCED" | "PENDING" | "FAILED";
        created_at?: string;
        updated_at?: string;
      }>;
    }, "faqs">("/faqs", "faqs"),
    safeGetAllPages<{
      sync_jobs?: Array<{
        id: string;
        entity_id: string;
        operation: "UPSERT" | "DELETE";
        status: SyncJobStatus;
        attempt_count?: number;
        last_error?: string | null;
        next_retry_at?: string | null;
        updated_at?: string;
      }>;
    }, "sync_jobs">("/sync-jobs", "sync_jobs", {
      sort_by: "updated_at",
      sort_order: "desc",
    }),
    safeGetAllPages<{
      events?: Array<{
        id: string;
        version: number;
        name: string;
        description?: string | null;
        image_url?: string | null;
        is_published?: boolean;
        updated_at?: string;
      }>;
    }, "events">("/events", "events"),
    safeGetAllPages<{
      periods?: Array<{
        id: string;
        version?: number;
        event_id: string;
        starts_at: string;
        ends_at: string;
        location: string;
      }>;
    }, "periods">("/event-periods", "periods"),
    safeGetAllPages<{
      assignments?: Array<{
        id: string;
        version?: number;
        period_id: string;
        user_id: string;
        starts_at?: string;
        ends_at?: string;
        revoked_at?: string | null;
        is_revoked?: boolean;
        user_full_name?: string;
        full_name?: string;
        username?: string;
        spg?: {
          id?: string;
          full_name?: string;
          username?: string;
          is_active?: boolean;
        };
        performance_summary?: {
          total_revenue?: string | number;
          total_items_sold?: number;
          total_transactions?: number;
          remaining_stock_pcs?: number;
          remaining_stock_date?: string | null;
        };
      }>;
    }, "assignments">("/event-assignments", "assignments", {
      include_summary: true,
    }),
    safeGetAllPages<{
      daily_stocks?: Array<{
        id: string;
        version: number;
        period_id: string;
        event_id?: string;
        event_name?: string;
        period_location?: string;
        stock_date: string;
        product_id: string;
        product_name?: string;
        category_name?: string | null;
        initial_stock: number;
        real_time_stock: number;
      }>;
    }, "daily_stocks">("/event-daily-stocks", "daily_stocks", {
      sort_by: "stock_date",
      sort_order: "desc",
    }),
    safeGetAllPages<{
      items?: Array<{
        daily_stock_id: string;
        allocated_stock: number;
        received_stock: number;
        in_transit_quantity?: number;
        needs_review_quantity?: number;
        sold_quantity: number;
        manual_adjustment_available?: number;
        remaining_stock: number;
        sell_through_pct?: number | null;
      }>;
    }, "items">("/reports/event-stock-utilization", "items"),
    safeGetAllPages<{
      deliveries?: Array<{
        id: string;
        period_id: string;
        event_id?: string;
        event_name?: string;
        period_location?: string;
        sent_at: string;
        dispatch_note?: string | null;
        items?: Array<{
          id: string;
          version: number;
          daily_stock_id?: string;
          stock_date?: string;
          product_id: string;
          product_name: string;
          quantity: number;
          reported_quantity?: number | null;
          status: DeliveryItemStatus;
          confirmed_by_name?: string | null;
          confirmed_by_username?: string | null;
          confirmed_at?: string | null;
          review_note?: string | null;
          cancel_reason?: string | null;
        }>;
      }>;
    }, "deliveries">("/stock-deliveries", "deliveries", {
      include_items: true,
    }),
    safeGetAllPages<{
      users?: Array<{
        id: string;
        version: number;
        full_name: string;
        username: string;
        email: string;
        phone_number?: string | null;
        address?: string | null;
        role: AuthRole;
        is_active: boolean;
        must_change_password: boolean;
        last_login_at?: string | null;
        created_at?: string;
      }>;
    }, "users">("/users", "users"),
    safeGet<{
      products?: Array<{ id: string }>;
    }>("/public/catalog/best-sellers", { limit: 4 }),
    safeGet<{
      meta?: {
        available_years?: number[];
      };
    }>("/dashboard/overview", { period: "this_month" }),
  ]);

  const nowIso = new Date().toISOString();

  const heroSlides: SuperadminHeroSlide[] = (
    heroSetting?.setting?.value?.slides ?? []
  ).map((s, idx) => ({
    id: s.id,
    version: heroSetting?.setting?.version ?? 1,
    title: s.title?.trim() || s.alt || `Poster #${idx + 1}`,
    altText: s.alt,
    imageUrl: s.image_url ?? null,
    sortOrder: s.sort_order ?? idx + 1,
    isPublished: s.is_published ?? true,
    updatedAt: s.updated_at ?? heroSetting?.setting?.updated_at ?? nowIso,
  }));

  const productCategories: SuperadminProductCategory[] = (
    prodCatsRes?.categories ?? []
  ).map((c) => ({
    id: c.id,
    version: c.version ?? 1,
    name: c.name,
    isActive: c.is_active ?? true,
  }));
  const rawChannels = channelsRes?.sales_channels ?? channelsRes?.channels ?? [];
  const salesChannels: NamedRef[] = rawChannels.map((c) => ({
    id: c.id,
    name: c.name,
    code: c.code ?? c.channel_kind,
  }));
  const salesChannelRecords: SuperadminSalesChannel[] = rawChannels.map(
    (c) => ({
      id: c.id,
      version: c.version ?? 1,
      name: c.name,
      channelKind: c.channel_kind ?? "DIRECT",
      isActive: c.is_active ?? true,
    }),
  );
  const consignmentPartners: ConsignmentPartner[] = (
    partnersRes?.partners ?? []
  ).map((p) => ({
    id: p.id,
    version: p.version ?? 1,
    name: p.name,
    isActive: p.is_active ?? true,
  }));
  const incomeCategories: SuperadminIncomeCategory[] = (
    incCatsRes?.income_categories ??
    incCatsRes?.categories ??
    []
  ).map((c) => ({
    id: c.id,
    version: c.version ?? 1,
    name: c.name,
    incomeClass: c.income_class ?? "OTHER_REVENUE",
    isActive: c.is_active ?? true,
  }));
  const expenseCategories: SuperadminExpenseCategory[] = (
    expCatsRes?.expense_categories ??
    expCatsRes?.categories ??
    []
  ).map((c) => ({
    id: c.id,
    version: c.version ?? 1,
    name: c.name,
    reportTreatment: c.report_treatment ?? "UNCLASSIFIED",
    isActive: c.is_active ?? true,
  }));

  const bestSellerIds = new Set(
    (bestSellersRes?.products ?? []).map((item) => item.id),
  );
  const products: SuperadminProduct[] = [];
  const snackItems: SuperadminSnackItem[] = [];
  for (const p of productsRes?.products ?? []) {
    if (p.can_sell_individually === false) {
      snackItems.push({
        id: p.id,
        version: p.version,
        name: p.name,
        unitCost: Number(p.hpp ?? 0),
        imageUrl: p.primary_image_url ?? null,
        isPublished: p.is_published,
        updatedAt: p.updated_at ?? nowIso,
      });
    } else {
      const catLabel = formatCategoryLabel(p.category_name ?? "");
      products.push({
        id: p.id,
        version: p.version,
        name: p.name,
        categorySlug: p.product_category_id ?? p.category_id ?? toSlug(catLabel),
        categoryLabel: catLabel,
        unitPrice: Number(p.retail_price ?? 0),
        hpp: Number(p.hpp ?? 0),
        composition: p.composition ?? "",
        description: p.description ?? "",
        imageUrl: p.primary_image_url ?? null,
        isAvailable: p.is_active ?? true,
        isBestSeller: bestSellerIds.has(p.id) || Boolean(p.is_best_seller),
        isPublished: p.is_published,
        updatedAt: p.updated_at ?? nowIso,
      });
    }
  }

  const snackBoxes: SuperadminSnackBox[] = (snackBoxesRes?.snackboxes ?? []).map(
    (sb) => ({
      id: sb.id,
      version: sb.version,
      name: sb.name,
      pricePerPiece: Number(sb.suggested_retail_price ?? 0),
      packagingCost: Number(sb.packaging_cost ?? 0),
      contents: (sb.items ?? []).map((i) =>
        i.quantity && i.quantity > 1
          ? `${i.product_name ?? "Item"} (${i.quantity}x)`
          : (i.product_name ?? "Item"),
      ),
      description: sb.description ?? "",
      imageUrl: sb.primary_image_url ?? null,
      isPublished: sb.is_published,
      updatedAt: sb.updated_at ?? nowIso,
    }),
  );

  const testimonials: SuperadminTestimonial[] = (
    feedbacksRes?.feedbacks ?? []
  ).map((fb) => ({
    id: fb.id,
    version: fb.version,
    customerName: fb.organization?.trim()
      ? `${fb.customer_name} · ${fb.organization.trim()}`
      : fb.customer_name,
    rating: fb.rating,
    quote: fb.review,
    sourceLabel: fb.source_text?.trim() || "Pelanggan AK Bakery",
    submittedAt: fb.submitted_at ?? nowIso,
    publicationStatus: fb.publication_status,
    moderatedBy: fb.moderated_by_name ?? fb.moderated_by_username ?? null,
    moderatedAt: fb.moderated_at ?? null,
  }));

  const feedbackLinks: SuperadminFeedbackLink[] = (
    feedbackLinksRes?.feedback_links ?? []
  ).map((fl) => ({
    id: fl.id,
    periodId: fl.period_id,
    eventId: fl.event_id,
    eventName: fl.event_name,
    location: fl.location,
    startsAt: fl.starts_at,
    endsAt: fl.ends_at,
    publicCode: fl.public_code,
    status: fl.status,
    isAcceptingFeedback: Boolean(fl.is_accepting_feedback),
    createdBy:
      fl.created_by_name ?? fl.created_by_username ?? fl.created_by ?? "Owner",
    createdAt: fl.created_at ?? nowIso,
    revokedAt: fl.revoked_at ?? null,
    revokeReason: fl.revoke_reason ?? null,
  }));

  const syncJobs: SuperadminSyncJob[] = (syncJobsRes?.sync_jobs ?? []).map(
    (job) => ({
      id: job.id,
      entityId: job.entity_id,
      operation: job.operation,
      status: job.status,
      attemptCount: job.attempt_count ?? 0,
      lastError: job.last_error ?? null,
      nextRetryAt: job.next_retry_at ?? null,
      updatedAt: job.updated_at ?? nowIso,
    }),
  );

  const latestSyncByFaqId = new Map<string, SuperadminSyncJob>();
  for (const job of syncJobs) {
    if (!latestSyncByFaqId.has(job.entityId)) {
      latestSyncByFaqId.set(job.entityId, job);
    }
  }

  const faqs: SuperadminFaq[] = (faqsRes?.faqs ?? []).map((f) => {
    const latestJob = latestSyncByFaqId.get(f.id) ?? null;
    const derivedStatus =
      latestJob?.status === "FAILED"
        ? "FAILED"
        : latestJob?.status === "PENDING" || latestJob?.status === "PROCESSING"
          ? "PENDING"
          : f.sync_status ?? "SYNCED";
    return {
      id: f.id,
      version: f.version,
      question: f.question,
      answer: f.answer,
      isActive: f.is_active,
      syncStatus: derivedStatus,
      latestSyncJob: latestJob,
      createdAt: f.created_at ?? nowIso,
      updatedAt: f.updated_at ?? nowIso,
    };
  });

  // Transaksi keuangan & audit log tidak lagi ditarik bulk di initial bundle;
  // masing-masing halaman memuat secara real-time via server-side pagination & data.summary.
  const incomes: SuperadminIncome[] = [];
  const expenses: SuperadminExpense[] = [];

  const pendingDeliveryByPeriod = new Map<string, number>();
  for (const del of deliveriesRes?.deliveries ?? []) {
    const pendingItems = (del.items ?? []).filter(
      (item) => item.status === "IN_TRANSIT" || item.status === "NEEDS_REVIEW",
    ).length;
    if (pendingItems > 0) {
      pendingDeliveryByPeriod.set(
        del.period_id,
        (pendingDeliveryByPeriod.get(del.period_id) ?? 0) + pendingItems,
      );
    }
  }

  const assignmentsByPeriodId = new Map<
    string,
    SuperadminEvent["periods"][number]["assignments"]
  >();
  for (const asg of assignmentsRes?.assignments ?? []) {
    if (asg.is_revoked || asg.revoked_at) continue;
    const summary = asg.performance_summary;
    const list = assignmentsByPeriodId.get(asg.period_id) ?? [];
    list.push({
      id: asg.id,
      version: asg.version ?? 1,
      userId: asg.user_id,
      startsAt: asg.starts_at,
      endsAt: asg.ends_at,
      spgName:
        asg.spg?.full_name ??
        asg.user_full_name ??
        asg.full_name ??
        asg.spg?.username ??
        asg.username ??
        "SPG",
      salesCount: Number(summary?.total_transactions ?? 0),
      itemsSold: Number(summary?.total_items_sold ?? 0),
      revenue: Number(summary?.total_revenue ?? 0),
      remainingStockPcs: Number(summary?.remaining_stock_pcs ?? 0),
      pendingConfirmations: pendingDeliveryByPeriod.get(asg.period_id) ?? 0,
    });
    assignmentsByPeriodId.set(asg.period_id, list);
  }

  const periodsByEventId = new Map<string, SuperadminEvent["periods"]>();
  for (const p of periodsRes?.periods ?? []) {
    const list = periodsByEventId.get(p.event_id) ?? [];
    list.push({
      id: p.id,
      version: p.version ?? 1,
      startsAt: p.starts_at,
      endsAt: p.ends_at,
      location: p.location,
      assignments: assignmentsByPeriodId.get(p.id) ?? [],
    });
    periodsByEventId.set(p.event_id, list);
  }

  const events: SuperadminEvent[] = (eventsRes?.events ?? []).map((ev) => ({
    id: ev.id,
    version: ev.version,
    name: ev.name,
    description: ev.description ?? "",
    imageUrl: ev.image_url ?? null,
    isPublished: Boolean(ev.is_published),
    periods: (periodsByEventId.get(ev.id) ?? []).sort(
      (a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime(),
    ),
    updatedAt: ev.updated_at ?? nowIso,
  }));

  const stockUtilById = new Map(
    (stockUtilRes?.items ?? []).map((u) => [u.daily_stock_id, u]),
  );

  const dailyStocks: SuperadminDailyStock[] = (
    dailyStocksRes?.daily_stocks ?? []
  ).map((ds) => {
    const util = stockUtilById.get(ds.id);
    const received = util?.received_stock ?? ds.real_time_stock;
    const sold = util?.sold_quantity ?? Math.max(0, received - ds.real_time_stock);
    return {
      id: ds.id,
      version: ds.version,
      eventId: ds.event_id ?? "",
      eventName: ds.event_name ?? "Event AK Bakery",
      periodId: ds.period_id,
      periodLocation: ds.period_location ?? "",
      stockDate: ds.stock_date,
      productId: ds.product_id,
      productName: ds.product_name ?? "Produk",
      categoryName: formatCategoryLabel(ds.category_name ?? ""),
      initialStock: ds.initial_stock,
      realTimeStock: ds.real_time_stock,
      receivedStock: received,
      inTransitQty: util?.in_transit_quantity ?? 0,
      needsReviewQty: util?.needs_review_quantity ?? 0,
      soldQty: sold,
      manualAdjustment: util?.manual_adjustment_available ?? 0,
      sellThroughPct: util?.sell_through_pct ?? null,
    };
  });

  const stockDeliveries: SuperadminStockDelivery[] = [];
  for (const del of deliveriesRes?.deliveries ?? []) {
    const periodSpgNames = (assignmentsByPeriodId.get(del.period_id) ?? [])
      .map((a) => a.spgName)
      .filter(Boolean);
    const fallbackSpgLabel =
      periodSpgNames.length > 0 ? periodSpgNames.join(", ") : "SPG Bertugas";
    for (const item of del.items ?? []) {
      stockDeliveries.push({
        id: item.id,
        version: item.version,
        dailyStockId: item.daily_stock_id,
        eventId: del.event_id ?? "",
        eventName: del.event_name ?? "Event AK Bakery",
        periodId: del.period_id,
        periodLabel: del.period_location ?? del.period_id,
        targetDate: item.stock_date ?? del.sent_at.slice(0, 10),
        productId: item.product_id,
        productName: item.product_name,
        dispatchedQty: item.quantity,
        reportedQty: item.reported_quantity ?? null,
        status: item.status,
        spgName:
          item.confirmed_by_name ??
          item.confirmed_by_username ??
          fallbackSpgLabel,
        sentAt: del.sent_at,
        confirmedAt: item.confirmed_at ?? null,
        dispatchNote: del.dispatch_note ?? "",
        reviewNote: item.review_note ?? null,
        cancelReason: item.cancel_reason ?? null,
      });
    }
  }

  const users: SuperadminUser[] = (usersRes?.users ?? []).map((u) => ({
    id: u.id,
    version: u.version,
    fullName: u.full_name,
    username: u.username,
    email: u.email,
    phoneNumber: u.phone_number ?? "",
    address: u.address ?? "",
    role: u.role,
    isActive: u.is_active,
    mustChangePassword: u.must_change_password,
    lastActiveAt: u.last_login_at ?? null,
    createdAt: u.created_at ?? nowIso,
  }));

  const auditLogs: SuperadminAuditLog[] = [];

  const consignmentBranches: ConsignmentBranch[] = (
    branchesRes?.branches ?? []
  ).map((b) => ({
    id: b.id,
    version: b.version ?? 1,
    partnerId: b.partner_id ?? "",
    partnerName: b.partner_name ?? "Transmart",
    name: b.name,
    address: b.address ?? null,
    city: b.city ?? "",
    branchCode: b.branch_code ?? null,
    isActive: b.is_active ?? true,
  }));

  const currentWibYear =
    Number(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
      }).format(new Date()),
    ) || new Date().getFullYear();

  const availableYearSet = new Set<number>([currentWibYear]);
  for (const yr of dashboardMetaRes?.meta?.available_years ?? []) {
    if (Number.isInteger(yr) && yr >= 2000 && yr <= 2100) {
      availableYearSet.add(yr);
    }
  }
  const availableYears = [...availableYearSet].sort((a, b) => b - a);

  return {
    heroSlides,
    heroSettingVersion: heroSetting?.setting?.version,
    productCategories,
    salesChannels,
    salesChannelRecords,
    consignmentPartners,
    consignmentBranches,
    incomeCategories,
    expenseCategories,
    products,
    snackBoxes,
    snackItems,
    testimonials,
    feedbackLinks,
    faqs,
    syncJobs,
    incomes,
    expenses,
    events,
    dailyStocks,
    stockDeliveries,
    users,
    auditLogs,
    availableYears,
  };
}

// --- Superadmin Write Endpoints ---

export async function putSuperadminHeroSlides(
  slides: SuperadminHeroSlide[],
  settingVersion?: number,
): Promise<number | undefined> {
  const sorted = [...slides].sort((a, b) => a.sortOrder - b.sortOrder);
  const ordered = await Promise.all(
    sorted.map(async (s, idx) => ({
      id: s.id,
      title: s.title,
      image_url: (await resolveStandaloneImageUrl(s.imageUrl, "hero")) ?? "",
      alt: s.altText,
      sort_order: idx + 1,
      is_published: s.isPublished,
    })),
  );
  const body: { version?: number; value: { slides: typeof ordered } } = {
    value: { slides: ordered },
  };
  if (settingVersion !== undefined) body.version = settingVersion;
  const { data } = await apiClient.put<{ setting?: { version?: number } }>(
    "/website-settings/hero_slides",
    body,
  );
  return unwrapData<{ setting?: { version?: number } }>(data).setting?.version;
}

export interface SuperadminWhatsAppSetting {
  whatsappNumber: string;
  displayPhone: string | null;
  defaultMessageTemplate: string;
  isEnabled: boolean;
  version?: number;
  updatedAt?: string | null;
  updatedByName?: string | null;
}

interface BackendWhatsAppSettingRow {
  key: string;
  version?: number;
  updated_at?: string | null;
  updated_by_name?: string | null;
  value?: {
    whatsapp_number?: string;
    display_phone?: string | null;
    default_message_template?: string;
    is_enabled?: boolean;
  };
}

export async function fetchSuperadminWhatsAppSetting(): Promise<SuperadminWhatsAppSetting | null> {
  const res = await safeGet<{ setting?: BackendWhatsAppSettingRow }>(
    "/website-settings/whatsapp_order",
  );
  const setting = res?.setting;
  if (!setting?.value?.whatsapp_number) return null;
  return {
    whatsappNumber: setting.value.whatsapp_number,
    displayPhone: setting.value.display_phone ?? null,
    defaultMessageTemplate:
      setting.value.default_message_template ??
      "Halo AK Bakery, saya ingin menanyakan produk dan pemesanan.",
    isEnabled: setting.value.is_enabled ?? true,
    version: setting.version,
    updatedAt: setting.updated_at ?? null,
    updatedByName: setting.updated_by_name ?? null,
  };
}

export async function putSuperadminWhatsAppSetting(input: {
  whatsappNumber: string;
  displayPhone: string | null;
  defaultMessageTemplate: string;
  isEnabled: boolean;
  version?: number;
}): Promise<SuperadminWhatsAppSetting> {
  const body: {
    version?: number;
    value: {
      whatsapp_number: string;
      display_phone: string | null;
      default_message_template: string;
      is_enabled: boolean;
    };
  } = {
    value: {
      whatsapp_number: input.whatsappNumber,
      display_phone: input.displayPhone?.trim() || null,
      default_message_template: input.defaultMessageTemplate.trim(),
      is_enabled: input.isEnabled,
    },
  };
  if (input.version !== undefined) body.version = input.version;

  const { data } = await apiClient.put<{ setting?: BackendWhatsAppSettingRow }>(
    "/website-settings/whatsapp_order",
    body,
  );
  const saved = unwrapData<{ setting?: BackendWhatsAppSettingRow }>(data).setting;
  return {
    whatsappNumber: saved?.value?.whatsapp_number ?? input.whatsappNumber,
    displayPhone: saved?.value?.display_phone ?? input.displayPhone,
    defaultMessageTemplate:
      saved?.value?.default_message_template ?? input.defaultMessageTemplate,
    isEnabled: saved?.value?.is_enabled ?? input.isEnabled,
    version: saved?.version ?? (input.version !== undefined ? input.version + 1 : 1),
    updatedAt: saved?.updated_at ?? new Date().toISOString(),
    updatedByName: saved?.updated_by_name ?? null,
  };
}

export async function postSuperadminProduct(
  payload: {
    product_category_id: string;
    name: string;
    retail_price: number;
    hpp: number;
    composition?: string;
    description?: string;
    is_active: boolean;
    can_sell_individually: boolean;
    is_published: boolean;
  },
  pendingImageDataUrl?: string | null,
): Promise<void> {
  const { data } = await apiClient.post<{ product?: { id: string } }>(
    "/products",
    payload,
  );
  const createdId = unwrapData<{ product?: { id: string } }>(data).product?.id;
  if (createdId && pendingImageDataUrl?.startsWith("data:image/")) {
    await uploadProductPrimaryImage(createdId, pendingImageDataUrl);
  }
}

export async function patchSuperadminProduct(
  id: string,
  payload: Record<string, unknown> & { version: number },
  pendingImageDataUrl?: string | null,
): Promise<void> {
  await apiClient.patch(`/products/${id}`, payload);
  if (pendingImageDataUrl?.startsWith("data:image/")) {
    await uploadProductPrimaryImage(id, pendingImageDataUrl);
  }
}

export async function postSuperadminSnackBox(
  payload: {
    name: string;
    packaging_cost: number;
    description?: string;
    is_published: boolean;
    items: Array<{ product_id: string; quantity: number }>;
  },
  pendingImageDataUrl?: string | null,
): Promise<void> {
  const { data } = await apiClient.post<{ snackbox?: { id: string } }>(
    "/snackboxes",
    payload,
  );
  const createdId = unwrapData<{ snackbox?: { id: string } }>(data).snackbox?.id;
  if (createdId && pendingImageDataUrl?.startsWith("data:image/")) {
    await uploadSnackBoxPrimaryImage(createdId, pendingImageDataUrl);
  }
}

export async function patchSuperadminSnackBox(
  id: string,
  payload: Record<string, unknown> & { version: number },
  pendingImageDataUrl?: string | null,
): Promise<void> {
  await apiClient.patch(`/snackboxes/${id}`, payload);
  if (pendingImageDataUrl?.startsWith("data:image/")) {
    await uploadSnackBoxPrimaryImage(id, pendingImageDataUrl);
  }
}

export async function postSuperadminFeedbackLink(
  periodId: string,
): Promise<void> {
  await apiClient.post("/feedback-links", { period_id: periodId });
}

export async function postRevokeSuperadminFeedbackLink(
  id: string,
  reason?: string,
): Promise<void> {
  await apiClient.post(`/feedback-links/${id}/revoke`, {
    reason: reason?.trim() ? reason.trim() : null,
  });
}

export async function patchSuperadminTestimonialStatus(
  id: string,
  publicationStatus: FeedbackStatus,
  version: number,
): Promise<void> {
  await apiClient.patch(`/feedbacks/${id}/moderation`, {
    publication_status: publicationStatus,
    version,
  });
}

export async function deleteSuperadminTestimonial(
  id: string,
  version: number,
): Promise<void> {
  await apiClient.delete(`/feedbacks/${id}`, {
    params: { version },
  });
}

export async function postSuperadminFaq(payload: {
  question: string;
  answer: string;
  is_active: boolean;
}): Promise<void> {
  await apiClient.post("/faqs", payload);
}

export async function patchSuperadminFaq(
  id: string,
  payload: {
    question?: string;
    answer?: string;
    is_active?: boolean;
    version: number;
  },
): Promise<void> {
  await apiClient.patch(`/faqs/${id}`, payload);
}

export async function deleteSuperadminFaq(id: string): Promise<void> {
  await apiClient.delete(`/faqs/${id}`);
}

export async function postRetrySyncJob(jobId: string): Promise<void> {
  await apiClient.post(`/sync-jobs/${encodeURIComponent(jobId)}/retry`);
}

export async function postProcessSyncJobs(limit = 20): Promise<void> {
  await apiClient.post("/sync-jobs/process", { limit });
}

export async function postSuperadminNonSaleIncome(payload: {
  category_id: string;
  transaction_date: string;
  amount: number;
  payment_method: PaymentMethod;
  description?: string;
}): Promise<void> {
  await apiClient.post("/incomes", payload, {
    headers: { "Idempotency-Key": makeIdempotencyKey("inc") },
  });
}

export async function patchSuperadminIncome(
  id: string,
  payload: {
    version: number;
    reason: string;
    category_id?: string;
    transaction_date?: string;
    amount?: string;
    payment_method?: PaymentMethod;
    description?: string | null;
  },
): Promise<void> {
  await apiClient.patch(`/incomes/${encodeURIComponent(id)}`, payload);
}

export async function postSuperadminManualSale(payload: {
  entry_mode?: "OWNER_MANUAL" | "OWNER_EVENT_BACKFILL";
  timing_basis?: "DATE_ONLY" | "EXACT";
  transaction_at?: string;
  channel_id: string;
  branch_id?: string | null;
  period_id?: string | null;
  transaction_date: string;
  payment_method: PaymentMethod;
  customer_name?: string;
  entry_reason?: string;
  items: Array<{
    product_id?: string;
    snackbox_id?: string;
    quantity: number;
    unit_price?: number;
    unit_hpp?: number;
  }>;
}): Promise<void> {
  const {
    entry_mode,
    timing_basis,
    transaction_at,
    branch_id,
    period_id,
    ...rest
  } = payload;
  const resolvedTimingBasis =
    timing_basis === "EXACT" && transaction_at ? "EXACT" : "DATE_ONLY";
  await apiClient.post(
    "/sales",
    {
      entry_mode: entry_mode ?? "OWNER_MANUAL",
      timing_basis: resolvedTimingBasis,
      ...(resolvedTimingBasis === "EXACT" && transaction_at
        ? { transaction_at }
        : {}),
      ...(branch_id ? { branch_id } : {}),
      ...(period_id ? { period_id } : {}),
      ...rest,
    },
    { headers: { "Idempotency-Key": makeIdempotencyKey("sale") } },
  );
}

export async function patchSuperadminSale(
  id: string,
  payload: {
    version: number;
    reason: string;
    payment_method?: PaymentMethod;
    customer_name?: string | null;
    customer_whatsapp?: string | null;
    branch_id?: string | null;
    transaction_date?: string;
  },
): Promise<void> {
  await apiClient.patch(`/sales/${encodeURIComponent(id)}`, payload);
}

export async function postVoidSaleOrIncome(
  kind: "SALE" | "NON_SALE",
  id: string,
  version: number,
  voidReason: string,
): Promise<void> {
  const path = kind === "SALE" ? `/sales/${id}/void` : `/incomes/${id}/void`;
  await apiClient.post(path, { version, void_reason: voidReason });
}

export async function postSuperadminExpense(payload: {
  category_id: string;
  transaction_date: string;
  amount: number;
  payment_method: PaymentMethod;
  description?: string;
  period_id?: string | null;
  branch_id?: string | null;
}): Promise<void> {
  const { period_id, branch_id, ...rest } = payload;
  await apiClient.post(
    "/expenses",
    {
      ...rest,
      ...(period_id ? { period_id } : {}),
      ...(branch_id ? { branch_id } : {}),
    },
    { headers: { "Idempotency-Key": makeIdempotencyKey("exp") } },
  );
}

export async function patchSuperadminExpense(
  id: string,
  payload: {
    version: number;
    reason: string;
    category_id?: string;
    transaction_date?: string;
    amount?: string;
    payment_method?: PaymentMethod;
    description?: string | null;
    period_id?: string | null;
    branch_id?: string | null;
  },
): Promise<void> {
  await apiClient.patch(`/expenses/${encodeURIComponent(id)}`, payload);
}

export async function postVoidExpense(
  id: string,
  version: number,
  voidReason: string,
): Promise<void> {
  await apiClient.post(`/expenses/${id}/void`, {
    version,
    void_reason: voidReason,
  });
}

export async function postSuperadminEvent(payload: {
  name: string;
  description?: string;
  image_url?: string | null;
  is_published?: boolean;
}): Promise<string> {
  const resolvedImageUrl = await resolveStandaloneImageUrl(
    payload.image_url,
    "events",
  );
  const { data } = await apiClient.post<{ event?: { id: string } }>("/events", {
    ...payload,
    image_url: resolvedImageUrl,
  });
  const unwrapped = unwrapData<{ event?: { id: string } }>(data);
  return unwrapped.event?.id ?? "";
}

export async function patchSuperadminEvent(
  id: string,
  payload: Record<string, unknown> & { version: number },
): Promise<void> {
  const nextPayload = { ...payload };
  if (typeof nextPayload.image_url === "string") {
    nextPayload.image_url = await resolveStandaloneImageUrl(
      nextPayload.image_url,
      "events",
    );
  }
  await apiClient.patch(`/events/${id}`, nextPayload);
}

export async function postSuperadminEventPeriod(payload: {
  event_id: string;
  starts_at: string;
  ends_at: string;
  location: string;
}): Promise<void> {
  await apiClient.post("/event-periods", payload);
}

export async function patchSuperadminEventPeriod(
  periodId: string,
  payload: {
    version: number;
    starts_at?: string;
    ends_at?: string;
    location?: string;
  },
): Promise<void> {
  await apiClient.patch(`/event-periods/${encodeURIComponent(periodId)}`, payload);
}

export interface EventPeriodDeleteImpact {
  counts: {
    salesPosted: number;
    salesVoid: number;
    expensesPosted: number;
    expensesVoid: number;
    eventAssignments: number;
    eventDailyStocks: number;
    stockDeliveries: number;
    feedbackLinks: number;
    feedbacks: number;
  };
  financialImpact: {
    lostSalesRevenue: number;
    lostExpensesAmount: number;
    netCashflowDelta: number;
  };
  warnings: string[];
}

export async function fetchSuperadminEventPeriodDeleteImpact(
  periodId: string,
): Promise<EventPeriodDeleteImpact> {
  const { data } = await apiClient.get<{
    counts?: {
      sales_posted?: number;
      sales_void?: number;
      expenses_posted?: number;
      expenses_void?: number;
      event_assignments?: number;
      event_daily_stocks?: number;
      stock_deliveries?: number;
      feedback_links?: number;
      feedbacks?: number;
    };
    financial_impact?: {
      lost_sales_revenue?: number | string;
      lost_expenses_amount?: number | string;
      net_cashflow_delta?: number | string;
    };
    warnings?: string[];
  }>(`/event-periods/${encodeURIComponent(periodId)}/delete-impact`);

  const unwrapped = unwrapData<{
    counts?: {
      sales_posted?: number;
      sales_void?: number;
      expenses_posted?: number;
      expenses_void?: number;
      event_assignments?: number;
      event_daily_stocks?: number;
      stock_deliveries?: number;
      feedback_links?: number;
      feedbacks?: number;
    };
    financial_impact?: {
      lost_sales_revenue?: number | string;
      lost_expenses_amount?: number | string;
      net_cashflow_delta?: number | string;
    };
    warnings?: string[];
  }>(data);

  return {
    counts: {
      salesPosted: Number(unwrapped.counts?.sales_posted ?? 0),
      salesVoid: Number(unwrapped.counts?.sales_void ?? 0),
      expensesPosted: Number(unwrapped.counts?.expenses_posted ?? 0),
      expensesVoid: Number(unwrapped.counts?.expenses_void ?? 0),
      eventAssignments: Number(unwrapped.counts?.event_assignments ?? 0),
      eventDailyStocks: Number(unwrapped.counts?.event_daily_stocks ?? 0),
      stockDeliveries: Number(unwrapped.counts?.stock_deliveries ?? 0),
      feedbackLinks: Number(unwrapped.counts?.feedback_links ?? 0),
      feedbacks: Number(unwrapped.counts?.feedbacks ?? 0),
    },
    financialImpact: {
      lostSalesRevenue: Number(
        unwrapped.financial_impact?.lost_sales_revenue ?? 0,
      ),
      lostExpensesAmount: Number(
        unwrapped.financial_impact?.lost_expenses_amount ?? 0,
      ),
      netCashflowDelta: Number(
        unwrapped.financial_impact?.net_cashflow_delta ?? 0,
      ),
    },
    warnings: Array.isArray(unwrapped.warnings) ? unwrapped.warnings : [],
  };
}

export async function deleteSuperadminEvent(
  eventId: string,
  reason: string,
): Promise<void> {
  await apiClient.delete(`/events/${encodeURIComponent(eventId)}`, {
    data: { reason },
  });
}

export async function deleteSuperadminEventPeriod(
  periodId: string,
  reason: string,
): Promise<void> {
  await apiClient.delete(`/event-periods/${encodeURIComponent(periodId)}`, {
    data: { reason, cascade: true },
  });
}

export async function postSuperadminEventAssignment(payload: {
  period_id: string;
  user_id: string;
  starts_at?: string;
  ends_at?: string;
}): Promise<void> {
  await apiClient.post("/event-assignments", payload);
}

export async function patchSuperadminEventAssignment(
  assignmentId: string,
  payload: {
    version: number;
    starts_at?: string;
    ends_at?: string;
  },
): Promise<void> {
  await apiClient.patch(
    `/event-assignments/${encodeURIComponent(assignmentId)}`,
    payload,
  );
}

export async function postRevokeEventAssignment(
  assignmentId: string,
  version: number,
): Promise<void> {
  await apiClient.post(`/event-assignments/${assignmentId}/revoke`, {
    version,
  });
}

export async function postSuperadminStockDelivery(payload: {
  period_id: string;
  target_date: string;
  dispatch_note?: string;
  items: Array<{ product_id: string; quantity: number }>;
}): Promise<void> {
  await apiClient.post("/stock-deliveries", payload, {
    headers: { "Idempotency-Key": makeIdempotencyKey("dlv") },
  });
}

export async function postConfirmDeliveryItemByOwner(
  itemId: string,
  version: number,
  confirmationReason: string,
): Promise<void> {
  await apiClient.post(`/stock-delivery-items/${encodeURIComponent(itemId)}/confirm`, {
    version,
    confirmation_reason: confirmationReason,
  });
}

export async function postRescheduleDeliveryItem(
  itemId: string,
  version: number,
  targetDate: string,
  reason: string,
): Promise<void> {
  await apiClient.post(
    `/stock-delivery-items/${encodeURIComponent(itemId)}/reschedule`,
    {
      version,
      target_date: targetDate,
      reason,
    },
  );
}

export async function fetchSuperadminDailyStockHistory(
  dailyStockId: string,
): Promise<SuperadminDailyStockHistoryItem[]> {
  type RawHistory = {
    id: string;
    daily_stock_id: string;
    action: string;
    initial_before: number;
    initial_after: number;
    available_before: number;
    available_after: number;
    actor_username?: string | null;
    reason?: string | null;
    occurred_at: string;
  };
  const items = await fetchAllPaginatedItems<RawHistory>(
    `/event-daily-stocks/${encodeURIComponent(dailyStockId)}/history`,
    (payload) => payload.history as RawHistory[] | undefined,
    { sort_order: "desc" },
    { allowNotFoundOrForbidden: false },
  );
  return items.map((h) => ({
    id: h.id,
    dailyStockId: h.daily_stock_id,
    action: h.action,
    initialBefore: h.initial_before,
    initialAfter: h.initial_after,
    availableBefore: h.available_before,
    availableAfter: h.available_after,
    actorUsername: h.actor_username ?? null,
    reason: h.reason ?? null,
    occurredAt: h.occurred_at,
  }));
}

export async function postSuperadminCorrectDailyStock(
  dailyStockId: string,
  payload: {
    version: number;
    initial_stock?: number;
    real_time_stock?: number;
    reason: string;
  },
): Promise<void> {
  await apiClient.post(
    `/event-daily-stocks/${encodeURIComponent(dailyStockId)}/correct`,
    payload,
  );
}

// --- Master Referensi (Kategori Produk/Keuangan & Mitra/Cabang Konsinyasi) ---

export async function postSuperadminProductCategory(payload: {
  name: string;
  is_active?: boolean;
}): Promise<void> {
  await apiClient.post("/product-categories", payload);
}

export async function patchSuperadminProductCategory(
  id: string,
  payload: { version: number; name?: string; is_active?: boolean },
): Promise<void> {
  await apiClient.patch(`/product-categories/${encodeURIComponent(id)}`, payload);
}

export async function deleteSuperadminProductCategory(id: string): Promise<void> {
  await apiClient.delete(`/product-categories/${encodeURIComponent(id)}`);
}

export async function postSuperadminExpenseCategory(payload: {
  name: string;
  report_treatment?: "OPERATING_EXPENSE" | "COGS_PURCHASE" | "OWNER_DRAW_OR_PETTY_CASH" | null;
  is_active?: boolean;
}): Promise<void> {
  await apiClient.post("/expense-categories", payload);
}

export async function patchSuperadminExpenseCategory(
  id: string,
  payload: {
    version: number;
    name?: string;
    report_treatment?: "OPERATING_EXPENSE" | "COGS_PURCHASE" | "OWNER_DRAW_OR_PETTY_CASH" | null;
    is_active?: boolean;
  },
): Promise<void> {
  await apiClient.patch(`/expense-categories/${encodeURIComponent(id)}`, payload);
}

export async function postSuperadminIncomeCategory(payload: {
  name: string;
  income_class: IncomeClass;
  is_active?: boolean;
}): Promise<void> {
  await apiClient.post("/income-categories", payload);
}

export async function patchSuperadminIncomeCategory(
  id: string,
  payload: {
    version: number;
    name?: string;
    income_class?: IncomeClass;
    is_active?: boolean;
  },
): Promise<void> {
  await apiClient.patch(`/income-categories/${encodeURIComponent(id)}`, payload);
}

export async function postSuperadminConsignmentPartner(payload: {
  name: string;
  is_active?: boolean;
}): Promise<void> {
  await apiClient.post("/consignment-partners", payload);
}

export async function patchSuperadminConsignmentPartner(
  id: string,
  payload: { version: number; name?: string; is_active?: boolean },
): Promise<void> {
  await apiClient.patch(`/consignment-partners/${encodeURIComponent(id)}`, payload);
}

export async function postSuperadminConsignmentBranch(payload: {
  partner_id: string;
  name: string;
  address?: string | null;
  city?: string | null;
  branch_code?: string | null;
  is_active?: boolean;
}): Promise<void> {
  await apiClient.post("/consignment-branches", payload);
}

export async function patchSuperadminConsignmentBranch(
  id: string,
  payload: {
    version: number;
    partner_id?: string;
    name?: string;
    address?: string | null;
    city?: string | null;
    branch_code?: string | null;
    is_active?: boolean;
  },
): Promise<void> {
  await apiClient.patch(`/consignment-branches/${encodeURIComponent(id)}`, payload);
}

export async function postReviseDeliveryItem(
  itemId: string,
  version: number,
  quantity: number,
  reason: string,
): Promise<number> {
  const { data } = await apiClient.post<{
    item?: { version?: number };
    version?: number;
  }>(`/stock-delivery-items/${itemId}/revise`, {
    version,
    quantity,
    reason,
  });
  const unwrapped = unwrapData<{
    item?: { version?: number };
    version?: number;
  }>(data);
  return Number(unwrapped.item?.version ?? unwrapped.version ?? version + 1);
}

export async function postCancelDeliveryItem(
  itemId: string,
  version: number,
  cancelReason: string,
): Promise<void> {
  await apiClient.post(`/stock-delivery-items/${itemId}/cancel`, {
    version,
    cancel_reason: cancelReason,
  });
}

export async function postSuperadminUser(payload: {
  full_name: string;
  username: string;
  email: string;
  phone_number: string;
  address: string;
  role: AuthRole;
  temporary_password: string;
}): Promise<void> {
  await apiClient.post("/users", payload);
}

export async function patchSuperadminUser(
  id: string,
  payload: Record<string, unknown> & { version: number },
): Promise<void> {
  await apiClient.patch(`/users/${id}`, payload);
}

export async function postSuperadminResetUserPassword(
  id: string,
): Promise<{ user_id: string; expires_at: string | null }> {
  const { data } = await apiClient.post<{
    user_id: string;
    expires_at?: string | null;
  }>(`/users/${encodeURIComponent(id)}/reset-password`);
  const unwrapped = unwrapData<{
    user_id: string;
    expires_at?: string | null;
  }>(data);
  return {
    user_id: unwrapped.user_id ?? id,
    expires_at: unwrapped.expires_at ?? null,
  };
}

// --- MULTI-FOTO GALERI PRODUK & SNACK BOX ---

export async function fetchEntityGalleryImages(
  entity: "products" | "snackboxes",
  entityId: string,
): Promise<EntityGalleryImage[]> {
  const { data } = await apiClient.get<{
    images?: Array<{
      id: string;
      url: string;
      position: number;
      is_primary: boolean;
      created_at?: string;
    }>;
  }>(`/${entity}/${encodeURIComponent(entityId)}/images`);
  const unwrapped = unwrapData<{
    images?: Array<{
      id: string;
      url: string;
      position: number;
      is_primary: boolean;
      created_at?: string;
    }>;
  }>(data);
  return (unwrapped.images ?? [])
    .map((img) => ({
      id: img.id,
      url: img.url,
      position: img.position,
      isPrimary: img.is_primary,
      createdAt: img.created_at,
    }))
    .sort((a, b) => a.position - b.position);
}

export async function postEntityGalleryImage(
  entity: "products" | "snackboxes",
  entityId: string,
  file: File | Blob,
  options?: { isPrimary?: boolean; position?: number },
): Promise<EntityGalleryImage | null> {
  const formData = new FormData();
  const uploadFile =
    file instanceof File
      ? file
      : new File([file], `${entity}-${entityId}.webp`, {
          type: file.type || "image/webp",
        });
  formData.append("image", uploadFile);
  if (options?.isPrimary !== undefined) {
    formData.append("is_primary", String(options.isPrimary));
  }
  if (options?.position !== undefined) {
    formData.append("position", String(options.position));
  }

  const { data } = await apiClient.post<{
    image?: {
      id: string;
      url: string;
      position: number;
      is_primary: boolean;
      created_at?: string;
    };
  }>(`/${entity}/${encodeURIComponent(entityId)}/images`, formData, {
    timeout: 30_000,
  });
  const unwrapped = unwrapData<{
    image?: {
      id: string;
      url: string;
      position: number;
      is_primary: boolean;
      created_at?: string;
    };
  }>(data);
  if (!unwrapped.image) return null;
  return {
    id: unwrapped.image.id,
    url: unwrapped.image.url,
    position: unwrapped.image.position,
    isPrimary: unwrapped.image.is_primary,
    createdAt: unwrapped.image.created_at,
  };
}

export async function patchEntityGalleryImage(
  entity: "products" | "snackboxes",
  entityId: string,
  imageId: string,
  payload: { is_primary?: boolean; position?: number },
): Promise<void> {
  await apiClient.patch(
    `/${entity}/${encodeURIComponent(entityId)}/images/${encodeURIComponent(imageId)}`,
    payload,
  );
}

export async function deleteEntityGalleryImage(
  entity: "products" | "snackboxes",
  entityId: string,
  imageId: string,
): Promise<void> {
  await apiClient.delete(
    `/${entity}/${encodeURIComponent(entityId)}/images/${encodeURIComponent(imageId)}`,
  );
}

// --- RIWAYAT HARGA PRODUK & VERSI SNACK BOX ---

export async function fetchProductPriceHistories(
  productId: string,
): Promise<ProductPriceHistoryItem[]> {
  type RawPriceHistory = {
    id: string;
    product_id: string;
    retail_price: string | number;
    hpp: string | number;
    effective_at: string;
    changed_by_username?: string | null;
  };
  const items = await fetchAllPaginatedItems<RawPriceHistory>(
    `/products/${encodeURIComponent(productId)}/price-histories`,
    (payload) => payload.price_histories as RawPriceHistory[] | undefined,
    { sort_order: "desc" },
    { allowNotFoundOrForbidden: false },
  );
  return items.map((h) => ({
    id: h.id,
    productId: h.product_id,
    retailPrice: Number(h.retail_price ?? 0),
    hpp: Number(h.hpp ?? 0),
    effectiveAt: h.effective_at,
    changedByUsername: h.changed_by_username ?? null,
  }));
}

export async function fetchSnackBoxVersions(
  snackBoxId: string,
): Promise<SnackBoxVersionRecord[]> {
  type RawSnackBoxVersion = {
    id: string;
    snackbox_id: string;
    packaging_cost: string | number;
    effective_at: string;
    changed_by_username?: string | null;
    items?: Array<{
      product_id?: string;
      product_name?: string;
      name?: string;
      quantity?: number;
      unit_cost?: string | number;
    }>;
  };
  const items = await fetchAllPaginatedItems<RawSnackBoxVersion>(
    `/snackboxes/${encodeURIComponent(snackBoxId)}/versions`,
    (payload) => payload.versions as RawSnackBoxVersion[] | undefined,
    { sort_order: "desc" },
    { allowNotFoundOrForbidden: false },
  );
  return items.map((v) => ({
    id: v.id,
    snackboxId: v.snackbox_id,
    packagingCost: Number(v.packaging_cost ?? 0),
    effectiveAt: v.effective_at,
    changedByUsername: v.changed_by_username ?? null,
    items: (v.items ?? []).map((it) => ({
      productId: it.product_id,
      productName: it.product_name ?? it.name ?? "Item",
      quantity: it.quantity ?? 1,
      unitCost: it.unit_cost !== undefined ? Number(it.unit_cost) : undefined,
    })),
  }));
}

// --- KANAL PENJUALAN (SALES CHANNELS) ---

export async function postSuperadminSalesChannel(payload: {
  name: string;
  channel_kind: SalesChannelKind;
  is_active?: boolean;
}): Promise<void> {
  await apiClient.post("/sales-channels", payload);
}

export async function patchSuperadminSalesChannel(
  id: string,
  payload: {
    version: number;
    name?: string;
    channel_kind?: SalesChannelKind;
    is_active?: boolean;
  },
): Promise<void> {
  await apiClient.patch(`/sales-channels/${encodeURIComponent(id)}`, payload);
}

// --- AGREGASI LAPORAN SERVER-SIDE ---

export interface ServerFinancialSummaryResponse {
  warnings: string[];
  sales_gross_profit: {
    posted_transactions: number;
    void_transactions: number;
    total_revenue: string;
    total_hpp: string;
    gross_profit: string;
    gross_margin_pct: number | null;
    by_channel: Array<{
      channel_id: string;
      channel_name: string;
      channel_kind: SalesChannelKind;
      posted_transactions: number;
      void_transactions: number;
      total_revenue: string;
      total_hpp: string;
      gross_profit: string;
      gross_margin_pct: number | null;
    }>;
    by_payment_method: Array<{
      payment_method: PaymentMethod;
      posted_transactions: number;
      total_revenue: string;
    }>;
  };
  operating_profit_estimate: {
    sales_gross_profit: string;
    other_revenue: string;
    operating_expense: string;
    estimated_operating_profit: string;
    excluded_capital_inflow: string;
    excluded_cogs_purchase: string;
    excluded_owner_draw_or_petty_cash: string;
    unclassified_expense_amount: string;
    unclassified_expense_transactions: number;
    has_unclassified_expenses: boolean;
    incomes_by_category: Array<{
      category_id: string;
      category_name: string;
      income_class: IncomeClass;
      posted_transactions: number;
      total_amount: string;
    }>;
    expenses_by_category: Array<{
      category_id: string;
      category_name: string;
      report_treatment: ExpenseReportTreatment | null;
      posted_transactions: number;
      total_amount: string;
    }>;
  };
  cash_flow: {
    cash_in: {
      sales_revenue: string;
      other_revenue: string;
      capital_inflow: string;
      total_cash_in: string;
    };
    cash_out: {
      operating_expense: string;
      cogs_purchase: string;
      owner_draw_or_petty_cash: string;
      unclassified_expense: string;
      total_cash_out: string;
    };
    net_cash_flow: string;
  };
}

export interface ServerSalesBreakdownResponse {
  summary: {
    posted_transactions: number;
    void_transactions: number;
    total_revenue: string;
    total_hpp: string;
    gross_profit: string;
    gross_margin_pct: number | null;
  };
  by_channel: Array<{
    channel_id: string;
    channel_name: string;
    channel_kind: SalesChannelKind;
    posted_transactions: number;
    total_revenue: string;
    total_hpp: string;
    gross_profit: string;
    gross_margin_pct: number | null;
  }>;
  by_payment_method: Array<{
    payment_method: PaymentMethod;
    posted_transactions: number;
    total_revenue: string;
  }>;
  by_date: Array<{
    transaction_date: string;
    posted_transactions: number;
    total_revenue: string;
    total_hpp: string;
    gross_profit: string;
  }>;
}

export interface ServerProductSalesResponse {
  reconciliation: {
    total_standalone_revenue: string;
    total_standalone_hpp: string;
    total_snackbox_revenue: string;
    total_snackbox_hpp: string;
    combined_sales_revenue: string;
    combined_sales_hpp: string;
    standalone_units_total: number;
    component_units_total: number;
  };
  products: Array<{
    product_id: string;
    product_name: string;
    category_name: string | null;
    standalone_units_sold: number;
    package_component_units_sold: number;
    total_units_sold: number;
    standalone_revenue: string;
    standalone_hpp: string;
    standalone_gross_profit: string;
  }>;
  snackboxes: Array<{
    snackbox_id: string;
    snackbox_name: string;
    packages_sold: number;
    total_revenue: string;
    total_hpp: string;
    total_packaging_cost: string;
    gross_profit: string;
  }>;
}

export async function fetchServerFinancialSummary(
  fromDate: string,
  toDate: string,
): Promise<ServerFinancialSummaryResponse | null> {
  return safeGet<ServerFinancialSummaryResponse>("/reports/financial-summary", {
    from_date: fromDate,
    to_date: toDate,
  });
}

export async function fetchServerSalesBreakdown(
  fromDate: string,
  toDate: string,
): Promise<ServerSalesBreakdownResponse | null> {
  return safeGet<ServerSalesBreakdownResponse>("/reports/sales-breakdown", {
    from_date: fromDate,
    to_date: toDate,
  });
}

export async function fetchServerProductSales(
  fromDate: string,
  toDate: string,
): Promise<ServerProductSalesResponse | null> {
  const first = await safeGet<
    ServerProductSalesResponse & {
      pagination?: { total_pages?: number };
    }
  >("/reports/product-sales", {
    from_date: fromDate,
    to_date: toDate,
    page: 1,
    limit: 100,
  });
  if (!first) return null;

  const totalPages = first.pagination?.total_pages ?? 1;
  if (totalPages <= 1) return first;

  const extraProducts = [...(first.products ?? [])];
  for (let page = 2; page <= totalPages; page += 1) {
    const next = await safeGet<ServerProductSalesResponse>(
      "/reports/product-sales",
      {
        from_date: fromDate,
        to_date: toDate,
        page,
        limit: 100,
      },
    );
    if (next?.products) {
      extraProducts.push(...next.products);
    }
  }
  return {
    ...first,
    products: extraProducts,
  };
}

// =====================================================================
// MONITORING RIWAYAT CHAT AI (GET /chat-sessions, /messages, /chat-requests)
// =====================================================================

interface BackendChatSessionRecord {
  id: string;
  last_activity_at: string;
  expires_at: string;
  created_at: string;
  message_count: number;
  user_message_count: number;
  assistant_message_count: number;
  failed_request_count: number;
  pending_request_count: number;
}

interface BackendChatRequestRecord {
  id: string;
  session_id: string;
  user_message_id: string;
  request_key: string;
  status: "PENDING" | "SUCCEEDED" | "FAILED";
  error_code?: string | null;
  finished_at?: string | null;
  created_at: string;
}

interface BackendChatMessageRecord {
  id: string;
  session_id: string;
  role: "USER" | "ASSISTANT";
  content: string;
  reply_to_id?: string | null;
  model_name?: string | null;
  intent?: string | null;
  created_at: string;
  request?: BackendChatRequestRecord | null;
}

interface BackendChatRetentionCleanupResponse {
  retention_days: number;
  cutoff_at: string;
  deleted_messages_count: number;
  deleted_sessions_count: number;
}

export async function fetchSuperadminChatSessions(options?: {
  includeExpired?: boolean;
  hasFailedRequest?: boolean;
}): Promise<SuperadminChatSession[]> {
  const sessions = await fetchAllPaginatedItems<BackendChatSessionRecord>(
    "/chat-sessions",
    (payload) => payload.sessions as BackendChatSessionRecord[] | undefined,
    {
      sort_by: "last_activity_at",
      sort_order: "desc",
      ...(options?.includeExpired !== undefined
        ? { include_expired: options.includeExpired }
        : {}),
      ...(options?.hasFailedRequest !== undefined
        ? { has_failed_request: options.hasFailedRequest }
        : {}),
    },
    { allowNotFoundOrForbidden: false },
  );
  return sessions.map((item) => ({
    id: item.id,
    createdAt: item.created_at,
    lastActivityAt: item.last_activity_at,
    expiresAt: item.expires_at,
    messageCount: Number(item.message_count ?? 0),
    userMessageCount: Number(item.user_message_count ?? 0),
    assistantMessageCount: Number(item.assistant_message_count ?? 0),
    failedRequestCount: Number(item.failed_request_count ?? 0),
    pendingRequestCount: Number(item.pending_request_count ?? 0),
  }));
}

export async function fetchSuperadminChatSessionMessages(
  sessionId: string,
): Promise<SuperadminChatMessage[]> {
  const messages = await fetchAllPaginatedItems<BackendChatMessageRecord>(
    `/chat-sessions/${encodeURIComponent(sessionId)}/messages`,
    (payload) => payload.messages as BackendChatMessageRecord[] | undefined,
    { sort_order: "asc" },
    { allowNotFoundOrForbidden: false },
  );
  return messages.map((item) => ({
    id: item.id,
    sessionId: item.session_id,
    role: item.role,
    content: item.content,
    replyToId: item.reply_to_id ?? null,
    modelName: item.model_name ?? null,
    intent: item.intent ?? null,
    createdAt: item.created_at,
    request: item.request
      ? {
          id: item.request.id,
          requestKey: item.request.request_key,
          status: item.request.status,
          errorCode: item.request.error_code ?? null,
          finishedAt: item.request.finished_at ?? null,
          createdAt: item.request.created_at,
        }
      : null,
  }));
}

export async function fetchSuperadminChatRequests(options?: {
  status?: "PENDING" | "SUCCEEDED" | "FAILED";
}): Promise<SuperadminChatRequest[]> {
  const requests = await fetchAllPaginatedItems<BackendChatRequestRecord>(
    "/chat-requests",
    (payload) => payload.requests as BackendChatRequestRecord[] | undefined,
    {
      sort_by: "created_at",
      sort_order: "desc",
      ...(options?.status ? { status: options.status } : {}),
    },
    { allowNotFoundOrForbidden: false },
  );
  return requests.map((item) => ({
    id: item.id,
    sessionId: item.session_id,
    userMessageId: item.user_message_id,
    requestKey: item.request_key,
    status: item.status,
    errorCode: item.error_code ?? null,
    finishedAt: item.finished_at ?? null,
    createdAt: item.created_at,
  }));
}

export async function postSuperadminChatRetentionCleanup(): Promise<ChatRetentionCleanupResult> {
  const { data } = await apiClient.post<BackendChatRetentionCleanupResponse>(
    "/chat-sessions/retention/cleanup",
  );
  const unwrapped = unwrapData<BackendChatRetentionCleanupResponse>(data);
  return {
    retentionDays: Number(unwrapped.retention_days ?? 30),
    cutoffAt: unwrapped.cutoff_at ?? new Date().toISOString(),
    deletedMessagesCount: Number(unwrapped.deleted_messages_count ?? 0),
    deletedSessionsCount: Number(unwrapped.deleted_sessions_count ?? 0),
  };
}

// =====================================================================
// SERVER-SIDE PAGINATION & SUMMARY KPI REAL-TIME (Kontrak Backend)
// =====================================================================

export interface ServerPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface BackendPaginationRaw {
  page?: number;
  limit?: number;
  total?: number;
  total_pages?: number;
}

function normalizePagination(
  raw: BackendPaginationRaw | undefined,
  fallbackPage: number,
  fallbackLimit: number,
  fallbackCount: number,
): ServerPaginationMeta {
  const limit = Math.max(1, Number(raw?.limit ?? fallbackLimit));
  const total = Math.max(0, Number(raw?.total ?? fallbackCount));
  const totalPages = Math.max(
    1,
    Number(raw?.total_pages ?? Math.ceil(total / limit)),
  );
  const page = Math.min(Math.max(1, Number(raw?.page ?? fallbackPage)), totalPages);
  return { page, limit, total, totalPages };
}

export interface SalesPageSummary {
  totalTransactions: number;
  postedTransactions: number;
  voidTransactions: number;
  totalRevenue: number;
  totalHpp: number;
  totalGrossMargin: number;
}

export interface NonSaleIncomePageSummary {
  totalTransactions: number;
  postedTransactions: number;
  voidTransactions: number;
  totalPostedAmount: number;
  totalOtherRevenue: number;
  totalCapital: number;
}

export interface ExpensePageSummary {
  totalTransactions: number;
  postedTransactions: number;
  voidTransactions: number;
  totalPostedAmount: number;
  totalEventExpense: number;
  totalOperatingExpense: number;
  totalCogsPurchase: number;
  totalOwnerDrawOrPettyCash: number;
  totalUnclassified: number;
  unclassifiedPostedTransactions: number;
}

interface BackendSaleRow {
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
  customer_whatsapp?: string | null;
  total_amount: string | number;
  total_hpp?: string | number;
  payment_method: PaymentMethod;
  created_by_username?: string | null;
  recorded_by_name?: string | null;
  recorded_by_username?: string | null;
  status: "POSTED" | "VOID";
  void_reason?: string | null;
  items?: Array<{ product_name?: string; quantity: number }>;
}

interface BackendIncomeRow {
  id: string;
  version: number;
  transaction_date: string;
  category_id?: string | null;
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
}

interface BackendExpenseRow {
  id: string;
  version: number;
  transaction_date: string;
  category_id?: string | null;
  category_name?: string | null;
  category_report_treatment?: ExpenseReportTreatment | null;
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
}

interface BackendAuditRow {
  id: string;
  occurred_at?: string;
  created_at?: string;
  actor_name?: string | null;
  actor_username?: string | null;
  actor_role?: AuthRole | null;
  action?: string;
  entity_type?: string;
  entity_id?: string | null;
  summary?: string | null;
  before_data?: Record<string, unknown> | null;
  after_data?: Record<string, unknown> | null;
  operation_id?: string | null;
  reason?: string | null;
}

export async function fetchSuperadminSalesPage(params: {
  page: number;
  limit: number;
  search?: string;
  status?: "POSTED" | "VOID";
  channelId?: string;
  channelKind?: SalesChannelKind;
  paymentMethod?: PaymentMethod;
  fromDate?: string;
  toDate?: string;
  sortBy?: "transaction_date" | "transaction_at" | "total_amount" | "created_at";
  sortOrder?: "asc" | "desc";
}): Promise<{
  items: SuperadminIncome[];
  summary: SalesPageSummary;
  pagination: ServerPaginationMeta;
}> {
  const query: Record<string, unknown> = {
    page: params.page,
    limit: Math.min(100, Math.max(1, params.limit)),
    include_items: true,
    sort_by: params.sortBy ?? "transaction_date",
    sort_order: params.sortOrder ?? "desc",
  };
  if (params.search?.trim()) query.search = params.search.trim();
  if (params.status) query.status = params.status;
  if (params.channelId) query.channel_id = params.channelId;
  if (params.channelKind) query.channel_kind = params.channelKind;
  if (params.paymentMethod) query.payment_method = params.paymentMethod;
  if (params.fromDate) query.from_date = params.fromDate;
  if (params.toDate) query.to_date = params.toDate;

  const { data } = await apiClient.get<{
    sales?: BackendSaleRow[];
    summary?: {
      total_transactions?: number;
      posted_transactions?: number;
      void_transactions?: number;
      total_revenue?: string | number;
      total_hpp?: string | number;
      total_gross_margin?: string | number;
    };
    pagination?: BackendPaginationRaw;
  }>("/sales", { params: query });

  const unwrapped = unwrapData<{
    sales?: BackendSaleRow[];
    summary?: {
      total_transactions?: number;
      posted_transactions?: number;
      void_transactions?: number;
      total_revenue?: string | number;
      total_hpp?: string | number;
      total_gross_margin?: string | number;
    };
    pagination?: BackendPaginationRaw;
  }>(data);

  const items: SuperadminIncome[] = (unwrapped.sales ?? []).map((s) => {
    const qty = (s.items ?? []).reduce((sum, i) => sum + i.quantity, 0) || 1;
    const summaryText =
      (s.items ?? [])
        .map((i) => `${i.product_name ?? "Produk"} (${i.quantity}x)`)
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
      customerName: s.customer_name ?? null,
      customerWhatsapp: s.customer_whatsapp ?? null,
      referenceLabel: ref,
      itemsSummary: summaryText,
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

  const rawSummary = unwrapped.summary;
  const postedFallback = items.filter((i) => i.status === "POSTED");
  const summary: SalesPageSummary = rawSummary
    ? {
        totalTransactions: Number(rawSummary.total_transactions ?? 0),
        postedTransactions: Number(rawSummary.posted_transactions ?? 0),
        voidTransactions: Number(rawSummary.void_transactions ?? 0),
        totalRevenue: Number(rawSummary.total_revenue ?? 0),
        totalHpp: Number(rawSummary.total_hpp ?? 0),
        totalGrossMargin: Number(rawSummary.total_gross_margin ?? 0),
      }
    : {
        totalTransactions: items.length,
        postedTransactions: postedFallback.length,
        voidTransactions: items.length - postedFallback.length,
        totalRevenue: postedFallback.reduce((s, i) => s + i.totalAmount, 0),
        totalHpp: postedFallback.reduce((s, i) => s + i.estimatedHppTotal, 0),
        totalGrossMargin: postedFallback.reduce(
          (s, i) => s + (i.totalAmount - i.estimatedHppTotal),
          0,
        ),
      };

  return {
    items,
    summary,
    pagination: normalizePagination(
      unwrapped.pagination,
      params.page,
      params.limit,
      items.length,
    ),
  };
}

export async function fetchSuperadminIncomesPage(params: {
  page: number;
  limit: number;
  search?: string;
  status?: "POSTED" | "VOID";
  categoryId?: string;
  incomeClass?: IncomeClass;
  paymentMethod?: PaymentMethod;
  fromDate?: string;
  toDate?: string;
  sortBy?: "transaction_date" | "amount" | "created_at";
  sortOrder?: "asc" | "desc";
}): Promise<{
  items: SuperadminIncome[];
  summary: NonSaleIncomePageSummary;
  pagination: ServerPaginationMeta;
}> {
  const query: Record<string, unknown> = {
    page: params.page,
    limit: Math.min(100, Math.max(1, params.limit)),
    sort_by: params.sortBy ?? "transaction_date",
    sort_order: params.sortOrder ?? "desc",
  };
  if (params.search?.trim()) query.search = params.search.trim();
  if (params.status) query.status = params.status;
  if (params.categoryId) query.category_id = params.categoryId;
  if (params.incomeClass) query.income_class = params.incomeClass;
  if (params.paymentMethod) query.payment_method = params.paymentMethod;
  if (params.fromDate) query.from_date = params.fromDate;
  if (params.toDate) query.to_date = params.toDate;

  const { data } = await apiClient.get<{
    incomes?: BackendIncomeRow[];
    summary?: {
      total_transactions?: number;
      posted_transactions?: number;
      void_transactions?: number;
      total_posted_amount?: string | number;
      total_other_revenue?: string | number;
      total_capital?: string | number;
    };
    pagination?: BackendPaginationRaw;
  }>("/incomes", { params: query });

  const unwrapped = unwrapData<{
    incomes?: BackendIncomeRow[];
    summary?: {
      total_transactions?: number;
      posted_transactions?: number;
      void_transactions?: number;
      total_posted_amount?: string | number;
      total_other_revenue?: string | number;
      total_capital?: string | number;
    };
    pagination?: BackendPaginationRaw;
  }>(data);

  const items: SuperadminIncome[] = (unwrapped.incomes ?? []).map((inc) => ({
    id: inc.id,
    version: inc.version,
    dateKey: inc.transaction_date,
    recordedAt: inc.created_at ?? `${inc.transaction_date}T00:00:00+07:00`,
    kind: "NON_SALE",
    categoryId: inc.category_id ?? null,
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

  const rawSummary = unwrapped.summary;
  const postedFallback = items.filter((i) => i.status === "POSTED");
  const summary: NonSaleIncomePageSummary = rawSummary
    ? {
        totalTransactions: Number(rawSummary.total_transactions ?? 0),
        postedTransactions: Number(rawSummary.posted_transactions ?? 0),
        voidTransactions: Number(rawSummary.void_transactions ?? 0),
        totalPostedAmount: Number(rawSummary.total_posted_amount ?? 0),
        totalOtherRevenue: Number(rawSummary.total_other_revenue ?? 0),
        totalCapital: Number(rawSummary.total_capital ?? 0),
      }
    : {
        totalTransactions: items.length,
        postedTransactions: postedFallback.length,
        voidTransactions: items.length - postedFallback.length,
        totalPostedAmount: postedFallback.reduce(
          (s, i) => s + i.totalAmount,
          0,
        ),
        totalOtherRevenue: postedFallback
          .filter((i) => i.incomeClass !== "CAPITAL")
          .reduce((s, i) => s + i.totalAmount, 0),
        totalCapital: postedFallback
          .filter((i) => i.incomeClass === "CAPITAL")
          .reduce((s, i) => s + i.totalAmount, 0),
      };

  return {
    items,
    summary,
    pagination: normalizePagination(
      unwrapped.pagination,
      params.page,
      params.limit,
      items.length,
    ),
  };
}

export async function fetchSuperadminExpensesPage(params: {
  page: number;
  limit: number;
  search?: string;
  status?: "POSTED" | "VOID";
  categoryId?: string;
  scope?: "GENERAL" | "EVENT" | "CONSIGNMENT";
  reportTreatment?: ExpenseReportTreatment;
  fromDate?: string;
  toDate?: string;
  sortBy?: "transaction_date" | "amount" | "created_at";
  sortOrder?: "asc" | "desc";
}): Promise<{
  items: SuperadminExpense[];
  summary: ExpensePageSummary;
  pagination: ServerPaginationMeta;
}> {
  const query: Record<string, unknown> = {
    page: params.page,
    limit: Math.min(100, Math.max(1, params.limit)),
    sort_by: params.sortBy ?? "transaction_date",
    sort_order: params.sortOrder ?? "desc",
  };
  if (params.search?.trim()) query.search = params.search.trim();
  if (params.status) query.status = params.status;
  if (params.categoryId) query.category_id = params.categoryId;
  if (params.scope) query.scope = params.scope;
  if (params.reportTreatment) query.report_treatment = params.reportTreatment;
  if (params.fromDate) query.from_date = params.fromDate;
  if (params.toDate) query.to_date = params.toDate;

  const { data } = await apiClient.get<{
    expenses?: BackendExpenseRow[];
    summary?: {
      total_transactions?: number;
      posted_transactions?: number;
      void_transactions?: number;
      total_posted_amount?: string | number;
      total_event_expense?: string | number;
      total_operating_expense?: string | number;
      total_cogs_purchase?: string | number;
      total_owner_draw_or_petty_cash?: string | number;
      total_unclassified?: string | number;
      unclassified_posted_transactions?: number;
    };
    pagination?: BackendPaginationRaw;
  }>("/expenses", { params: query });

  const unwrapped = unwrapData<{
    expenses?: BackendExpenseRow[];
    summary?: {
      total_transactions?: number;
      posted_transactions?: number;
      void_transactions?: number;
      total_posted_amount?: string | number;
      total_event_expense?: string | number;
      total_operating_expense?: string | number;
      total_cogs_purchase?: string | number;
      total_owner_draw_or_petty_cash?: string | number;
      total_unclassified?: string | number;
      unclassified_posted_transactions?: number;
    };
    pagination?: BackendPaginationRaw;
  }>(data);

  const items: SuperadminExpense[] = (unwrapped.expenses ?? []).map((exp) => ({
    id: exp.id,
    version: exp.version,
    dateKey: exp.transaction_date,
    recordedAt: exp.created_at ?? `${exp.transaction_date}T00:00:00+07:00`,
    categoryId: exp.category_id ?? null,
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

  const rawSummary = unwrapped.summary;
  const postedFallback = items.filter((e) => e.status === "POSTED");
  const summary: ExpensePageSummary = rawSummary
    ? {
        totalTransactions: Number(rawSummary.total_transactions ?? 0),
        postedTransactions: Number(rawSummary.posted_transactions ?? 0),
        voidTransactions: Number(rawSummary.void_transactions ?? 0),
        totalPostedAmount: Number(rawSummary.total_posted_amount ?? 0),
        totalEventExpense: Number(rawSummary.total_event_expense ?? 0),
        totalOperatingExpense: Number(rawSummary.total_operating_expense ?? 0),
        totalCogsPurchase: Number(rawSummary.total_cogs_purchase ?? 0),
        totalOwnerDrawOrPettyCash: Number(
          rawSummary.total_owner_draw_or_petty_cash ?? 0,
        ),
        totalUnclassified: Number(rawSummary.total_unclassified ?? 0),
        unclassifiedPostedTransactions: Number(
          rawSummary.unclassified_posted_transactions ?? 0,
        ),
      }
    : {
        totalTransactions: items.length,
        postedTransactions: postedFallback.length,
        voidTransactions: items.length - postedFallback.length,
        totalPostedAmount: postedFallback.reduce((s, e) => s + e.amount, 0),
        totalEventExpense: postedFallback
          .filter((e) => Boolean(e.eventName))
          .reduce((s, e) => s + e.amount, 0),
        totalOperatingExpense: 0,
        totalCogsPurchase: 0,
        totalOwnerDrawOrPettyCash: 0,
        totalUnclassified: 0,
        unclassifiedPostedTransactions: 0,
      };

  return {
    items,
    summary,
    pagination: normalizePagination(
      unwrapped.pagination,
      params.page,
      params.limit,
      items.length,
    ),
  };
}

export async function fetchSuperadminAuditLogsPage(params: {
  page: number;
  limit: number;
  actorId?: string;
  entityType?: string;
  action?: string;
  fromDate?: string;
  toDate?: string;
  sortOrder?: "asc" | "desc";
}): Promise<{
  items: SuperadminAuditLog[];
  pagination: ServerPaginationMeta;
}> {
  const query: Record<string, unknown> = {
    page: params.page,
    limit: Math.min(100, Math.max(1, params.limit)),
    sort_order: params.sortOrder ?? "desc",
  };
  if (params.actorId) query.actor_id = params.actorId;
  if (params.entityType) query.entity_type = params.entityType;
  if (params.action) query.action = params.action;
  if (params.fromDate) query.from_date = params.fromDate;
  if (params.toDate) query.to_date = params.toDate;

  const { data } = await apiClient.get<{
    audit_logs?: BackendAuditRow[];
    logs?: BackendAuditRow[];
    pagination?: BackendPaginationRaw;
  }>("/audit-logs", { params: query });

  const unwrapped = unwrapData<{
    audit_logs?: BackendAuditRow[];
    logs?: BackendAuditRow[];
    pagination?: BackendPaginationRaw;
  }>(data);

  const nowIso = new Date().toISOString();
  const rawRows = unwrapped.audit_logs ?? unwrapped.logs ?? [];
  const items: SuperadminAuditLog[] = rawRows.map((l) => {
    const actorDisplay = l.actor_name?.trim()
      ? l.actor_username?.trim()
        ? `${l.actor_name.trim()} (@${l.actor_username.trim()})`
        : l.actor_name.trim()
      : l.actor_username?.trim() || "Sistem";
    const resolved = resolveAuditDisplay(l.entity_type, l.action);
    const entityName = resolveAuditEntityName(
      resolved.entityLabel,
      l.entity_id,
      l.before_data,
      l.after_data,
    );
    return {
      id: l.id,
      occurredAt: l.occurred_at ?? l.created_at ?? nowIso,
      actorName: actorDisplay,
      actorRole: l.actor_role ?? "SYSTEM",
      action: resolved.actionType,
      module: resolved.module,
      entityName,
      summary: l.summary?.trim() || resolved.actionLabel,
      changes: extractFriendlyAuditDiffs(l.before_data, l.after_data),
      reason: l.reason ?? undefined,
      rawAction: l.action,
      rawEntityType: l.entity_type,
      rawEntityId: l.entity_id ?? null,
      operationId: l.operation_id ?? null,
      rawBefore: l.before_data ?? null,
      rawAfter: l.after_data ?? null,
    };
  });

  return {
    items,
    pagination: normalizePagination(
      unwrapped.pagination,
      params.page,
      params.limit,
      items.length,
    ),
  };
}

export async function fetchSuperadminChatSessionsPage(params: {
  page: number;
  limit: number;
  includeExpired?: boolean;
  hasFailedRequest?: boolean;
  sortBy?: "last_activity_at" | "created_at" | "expires_at";
  sortOrder?: "asc" | "desc";
}): Promise<{
  items: SuperadminChatSession[];
  pagination: ServerPaginationMeta;
}> {
  const query: Record<string, unknown> = {
    page: params.page,
    limit: Math.min(100, Math.max(1, params.limit)),
    sort_by: params.sortBy ?? "last_activity_at",
    sort_order: params.sortOrder ?? "desc",
  };
  if (params.includeExpired !== undefined) {
    query.include_expired = params.includeExpired;
  }
  if (params.hasFailedRequest !== undefined) {
    query.has_failed_request = params.hasFailedRequest;
  }

  const { data } = await apiClient.get<{
    sessions?: BackendChatSessionRecord[];
    pagination?: BackendPaginationRaw;
  }>("/chat-sessions", { params: query });

  const unwrapped = unwrapData<{
    sessions?: BackendChatSessionRecord[];
    pagination?: BackendPaginationRaw;
  }>(data);

  const items: SuperadminChatSession[] = (unwrapped.sessions ?? []).map(
    (item) => ({
      id: item.id,
      createdAt: item.created_at,
      lastActivityAt: item.last_activity_at,
      expiresAt: item.expires_at,
      messageCount: Number(item.message_count ?? 0),
      userMessageCount: Number(item.user_message_count ?? 0),
      assistantMessageCount: Number(item.assistant_message_count ?? 0),
      failedRequestCount: Number(item.failed_request_count ?? 0),
      pendingRequestCount: Number(item.pending_request_count ?? 0),
    }),
  );

  return {
    items,
    pagination: normalizePagination(
      unwrapped.pagination,
      params.page,
      params.limit,
      items.length,
    ),
  };
}

export async function fetchSuperadminChatRequestsPage(params: {
  page: number;
  limit: number;
  status?: "PENDING" | "SUCCEEDED" | "FAILED";
  sortBy?: "created_at" | "finished_at";
  sortOrder?: "asc" | "desc";
}): Promise<{
  items: SuperadminChatRequest[];
  pagination: ServerPaginationMeta;
}> {
  const query: Record<string, unknown> = {
    page: params.page,
    limit: Math.min(100, Math.max(1, params.limit)),
    sort_by: params.sortBy ?? "created_at",
    sort_order: params.sortOrder ?? "desc",
  };
  if (params.status) query.status = params.status;

  const { data } = await apiClient.get<{
    requests?: BackendChatRequestRecord[];
    pagination?: BackendPaginationRaw;
  }>("/chat-requests", { params: query });

  const unwrapped = unwrapData<{
    requests?: BackendChatRequestRecord[];
    pagination?: BackendPaginationRaw;
  }>(data);

  const items: SuperadminChatRequest[] = (unwrapped.requests ?? []).map(
    (item) => ({
      id: item.id,
      sessionId: item.session_id,
      userMessageId: item.user_message_id,
      requestKey: item.request_key,
      status: item.status,
      errorCode: item.error_code ?? null,
      finishedAt: item.finished_at ?? null,
      createdAt: item.created_at,
    }),
  );

  return {
    items,
    pagination: normalizePagination(
      unwrapped.pagination,
      params.page,
      params.limit,
      items.length,
    ),
  };
}
