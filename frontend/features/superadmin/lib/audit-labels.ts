import { formatRupiah } from "@/lib/format";
import type { AuditActionType, AuditDiffItem, AuditModule } from "../types";

export interface AuditEntityMeta {
  label: string;
  module: AuditModule;
}

export interface AuditActionMeta {
  label: string;
  actionType: AuditActionType;
}

/**
 * Kamus pemetaan 25 entity_type backend ke label Owner (Bahasa Indonesia) dan AuditModule FE.
 * Sumber aktual: backend/src/services/*.service.js (KAMUS_AUDIT_LOG_FE.md).
 */
export const AUDIT_ENTITY_MAP: Record<string, AuditEntityMeta> = {
  USER: { label: "Akun Staf", module: "Pengguna" },
  PRODUCT_CATEGORY: { label: "Kategori Produk", module: "Produk" },
  PRODUCT: { label: "Produk", module: "Produk" },
  SNACKBOX: { label: "Paket Snack Box", module: "Snack Box" },
  CMS_MEDIA: { label: "Gambar Website", module: "Poster Hero" },
  WEBSITE_SETTING: { label: "Pengaturan Website", module: "Poster Hero" },
  SALES_CHANNEL: { label: "Kanal Penjualan", module: "Keuangan" },
  CONSIGNMENT_PARTNER: { label: "Mitra Konsinyasi", module: "Keuangan" },
  CONSIGNMENT_BRANCH: { label: "Cabang Konsinyasi", module: "Keuangan" },
  EVENT: { label: "Event / Bazaar", module: "Event & SPG" },
  EVENT_PERIOD: { label: "Jadwal Event", module: "Event & SPG" },
  EVENT_ASSIGNMENT: { label: "Penugasan SPG", module: "Event & SPG" },
  STOCK_DELIVERY: { label: "Pengiriman Stok Event", module: "Stok" },
  STOCK_DELIVERY_ITEM: { label: "Item Pengiriman Stok", module: "Stok" },
  EVENT_DAILY_STOCK: { label: "Stok Harian Event", module: "Stok" },
  SALE: { label: "Transaksi Penjualan", module: "Keuangan" },
  INCOME_CATEGORY: { label: "Kategori Pemasukan", module: "Keuangan" },
  INCOME: { label: "Pemasukan", module: "Keuangan" },
  EXPENSE_CATEGORY: { label: "Kategori Pengeluaran", module: "Keuangan" },
  EXPENSE: { label: "Pengeluaran", module: "Keuangan" },
  FAQ: { label: "FAQ / Pertanyaan Umum", module: "FAQ" },
  SYNC_JOB: { label: "Sinkronisasi Chatbot AI", module: "FAQ" },
  FEEDBACK_LINK: { label: "Tautan QR Testimoni", module: "Testimoni" },
  FEEDBACK: { label: "Testimoni Pelanggan", module: "Testimoni" },
  SERVICE_CREDENTIAL: { label: "Kunci Akses Analitik (DS)", module: "Autentikasi" },
};

/**
 * Kamus pemetaan 60 action backend ke kalimat Owner (Bahasa Indonesia) dan badge AuditActionType FE.
 */
