# Frontend — Adis Kirani Bakery (AK Bakery)

> **Live Production App (Vercel):** `https://akbakerycapstone.vercel.app/`  
> **Live Backend API (Vercel `sin1` Singapore):** `https://ak-bakery-backend.vercel.app/api/v1`

Aplikasi web frontend untuk **Adis Kirani Bakery (AK Bakery)**, central kitchen roti, kue, dan snack box berbasis di Depok. Aplikasi ini mencakup **Landing Page publik** (katalog dengan galeri multi-foto, jadwal bazar, pemesanan snack box via WhatsApp, form ulasan, dan asisten AI Chatbot **AKIRA**) serta **tiga portal internal berbasis peran** (**SPG**, **Admin CMS**, dan **Owner / Superadmin**) dalam satu codebase Next.js App Router.

---

## Daftar Isi

1. [Tech Stack](#tech-stack)
2. [Prasyarat & Cara Menjalankan](#prasyarat--cara-menjalankan)
3. [Variabel Lingkungan (.env)](#variabel-lingkungan-env)
4. [Akun Uji Coba (Mode Mock)](#akun-uji-coba-mode-mock)
5. [Struktur Direktori](#struktur-direktori)
6. [Peta Rute & Fitur per Peran](#peta-rute--fitur-per-peran)
7. [Design System & Standar UI/UX](#design-system--standar-uiux)
8. [Integrasi Backend & Mode Data](#integrasi-backend--mode-data)
9. [SEO, Performa (Core Web Vitals), & Keamanan](#seo-performa-core-web-vitals--keamanan)
10. [Deploy ke Vercel](#deploy-ke-vercel)
11. [Verifikasi Sebelum Commit](#verifikasi-sebelum-commit)

---

## Tech Stack

| Kategori | Teknologi | Versi |
| --- | --- | --- |
| Framework | [Next.js](https://nextjs.org/) (App Router, Turbopack, Cache Components) | `16.4.5` |
| UI Runtime | React & React DOM | `19.3.0` |
| Bahasa | TypeScript (`strict`) | `5.x` |
| Styling | Tailwind CSS v4 (`@tailwindcss/turbopack`) + `clsx` + `tailwind-merge` | `4.x` |
| Visualisasi Data | Apache ECharts (`echarts`) | `6.1.0` |
| HTTP Client | Axios (`withCredentials: true`) | `1.21.0` |
| Ikon | Lucide React (`lucide-react`) | `1.69.0` |
| QR Generator Lokal | `qrcode` (tanpa API pihak ke-3) | `1.5.4` |
| Ekspor Laporan | `exceljs` (Excel `.xlsx` multi-sheet) & `jspdf` + `jspdf-autotable` (PDF A4 vektor, lazy-loaded) | terbaru |
| Linter | ESLint 9 + `eslint-config-next` | `9.x` / `16.4.5` |

---

## Prasyarat & Cara Menjalankan

- **Node.js** `>= 20.x` (disarankan Node 22/24 LTS)
- **npm** `>= 10.x`

### 1. Instalasi Dependensi

```bash
cd frontend
npm install
```

### 2. Salin Konfigurasi Environment

```bash
cp .env.example .env.local
```

Sesuaikan nilai di `.env.local` (lihat bagian [Variabel Lingkungan](#variabel-lingkungan-env)). Secara bawaan, `NEXT_PUBLIC_DATA_SOURCE=mock` memungkinkan seluruh halaman publik dan ketiga portal internal diuji langsung tanpa perlu menyalakan server backend.

### 3. Perintah Pengembangan & Produksi

| Perintah | Fungsi |
| --- | --- |
| `npm run dev` | Menjalankan server pengembangan lokal di `http://localhost:3000` (Turbopack) |
| `npm run build` | Memvalidasi TypeScript dan membangun bundle produksi (**40 rute**) |
| `npm run start` | Menjalankan server produksi dari hasil `npm run build` |
| `npm run lint` | Menjalankan pemeriksaan ESLint (termasuk aturan React 19 & Next.js) |
| `npx tsc --noEmit` | Pengecekan tipe TypeScript penuh tanpa menghasilkan file keluaran |

---

## Variabel Lingkungan (.env)

Lihat referensi pada [`.env.example`](./.env.example):

| Variabel | Wajib | Default | Keterangan |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Ya (prod) | `http://localhost:3000` | URL publik situs untuk canonical, Open Graph, JSON-LD, `robots.txt`, dan `sitemap.xml`. Mengaktifkan HSTS & `upgrade-insecure-requests` secara otomatis jika diawali `https://`. |
| `NEXT_PUBLIC_API_URL` | Ya (mode `api`) | `""` | Base URL backend Express lengkap dengan `/api/v1` (mis. `http://localhost:5000/api/v1` atau URL produksi Railway/Render). Juga dipakai otomatis untuk whitelist `connect-src` pada CSP. |
| `NEXT_PUBLIC_WHATSAPP_NUMBER` | Opsional | `628997935662` | Nomor WhatsApp resmi AK Bakery (format internasional tanpa `+`) untuk CTA pemesanan Snack Box & kontak. |
| `NEXT_PUBLIC_DATA_SOURCE` | Ya | `mock` | Sumber data aplikasi: `mock` (data simulasi lengkap offline) atau `api` (terhubung penuh ke backend live tanpa data mock tersangkut). |

---

## Akun Uji Coba (Mode Mock)

Saat `NEXT_PUBLIC_DATA_SOURCE=mock`, halaman `/login` menampilkan panel **Akun demo (mode mock)** dengan pengisian satu klik. Kata sandi seluruh akun demo adalah `password123`:

| Peran | Username | Email | Skenario |
| --- | --- | --- | --- |
| **SPG** | `caitlin.spg` | `caitlin@akbakery.id` | SPG dengan event aktif, transaksi, stok, dan notifikasi kiriman |
| **SPG (Baru)** | `liza.spg` | `liza.spg@akbakery.id` | Simulasi wajib ganti kata sandi saat login pertama (`must_change_password`) |
| **Admin CMS** | `nadia.admin` | `nadia.admin@akbakery.id` | Pengaturan visibilitas konten Landing Page & QR Feedback |
| **Owner (Superadmin)** | `owner.ak` | `owner@akbakery.id` | Akses penuh Overall Dashboard Owner, keuangan, operasional stok/event, referensi, & audit log |

---

## Struktur Direktori

Frontend menggunakan arsitektur **feature-first** di bawah `features/` yang dipisahkan dari routing (`app/`) dan komponen generik (`components/`):

```text
frontend/
├── app/                          # Next.js App Router (40 rute)
│   ├── (public)/                 # Layout publik (Navbar, Footer, Chatbot AKIRA, JSON-LD)
│   │   ├── page.tsx              # Landing Page utama (/)
│   │   ├── event/page.tsx        # Jadwal bazar 7 hari & event selesai (/event)
│   │   └── feedback/             # Form ulasan publik (/feedback) & QR event (/feedback/[code])
│   ├── (internal)/               # Layout noindex untuk autentikasi & 3 portal internal
│   │   ├── login/                # Halaman masuk portal internal (/login)
│   │   ├── lupa-kata-sandi/      # Permintaan tautan reset sandi (/lupa-kata-sandi)
│   │   ├── reset-kata-sandi/     # Pengaturan ulang sandi bertoken (/reset-kata-sandi)
│   │   ├── spg/                  # Portal SPG (/spg, /transaksi, /penjualan, /stok, /jadwal, /notifikasi)
│   │   ├── admin/                # Portal Admin CMS (/admin, /produk, /snackbox, /event, /testimoni, /hero, /pengaturan)
│   │   └── superadmin/           # Portal Owner (/superadmin, /keuangan/*, /event, /stok, /produk, /snackbox, /hero, /testimoni, /faq, /referensi, /pengguna, /audit-log, /pengaturan)
│   ├── globals.css               # Design tokens (Tier 1 & 2), light-only color-scheme, utilitas tipografi, animasi, & custom <select>
│   ├── layout.tsx                # Root layout, metadata SEO/OG/Twitter, viewport light-only, SplashScreen, RouteProgressBar
│   ├── robots.ts                 # Aturan crawler (/robots.txt)
│   └── sitemap.ts                # Peta situs dinamis (/sitemap.xml)
├── components/
│   ├── seo/                      # LocalBusinessJsonLd (Schema.org Bakery & WebSite + sameAs/hasMap)
│   ├── shared/                   # Section, EmptyState, SplashScreen, RouteProgressBar, ScrollToTop, SnapCarousel
│   └── ui/                       # Primitif UI reusable (SafeImage, BrandLogo, PaginationBar, SearchableSelect, ConfirmPulseButton, SmoothExpand, IconCrossfade, ExpandableFilterChips, AnimatedNumber, EChartsBox, InfoPopover, Tabs, Tooltip, VisibilitySwitch, Skeleton, dll.)
├── config/                       # Konfigurasi global (site.ts, fonts.ts, navigation.ts)
├── features/
│   ├── landing/                  # Hero Arch Carousel, Bento Best Sellers, Katalog (+ Lightbox multi-foto), Event, Testimoni, Lokasi, Sosial, Footer
│   ├── snackbox/                 # Paket & custom builder Snack Box + generator pesan WhatsApp
│   ├── events/                   # Kalender 7 hari (H-1..H+5), timeline periode, kartu event selesai
│   ├── feedback/                 # Form ulasan publik & tied-to-event + pembuat poster QR lokal
│   ├── chatbot/                  # Launcher top-layer popover AKIRA, parser Markdown aman, error boundary
│   ├── auth/                     # AuthShell, Login (+ first-login password), Forgot/Reset Password, Self-Profile API, PasswordChecklist
│   ├── spg/                      # SpgStore, POS kasir, riwayat transaksi, stok booth, jadwal, konfirmasi kiriman, profil + edit diri
│   ├── admin/                    # AdminStore, pengelolaan visibilitas konten Landing Page, QR Event/Publik, & pengaturan akun
│   └── superadmin/               # SuperadminStore, DataTable, ConfirmActionDialog, EntityGalleryModal, CRUD seluruh entitas & Master Referensi
│       ├── dashboard/            # Overall Dashboard Owner (5 KPI, 5 mode filter periode, 4 tab ECharts, drill-down, forecast)
│       └── lib/finance-export/   # Penyusun & pengekspor Laporan Keuangan PDF & Excel (tersambung agregasi server-side)
├── lib/                          # api-client.ts (Axios), env.ts, format.ts, cn.ts
├── public/
│   ├── images/                   # Aset WebP teroptimasi (brand/, hero/, products/, best/, mascots/)
│   └── shapes/                   # Mask SVG brand (seal.svg, brush.svg)
├── catatan-backend.md            # Log sinkronisasi & kontrak integrasi FE ↔ BE
└── next.config.ts                # Konfigurasi Next.js, optimasi paket/gambar, & OWASP security headers
```

---

## Peta Rute & Fitur per Peran

### 1. Halaman Publik (`(public)`)
- **`/` (Landing Page):**
  - **Hero Arch Window Carousel** dengan pratinjau slide berikutnya (tampil dengan placeholder logo AK Bakery grayscale bila belum ada poster aktif).
  - **Best Sellers** bergaya *Asymmetric Bento Grid* + **Katalog Produk** dengan 12 produk per halaman, filter chip kategori ekspandabel (`ExpandableFilterChips`), pengelompokan kategori adaptif, **pagination ber-ellipsis (`PaginationBar`)** URL-synced (`/?kategori=<nama>#katalog`), serta **Lightbox Galeri Multi-Foto (`ProductGalleryThumb`)** saat foto produk diklik.
  - **Event Selesai** lengkap dengan overlay produk terlaris per event.
  - **Testimoni** dengan rating bintang 1–5 dan asal instansi (`organization`).
  - **Snack Box Builder & Paket:** mendukung pemilihan paket siap pesan maupun racik custom (saling eksklusif), dilengkapi modal syarat & ketentuan (min. 100 box untuk antar kurir, < 100 box ambil di AK Kitchen, maks. 500 box, > 200 box maks. H-2, < 100 box bisa H-1) serta form nama/instansi, jumlah box, tanggal acara, dan metode bayar menuju WhatsApp.
  - **Lokasi AK Kitchen** (tautan Google Maps resmi), tautan resmi media sosial & ojek online (**Instagram, TikTok, YouTube, GoFood, GrabFood, Shopee**), footer lengkap (termasuk akses ke Portal Internal), dan **Asisten AI AKIRA** (top-layer popover dengan animasi popping & parser Markdown aman tanpa `dangerouslySetInnerHTML`).
- **`/event`:** Kalender 7 hari (`H-1` + hari ini + `H+5`), detail riwayat keikutsertaan berbentuk timeline (`event_periods`), serta daftar event selesai terpaginasi ber-ellipsis.
- **`/feedback` & `/feedback/[code]`:** Formulir ulasan publik (pilihan *"Tahu AK Bakery dari mana?"*: event aktif, media sosial, website, lainnya) dan formulir ulasan terikat event via kode QR (asal event terisi otomatis).

### 2. Autentikasi & Profil Mandiri (`(internal)`)
- **`/login`:** Layout split 2 kolom pada desktop dan 1 kolom ringkas pada mobile. Mendukung alur wajib ganti kata sandi saat login pertama (`must_change_password = true`) lengkap dengan `PasswordChecklist` real-time.
- **`/lupa-kata-sandi` & `/reset-kata-sandi`:** Permintaan dan penyelesaian reset kata sandi bertoken sekali pakai (berlaku 30 menit) dengan pesan status netral agar tidak membocorkan status akun. Setelah logout dari peran mana pun, pengguna selalu diarahkan kembali ke `/login`.
- **Edit Profil Sendiri (`GET/PATCH /users/me`):** Tersedia di seluruh portal internal (**SPG**, **Admin**, dan **Superadmin**) untuk memperbarui nama lengkap, email, nomor telepon (*auto-chunking*), dan alamat dengan sinkronisasi sesi real-time.

### 3. Portal SPG (`/spg/*`)
Dirancang untuk kecepatan operasional di booth (bottom navigation bar + tombol `+` melayang di mobile; sidebar tetap di tablet/desktop), dengan pagination di seluruh daftar panjang:
- **`/spg`:** Ringkasan event aktif, angka item terjual & omzet harian (`AnimatedNumber`), tab riwayat transaksi & produk terjual.
- **`/spg/penjualan`:** Antarmuka POS cepat dengan pencarian, filter chip kategori, keranjang belanja, pemilihan metode bayar (Tunai dengan kalkulator kembalian opsional, QRIS, Transfer), serta input opsional nama & WhatsApp pembeli.
- **`/spg/transaksi`:** Riwayat transaksi per hari selama event dengan panel rincian struk yang dapat diekspansi (`SmoothExpand`).
- **`/spg/stok`:** Sisa stok real-time vs. stok awal + tambahan stok masuk hari ini, riwayat mutasi, dan penandaan stok menipis.
- **`/spg/jadwal`:** Daftar seluruh penugasan event SPG dengan chip tanggal bergaya kalender.
- **`/spg/notifikasi`:** Konfirmasi penerimaan kiriman stok dari AK Kitchen (Terima Sesuai atau Lapor Selisih dengan catatan).
- **Profil, Edit Diri, & Ganti Sandi (`ProfileDialog`):** Detail akun, ubah profil mandiri, ganti kata sandi dengan `PasswordChecklist`, dan konfirmasi logout.

### 4. Portal Admin CMS (`/admin/*`)
Fokus murni pada manajemen visibilitas konten Landing Page (sidebar desktop + burger menu drawer di mobile) dengan pagination seragam pada seluruh daftar:
- **`/admin` & `/admin/produk`:** Toggle visibilitas produk (konfirmasi tambahan bila menyembunyikan produk Terlaris).
- **`/admin/snackbox`:** Toggle visibilitas Paket Snack Box dan Isian Snack Box.
- **`/admin/event`:** Toggle visibilitas event (operasional event tetap berjalan meski disembunyikan dari publik) serta pembuatan & cetak poster **QR Event** (`/feedback/[code]`).
- **`/admin/testimoni`:** Peninjauan & pengaturan visibilitas ulasan pelanggan + generator poster **QR Publik** (`/feedback`).
- **`/admin/hero`:** Pengelolaan urutan dan visibilitas poster carousel Hero.
- **`/admin/pengaturan`:** Profil akun Admin, ubah profil mandiri, ubah kata sandi, dan logout.

### 5. Portal Owner / Superadmin (`/superadmin/*`)
Navigasi sidebar bersarang (nested dropdown) yang diurutkan berdasarkan prioritas kerja Owner (**Dashboard → Keuangan → Event & Stok → Katalog & CMS → Sistem**), dengan dialog konfirmasi pratinjau perubahan (`ConfirmActionDialog`) untuk aksi krusial:
- **`/superadmin` (Overall Dashboard Owner):**
  - **5 Kartu KPI** dalam 2 wadah grup (*Keuangan: Arus Kas & Estimasi Laba Usaha*; *Produk & Snackbox*) + 1 kartu mandiri (*Kepuasan Pelanggan*), lengkap dengan `AnimatedNumber`, `InfoPopover`, dan judul 1 baris sejajar ikon.
  - **Filter Periode 5 Mode** saling eksklusif (*Bulan Ini*, *3 Bulan*, *Tahun*, *Semua*, *Kustom* dengan validasi maks. `1.826` hari).
  - **4 Tab Analitik ECharts:** *Keuangan* (Arus Kas + Drill-Down), *Produk & Snack Box* (Pareto + Matriks Kuadran + Riwayat Harga), *Ulasan Pelanggan* (Rating & Sentimen), dan *Prediksi Produksi* (Proyeksi pekan depan khusus Transmart + rentang aman P10–P90 + ekspor CSV).
- **`/superadmin/keuangan/pemasukan`:**
  - Pencatatan penjualan multi-item (gabungan Katalog, Paket Snack Box, maupun Item Custom + estimasi HPP, dengan dropdown `SearchableSelect` untuk pencarian cepat), **input jam transaksi WIB opsional** (`timing_basis: "EXACT"` bila diisi, `DATE_ONLY` bila kosong), **pemilih kondisional Cabang Transmart (`branch_id`)**, **Event & Periode (`period_id`)**, serta **Kategori Pemasukan dinamis** saat mode Non-Penjualan (`NON_SALE`).
  - Dilengkapi **Filter Periode Waktu terpadu** (`Semua`, `Mingguan`, `Bulanan`, `Tahunan`, `Kustom`) langsung pada tabel (terhubung ke parameter server `from_date`/`to_date`), pratinjau Struk Penjualan, **Koreksi transaksi (`PATCH /sales/{id}` & `PATCH /incomes/{id}`)**, serta pembatalan audit-safe (*Void*) dengan alasan wajib.
- **`/superadmin/keuangan/pengeluaran`:** Pencatatan pengeluaran operasional dengan **Filter Periode Waktu terpadu**, `SearchableSelect` untuk kategori/event/cabang, **Metode Bayar** (`Transfer`, `Tunai`, `QRIS`), **Cakupan Biaya** (*Umum / Central Kitchen*, *Event Booth*, atau *Cabang Transmart*), **Koreksi (`PATCH /expenses/{id}`)**, serta pembatalan *Void*.
- **Ekspor Laporan Keuangan (PDF & Excel `.xlsx`):** Tersedia di Dashboard, Pemasukan, dan Pengeluaran (periode **Mingguan, Bulanan, Tahunan, Kustom**). Pada mode `api`, angka ringkasan utama, breakdown kanal, dan kategori biaya direkonsiliasi langsung dengan endpoint agregasi server-side (`/reports/financial-summary`, `/reports/sales-breakdown`, `/reports/product-sales`).
- **`/superadmin/event`:** CRUD Event, tambah & **ubah periode event (`PATCH /event-periods/{id}`)**, penugasan SPG beserta **pengaturan & edit rentang shift harian (`PATCH /event-assignments/{id}`)**, generator QR Event, serta tombol pintasan **`Atur Stok Harian`** langsung ke `/superadmin/stok?period=<id>`.
- **`/superadmin/stok` (Stok Harian & Konfirmasi SPG):**
  - **Filter 2-Tahap Searchable (`Event` → `Periode Event`)** agar Owner memilih event terlebih dahulu lalu memilih periode event yang sesuai tanpa tercampur.
  - **Alur 1 Halaman Terpadu:** Panel *Perlu Tindakan (Selisih & Menunggu)* tampil langsung di atas tabel stok harian sekaligus tombol aksi inline pada baris produk yang terdampak, sehingga Owner tidak perlu berpindah tab untuk menyelesaikan selisih atau mengonfirmasi kiriman.
  - **Pemisahan Tegas *Selesaikan Selisih* (1-Klik) vs *Opname Fisik*:** `Selesaikan Selisih` langsung menyetujui jumlah fisik laporan SPG dan menerima stok ke booth dalam 1 langkah (`revise` → `confirm`), sedangkan `Opname Fisik` khusus untuk penyesuaian stok yang sudah diterima dan otomatis mengarahkan ke *Selesaikan Selisih* bila masih ada selisih SPG agar stok tidak tercatat ganda.
  - **Mode Fokus Periode dengan Strip Chip Hari Pelaksanaan (`Hari 1`, `Hari 2`, …)** dan fitur **Kirim Stok Multi-Produk** (`POST /stock-deliveries`, dengan `SearchableSelect` untuk event/periode/produk) + tombol 1-klik **Salin daftar produk dari hari sebelumnya**, **Konfirmasi Owner**, **Pindah Tanggal Target / Reschedule**, **Pembatalan**, dan **Riwayat Mutasi Stok**.
- **`/superadmin/produk` & `/superadmin/snackbox`:** CRUD penuh dengan unggah WebP otomatis (maks. 5 MB), **Galeri Multi-Foto (`EntityGalleryModal`)** (tambah banyak foto, pilih Foto Utama, ubah urutan, hapus foto), serta modal **Riwayat Harga & HPP Produk** (`GET /products/{id}/price-histories`) dan **Riwayat Versi Paket Snack Box** (`GET /snackboxes/{id}/versions`).
- **`/superadmin/hero`, `/testimoni`, `/faq`:** Manajemen poster carousel, moderasi ulasan + QR Publik, dan CRUD FAQ lengkap dengan tombol **Retry / Sinkronkan Antrean** RAG (`sync-jobs`).
- **`/superadmin/referensi` (Master Referensi):** 5 tab terpusat dengan konfirmasi audit untuk mengelola **Kategori Produk**, **Kategori Pengeluaran** (beserta klasifikasi laporan keuangan `report_treatment`), **Kategori Pemasukan** (`OTHER_REVENUE` / `CAPITAL`), **Mitra & Cabang Konsinyasi**, serta **Kanal Penjualan** (`EVENT`, `CONSIGNMENT`, `ONLINE`, `DIRECT`).
- **`/superadmin/pengguna`, `/audit-log`, `/pengaturan`:** CRUD pengguna + reset kata sandi via email, pelacakan **Audit Log** dengan filter server-side (`actor_id`, `entity_type`, `action`, `from_date`, `to_date`), sort khusus kolom `Waktu (WIB)`, diff perubahan sebelum/sesudah, dan pengaturan profil, nomor WhatsApp dinamis, serta kata sandi Owner.

---

## Design System & Standar UI/UX

### Palet Warna, Permukaan, & Proteksi Light Mode (`app/globals.css`)
- **Explicit Light Mode Only:** `:root, html` mendeklarasikan `color-scheme: light only;` dan `viewport` di `app/layout.tsx` menetapkan `colorScheme: "light"` agar kontrol native browser (datepicker, select, scrollbar) serta *Force Dark Mode* di browser mobile tidak merusak palet hangat AK Bakery.
- **Surface A (Landing Page):** Latar hangat `--color-surface` (`#fffbe6` Cream), teks utama `--color-ink` (`oklch(0.2 0 0)`), teks sekunder `--color-muted` (`#525252`).
- **Surface B (Portal Internal & Auth):** Latar tenang `--color-surface-app` (`#faf9f5` Canvas) dengan kartu `--color-surface-card` (`#ffffff`) dan permukaan sekunder `--color-surface-subtle` (`#efefef`).
- **Aksen Brand & Semantik:**
  - Primary: Maroon (`#9a1d22`, hover `#7f161b`)
  - Secondary / Info: Teal (`#355d67`, hover `#294952`)
  - Warning / Highlight: Gold (`#e0a03f`) & Butter (`#fff4b3`)
  - Success: Forest (`#1f6f4a`)
  - Danger: Crimson (`#b42318`)

### Tipografi (`config/fonts.ts`)
- **Display (`Cinzel`, 600):** Judul Hero & judul seksi Landing Page (`type-hero`, `type-display`).
- **Heading & Body (`Lato`, 400/700):** Seluruh UI, heading kartu, tabel, form, dan angka KPI (`tabular-nums`).
- **Script Aksen (`Caveat`, 600):** Aksen editorial selektif (`preload: false` agar tidak menghambat LCP).

### Primitif Interaksi & Aksesibilitas
- **Fitts's Law & WCAG 2.2 AA:** Seluruh elemen interaktif memakai kelas `.hit-target` (`min-block-size: 44px; min-inline-size: 44px`), fokus keyboard jelas, dan dukungan penuh `prefers-reduced-motion: reduce`.
- **Component Stability:** Tidak ada efek `active:scale` yang menggeser kotak luar tombol; tombol konfirmasi memakai `ConfirmPulseButton` (*pulse-to-confirm* 1 kali non-looping).
- **Transisi Halus:** `SmoothExpand` (CSS Grid `0fr -> 1fr`), `IconCrossfade` (transisi blur antar ikon), `.dialog-stage` (modal native `<dialog>`), `RubberBandContainer`, `PaginationBar` (ber-ellipsis maksimal 7 slot), serta kustomisasi `<select>` modern berbasis `@supports (appearance: base-select)` + `@starting-style`.
- **Fallback Gambar Konsisten (`SafeImage`):** Seluruh gambar kosong atau gagal muat otomatis menampilkan emblem **logo AK Bakery grayscale** (tidak pernah ikon gambar dicoret) dan animasi *reveal with mask* saat gambar selesai dimuat.
- **Format Input Ramah Kognitif:** Nominal Rupiah otomatis diformat dengan pemisah titik ribuan dan nomor telepon otomatis diformat per 4 digit termasuk saat di-paste.

---

## Integrasi Backend & Mode Data

- **Cakupan OpenAPI:** **147 dari 170 endpoint** pada `backend/openapi.json` telah tersambung di frontend (23 sisanya adalah endpoint internal server/DS/health dan monitoring transkrip chat AI).
- **Isolasi Zero Mock Leak:** Saat `NEXT_PUBLIC_DATA_SOURCE=api`, seluruh layout SSR internal dan state store terinisialisasi kosong (`[]` / `{}`) lalu diisi 100% dari backend — tidak ada data/kategori mock yang bocor ke tampilan produksi.
- **Axios Client ([`lib/api-client.ts`](./lib/api-client.ts)):** Mengirim `withCredentials: true` (cookie sesi HttpOnly `ak_session` & `ak_chat_session`), header `X-Requested-With: XMLHttpRequest`, header wajib `Idempotency-Key` pada mutasi transaksi & pengiriman stok (`POST /sales`, `/incomes`, `/expenses`, `/stock-deliveries`), serta `version` untuk optimistic locking (`STALE_VERSION`, `INSUFFICIENT_STOCK`, `IDEMPOTENCY_CONFLICT`).
- **Upload Media WebP ([`features/superadmin/lib/image-webp.ts`](./features/superadmin/lib/image-webp.ts) & [`media-upload.ts`](./features/superadmin/lib/media-upload.ts)):** Gambar otomatis dikonversi di browser menjadi WebP terkompresi (batas maks. 5 MB) lalu dikirim via `multipart/form-data` ke Cloudinary melalui `/media/upload`, `/products/{id}/images`, dan `/snackboxes/{id}/images`.
- **Log Kontrak Integrasi:** Detail seluruh catatan integrasi FE ↔ BE terdokumentasi di [`catatan-backend.md`](./catatan-backend.md).

---

## SEO, Performa (Core Web Vitals), & Keamanan

### SEO & Structured Data
- Metadata root ([`app/layout.tsx`](./app/layout.tsx)) menyediakan `title.template`, deskripsi, kata kunci lokal, Open Graph (dengan gambar hero 1200×630), Twitter Card (`summary_large_image`), dan canonical URL.
- Schema.org JSON-LD `@graph` ([`components/seo/local-business-json-ld.tsx`](./components/seo/local-business-json-ld.tsx)) memublikasikan entitas `Bakery` + `WebSite` lengkap dengan alamat AK Kitchen, pin `hasMap`, tautan resmi `sameAs`, kontak WhatsApp, logo, rentang harga, dan area layanan; halaman `/event` menambahkan `BreadcrumbList` JSON-LD.
- [`app/robots.ts`](./app/robots.ts) memblokir crawler dari seluruh rute autentikasi, portal internal (`/spg`, `/admin`, `/superadmin`), dan tautan feedback bertoken (`/feedback/`), sementara [`app/sitemap.ts`](./app/sitemap.ts) mendaftarkan rute publik utama (`/`, `/event`, `/feedback`).

### Performa & Core Web Vitals
- `experimental.optimizePackageImports: ["lucide-react", "echarts"]`, `compress: true`, dan `images.formats: ["image/avif", "image/webp"]` dengan `minimumCacheTTL: 86400` di [`next.config.ts`](./next.config.ts).
- Prioritas LCP eksplisit (`priority`, `fetchPriority="high"`, `decoding="sync"`) pada gambar Hero serta `decoding="async"` pada gambar di bawah lipatan (`SafeImage`).
- CSS `.cv-auto` (`content-visibility: auto; contain-intrinsic-size: auto 560px`) diterapkan pada seksi di bawah Hero agar browser melewati layout/paint konten di luar layar saat render awal.
- Inisialisasi ECharts ditunda melalui `ResizeObserver` hingga dimensi kontainer non-nol (`EChartsBox`), serta panel Chatbot AKIRA dan pustaka ekspor PDF/Excel di-load secara dinamis (`next/dynamic` / `import()`) hanya saat dibutuhkan.

### Keamanan Frontend
- **HTTP Security Headers ([`next.config.ts`](./next.config.ts)):** `Content-Security-Policy` (dinamis mengikuti `NEXT_PUBLIC_API_URL`, mengizinkan `res.cloudinary.com`, melarang `object-src` & `frame-ancestors`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `poweredByHeader: false`, serta `Strict-Transport-Security` + `upgrade-insecure-requests` otomatis saat berjalan di produksi HTTPS.
- **No-Store untuk Rute Sensitif:** `Cache-Control: no-store, max-age=0` diterapkan pada `/login`, `/lupa-kata-sandi`, `/reset-kata-sandi`, dan seluruh rute `/spg/*`, `/admin/*`, `/superadmin/*`.
- **Anti-XSS & Safe Links:** Output Markdown chatbot dirender murni sebagai elemen React dengan whitelist protokol URL aman (`https:`, `http:`, `mailto:`, `tel:`), seluruh tautan eksternal `target="_blank"` dilengkapi `rel="noopener noreferrer"`, dan JSON-LD meng-escape `<` menjadi `\u003c`.

---

## Deploy ke Vercel

Aplikasi frontend telah di-deploy ke **Vercel (Hobby / Free Tier)** secara terpisah dari backend Express di Vercel Serverless (`sin1` Singapore):

- **Live Production URL:** `https://akbakerycapstone.vercel.app/`
- **Backend API Terhubung:** `https://ak-bakery-backend.vercel.app/api/v1`

Panduan deploy ulang / konfigurasi environment di Vercel:

1. Import repositori di dashboard Vercel dan atur **Root Directory** ke `frontend`.
2. Tambahkan Environment Variables berikut (Environment: *Production* & *Preview*):
   - `NEXT_PUBLIC_DATA_SOURCE=api`
   - `NEXT_PUBLIC_API_URL=https://ak-bakery-backend.vercel.app/api/v1`
   - `NEXT_PUBLIC_SITE_URL=https://akbakerycapstone.vercel.app`
   - `NEXT_PUBLIC_WHATSAPP_NUMBER=628997935662`
3. Pastikan backend mengizinkan domain Vercel tersebut pada `CORS_ORIGIN` (dengan `credentials: true`) dan menyetel cookie sesi dengan `SameSite=None; Secure` (lintas domain HTTPS).

---

## Verifikasi Sebelum Commit

Jalankan tiga pemeriksaan berikut di dalam folder `frontend/` sebelum melakukan commit atau merge:

```bash
cd frontend
npx tsc --noEmit
npm run lint
npm run build
```

Pastikan seluruh pemeriksaan lolos dengan **0 error** dan seluruh **40 rute** Next.js terkompilasi tanpa peringatan.
