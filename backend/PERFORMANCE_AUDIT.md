# Audit Performa, Index & Kebijakan Timeout — Adis Kirani Bakery Backend

Dokumen ini mencatat hasil pengukuran `EXPLAIN (ANALYZE, BUFFERS)` terhadap query berat utama pada dataset sintetis representatif di database uji terisolasi (`ak_bakery_test` dengan role non-superuser, seluruh baris sintetis otomatis di-`ROLLBACK` di akhir proses), verifikasi pencegahan N+1, batas pagination, kebijakan timeout PostgreSQL, dan keputusan caching.

---

## 1. Setup Benchmark Sintetis

Skrip: [`scripts/audit-performance.js`](./scripts/audit-performance.js) (`npm run db:audit:perf`).

Volume sintetis dalam 1 transaksi `BEGIN ... ANALYZE ... ROLLBACK`:
- **Master Katalog:** `10` kategori produk, `300` produk (campuran aktif/published/satuan dan internal-only), `20` snackbox (masing-masing `3` item & `1` versi historis).
- **Kanal & Event:** `4` sales channel (`EVENT`, `CONSIGNMENT`, `ONLINE`, `DIRECT`), `3` partner + `6` cabang konsinyasi, `4` event + `12` event period across 60 hari.
- **Stok Event:** `1.200` `event_daily_stocks`, `300` `stock_deliveries`, `1.200` `stock_delivery_items`.
- **Transaksi Keuangan & Penjualan:** `2.400` `sales` (campuran `POSTED` dan ~4% `VOID`, rentang 60 hari), `4.800` `sale_items` (`3.600` produk satuan + `1.200` paket snackbox), `3.600` `sale_item_components`, `500` `incomes`, dan `1.000` `expenses`.

---

## 2. Temuan `EXPLAIN (ANALYZE, BUFFERS)` (Baseline vs Migration `045`)

| Query | Deskripsi | Baseline (`001–044`) | Pasca-Migration `045` | Catatan Planner |
|---|---|---:|---:|---|
| `Q1_financial_summary_sales` | Agregasi laporan keuangan (`sales` + CTE `sale_items` HPP, rentang 30 hari / 50% baris) | `5.656 ms` | `7.409 ms` | Rentang 50% tabel memakai `Seq Scan(sales)` + hash join; untuk filter tanggal sempit/spesifik tersedia `idx_sales_transaction_date_status`, `idx_sales_channel_transaction_date`, `idx_sales_period_transaction_date`, `idx_sales_branch_transaction_date` (migration `027`). |
| `Q2_financial_summary_expenses` | Agregasi pengeluaran per kategori & treatment (rentang 30 hari) | `0.653 ms` | `0.435 ms` | Memakai `Bitmap Index Scan(:idx_expenses_category_id)` + `Bitmap Heap Scan(expenses)`. |
| `Q3_product_sales_with_snackboxes` | Agregasi penjualan produk satuan & ekspansi komponen snackbox (`LIMIT 50`) | `6.980 ms` | `7.546 ms` | Dua CTE terpisah (`standalone_agg`, `component_agg`) mencegah fan-out perkalian baris; `Bitmap Index Scan(:idx_sale_items_snackbox_id)` aktif. |
| `Q4_event_stock_utilization_by_date` | Utilisasi stok event filter tanggal tanpa `period_id` (`LIMIT 50`) | `4.446 ms` | `8.859 ms` | Migration `045` menambah `idx_event_daily_stocks_stock_date_period (stock_date, period_id)` untuk rentang tanggal selektif saat data event bertambah besar tanpa filter `period_id`. |
| `Q5_public_catalog_products` | Katalog publik produk terpublikasi urut `name ASC, id ASC LIMIT 20` | `0.210 ms` (`Seq Scan`) | **`0.055 ms` (`Index Scan`)** | Partial index `idx_products_public_catalog_name` memangkas waktu eksekusi ~3.8x dan menghindari `Sort` penuh. |
| `Q5b_public_catalog_products_by_category` | Katalog publik filter `product_category_id`, urut `name ASC, id ASC LIMIT 20` | `0.086 ms` | `0.127 ms` | Partial index `idx_products_public_catalog_cat_name` siap dipakai planner saat jumlah produk per kategori bertumbuh melampaui ambang `Seq Scan` kecil (5 halaman heap). |
| `Q6_ds_sales_items_export` | Ekspor dataset `DS_READ` `sales-items` terpaginasi (`LIMIT 100`) | `11.465 ms` | `13.409 ms` | `Index Scan` pada `idx_sale_items_snackbox_id`; urutan deterministik dan pagination `LIMIT 100`. |
| `Q7_ds_daily_stocks_export` | Ekspor dataset `DS_READ` `daily-stocks` (`LIMIT 100`) | `1.881 ms` | `1.754 ms` | `Index Only Scan(products:products_pkey)` + `Bitmap Heap Scan(event_daily_stocks)`. |

