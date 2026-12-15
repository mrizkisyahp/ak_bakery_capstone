# Catatan Integrasi dari Frontend untuk Tim Backend — Adis Kirani Bakery

> **Dari:** Reza (`frontend/`)  
> **Untuk:** Tim Backend (`backend/`)  
> **Tanggal:** 15 Desember 2026 (Pembaruan #6 — Penyelarasan Ekspor Laporan Keuangan PDF & Excel dengan OpenAPI Backend)  
> **Konteks:** Seluruh poin 1–7 kini sudah selaras 100% dengan kontrak backend eksisting tanpa memerlukan endpoint tambahan.

---

## 1. Upload Gambar Cloudinary (`multipart/form-data`) — ✅ Selesai & Terintegrasi

- **Status:** Sudah disambungkan di `frontend/` (`media-upload.ts`, `ImageUploadField`, `admin/api.ts`, `superadmin/api.ts`):
  - **Poster Hero & Foto Event** diunggah sebagai WebP multipart (field `image`, `folder: "hero" | "events"`, maks. 5 MB) melalui `POST /api/v1/media/upload`.
  - **Produk & Isian Snack Box** diunggah otomatis melalui `POST /api/v1/products/{id}/images` (`is_primary: "true"`).
  - **Paket Snack Box** diunggah otomatis melalui `POST /api/v1/snackboxes/{id}/images` (`is_primary: "true"`).

---

## 2. Ringkasan Performa SPG pada Daftar Penugasan Event — ✅ Selesai & Terintegrasi

- **Status:** Frontend kini memanggil `GET /api/v1/event-assignments?include_summary=true&limit=100` dan memetakan langsung `performance_summary` (`total_revenue`, `total_items_sold`, `total_transactions`, `remaining_stock_pcs`) beserta jumlah kiriman stok tertunda per periode ke Dashboard Owner dan halaman `/superadmin/event`.

---

## 3. Reset Kata Sandi Pengguna Lain oleh Owner (`SUPERADMIN`) — ✅ Selesai & Terintegrasi

- **Status:** Tombol reset kata sandi pada `/superadmin/pengguna` kini terhubung langsung ke `POST /api/v1/users/{id}/reset-password` (mengirim tautan reset via Brevo ke `/reset-kata-sandi`), dan Audit Log kini menampilkan `actor_name`, `actor_username`, dan `actor_role` langsung dari `GET /api/v1/audit-logs`.

---

## 4. Alur Form Feedback Publik (`/feedback`), Kolom `organization`, & QR Event untuk `ADMIN` — ✅ Selesai & Terintegrasi

- **Status (`5b66fe6`):**
  - `POST /api/v1/public/feedbacks` kini menerima field terpisah `customer_name` dan `organization` (nullable, maks. 120 karakter); workaround penggabungan string di `frontend/features/feedback/api.ts` sudah dilepas dan kolom `organization` sudah terbaca di Landing Page, Admin, serta Superadmin.
  - `/api/v1/feedback-links` kini terbuka untuk role `ADMIN`; halaman `/admin/event` telah dilengkapi tombol **Buat QR / Lihat QR** untuk mencetak poster QR Feedback khusus tiap event.
  - Payload `PUT /api/v1/website-settings/hero_slides` pada Admin & Superadmin telah disesuaikan dengan skema `.unknown(false)` terbaru (`id`, `title`, `image_url`, `alt`, `sort_order`, `is_published` tanpa `updated_at`).

---

## 5. Catatan Sinkronisasi Audit Log & FAQ Sync Retry (`sync-jobs`)

- **Audit Log (`GET /api/v1/audit-logs`):** Frontend telah disesuaikan untuk membaca `data.audit_logs` (sesuai kontrak backend terbaru) serta menyediakan tombol **Muat Ulang Log**.
- **FAQ Sync Retry (`POST /api/v1/sync-jobs/{id}/retry` & `POST /api/v1/sync-jobs/process`):** Frontend telah menambahkan tombol **Sinkronkan Antrean** dan tombol **Retry** per baris FAQ berstatus `PENDING`/`FAILED` dengan mengirimkan UUID `id` sync job pada path parameter. IP klien tidak dikirim di body karena backend sudah membacanya otomatis dari `req.ip` untuk pencatatan audit.
- **Konfigurasi AI-Service RAG:** Pastikan `AI_SERVICE_BASE_URL` dan `AI_SERVICE_API_KEY` pada environment backend selalu selaras dengan `ai-service` agar fitur Chatbot RAG dan sinkronisasi FAQ berjalan penuh di server produksi.

---

## 6. Endpoint Overall Dashboard Owner (`/superadmin`) & Perluasan Prediksi Produksi — ✅ Selesai & Terintegrasi

- **Status (`60069d4`):** Seluruh endpoint berikut telah tersambung langsung melalui `frontend/features/superadmin/dashboard/api.ts` pada mode `api` (dengan mode `mock` tetap tersedia untuk pengembangan offline):
  - `GET /api/v1/reports/dashboard-overview` (termasuk validasi rentang tanggal kustom maks. `1.826` hari)
  - `GET /api/v1/reports/dashboard-overview/drilldown/finance` (`income` & `expense`)
  - `GET /api/v1/reports/dashboard-overview/drilldown/products`
  - `GET /api/v1/reports/dashboard-overview/drilldown/price-history/:productId`
  - `GET /api/v1/reports/dashboard-overview/drilldown/feedback`
  - `POST /api/v1/forecasts/demand` (lengkap dengan `summary`, `category_name`, `recent_weekly_history`, serta *graceful degradation* jika layanan AI tidak tersedia).

---

## 7. Ekspor Laporan Keuangan PDF & Excel (`.xlsx`) & Pilihan Cabang/Event — ✅ Selaras Penuh dengan Kontrak Backend

- **Status:** Tidak memerlukan endpoint baru dari backend. Generator laporan keuangan Mingguan, Bulanan, Tahunan, dan Kustom (`frontend/features/superadmin/lib/finance-export/`) sudah diselaraskan penuh dengan kontrak OpenAPI eksisting:
  - **Sumber Data:** Memakai `GET /api/v1/sales?include_items=true`, `GET /api/v1/incomes`, `GET /api/v1/expenses` (dengan filter `from_date`, `to_date` WIB & pagination otomatis), serta `GET /api/v1/consignment-branches` untuk pemilih Cabang Transmart pada pencatatan penjualan (`POST /sales` + `branch_id` / `period_id` + `OWNER_EVENT_BACKFILL`) dan pengeluaran (`POST /expenses` + `branch_id` / `period_id`).
  - **Penyelarasan Field OpenAPI (`superadmin/api.ts` & `report-builder.ts`):**
    - Membaca `created_by_username` untuk kolom *Dicatat Oleh* pada `/sales`, `/incomes`, dan `/expenses`.
    - Membaca `channel_kind` (`EVENT`, `CONSIGNMENT`, `ONLINE`, `DIRECT`) + `channel_name` pada `/sales` agar klasifikasi kanal selalu akurat.
    - Membaca `category_report_treatment` (`OPERATING_EXPENSE`, `COGS_PURCHASE`, `OWNER_DRAW_OR_PETTY_CASH`) pada `/expenses` dan `income_class` (`OTHER_REVENUE`, `CAPITAL`) pada `/incomes` sehingga angka **Estimasi Laba Usaha** di laporan PDF & Excel identik 100% dengan rumus `dashboardReport.service.js` (tidak menghitung ganda pembelian bahan baku `COGS_PURCHASE` di atas HPP produk, dan memisahkan setoran modal `CAPITAL` dari Laba Usaha).
  - **Validasi Rentang Kustom 366 Hari:** Modal ekspor membatasi rentang periode Kustom maksimal **366 hari inklusif** mengikuti batas validasi `from_date..to_date` pada `GET /api/v1/sales`.

