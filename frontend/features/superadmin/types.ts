import type { AuthRole } from "@/features/auth/types";

export type PaymentMethod = "TUNAI" | "QRIS" | "TRANSFER";
export type SalesChannel =
  | "EVENT"
  | "TRANSMART"
  | "WHATSAPP"
  | "GOFOOD"
  | "GRABFOOD"
  | "SHOPEEFOOD";
export type FinanceStatus = "POSTED" | "VOID";
export type FeedbackStatus = "PENDING" | "PUBLISHED" | "HIDDEN";
export type FeedbackLinkStatus =
  | "ACTIVE"
  | "NOT_STARTED"
  | "EXPIRED"
  | "REVOKED"
  | "EVENT_INACTIVE";
export type DeliveryItemStatus =
  | "IN_TRANSIT"
  | "NEEDS_REVIEW"
  | "RECEIVED"
  | "CANCELLED";
export type FaqSyncStatus = "SYNCED" | "PENDING" | "FAILED";
export type AuditActionType =
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "VISIBILITY"
  | "VOID"
  | "DISPATCH"
  | "REVISE"
  | "ASSIGN"
  | "STATUS"
  | "LOGIN";
export type AuditModule =
  | "Poster Hero"
  | "Produk"
  | "Snack Box"
  | "Testimoni"
  | "FAQ"
  | "Keuangan"
  | "Event & SPG"
  | "Stok"
  | "Pengguna"
  | "Autentikasi";

export interface OwnerProfile {
  id: string;
  fullName: string;
  username: string;
  email: string;
  phoneNumber: string;
  address: string;
  role: "SUPERADMIN";
}

export interface SuperadminHeroSlide {
  id: string;
  version: number;
  title: string;
  altText: string;
  imageUrl: string | null;
  sortOrder: number;
  isPublished: boolean;
  updatedAt: string;
}

export interface SuperadminProduct {
  id: string;
  version: number;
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
  updatedAt: string;
}

export interface SuperadminSnackBox {
  id: string;
  version: number;
  name: string;
  pricePerPiece: number;
  packagingCost: number;
  contents: string[];
  description: string;
  imageUrl: string | null;
  isPublished: boolean;
  updatedAt: string;
}

export interface SuperadminSnackItem {
  id: string;
  version: number;
  name: string;
  unitCost: number;
  imageUrl: string | null;
  isPublished: boolean;
  updatedAt: string;
}

export interface SuperadminTestimonial {
  id: string;
  version: number;
  customerName: string;
  rating: number;
  quote: string;
  sourceLabel: string;
  submittedAt: string;
  publicationStatus: FeedbackStatus;
  moderatedBy: string | null;
  moderatedAt: string | null;
}

export interface SuperadminFeedbackLink {
  id: string;
  periodId: string;
  eventId: string;
  eventName: string;
  location: string;
  startsAt: string;
  endsAt: string;
  publicCode: string;
  status: FeedbackLinkStatus;
  isAcceptingFeedback: boolean;
  createdBy: string;
  createdAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
}

export type SyncJobStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";

export interface SuperadminSyncJob {
  id: string;
  entityId: string;
  operation: "UPSERT" | "DELETE";
  status: SyncJobStatus;
  attemptCount: number;
  lastError: string | null;
  nextRetryAt: string | null;
  updatedAt: string;
}

export interface SuperadminFaq {
  id: string;
  version: number;
  question: string;
  answer: string;
  isActive: boolean;
  syncStatus: FaqSyncStatus;
  latestSyncJob?: SuperadminSyncJob | null;
  createdAt: string;
  updatedAt: string;
}

export interface IncomeSaleLineItem {
  id: string;
  source: "CATALOG" | "SNACKBOX" | "CUSTOM";
  name: string;
  customDetails?: string;
  quantity: number;
  unitPrice: number;
  unitHpp: number;
}

export interface ConsignmentPartner {
  id: string;
  version: number;
  name: string;
  isActive: boolean;
}