export const AUDIT_ACTION_MAP: Record<string, AuditActionMeta> = {
  // Akun Staf & Keamanan
  USER_CREATED: { label: "Menambahkan akun staf baru", actionType: "CREATE" },
  USER_UPDATED_BY_OWNER: {
    label: "Mengubah data/status akun staf",
    actionType: "UPDATE",
  },
  USER_SELF_PROFILE_UPDATED: {
    label: "Memperbarui profil akun sendiri",
    actionType: "UPDATE",
  },
  USER_PASSWORD_CHANGED: {
    label: "Mengubah kata sandi akun",
    actionType: "STATUS",
  },
  USER_PASSWORD_RESET_REQUESTED: {
    label: "Meminta tautan reset kata sandi",
    actionType: "STATUS",
  },
  USER_PASSWORD_RESET_TRIGGERED_BY_ADMIN: {
    label: "Mengirim tautan reset kata sandi untuk staf",
    actionType: "STATUS",
  },
  USER_PASSWORD_RESET_DELIVERY_FAILED: {
    label: "Gagal mengirim email reset kata sandi",
    actionType: "STATUS",
  },
  USER_PASSWORD_RESET_COMPLETED: {
    label: "Menyelesaikan reset kata sandi",
    actionType: "STATUS",
  },
  SERVICE_CREDENTIAL_CREATED: {
    label: "Membuat kunci akses data analitik baru",
    actionType: "CREATE",
  },
  SERVICE_CREDENTIAL_REVOKED: {
    label: "Mencabut kunci akses data analitik",
    actionType: "DELETE",
  },

  // Produk & Snack Box
  PRODUCT_CATEGORY_CREATED: {
    label: "Menambahkan kategori produk baru",
    actionType: "CREATE",
  },
  PRODUCT_CATEGORY_UPDATED: {
    label: "Mengubah kategori produk",
    actionType: "UPDATE",
  },
  PRODUCT_CATEGORY_DELETED: {
    label: "Menghapus kategori produk",
    actionType: "DELETE",
  },
  PRODUCT_CREATED: { label: "Menambahkan produk baru", actionType: "CREATE" },
  PRODUCT_UPDATED: {
    label: "Mengubah data & harga produk",
    actionType: "UPDATE",
  },
  PRODUCT_CMS_UPDATED: {
    label: "Mengubah tampilan katalog produk",
    actionType: "VISIBILITY",
  },
  SNACKBOX_CREATED: {
    label: "Menambahkan paket snack box baru",
    actionType: "CREATE",
  },
  SNACKBOX_UPDATED: {
    label: "Mengubah isi & harga paket snack box",
    actionType: "UPDATE",
  },
  SNACKBOX_CMS_UPDATED: {
    label: "Mengubah tampilan katalog snack box",
    actionType: "VISIBILITY",
  },

  // Konten Website
  CMS_MEDIA_UPLOADED: {
    label: "Mengunggah gambar konten website",
    actionType: "CREATE",
  },
  WEBSITE_SETTING_CREATED: {
    label: "Membuat pengaturan konten website",
    actionType: "CREATE",
  },
  WEBSITE_SETTING_UPDATED: {
    label: "Memperbarui pengaturan konten website",
    actionType: "UPDATE",
  },

  // Event & Penugasan SPG
  EVENT_CREATED: { label: "Menambahkan event baru", actionType: "CREATE" },
  EVENT_UPDATED: {
    label: "Mengubah informasi/visibilitas event",
    actionType: "UPDATE",
  },
  EVENT_PERIOD_CREATED: {
    label: "Menambahkan jadwal periode event",
    actionType: "CREATE",
  },
  EVENT_PERIOD_UPDATED: {
    label: "Mengubah jadwal atau lokasi periode event",
    actionType: "UPDATE",
  },
  EVENT_ASSIGNMENT_CREATED: {
    label: "Menugaskan SPG ke periode event",
    actionType: "ASSIGN",
  },
  EVENT_ASSIGNMENT_UPDATED: {
    label: "Mengubah penugasan SPG",
    actionType: "ASSIGN",
  },
  EVENT_ASSIGNMENT_REVOKED: {
    label: "Mencabut penugasan SPG dari event",
    actionType: "DELETE",
  },

  // Pengiriman & Stok Event
  STOCK_DELIVERY_CREATE: {
    label: "Mengirim stok produk ke event",
    actionType: "DISPATCH",
  },
  STOCK_DELIVERY_ITEM_CONFIRM: {
    label: "Mengonfirmasi penerimaan stok di event",
    actionType: "STATUS",
  },
  STOCK_DELIVERY_ITEM_CONFIRM_HISTORICAL: {
    label: "Mengonfirmasi penerimaan stok (tanggal lampau)",
    actionType: "STATUS",
  },
  STOCK_DELIVERY_ITEM_REPORT_DISCREPANCY: {
    label: "Melaporkan selisih jumlah stok diterima",
    actionType: "REVISE",
  },
  STOCK_DELIVERY_ITEM_REVISE: {
    label: "Merevisi jumlah pengiriman stok",
    actionType: "REVISE",
  },
  STOCK_DELIVERY_ITEM_CANCEL: {
    label: "Membatalkan item pengiriman stok",
    actionType: "VOID",
  },
  STOCK_DELIVERY_ITEM_RESCHEDULE: {
    label: "Menjadwalkan ulang pengiriman stok",
    actionType: "REVISE",
  },
  EVENT_DAILY_STOCK_CORRECT: {
    label: "Mengoreksi saldo stok harian event",
    actionType: "REVISE",
  },

  // Penjualan, Kanal & Konsinyasi
  SALE_POS_CREATE: {
    label: "Mencatat penjualan POS di event",
    actionType: "CREATE",
  },
  SALE_MANUAL_CREATE: {
    label: "Mencatat transaksi penjualan manual",
    actionType: "CREATE",
  },
  SALE_EVENT_BACKFILL_CREATE: {
    label: "Mencatat susulan penjualan event",
    actionType: "CREATE",
  },
  SALE_VOID: {
    label: "Membatalkan (VOID) transaksi penjualan",
    actionType: "VOID",
  },
  SALE_CORRECT: {
    label: "Mengoreksi transaksi penjualan",
    actionType: "UPDATE",
  },
  SALES_CHANNEL_CREATED: {
    label: "Menambahkan kanal penjualan baru",
    actionType: "CREATE",
  },
  SALES_CHANNEL_UPDATED: {
    label: "Mengubah data kanal penjualan",
    actionType: "UPDATE",
  },
  CONSIGNMENT_PARTNER_CREATED: {
    label: "Menambahkan mitra konsinyasi baru",
    actionType: "CREATE",
  },
  CONSIGNMENT_PARTNER_UPDATED: {
    label: "Mengubah data mitra konsinyasi",
    actionType: "UPDATE",
  },
  CONSIGNMENT_BRANCH_CREATED: {
    label: "Menambahkan cabang konsinyasi baru",
    actionType: "CREATE",
  },
  CONSIGNMENT_BRANCH_UPDATED: {
    label: "Mengubah data cabang konsinyasi",
    actionType: "UPDATE",
  },

  // Keuangan
  INCOME_CATEGORY_CREATED: {
    label: "Menambahkan kategori pemasukan baru",
    actionType: "CREATE",
  },
  INCOME_CATEGORY_UPDATED: {
    label: "Mengubah kategori pemasukan",
    actionType: "UPDATE",
  },
  INCOME_CREATED: { label: "Mencatat pemasukan baru", actionType: "CREATE" },
  INCOME_UPDATED: { label: "Mengubah catatan pemasukan", actionType: "UPDATE" },
  INCOME_VOIDED: {
    label: "Membatalkan (VOID) catatan pemasukan",
    actionType: "VOID",
  },
  EXPENSE_CATEGORY_CREATED: {
    label: "Menambahkan kategori pengeluaran baru",
    actionType: "CREATE",
  },
  EXPENSE_CATEGORY_UPDATED: {
    label: "Mengubah kategori pengeluaran",
    actionType: "UPDATE",
  },
  EXPENSE_CREATED: { label: "Mencatat pengeluaran baru", actionType: "CREATE" },
  EXPENSE_UPDATED: {
    label: "Mengubah catatan pengeluaran",
    actionType: "UPDATE",
  },
  EXPENSE_VOIDED: {
    label: "Membatalkan (VOID) catatan pengeluaran",
    actionType: "VOID",
  },

  // FAQ, Sinkronisasi AI & Testimoni
  FAQ_CREATED: { label: "Menambahkan FAQ baru", actionType: "CREATE" },
  FAQ_UPDATED: { label: "Mengubah isi atau status FAQ", actionType: "UPDATE" },
  FAQ_DELETED: { label: "Menghapus FAQ", actionType: "DELETE" },
  SYNC_JOB_RETRY_REQUESTED: {
    label: "Menjalankan ulang sinkronisasi FAQ ke AI",
    actionType: "STATUS",
  },
  FEEDBACK_LINK_CREATED: {
    label: "Membuat tautan QR testimoni event",
    actionType: "CREATE",
  },
  FEEDBACK_LINK_REVOKED: {
    label: "Mencabut tautan QR testimoni event",
    actionType: "DELETE",
  },
  FEEDBACK_MODERATED: {
    label: "Mengubah status tampilan testimoni",
    actionType: "VISIBILITY",
  },
  FEEDBACK_SOFT_DELETED: {
    label: "Menghapus testimoni pelanggan",
    actionType: "DELETE",
  },
};

