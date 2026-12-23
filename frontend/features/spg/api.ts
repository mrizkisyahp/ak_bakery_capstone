import {
  ApiError,
  apiClient,
  fetchAllPaginatedItems,
  unwrapData,
} from "@/lib/api-client";
import { formatCategoryLabel } from "@/lib/format";
import type {
  CreatePosSaleInput,
  DeliveryStatus,
  PaymentMethod,
  SpgDailyStock,
  SpgDelivery,
  SpgDeliveryItem,
  SpgEventAssignment,
  SpgSale,
  SpgSaleItem,
  SpgStockHistoryEntry,
  StockHistoryAction,
} from "./types";

// --- DTO Backend (/api/v1/spg/*, /event-daily-stocks*, /stock-deliveries*, /sales/pos*) ---

interface BackendAssignmentPeriod {
  id: string;
  event_id: string;
  event_name: string;
  location: string;
  starts_at: string;
  ends_at: string;
}

interface BackendSpgAssignment {
  id: string;
  period_id: string;
  starts_at?: string;
  ends_at?: string;
  status?: "ongoing" | "upcoming" | "completed";
  is_active_now?: boolean;
  version?: number;
  period: BackendAssignmentPeriod;
}

interface BackendActiveAssignmentResponse {
  has_active_assignment: boolean;
  assignment: BackendSpgAssignment | null;
}

interface BackendAssignmentsListResponse {
  assignments: BackendSpgAssignment[];
}

interface BackendEventDailyStock {
  id: string;
  period_id: string;
  event_id?: string;
  event_name?: string;
  period_location?: string;
  stock_date: string;
  product_id: string;
  product_name: string;
  retail_price: string | number;
  category_name?: string | null;
  primary_image_url?: string | null;
  initial_stock: number;
  real_time_stock: number;
  version: number;
}

interface BackendStockHistoryItem {
  id: string;
  daily_stock_id: string;
  delivery_item_id?: string | null;
  sale_id?: string | null;
  action: string;
  initial_before?: number;
  initial_after?: number;
  available_before: number;
  available_after: number;
  reason?: string | null;
  occurred_at: string;
}

interface BackendDeliveryItem {
  id: string;
  delivery_id: string;
  daily_stock_id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  status: DeliveryStatus;
  reported_quantity?: number | null;
  review_note?: string | null;
  stock_date?: string | null;
  version: number;
}

interface BackendDelivery {
  id: string;
  period_id: string;
  sent_by_username?: string | null;
  sent_by_name?: string | null;
  sent_at: string;
  dispatch_note?: string | null;
  items?: BackendDeliveryItem[];
}

interface BackendPosSaleItem {
  id?: string;
  product_id: string;
  product_name: string;
  primary_image_url?: string | null;
  quantity: number;
  unit_price: string | number;
  subtotal?: string | number;
}

interface BackendPosSale {
  id: string;
  period_id?: string | null;
  transaction_date: string;
  transaction_at?: string | null;
  payment_method: PaymentMethod;
  customer_name?: string | null;
  customer_whatsapp?: string | null;
  total_amount: string | number;
  items?: BackendPosSaleItem[];
}

// --- Mappers ---

function toSlug(label: string): string {
  return (
    label
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "lainnya"
  );
}

function mapAssignment(
  raw: BackendSpgAssignment,
  forcedActiveNow?: boolean,
): SpgEventAssignment {
  return {
    id: raw.id,
    periodId: raw.period_id ?? raw.period.id,
    eventId: raw.period.event_id,
    eventName: raw.period.event_name,
    startsAt: raw.starts_at ?? raw.period.starts_at,
    endsAt: raw.ends_at ?? raw.period.ends_at,
    location: raw.period.location,
    isActiveNow:
      forcedActiveNow ?? raw.is_active_now ?? raw.status === "ongoing",
  };
}

function mapHistoryAction(rawAction: string): StockHistoryAction {
  const upper = rawAction.toUpperCase();
  if (upper.includes("SALE")) return "SALE";
  if (upper.includes("REPLENISHMENT") || upper.includes("DELIVERY") || upper.includes("RECEIVED")) {
    return "REPLENISHMENT_RECEIVED";
  }
  return "OPENING";
}

function mapDeliveryItem(raw: BackendDeliveryItem): SpgDeliveryItem {
  return {
    id: raw.id,
    dailyStockId: raw.daily_stock_id,
    productId: raw.product_id,
    productName: raw.product_name,
    quantity: raw.quantity,
    status: raw.status,
    reportedQuantity: raw.reported_quantity ?? null,
    reviewNote: raw.review_note ?? null,
    stockDate: raw.stock_date ?? undefined,
    version: raw.version,
  };
}