export interface ConsignmentBranch {
  id: string;
  version?: number;
  partnerId?: string;
  partnerName: string;
  name: string;
  address?: string | null;
  city: string;
  branchCode?: string | null;
  isActive: boolean;
}

export interface SuperadminProductCategory {
  id: string;
  version: number;
  name: string;
  isActive: boolean;
}

export interface SuperadminExpenseCategory {
  id: string;
  version: number;
  name: string;
  reportTreatment: ExpenseReportTreatment;
  isActive: boolean;
}

export interface SuperadminIncomeCategory {
  id: string;
  version: number;
  name: string;
  incomeClass: IncomeClass;
  isActive: boolean;
}

export type SalesChannelKind = "EVENT" | "CONSIGNMENT" | "ONLINE" | "DIRECT";

export interface SuperadminSalesChannel {
  id: string;
  version: number;
  name: string;
  channelKind: SalesChannelKind;
  isActive: boolean;
}

export interface EntityGalleryImage {
  id: string;
  url: string;
  position: number;
  isPrimary: boolean;
  createdAt?: string;
}

export interface ProductPriceHistoryItem {
  id: string;
  productId: string;
  retailPrice: number;
  hpp: number;
  effectiveAt: string;
  changedByUsername: string | null;
}

export interface SnackBoxVersionItemRecord {
  productId?: string;
  productName: string;
  quantity: number;
  unitCost?: number;
}

export interface SnackBoxVersionRecord {
  id: string;
  snackboxId: string;
  packagingCost: number;
  effectiveAt: string;
  changedByUsername: string | null;
  items: SnackBoxVersionItemRecord[];
}

export type IncomeClass = "OTHER_REVENUE" | "CAPITAL";

export type ExpenseReportTreatment =
  | "OPERATING_EXPENSE"
  | "COGS_PURCHASE"
  | "OWNER_DRAW_OR_PETTY_CASH"
  | "UNCLASSIFIED";

export interface SuperadminIncome {
  id: string;
  version: number;
  dateKey: string; // YYYY-MM-DD WIB
  recordedAt: string;
  timingBasis?: "EXACT" | "DATE_ONLY";
  kind: "SALE" | "NON_SALE";
  categoryId?: string | null;
  incomeClass?: IncomeClass;
  channel: SalesChannel;
  branchId?: string | null;
  branchName?: string | null;
  periodId?: string | null;
  eventName?: string | null;
  customerName?: string | null;
  customerWhatsapp?: string | null;
  referenceLabel: string; // nama event / cabang Transmart / instansi WA / kategori non-sale
  itemsSummary: string;
  lineItems?: IncomeSaleLineItem[];
  quantity: number;
  totalAmount: number;
  estimatedHppTotal: number;
  paymentMethod: PaymentMethod;
  recordedBy: string;
  status: FinanceStatus;
  voidReason: string | null;
}

export interface SuperadminExpense {
  id: string;
  version: number;
  dateKey: string; // YYYY-MM-DD WIB
  recordedAt: string;
  categoryId?: string | null;
  category: string;
  reportTreatment?: ExpenseReportTreatment;
  paymentMethod?: PaymentMethod;
  amount: number;
  periodId?: string | null;
  eventName: string | null;
  branchId?: string | null;
  branchName?: string | null;
  notes: string;
  recordedBy: string;
  status: FinanceStatus;
  voidReason: string | null;
}

export interface EventPeriodAssignment {
  id: string;
  version?: number;
  userId: string;
  spgName: string;
  startsAt?: string;
  endsAt?: string;
  salesCount: number;
  itemsSold: number;
  revenue: number;
  remainingStockPcs: number;
  pendingConfirmations: number;
}

export interface SuperadminEventPeriod {
  id: string;
  version: number;
  startsAt: string;
  endsAt: string; // exclusive
  location: string;
  assignments: EventPeriodAssignment[];
}

export interface SuperadminEvent {
  id: string;
  version: number;
  name: string;
  description: string;
  imageUrl: string | null;
  isPublished: boolean;
  periods: SuperadminEventPeriod[];
  updatedAt: string;
}

