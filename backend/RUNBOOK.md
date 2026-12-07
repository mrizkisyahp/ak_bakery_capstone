# Operational Runbook — Backend Adis Kirani Bakery

Dokumen panduan operasional harian, observability, alert, deployment rollback, pemulihan insiden, dan backup/restore untuk backend Node.js (Express 5 + PostgreSQL 17).

---

## 1. Observability, Structured Logging & Korelasi Audit

### Format Log JSON (`src/utils/logger.util.js`)
Seluruh event runtime dan HTTP ditulis sebagai **JSON satu baris**:
- `debug` / `info` -> `stdout`
- `warn` / `error` -> `stderr`
- Level dikontrol melalui `LOG_LEVEL` (`debug | info | warn | error | silent`, default production: `info`).

Field standar log request (`event: "http.request"`):
- `timestamp`: ISO-8601 UTC.
- `level`: `info` (`<400`), `warn` (`400–499`), `error` (`>=500`).
- `service`: `"ak_bakery_backend"`.
- `request_id`: UUID atau header `X-Request-Id` yang tervalidasi (`^[A-Za-z0-9._:-]{8,64}$`), dipantulkan kembali pada header response `X-Request-Id`.
- `operation_id` / `operation_ids`: otomatis terhubung dari `AsyncLocalStorage` (`requestContext.util.js`) ketika transaksi mencatat baris ke `public.audit_logs`.
- `method`, `path`: menggunakan pola route Express (misal `/api/v1/public/feedback-links/:code`) sehingga `public_code` dan query string tidak tercatat di log.
- `status_code`, `duration_ms`, `auth_type` (`session | service_credential | anonymous`), `actor_role`, `actor_id` (UUID saja, tanpa nama/email).

### Jaminan Redaksi Data Sensitif
- Key sensitif (`password`, `token`, `secret`, `api_key`, `authorization`, `cookie`, `email`, `phone`, `whatsapp`, `address`, `public_code`, `prompt`, `messages`, `review_text`) otomatis diganti `"[REDACTED]"`.
- String bebas disanitasi terhadap kredensial URL (`postgresql://user:pass@`), `Bearer ...`, token `ak_ds_...`, key `xkeysib-...`, alamat email, serta karakter kontrol `\r`/`\n` (anti log injection).
- Error middleware (`http.error`) & `server.js` (`server.fatal`, `server.startup_failed`) serta `rateLimitStore` (`ratelimit.store_error`) hanya mencatat `error_name`, `error_code` (`^[A-Z0-9_]{1,40}$`), dan pesan operasional aman — **tidak pernah** mencetak `err.message` mentah, SQL, atau stack trace pada mode non-debug.

### Cara Menelusuri Insiden Lintas HTTP -> Audit Trail
1. Ambil `X-Request-Id` dari client/proxy atau filter log platform berdasarkan `request_id`.
2. Baca `operation_id` pada baris log JSON `http.request`.
3. Query `GET /api/v1/audit-logs?operation_id=<UUID>` (sebagai `SUPERADMIN`) atau `SELECT * FROM public.audit_logs WHERE operation_id = '<UUID>';` di PostgreSQL.

---

## 2. Health Check Endpoints (`Cache-Control: no-store`)

| Endpoint | Tujuan | Kode Status & Perilaku |
|---|---|---|
| `GET /api/v1/health` | Kompatibilitas dasar | `200` jika proses HTTP merespons. |
| `GET /api/v1/health/live` | Liveness probe (tanpa I/O eksternal) | `200` dengan `status: "ok"` dan `uptime_seconds`. |
| `GET /api/v1/health/ready` | Readiness probe untuk load balancer & Render (`healthCheckPath`) | • `200` (`status: "ready"`): `SELECT 1` DB sukses + store rate limiter sehat.<br>• `200` (`status: "degraded"`): DB sehat, store Redis/Upstash gagal sementara namun `RATE_LIMIT_FAILURE_MODE=fallback_memory`.<br>• `503` (`status: "not_ready"`): DB gagal/timeout atau store gagal saat `fail_closed`.<br>• `503` (`status: "draining"`): proses sudah menerima `SIGTERM`/`SIGINT` dan sedang melakukan graceful shutdown. |

---

## 3. Monitoring & Actionable Alert Thresholds