### Migration `045_add_performance_indexes.sql`
Index baru yang ditambahkan secara terarah (beserta `-- migrate:down` bersih):
1. `idx_event_daily_stocks_stock_date_period` pada `public.event_daily_stocks (stock_date, period_id)`
2. `idx_products_public_catalog_name` (partial index `WHERE is_active = true AND is_published = true AND can_sell_individually = true`) pada `public.products (name, id)`
3. `idx_products_public_catalog_cat_name` (partial index dengan predikat yang sama) pada `public.products (product_category_id, name, id)`

---

## 3. Audit N+1 Query & Batas Pagination

- **N+1 Check:** Seluruh daftar utama menggunakan batch query `WHERE fk = ANY($1::uuid[])` atau CTE agregasi tunggal alih-alih query per baris dalam loop:
  - [`publicCatalog.service.js`](./src/services/publicCatalog.service.js): `loadPublicImagesMap` dan `loadPublicSnackboxItemsMap` mengambil gambar dan komponen untuk seluruh halaman dalam 1 batch `ANY($1::uuid[])`.
  - [`dsDataset.service.js`](./src/services/dsDataset.service.js): `getCatalogDataset` memuat komponen seluruh snackbox lewat 1 batch `ANY($1::uuid[])`; `getDailyStocksDataset` dan [`report.service.js`](./src/services/report.service.js) menggunakan CTE pra-agregasi (`delivery_agg`, `sales_agg`, `history_agg`, `standalone_agg`, `component_agg`) bebas fan-out N×M.
- **Pagination Caps:** Seluruh endpoint daftar memberlakukan validasi ketat Joi + service guard:
  - Endpoint operasional & publik (`query.util.js`, `report.validator.js`, `chat.validator.js`, `feedback.validator.js`, `catalog.validator.js`, `sale.validator.js`, `finance.validator.js`, `stock.validator.js`, `audit.validator.js`): `page` dibatasi `1..10000`, `limit` default `20` (atau `50` pada laporan/chat) dengan maksimum **`100`**.
  - Endpoint ekspor Data Science (`ds.validator.js`): `page` `1..10000`, `limit` default `100`, maksimum **`500`**.

---

## 4. Kebijakan Connection Pool, Timeout DB & Caching

- **Pool & Timeout ([`src/config/db.js`](./src/config/db.js)):**
  - `DB_POOL_MAX`: default `10` (`1..100`)
  - `DB_CONNECTION_TIMEOUT_MS`: default `10000` (`500..60000`)
  - `DB_IDLE_TIMEOUT_MS`: default `30000` (`10000` di `AK_TEST_DB_MODE=1`, `1000..300000`)
  - `DB_STATEMENT_TIMEOUT_MS`: default `15000` (`1000..120000`)
  - `DB_QUERY_TIMEOUT_MS`: default `Math.max(20000, DB_STATEMENT_TIMEOUT_MS + 5000)` (`1000..180000`, wajib `>= DB_STATEMENT_TIMEOUT_MS`)
  - `DB_IDLE_IN_TRANSACTION_TIMEOUT_MS`: default `30000` (`1000..300000`)
  - `DB_POOLER_MODE`: `auto | direct | transaction` — pada `auto`, hostname berpola `-pooler.` (Neon PgBouncer transaction pooler) otomatis tidak mengirim parameter startup `statement_timeout` / `idle_in_transaction_session_timeout` agar bebas error `08P01 unsupported startup parameter`, dan mengandalkan `query_timeout` sisi klien serta `ALTER ROLE ... SET statement_timeout = '15s'` di sisi server PostgreSQL.
- **Error Mapping ([`src/middlewares/error.middleware.js`](./src/middlewares/error.middleware.js)):**
  - PostgreSQL `57014` (`statement_timeout`) dan `Query read timeout` dipetakan aman ke HTTP **`504`** tanpa membocorkan SQL/stack.
  - PostgreSQL `55P03` (`lock_timeout`) dan `pg-pool` `connectionTimeoutMillis` dipetakan aman ke HTTP **`503`**.
- **Keputusan Caching:**
  - Endpoint keuangan, laporan, stok event, dan ekspor `DS_READ` **sengaja tidak di-cache** (seluruh pembacaan konsisten memakai `REPEATABLE READ READ ONLY` snapshot DB dan header `Cache-Control: no-store` untuk data terlindungi) agar perubahan penjualan/VOID/koreksi stok langsung terlihat akurat tanpa risiko stale financial read.
  - Katalog publik (`/api/v1/public/catalog/*`) dilayani cepat (< `1 ms` pada query benchmark) memakai partial index `045`.