export interface SuperadminStockDelivery {
  id: string;
  version: number;
  dailyStockId?: string;
  eventId: string;
  eventName: string;
  periodId: string;
  periodLabel: string;
  targetDate: string; // YYYY-MM-DD
  productId: string;
  productName: string;
  dispatchedQty: number;
  reportedQty: number | null;
  status: DeliveryItemStatus;
  spgName: string;
  sentAt: string;
  confirmedAt: string | null;
  dispatchNote: string;
  reviewNote: string | null;
  cancelReason: string | null;
}

export interface SuperadminDailyStock {
  id: string;
  version: number;
  eventId: string;
  eventName: string;
  periodId: string;
  periodLocation: string;
  stockDate: string; // YYYY-MM-DD
  productId: string;
  productName: string;
  categoryName: string;
  initialStock: number;
  realTimeStock: number;
  receivedStock: number;
  inTransitQty: number;
  needsReviewQty: number;
  soldQty: number;
  manualAdjustment: number;
  sellThroughPct: number | null;
}

export type DailyStockHistoryAction =
  | "DELIVERY_DISPATCH"
  | "DELIVERY_RECEIVE"
  | "DELIVERY_RECEIVE_HISTORICAL"
  | "DELIVERY_REVISE"
  | "DELIVERY_CANCEL"
  | "DELIVERY_RESCHEDULE_OUT"
  | "DELIVERY_RESCHEDULE_IN"
  | "STOCK_CORRECTION"
  | "SALE_POS"
  | "SALE_EVENT_BACKFILL"
  | "SALE_VOID"
  | "SALE_CORRECTION";

export interface SuperadminDailyStockHistoryItem {
  id: string;
  dailyStockId: string;
  action: DailyStockHistoryAction | string;
  initialBefore: number;
  initialAfter: number;
  availableBefore: number;
  availableAfter: number;
  actorUsername: string | null;
  reason: string | null;
  occurredAt: string;
}

export interface SuperadminUser {
  id: string;
  version: number;
  fullName: string;
  username: string;
  email: string;
  phoneNumber: string;
  address: string;
  role: AuthRole;
  isActive: boolean;
  mustChangePassword: boolean;
  lastActiveAt: string | null;
  createdAt: string;
}

export interface AuditDiffItem {
  field: string;
  before: string | null;
  after: string | null;
}

export interface SuperadminAuditLog {
  id: string;
  occurredAt: string;
  actorName: string;
  actorRole: AuthRole | "SYSTEM";
  action: AuditActionType;
  module: AuditModule;
  entityName: string;
  summary: string;
  changes: AuditDiffItem[];
  reason?: string;
  rawAction?: string;
  rawEntityType?: string;
  rawEntityId?: string | null;
  operationId?: string | null;
  rawBefore?: Record<string, unknown> | null;
  rawAfter?: Record<string, unknown> | null;
}

export interface ActionFeedback {
  ok: boolean;
  message: string;
}

export type ChatRequestStatus = "PENDING" | "SUCCEEDED" | "FAILED";

export interface SuperadminChatSession {
  id: string;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  messageCount: number;
  userMessageCount: number;
  assistantMessageCount: number;
  failedRequestCount: number;
  pendingRequestCount: number;
}

export interface SuperadminChatMessage {
  id: string;
  sessionId: string;
  role: "USER" | "ASSISTANT";
  content: string;
  replyToId: string | null;
  modelName: string | null;
  intent: string | null;
  createdAt: string;
  request: {
    id: string;
    requestKey: string;
    status: ChatRequestStatus;
    errorCode: string | null;
    finishedAt: string | null;
    createdAt: string;
  } | null;
}

export interface SuperadminChatRequest {
  id: string;
  sessionId: string;
  userMessageId: string;
  requestKey: string;
  status: ChatRequestStatus;
  errorCode: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface ChatRetentionCleanupResult {
  retentionDays: number;
  cutoffAt: string;
  deletedMessagesCount: number;
  deletedSessionsCount: number;
}
