# Release Gate & Known-Risk Register — Backend Adis Kirani Bakery

Dokumen kesiapan rilis produksi (**Phase 09 Operational Readiness** & **Phase 10 Release Decision**) untuk backend Adis Kirani Bakery.

---

## 1. Pemisahan Environment

| Environment | Database Target | Rate Limiter Store | Mail Provider | Media Provider | Guardrail Utama |
|---|---|---|---|---|---|
| **Local Development** | DB lokal (`ak_bakery_migration_test`) via `.env` | `memory` (atau Redis lokal) | `outbox` / `console` | `memory` | Terisolasi dari `.env.test.local` & DB uji. |
| **Automated Test (`CI` & Lokal)** | DB uji non-superuser (`ak_bakery_test`) via `TEST_DATABASE_URL` | `memory` (stub/ephemeral untuk uji Redis/Upstash) | `outbox` | `memory` | `testDb.config.js` menolak fallback `.env`, menolak DB sistem, menolak tabrakan target app, dan mewajibkan `rolsuper = false`. |
| **Staging** | Neon Branch / DB terpisah + SSL `verify-full` | `upstash_rest` / `redis` TLS | `brevo` (sandbox/verified sender) | `cloudinary` (folder terpisah) | Validasi `validateProductionRuntimeConfig` aktif jika diset mode `production`. |
| **Production** | Neon Production PostgreSQL (`sslmode=require`, `DB_SSL_REJECT_UNAUTHORIZED=true`) | `upstash_rest` (dilarang `memory`) | `brevo` (`https://`) | `cloudinary` | Startup *fail-fast* menolak `APP_DEBUG=true`, `TRUST_PROXY < 1`, non-HTTPS CORS/upstream, atau cron secret `< 32` karakter. |

---

## 2. Production Readiness Release Gate Checklist

| Kategori | Kriteria Verifikasi | Mekanisme & Bukti Otomatis |
|---|---|---|
| **Keamanan & Akses** | Helmet CSP/HSTS/noSniff, cookie `HttpOnly` `__Host-` di prod, Argon2id, RBAC `SUPERADMIN`/`ADMIN`/`SPG` fail-closed, anti-PII `audit_logs` & log JSON, `DS_READ` terisolasi | `npm test`, `npm run security:scan`, suite integrasi `tests/integration/*.test.js` |
| **Integritas Data & Konkurensi** | 40 tabel + 63 relasi + 45 migration checksum-locked (`-- migrate:down` tervalidasi AST), urutan lock asiklik, atomisitas stok/uang/VOID, idempotency replay re-auth, upgrade migration bersih | CI `integration-migrations-and-drill` (`migrate --to=040` -> data -> `045`, `db:migrate:test` -> `db:rollback:test` -> `db:migrate:test`, race tests `pg_blocking_pids`) |
| **Kontrak API & Kinerja** | OpenAPI 3.0.3 (`111` paths / `157` operasi) paritas 100% dengan Express router live, timeout PG (`57014`/`25P03`/`55P03`), `-pooler.` PgBouncer compatibility, `EXPLAIN (ANALYZE, BUFFERS)` + indeks `045`, upstream resilience suite | `openapi.spec.test.js`, `db.timeout.test.js`, `npm run db:audit:perf`, `PERFORMANCE_AUDIT.md`, `resilience.test.js` |
| **Observability & Recovery** | JSON logging (`X-Request-Id` + `operation_id` correlation), `/api/v1/health/live` & `/api/v1/health/ready` (`draining`, `degraded`, `not_ready`), CI/CD workflow, skrip backup SHA-256 + restore drill terverifikasi, `RUNBOOK.md` | `observability.health.test.js`, `observability-health.test.js`, `.github/workflows/backend-ci.yml`, `npm run db:restore-drill`, `RUNBOOK.md` |

---

## 3. Known-Risk & Open-Decision Register

