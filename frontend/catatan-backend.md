# Catatan Integrasi dari Frontend untuk Tim Backend — Adis Kirani Bakery

> **Dari:** Reza (`frontend/`)  
> **Untuk:** Tim Backend (`backend/`)  
> **Tanggal:** 13 Desember 2026 (Pembaruan #3 — Pasca Integrasi Backend `413e245`)  
> **Konteks:** Poin 1–3 sudah selesai disiapkan oleh tim backend pada commit `413e245` dan telah disambungkan di `frontend/`. Poin 4–5 adalah catatan lanjutan terbaru.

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

## 4. Alur Form Feedback Publik (`/feedback`) & Tied-to-Event (`/feedback/[code]`)

### Kondisi di Frontend Saat Ini
- Frontend kini menyediakan 2 jenis formulir feedback pelanggan dengan urutan field:
  1. **Tahu Adis Kirani Bakery dari mana?** (Mode publik `/feedback`: dropdown daftar event aktif dari `GET /api/v1/public/events?status=active`, Media Sosial, Website, dan opsi *Lainnya* dengan input teks bebas; Mode tied-to-event `/feedback/[code]`: otomatis terisi & terkunci dengan nama event periode terkait).
  2. **Rating bintang 1–5**.
  3. **Nama pelanggan**.
  4. **Asal instansi / perusahaan (opsional)**.
  5. **Deskripsi feedback / ulasan**.
- Endpoint `POST /api/v1/public/feedbacks` sudah mendukung `public_code` maupun `source_text`.

### Yang Perlu Dikonfirmasi / Disiapkan Backend
1. **Kolom opsional `organization` / `institution` pada `POST /api/v1/public/feedbacks`:**
   - Saat ini skema `POST /api/v1/public/feedbacks` menggunakan `additionalProperties: false` dan belum memiliki field `organization` / `institution`.
   - Sebagai workaround aman sementara agar tidak ditolak validasi, frontend menggabungkan input instansi ke dalam `customer_name` dengan format `"Nama · Instansi"` (maks. 120 karakter).
   - **Usulan:** Mohon tambahkan field opsional `organization` (atau `institution`, string nullable maks. 120 karakter) pada tabel & skema `POST /api/v1/public/feedbacks` beserta `GET /api/v1/feedbacks` agar data instansi pelanggan B2B/event bisa difilter & dianalisis secara terpisah.
2. **Hak Akses Role `ADMIN` untuk Endpoint `/api/v1/feedback-links`:**
   - Saat ini `GET /api/v1/feedback-links`, `POST /api/v1/feedback-links`, dan `PATCH /api/v1/feedback-links/{id}/revoke` hanya mengizinkan role `SUPERADMIN` (`403` untuk `ADMIN`).
   - Di frontend saat ini, role `ADMIN` sudah bisa menampilkan & mencetak **QR Feedback Publik (`/feedback`)**, sedangkan pembuatan & pencetakan **QR Tied-to-Event** tersedia di panel `SUPERADMIN` (`/superadmin/event`).
   - **Konfirmasi:** Jika tim menghendaki role `ADMIN` juga dapat menerbitkan/mencetak QR khusus tiap event dari `/admin/event`, mohon perluas izin endpoint `/api/v1/feedback-links` agar turut mengizinkan `ADMIN`.

---

## 5. Catatan Sinkronisasi Audit Log & FAQ Sync Retry (`sync-jobs`)

- **Audit Log (`GET /api/v1/audit-logs`):** Frontend telah disesuaikan untuk membaca `data.audit_logs` (sesuai kontrak backend terbaru) serta menyediakan tombol **Muat Ulang Log**.
- **FAQ Sync Retry (`POST /api/v1/sync-jobs/{id}/retry` & `POST /api/v1/sync-jobs/process`):** Frontend telah menambahkan tombol **Sinkronkan Antrean** dan tombol **Retry** per baris FAQ berstatus `PENDING`/`FAILED` dengan mengirimkan UUID `id` sync job pada path parameter. IP klien tidak dikirim di body karena backend sudah membacanya otomatis dari `req.ip` untuk pencatatan audit.
- **Konfigurasi AI-Service RAG:** Pastikan `AI_SERVICE_BASE_URL` dan `AI_SERVICE_API_KEY` pada environment backend selalu selaras dengan `ai-service` agar fitur Chatbot RAG dan sinkronisasi FAQ berjalan penuh di server produksi.
