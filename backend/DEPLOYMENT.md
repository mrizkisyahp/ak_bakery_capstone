# Panduan Lokal, Isolasi Test DB & Tutorial Deployment Backend

Dokumen ini menjadi panduan lengkap untuk:
1. Menjalankan backend dan pengujian terisolasi secara **lokal** (default saat ini).
2. Mempersiapkan dan melakukan **deployment ke production** (**Render Free Web Service + Neon PostgreSQL + Upstash Redis + Brevo + Cloudinary + Vercel Rewrites**) saat siap diuji nanti.

---

## Bagian 1 — Menjalankan Secara Lokal (Mode Aktif Saat Ini)

Selama pengembangan lokal, seluruh layanan pihak ketiga sudah memiliki mode aman agar dapat berjalan offline di mesin lokal tanpa kredensial cloud:
- **PostgreSQL lokal:** konfigurasi di `backend/.env` (terabaikan Git).
- **Rate Limiter:** `RATE_LIMIT_STORE=auto` otomatis memakai in-memory store saat `REDIS_*` & `UPSTASH_*` kosong (tetap menormalkan IPv4-mapped IPv6 & IPv6 `/64`).
- **Email & Media:** `MAIL_PROVIDER=outbox` dan `MEDIA_PROVIDER=memory`.

### 1.1 Jalankan Server Development Lokal
Dari folder `backend/`:

```powershell
# 1. Jalankan migrasi & seed akun dev (hanya berjalan jika APP_ENV=dev)
npm run db:migrate:seed
npm run db:status

# 2. Jalankan server API (http://localhost:5000)
npm run dev
```

Uji cepat:
- `GET http://localhost:5000/api/v1/health` → `200 OK`
- `GET http://localhost:5000/api/v1/health/live` → `200 OK` (liveness tanpa DB)
- `GET http://localhost:5000/api/v1/health/ready` → `200 OK` (`ready`/`degraded`) atau `503 Service Unavailable` (`not_ready`/`draining`)

### 1.2 Database Uji Terisolasi (`TEST_DATABASE_URL` Non-Superuser)
Integration test menolak jatuh kembali (*fallback*) ke `.env` aplikasi maupun database sistem (`postgres`, `template0`, `template1`), dan mewajibkan role PostgreSQL **non-superuser**.

1. **Siapkan role non-superuser & database uji (cukup 1x di PostgreSQL lokal):**
   ```sql
   CREATE ROLE ak_bakery_test_user WITH LOGIN PASSWORD 'CHANGE_ME' NOSUPERUSER NOCREATEDB NOCREATEROLE;
   CREATE DATABASE ak_bakery_test OWNER ak_bakery_test_user;
   ```
   *(Jika akses lokal tidak memakai `trust`, masukkan password role ke URI koneksi.)*

2. **Buat `backend/.env.test.local` (diabaikan Git) dari `backend/.env.test.example`:**
   ```env
   TEST_DATABASE_URL=postgresql://ak_bakery_test_user:CHANGE_ME@127.0.0.1:5432/ak_bakery_test
   TEST_DB_SSL=false
   ```

3. **Jalankan migrasi uji, unit test, dan integration test:**
   ```powershell
   npm run db:migrate:test
   npm run db:status:test
   npm test
   npm run test:integration
   ```

Test harness memverifikasi identitas koneksi langsung dari PostgreSQL (`current_database()`, `current_user`, `inet_server_port()`, dan `pg_roles.rolsuper = false`).

---

## Bagian 2 — Tutorial Step-by-Step Deployment Production

Ikuti urutan ini ketika Anda siap mencoba deployment live (**Render Free + Neon + Upstash + Vercel**). Template variabel lengkap tersedia di `backend/.env.production.example` dan blueprint siap pakai di `backend/render.yaml`.