| ID | Risiko / Keputusan Terbuka | Dampak | Mitigasi Saat Ini | Status / Tindak Lanjut |
|---|---|---|---|---|
| **KR-01** | **Render Free Tier Cold Start & Idle Sleep** | Request pertama setelah idle ~15 menit dapat mengalami latensi boot beberapa detik. | Startup cepat, graceful shutdown (`10s`), `healthCheckPath: /api/v1/health/ready`, dan cron eksternal terjadwal. | Diterima untuk tier MVP; upgrade ke plan berbayar jika SLA latensi ketat diperlukan. |
| **KR-02** | **Kuota Neon Free (100 CU-Hours/Bulan)** | Polling terus-menerus di DB akan memboroskan compute hours. | Pola Hybrid `sync_jobs` (try-now pasca-commit + cron eksternal tiap 5–10 menit) dan koneksi pool terbatas (`DB_POOL_MAX=10`). | Monitor metrik CU-hours di Neon Console sesuai ambang alert `RUNBOOK.md`. |
| **KR-03** | **Kontrak Final Upstream `ai-service` & `data-science`** | Integrasi live ke service Python eksternal bergantung pada kesepakatan final endpoint AI chat/sync & DS forecast. | Gateway tahan degradasi (`502`/`503`/`504`, `retry_count`/`sync_jobs`, streaming limit 2 MB pada forecast proxy) sudah teruji terhadap stub HTTP lokal. | Jalankan smoke test lintas service setelah `ai-service` & `data-science` di-deploy ke staging. |
| **KR-04** | **Kategori Pengeluaran tanpa Klasifikasi Laporan (`report_treatment IS NULL`)** | Pengeluaran dengan kategori ber-`report_treatment = NULL` belum masuk `OPERATING_EXPENSE` maupun `COGS_PURCHASE`. | `GET /api/v1/reports/financial-summary` tetap memisahkan 3 blok tegas + menaikkan flag `has_unclassified_expenses = true` dan warning eksplisit. | Owner mengklasifikasikan kategori di master `expense_categories` sebelum penutupan laporan bulanan. |
| **KR-05** | **Scope Operasional yang Disengaja di Luar MVP/v1** | Checkout/payment gateway publik, POS offline, retur/refund (hanya `VOID`), pelacakan cicilan/deposit B2B, dan auto carry-over stok event tidak tersedia otomatis. | Ditegakkan eksplisit pada validasi backend dan kontrak OpenAPI 3.0.3. | Evaluasi penambahan sebagai fase pasca-rilis bila bisnis membutuhkan. |
| **KR-06** | **Rate Limiter `fallback_memory` saat Gangguan Upstash** | Bila Upstash REST mengalami gangguan sementara pada mode `fallback_memory`, counter rate limit kembali per-instance di memori Node.js. | Endpoint tetap beroperasi sementara `/api/v1/health/ready` melaporkan status `"degraded"` (`200`) + alert log `ratelimit.store_error` tiap 30 detik; dapat diperketat ke `fail_closed` (`503`) via env var. | Tersedia pilihan konfigurasi per environment tanpa perubahan kode. |

---

## 4. Template UAT Sign-Off & Keputusan Rilis (Go / No-Go)

| Peran / Tim | Ruang Lingkup Verifikasi UAT | Status | Nama & Tanggal | Catatan |
|---|---|---|---|---|
| **Owner / Business Stakeholder** | Alur katalog publik -> WhatsApp, laporan 3-blok & ekspor, manajemen user/event/konsinyasi | `[ ] Pending UAT` | | |
| **Backend Engineer** | CI pipeline hijau, 45 migration clean & upgrade, OpenAPI 3.0.3 parity, backup & restore drill | `[x] Verified Lokal / CI Ready` | | Menunggu UAT terintegrasi lintas modul |
| **Frontend Engineer** | Same-origin Next.js Rewrites ke `/api/v1/*`, cookie sesi, error handling & form validasi | `[ ] Pending Integrasi` | | |
| **AI Engineer** | Endpoint `POST /api/v1/faq/sync` & `POST /api/v1/chat` selaras dengan kontrak gateway | `[ ] Pending Integrasi` | | |
| **Data Science Engineer** | Konsumsi `/api/v1/ds/*` (`DS_READ`) & endpoint forecast `POST /api/v1/forecasts/demand` | `[ ] Pending Integrasi` | | |

**Keputusan Rilis Produksi:** `[ ] GO` / `[ ] HOLD (Menunggu Integrasi Lintas Modul & UAT)`
