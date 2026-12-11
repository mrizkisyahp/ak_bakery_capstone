export type PaymentMethod = "TUNAI" | "QRIS" | "TRANSFER";

export type DeliveryStatus =
  | "IN_TRANSIT"
  | "NEEDS_REVIEW"
  | "RECEIVED"
  | "CANCELLED";

export type StockHistoryAction =
  | "OPENING"
  | "REPLENISHMENT_RECEIVED"
  | "SALE";

export interface SpgProfile {
  id: string;
  fullName: string;
  username: string;
  email: string;
  phoneNumber: string;
  address: string;
  role: "SPG";
}

export interface SpgEventAssignment {
  id: string;
  periodId: string;
  eventId: string;
  eventName: string;
  startsAt: string; // ISO 8601 WIB
  endsAt: string; // ISO 8601 WIB (exclusive)
  location: string;
  isActiveNow: boolean;
}

export interface SpgDailyStock {
  id: string;
  periodId: string;
  stockDate: string; // YYYY-MM-DD WIB
  productId: string;
  productName: string;
  categorySlug: string;
  categoryLabel: string;
  unitPrice: number;
  imageUrl: string | null;
  initialStock: number; // total alokasi termasuk IN_TRANSIT
  confirmedOpeningStock: number; // stok awal hari sebelum restock tambahan
  restockedReceived: number; // total restock yang sudah RECEIVED hari ini
  inTransitQuantity: number; // total kiriman yang masih IN_TRANSIT
  realTimeStock: number; // stok tersedia saat ini untuk POS
  version?: number;
}

export interface SpgStockHistoryEntry {
  id: string;
  dailyStockId: string;
  productId: string;
  productName: string;
  action: StockHistoryAction;
  delta: number;
  availableBefore: number;
  availableAfter: number;
  occurredAt: string; // ISO 8601 WIB
  note: string;
}

export interface SpgDeliveryItem {
  id: string;
  dailyStockId: string;
  productId: string;
  productName: string;
  quantity: number;
  status: DeliveryStatus;
  reportedQuantity: number | null;
  reviewNote: string | null;
  stockDate?: string; // YYYY-MM-DD WIB
  version?: number;
}

export interface SpgDelivery {
  id: string;
  periodId: string;
  sentByName: string;
  sentAt: string; // ISO 8601 WIB
  dispatchNote: string | null;
  items: SpgDeliveryItem[];
}

export interface SpgSaleItem {
  id: string;
  productId: string;
  productName: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

export interface SpgSale {
  id: string;
  periodId: string;
  transactionDate: string; // YYYY-MM-DD WIB
  transactionAt: string; // ISO 8601 WIB
  paymentMethod: PaymentMethod;
  customerName: string | null;
  customerWhatsapp: string | null;
  totalAmount: number;
  totalQuantity: number;
  items: SpgSaleItem[];
  requestKey: string;
}

export interface CreatePosSaleInput {
  items: Array<{ productId: string; quantity: number }>;
  paymentMethod: PaymentMethod;
  customerName?: string;
  customerWhatsapp?: string;
  requestKey: string;
}

export interface ReportDiscrepancyInput {
  deliveryId: string;
  itemReports: Array<{ itemId: string; reportedQuantity: number }>;
  reviewNote: string;
}
