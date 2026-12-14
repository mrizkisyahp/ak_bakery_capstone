# Backend API — Adis Kirani Bakery (AK Bakery)

RESTful API backend untuk sistem digital **Adis Kirani Bakery**, meliputi manajemen katalog publik & internal, operasional bazar/event dan konsinyasi, pencatatan transaksi POS & keuangan, laporan keuangan snapshot, sinkronisasi FAQ ke AI Chatbot (RAG), modul ulasan QR & CMS website, serta ekspor kurasi dataset Data Science dan proxy forecasting.

---

## Tech Stack

- **Runtime & Framework:** Node.js (v20+ / disarankan v24 LTS), Express 5 (CommonJS)
- **Database:** PostgreSQL (`pg` + driver pooler-aware untuk serverless/Neon, migrasi SQL deterministik dengan validasi AST `pgsql-parser`)
- **Validasi & Keamanan:** Joi schema validation, Argon2id (`argon2`), Helmet (CSP/HSTS/`noSniff`), `cors`, Origin/CSRF guard, `Idempotency-Key`, optimistic locking (`version`), serta rate limiter terdistribusi (`ioredis` / Upstash Redis REST)
- **Integrasi & Media:** Multer (`multipart/form-data` magic-byte check), Cloudinary HTTP API / memory storage, Brevo HTTP API (email reset password), JSON structured logger (`X-Request-Id` & `operation_id`)
- **Testing & Kontrak:** `node:test`, `node:assert/strict`, OpenAPI 3.0.3 ([`openapi.json`](openapi.json) — 124 path / 170 operasi; Swagger UI non-production di `/api/v1/docs`)

---

## Fitur Utama

- **Autentikasi & RBAC 3 Role (`SUPERADMIN`, `ADMIN`, `SPG`):**
  - Cookie sesi `HttpOnly` (`ak_session` di lokal, `__Host-ak_session` di production), pembatasan percobaan login/ganti/reset password, proteksi akun nonaktif, serta gerbang `must_change_password`.
  - Pemisahan izin ketat: `SUPERADMIN` akses penuh, `ADMIN` khusus CMS non-harga & moderasi ulasan, `SPG` dibatasi ke penugasan event aktif & POS hari berjalan tanpa melihat HPP/margin.
- **Katalog, Histori Harga, Snackbox & Media:**
  - Kategori produk, master produk (`id` UUID + `product_code` opsional unik *case-insensitive*, contoh `P001`–`P066`), trigger DB otomatis untuk histori harga jual & HPP (`EXACT` dan batas hari `DATE_ONLY` WIB), snackbox *versioned*, galeri gambar, dan endpoint katalog publik bebas HPP (arahan WhatsApp).
- **Kanal, Konsinyasi, Event & Stok Harian:**
  - Kanal penjualan (`EVENT`, `CONSIGNMENT`, `ONLINE`, `DIRECT`), mitra & cabang konsinyasi (`branch_code`), periode event + penugasan SPG non-overlap (GiST exclusion constraint), pengiriman stok multi-item, konfirmasi/selisih penerimaan, serta koreksi stok atomik.
- **POS, Penjualan Manual, Keuangan & Laporan:**
  - Pencatatan penjualan POS & owner manual/backfill (`Idempotency-Key`), koreksi item & `VOID` atomik mengembalikan stok, pemasukan modal/lainnya, pengeluaran terkategori, serta laporan snapshot `REPEATABLE READ`.
- **AI Chatbot Gateway, Feedback QR & CMS:**
  - Pengelolaan FAQ dengan outbox `sync_jobs` (*try-now* + *cron retry*) ke AI Service RAG, gateway chat publik berkookie anonim terpisah, QR feedback link & moderasi ulasan, serta pengaturan website CMS (`website_settings`).
- **Data Science & Forecasting:**
  - Kredensial layanan ber-scope `DS_READ` terpisah dari sesi browser, 4 endpoint ekspor dataset kurasi bebas PII (`/api/v1/ds/*`), dan proxy permintaan prediksi ke layanan forecasting.

---

## Prasyarat & Instalasi Lokal

- **Node.js** `>= 20` (pengembangan terverifikasi pada Node `v24.18.0`)
- **PostgreSQL** `>= 17` (lokal maupun Neon)
- **Redis** *(opsional untuk development lokal; dapat memakai `RATE_LIMIT_STORE=memory` bila Redis lokal tidak dijalankan)*

```powershell
cd backend
npm install
Copy-Item .env.example .env
```

---

## Konfigurasi Environment

Template variabel tersedia di tiga file berikut:
- [`.env.example`](.env.example) — template lengkap untuk development lokal.
- [`.env.test.example`](.env.test.example) — template khusus database terisolasi untuk integration test.
- [`.env.production.example`](.env.production.example) — template strict untuk staging/production.

Variabel utama yang perlu disiapkan pada `.env`:

