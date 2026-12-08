import { cacheLife, cacheTag } from "next/cache";
import { apiClient, unwrapData } from "@/lib/api-client";
import { env } from "@/lib/env";
import { ALL_CATEGORY_SLUG } from "./constants";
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

const PRODUCTS_PER_PAGE = 6;
const COMPLETED_EVENTS_PER_PAGE = 3;

async function fetchOrMock<T>(
  mockValue: T,
  path: string,
  params?: Record<string, unknown>,
): Promise<T> {
  if (env.dataSource === "mock") return mockValue;
  const { data } = await apiClient.get<T>(path, { params });
  return unwrapData<T>(data);
}

export async function safely<T>(request: () => Promise<T>): Promise<T | null> {
  try {
    return await request();
  } catch {
    return null;
  }
}

export async function getBestSellers(): Promise<BestSeller[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("best-sellers");
  return fetchOrMock(mock.BEST_SELLERS, "/products/best-sellers");
}

export async function getProductCategories(): Promise<ProductCategory[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("products");
  return fetchOrMock(mock.PRODUCT_CATEGORIES, "/product-categories");
}

export async function getProducts(
  category: string,
  page: number,
): Promise<Paginated<Product>> {
  "use cache";
  cacheLife("minutes");
  cacheTag("products");

  const isAll = category === ALL_CATEGORY_SLUG;
  const categoryOrder = new Map(
    mock.PRODUCT_CATEGORIES.map((item, index) => [item.slug, index]),
  );

  const filtered = isAll
    ? [...mock.PRODUCTS].sort(
        (a, b) =>
          (categoryOrder.get(a.category) ?? Number.MAX_SAFE_INTEGER) -
          (categoryOrder.get(b.category) ?? Number.MAX_SAFE_INTEGER),
      )
    : mock.PRODUCTS.filter((product) => product.category === category);

  const params: Record<string, unknown> = {
    page,
    perPage: PRODUCTS_PER_PAGE,
  };
  if (!isAll) params.category = category;

  return fetchOrMock(
    paginate(filtered, page, PRODUCTS_PER_PAGE),
    "/products",
    params,
  );
}

export type LandingEvent = EventItem & { status: EventStatus };

export async function getLandingEvents(): Promise<LandingEvent[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("events");
  const now = new Date();
  const events = await fetchOrMock(mock.buildMockEvents(now), "/events");
  return events.flatMap((event) => {
    const status = getEventStatus(event, now);
    return status ? [{ ...event, status }] : [];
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
  const events = await fetchOrMock(mock.buildMockEvents(now), "/events");
  return {
    referenceDateIso: now.toISOString(),
    events: events.flatMap((event) => {
      const status = getEventStatus(event, now);
      return status ? [{ ...event, status }] : [];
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
    const { data } = await apiClient.get<Paginated<EventItem>>("/events", {
      params: { status: "selesai", page, perPage: COMPLETED_EVENTS_PER_PAGE },
    });
    const unwrapped = unwrapData<Paginated<EventItem>>(data);
    return {
      ...unwrapped,
      items: unwrapped.items.map((event) => ({ ...event, status: "selesai" })),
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
  return fetchOrMock(mock.HERO_SLIDES, "/website-settings/hero-slides");
}

export async function getTestimonials(): Promise<Testimonial[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("testimonials");
  return fetchOrMock(mock.TESTIMONIALS, "/feedbacks");
}

export async function getSnackPackages(): Promise<SnackPackage[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("snack-packages");
  return fetchOrMock(mock.SNACK_PACKAGES, "/snackboxes");
}

export async function getSnackItems(): Promise<SnackItem[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("snack-items");
  return fetchOrMock(mock.SNACK_ITEMS, "/snackboxes/items");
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

function paginate<T>(items: T[], page: number, perPage: number): Paginated<T> {
  const totalPages = Math.max(1, Math.ceil(items.length / perPage));
  const safePage = Math.min(Math.max(1, page), totalPages);
  return {
    items: items.slice((safePage - 1) * perPage, safePage * perPage),
    page: safePage,
    totalPages,
  };
}
