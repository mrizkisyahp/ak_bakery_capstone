import { cacheLife, cacheTag } from "next/cache";
import { siteConfig } from "@/config/site";
import {
  ApiError,
  apiClient,
  fetchAllPaginatedItems,
  unwrapData,
} from "@/lib/api-client";
import { env } from "@/lib/env";
import { formatCategoryLabel } from "@/lib/format";
import * as mock from "./data/mock";
import { getEventStatus, type EventStatus } from "./lib/event-status";
import type {
  BestSeller,
  EventItem,
  HeroSlide,
  Paginated,
  Product,
  ProductCategory,
  SnackItem,
  SnackPackage,
  Testimonial,
} from "./types";

const COMPLETED_EVENTS_PER_PAGE = 3;

// --- DTO Backend (/api/v1/public/*) sesuai kontrak backend/openapi.json ---

interface BackendPagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

interface BackendCatalogProduct {
  id: string;
  category_id: string;
  category_name?: string;
  name: string;
  retail_price: string | number;
  description?: string | null;
  composition?: string | null;
  primary_image_url?: string | null;
}

interface BackendCatalogCategory {
  id: string;
  name: string;
  published_product_count?: number;
}

interface BackendSnackBoxItemRef {
  product_id: string;
  product_name: string;
  quantity: number;
}

interface BackendSnackBox {
  id: string;
  name: string;
  description?: string | null;
  suggested_retail_price: string | number;
  primary_image_url?: string | null;
  items?: BackendSnackBoxItemRef[];
}

interface BackendSnackBoxCustomItem {
  id: string;
  name: string;
  primary_image_url?: string | null;
}

interface BackendEventPeriod {
  id: string;
  starts_at: string;
  ends_at: string;
  location: string;
}

interface BackendEventTopProduct {
  id: string;
  name: string;
  primary_image_url?: string | null;
}

interface BackendPublicEvent {
  id: string;
  name: string;
  description?: string | null;
  image_url?: string | null;
  status?: "ongoing" | "upcoming" | "completed";
  starts_at: string;
  ends_at: string;
  location?: string | null;
  periods?: BackendEventPeriod[];
  top_products?: BackendEventTopProduct[];
}

interface BackendHeroSlidesSetting {
  setting?: {
    key: string;
    value?: {
      slides?: Array<{
        id: string;
        image_url: string;
        alt: string;
      }>;
    };
    updated_at?: string;
  };
}

interface BackendPublicFeedback {
  id: string;
  customer_name: string;
  organization?: string | null;
  review: string;
  rating?: number;
}

// --- Helper & Mapper ---

function mapBackendEventStatus(
  status: BackendPublicEvent["status"],
  fallbackEvent: Pick<EventItem, "startDate" | "endDate">,
  now: Date,
): EventStatus | null {
  if (status === "ongoing") return "berlangsung";
  if (status === "upcoming") return "akan-datang";
  if (status === "completed") return "selesai";
  return getEventStatus(fallbackEvent, now);
}

function mapBackendEvent(
  raw: BackendPublicEvent,
  now: Date,
  forcedStatus?: EventStatus,
): LandingEvent | null {
  const base: EventItem = {
    id: raw.id,
    title: raw.name,
    startDate: raw.starts_at,
    endDate: raw.ends_at,
    location: raw.location ?? raw.periods?.[0]?.location ?? "",
    imageUrl: raw.image_url ?? null,
    imageAlt: raw.description?.trim() || `Booth AK Bakery pada ${raw.name}`,
    periods: raw.periods?.map((p) => ({
      id: p.id,
      startDate: p.starts_at,
      endDate: p.ends_at,
      location: p.location,
    })),
    topProducts: raw.top_products?.map((tp) => ({
      id: tp.id,
      name: tp.name,
      imageUrl: tp.primary_image_url ?? null,
    })),
  };

  const status =
    forcedStatus ?? mapBackendEventStatus(raw.status, base, now);
  if (!status) return null;
  return { ...base, status };
}

/**
 * Wrapper aman untuk pemanggilan data SSR publik.
 * Mencatat log server-side terstruktur (tanpa PII/cookie/secret) agar error
 * kontrak 400/404/jaringan tetap terlihat saat pengembangan & monitoring.
 */
