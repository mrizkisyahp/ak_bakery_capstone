# Backend API — Sistem Digital Adis Kirani Bakery (AK Bakery)

> **Proyek:** Capstone Project — Sistem Digital Adis Kirani Bakery (`ak_bakery_capstone`)  
> **Program:** ASAH 2026 (Dicoding Indonesia × GoTo)  
> **Track:** Full-Stack Web Developer (`backend/`)  
> **Cakupan:** RESTful API Express 5 (CommonJS), Skema Relasional PostgreSQL 17 (**49 migrasi / 41 tabel**), RBAC 3 Role (`SUPERADMIN`, `ADMIN`, `SPG`), POS & Keuangan Atomik, Dashboard Analitik Owner, Gateway AI Chatbot (RAG) & Demand Forecasting (`forecast_snapshots`), serta Ekspor Dataset Data Science bebas PII.  
> **Live Production API (Vercel `sin1` Singapore):** `https://ak-bakery-backend.vercel.app`  
> **Public Health Check:** `https://ak-bakery-backend.vercel.app/api/v1/health/live`

---

## Daftar Isi

1. [Arsitektur Singkat](#1-arsitektur-singkat)
2. [Tech Stack & Integrasi Eksternal](#2-tech-stack--integrasi-eksternal)
3. [Fitur Utama](#3-fitur-utama)
4. [Prasyarat & Instalasi Lokal](#4-prasyarat--instalasi-lokal)
5. [Konfigurasi Environment](#5-konfigurasi-environment)
6. [Migrasi, Seed, Impor Dataset DS, & Menjalankan Server](#6-migrasi-seed-impor-dataset-ds--menjalankan-server)
7. [Kontrak API, Contoh Request/Response, & Integrasi Frontend](#7-kontrak-api-contoh-requestresponse--integrasi-frontend)
8. [Deployment & Akses Layanan Online](#8-deployment--akses-layanan-online)
9. [Pengujian & Jaminan Kualitas](#9-pengujian--jaminan-kualitas)
10. [Daftar Perintah (`npm scripts`)](#10-daftar-perintah-npm-scripts)
11. [Struktur Direktori](#11-struktur-direktori)

---

## 1. Arsitektur Singkat

```text
Next.js Frontend (Vercel)          Tim Data Science / Streamlit
        │ Cookie __Host-ak_session         │ Header X-API-Key / Bearer ak_ds_*
        ▼                                  ▼
Express 5 Backend API (Vercel sin1 Singapore / Node 24)
 ├── /api/v1/health/{live,ready}   → Liveness (0 I/O) & Readiness (PG + Redis)
 ├── /api/v1/auth/* & /users/*     → Argon2id, Cookie HttpOnly, RBAC 3 Role
 ├── /api/v1/public/*              → Katalog publik (bebas HPP), FAQ, Event, Feedback, Chat
 ├── /api/v1/{products,snackboxes,events,event-daily-stocks,stock-deliveries}/*
 ├── /api/v1/{sales,incomes,expenses,reports/dashboard-overview*,audit-logs}/*
 ├── /api/v1/{faqs,sync-jobs,internal/sync-jobs/process}
 └── /api/v1/{service-credentials,ds/*,forecasts/demand}
        │
        ├──► Neon PostgreSQL 17 (-pooler, Singapore)  : 41 tabel, transaksi atomik, forecast_snapshots
        ├──► Upstash Redis REST (Singapore)           : Rate limiter terdistribusi + IPv6 /64
        ├──► Cloudinary HTTP API                      : Media produk/snackbox/event/hero (auto-WebP)
        ├──► Brevo Transactional Email API            : Pengiriman tautan reset password
        └──► FastAPI AI/DS Service (HF Spaces)        : Chatbot RAG (Qdrant), FAQ Sync, & Forecast ML
```

---

## 2. Tech Stack & Integrasi Eksternal

| Komponen | Teknologi / Layanan | Keterangan Penggunaan |
|---|---|---|
| **Runtime & Framework** | Node.js `>= 20` (terverifikasi `v24.18.0`), Express `5.3.0` (CommonJS) | Server HTTP (`src/server.js`) sekaligus serverless entrypoint (`api/index.js`). |
| **Database** | PostgreSQL 17 (`pg`, Neon `-pooler` auto-detect) | 49 migrasi SQL deterministik (validasi AST `pgsql-parser`), constraint FK/CHECK/GiST, dan transaksi `REPEATABLE READ`. |
| **Autentikasi & Keamanan** | `argon2` (Argon2id), `helmet`, `cors`, `joi` | Cookie `HttpOnly` (`__Host-ak_session` & `__Host-ak_chat_session`), `Origin`/CSRF guard, `Idempotency-Key`, optimistic locking (`version`). |
| **Rate Limiting** | Upstash Redis REST / `ioredis` (`fallback_memory`) | Skrip Lua atomik 1-command per pengecekan dengan normalisasi IPv6 `/64` dan `TRUST_PROXY`. |
| **Media & Email** | `multer` (magic-byte check), Cloudinary API, Brevo API | Validasi MIME + magic bytes maks 5 MB, konversi otomatis ke `.webp` di Cloudinary (`format=webp`), dan email reset password via Brevo. |
| **AI & Data Science** | FastAPI (`ai-service` di Hugging Face Spaces) | Proxy Chatbot RAG, outbox `sync_jobs` FAQ ke Qdrant, ekspor 4 dataset kurasi `/api/v1/ds/*`, dan proxy forecast dengan cache/fallback `forecast_snapshots`. |
| **Kontrak & Pengujian** | OpenAPI 3.0.3 (`openapi.json`), `node:test`, `node:assert/strict` | **124 path / 170 operasi**, Swagger UI non-production di `/api/v1/docs`, **352** unit test & **161** integration test. |

---

## 3. Fitur Utama

- **Autentikasi & RBAC 3 Role (`SUPERADMIN`, `ADMIN`, `SPG`):**
  - Cookie sesi `HttpOnly` (`ak_session` di lokal, `__Host-ak_session` di production), pembatasan percobaan login/ganti/reset password, proteksi akun nonaktif, gerbang `must_change_password`, serta perlindungan agar minimal satu `SUPERADMIN` selalu aktif.
  - Pemisahan izin ketat: `SUPERADMIN` akses penuh, `ADMIN` khusus CMS non-harga & moderasi ulasan, `SPG` dibatasi ke penugasan event aktif & POS hari berjalan tanpa melihat HPP/margin.
- **Katalog, Histori Harga, Snackbox, & Media Auto-WebP:**
  - Kategori produk, master produk (`id` UUID + `product_code` unik *case-insensitive*, mis. `P001`–`P066`), trigger DB otomatis untuk histori harga jual & HPP (`EXACT` dan batas hari `DATE_ONLY` WIB), snackbox *versioned*, galeri gambar terkonversi otomatis ke `.webp` di Cloudinary, dan endpoint katalog publik bebas HPP (arahan WhatsApp).
- **Kanal, Konsinyasi, Event, & Stok Harian:**
  - Kanal penjualan (`EVENT`, `CONSIGNMENT`, `ONLINE`, `DIRECT`), mitra & cabang konsinyasi (`branch_code`), periode event + penugasan SPG non-overlap (GiST exclusion constraint), pengiriman stok multi-item, konfirmasi/selisih penerimaan, serta koreksi stok atomik.
- **POS, Penjualan Manual, Keuangan, & Overall Dashboard Owner:**
  - Pencatatan penjualan POS & owner manual/backfill (`Idempotency-Key`), koreksi item & `VOID` atomik mengembalikan stok, pemasukan modal/lainnya, pengeluaran terkategori (`report_treatment`), laporan snapshot `REPEATABLE READ`, serta 5 endpoint **Dashboard Overview & Drilldown** (`/api/v1/reports/dashboard-overview*`) yang selaras metrik Data Science.
- **AI Chatbot Gateway, FAQ Outbox Sync, Feedback QR, & CMS:**
  - Pengelolaan FAQ dengan outbox `sync_jobs` (*try-now* + *cron retry*) ke AI Service Qdrant, gateway chat publik berkookie anonim terpisah (retensi 30 hari), QR feedback link & moderasi ulasan, serta pengaturan website CMS (`website_settings`).
- **Data Science & Demand Forecasting (`forecast_snapshots`):**
  - Kredensial layanan ber-scope `DS_READ` (`ak_ds_*`, SHA-256 hash) terpisah dari sesi browser, 4 endpoint ekspor dataset kurasi bebas PII (`/api/v1/ds/*`), serta proxy prediksi mingguan `W-TUE` bebas *target leakage* (`lag_2`, `lag_3`, `rolling_mean_4`) dilengkapi cache deterministik SHA-256, *single-flight deduplication*, riwayat 20 snapshot per scope, dan fallback otomatis (`stale: true`) saat upstream tidur.

---

## 4. Prasyarat & Instalasi Lokal

- **Node.js** `>= 20` (terverifikasi pada Node `v24.18.0`)
- **PostgreSQL** `>= 17` (lokal maupun Neon)
- **Redis** *(opsional di lokal; dapat memakai `RATE_LIMIT_STORE=memory` bila Redis lokal tidak dijalankan)*

### Menggunakan PowerShell (Windows)
```powershell
cd backend
npm install
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

### Menggunakan Git Bash / Linux / macOS
```bash
cd backend
npm install
cp -n .env.example .env
```

---

## 5. Konfigurasi Environment

Template variabel tersedia pada tiga file berikut (jangan pernah melakukan commit terhadap `.env` atau kredensial asli):
- [`.env.example`](.env.example) — template lengkap untuk development lokal.
- [`.env.test.example`](.env.test.example) — template database terisolasi untuk integration test.
- [`.env.production.example`](.env.production.example) — template strict untuk staging/production.

| Kelompok | Variabel Kunci | Keterangan |
|---|---|---|
| **Server** | `APP_ENV`, `NODE_ENV`, `APP_PORT`, `APP_DEBUG`, `CORS_ORIGIN`, `FRONTEND_BASE_URL` | Di lokal `APP_ENV=dev`, `APP_PORT=5000`, `CORS_ORIGIN=http://localhost:3000`. Production wajib `https://`. |
| **PostgreSQL** | `DATABASE_URL` atau `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, `DB_SSL`, `DB_POOL_MAX`, `DB_CONNECTION_TIMEOUT_MS` | Mendukung URI `DATABASE_URL` maupun parameter `DB_*`; host `-pooler.` (Neon) otomatis masuk `DB_POOLER_MODE=transaction`. |
| **Rate Limiter** | `RATE_LIMIT_STORE`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `RATE_LIMIT_FAILURE_MODE` | Lokal bisa `memory`/`auto`; production wajib `upstash_rest` atau `redis` (disarankan `fallback_memory`). |
| **Email & Media** | `MAIL_PROVIDER`, `BREVO_API_KEY`, `MAIL_FROM_ADDRESS`, `MEDIA_PROVIDER`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Lokal dapat memakai `MAIL_PROVIDER=console` & `MEDIA_PROVIDER=memory`; production wajib `brevo` & `cloudinary`. |
| **Auth & Cookie** | `TRUST_PROXY`, `COOKIE_SECURE`, `COOKIE_SAME_SITE`, `SESSION_COOKIE_NAME`, `CHAT_COOKIE_NAME` | Cross-site Vercel ↔ Backend memakai `TRUST_PROXY=1`, `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=none`, prefix `__Host-`. |
| **AI & DS** | `AI_SERVICE_BASE_URL`, `AI_SERVICE_API_KEY`, `DS_SERVICE_BASE_URL`, `DS_SERVICE_API_KEY`, `SYNC_JOB_CRON_SECRET` | Base URL upstream AI/DS (tanpa `/api/v1/...`), API key (`X-API-Key`), dan secret cron minimal 32 karakter. |

---

## 6. Migrasi, Seed, Impor Dataset DS, & Menjalankan Server

Pastikan PostgreSQL menyala dan target database di `backend/.env` sudah dibuat, lalu jalankan di folder `backend/`:

```powershell
# 1. Cek status migrasi (001 - 049)
npm run db:status

# 2. Terapkan seluruh 49 migrasi schema, index, & trigger
npm run db:migrate

# 3. (Khusus dev lokal) Seed akun SUPERADMIN awal & kategori pengeluaran default
npm run db:seed

# 4. (Opsional) Impor 11/11 CSV relasional Data Science secara idempoten
npm run db:import:ds -- --dry-run
npm run db:import:ds

# 5. Jalankan server development (nodemon)
npm run dev
```

Untuk mode production/start biasa:
```powershell
npm start
```

Verifikasi kesehatan server lokal:
- `GET http://localhost:5000/` — informasi dasar service
- `GET http://localhost:5000/api/v1/health/live` — liveness probe tanpa I/O database/Redis
- `GET http://localhost:5000/api/v1/health/ready` — readiness probe PostgreSQL & rate limit store

---

## 7. Kontrak API, Contoh Request/Response, & Integrasi Frontend

Kontrak REST API resmi terdokumentasi di [`openapi.json`](openapi.json) (**OpenAPI 3.0.3**, **124 path** / **170 operasi**). Pada environment non-production (`dev`/`local`), Swagger UI interaktif tersedia di `http://localhost:5000/api/v1/docs` dan spec mentah di `/api/v1/openapi.json` *(keduanya otomatis mengembalikan `404` di production)*.

### Cara Membaca Kontrak API
- **Swagger Editor:** buka `https://editor.swagger.io` → **File → Import file** → pilih `backend/openapi.json`.
- **VS Code / Postman:** impor langsung `backend/openapi.json` untuk koleksi endpoint lengkap.

### Ringkasan Grup Endpoint (`/api/v1/...`)

| Grup | Contoh Endpoint | Autentikasi |
|---|---|---|
| **Health & Publik** | `GET /health/live`, `GET /health/ready`, `GET /public/catalog/*`, `GET /public/events`, `GET /public/faqs`, `GET /public/website-settings` | Publik (Rate-limited) |
| **Auth & Users** | `POST /auth/login`, `GET /auth/me`, `POST /auth/logout`, `POST /auth/forgot-password`, `GET/POST/PATCH /users` | Cookie `__Host-ak_session` |
| **Katalog & Media** | `GET/POST/PATCH /products`, `/product-categories`, `/snackboxes`, `POST /products/{id}/images` | Cookie (`SUPERADMIN` / `ADMIN`) |
| **Operasional & POS** | `/events`, `/event-periods`, `/event-assignments`, `/event-daily-stocks`, `/stock-deliveries`, `POST /sales/pos`, `POST /sales/manual` | Cookie (RBAC per role) |
| **Keuangan & Laporan** | `/incomes`, `/expenses`, `GET /reports/dashboard-overview`, `GET /reports/dashboard-overview/drilldown/*`, `GET /audit-logs` | Cookie (`SUPERADMIN`) |
| **FAQ, Chatbot, & CMS** | `/faqs`, `/sync-jobs`, `POST /internal/sync-jobs/process`, `POST/GET /public/chat/messages`, `/feedback-links`, `/website-settings` | Cookie / `X-Cron-Secret` / `__Host-ak_chat_session` |
| **Data Science & Forecast** | `/service-credentials`, `GET /ds/{sales-items,daily-stocks,expenses,catalog}`, `POST /forecasts/demand` | Cookie (`SUPERADMIN`) / Token `DS_READ` |

### Contoh Request & Response

#### `GET /api/v1/health/ready`
```json
{
  "status": "success",
  "message": "Backend siap melayani request.",
  "data": {
    "service": "ak_bakery_backend",
    "status": "ready",
    "checks": {
      "database": { "status": "ok", "latency_ms": 66 },
      "rate_limit_store": { "status": "ok", "store": "upstash_rest", "latency_ms": 85 }
    }
  }
}
```

#### `POST /api/v1/forecasts/demand` *(Contoh Sintetis)*
```json
// Request (Cookie __Host-ak_session, SUPERADMIN)
{}

// Response (200 OK)
{
  "status": "success",
  "message": "Prediksi permintaan berhasil diambil.",
  "data": {
    "model_name": "Adaptive50+Ridge(a=50.0) log1p",
    "model_version": "1.1.0",
    "cache_hit": true,
    "stale": false,
    "summary": {
      "total_products": 66,
      "eligible_count": 12,
      "fallback_count": 41,
      "unsupported_count": 13
    },
    "predictions": [
      {
        "product_code": "P015",
        "product_name": "Choco Sweet Bread",
        "eligible": true,
        "prediction_mode": "ml_adaptive_ridge_fs02",
        "predicted_weekly_qty_w4": 12.91,
        "lower_bound_p10": 5.4,
        "upper_bound_p90": 19.35
      }
    ]
  }
}
```

#### Format Error Terstandar (`4xx` `fail` / `5xx` `error`)
```json
{
  "status": "fail",
  "message": "Validasi input gagal."
}
```

### Konvensi Integrasi Frontend
1. **Cookie & CSRF Guard:** Autentikasi memakai cookie `HttpOnly` (bukan `localStorage`). Frontend wajib mengirim `withCredentials: true` (`credentials: 'include'`) dan header `Origin` yang cocok dengan `CORS_ORIGIN` pada seluruh request mutasi.
2. **Presisi Nominal & Zona Waktu:** Nominal uang dikirim sebagai string desimal 2 digit (`"15000.00"`), sedangkan tanggal kalender transaksi (`transaction_date`, `stock_date`, filter `from_date`/`to_date`) mengacu pada **WIB (`Asia/Jakarta`, UTC+7)**.

---

## 8. Deployment & Akses Layanan Online

Backend mendukung deployment pada **Vercel Serverless (Express)** maupun server persistent (**Render / Railway / VPS**):

- **Production Utama (Vercel — Region `sin1` Singapore):**
  - Entrypoint: [`api/index.js`](api/index.js) + konfigurasi [`vercel.json`](vercel.json) (`regions: ["sin1"]`, `maxDuration: 60`, rewrite `/(.*) → /api/index.js`).
  - **Base URL:** `https://ak-bakery-backend.vercel.app`
  - **Health Check:** `https://ak-bakery-backend.vercel.app/api/v1/health/live` (DB-free & Redis-free)
  - **Frontend Terhubung (Vercel):** `https://akbakerycapstone.vercel.app/`
  - **AI/DS Service Terhubung (Hugging Face Spaces):** `https://rizsd21-ak-bakery-ai-service.hf.space`
  - **Swagger Docs:** Dinonaktifkan otomatis (`404`) pada `NODE_ENV=production`.
- **Blueprint Alternatif (Persistent Server):**
  - [`render.yaml`](render.yaml) (Region `singapore`, `healthCheckPath: /api/v1/health/live`, `npm start` melalui `src/server.js`).

```bash
# Contoh verifikasi cepat layanan online
curl https://ak-bakery-backend.vercel.app/api/v1/health/live
curl https://ak-bakery-backend.vercel.app/api/v1/public/catalog/categories
```

---

## 9. Pengujian & Jaminan Kualitas

Suite pengujian ditulis menggunakan modul bawaan Node.js (`node:test` + `node:assert/strict`) tanpa ketergantungan framework eksternal:

```powershell
# 1. Unit test (352 test / 95 suite — berjalan tanpa koneksi DB)
npm test

# 2. Integration & concurrency test pada DB uji PostgreSQL 17 terisolasi (161 test / 27 suite)
npm run db:migrate:test
npm run test:integration

# 3. Audit performa query EXPLAIN (ANALYZE, BUFFERS) & secret hygiene scan
npm run db:audit:perf
npm run security:scan
```

- **Unit Test (`tests/unit/`, 352 test):** Validator Joi, layanan domain, middleware auth/RBAC/origin/rate-limit, utilitas BigInt money & tanggal WIB, Cloudinary auto-WebP, canonical hash & fallback `forecast_snapshots`, serta paritas dua arah `openapi.json` vs Express routes.
- **Integration Test (`tests/integration/`, 161 test):** Alur HTTP + PostgreSQL 17 nyata termasuk *race condition* stok & POS, `Idempotency-Key` replay, `VOID` atomik, degradasi upstream (Neon/Upstash/Brevo/HF Space), serta isolasi kredensial `DS_READ`.
- **CI/CD (GitHub Actions):** Menjalankan unit test, integration test PG17, `security:scan`, `npm audit`, serta backup & restore drill otomatis pada setiap push/PR ke `main`.

---

## 10. Daftar Perintah (`npm scripts`)

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Menjalankan server development dengan `nodemon`. |
| `npm start` | Menjalankan server produksi (`node src/server.js`). |
| `npm run db:status` | Menampilkan status migrasi database aplikasi (`.env`). |
| `npm run db:migrate` | Menerapkan migrasi SQL pending (`001`–`049`) ke database aplikasi. |
| `npm run db:rollback` | Menggulung balik 1 migrasi terakhir pada database aplikasi. |
| `npm run db:seed` | Menjalankan seed awal (khusus environment dev lokal). |
| `npm run db:migrate:seed` | Menjalankan `db:migrate` dilanjutkan `db:seed`. |
| `npm run db:import:ds` | Mengimpor **11/11 CSV** dataset relasional DS ke PostgreSQL secara idempoten (mendukung `--dry-run` & `--confirm-production`). |
| `npm test` | Menjalankan seluruh unit test (`tests/unit/**/*.test.js`). |
| `npm run test:integration` | Menjalankan suite integration & concurrency test pada DB uji terisolasi. |
| `npm run db:migrate:test` | Menerapkan migrasi pada database uji (`TEST_DATABASE_URL`). |
| `npm run db:status:test` | Mengecek status migrasi pada database uji. |
| `npm run db:rollback:test` | Menggulung balik 1 migrasi terakhir pada database uji. |
| `npm run db:audit:perf` | Menjalankan audit `EXPLAIN (ANALYZE, BUFFERS)` query kritikal pada DB uji (di-rollback otomatis). |
| `npm run openapi:generate` | Membangun ulang [`openapi.json`](openapi.json) dari definisi modular di `src/openapi/`. |
| `npm run security:scan` | Memindai file terlacak Git untuk mencegah kebocoran rahasia/kredensial. |
| `npm run db:backup` | Membuat dump PostgreSQL terverifikasi SHA-256 melalui koneksi direct. |
| `npm run db:restore-drill` | Menguji backup & restore penuh beserta verifikasi tabel, migrasi, index, dan trigger. |

---

## 11. Struktur Direktori

```text
backend/
├── api/
│   └── index.js             # Entry point serverless Vercel (Express 5 + mail flush)
├── migrations/              # 49 file migrasi SQL terurut (001 - 049, dengan -- migrate:down)
├── scripts/                 # Utilitas migrasi, seed, impor 11 CSV DS, OpenAPI, security scan, backup & restore drill
├── src/
│   ├── config/              # Loader & validator konfigurasi runtime, DB (-pooler), auth, mail, Redis, AI, DS
│   ├── middlewares/         # Auth, RBAC, origin/CSRF, rate limit, proxy guard, upload, validasi, logger, error handler
│   ├── openapi/             # Sumber definisi modular OpenAPI 3.0.3
│   ├── routes/              # Definisi HTTP router (/api/v1/...)
│   ├── services/            # Aturan bisnis, transaksi atomik, dashboard report, forecast snapshots, media auto-WebP, DS API
│   ├── utils/               # Helper response, AppError, HTTP client, BigInt money, WIB date, DS CSV importer, logger
│   ├── validators/          # Schema validasi Joi per domain
│   ├── app.js               # Perakitan Express app
│   └── server.js            # Entry point HTTP server & graceful shutdown
├── tests/
│   ├── helpers/             # Harness isolasi database uji
│   ├── integration/         # Suite integrasi PostgreSQL & HTTP (161 test / 27 suite)
│   └── unit/                # Unit test validator, service, middleware, util, & paritas OpenAPI (352 test / 95 suite)
├── .env.example             # Template env development
├── .env.production.example  # Template env production
├── .env.test.example        # Template env database uji terisolasi
├── openapi.json             # Spesifikasi OpenAPI 3.0.3 hasil generate (124 path / 170 operasi)
├── package.json
├── README.md                # Dokumentasi utama modul backend (dokumen ini)
├── render.yaml              # Blueprint konfigurasi deployment Render (Singapore)
└── vercel.json              # Konfigurasi deployment Vercel Serverless (sin1 Singapore)
```
