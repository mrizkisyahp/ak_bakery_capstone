# Sistem Digital Adiskirani Bakery (AK Bakery)

> **Capstone Project — Program Asah 2026** (Dicoding Indonesia × GoTo)  
> **ID Tim:** `A26-CS062` | **Mitra UMKM:** Adiskirani Bakery (Depok)  
> **Judul Use Case:** *Penguatan Pemasaran B2B dan Optimalisasi Pengelolaan Keuangan serta Analisis Penjualan pada Adiskirani Bakery*

---

## Daftar Isi

1. [Ringkasan Proyek & Masalah UMKM](#1-ringkasan-proyek--masalah-umkm)
2. [Status Deployment & Tautan Layanan](#2-status-deployment--tautan-layanan)
3. [Arsitektur Sistem](#3-arsitektur-sistem)
4. [Fitur Utama & Hasil per Divisi](#4-fitur-utama--hasil-per-divisi)
5. [Keterbatasan Data & Batasan Sistem](#5-keterbatasan-data--batasan-sistem)
6. [Tech Stack](#6-tech-stack)
7. [Struktur Repositori (Monorepo)](#7-struktur-repositori-monorepo)
8. [Dokumentasi per Modul](#8-dokumentasi-per-modul)
9. [Panduan Menjalankan Proyek Secara Lokal](#9-panduan-menjalankan-proyek-secara-lokal)
10. [Ringkasan Pengujian & Verifikasi Kualitas](#10-ringkasan-pengujian--verifikasi-kualitas)
11. [Tim Pengembang](#11-tim-pengembang)
12. [Alur Kerja Git](#12-alur-kerja-git)

---

## 1. Ringkasan Proyek & Masalah UMKM

**Adiskirani Bakery (AK)** adalah UMKM central kitchen roti, kue, dan *snack box* berbasis di Depok yang telah beroperasi lebih dari 5 tahun dengan 5 karyawan tanpa outlet fisik. Operasional AK berfokus pada pasar **B2B** (konsinyasi di **9 cabang Transmart** serta pengadaan *snack box* dan bazar **Event** instansi/perusahaan) dan pasar **B2C** (pesanan langsung melalui WhatsApp dan platform pesan-antar makanan online).

Sebelum sistem ini dikembangkan, operasional Adiskirani Bakery menghadapi tiga kendala utama:
1. **Belum memiliki Landing Page portofolio & katalog resmi:** Informasi produk, paket *snack box*, jadwal bazar, dan testimoni pelanggan belum terpusat sehingga calon mitra B2B maupun pelanggan B2C harus menanyakan informasi secara manual melalui WhatsApp.
2. **Pencatatan transaksi dan keuangan masih manual & tersebar:** Riwayat penjualan konsinyasi tersimpan di ratusan file PDF invoice, penjualan event dicatat manual per kegiatan, dan pengeluaran dicatat terpisah pada buku/ekspor *Cash Book*, sehingga rekap arus kas dan estimasi laba harus dihitung ulang secara manual.
3. **Belum memiliki Dashboard Analitik & Peramalan Penjualan:** Pemilik usaha belum memiliki tampilan terpadu untuk mengevaluasi produk terlaris (Pareto), performa cabang/event, struktur biaya, serta proyeksi permintaan mingguan sebagai bahan pertimbangan kuota produksi.

Proyek ini membangun **sistem digital terintegrasi** untuk **Pemilik (`SUPERADMIN`)**, **Admin CMS (`ADMIN`)**, **SPG Event (`SPG`)**, serta **calon pelanggan B2B dan B2C**.

---

## 2. Status Deployment & Tautan Layanan

Seluruh layanan inti sistem telah di-deploy dan dapat diakses secara online:

| Layanan / Modul | Platform | Status | Tautan Akses |
|---|---|---|---|
| **Aplikasi Web (Frontend Next.js)** | Vercel | **Live Online** | `https://akbakerycapstone.vercel.app/` |
| **Backend REST API (Express.js)** | Vercel Serverless (`sin1` Singapore) + Neon PostgreSQL 17 + Upstash Redis | **Live Online** | Base URL: `https://ak-bakery-backend.vercel.app` <br> Health Check: `https://ak-bakery-backend.vercel.app/api/v1/health/live` |
| **AI Service (FastAPI)** | Hugging Face Spaces (Docker SDK) | **Live Online** | Base URL: `https://rizsd21-ak-bakery-ai-service.hf.space` <br> Swagger UI: `https://rizsd21-ak-bakery-ai-service.hf.space/docs` <br> Health Check: `https://rizsd21-ak-bakery-ai-service.hf.space/health` |
| **Dashboard Analitik (Streamlit)** | Streamlit Community Cloud | **Live Online** | `https://adiskiranibakerydashboard.streamlit.app/` |

> **Catatan Akses:** Landing Page publik di Frontend dapat langsung dicoba tanpa login. Untuk pengujian portal internal oleh asesor, gunakan akun demo pada tabel di bawah ini (gunakan browser **Chrome/Edge mode normal**, bukan mode penyamaran/Incognito). Kunci `X-API-Key` untuk endpoint `/api/v1/*` AI Service tetap diberikan melalui kanal terbatas (tidak dipublikasikan di repositori). Endpoint publik AI Service (`/` redirect ke `/docs` dan `/health`) serta health check Backend (`/api/v1/health/live`) dapat dicek langsung melalui browser.

### Akun Demo Portal Internal (Akses Asesor)

Halaman masuk portal internal: `https://akbakerycapstone.vercel.app/login`

| Peran (Role) | Email | Username | Password |
|---|---|---|---|
| **Owner (`SUPERADMIN`)** | `akbakery@gmail.com` | `akbakery_owner` | `password123` |
| **Admin Konten (`ADMIN`)** | `admin.demo@adiskiranibakery.id` | `akbakery_admin` | `password123` |
| **SPG Event (`SPG`)** | `spg.demo@adiskiranibakery.id` | `akbakery_spg` | `password123` |

> **Catatan Fitur Lupa Kata Sandi (*Forgot Password*):** Fitur pengiriman email reset kata sandi telah **berfungsi penuh secara *live*** (terintegrasi dengan **Brevo**) dan email tautan reset benar-benar terkirim ke kotak masuk **Gmail** tujuan (periksa juga folder *Spam* / *Promosi* bila belum terlihat di kotak masuk utama). Untuk menguji alur *forgot password* secara langsung, asesor dapat menambahkan akun uji dengan alamat Gmail pribadi melalui menu **Sistem → Pengguna** pada portal **Owner (`SUPERADMIN`)**, lalu mencoba fitur **Lupa kata sandi?** di halaman login.

---

## 3. Arsitektur Sistem

```mermaid
flowchart LR
    U["Pengunjung Publik & Staf (Superadmin, Admin, SPG)"] --> FE["Frontend Web Live (Next.js 16 on Vercel)"]
    FE -->|"REST API /api/v1/* (Axios + Cookie HttpOnly)"| BE["Backend API Live (Express 5 on Vercel sin1)"]

    BE --> PG["Neon PostgreSQL 17 (49 Migrasi SQL / 41 Tabel)"]
    BE --> EXT["Layanan Pendukung (Upstash Redis, Cloudinary, Brevo)"]

    BE -->|"HTTP + X-API-Key"| AI["AI Service Live (FastAPI on Hugging Face Spaces)"]
    AI --> RAG["Chatbot RAG (Calibrated LinearSVC + DomainChecker + Qdrant + BAAI/bge-m3 + LLM)"]
    AI --> FC["Sales Forecasting (Adaptive50+Ridge .joblib)"]

    DS["Data Science ETL (258 PDF Transmart + Event + Cash Book)"] --> REL["11 Tabel Relasional CSV + Dataset Forecasting"]
    REL -->|"db:import:ds"| PG
    REL --> ST["Dashboard Analitik Live (Streamlit Cloud - 4 Halaman)"]
    FC -.->|"Live API / Bundle Lokal"| ST
```

---

## 4. Fitur Utama & Hasil per Divisi

### 4.1 AI Full-Stack (`frontend/` & `backend/`)
- **Landing Page Publik (`/`, `/event`, `/feedback`, `/feedback/[code]`):** Hero Arch Carousel, Best Sellers Bento Grid, Katalog Produk terfilter, Snack Box Paket & Custom Builder dengan generator pesan WhatsApp (tanpa checkout langsung), kalender jadwal event 7 hari, form ulasan publik & QR event, metadata SEO/JSON-LD, serta widget popup **Asisten AI AKIRA**.
- **Autentikasi & RBAC 3 Peran (`SUPERADMIN`, `ADMIN`, `SPG`):** Hashing `Argon2id`, cookie sesi `HttpOnly`, proteksi CSRF/Origin, rate limiter terdistribusi (`ioredis` / Upstash Redis REST), alur wajib ganti sandi pertama (`must_change_password`), serta reset kata sandi bertoken via **Brevo**.
- **Portal SPG (`/spg/*`):** POS kasir booth (Tunai/QRIS/Transfer), riwayat transaksi per event, monitoring stok harian booth, jadwal penugasan, dan konfirmasi penerimaan kiriman stok dari AK Kitchen.
- **Portal Admin CMS (`/admin/*`):** Pengaturan visibilitas konten Landing Page (produk, snack box, event, hero, testimoni) tanpa akses ubah harga/HPP, serta generator poster QR Feedback lokal.
- **Portal Owner / Superadmin (`/superadmin/*`):**
  - **Overall Dashboard Owner:** 5 kartu KPI (Arus Kas, Estimasi Laba Usaha, Produk & Snack Box, Kepuasan Pelanggan), filter 5 mode periode, dan **4 tab ECharts** (*Keuangan*, *Produk & Snack Box*, *Ulasan Pelanggan*, *Prediksi Produksi*).
  - **Keuangan & Laporan:** Pencatatan pemasukan multi-item (Event/Transmart/Custom) & pengeluaran terkategori, `Idempotency-Key`, pembatalan audit-safe (*VOID*) atomik, laporan snapshot `REPEATABLE READ`, serta ekspor **PDF & Excel (`.xlsx`)**.
  - **Manajemen Operasional & Sistem:** CRUD katalog + histori harga/HPP otomatis, unggah gambar WebP ke **Cloudinary**, pengiriman stok event, manajemen FAQ tersinkronisasi ke AI Service (outbox `sync_jobs`), manajemen pengguna, dan **Audit Log**.
- **Kontrak API & Integrasi Lintas Tim:** Spesifikasi OpenAPI 3.0.3 pada [`backend/openapi.json`](backend/openapi.json) (**124 path / 170 operasi**), 4 endpoint ekspor dataset kurasi bebas PII (`/api/v1/ds/*`), dan proxy peramalan (`POST /api/v1/forecasts/demand`).

### 4.2 Next-Gen AI (`ai-service/` & `model-dev/`)
- **Model 1 — Klasifikasi Intent & Chatbot RAG (`POST /api/v1/chat`, `/api/v1/faq/sync`, `/api/v1/faq/{faq_id}`):**
  - **Intent Classifier:** `CalibratedClassifierCV(cv=5, LinearSVC)` + TF-IDF `(1, 2)` + preprocessing bahasa Indonesia (**Sastrawi**), dilatih pada 2.000 pesan seimbang 4 kelas (`product_inquiry`, `ordering`, `complaint`, `other`; split 70/15/15). Mencapai **Test Accuracy `95,33%`** dan **Test Macro F1 `0,9532`** (threshold `0,70` pada `IntentRouter` → **Accepted Accuracy `98,19%`**, fallback rate `7,67%`).
  - **RAG & Domain Guard:** Embedding `BAAI/bge-m3` (1024 dimensi via Gonka Broker) + vector database **Qdrant** (`adiskirani_faq`, filter `is_active = true`, threshold `0,70`), normalisasi alias merek (`Adiskirani`, `Adis Kirani`, `AK Bakery`, `AK Kitchen`) pada `TextPreprocessor`, `FAQRetriever`, `FAQService`, `DomainChecker`, dan `ResponseGenerator`, serta LLM kompatibel OpenAI (DeepSeek / Gonka).
  - **Verifikasi Pembatasan Domain:** Lulus uji *live* **10/10 pertanyaan di luar konteks (`HTTP 200`)** pada endpoint produksi Hugging Face Spaces tanggal 15 Desember 2026 dengan penolakan sopan yang konsisten.
  - *Catatan cakupan:* Fitur Chatbot RAG dikembangkan untuk memenuhi checklist teknis track Next-Gen AI (diperluas sejak Project Plan), bukan permintaan fitur awal owner.
- **Model 2 — Consignment Sales Forecasting Transmart (`POST /api/v1/forecast`):**
  - Membandingkan **17 kandidat model** (baseline naive/median, linear/tree ML, Keras MLP/Conv1D/GRU, hybrid) menggunakan skema *walk-forward* anti-*data leakage* pada kalender pekan `W-TUE` (horizon target pekan **W4**, `lead_time = 6 hari`).
  - **Model Terpilih:** `Adaptive50+Ridge(a=50.0) log1p` dengan paket fitur `FS-02` (`product_id`, `lag_2`, `lag_3`, `rolling_mean_4`). Pada bundel produksi terbaru berbasis data 47 pekan ([`model_metadata.json`](ai-service/models/sales_forecasting/model_metadata.json)), model mencapai **Test MAE `2,31` unit**, **Test WAPE `40,04%`**, **Test RMSE `3,01`**, dan cakupan interval **Split-Conformal P10–P90 `81,8%`** (Validation `83,0%`; target ~80%).
  - **Cakupan & Fallback:** `12` SKU *eligible* ML (mewakili `75,55%` volume konsinyasi), `41` SKU non-eligible menggunakan `historical_median_fallback`, dan SKU tak dikenal mengembalikan status aman `not_supported_unknown_sku`. Bundel `.joblib` berukuran ~6–7 KB tanpa dependensi TensorFlow/XGBoost saat runtime.
- **Akses / Unduh Artefak Model:** Seluruh model terlatih yang digunakan dalam sistem ini dapat diakses dan diunduh melalui [Google Drive Model AK Bakery](https://drive.google.com/drive/folders/1VQnNVZPt-jky04yzuwqQHfjyRLlt7nbN?usp=drive_link).

### 4.3 Data Science (`data-science/`)
- **Data Wrangling & Skema Relasional:** Ekstraksi **`258/258` PDF** invoice konsinyasi Transmart (`PyMuPDF`, SHA-256 manifest, `Quality Gate 9/9 PASS`, `2.093` baris bersih), pembersihan data Event (`387` transaksi bersih), dan *Cash Book* pengeluaran (`152` transaksi, `Rp 78.705.947`) menjadi **11 tabel CSV relasional tervalidasi** (`36/36` validasi penjualan + `11/11` validasi pengeluaran) yang siap diimpor ke PostgreSQL melalui `npm run db:import:ds`.
- **Analisis Bisnis (9 Pertanyaan Bisnis Q-01 s.d. Q-09, periode 13 Jan – 1 Des 2026):**
  - Total penjualan terolah: **`639` transaksi**, **`6.995` unit**, omzet **`Rp 105.189.621`** (`90,3%` Konsinyasi Transmart / `Rp 94,98 jt`; `9,7%` Event / `Rp 10,21 jt`) dengan total HPP **`Rp 44.535.300`**.
  - **Konsinyasi Transmart:** `12` SKU Pareto teratas menembus **`81,04%`** volume (`9` *Sweet Bread* = `73,98%`); tren 4 pekan terakhir naik **`+17,5%`**; estimasi laba kotor **`Rp 53,97 jt`** (margin ~`56,8%`); cabang mapan terproduktif: **Transmart Cibubur** (`47,0` unit/pekan), **Bintaro** (`34,2`), **Central Park** (`31,5`), dan **Kota Kasablanka** (`Rp 420,4 rb`/pekan, dominasi *White Bread*).
  - **Event & Kategori:** **MENARA MERDEKA** paling konsisten multi-hari (`103` pcs, `Rp 1,96 jt` / 2 hari) dan **KEMENHUT** unggul harian (`Rp 1,38 jt` / 1 hari); **`salt bread`** menjadi #1 volume (`32,8%`) & #2 omzet (`27,0%`) Event meski belum masuk Transmart.
  - **Pengeluaran Kas (10 Jan – 29 Mar 2026):** `3` kategori terbesar menembus **`86,98%`** total pengeluaran (`Gaji & Upah`, `Bahan Baku`, `Perlengkapan Packaging`), dengan puncak arus kas keluar **`46,68%`** pada siklus gajian tanggal 10–11.
- **Dashboard Analitik Interaktif (Streamlit Cloud — Live):** 4 halaman (*Konsinyasi Transmart*, *Event & Kategori*, *Pengeluaran & Arus Kas*, *Forecasting Mingguan* dengan mode bundle lokal / Live API & Simulator *What-If*), dilengkapi filter interaktif, unggah CSV, ekspor CSV, dan *Light/Dark Mode*.
- **Dataset Forecasting Anti-Leakage:** Panel mingguan `W-TUE` (`model_ready_dataset.csv`, `564 × 25`, `12` SKU *eligible*), kamus data `25` kolom, `7` paket fitur (`FS-01`–`FS-07`), serta split kronologis anti-*leakage* (`lead_time = 6` hari) yang digunakan bersama tim Next-Gen AI untuk pelatihan dan serving model prediksi.

---

## 5. Keterbatasan Data & Batasan Sistem

- **Estimasi Laba:** Perhitungan keuntungan menggunakan asumsi HPP tetap (statis) dan belum mencakup pencatatan retur/roti rusak, biaya distribusi, biaya sewa booth event, maupun potongan komisi platform B2C online, sehingga seluruh angka keuntungan disajikan sebagai **estimasi**.
- **Cakupan Data Primer:** Data kanal B2C online (GoFood/GrabFood/ShopeeFood) tidak tersedia dari UMKM sehingga berada di luar cakupan MVP. Data *Cash Book* pengeluaran baru mencakup Q1 (10 Jan – 29 Mar 2026) sehingga tidak langsung dikurangkan dari omzet tahunan.
- **Interpretasi Sales Forecasting:** Keluaran `predicted_weekly_qty_w4` merupakan **estimasi penjualan tercatat pekan W4**, bukan rekomendasi produksi langsung (karena data pengiriman/stok awal dan retur tidak tersedia). Panjang histori 41–47 pekan juga belum mencakup pola musiman tahunan penuh.
- **Dataset Intent Chatbot:** Dataset klasifikasi intent (2.000 pesan) adalah dataset internal/sintetis yang diaudit manual oleh tim (terpisah dari data transaksi primer UMKM), sehingga performa pada percakapan pelanggan nyata perlu terus dipantau saat operasional.
- **Status Uji Pengguna UMKM:** Seluruh 4 layanan inti telah live online, lulus uji otomatis lintas modul, dan telah diuji secara internal oleh tim; uji penggunaan langsung bersama owner UMKM dilakukan pada sesi demo resmi.

---

## 6. Tech Stack

| Layer / Divisi | Teknologi Utama |
|---|---|
| **Frontend** | Next.js `16.4.5` (App Router, Turbopack), React `19.3.0`, TypeScript `5.x`, Tailwind CSS `v4`, Apache ECharts `6.1.0`, Axios `1.21.0`, Lucide React, `qrcode`, `exceljs`, `jspdf` |
| **Backend** | Node.js (`>= 20`, terverifikasi `v24`), Express `5.3.0`, PostgreSQL (`>= 17` / Neon), `pg`, `pgsql-parser`, Joi `18.3.2`, Argon2id, Helmet, Multer, `ioredis` / Upstash Redis REST, Cloudinary, Brevo, OpenAPI `3.0.3` |
| **AI Service** | Python `3.11`, FastAPI, Uvicorn, Pydantic v2, Scikit-Learn `1.6.1`, Joblib, Sastrawi, Qdrant (`qdrant-client`), OpenAI-compatible SDK (Gonka Embedding `BAAI/bge-m3` + DeepSeek/Gonka LLM), Docker |
| **Data Science** | Python `3.11`, Pandas, NumPy, PyMuPDF, Plotly, Streamlit, Pytest, Jupyter Notebook |
| **Hosting & CI** | Vercel (Frontend & Backend Serverless `sin1` — Live), Neon.tech (PostgreSQL 17), Upstash Redis, Hugging Face Spaces (AI Service — Live), Streamlit Community Cloud (Dashboard DS — Live), GitHub Actions ([`.github/workflows/backend-ci.yml`](.github/workflows/backend-ci.yml)) |

---

## 7. Struktur Repositori (Monorepo)

```text
ak_bakery_capstone/
├── frontend/                   # [Full-Stack] Aplikasi web Next.js 16 (Landing Page + Portal SPG, Admin, Superadmin)
│   ├── app/                    # App Router (40 rute publik & internal)
│   ├── components/             # Komponen UI reusable & SEO JSON-LD
│   ├── features/               # Modul fitur (landing, snackbox, events, feedback, chatbot, auth, spg, admin, superadmin)
│   ├── lib/                    # Axios client, formatter, konfigurasi env
│   ├── catatan-backend.md      # Log sinkronisasi & kontrak integrasi FE ↔ BE
│   └── README.md
│
├── backend/                    # [Full-Stack] RESTful API Express 5 + PostgreSQL
│   ├── api/                    # Entrypoint serverless Vercel (index.js)
│   ├── migrations/             # 49 file migrasi SQL terurut (41 tabel, up/down)
│   ├── scripts/                # Migrasi, seed, generator OpenAPI, backup/restore drill, impor DS (db:import:ds)
│   ├── src/                    # config/, middlewares/, openapi/, routes/, services/, utils/, validators/
│   ├── tests/                  # 352 unit test (95 suite) & 161 integration/concurrency test (27 suite)
│   ├── openapi.json            # Spesifikasi OpenAPI 3.0.3 (124 path / 170 operasi)
│   ├── vercel.json             # Konfigurasi deployment produksi Vercel Serverless (sin1 Singapore)
│   ├── render.yaml             # Blueprint alternatif deployment Render
│   └── README.md
│
├── ai-service/                 # [Next-Gen AI] FastAPI serving Chatbot RAG + Intent Classifier + Sales Forecasting
│   ├── app/                    # api/, classifier/, core/, domain/, forecasting/, integrations/, intent/, preprocessing/, rag/, schemas/, services/
│   ├── docs/                   # expressjs-api-contract.md & intent-router-contract.md
│   ├── models/                 # Artefak .joblib & metadata (intent_classifier/ & sales_forecasting/)
│   ├── notebooks/              # training_model_klasifikasi_intent.ipynb & training_model_forecasting.ipynb
│   ├── scripts/                # Cek koneksi & manajemen collection Qdrant
│   ├── tests/                  # unit/ (18 file), integration/ (2 file), manual/
│   ├── Dockerfile              # Konfigurasi container Hugging Face Spaces (port 7860)
│   └── README.md
│
├── data-science/               # [Data Science] Pipeline ETL, analisis bisnis, dataset, & Dashboard Streamlit
│   ├── pipelines/              # extract_transmart_pdf.py, 4 notebook ETL, & config/ (6 tabel aturan CSV)
│   ├── notebooks/              # 4 notebook analisis bisnis (Transmart, Event & Kategori, Forecasting EDA, Expense)
│   ├── datasets/               # ingestion/, raw/, processed/relational/ (11 CSV), processed/forecasting/ (4 artefak)
│   ├── dashboard/              # Aplikasi Streamlit 4 halaman (app.py, components/, pages_view/, services/)
│   ├── tests/                  # 4 suite pytest (50 test cases)
│   ├── assets/                 # Screenshot dashboard (Light Mode)
│   ├── DATA_SCIENCE_DOCUMENTATION.md
│   ├── requirements.txt
│   └── README.md
│
├── model-dev/                  # [Kolaborasi AI/DS] Eksperimen pemodelan forecasting & artefak evaluasi
│   ├── 02_model_development.ipynb
│   └── model_artifacts/        # Bundel .joblib, ranking 17 model, grafik ablasi & evaluasi
│
├── .github/workflows/          # Workflow CI backend (backend-ci.yml)
├── .streamlit/config.toml      # Konfigurasi global Streamlit Cloud
├── .gitignore                  # Pengecualian file sensitif (.env, *.pdf, backup DB, dll.)
└── README.md                   # Dokumentasi utama monorepo (dokumen ini)
```

---

## 8. Dokumentasi per Modul

Setiap modul memiliki dokumentasi teknis terperinci pada direktori masing-masing:

| Modul | Dokumentasi Utama | Dokumen Pendukung / Kontrak |
|---|---|---|
| **Frontend** | [`frontend/README.md`](frontend/README.md) | [`frontend/catatan-backend.md`](frontend/catatan-backend.md) |
| **Backend** | [`backend/README.md`](backend/README.md) | [`backend/openapi.json`](backend/openapi.json), [`backend/vercel.json`](backend/vercel.json), & [`backend/render.yaml`](backend/render.yaml) |
| **AI Service** | [`ai-service/README.md`](ai-service/README.md) | [`ai-service/docs/expressjs-api-contract.md`](ai-service/docs/expressjs-api-contract.md) & [`ai-service/docs/intent-router-contract.md`](ai-service/docs/intent-router-contract.md) |
| **Data Science** | [`data-science/README.md`](data-science/README.md) | [`data-science/DATA_SCIENCE_DOCUMENTATION.md`](data-science/DATA_SCIENCE_DOCUMENTATION.md) |
| **Model Dev** | [`model-dev/02_model_development.ipynb`](model-dev/02_model_development.ipynb) | [`model-dev/model_artifacts/`](model-dev/model_artifacts/) |

---

## 9. Panduan Menjalankan Proyek Secara Lokal

### Prasyarat Umum
- **Node.js** `>= 20.x` (disarankan Node 22/24 LTS) & **npm** `>= 10.x`
- **PostgreSQL** `>= 17` (lokal atau Neon.tech)
- **Python `3.11`** (untuk `ai-service/` dan `data-science/`)

> **Penting:** Jangan pernah melakukan commit terhadap file `.env` atau kredensial asli ke Git. Gunakan file `.env.example` di masing-masing folder sebagai referensi.

### 1. Menjalankan Backend API (`backend/`)
```bash
cd backend
npm install
cp .env.example .env
# Sesuaikan konfigurasi DATABASE_URL / DB_* dan variabel lainnya pada backend/.env
npm run db:migrate:seed
npm run dev
```
- Server lokal berjalan di `http://localhost:5000`.
- Verifikasi: `GET /api/v1/health/live`, `GET /api/v1/health/ready`, dan Swagger UI dev di `http://localhost:5000/api/v1/docs`.
- Untuk mengimpor dataset relasional Data Science ke PostgreSQL: `npm run db:import:ds`.

### 2. Menjalankan Frontend Web (`frontend/`)
```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```
- Aplikasi lokal berjalan di `http://localhost:3000`.
- Secara bawaan `NEXT_PUBLIC_DATA_SOURCE=mock` memungkinkan eksplorasi seluruh halaman publik dan 3 portal internal tanpa menyalakan backend (lihat daftar akun uji mode mock pada [`frontend/README.md`](frontend/README.md)). Ubah ke `NEXT_PUBLIC_DATA_SOURCE=api` dan isi `NEXT_PUBLIC_API_URL=http://localhost:5000/api/v1` untuk terhubung ke backend lokal.

### 3. Menjalankan AI Service (`ai-service/`)
```bash
cd ai-service
python -m venv .venv
# Git Bash (Windows): source .venv/Scripts/activate
# PowerShell (Windows): .\.venv\Scripts\Activate.ps1
# macOS / Linux: source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
# Isi kredensial AI_SERVICE_API_KEY, GONKA_API_KEY, LLM_*, dan QDRANT_* pada ai-service/.env
python -m scripts.check_connections
python -m uvicorn app.main:app --reload
```
- Server lokal berjalan di `http://127.0.0.1:8000` (Health Check: `/health`, Swagger UI: `/docs`).
- Alternatif tanpa setup lokal: langsung hubungkan `AI_SERVICE_BASE_URL` dan `DS_SERVICE_BASE_URL` di `backend/.env` ke layanan produksi `https://rizsd21-ak-bakery-ai-service.hf.space`.

### 4. Menjalankan Dashboard Data Science (`data-science/`)
```bash
cd data-science
python -m venv .venv
# Windows: .\.venv\Scripts\Activate.ps1 | macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
streamlit run dashboard/app.py
```
- Dashboard lokal berjalan di `http://localhost:8501` (atau akses langsung versi online di `https://adiskiranibakerydashboard.streamlit.app/`).
- Untuk menjalankan 50 pengujian otomatis dashboard: `pytest tests/ -v`.

---

## 10. Ringkasan Pengujian & Verifikasi Kualitas

| Modul | Perintah Pengujian | Cakupan Verifikasi |
|---|---|---|
| **Frontend** | `cd frontend && npx tsc --noEmit && npm run lint && npm run build` | Validasi tipe TypeScript (`strict`), ESLint (React 19 / Next.js), & kompilasi produksi **40 rute**. |
| **Backend** | `cd backend && npm test` <br> `npm run test:integration` <br> `npm run db:audit:perf` | **352 unit test (95 suite)** + **161 integration & concurrency test (27 suite)** (auth/RBAC, POS, stok, keuangan, VOID, laporan, chat gateway, DS export, forecast snapshots/proxy) + audit performa `EXPLAIN (ANALYZE, BUFFERS)`. |
| **AI Service** | `cd ai-service && python -m unittest discover -s tests/unit -v && python -m unittest discover -s tests/integration -v` | **18 file unit test (124 test case)** + **2 file integration test (15 test case)** untuk intent classifier, router, domain checker, RAG pipeline, FAQ sync, forecast predictor/endpoint, & keamanan `X-API-Key`, plus **10/10 uji live out-of-domain** di produksi. |
| **Data Science** | `cd data-science && pytest tests/ -v` | **4 suite pytest (50 test case)**: 23 uji Transmart, 15 uji Event & Kategori, 6 uji Pengeluaran, & 6 uji Forecasting (rekonsiliasi 100% terhadap notebook, filter, upload CSV, grafik Plotly, & `AppTest`). |

---

## 11. Tim Pengembang

**Tim `A26-CS062`** — Advisor: **Angel Metanosa Afinda** (`A26-DS032`)

| ID Peserta | Nama | Learning Path | Folder Utama |
|---|---|---|---|
| `FS128B6Y1031` | Mohammad Rizki Syahputra | AI Full-Stack Developer | `frontend/`, `backend/` |
| `FS128B6Y1244` | Muhammad Reza Hafizzi | AI Full-Stack Developer | `frontend/`, `backend/` |
| `AE128B6Y1344` | Naufal Bintang Pradana Himawan | Next-Gen AI Engineer | `ai-service/` |
| `AE128B6Y0450` | Diandra Bagustri | Next-Gen AI Engineer | `ai-service/`, `model-dev/` |
| `DS128B6Y1401` | Nugroho Nur Cahyo | Data Science Specialist | `data-science/` |
| `DS128B6Y1658` | Shidqi Athallah Bahri | Data Science Specialist | `data-science/` |

---

## 12. Alur Kerja Git

1. **`main`** — Branch stabil untuk rilis dan penilaian (*Production*).
2. **`dev`** — Branch integrasi utama lintas divisi sebelum digabung ke `main`.
3. **Branch kerja per divisi:**
   - `fs-frontend` & `fs-backend` untuk AI Full-Stack Developer
   - `ai-service` untuk Next-Gen AI Engineer
   - `ds-analytics` untuk Data Science Specialist
