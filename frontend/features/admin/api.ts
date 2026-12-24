import {
  ApiError,
  apiClient,
  fetchAllPaginatedItems,
  unwrapData,
} from "@/lib/api-client";
import { formatCategoryLabel } from "@/lib/format";
import { resolveStandaloneImageUrl } from "@/features/superadmin/lib/media-upload";
import type {
  AdminEventItem,
  AdminFeedbackItem,
  AdminHeroSlideItem,
  AdminProductItem,
  AdminSnackBoxItem,
  AdminSnackItem,
  FeedbackPublicationStatus,
} from "./types";

interface BackendProduct {
  id: string;
  version: number;
  name: string;
  product_category_id?: string;
  category_id?: string;
  category_name?: string;
  retail_price?: string | number;
  primary_image_url?: string | null;
  can_sell_individually?: boolean;
  is_published: boolean;
  is_best_seller?: boolean;
  updated_at?: string;
}

interface BackendSnackBox {
  id: string;
  version: number;
  name: string;
  suggested_retail_price?: string | number;
  primary_image_url?: string | null;
  is_published: boolean;
  items?: Array<{ product_name?: string; quantity?: number }>;
  updated_at?: string;
}

interface BackendEvent {
  id: string;
  version: number;
  name: string;
  image_url?: string | null;
  is_published?: boolean;
  updated_at?: string;
}

interface BackendEventPeriod {
  id: string;
  event_id: string;
  starts_at: string;
  ends_at: string;
  location: string;
}

interface BackendFeedback {
  id: string;
  version: number;
  customer_name: string;
  organization?: string | null;
  rating: number;
  review: string;
  source_text?: string | null;
  submitted_at?: string;
  publication_status: FeedbackPublicationStatus;
  moderated_by_name?: string | null;
  moderated_by_username?: string | null;
  moderated_at?: string | null;
}

interface BackendHeroSettingResponse {
  setting?: {
    key: string;
    version?: number;
    value?: {
      slides?: Array<{
        id: string;
        title?: string;
        image_url: string | null;
        alt: string;
        sort_order?: number;
        is_published?: boolean;
        updated_at?: string;
      }>;
    };
    updated_at?: string;
  };
}

function toSlug(label: string): string {
  return (
    label
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "lainnya"
  );
}

export interface AdminRemoteBundle {
  heroSlides: AdminHeroSlideItem[];
  heroSettingVersion?: number;
  products: AdminProductItem[];
  snackBoxes: AdminSnackBoxItem[];
  snackItems: AdminSnackItem[];
  events: AdminEventItem[];
  feedbacks: AdminFeedbackItem[];
}

async function fetchAdminHeroSlides(): Promise<{
  slides: AdminHeroSlideItem[];
  settingVersion?: number;
}> {
  try {
    const { data } = await apiClient.get<BackendHeroSettingResponse>(
      "/website-settings/hero_slides",
    );
    const unwrapped = unwrapData<BackendHeroSettingResponse>(data);
    const rawSlides = unwrapped.setting?.value?.slides ?? [];
    const fallbackUpdated =
      unwrapped.setting?.updated_at ?? new Date().toISOString();

    return {
      settingVersion: unwrapped.setting?.version,
      slides: rawSlides.map((s, idx) => ({
        id: s.id,
        version: unwrapped.setting?.version ?? 1,
        title: s.title?.trim() || s.alt || `Poster #${idx + 1}`,
        altText: s.alt,
        imageUrl: s.image_url ?? null,
        sortOrder: s.sort_order ?? idx + 1,
        isPublished: s.is_published ?? true,
        updatedAt: s.updated_at ?? fallbackUpdated,
      })),
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return { slides: [], settingVersion: undefined };
    }
    throw error;
  }
}