### Langkah 1 — Siapkan Database PostgreSQL di Neon.tech
1. Buat project & database baru di [Neon.tech](https://neon.tech) (misalnya nama DB `ak_bakery`, region terdekat dengan Render service, mis. Singapore).
2. Salin connection string dengan SSL aktif:
   ```text
   postgresql://<user>:<password>@<ep-host>.neon.tech:5432/ak_bakery?sslmode=require
   ```
3. Terapkan seluruh migration `001`–`045` dari mesin lokal Anda sebelum menyalakan server Render (PowerShell):
   ```powershell
   cd backend
   $env:DATABASE_URL="postgresql://<user>:<password>@<ep-host>.neon.tech:5432/ak_bakery?sslmode=require"
   $env:DB_SSL="true"
   npm run db:migrate
   npm run db:status
   ```
   *(Catatan Timeout & Pooled Host Neon: Jika `DATABASE_URL` memakai endpoint `-pooler.` PgBouncer Neon, `DB_POOLER_MODE=auto` hanya mengirim timeout sisi-klien `DB_QUERY_TIMEOUT_MS` & `DB_CONNECTION_TIMEOUT_MS` agar bebas error `08P01 unsupported startup parameter`. Untuk batas sisi server pada pooled endpoint, jalankan 1x di Neon SQL Editor: `ALTER ROLE <user> SET statement_timeout = '15s'; ALTER ROLE <user> SET idle_in_transaction_session_timeout = '30s';`.)*
4. **Provisioning Akun `SUPERADMIN` Pertama di Production:**
   Script `npm run db:seed` sengaja diblokir saat `APP_ENV=production` / `NODE_ENV=production`. Buat hash Argon2id dengan parameter yang sama di PowerShell, lalu jalankan `INSERT` melalui Neon SQL Editor (dengan password kuat unik):
   ```powershell
   node -e "const { hashPassword } = require('./src/utils/password.util'); hashPassword('GantiDenganPasswordKuat!123').then(console.log);"
   ```
   ```sql
   INSERT INTO public.users (
     full_name, username, email, password, phone_number, address, role, is_active, must_change_password
   ) VALUES (
     'Owner AK Bakery',
     'owner_ak',
     'owner@domain-anda.com',
     '<HASH_ARGON2ID_DARI_NODE>',
     '081234567890',
     'Alamat Toko Utama',
     'SUPERADMIN',
     true,
     true
   );
   ```
   *(Biarkan `must_change_password = true` agar pemilik akun langsung mengganti password saat login pertama.)*

### Langkah 2 — Siapkan Upstash Redis (Rate Limiter Terdistribusi)
1. Buat database Redis baru di [Upstash Console](https://console.upstash.com) (region sama/terdekat dengan Render).
2. Buka tab **REST API** pada detail database lalu catat:
   - `UPSTASH_REDIS_REST_URL` (`https://...upstash.io`)
   - `UPSTASH_REDIS_REST_TOKEN`
3. Pada config Render (`RATE_LIMIT_STORE=upstash_rest`), seluruh limiter autentikasi, reset password, chatbot publik, feedback QR, dan Data Science (`DS_READ`) memakai skrip Lua atomik dengan key ter-hash SHA-256 dan normalisasi IPv6 `/64`.

### Langkah 3 — Siapkan Layanan Email (Brevo) & Media (Cloudinary)
1. **Brevo (Reset Password):**
   - Buat akun di Brevo → **SMTP & API → API Keys** → Generate API key (`BREVO_API_KEY`).
   - Daftarkan & verifikasi alamat pengirim di **Senders, Domains & IPs** → isi ke `MAIL_FROM_ADDRESS`.
2. **Cloudinary (Galeri Produk & Snackbox):**
   - Di Cloudinary Dashboard, salin `Cloud Name` (`CLOUDINARY_CLOUD_NAME`), `API Key` (`CLOUDINARY_API_KEY`), dan `API Secret` (`CLOUDINARY_API_SECRET`).

### Langkah 4 — Generate Secret Cron Internal (`>= 32` karakter)
Jalankan perintah berikut di terminal lokal dan simpan hasilnya untuk `SYNC_JOB_CRON_SECRET`:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

### Langkah 5 — Deploy Backend ke Render Free Web Service
Anda dapat memakai Blueprint (`backend/render.yaml`) atau konfigurasi Web Service manual.
*(Catatan Blueprint: auto-discovery Render Blueprint mencari file `render.yaml` di **root repository** — jika ingin memakai auto-Blueprint, salin/letakkan `render.yaml` di root repo atau arahkan secara manual dengan `Root Directory: backend`.)*
1. Di Render Dashboard → **New + → Web Service** (hubungkan repo GitHub).
2. Atur build & runtime:
   - **Root Directory:** `backend`
   - **Runtime:** `Node`
   - **Instance Type:** `Free`
   - **Build Command:** `npm ci --omit=dev`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/v1/health/ready`
3. Tambahkan seluruh Environment Variables dari `backend/render.yaml` / `backend/.env.production.example`, khususnya variabel rahasia berikut:
   - `DATABASE_URL` (dari Langkah 1)
   - `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` (dari Langkah 2)
   - `BREVO_API_KEY` & `MAIL_FROM_ADDRESS` (dari Langkah 3)
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (dari Langkah 3)
   - `SYNC_JOB_CRON_SECRET` (dari Langkah 4)
   - `CORS_ORIGIN` & `FRONTEND_BASE_URL` (isi URL Vercel frontend Anda, mis. `https://ak-bakery.vercel.app`)
   - Opsional jika service AI/DS sudah online: `AI_SERVICE_BASE_URL` (`https://...`), `AI_SERVICE_API_KEY`, `DS_SERVICE_BASE_URL` (`https://...`), `DS_SERVICE_API_KEY`.
4. Klik **Deploy** dan pantau log JSON terstruktur hingga muncul event `server.started` pada host/port target (`LOG_LEVEL=info`).

> Lihat [RUNBOOK.md](./RUNBOOK.md) untuk korelasi `X-Request-Id` & `operation_id`, ambang batas alert, prosedur rollback, pemulihan `sync_jobs`, backup/restore drill, serta [RELEASE_GATE.md](./RELEASE_GATE.md) untuk checklist Go/No-Go produksi.

### Langkah 6 — Hubungkan Frontend & Konfigurasi `TRUST_PROXY` (Pilih Salah Satu Topologi)
Agar cookie `__Host-ak_session` dan `__Host-ak_chat_session` bersifat *first-party / same-origin* dan rate limiter per-IP tetap akurat per pengguna:

#### Topologi A (Disarankan jika memakai Custom Domain): Custom Subdomain Langsung ke Render
1. Arahkan subdomain API (mis. `https://api.adiskirani.com`) langsung ke Render dan frontend di `https://adiskirani.com`.
2. Di Render backend, setel `TRUST_PROXY=1`, kosongkan `PROXY_SHARED_SECRET`, setel `CORS_ORIGIN=https://adiskirani.com`, `COOKIE_SECURE=true`, dan `COOKIE_SAME_SITE=lax`.

#### Topologi B (Tanpa Custom Domain): Vercel Next.js Proxy → Render (`TRUST_PROXY=2` + `PROXY_SHARED_SECRET`)
Static `next.config.ts` `rewrites()` **tidak** menyuntikkan header autentikasi ke upstream dan menghasilkan jalur 2-proxy (`Client -> Vercel -> Render`). Dengan `TRUST_PROXY=1`, Render hanya melihat IP edge Vercel sehingga seluruh user berbagi satu bucket rate limiter.
1. Generate rahasia acak >= 32 karakter:
   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```
2. Pasang Next.js proxy handler (mis. `frontend/app/api/v1/[...path]/route.ts` atau Next.js `middleware.ts` rewrite) yang meneruskan permintaan ke `${process.env.BACKEND_INTERNAL_URL}/api/v1/...` dengan header tambahan `X-Proxy-Secret: ${process.env.PROXY_SHARED_SECRET}`.
3. Di Render backend, setel **`TRUST_PROXY=2`**, **`PROXY_SHARED_SECRET=<secret yang sama>`**, `CORS_ORIGIN=https://<domain-vercel-anda>.vercel.app`, `FRONTEND_BASE_URL=https://<domain-vercel-anda>.vercel.app`, `COOKIE_SECURE=true`, dan `COOKIE_SAME_SITE=lax`. (Endpoint `/api/v1/health/*`, `/api/v1/internal/*`, dan `/api/v1/ds/*` tetap dapat diakses langsung tanpa `X-Proxy-Secret`.)

### Langkah 7 — Jadwalkan Cron Eksternal (`X-Cron-Secret`)
Karena Render Free menidurkan container saat idle dan kuota Neon CU-hours terbatas, gunakan scheduler eksternal gratis (misalnya cron-job.org atau GitHub Actions `schedule`) untuk memicu 3 endpoint internal:

| Tujuan | Method & Path | Jadwal Saran | Header & Body |
|---|---|---|---|
| Retry antrean sync FAQ ke RAG AI | `POST /api/v1/internal/sync-jobs/process` | Tiap 5–10 menit | `X-Cron-Secret: <secret>`, `Content-Type: application/json`, body `{}` |
| Retensi chat anonim 30 hari | `POST /api/v1/internal/chat/retention/cleanup` | 1x sehari (mis. 03:00 WIB) | `X-Cron-Secret: <secret>`, `Content-Type: application/json`, body `{}` |
| Retensi `idempotency_records` | `POST /api/v1/internal/idempotency/prune` | 1x sehari (mis. 03:30 WIB) | `X-Cron-Secret: <secret>`, `Content-Type: application/json`, body `{"retention_days":30,"limit":1000}` |

### Langkah 8 — Checklist Smoke Test Pasca-Deploy
Jalankan dari PowerShell setelah deploy sukses (ganti `<BACKEND_URL>` dan `<SECRET>`):

```powershell
# 1. Cek health, readiness & security headers (helmet + HSTS aktif, x-powered-by hilang)
$resp = Invoke-WebRequest -Uri "https://<BACKEND_URL>/api/v1/health/ready" -Method GET
$resp.StatusCode
$resp.Headers["X-Request-Id"]
$resp.Headers["Strict-Transport-Security"]
$resp.Headers["X-Content-Type-Options"]
$resp.Headers["Content-Security-Policy"]

# 2. Uji endpoint cron: secret salah wajib 401, secret benar wajib 200
try {
  Invoke-RestMethod -Uri "https://<BACKEND_URL>/api/v1/internal/sync-jobs/process" -Method POST -Headers @{ "X-Cron-Secret" = "salah" } -ContentType "application/json" -Body "{}"
} catch {
  $_.Exception.Response.StatusCode.value__
}

Invoke-RestMethod -Uri "https://<BACKEND_URL>/api/v1/internal/sync-jobs/process" -Method POST -Headers @{ "X-Cron-Secret" = "<SYNC_JOB_CRON_SECRET>" } -ContentType "application/json" -Body "{}"
```

Lanjutkan uji dari frontend Vercel:
1. Login memakai akun `SUPERADMIN` → pastikan header response menyetel cookie `__Host-ak_session` (`HttpOnly; Secure; SameSite=Lax`) dan `GET /api/v1/auth/me` mengembalikan `200`.
2. Uji salah password berulang melebihi `AUTH_RATE_LIMIT_MAX` → pastikan muncul `429` dengan header `Retry-After`.
3. Uji `POST /api/v1/auth/forgot-password` → pastikan email masuk via Brevo dan link reset mengarah ke `FRONTEND_BASE_URL` + `PASSWORD_RESET_PATH`.

---

## Bagian 3 — Troubleshooting Fail-Fast Startup Errors

`src/server.js` memvalidasi seluruh environment melalui `validateProductionRuntimeConfig` sebelum membuka port HTTP. Jika container langsung berhenti saat boot, cocokkan pesannya di bawah:

| Pesan Error Startup | Penyebab | Solusi |
|---|---|---|
| `APP_DEBUG wajib "false" pada environment production.` | `APP_DEBUG=true` aktif bersama `APP_ENV=production` / `NODE_ENV=production` | Set `APP_DEBUG=false`. |
| `TRUST_PROXY wajib >= 1 pada environment production.` | Reverse proxy Render/Vercel tidak dipercaya (`TRUST_PROXY=0`) | Set `TRUST_PROXY=1`. |
| `CORS_ORIGIN wajib menggunakan https tanpa wildcard...` | `CORS_ORIGIN` masih `http://` atau `*` | Ganti ke origin persis `https://...` domain Vercel frontend. |
| `RATE_LIMIT_STORE="memory" tidak diizinkan...` | `UPSTASH_REDIS_REST_*` dan `REDIS_*` belum diisi di production | Isi `RATE_LIMIT_STORE=upstash_rest` + URL & token Upstash. |
| `MEDIA_PROVIDER="memory" dilarang...` / `CLOUDINARY_* wajib diisi` | Provider media lokal terbawa ke prod atau kredensial Cloudinary kosong | Set `MEDIA_PROVIDER=cloudinary` dan isi 3 variabel `CLOUDINARY_*`. |
| `MAIL_PROVIDER wajib "brevo" pada environment production.` | Provider `outbox`/`console` terpasang di production | Set `MAIL_PROVIDER=brevo`, `BREVO_API_KEY`, dan `MAIL_FROM_ADDRESS`. |
| `SYNC_JOB_CRON_SECRET wajib diisi minimal 32 karakter...` | Cron secret kosong atau terlalu pendek | Generate 64-char hex via `crypto.randomBytes(32).toString('hex')`. |
| `AI_SERVICE_BASE_URL` / `DS_SERVICE_BASE_URL wajib menggunakan protokol https` | Base URL upstream diisi `http://` pada environment production | Kosongkan bila belum siap, atau gunakan URL `https://` + isi `*_API_KEY`. |
