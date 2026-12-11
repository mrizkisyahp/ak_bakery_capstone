# Catatan Integrasi dari Frontend untuk Tim Backend — Adis Kirani Bakery

> **Dari:** Reza (`frontend/`)  
> **Untuk:** Tim Backend (`backend/`)  
> **Tanggal:** 11 Desember 2026  
> **Konteks:** Pasca integrasi Tahap 1–4 (`Landing Page`, `Auth`, `Panel SPG`, `Panel Admin`, dan `Panel Superadmin`) terhadap kontrak `backend/openapi.json` & `fe.md`.

Berikut 3 poin tindak lanjut / konfirmasi yang ditemukan selama integrasi frontend agar implementasi mode produksi berjalan mulus tanpa workaround.

---

## 1. Upload Gambar Cloudinary (`multipart/form-data`)

### Kondisi di Frontend Saat Ini
- Komponen `ImageUploadField` di panel Admin & Superadmin sudah melakukan kompresi & konversi gambar di sisi browser menjadi format **WebP** (batas ukuran file input maks. **5 MB**) sehingga payload jauh lebih ringan.
- Saat ini hasil konversi disimpan sementara sebagai data URL (`data:image/webp;base64,...`) untuk pratinjau dan mode mock.

### Yang Perlu Dikonfirmasi / Disiapkan Backend
- Untuk **Produk** dan **Paket Snack Box**, kontrak OpenAPI sudah menyediakan endpoint multipart ke Cloudinary:
  - `POST /api/v1/products/{id}/images`
  - `POST /api/v1/snackboxes/{id}/images`
  Frontend siap menyambungkan pengiriman `FormData` (blob WebP hasil konversi browser) ke dua endpoint tersebut pada tahap live testing saat kredensial Cloudinary aktif.
- **Konfirmasi yang dibutuhkan:**
  1. Apakah backend juga menyediakan (atau berencana menyediakan) endpoint upload gambar multipart serupa ke Cloudinary untuk **Foto Event** (`events.image_url`) dan **Poster Hero Carousel** (`website_settings.hero_slides`), atau ada endpoint upload media generik (mis. `POST /api/v1/media/upload`) yang mengembalikan `url` Cloudinary sebelum disimpan lewat `PATCH /events/{id}` dan `PUT /website-settings/hero_slides`?
  2. Apakah Multer + magic-byte validation di backend sudah mengizinkan MIME `image/webp` dengan batas ukuran minimal **5 MB**?

---

## 2. Ringkasan Performa SPG pada Daftar Penugasan Event

### Kondisi di Frontend Saat Ini
- Pada halaman **Kelola Event & SPG** (`/superadmin/event`), kartu setiap penugasan SPG di bawah tiap periode event menampilkan ringkasan cepat: **total omzet**, **jumlah pcs terjual**, **jumlah transaksi**, dan **sisa stok booth** (`revenue`, `itemsSold`, `salesCount`, `remainingStockPcs`).
- Endpoint `GET /api/v1/event-assignments` saat ini mengembalikan metadata penugasan (SPG, periode, status, jadwal), belum menyertakan agregasi metrik performa tersebut.

### Opsi Solusi yang Diusulkan
- **Opsi A (Disarankan — hemat request dari FE):** Backend menambahkan objek ringkasan opsional (mis. `performance_summary: { total_revenue, total_items_sold, total_transactions, remaining_stock_pcs }`) langsung pada item `GET /api/v1/event-assignments` (atau melalui query opt-in `?include_summary=true`).
- **Opsi B (Agregasi di FE):** Frontend mengambil data terpisah dari `/api/v1/reports/sales-breakdown` dan `/api/v1/reports/event-stock-utilization` lalu menggabungkannya per `event_period_id` / `user_id` di client. Mohon konfirmasi apakah kedua endpoint report tersebut sudah mendukung granularitas per SPG pada tiap periode event.

---

## 3. Reset Kata Sandi Pengguna Lain oleh Owner (`SUPERADMIN`)

### Kondisi di Frontend & OpenAPI Saat Ini
- Kontrak OpenAPI saat ini mendukung:
  - Pembuatan akun baru oleh Owner dengan `temporary_password` via `POST /api/v1/users` (pengguna wajib ganti sandi saat login pertama).
  - Reset kata sandi mandiri (*self-service*) oleh pengguna via `POST /api/v1/auth/forgot-password` (mengirim tautan reset melalui Brevo) dan `POST /api/v1/auth/reset-password`.
- Belum ada endpoint khusus bagi `SUPERADMIN` untuk memicu reset kata sandi / mengirim ulang tautan reset ke akun staf tertentu dari halaman **Kelola Pengguna** (`/superadmin/pengguna`).

### Perilaku FE Saat Ini & Pertanyaan ke Backend
- Di mode `api`, tombol **Reset Kata Sandi** pada tabel pengguna di `/superadmin/pengguna` saat ini menampilkan panduan agar Owner mengarahkan pengguna terkait menggunakan halaman **`/lupa-kata-sandi`** secara mandiri.
- **Konfirmasi yang dibutuhkan:**
  1. Apakah alur reset sandi untuk staf memang ditetapkan murni *self-service* lewat `/auth/forgot-password`, atau backend akan menambahkan endpoint khusus Owner (mis. `POST /api/v1/users/{id}/reset-password` yang memicu pengiriman email reset Brevo atau menghasilkan `temporary_password` baru + `must_change_password = true`)?
  2. Sebagai catatan kecil konfigurasi environment: route halaman reset sandi di frontend adalah **`/reset-kata-sandi`** (bukan `/reset-password`), sehingga `PASSWORD_RESET_PATH` pada environment backend sebaiknya disetel ke `/reset-kata-sandi`.