export async function saveHeroSlidesSetting(
  slides: AdminHeroSlideItem[],
  settingVersion?: number,
): Promise<{
  version: number | undefined;
  slides: AdminHeroSlideItem[];
}> {
  const sorted = [...slides].sort((a, b) => a.sortOrder - b.sortOrder);
  const resolvedUrls = await Promise.all(
    sorted.map((s) => resolveStandaloneImageUrl(s.imageUrl, "hero")),
  );
  const ordered = sorted.map((s, idx) => ({
    id: s.id,
    title: s.title,
    image_url: resolvedUrls[idx] ?? "",
    alt: s.altText,
    sort_order: idx + 1,
    is_published: s.isPublished,
  }));

  const payload: {
    version?: number;
    value: { slides: typeof ordered };
  } = {
    value: { slides: ordered },
  };
  if (settingVersion !== undefined) {
    payload.version = settingVersion;
  }

  const { data } = await apiClient.put<BackendHeroSettingResponse>(
    "/website-settings/hero_slides",
    payload,
  );
  const unwrapped = unwrapData<BackendHeroSettingResponse>(data);
  const nextVersion = unwrapped.setting?.version;
  const resolvedSlides: AdminHeroSlideItem[] = sorted.map((s, idx) => ({
    ...s,
    version: nextVersion ?? s.version,
    imageUrl: resolvedUrls[idx] ?? s.imageUrl,
    sortOrder: idx + 1,
  }));
  return { version: nextVersion, slides: resolvedSlides };
}

interface BackendFeedbackLink {
  id: string;
  period_id: string;
  public_code: string;
  revoked_at?: string | null;
}

export async function createAdminEventFeedbackLink(
  periodId: string,
): Promise<string> {
  const { data } = await apiClient.post<{
    feedback_link?: { public_code?: string };
    public_code?: string;
  }>("/feedback-links", { period_id: periodId });
  const unwrapped = unwrapData<{
    feedback_link?: { public_code?: string };
    public_code?: string;
  }>(data);
  const code = unwrapped.feedback_link?.public_code ?? unwrapped.public_code;
  if (!code) {
    throw new Error("Kode tautan QR event tidak dikembalikan oleh server.");
  }
  return code;
}