const IGNORED_TECHNICAL_FIELDS = new Set([
  "id",
  "version",
  "created_at",
  "updated_at",
  "deleted_at",
  "operation_id",
  "password_hash",
  "created_by",
  "updated_by",
  "actor_id",
]);

const FIELD_LABEL_MAP: Record<string, string> = {
  name: "Nama",
  full_name: "Nama Lengkap",
  username: "Username",
  email: "Email",
  phone_number: "No. Telepon",
  address: "Alamat",
  role: "Peran",
  is_active: "Status Aktif",
  is_published: "Tampil di Website",
  is_available: "Ketersediaan Stok",
  is_best_seller: "Produk Terlaris",
  price: "Harga",
  unit_price: "Harga Jual",
  selling_price: "Harga Jual",
  hpp: "HPP",
  packaging_cost: "Biaya Kemasan",
  amount: "Nominal",
  total_amount: "Total Transaksi",
  status: "Status",
  publication_status: "Status Tampilan",
  payment_method: "Metode Pembayaran",
  quantity: "Jumlah",
  reported_quantity: "Jumlah Diterima SPG",
  initial_stock: "Stok Awal",
  real_time_stock: "Stok Real-Time",
  location: "Lokasi",
  starts_at: "Waktu Mulai",
  ends_at: "Waktu Selesai",
  stock_date: "Tanggal Stok",
  question: "Pertanyaan",
  answer: "Jawaban",
  notes: "Catatan",
  description: "Deskripsi",
  composition: "Komposisi",
  public_code: "Kode Tautan QR",
  folder: "Folder Media",
  url: "Tautan Gambar",
  rating: "Rating",
  customer_name: "Nama Pelanggan",
  void_reason: "Alasan Pembatalan",
  items: "Daftar Item",
  value: "Konfigurasi",
};