export async function safely<T>(
  request: () => Promise<T>,
  context = "public-api",
): Promise<T | null> {
  try {
    return await request();
  } catch (error) {
    const details =
      error instanceof ApiError
        ? {
            context,
            status: error.status ?? null,
            code: error.code ?? null,
            message: error.message,
          }
        : {
            context,
            status: null,
            code: "UNEXPECTED_ERROR",
            message: error instanceof Error ? error.message : "Unknown error",
          };
    console.error("[landing-api]", JSON.stringify(details));
    return null;
  }
}

// --- Public API Functions ---

export async function getBestSellers(): Promise<BestSeller[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("best-sellers");

  if (env.dataSource === "mock") return mock.BEST_SELLERS;

  const { data } = await apiClient.get<{ products: BackendCatalogProduct[] }>(
    "/public/catalog/best-sellers",
    { params: { limit: 4 } },
  );
  const unwrapped = unwrapData<{ products: BackendCatalogProduct[] }>(data);
  return (unwrapped.products ?? []).map((item) => ({
    id: item.id,
    name: item.name,
    description: item.description ?? null,
    imageUrl: item.primary_image_url ?? null,
  }));
}

function slugifyCategoryName(name: string): string {
  const normalized = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normalized || "lainnya";
}

export async function getProductCategories(): Promise<ProductCategory[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("products");

  if (env.dataSource === "mock") return mock.PRODUCT_CATEGORIES;

  const { data } = await apiClient.get<{
    categories: BackendCatalogCategory[];
  }>("/public/catalog/categories");
  const unwrapped = unwrapData<{ categories: BackendCatalogCategory[] }>(data);

  const usedSlugs = new Set<string>();
  return (unwrapped.categories ?? []).map((cat) => {
    const baseSlug = slugifyCategoryName(cat.name);
    let uniqueSlug = baseSlug;
    let suffix = 2;
    while (usedSlugs.has(uniqueSlug)) {
      uniqueSlug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    usedSlugs.add(uniqueSlug);
    return {
      id: cat.id,
      slug: uniqueSlug,
      label: formatCategoryLabel(cat.name),
    };
  });
}

/**
 * Mengambil seluruh produk katalog aktif sekali secara ter-cache di server
 * agar perpindahan kategori dan halaman katalog di landing page berjalan instan (0 ms round-trip).
 */
export async function getAllPublishedProducts(): Promise<Product[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("products");

  if (env.dataSource === "mock") {
    const categoryOrder = new Map(
      mock.PRODUCT_CATEGORIES.map((item, index) => [item.slug, index]),
    );
    return [...mock.PRODUCTS].sort(
      (a, b) =>
        (categoryOrder.get(a.category) ?? Number.MAX_SAFE_INTEGER) -
        (categoryOrder.get(b.category) ?? Number.MAX_SAFE_INTEGER),
    );
  }

  const rawProducts = await fetchAllPaginatedItems<BackendCatalogProduct>(
    "/public/catalog/products",
    (payload) => payload.products as BackendCatalogProduct[] | undefined,
    undefined,
    { allowNotFoundOrForbidden: false },
  );

  return rawProducts.map((p) => ({
    id: p.id,
    name: p.name,
    category: p.category_name
      ? slugifyCategoryName(p.category_name)
      : p.category_id,
    composition: p.composition ?? null,
    description: p.description ?? null,
    price: Number(p.retail_price),
    isAvailable: true,
    imageUrl: p.primary_image_url ?? null,
  }));
}

export type LandingEvent = EventItem & { status: EventStatus };

export async function getLandingEvents(): Promise<LandingEvent[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("events");
  const now = new Date();

  if (env.dataSource === "mock") {
    return mock.buildMockEvents(now).flatMap((event) => {
      const status = getEventStatus(event, now);
      return status ? [{ ...event, status }] : [];
    });
  }

  const { data } = await apiClient.get<{
    events: BackendPublicEvent[];
    pagination: BackendPagination;
  }>("/public/events", {
    params: { status: "all", page: 1, limit: 20 },
  });
  const unwrapped = unwrapData<{
    events: BackendPublicEvent[];
    pagination: BackendPagination;
  }>(data);

  return (unwrapped.events ?? []).flatMap((raw) => {
    const mapped = mapBackendEvent(raw, now);
    return mapped ? [mapped] : [];
  });
}

export async function getEventScheduleData(): Promise<{
  events: LandingEvent[];
  referenceDateIso: string;
}> {
  "use cache";
  cacheLife("minutes");
  cacheTag("events");
  const now = new Date();

  if (env.dataSource === "mock") {
    return {
      referenceDateIso: now.toISOString(),
      events: mock.buildMockEvents(now).flatMap((event) => {
        const status = getEventStatus(event, now);
        return status === "berlangsung" || status === "akan-datang"
          ? [{ ...event, status }]
          : [];
      }),
    };
  }

  // Sesuai MED-06: hanya fetch event aktif (ongoing & upcoming), bukan seluruh riwayat
  const { data } = await apiClient.get<{
    events: BackendPublicEvent[];
    pagination: BackendPagination;
  }>("/public/events", {
    params: { status: "active", limit: 100 },
  });
  const unwrapped = unwrapData<{
    events: BackendPublicEvent[];
    pagination: BackendPagination;
  }>(data);

  return {
    referenceDateIso: now.toISOString(),
    events: (unwrapped.events ?? []).flatMap((raw) => {
      const mapped = mapBackendEvent(raw, now);
      return mapped ? [mapped] : [];
    }),
  };
}

export async function getCompletedEvents(
  page: number,
): Promise<Paginated<LandingEvent>> {
  "use cache";
  cacheLife("minutes");
  cacheTag("events");
  const now = new Date();

  if (env.dataSource === "api") {
    const { data } = await apiClient.get<{
      events: BackendPublicEvent[];
      pagination: BackendPagination;
    }>("/public/events", {
      params: {
        status: "completed",
        page,
        limit: COMPLETED_EVENTS_PER_PAGE,
      },
    });
    const unwrapped = unwrapData<{
      events: BackendPublicEvent[];
      pagination: BackendPagination;
    }>(data);

    return {
      items: (unwrapped.events ?? []).flatMap((raw) => {
        const mapped = mapBackendEvent(raw, now, "selesai");
        return mapped ? [mapped] : [];
      }),
      page: unwrapped.pagination?.page ?? page,
      totalPages: Math.max(1, unwrapped.pagination?.total_pages ?? 1),
    };
  }

  const completed = mock
    .buildMockEvents(now)
    .flatMap((event) => {
      const status = getEventStatus(event, now);
      return status === "selesai" ? [{ ...event, status }] : [];
    })
    .sort(
      (a, b) =>
        new Date(b.startDate).getTime() - new Date(a.startDate).getTime(),
    );

  return paginate(completed, page, COMPLETED_EVENTS_PER_PAGE);
}

export async function getHeroSlides(): Promise<HeroSlide[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("hero-slides");

  if (env.dataSource === "mock") return mock.HERO_SLIDES;

  try {
    const { data } = await apiClient.get<BackendHeroSlidesSetting>(
      "/public/website-settings/hero_slides",
    );
    const unwrapped = unwrapData<BackendHeroSlidesSetting>(data);
    const slides = unwrapped.setting?.value?.slides ?? [];
    return slides.map((s) => ({
      id: s.id,
      imageUrl: s.image_url,
      alt: s.alt,
    }));
  } catch (error) {
    // Jika admin belum mengonfigurasi hero_slides di DB, backend mengembalikan 404 -> fallback aman
    if (error instanceof ApiError && error.status === 404) {
      return [];
    }
    throw error;
  }
}

export async function getTestimonials(): Promise<Testimonial[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("testimonials");

  if (env.dataSource === "mock") return mock.TESTIMONIALS;

  const { data } = await apiClient.get<{
    feedbacks: BackendPublicFeedback[];
    pagination: BackendPagination;
  }>("/public/feedbacks", {
    params: { page: 1, limit: 20, sort_by: "submitted_at", sort_order: "desc" },
  });
  const unwrapped = unwrapData<{
    feedbacks: BackendPublicFeedback[];
    pagination: BackendPagination;
  }>(data);

  return (unwrapped.feedbacks ?? []).map((item) => ({
    id: item.id,
    author: item.organization?.trim()
      ? `${item.customer_name} · ${item.organization.trim()}`
      : item.customer_name,
    quote: item.review,
    rating: item.rating,
  }));
}

export async function getSnackPackages(): Promise<SnackPackage[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("snack-packages");

  if (env.dataSource === "mock") return mock.SNACK_PACKAGES;

  const { data } = await apiClient.get<{
    snackboxes: BackendSnackBox[];
    pagination: BackendPagination;
  }>("/public/catalog/snackboxes", {
    params: { page: 1, limit: 50 },
  });
  const unwrapped = unwrapData<{
    snackboxes: BackendSnackBox[];
    pagination: BackendPagination;
  }>(data);

  return (unwrapped.snackboxes ?? []).map((sb) => ({
    id: sb.id,
    name: sb.name,
    pricePerPiece: Number(sb.suggested_retail_price),
    contents: (sb.items ?? []).map((item) =>
      item.quantity > 1
        ? `${item.product_name} (${item.quantity}x)`
        : item.product_name,
    ),
    imageUrl: sb.primary_image_url ?? null,
  }));
}

export async function getSnackItems(): Promise<SnackItem[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("snack-items");

  if (env.dataSource === "mock") return mock.SNACK_ITEMS;

  const { data } = await apiClient.get<{
    items: BackendSnackBoxCustomItem[];
    pagination: BackendPagination;
  }>("/public/catalog/snackbox-items", {
    params: { page: 1, limit: 100 },
  });
  const unwrapped = unwrapData<{
    items: BackendSnackBoxCustomItem[];
    pagination: BackendPagination;
  }>(data);

  return (unwrapped.items ?? []).map((item) => ({
    id: item.id,
    name: item.name,
    imageUrl: item.primary_image_url ?? null,
  }));
}

export async function getTodayJakartaDateKey(): Promise<string> {
  "use cache";
  cacheLife("minutes");
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export interface PublicWhatsAppConfig {
  whatsappNumber: string;
  displayPhone: string;
  defaultMessageTemplate: string;
  isEnabled: boolean;
}

const DEFAULT_PUBLIC_WHATSAPP: PublicWhatsAppConfig = {
  whatsappNumber: siteConfig.whatsappNumber,
  displayPhone: siteConfig.phoneDisplay,
  defaultMessageTemplate:
    "Halo AK Bakery, saya ingin menanyakan produk dan pemesanan.",
  isEnabled: true,
};

interface BackendPublicWhatsAppSetting {
  setting?: {
    key?: string;
    value?: {
      whatsapp_number?: string;
      display_phone?: string | null;
      default_message_template?: string;
      is_enabled?: boolean;
    };
  };
}

export async function getPublicWhatsAppConfig(): Promise<PublicWhatsAppConfig> {
  "use cache";
  cacheLife("minutes");
  cacheTag("website-settings");

  if (env.dataSource === "mock") return DEFAULT_PUBLIC_WHATSAPP;

  try {
    const { data } = await apiClient.get<BackendPublicWhatsAppSetting>(
      "/public/website-settings/whatsapp_order",
    );
    const val = unwrapData<BackendPublicWhatsAppSetting>(data).setting?.value;
    if (!val?.whatsapp_number) return DEFAULT_PUBLIC_WHATSAPP;
    return {
      whatsappNumber: val.whatsapp_number,
      displayPhone:
        val.display_phone?.trim() || `+${val.whatsapp_number}`,
      defaultMessageTemplate:
        val.default_message_template?.trim() ||
        DEFAULT_PUBLIC_WHATSAPP.defaultMessageTemplate,
      isEnabled: val.is_enabled ?? true,
    };
  } catch {
    return DEFAULT_PUBLIC_WHATSAPP;
  }
}

function paginate<T>(items: T[], page: number, perPage: number): Paginated<T> {
  const totalPages = Math.max(1, Math.ceil(items.length / perPage));
  const safePage = Math.min(Math.max(1, page), totalPages);
  return {
    items: items.slice((safePage - 1) * perPage, safePage * perPage),
    page: safePage,
    totalPages,
  };
}