| Kelompok | Variabel Kunci | Keterangan |
|---|---|---|
| **Server** | `APP_ENV`, `NODE_ENV`, `APP_PORT`, `APP_DEBUG`, `CORS_ORIGIN` | Di lokal `APP_ENV=dev`, `APP_PORT=5000`, `CORS_ORIGIN=http://localhost:3000`. |
| **PostgreSQL** | `DATABASE_URL` atau `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, `DB_SSL` | Mendukung URI `DATABASE_URL` atau parameter terpisah (`DB_*`) serta mode pooler `DB_POOLER_MODE=auto`. |
| **Rate Limiter** | `RATE_LIMIT_STORE`, `REDIS_HOST`, `REDIS_PORT`, `UPSTASH_REDIS_REST_*` | Mode `auto` memakai Redis jika tersedia lalu fallback ke memory; production wajib `upstash_rest` atau `redis`. |
| **Email & Media** | `MAIL_PROVIDER`, `BREVO_API_KEY`, `MEDIA_PROVIDER`, `CLOUDINARY_*` | Lokal dapat memakai `MAIL_PROVIDER=console`/`outbox` dan `MEDIA_PROVIDER=memory`; production wajib `brevo` & `cloudinary`. |
| **Auth & Proxy** | `TRUST_PROXY`, `PROXY_SHARED_SECRET`, `SESSION_COOKIE_NAME`, `COOKIE_SECURE`, `COOKIE_SAME_SITE` | Untuk proxy Vercel → Render (`TRUST_PROXY=2`), isi `PROXY_SHARED_SECRET` minimal 32 karakter. |
| **AI & DS** | `AI_SERVICE_BASE_URL`, `AI_SERVICE_API_KEY`, `SYNC_JOB_CRON_SECRET`, `DS_SERVICE_BASE_URL`, `DS_SERVICE_API_KEY` | Endpoint upstream AI Chatbot & Forecast beserta secret cron (`>= 32` char). |

> Jangan pernah melakukan commit terhadap file `.env` atau kredensial asli ke Git.

---

## Migrasi, Seed & Menjalankan Server

Pastikan PostgreSQL sudah menyala dan target database di `backend/.env` sudah dibuat, lalu jalankan di folder `backend/`:

```powershell
# 1. Cek status migrasi (001 - 048)
npm run db:status

# 2. Terapkan seluruh migrasi schema & index
npm run db:migrate

# 3. (Khusus dev lokal) Seed akun owner awal & kategori pengeluaran default
npm run db:seed

# 4. Jalankan server development (nodemon)
npm run dev
```

Untuk mode production/start biasa:

```powershell
npm start
```

Verifikasi kesehatan server lokal:
- `GET http://localhost:5000/` — informasi dasar service
- `GET http://localhost:5000/api/v1/health/live` — liveness probe tanpa I/O database
- `GET http://localhost:5000/api/v1/health/ready` — readiness probe PostgreSQL & rate limit store

---

## Kontrak API & Integrasi Frontend

Kontrak REST API resmi terdokumentasi di [`openapi.json`](openapi.json) (**OpenAPI 3.0.3**, **124 path** / **170 operasi**). Di environment non-production (`dev`/`local`), dokumentasi interaktif Swagger UI juga tersedia langsung di `http://localhost:5000/api/v1/docs` (dan spec mentah di `/api/v1/openapi.json`; otomatis `404` di production).

### Cara Membaca Kontrak API
- **Swagger Editor:** buka `https://editor.swagger.io`, pilih **File → Import file**, lalu pilih `backend/openapi.json`.
- **VS Code Extension:** pasang *Swagger Viewer* atau *OpenAPI Editor*, buka `backend/openapi.json`, lalu jalankan preview Swagger.
- **Postman:** klik **Import** dan pilih `backend/openapi.json` untuk menghasilkan daftar seluruh endpoint.

### Konvensi Integrasi
1. **Envelope Respons:** Sukses menggunakan `{ "status": "success", "message": string, "data": object | null }`; error (`4xx` `fail` / `5xx` `error`) menggunakan `{ "status": "fail" | "error", "message": string }` tanpa field `data`.
2. **Cookie Same-Origin & CSRF Guard:**
   - Autentikasi staf menggunakan cookie `HttpOnly` (bukan `localStorage` Bearer token). Di Frontend (`axios` / `fetch`), wajib sertakan `withCredentials: true` / `credentials: 'include'`.
   - Seluruh request mutasi (`POST`, `PUT`, `PATCH`, `DELETE`) dari browser wajib membawa header `Origin` yang cocok dengan `CORS_ORIGIN`.