function mapDelivery(raw: BackendDelivery): SpgDelivery {
  return {
    id: raw.id,
    periodId: raw.period_id,
    sentByName: raw.sent_by_name ?? raw.sent_by_username ?? "Owner",
    sentAt: raw.sent_at,
    dispatchNote: raw.dispatch_note ?? null,
    items: (raw.items ?? []).map(mapDeliveryItem),
  };
}

function mapSale(
  raw: BackendPosSale,
  imageByProductId: Map<string, string | null>,
): SpgSale {
  const items: SpgSaleItem[] = (raw.items ?? []).map((item, idx) => {
    const unitPrice = Number(item.unit_price);
    const subtotal =
      item.subtotal !== undefined
        ? Number(item.subtotal)
        : unitPrice * item.quantity;
    return {
      id: item.id ?? `${raw.id}-i${idx + 1}`,
      productId: item.product_id,
      productName: item.product_name,
      imageUrl:
        item.primary_image_url ?? imageByProductId.get(item.product_id) ?? null,
      quantity: item.quantity,
      unitPrice,
      subtotal,
    };
  });

  const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);

  return {
    id: raw.id,
    periodId: raw.period_id ?? "",
    transactionDate: raw.transaction_date,
    transactionAt: raw.transaction_at ?? `${raw.transaction_date}T00:00:00+07:00`,
    paymentMethod: raw.payment_method,
    customerName: raw.customer_name ?? null,
    customerWhatsapp: raw.customer_whatsapp ?? null,
    totalAmount: Number(raw.total_amount),
    totalQuantity,
    items,
    requestKey: raw.id,
  };
}

// --- API Calls ---

export async function fetchSpgActiveAssignment(): Promise<SpgEventAssignment | null> {
  const { data } = await apiClient.get<BackendActiveAssignmentResponse>(
    "/spg/active-assignment",
  );
  const unwrapped = unwrapData<BackendActiveAssignmentResponse>(data);
  if (!unwrapped.has_active_assignment || !unwrapped.assignment) {
    return null;
  }
  return mapAssignment(unwrapped.assignment, true);
}

export async function fetchSpgAssignments(): Promise<SpgEventAssignment[]> {
  try {
    const { data } = await apiClient.get<BackendAssignmentsListResponse>(
      "/spg/assignments",
      {
        params: { status: "active", sort_order: "asc", page: 1, limit: 50 },
      },
    );
    const unwrapped = unwrapData<BackendAssignmentsListResponse>(data);
    return (unwrapped.assignments ?? []).map((item) => mapAssignment(item));
  } catch (error) {
    // Fallback aman bila endpoint /spg/assignments belum tersedia pada build backend lama
    if (error instanceof ApiError && error.status === 404) {
      const active = await fetchSpgActiveAssignment();
      return active ? [active] : [];
    }
    throw error;
  }
}

export async function fetchSpgDeliveries(): Promise<SpgDelivery[]> {
  const deliveries = await fetchAllPaginatedItems<BackendDelivery>(
    "/stock-deliveries",
    (payload) => payload.deliveries as BackendDelivery[] | undefined,
    { include_items: true },
  );
  return deliveries.map(mapDelivery);
}

export async function fetchSpgDailyStocks(
  stockDateKey: string,
  deliveries: SpgDelivery[],
): Promise<SpgDailyStock[]> {
  try {
    const { data } = await apiClient.get<{
      daily_stocks: BackendEventDailyStock[];
    }>("/event-daily-stocks", {
      params: { stock_date: stockDateKey, limit: 100 },
    });
    const unwrapped = unwrapData<{ daily_stocks: BackendEventDailyStock[] }>(
      data,
    );

    const inTransitByStockId = new Map<string, number>();
    const receivedByStockId = new Map<string, number>();

    for (const delivery of deliveries) {
      for (const item of delivery.items) {
        if (item.status === "IN_TRANSIT") {
          inTransitByStockId.set(
            item.dailyStockId,
            (inTransitByStockId.get(item.dailyStockId) ?? 0) + item.quantity,
          );
        } else if (item.status === "RECEIVED") {
          receivedByStockId.set(
            item.dailyStockId,
            (receivedByStockId.get(item.dailyStockId) ?? 0) + item.quantity,
          );
        }
      }
    }

    return (unwrapped.daily_stocks ?? []).map((row) => {
      const categoryLabel = formatCategoryLabel(row.category_name ?? "");
      const inTransitQuantity = inTransitByStockId.get(row.id) ?? 0;
      const restockedReceived = receivedByStockId.get(row.id) ?? 0;
      const confirmedOpeningStock = Math.max(
        0,
        row.initial_stock - restockedReceived,
      );
      return {
        id: row.id,
        periodId: row.period_id,
        stockDate: row.stock_date,
        productId: row.product_id,
        productName: row.product_name,
        categorySlug: toSlug(categoryLabel),
        categoryLabel,
        unitPrice: Number(row.retail_price),
        imageUrl: row.primary_image_url ?? null,
        initialStock: row.initial_stock + inTransitQuantity,
        confirmedOpeningStock,
        restockedReceived,
        inTransitQuantity,
        realTimeStock: row.real_time_stock,
        version: row.version,
      };
    });
  } catch (error) {
    // 403 bila SPG tidak punya shift aktif hari ini -> kembalikan kosong dengan aman
    if (error instanceof ApiError && error.status === 403) {
      return [];
    }
    throw error;
  }
}

