import { cacheLife, cacheTag } from "next/cache";
import { apiClient, unwrapData } from "@/lib/api-client";
import { env } from "@/lib/env";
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

const PRODUCTS_PER_PAGE = 3;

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
  const inCategory = mock.PRODUCTS.filter(
    (product) => product.category === category,
  );
  return fetchOrMock(
    paginate(inCategory, page, PRODUCTS_PER_PAGE),
    "/products",
    {
      category,
      page,
      perPage: PRODUCTS_PER_PAGE,
    },
  );
}

export type LandingEvent = EventItem & { status: EventStatus };

export async function getLandingEvents(): Promise<LandingEvent[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("events");
  const events = await fetchOrMock(mock.EVENTS, "/events");
  const now = new Date();
  return events.flatMap((event) => {
    const status = getEventStatus(event, now);
    return status ? [{ ...event, status }] : [];
  });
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

function paginate<T>(items: T[], page: number, perPage: number): Paginated<T> {
  const totalPages = Math.max(1, Math.ceil(items.length / perPage));
  const safePage = Math.min(Math.max(1, page), totalPages);
  return {
    items: items.slice((safePage - 1) * perPage, safePage * perPage),
    page: safePage,
    totalPages,
  };
}