const CURRENCY_FIELD_KEYS = new Set([
  "price",
  "unit_price",
  "selling_price",
  "hpp",
  "packaging_cost",
  "amount",
  "total_amount",
  "estimated_hpp",
]);

const ENUM_VALUE_LABELS: Record<string, string> = {
  PUBLISHED: "Ditampilkan",
  HIDDEN: "Disembunyikan",
  PENDING: "Menunggu",
  POSTED: "Tercatat",
  VOID: "Dibatalkan (VOID)",
  RECEIVED: "Diterima",
  IN_TRANSIT: "Dalam Pengiriman",
  NEEDS_REVIEW: "Perlu Tinjauan",
  CANCELLED: "Dibatalkan",
  TUNAI: "Tunai",
  TRANSFER: "Transfer",
  QRIS: "QRIS",
};

function formatAuditFieldName(key: string): string {
  if (FIELD_LABEL_MAP[key]) return FIELD_LABEL_MAP[key];
  return key
    .replaceAll("_", " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatAuditValue(key: string, value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") return value ? "Ya" : "Tidak";
  if (typeof value === "number") {
    if (CURRENCY_FIELD_KEYS.has(key)) return formatRupiah(value);
    return value.toLocaleString("id-ID");
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "–";
    if (ENUM_VALUE_LABELS[trimmed]) return ENUM_VALUE_LABELS[trimmed];
    if (CURRENCY_FIELD_KEYS.has(key) && /^-?\d+(\.\d+)?$/.test(trimmed)) {
      return formatRupiah(Number(trimmed));
    }
    return trimmed.length > 140 ? `${trimmed.slice(0, 137)}…` : trimmed;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "Kosong (0 item)";
    const preview = value
      .slice(0, 3)
      .map((entry) => {
        if (typeof entry === "string" || typeof entry === "number") {
          return String(entry);
        }
        if (entry && typeof entry === "object") {
          const obj = entry as Record<string, unknown>;
          const label =
            obj.name ?? obj.product_name ?? obj.title ?? obj.label ?? null;
          const qty = obj.quantity ?? obj.qty ?? null;
          if (typeof label === "string") {
            return qty !== null ? `${label} (${qty})` : label;
          }
        }
        return null;
      })
      .filter((v): v is string => Boolean(v));
    if (preview.length > 0) {
      const more = value.length > 3 ? ` (+${value.length - 3} lainnya)` : "";
      return `${value.length} item: ${preview.join(", ")}${more}`;
    }
    return `${value.length} item`;
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.slides)) {
      return `${obj.slides.length} slide poster`;
    }
    const keys = Object.keys(obj);
    return keys.length > 0
      ? `Data terstruktur (${keys.length} atribut)`
      : "Kosong";
  }
  return String(value);
}

/**
 * Fallback aman bila ada entity_type atau action baru di backend pada masa depan.
 */