export async function fetchAdminRemoteBundle(): Promise<AdminRemoteBundle> {
  const [
    heroRes,
    rawProducts,
    rawSnackBoxes,
    rawEvents,
    rawPeriods,
    rawFeedbacks,
    rawLinks,
    rawBestSellers,
  ] = await Promise.all([
    fetchAdminHeroSlides(),
    fetchAllPaginatedItems<BackendProduct>(
      "/products",
      (payload) => payload.products as BackendProduct[] | undefined,
      undefined,
      { allowNotFoundOrForbidden: false },
    ),
    fetchAllPaginatedItems<BackendSnackBox>(
      "/snackboxes",
      (payload) => payload.snackboxes as BackendSnackBox[] | undefined,
      undefined,
      { allowNotFoundOrForbidden: false },
    ),
    fetchAllPaginatedItems<BackendEvent>(
      "/events",
      (payload) => payload.events as BackendEvent[] | undefined,
      undefined,
      { allowNotFoundOrForbidden: false },
    ),
    fetchAllPaginatedItems<BackendEventPeriod>(
      "/event-periods",
      (payload) => payload.periods as BackendEventPeriod[] | undefined,
      undefined,
      { allowNotFoundOrForbidden: false },
    ),
    fetchAllPaginatedItems<BackendFeedback>(
      "/feedbacks",
      (payload) => payload.feedbacks as BackendFeedback[] | undefined,
      undefined,
      { allowNotFoundOrForbidden: false },
    ),
    fetchAllPaginatedItems<BackendFeedbackLink>(
      "/feedback-links",
      (payload) => payload.feedback_links as BackendFeedbackLink[] | undefined,
    ).catch(() => []),
    apiClient
      .get<{ products?: Array<{ id: string }> }>(
        "/public/catalog/best-sellers",
        { params: { limit: 4 } },
      )
      .then(
        (res) =>
          unwrapData<{ products?: Array<{ id: string }> }>(res.data).products ??
          [],
      )
      .catch(() => []),
  ]);

  const bestSellerIds = new Set(rawBestSellers.map((item) => item.id));
  const products: AdminProductItem[] = [];
  const snackItems: AdminSnackItem[] = [];

  for (const p of rawProducts) {
    if (p.can_sell_individually === false) {
      snackItems.push({
        id: p.id,
        version: p.version,
        name: p.name,
        imageUrl: p.primary_image_url ?? null,
        isPublished: p.is_published,
        updatedAt: p.updated_at ?? new Date().toISOString(),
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
        imageUrl: p.primary_image_url ?? null,
        isBestSeller: bestSellerIds.has(p.id) || Boolean(p.is_best_seller),
        isPublished: p.is_published,
        updatedAt: p.updated_at ?? new Date().toISOString(),
      });
    }
  }

  const snackBoxes: AdminSnackBoxItem[] = rawSnackBoxes.map((sb) => ({
    id: sb.id,
    version: sb.version,
    name: sb.name,
    pricePerPiece: Number(sb.suggested_retail_price ?? 0),
    contents: (sb.items ?? [])
      .map((i) =>
        i.quantity && i.quantity > 1
          ? `${i.product_name ?? "Item"} (${i.quantity}x)`
          : (i.product_name ?? "Item"),
      )
      .filter(Boolean),
    imageUrl: sb.primary_image_url ?? null,
    isPublished: sb.is_published,
    updatedAt: sb.updated_at ?? new Date().toISOString(),
  }));

  const periodsByEventId = new Map<string, BackendEventPeriod[]>();
  for (const period of rawPeriods) {
    const list = periodsByEventId.get(period.event_id) ?? [];
    list.push(period);
    periodsByEventId.set(period.event_id, list);
  }

  const activeCodeByPeriod = new Map<string, string>();
  for (const link of rawLinks) {
    if (!link.revoked_at && !activeCodeByPeriod.has(link.period_id)) {
      activeCodeByPeriod.set(link.period_id, link.public_code);
    }
  }

  const events: AdminEventItem[] = rawEvents.map((ev) => {
    const list = (periodsByEventId.get(ev.id) ?? []).sort(
      (a, b) =>
        new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime(),
    );
    const latest = list[0];
    return {
      id: ev.id,
      version: ev.version,
      name: ev.name,
      location: latest?.location ?? "Belum ada periode terjadwal",
      startsAt: latest?.starts_at ?? new Date().toISOString(),
      endsAt: latest?.ends_at ?? new Date().toISOString(),
      periodCount: list.length,
      latestPeriodId: latest?.id ?? null,
      feedbackPublicCode: latest?.id
        ? (activeCodeByPeriod.get(latest.id) ?? null)
        : null,
      imageUrl: ev.image_url ?? null,
      isPublished: Boolean(ev.is_published),
      updatedAt: ev.updated_at ?? new Date().toISOString(),
    };
  });

  const feedbacks: AdminFeedbackItem[] = rawFeedbacks.map((fb) => ({
    id: fb.id,
    version: fb.version,
    customerName: fb.organization?.trim()
      ? `${fb.customer_name} · ${fb.organization.trim()}`
      : fb.customer_name,
    rating: fb.rating,
    quote: fb.review,
    sourceLabel: fb.source_text?.trim() || "Pelanggan AK Bakery",
    submittedAt: fb.submitted_at ?? new Date().toISOString(),
    publicationStatus: fb.publication_status,
    moderatedBy: fb.moderated_by_name ?? fb.moderated_by_username ?? null,
    moderatedAt: fb.moderated_at ?? null,
  }));

  return {
    heroSlides: heroRes.slides,
    heroSettingVersion: heroRes.settingVersion,
    products,
    snackBoxes,
    snackItems,
    events,
    feedbacks,
  };
}

export async function patchAdminProductVisibility(
  productId: string,
  isPublished: boolean,
  version: number,
): Promise<void> {
  await apiClient.patch(`/products/${productId}`, {
    is_published: isPublished,
    version,
  });
}

export async function patchAdminSnackBoxVisibility(
  snackBoxId: string,
  isPublished: boolean,
  version: number,
): Promise<void> {
  await apiClient.patch(`/snackboxes/${snackBoxId}`, {
    is_published: isPublished,
    version,
  });
}

export async function patchAdminEventVisibility(
  eventId: string,
  isPublished: boolean,
  version: number,
): Promise<void> {
  await apiClient.patch(`/events/${eventId}`, {
    is_published: isPublished,
    version,
  });
}

export async function patchAdminFeedbackModeration(
  feedbackId: string,
  publicationStatus: FeedbackPublicationStatus,
  version: number,
): Promise<void> {
  await apiClient.patch(`/feedbacks/${feedbackId}/moderation`, {
    publication_status: publicationStatus,
    version,
  });
}