| Sinyal / Event | Ambang Peringatan | Dampak | Tindakan Operator |
|---|---|---|---|
| `http.request` (`status_code >= 500`) / `http.error` | `>= 5` kali dalam 5 menit atau lonjakan `> 1%` | Kegagalan endpoint / DB / upstream | Cek `error_code`, `path`, `operation_id`; korelasikan dengan DB timeout (`57014`/`25P03`/`55P03`) atau upstream AI/DS. |
| PG Timeout (`error_code`: `57014`, `25P03`, `55P03`) | `>= 3` kali dalam 10 menit | Query lambat, transaksi menggantung, atau lock contention | Periksa query aktif di Neon/PG (`pg_stat_activity`), jalankan `npm run db:audit:perf` pada DB uji, cek apakah role Neon memiliki `statement_timeout`. |
| `ratelimit.store_error` | Berulang `> 5` menit | Upstash/Redis tidak terjangkau (`fallback_memory` atau `503` jika `fail_closed`) | Cek status Upstash Console, kuota command harian, dan `UPSTASH_REDIS_REST_*` / `REDIS_URL`. |
| `sync_jobs` `FAILED` atau `PROCESSING` > 5 menit | `FAILED > 0` atau antrean `PENDING > 20` | Perubahan FAQ belum tersinkron ke AI RAG | Ikuti SOP Bagian 5 (`sync_jobs` recovery). |
| `USER_PASSWORD_RESET_DELIVERY_FAILED` di `audit_logs` | `>= 2` kali dalam 15 menit | Reset password email gagal terkirim | Cek dashboard Brevo (kuota 300/hari, sender verification, validitas `BREVO_API_KEY`). |
| Kuota Neon CU-hours / Storage | `>= 80%` kuota bulanan | Risiko DB suspended pada plan Free | Evaluasi frekuensi cron eksternal (pastikan sync cron tidak terlalu rapat) & retensi log/chat. |

---

## 4. Prosedur Rollback Deployment & Migration

### A. Rollback Aplikasi (Render Web Service)
1. Buka **Render Dashboard -> Service `ak-bakery-backend` -> Events / Deploys**.
2. Pilih commit/deploy sehat terakhir -> klik **Rollback to this deploy**.
3. Setelah status **Live**, verifikasi `GET /api/v1/health/ready` mengembalikan `200` (`status: "ready"`).

### B. Kebijakan Migration (`--down` vs Forward-Fix)
- **Aman memakai `npm run db:rollback` (`--down`)** HANYA jika migration terakhir bersifat non-destruktif terhadap data baru (contoh: `045_add_performance_indexes.sql` yang hanya menambah indeks).
- **WAJIB forward-fix migration baru** (JANGAN jalankan `--down`) jika migration sudah membuat tabel yang mulai terisi data produksi atau mengubah struktur kolom/data.
- Selalu verifikasi status dengan `npm run db:status` sebelum dan sesudah tindakan.
- Untuk membatasi penerapan hingga nomor tertentu saat simulasi bertahap: `node scripts/migrate.js --test-db --to=NNN`.

---

## 5. SOP Pemulihan `sync_jobs` (FAQ -> AI RAG)

1. **Inspeksi antrean** (`SUPERADMIN`):
   - `GET /api/v1/sync-jobs?status=FAILED` dan `GET /api/v1/sync-jobs?status=PENDING`.
   - Periksa field `attempts`, `last_error` (tersanitasi), dan `next_retry_at`.
2. **Pastikan service AI upstream hidup**:
   - Cek endpoint kesehatan/API AI service dari platform hosting.
3. **Trigger batch retry cron internal**:
   ```powershell
   Invoke-RestMethod -Uri "https://<BACKEND_URL>/api/v1/internal/sync-jobs/process" `
     -Method POST -Headers @{ "X-Cron-Secret" = "<SYNC_JOB_CRON_SECRET>" } `
     -ContentType "application/json" -Body "{}"
   ```
4. **Retry manual job berstatus `FAILED`** (jika sudah melewati batas 5 percobaan):
   - Panggil `POST /api/v1/sync-jobs/<job_id>/retry` sebagai `SUPERADMIN` dengan header `Origin` yang diizinkan.

---

## 6. SOP Koreksi Data Darurat & Financial `VOID`

- **Larangan Mutlak:** Jangan pernah melakukan `DELETE` langsung di SQL terhadap tabel keuangan/transaksi (`sales`, `incomes`, `expenses`, `stock_history`, `audit_logs`), karena seluruh laporan & saldo memakai riwayat snapshot append-only.
- **Koreksi Penjualan (qty, tanggal, atau item non-POS):**
  1. Ambil `version` terkini via `GET /api/v1/sales/<sale_id>`.
  2. Kirim `PATCH /api/v1/sales/<sale_id>` dengan `version` + `reason` eksplisit (wajib `SUPERADMIN`). Backend otomatis merekonsiliasi stok event dan mencatat `audit_logs`.
- **Pembatalan Penjualan / Pemasukan / Pengeluaran (`VOID`):**
  1. Kirim `POST /api/v1/sales/<id>/void` (atau `/api/v1/incomes/<id>/void`, `/api/v1/expenses/<id>/void`) dengan `version` + `void_reason` jelas.
  2. Verifikasi status berubah ke `VOID`, stok event kembali tepat sekali (`SALE_VOID:<id>` di `stock_history`), dan entri muncul di `audit_logs`.
- **Pengembalian / Koreksi Manual Saldo Stok Event:**
  - Gunakan endpoint penyesuaian stok teraudit (`STOCK_CORRECTION`) dengan alasan jelas agar tercatat pada `stock_history` dan `audit_logs`.

---

## 7. Otomasi Backup PostgreSQL & Bukti Restore Drill