3. **Presisi Nominal & Zona Waktu:** Nominal uang menggunakan string desimal 2 digit (`"15000.00"`), sedangkan tanggal kalender transaksi (`transaction_date`, `stock_date`, filter `from_date`/`to_date`) mengacu pada **WIB (`Asia/Jakarta`, UTC+7)**.
4. **Ringkasan Grup Endpoint (`/api/v1/...`):**
   - `auth/*`, `users/*`, `audit-logs`, `idempotency`
   - `product-categories`, `products`, `snackboxes`, `public/catalog/*`
   - `sales-channels`, `consignment-partners`, `consignment-branches`, `events`, `event-periods`, `event-assignments`, `spg/*`, `event-daily-stocks`, `stock-deliveries`
   - `sales/*`, `income-categories`, `incomes`, `expense-categories`, `expenses`, `reports/*`
   - `faqs`, `public/chat`, `chat-sessions`, `feedback-links`, `feedbacks`, `public/feedback*`, `website-settings`, `public/website-settings`
   - `service-credentials`, `ds/*`, `forecasts/demand`, `internal/*`

---

## Daftar Perintah (`npm scripts`)

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Menjalankan server development dengan `nodemon`. |
| `npm start` | Menjalankan server produksi (`node src/server.js`). |
| `npm run db:status` | Menampilkan status migrasi database aplikasi (`.env`). |
| `npm run db:migrate` | Menerapkan migrasi SQL pending ke database aplikasi. |
| `npm run db:rollback` | Menggulung balik 1 migrasi terakhir pada database aplikasi. |
| `npm run db:seed` | Menjalankan seed awal pada environment non-production. |
| `npm run db:migrate:seed` | Menjalankan `db:migrate` dilanjutkan `db:seed`. |
| `npm test` | Menjalankan seluruh unit test (`tests/unit/**/*.test.js`). |
| `npm run test:integration` | Menjalankan suite integration & concurrency test pada DB uji terisolasi. |
| `npm run db:migrate:test` | Menerapkan migrasi pada database uji (`TEST_DATABASE_URL`). |
| `npm run db:status:test` | Mengecek status migrasi pada database uji. |
| `npm run db:rollback:test` | Menggulung balik 1 migrasi terakhir pada database uji. |
| `npm run db:audit:perf` | Menjalankan audit `EXPLAIN (ANALYZE, BUFFERS)` query kritikal pada DB uji (di-rollback otomatis). |
| `npm run openapi:generate` | Membangun ulang [`openapi.json`](openapi.json) dari definisi modular di `src/openapi/`. |
| `npm run security:scan` | Memindai file terlacak Git untuk mencegah kebocoran rahasia/kredensial. |
| `npm run db:backup` | Membuat dump terverifikasi SHA-256 melalui koneksi PostgreSQL direct. |
| `npm run db:restore-drill` | Menguji backup & restore penuh beserta verifikasi tabel, migrasi, index, dan trigger. |
| `npm run db:import:ds` | Mengimpor 9 CSV dataset relasional ke PostgreSQL secara idempoten (mendukung `--dry-run`). |

---

## Pengujian

- **Unit Test:**
  ```powershell
  npm test
  ```
- **Integration & Concurrency Test:**
  Salin [`.env.test.example`](.env.test.example) menjadi file konfigurasi uji lokal terisolasi (diabaikan Git), isi `TEST_DATABASE_URL` yang mengarah ke database & role uji **non-superuser** khusus, terapkan migrasi, lalu jalankan suite integrasi:
  ```powershell
  npm run db:migrate:test
  npm run test:integration
  npm run db:audit:perf
  ```

---

## Struktur Direktori

```text
backend/
├── migrations/              # 48 file migrasi SQL terurut (dengan bagian -- migrate:down)
├── scripts/                 # Utilitas migrasi, seed, generator OpenAPI, security scan, backup & restore drill
├── src/
│   ├── config/              # Loader & validator konfigurasi runtime, DB, auth, mail, Redis, AI, DS
│   ├── middlewares/         # Auth, origin/CSRF, rate limit, proxy guard, upload, validasi, logger, error handler
│   ├── openapi/             # Sumber definisi modular OpenAPI 3.0.3
│   ├── routes/              # Definisi HTTP router (/api/v1/...)
│   ├── services/            # Aturan bisnis, transaksi atomik, integrasi upstream & ekspor DS
│   ├── utils/               # Helper response, AppError, HTTP client, BigInt money, WIB date, logger
│   ├── validators/          # Schema validasi Joi per domain
│   ├── app.js               # Perakitan Express app
│   └── server.js            # Entry point HTTP server & graceful shutdown
├── tests/
│   ├── helpers/             # Harness isolasi database uji
│   ├── integration/         # Suite integrasi PostgreSQL & HTTP (termasuk uji race concurrency)
│   └── unit/                # Unit test validator, service, middleware, util, & paritas OpenAPI
├── .env.example             # Template env development
├── .env.production.example  # Template env production
├── .env.test.example        # Template env database uji terisolasi
├── openapi.json             # Spesifikasi OpenAPI 3.0.3 hasil generate
├── package.json
├── README.md
└── render.yaml              # Blueprint konfigurasi deployment Render
```