export function resolveAuditDisplay(
  entityType?: string | null,
  action?: string | null,
): {
  entityLabel: string;
  module: AuditModule;
  actionLabel: string;
  actionType: AuditActionType;
} {
  const normalizedEntity = (entityType ?? "").trim().toUpperCase();
  const normalizedAction = (action ?? "").trim().toUpperCase();

  const entityMeta = AUDIT_ENTITY_MAP[normalizedEntity] ?? {
    label: normalizedEntity
      ? normalizedEntity.replaceAll("_", " ").toLowerCase()
      : "Entitas sistem",
    module: "Autentikasi" as AuditModule,
  };

  const actionMeta = AUDIT_ACTION_MAP[normalizedAction] ?? {
    label: normalizedAction
      ? normalizedAction.replaceAll("_", " ").toLowerCase()
      : "Perubahan data",
    actionType: inferFallbackActionType(normalizedAction),
  };

  return {
    entityLabel: entityMeta.label,
    module: entityMeta.module,
    actionLabel: actionMeta.label,
    actionType: actionMeta.actionType,
  };
}

function inferFallbackActionType(upper: string): AuditActionType {
  if (upper.includes("VOID") || upper.includes("CANCEL")) return "VOID";
  if (upper.includes("DELETE") || upper.includes("REVOKE")) return "DELETE";
  if (upper.includes("DISPATCH")) return "DISPATCH";
  if (upper.includes("REVISE") || upper.includes("CORRECT")) return "REVISE";
  if (upper.includes("ASSIGN")) return "ASSIGN";
  if (upper.includes("MODERATION") || upper.includes("CMS")) return "VISIBILITY";
  if (upper.includes("LOGIN")) return "LOGIN";
  if (upper.includes("CREATE") || upper.includes("UPLOAD")) return "CREATE";
  if (upper.includes("UPDATE") || upper.includes("PATCH")) return "UPDATE";
  return "STATUS";
}

function pickFirstString(
  sources: Array<Record<string, unknown> | null | undefined>,
  keys: string[],
): string | null {
  for (const src of sources) {
    if (!src) continue;
    for (const key of keys) {
      const val = src[key];
      if (typeof val === "string" && val.trim().length > 0) {
        return val.trim();
      }
    }
  }
  return null;
}

/**
 * Menghasilkan label objek yang mudah dibaca Owner tanpa UUID mentah bila tersedia.
 */
export function resolveAuditEntityName(
  entityLabel: string,
  entityId: string | null | undefined,
  beforeData: Record<string, unknown> | null | undefined,
  afterData: Record<string, unknown> | null | undefined,
): string {
  const named = pickFirstString(
    [afterData, beforeData],
    [
      "name",
      "full_name",
      "title",
      "question",
      "product_name",
      "snackbox_name",
      "event_name",
      "location",
      "customer_name",
      "username",
      "public_code",
      "setting_key",
      "key",
    ],
  );
  if (named) return `${entityLabel}: ${named}`;

  const folder = pickFirstString([afterData, beforeData], ["folder"]);
  if (folder) return `${entityLabel} (${folder})`;

  if (entityId && entityId.trim().length > 0) {
    const cleanId = entityId.trim();
    const short =
      cleanId.length > 10 ? `#${cleanId.slice(0, 8)}` : `#${cleanId}`;
    return `${entityLabel} (${short})`;
  }
  return entityLabel;
}

/**
 * Membandingkan before_data vs after_data dan hanya mengambil field yang benar-benar berubah,
 * mengabaikan field teknis, serta memformat nilai agar mudah dipahami Owner (tanpa [object Object]).
 */
export function extractFriendlyAuditDiffs(
  beforeObj: Record<string, unknown> | null | undefined,
  afterObj: Record<string, unknown> | null | undefined,
): AuditDiffItem[] {
  const keys = new Set<string>([
    ...Object.keys(beforeObj ?? {}),
    ...Object.keys(afterObj ?? {}),
  ]);
  const diffs: AuditDiffItem[] = [];

  for (const key of keys) {
    if (IGNORED_TECHNICAL_FIELDS.has(key)) continue;
    const rawBefore = beforeObj?.[key];
    const rawAfter = afterObj?.[key];
    if (JSON.stringify(rawBefore ?? null) === JSON.stringify(rawAfter ?? null)) {
      continue;
    }

    const beforeStr = formatAuditValue(key, rawBefore);
    const afterStr = formatAuditValue(key, rawAfter);
    if (beforeStr === afterStr) continue;

    diffs.push({
      field: formatAuditFieldName(key),
      before: beforeStr,
      after: afterStr,
    });
    if (diffs.length >= 10) break;
  }

  return diffs;
}