### Perintah Backup Terjadwal (`scripts/db-backup.js`)
- Backup custom format (`pg_dump --format=custom --no-owner --no-privileges`) + manifest SHA-256 + pruning retensi otomatis (`--retention-days=14` default).
- **Wajib Direct Connection Neon:** `db-backup.js` menolak endpoint `-pooler.` (transaction pooling PgBouncer tidak stabil untuk `pg_dump`/`pg_restore`). Gunakan Neon direct connection URL (tanpa `-pooler.`) saat menjalankan `db:backup` atau `db:restore-drill`.
- Untuk menjaga ukuran tabel `idempotency_records`, jadwalkan endpoint internal `POST /api/v1/internal/idempotency/prune` (header `X-Cron-Secret`) sekali sehari bersama `POST /api/v1/internal/chat/retention/cleanup`.
- Direktori `backend/backups/` dan `*.dump` diabaikan Git (`.gitignore`); password hanya dikirim via environment proses anak (`PGPASSWORD`), tidak pernah melalui argumen CLI.
- Contoh eksekusi produksi / staging:
  ```powershell
  npm run db:backup -- --retention-days=14
  ```
  (Catatan: Pada Neon Managed PostgreSQL, backup harian otomatis & Point-in-Time Recovery (PITR) di tingkat platform tetap berjalan berdampingan dengan dump terjadwal ini.)

### Prosedur Restore Drill (`scripts/db-restore-drill.js`)
Menolak berjalan pada environment `production` dan menolak target non-kosong atau sama dengan DB sumber:
1. Mencatat inventori DB sumber (versi PG, daftar seluruh tabel + exact row count, `schema_migrations`, triggers, dan indexes).
2. Membuat dump sementara + verifikasi kecocokan checksum SHA-256 sebelum restore.
3. Menjalankan `pg_restore --single-transaction --exit-on-error` ke DB target kosong.
4. Membandingkan 100% tabel, checksum migration, trigger, indeks, dan exact row count, lalu menghapus artefak dump sementara.

### Bukti Eksekusi Restore Drill Nyata

| Atribut | Nilai Terverifikasi |
|---|---|
| **Tanggal Eksekusi (UTC)** | `2026-12-06T18:50:22.056Z` |
| **Perintah** | `node scripts/db-restore-drill.js --test-db --target-db=ak_bakery_restore_drill` |
| **PostgreSQL Server** | `PostgreSQL 17.2 on x86_64-windows, compiled by msvc-19.42.34433, 64-bit` (`pg_dump`/`pg_restore` `17.6`) |
| **Role Eksekutor** | Role uji non-superuser (`NOSUPERUSER`) |
| **Ukuran Dump & Integritas** | `134347` bytes · `sha256_verified: true` |
| **Durasi** | Backup `405 ms` · Restore `537 ms` · Total drill `1281 ms` |
| **Verifikasi Skema & Data** | `verified_tables: 41` (`40` tabel + `schema_migrations`) · `verified_migrations: 45` · `verified_triggers: 2` · `verified_indexes: 124` · `row_counts_matched: true` |
| **Upgrade Migration Path Drill** | Teruji `--to=040` -> insert baris uji (`users`, `product_categories`, `products`, `faqs`) -> upgrade `041`–`045`: `phase2_migrations: 45`, `preserved_products: 1`, `verified_045_indexes: 3` |
| **Teardown** | Database ephemeral `ak_bakery_restore_drill` & `ak_bakery_upgrade_drill` dihapus bersih; 0 file dump tersisa |

---

## 8. Incident Response Playbook (SEV-1 / SEV-2 / SEV-3)

| Severity | Kriteria | SLA Respons | Langkah Inti |
|---|---|---|---|
| **SEV-1 (Critical)** | Layanan down total (`503` terus-menerus), DB rusak/tidak bisa diakses, indikasi kebocoran kredensial, atau selisih saldo stok/uang lintas transaksi | `< 15 menit` | 1. Hentikan rotasi/deploy baru; rollback ke deploy stabil jika dipicu rilis.<br>2. Revoke token/secret terdampak (session, `service_credentials`, `SYNC_JOB_CRON_SECRET`, API key).<br>3. Aktifkan pemulihan DB dari backup terverifikasi.<br>4. Dokumentasikan timeline & `operation_id` terdampak. |
| **SEV-2 (High)** | Fitur spesifik terdegradasi (Brevo email gagal, AI chat timeout berulang, Upstash Redis fallback ke memory, atau `sync_jobs` `FAILED` menumpuk) | `< 1 jam` | 1. Isolasi komponen yang gagal via `/api/v1/health/ready` dan log `error_code`.<br>2. Jalankan SOP Bagian 5 (`sync_jobs`) atau verifikasi upstream.<br>3. Pantau kuota layanan eksternal. |
| **SEV-3 (Medium)** | Bug UI/validasi non-blocking atau anomali satu transaksi yang terisolasi | `< 1 hari kerja` | 1. Reproduksi di DB uji terisolasi.<br>2. Perbaiki melalui branch + unit/integration test regresi + CI hijau. |