export async function fetchSpgStockHistory(
  dailyStocks: SpgDailyStock[],
): Promise<SpgStockHistoryEntry[]> {
  if (dailyStocks.length === 0) return [];

  const settled = await Promise.allSettled(
    dailyStocks.slice(0, 20).map(async (stock) => {
      const { data } = await apiClient.get<{
        history: BackendStockHistoryItem[];
      }>(`/event-daily-stocks/${stock.id}/history`, {
        params: { page: 1, limit: 15, sort_order: "desc" },
      });
      const unwrapped = unwrapData<{ history: BackendStockHistoryItem[] }>(
        data,
      );
      return (unwrapped.history ?? [])
        .filter((entry) => {
          // Buang entri inisialisasi 0 -> 0 saat produk baru pertama kali dikirim agar riwayat tidak ganda
          const action = mapHistoryAction(entry.action);
          return !(
            action === "OPENING" &&
            entry.available_before === 0 &&
            entry.available_after === 0
          );
        })
        .map<SpgStockHistoryEntry>((entry) => {
          const action = mapHistoryAction(entry.action);
          const delta = entry.available_after - entry.available_before;
          const defaultNote =
            action === "SALE"
              ? "Penjualan POS"
              : action === "REPLENISHMENT_RECEIVED"
                ? "Tambahan stok diterima"
                : "Stok awal booth";
          return {
            id: entry.id,
            dailyStockId: entry.daily_stock_id,
            productId: stock.productId,
            productName: stock.productName,
            action,
            delta,
            availableBefore: entry.available_before,
            availableAfter: entry.available_after,
            occurredAt: entry.occurred_at,
            note: entry.reason?.trim() || defaultNote,
          };
        });
    }),
  );

  const merged: SpgStockHistoryEntry[] = [];
  for (const res of settled) {
    if (res.status === "fulfilled") {
      merged.push(...res.value);
    }
  }

  return merged.sort(
    (a, b) =>
      new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
  );
}

export async function fetchSpgMySalesHistory(
  dailyStocks: SpgDailyStock[],
): Promise<SpgSale[]> {
  const sales = await fetchAllPaginatedItems<BackendPosSale>(
    "/sales/pos/my-history",
    (payload) => payload.sales as BackendPosSale[] | undefined,
    { status: "POSTED" },
  );
  const imageMap = new Map(
    dailyStocks.map((s) => [s.productId, s.imageUrl] as const),
  );
  return sales.map((sale) => mapSale(sale, imageMap));
}

/**
 * Mencatat penjualan POS SPG sesuai kontrak ketat backend:
 * - Header wajib `Idempotency-Key` (16..128 karakter).
 * - Body JSON dilarang menyertakan `request_key` (`.unknown(false)` -> 400).
 */
export async function postSpgPosSale(input: CreatePosSaleInput): Promise<void> {
  const payload: {
    payment_method: PaymentMethod;
    customer_name?: string | null;
    customer_whatsapp?: string | null;
    items: Array<{ product_id: string; quantity: number }>;
  } = {
    payment_method: input.paymentMethod,
    customer_name: input.customerName?.trim() || null,
    customer_whatsapp: input.customerWhatsapp?.trim() || null,
    items: input.items.map((item) => ({
      product_id: item.productId,
      quantity: item.quantity,
    })),
  };

  await apiClient.post("/sales/pos", payload, {
    headers: {
      "Idempotency-Key": input.requestKey,
    },
  });
}

export async function postConfirmDeliveryItem(
  itemId: string,
  version: number,
): Promise<void> {
  await apiClient.post(`/stock-delivery-items/${itemId}/confirm`, {
    version,
  });
}

export async function postReportDeliveryDiscrepancy(
  itemId: string,
  version: number,
  reportedQuantity: number,
  reviewNote: string,
): Promise<void> {
  await apiClient.post(`/stock-delivery-items/${itemId}/report-discrepancy`, {
    version,
    reported_quantity: reportedQuantity,
    review_note: reviewNote,
  });
}
