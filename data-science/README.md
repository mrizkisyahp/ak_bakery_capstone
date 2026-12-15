# Data Science — Sistem Digital Adiskirani Bakery (AK)

> **Proyek:** Capstone Project — Sistem Digital Adiskirani Bakery (`ak_bakery_capstone`)  
> **Program:** ASAH 2026 (Dicoding Indonesia × GoTo)  
> **Track:** Data Science Specialist (`data-science/`)  
> **Cakupan:** Data Wrangling (*Gathering, Assessing, Cleaning*), Skema Relasional 11 Tabel, Analisis Bisnis 3 Domain, Dashboard Analitik Streamlit (4 Halaman), serta Persiapan & Feature Engineering Dataset Forecasting Anti-Leakage.  
> **Live Dashboard (Streamlit Cloud):** [https://adiskiranibakerydashboard.streamlit.app/](https://adiskiranibakerydashboard.streamlit.app/)

---

## Daftar Isi

1. [Deskripsi Singkat Proyek](#1-deskripsi-singkat-proyek)
2. [Pertanyaan Bisnis](#2-pertanyaan-bisnis)
3. [Kamus Data (Data Dictionary) & Sumber Data](#3-kamus-data-data-dictionary--sumber-data)
4. [Alur Pengolahan Data (Data Wrangling), Hasil Analisis, & Rekomendasi](#4-alur-pengolahan-data-data-wrangling-hasil-analisis--rekomendasi)
5. [Petunjuk Setup Environment, Menjalankan Aplikasi, & Dokumentasi Dasbor](#5-petunjuk-setup-environment-menjalankan-aplikasi--dokumentasi-dasbor)

---

## 1. Deskripsi Singkat Proyek

### 1.1 Profil UMKM & Permasalahan yang Diselesaikan
**Adiskirani Bakery (AK)** adalah UMKM produsen roti dan kue yang telah beroperasi selama lebih dari 5 tahun dengan 5 karyawan. AK melayani pasar **B2B** (konsinyasi di 9 cabang **Transmart** dan pengadaan *snack box* / bazar **Event** instansi & perusahaan) serta **B2C**.

Sebelum sistem ini dibangun, pengolahan data penjualan dan pengeluaran masih tersebar di arsip PDF invoice konsinyasi, rekap transaksi bazar, dan ekspor laporan kas keluar (*Cash Book*), sehingga pemilik usaha kesulitan menentukan prioritas produksi harian, mengevaluasi tren permintaan per cabang/event, memantau struktur biaya, serta memperkirakan kuota produksi mingguan.

Divisi **Data Science** bertanggung jawab mengubah seluruh arsip mentah tersebut menjadi basis data relasional terstandar, menjawab pertanyaan bisnis secara terukur, menyajikan **Dashboard Analitik Interaktif (Streamlit)**, dan menyediakan dataset panel mingguan siap latih (*model-ready*) untuk fitur peramalan penjualan.

### 1.2 Pembagian Peran & Batas Tanggung Jawab Tim

| Lingkup | Tanggung Jawab Utama | Artefak Kunci |
|---|---|---|
| **In-Scope Tim Data Science (`data-science/`)** | • Ekstraksi PDF invoice, data event, & *Cash Book* pengeluaran<br>• *Data cleaning*, validasi *Quality Gate*, & pemecahan 11 tabel relasional<br>• Analisis bisnis 3 domain (*Transmart, Event & Kategori, Pengeluaran*)<br>• Dashboard Streamlit 4 halaman + 50 uji otomatis (`pytest`)<br>• *Feature engineering* & kontrak anti-*data leakage* untuk *forecasting* | `pipelines/`, `notebooks/`, `datasets/`, `dashboard/`, `tests/` |
| **Kolaborasi Tim Full-Stack (`backend/`, `frontend/`)** | • Menggunakan 11 tabel relasional sebagai acuan skema database<br>• Mengimplementasikan **Overall Dashboard Owner** pada rute `/superadmin` & endpoint `/api/v1/reports/*` mengikuti spesifikasi metrik DS | [`docs/specs/2026-12-13-overall-dashboard-fullstack-handover.md`](docs/specs/2026-12-13-overall-dashboard-fullstack-handover.md) |
| **Kolaborasi Tim Gen AI (`ai-service/`, `model-dev/`)** | • Pelatihan, evaluasi, perbandingan model, dan *serving* API *forecasting* memakai `model_ready_dataset.csv`, `feature_sets.json`, dan `forecasting_spec.json` dari tim DS | [`datasets/processed/forecasting/`](datasets/processed/forecasting/) |

### 1.3 Struktur Folder `data-science/`

```text
data-science/
├── README.md                                       # Dokumentasi utama track Data Science (dokumen ini)
├── DATA_SCIENCE_DOCUMENTATION.md                   # Dokumentasi teknis mendalam (Track Event & Transmart)
├── requirements.txt                                # Dependency utama (dashboard, analisis, ML inference, pytest)
├── requirements-ingest.txt                         # Dependency ringan Stage 1 scanner PDF (pymupdf, pandas)
├── .streamlit/config.toml                          # Konfigurasi tema & server Streamlit
├── pipelines/                                      # Alur ETL & konfigurasi aturan eksternal
│   ├── README.md                                   # Kontrak skema Stage 1 & panduan CLI ekstraksi PDF
│   ├── config/                                     # 6 tabel aturan CSV (dapat diperbarui tanpa ubah kode)
│   │   ├── master_transmart_branches.csv           # Master 9 cabang Transmart (kode 3 digit & prefix order)
│   │   ├── product_alias_mapping.csv               # 55 pemetaan eksak nama mentah invoice -> product_id
│   │   ├── manual_overrides.csv                    # Koreksi anomali teraudit invoice Transmart
│   │   ├── expense_category_mapping.csv            # 16 variasi kategori mentah -> 12 kategori & report_treatment
│   │   ├── expense_payment_mapping.csv             # 6 variasi metode pembayaran -> enum (TUNAI/QRIS/TRANSFER)
│   │   └── expense_manual_overrides.csv            # 9 aturan override teraudit pengeluaran Cash Book
│   ├── extract_transmart_pdf.py                    # Stage 1: Scanner PDF PyMuPDF (PFI + DRAFT, SHA-256 manifest)
│   ├── 00_transmart_cleaning.ipynb                 # Stage 2: Normalisasi, alias mapping, dedup, Quality Gate
│   ├── 01_income_processing.ipynb                  # Stage 3: Integrasi Transmart + Event -> 9 tabel relasional penjualan
│   ├── 02_forecasting_feature_engineering.ipynb    # Stage 4: Feature engineering mingguan W-TUE anti-leakage
│   └── 03_expense_processing.ipynb                 # Pipeline pengeluaran Cash Book -> 2 tabel relasional pengeluaran
├── notebooks/                                      # Notebook analisis bisnis & eksplorasi data
│   ├── 02_transmart_sales_analysis.ipynb           # Analisis Transmart (Q-01 s.d. Q-04)
│   ├── 03_event_sales_analysis.ipynb               # Analisis Event & kontribusi kategori lintas kanal (Q-05, Q-06)
│   ├── 04_forecasting_data_exploration.ipynb       # Eksplorasi panel mingguan sebagai dasar desain forecasting
│   └── 05_expense_analysis.ipynb                   # Analisis pengeluaran & arus kas Cash Book (Q-07 s.d. Q-09)
├── datasets/
│   ├── ingestion/
│   │   ├── pdf/                                    # 258 PDF invoice asli (di-ignore Git via *.pdf) + ingestion_manifest.csv
│   │   ├── expense/raw_cashbook_jan_mar_2026.csv   # Ekspor mentah Cash Book pengeluaran Jan–Mar 2026
│   │   ├── extracted/raw_transmart_invoices.csv    # Output mentah Stage 1 scanner PDF (2.098 baris)
│   │   └── review/
│   │       ├── failed_pdfs/                        # Log PDF yang gagal dipindai (jika ada)
│   │       └── unmapped_rows/                      # Baris produk/cabang/pengeluaran baru yang belum dipetakan
│   ├── raw/                                        # Data staging bersih sebelum masuk skema relasional
│   │   ├── all_product.csv                         # Master katalog 66 SKU produk AK
│   │   ├── clean_transmart_transaction.csv         # Output 00_transmart_cleaning.ipynb (2.093 baris)
│   │   ├── clean_event_transaction.csv             # Data bersih transaksi Event/bazar (393 baris)
│   │   └── clean_expense_transaction.csv           # Output staging 03_expense_processing.ipynb (152 baris)
│   └── processed/
│       ├── relational/                             # 11 tabel relasional CSV (9 penjualan + 2 pengeluaran)
│       │   ├── product_categories.csv
│       │   ├── products.csv
│       │   ├── sales_channels.csv
│       │   ├── consignment_partners.csv
│       │   ├── consignment_branches.csv
│       │   ├── events.csv
│       │   ├── event_periods.csv
│       │   ├── sales.csv
│       │   ├── sale_items.csv
│       │   ├── expense_categories.csv
│       │   └── expenses.csv
│       └── forecasting/                            # 4 artefak siap latih untuk tim Gen AI & dashboard forecasting
│           ├── model_ready_dataset.csv             # Panel mingguan eligible (564 baris x 25 kolom)
│           ├── feature_dictionary.csv              # Kamus lengkap 25 kolom dataset forecasting
│           ├── feature_sets.json                   # Definisi 7 paket fitur (FS-01 s.d. FS-07)
│           └── forecasting_spec.json               # Kontrak target, kalender W-TUE, & aturan anti-leakage
├── dashboard/                                      # Aplikasi Dashboard Analitik Streamlit (4 halaman)
│   ├── app.py                                      # Entry point dashboard
│   ├── components/                                 # Sidebar, theme, UI shell, & 4 modul grafik Plotly
│   ├── pages_view/                                 # View halaman (Transmart, Event & Kategori, Expense, Forecasting)
│   └── services/                                   # Data loader, metrics, & generator insight per domain
├── tests/                                          # Suite pengujian otomatis pytest (50 test cases)
│   ├── test_dashboard_transmart.py                 # 23 uji (rekonsiliasi Notebook 02, filter, chart, AppTest)
│   ├── test_dashboard_event_category.py            # 15 uji (rekonsiliasi Notebook 03, upload CSV, chart, AppTest)
│   ├── test_dashboard_expense.py                   # 6 uji (rekonsiliasi Notebook 05, filter, chart, AppTest)
│   └── test_dashboard_forecast.py                  # 6 uji (paritas bundle, anti-leakage W4, mock API, AppTest)
└── docs/                                           # Spesifikasi, rencana kerja, pertanyaan bisnis, & laporan
    ├── analytical_questions.txt
    ├── data_schema.txt
    ├── plans/
    ├── specs/
    └── output/
```

---

## 2. Pertanyaan Bisnis

Seluruh analisis mengacu pada rumusan kebutuhan bisnis di [`docs/analytical_questions.txt`](docs/analytical_questions.txt) ditambah analisis performa cabang (`Q-04`) pada [`notebooks/02_transmart_sales_analysis.ipynb`](notebooks/02_transmart_sales_analysis.ipynb):

| ID | Domain / Notebook | Rumusan Pertanyaan Bisnis | Periode Data | Keputusan Bisnis yang Didukung |
|---|---|---|---|---|
| **Q-01** | Konsinyasi Transmart (`02_transmart_sales_analysis.ipynb`) | Produk apa saja yang masuk **Top 10 penyumbang kuantitas terbesar**, berapa `%` kontribusinya, dan pada produk ke berapa persentase kumulatif melewati **80%**? *(Catatan: rumusan awal menargetkan s.d. 20 Okt 2026, kemudian diperbarui mencakup invoice terbaru hingga 1 Des 2026)* | `13 Jan – 1 Des 2026` | Menetapkan daftar SKU prioritas produksi harian (*Pareto 80%*). |
| **Q-02** | Konsinyasi Transmart (`02_transmart_sales_analysis.ipynb`) | Berapa `%` perubahan rata-rata kuantitas per pekan tiap produk pada **4 pekan terakhir** (`04 Nov – 01 Des 2026`) dibanding **4 pekan sebelumnya** (`07 Okt – 03 Nov 2026`), dan produk mana yang berubah melewati ambang `±25%`? | `07 Okt – 01 Des 2026` | Sinyal operasional untuk menaikkan atau mengurangi kuota produksi mingguan. |
| **Q-03** | Konsinyasi Transmart (`02_transmart_sales_analysis.ipynb`) | Berapa estimasi laba kotor per unit (*harga bersih terbaru − HPP tetap*) dan total estimasi laba kotor tiap produk (klasifikasi **4 kuadran**)? | `13 Jan – 1 Des 2026` | Menentukan SKU unggulan, tulang punggung volume, musiman, dan kandidat evaluasi. |
| **Q-04** | Konsinyasi Transmart (`02_transmart_sales_analysis.ipynb`) | Cabang Transmart mana yang paling produktif per **pekan aktif (`W-TUE`)**, dan apa saja Top 5 produk di masing-masing dari 9 cabang? | `13 Jan – 1 Des 2026` | Penyesuaian alokasi dan bauran produk (*White Bread* vs *Sweet Bread*) per cabang. |
| **Q-05** | Event Bazar (`03_event_sales_analysis.ipynb`) | Event mana yang memiliki **rata-rata penjualan per hari terbaik** beserta **3 produk terlaris** di setiap event? | `31 Agu – 29 Okt 2026` | Memilih jenis lokasi event yang paling potensial dan stok produk bazar yang tepat. |
| **Q-06** | Lintas Kanal (`03_event_sales_analysis.ipynb`) | Berapa kontribusi (`%`) tiap **kategori produk** terhadap total kuantitas dan total omzet sepanjang 2026 (lintas Konsinyasi & Event)? | `13 Jan – 1 Des 2026` | Mengetahui kategori penopang utama, kategori bernilai tinggi, dan kandidat *made-to-order*. |
| **Q-07** | Pengeluaran (`05_expense_analysis.ipynb`) | Bagaimana komposisi pengeluaran berdasarkan klasifikasi akuntansi (`report_treatment`) dan kategori (`category_name`), serta kategori mana yang menembus **Pareto 80%**? | `10 Jan – 29 Mar 2026` | Memfokuskan pengendalian biaya pada pos pengeluaran terbesar tanpa salah hitung COGS vs OpEx. |
| **Q-08** | Pengeluaran (`05_expense_analysis.ipynb`) | Kapan lonjakan arus kas keluar (*cash outflow spikes*) terjadi secara harian/siklus bulanan, dan bagaimana pergeseran struktur **Februari vs Maret 2026**? | `10 Jan – 29 Mar 2026` | Perencanaan cadangan kas (*cash buffer*) menjelang tanggal gajian dan rekap akhir bulan. |
| **Q-09** | Pengeluaran (`05_expense_analysis.ipynb`) | Bagaimana perbandingan porsi nilai (Rp) terhadap frekuensi transaksi dan ukuran tiket (*mean, median, IQR, max*) antar metode (`TRANSFER`, `TUNAI`, `QRIS`), serta transparansi pos `Kas Kecil` & `Lain-lain`? | `10 Jan – 29 Mar 2026` | Evaluasi efisiensi kanal pembayaran dan tata kelola pencatatan kas kecil / pos belum terklasifikasi. |

---

## 3. Kamus Data (Data Dictionary) & Sumber Data

### 3.1 Labeling & Penjelasan Sumber Data

> **Status Keaslian Data (`100% DATA PRIMER UMKM`):**  
> Seluruh dataset di dalam direktori `data-science/` — mencakup pipeline *cleaning*, 11 tabel relasional, notebook analisis, dashboard Streamlit, serta `model_ready_dataset.csv` untuk *forecasting* — bersumber **100% dari data operasional primer milik UMKM Adiskirani Bakery (AK)**. **Tidak ada data *dummy*, data sintetis, maupun data publik eksternal** yang digunakan pada seluruh alur kerja Data Science (`source_dataset.kind = "actual_relational"` pada [`forecasting_spec.json`](datasets/processed/forecasting/forecasting_spec.json)).  
> *(Catatan batas peran: apabila modul AI terpisah seperti chatbot FAQ pada `ai-service/` menggunakan data non-transaksi, pelabelan dan dokumentasinya dikelola oleh tim Gen AI).*

| Sumber Data | Label Status | Asal & Format Mentah | Periode Cakupan | Volume Record | Keterbatasan Penggunaan |
|---|---|---|---|---|---|
| **Arsip Invoice Konsinyasi Transmart** | `DATA PRIMER UMKM` | `258` dokumen PDF resmi dari Owner AK (`252` Proforma Invoice/`PFI` + `6` Invoice `DRAFT`) di `datasets/ingestion/pdf/` | `13 Jan – 1 Des 2026` (`47` pekan `W-TUE`) | `2.098` baris terekstrak → `2.093` baris bersih (`257` invoice unik) → `252` transaksi (`sales`) & `2.076` item (`sale_items`) | 1. Tidak memuat catatan retur/roti rusak (*sell-through* awal tidak tercatat).<br>2. Cabang `Bekasi Juanda` (`3` pkn) & `Cilandak` (`5` pkn) masih sampel pendek.<br>3. File `*.pdf` mentah di-ignore Git demi kerahasiaan mitra; hasil ekstraksi & manifest hash tetap tersimpan. |
| **Rekap Penjualan Event / Bazar** | `DATA PRIMER UMKM` | Rekap transaksi bazar dari Owner AK → staging [`datasets/raw/clean_event_transaction.csv`](datasets/raw/clean_event_transaction.csv) | `31 Agu – 29 Okt 2026` (`8` event, `10` periode) | `393` baris awal → `387` transaksi bersih (`sales` & `sale_items`) | 1. Durasi tiap event singkat (`1–3` hari transaksi; `ICE BSD` hanya `3` transaksi).<br>2. Tidak memuat biaya sewa booth, event batal, maupun stok awal/sisa.<br>3. Tanpa `order_number`, sehingga 1 baris bersih diperlakukan sebagai 1 transaksi terpisah. |
| **Laporan Pengeluaran *Cash Book*** | `DATA PRIMER UMKM` | Ekspor laporan *Cash Book* (`Powered by Blackdot Soultion`) di [`datasets/ingestion/expense/raw_cashbook_jan_mar_2026.csv`](datasets/ingestion/expense/raw_cashbook_jan_mar_2026.csv) | `10 Jan – 29 Mar 2026` | `152` transaksi (`Rp 78.705.947`) | 1. Januari 2026 hanya memuat `4` transaksi gaji bulanan (`10 Jan 2026`), sehingga perbandingan bulan penuh difokuskan pada Feb vs Mar.<br>2. Cakupan baru Q1 sehingga tidak boleh langsung dikurangkan dari total omzet tahunan untuk menghitung laba bersih. |
| **Katalog Master Produk** | `DATA PRIMER UMKM` | Daftar SKU, harga jual, dan HPP dari Owner AK pada [`datasets/raw/all_product.csv`](datasets/raw/all_product.csv) | Katalog aktif `2026` | `66` SKU (`P001`–`P066`) dalam `11` kategori (`56` SKU aktif terjual) | 1. Nilai `hpp` bersifat statis (*asumsi tetap* sepanjang periode), sehingga perhitungan profit berstatus **estimasi laba kotor**.<br>2. `10` SKU katalog belum memiliki histori transaksi di data Konsinyasi maupun Event. |

---

### 3.2 Kamus Data Skema Relasional (`datasets/processed/relational/`)

Seluruh data bersih digabungkan menjadi **11 tabel CSV relasional** sesuai [`docs/data_schema.txt`](docs/data_schema.txt) dengan urutan dependensi *Foreign Key*:
```text
product_categories -> products -> sales_channels -> consignment_partners -> consignment_branches -> events -> event_periods -> sales -> sale_items
expense_categories -> expenses
```

#### Ringkasan 11 Tabel Relasional

| # | Nama File CSV | Baris × Kolom | Primary Key | Peran Utama |
|---:|---|---:|---|---|
| 1 | [`product_categories.csv`](datasets/processed/relational/product_categories.csv) | `11 × 2` | `id` | Master 11 kategori produk (urut alfabetis, `1..11`) |
| 2 | [`products.csv`](datasets/processed/relational/products.csv) | `66 × 7` | `id` | Master 66 SKU produk (`P001`–`P066`), harga katalog, & HPP |
| 3 | [`sales_channels.csv`](datasets/processed/relational/sales_channels.csv) | `2 × 3` | `id` | Master kanal penjualan (`1: Mitra Bisnis/CONSIGNMENT`, `2: Event/EVENT`) |
| 4 | [`consignment_partners.csv`](datasets/processed/relational/consignment_partners.csv) | `1 × 2` | `id` | Master mitra konsinyasi (`1: Transmart`) |
| 5 | [`consignment_branches.csv`](datasets/processed/relational/consignment_branches.csv) | `9 × 6` | `id` | Master 9 cabang Transmart (`id 1..9`) |
| 6 | [`events.csv`](datasets/processed/relational/events.csv) | `8 × 3` | `id` | Master 8 nama event bazar unik (`id 1..8`) |
| 7 | [`event_periods.csv`](datasets/processed/relational/event_periods.csv) | `10 × 5` | `id` | 10 periode penyelenggaraan event (`SMESCO` terpecah 3 periode; jeda `> 7` hari) |
| 8 | [`sales.csv`](datasets/processed/relational/sales.csv) | `639 × 6` | `id` | Header transaksi (`252` Konsinyasi + `387` Event; total omzet `Rp 105.189.621`) |
| 9 | [`sale_items.csv`](datasets/processed/relational/sale_items.csv) | `2.463 × 7` | `(sale_id, product_id)` | Detail item transaksi (`2.076` Konsinyasi + `387` Event; `6.995` unit; HPP `Rp 44.535.300`) |
| 10 | [`expense_categories.csv`](datasets/processed/relational/expense_categories.csv) | `12 × 3` | `id` | Master 12 kategori pengeluaran & klasifikasi akuntansi `report_treatment` |
| 11 | [`expenses.csv`](datasets/processed/relational/expenses.csv) | `152 × 6` | `id` | Catatan transaksi arus kas keluar Cash Book (`Rp 78.705.947`) |

#### Definisi Kolom Seluruh Tabel Relasional

| Tabel | Kolom | Tipe Data | Kunci / Nullable | Deskripsi & Aturan Nilai |
|---|---|---|---|---|
| `product_categories` | `id` | `int64` | PK, Not Null | Identifier kategori (`1`–`11`) |
| `product_categories` | `category_name` | `string` | Not Null | Nama kategori produk (mis. `sweet bread`, `white bread`, `salt bread`, `sourdough`, `hampers`, `cookies`, `cake`, `sponge cake`, `roll bread`, `loaf bread`, `chiffon`) |
| `products` | `id` | `string` | PK, Not Null | Kode SKU produk (`P001`–`P066`) |
| `products` | `product_category_id` | `int64` | FK (`product_categories.id`), Nullable | Referensi kategori produk |
| `products` | `product_name` | `string` | Not Null | Nama produk resmi di katalog AK |
| `products` | `price` | `int64` | Not Null | Harga jual katalog standar (Rp) |
| `products` | `hpp` | `int64` | Not Null | Harga Pokok Produksi standar per unit (Rp, asumsi tetap) |
| `products` | `description` | `string` | Nullable | Deskripsi produk untuk katalog/chatbot |
| `products` | `composition` | `string` | Nullable | Komposisi bahan produk |
| `sales_channels` | `id` | `int64` | PK, Not Null | Identifier kanal (`1`: Mitra Bisnis, `2`: Event) |
| `sales_channels` | `sales_channel_name` | `string` | Not Null | Nama kanal penjualan (`Mitra Bisnis`, `Event`) |
| `sales_channels` | `channel_kind` | `string` | Not Null | Enum jenis kanal (`CONSIGNMENT`, `EVENT`, `ONLINE`, `DIRECT`) |
| `consignment_partners` | `id` | `int64` | PK, Not Null | Identifier mitra (`1`) |
| `consignment_partners` | `consignment_partner_name` | `string` | Not Null | Nama mitra konsinyasi (`Transmart`) |
| `consignment_branches` | `id` | `int64` | PK, Not Null | Identifier cabang (`1`–`9`) |
| `consignment_branches` | `partner_id` | `int64` | FK (`consignment_partners.id`), Not Null | Referensi mitra konsinyasi |
| `consignment_branches` | `consignment_branch_name` | `string` | Not Null | Nama cabang bersih (mis. `Bintaro Jakarta`, `Transmart Cibubur`) |
| `consignment_branches` | `address` | `string` | Nullable | Alamat cabang (`NULL` pada data saat ini karena tidak tersedia di PDF) |
| `consignment_branches` | `city` | `string` | Not Null | Kota/wilayah cabang (`Jakarta Selatan`, `Depok`, `Tangerang Selatan`, dll.) |
| `consignment_branches` | `branch_code` | `string` | Not Null | Kode cabang lengkap dari invoice (mis. `417 - Bintaro Jakarta - ZC`) |
| `events` | `id` | `int64` | PK, Not Null | Identifier event (`1`–`8`) |
| `events` | `event_name` | `string` | Not Null | Nama event ternormalisasi (`SMESCO`, `BRILIAN`, `DETOS`, `MENARA MERDEKA`, `KEMENHUT`, `ICE BSD`, `WALKOT`, `BMS`) |
| `events` | `description` | `string` | Nullable | Deskripsi event |
| `event_periods` | `id` | `int64` | PK, Not Null | Identifier periode penyelenggaraan (`1`–`10`) |
| `event_periods` | `event_id` | `int64` | FK (`events.id`), Not Null | Referensi event |
| `event_periods` | `starts_at` | `date` (`YYYY-MM-DD`) | Not Null | Tanggal mulai periode event |
| `event_periods` | `ends_at` | `date` (`YYYY-MM-DD`) | Not Null | Tanggal selesai periode event |
| `event_periods` | `location` | `string` | Not Null | Kota/lokasi event (`Jakarta`, `Depok`, `Tangerang`) |
| `sales` | `id` | `int64` | PK, Not Null | Identifier transaksi header (`1`–`639`) |
| `sales` | `channel_id` | `int64` | FK (`sales_channels.id`), Not Null | Referensi kanal penjualan (`1` atau `2`) |
| `sales` | `branch_id` | `int64` | FK (`consignment_branches.id`), Nullable | Terisi saat `channel_id = 1`; saling eksklusif (XOR) dengan `event_period_id` |
| `sales` | `event_period_id` | `int64` | FK (`event_periods.id`), Nullable | Terisi saat `channel_id = 2`; saling eksklusif (XOR) dengan `branch_id` |
| `sales` | `transaction_date` | `date` (`YYYY-MM-DD`) | Not Null | Tanggal transaksi penjualan |
| `sales` | `total_amount` | `int64` | Not Null | Total omzet transaksi dalam Rupiah (`== sum(sale_items.subtotal)`) |
| `sale_items` | `sale_id` | `int64` | PK, FK (`sales.id`), Not Null | Referensi ke header transaksi `sales` |
| `sale_items` | `product_id` | `string` | PK, FK (`products.id`), Not Null | Referensi ke SKU produk `products` |
| `sale_items` | `quantity` | `int64` | Not Null | Jumlah unit terjual (`> 0`) |
| `sale_items` | `unit_price` | `int64` | Not Null | Harga satuan aktual pada invoice/transaksi (Rp, `> 0`) |
| `sale_items` | `unit_hpp` | `int64` | Not Null | HPP per unit saat transaksi (Rp, `> 0`) |
| `sale_items` | `subtotal` | `int64` | Not Null | Subtotal penjualan item (`== quantity * unit_price`) |
| `sale_items` | `hpp_total` | `int64` | Not Null | Total HPP item (`== quantity * unit_hpp`) |
| `expense_categories` | `id` | `int64` | PK, Not Null | Identifier kategori pengeluaran (`1`–`12`) |
| `expense_categories` | `category_name` | `string` | Not Null | Nama kategori pengeluaran standar (mis. `Gaji & Upah`, `Bahan Baku`, `Perlengkapan Packaging`) |
| `expense_categories` | `report_treatment` | `string` | Nullable | Klasifikasi akuntansi: `OPERATING_EXPENSE`, `COGS_PURCHASE`, `OWNER_DRAW_OR_PETTY_CASH`, atau `NULL` (`Lain-lain` / unclassified) |
| `expenses` | `id` | `int64` | PK, Not Null | Identifier transaksi pengeluaran (`1`–`152`) |
| `expenses` | `category_id` | `int64` | FK (`expense_categories.id`), Not Null | Referensi ke `expense_categories` |
| `expenses` | `transaction_date` | `date` (`YYYY-MM-DD`) | Not Null | Tanggal transaksi pengeluaran |
| `expenses` | `amount` | `int64` | Not Null | Nominal arus kas keluar dalam Rupiah (`> 0`) |
| `expenses` | `payment_method` | `string` | Not Null | Enum metode pembayaran: `TUNAI`, `QRIS`, atau `TRANSFER` |
| `expenses` | `description` | `string` | Not Null | Keterangan/deskripsi asli transaksi pengeluaran |

---

### 3.3 Kamus Data Dataset Forecasting (`datasets/processed/forecasting/`)

Untuk jembatan ke tim Gen AI (`ai-service/`, `model-dev/`), pipeline [`02_forecasting_feature_engineering.ipynb`](pipelines/02_forecasting_feature_engineering.ipynb) menghasilkan 4 artefak di `datasets/processed/forecasting/`:
- [`model_ready_dataset.csv`](datasets/processed/forecasting/model_ready_dataset.csv) (`564` baris × `25` kolom): panel mingguan **`12` SKU *eligible* × `47` pekan `W-TUE`** (`2026-01-13` s.d. `2026-12-01`).
- [`feature_dictionary.csv`](datasets/processed/forecasting/feature_dictionary.csv): kamus dokumentasi resmi 25 kolom di bawah ini.
- [`feature_sets.json`](datasets/processed/forecasting/feature_sets.json): 7 kombinasi fitur eksperimen (`FS-01` s.d. `FS-07`; default `FS-02 = ["product_id", "lag_2", "lag_3", "rolling_mean_4"]`).
- [`forecasting_spec.json`](datasets/processed/forecasting/forecasting_spec.json): kontrak spesifikasi kalender `W-TUE`, *lead time* `6` hari, *reporting delay* `1` hari, split kronologis (`35` Train / `6` Validation / `6` Test), serta 3 baseline (`BL-01` Naive `lag_2`, `BL-02` `MA-2`, `BL-03` `MA-4`).

| Kolom | Peran (*Role*) | Tipe Data | Nullable | Satuan | Deskripsi |
|---|---|---|---|---|---|
| `product_id` | Candidate Feature | `object` | Tidak | Identifier | Identifier unik produk (`12` SKU eligible) |
| `week_start` | Metadata | `datetime64[ns]` | Tidak | Date | Tanggal awal periode target mingguan (`Rabu`) |
| `week_end` | Metadata | `datetime64[ns]` | Tidak | Date | Tanggal akhir periode target mingguan inklusif (`Selasa`) |
| `weekly_qty` | **Target** | `float64` | Ya | Product units | Total kuantitas penjualan tercatat seluruh cabang Transmart pada periode target. *Missing value berarti tidak ada observasi, bukan penjualan nol* |
| `branch_count` | Metadata | `float64` | Ya | Branches | Jumlah cabang berbeda dengan catatan penjualan pada periode target (tidak dipakai sebagai input model) |
| `dataset_split` | Metadata | `object` | Tidak | Category | Pembagian kronologis dataset: `Train`, `Validation`, atau `Test` |
| `forecast_origin` | Metadata | `datetime64[ns]` | Tidak | Datetime | Waktu acuan saat prediksi dibuat (`6` hari sebelum `week_start`, WIB) |
| `available_at_proxy` | Metadata | `datetime64[ns]` | Ya | Datetime | Estimasi waktu ketersediaan agregat mingguan (`week_end + 1 + reporting_delay_days`) |
| `initial_training_label` | Metadata | `bool` | Tidak | Boolean | Indikator target `Train` tersedia pada `first_validation_origin` (`2026-09-03`) |
| `validation_selection_label` | Metadata | `bool` | Tidak | Boolean | Indikator target `Validation` tersedia pada `first_test_origin` (`2026-10-15`) |
| `final_training_label` | Metadata | `bool` | Tidak | Boolean | Indikator target `Train`/`Validation` tersedia pada `first_test_origin` untuk *retraining* |
| `test_evaluation_label` | Metadata | `bool` | Tidak | Boolean | Indikator baris `Test` dengan nilai aktual untuk evaluasi akhir |
| `lag_2` | Candidate Feature | `float64` | Ya | Product units | Kuantitas penjualan 2 pekan sebelum target yang sudah tersedia pada `forecast_origin` |
| `lag_3` | Candidate Feature | `float64` | Ya | Product units | Kuantitas penjualan 3 pekan sebelum target yang tersedia pada `forecast_origin` |
| `lag_4` | Candidate Feature | `float64` | Ya | Product units | Kuantitas penjualan 4 pekan sebelum target yang tersedia pada `forecast_origin` |
| `lag_5` | Candidate Feature | `float64` | Ya | Product units | Kuantitas penjualan 5 pekan sebelum target yang tersedia pada `forecast_origin` |
| `rolling_mean_2` | Candidate Feature | `float64` | Ya | Product units | Rata-rata penjualan historis `Lag 2–3` (minimal 2 observasi) |
| `rolling_mean_4` | Candidate Feature | `float64` | Ya | Product units | Rata-rata penjualan historis `Lag 2–5` (minimal 2 observasi) |
| `rolling_std_4` | Candidate Feature | `float64` | Ya | Product units | Standar deviasi sampel (`ddof=1`) `Lag 2–5` (minimal 3 observasi) |
| `rolling_median_4` | Candidate Feature | `float64` | Ya | Product units | Median penjualan historis `Lag 2–5` (minimal 2 observasi) |
| `rolling_observed_count_4` | Candidate Feature | `int64` | Tidak | Observations | Jumlah observasi tersedia pada *rolling window* 4 pekan (`Lag 2–5`) |
| `weeks_since_last_observation` | Candidate Feature | `float64` | Ya | Weeks | Jarak pekan kalender antara periode target dan observasi terakhir yang tersedia |
| `branch_count_lag_2` | Candidate Feature | `float64` | Ya | Branches | Jumlah cabang tercatat pada 2 pekan sebelum target |
| `branch_count_rolling_mean_4` | Candidate Feature | `float64` | Ya | Branches | Rata-rata jumlah cabang pada `Lag 2–5` (minimal 2 observasi) |
| `historical_information_status` | Metadata | `object` | Tidak | Category | Kategori kecukupan informasi historis berbasis *rolling count* & *recency* |

### 3.4 Ringkasan Dataset Staging (`datasets/raw/`) & Konfigurasi Aturan (`pipelines/config/`)

- **Dataset Staging (`datasets/raw/`):**
  - [`all_product.csv`](datasets/raw/all_product.csv) (`66 × 7`): `id, name, category, description, price, hpp, composition`
  - [`clean_transmart_transaction.csv`](datasets/raw/clean_transmart_transaction.csv) (`2.093 × 15`): `order_number, supplier_invoice_number, transaction_date, invoice_date, qty, price, branch_code, document_name, product_id, category, hpp, product_name, transmart_id, consignment, city`
  - [`clean_event_transaction.csv`](datasets/raw/clean_event_transaction.csv) (`393 × 8`): `product_id, product_clean, transaction_date, event, price, qty, total_price, hpp`
  - [`clean_expense_transaction.csv`](datasets/raw/clean_expense_transaction.csv) (`152 × 8`): `transaction_date, description, payment_method, category_name, report_treatment, amount, source_file, orig_row`
- **Konfigurasi Aturan Eksternal (`pipelines/config/`):** `master_transmart_branches.csv` (`9` cabang), `product_alias_mapping.csv` (`55` alias produk), `manual_overrides.csv` (`0` aturan aktif saat ini), `expense_category_mapping.csv` (`16` aturan), `expense_payment_mapping.csv` (`6` aturan), dan `expense_manual_overrides.csv` (`9` aturan).

---

## 4. Alur Pengolahan Data (Data Wrangling), Hasil Analisis, & Rekomendasi

```mermaid
flowchart LR
    subgraph G["1. Gathering & Ingestion"]
        P["258 PDF Transmart (PFI & DRAFT)"] --> S1["extract_transmart_pdf.py (SHA-256)"]
        E["Rekap Event Bazar"] --> R2["clean_event_transaction.csv (393)"]
        C["Cash Book Jan–Mar 2026"] --> P3["03_expense_processing.ipynb"]
        K["Katalog 66 SKU"] --> R4["all_product.csv (66)"]
    end

    subgraph AC["2. Assessing, Cleaning, & Relasional"]
        S1 -->|"2.098 baris"| P0["00_transmart_cleaning.ipynb (QG 9/9)"]
        P0 -->|"2.093 baris"| P1["01_income_processing.ipynb (36/36 cek)"]
        R2 --> P1
        R4 --> P1
        P1 --> REL["11 Tabel Relasional CSV (datasets/processed/relational/)"]
        P3 -->|"152 baris (11/11 cek)"| REL
    end

    subgraph OUT["3. Analisis, Forecasting Prep, & Dashboard"]
        REL --> NB["Notebooks 02, 03, 04, 05"]
        REL --> FE["02_forecasting_feature_engineering.ipynb"]
        FE --> FC["model_ready_dataset.csv (564x25)"]
        REL --> APP["Dashboard Streamlit (4 Halaman)"]
        FC --> APP
    end
```

### 4.1 Gathering (Pengumpulan & Ekstraksi Data)
1. **PDF Invoice Transmart ([`pipelines/extract_transmart_pdf.py`](pipelines/extract_transmart_pdf.py)):**
   - Scanner berbasis `PyMuPDF` tanpa OCR yang mendukung 2 tata letak resmi: **Proforma Invoice (`PFI`)** (8 kolom tabel) dan **Invoice `DRAFT`** (10 kolom tabel).
   - Menerapkan manifest SHA-256 ([`ingestion_manifest.csv`](datasets/ingestion/pdf/ingestion_manifest.csv)) agar eksekusi inkremental hanya memindai PDF baru (`--rebuild` untuk scan ulang penuh), serta mencatat PDF bermasalah ke `datasets/ingestion/review/failed_pdfs/`.
   - Menangani dokumen multi-halaman (hingga 3 halaman), halaman tanpa tabel, nama produk 2 baris (*wrapped text*), `22` nomor order alfanumerik (mis. `4017A4583`), serta validasi silang `abs(sum(qty * harga_float) - TOTAL HARGA) <= 1.0` sebelum pembulatan integer pada 3 SKU BOGO (`44338`, `45869`, `46946`).
   - **Hasil Stage 1:** **`258/258` PDF PASS** (`252` PFI + `6` DRAFT, `0` gagal) → [`raw_transmart_invoices.csv`](datasets/ingestion/extracted/raw_transmart_invoices.csv) (`2.098` baris).
2. **Data Event, *Cash Book* Pengeluaran, & Katalog Produk:**
   - Rekap transaksi bazar disatukan ke format tabular bersih `clean_event_transaction.csv` (`393` baris, `0` null).
   - Ekspor mentah *Cash Book Report* (`raw_cashbook_jan_mar_2026.csv`) dikumpulkan beserta header/footer asli sebagai dasar audit rekonsiliasi saldo (`Rp 78.705.947`), bersama master katalog `all_product.csv` (`66` SKU).

### 4.2 Assessing (Penilaian Kualitas Data)

| Sumber Data | Temuan Kualitas Data (*Assessing*) | Jumlah / Cakupan | Dampak jika Tidak Ditangani |
|---|---|---|---|
| **Transmart** | Duplikasi invoice `DRAFT` vs `PFI` pada `order_number = 107252022` | `5` baris duplikat | Penghitungan ganda unit terjual & omzet |
| **Transmart** | Variasi penulisan nama produk VMS, prefiks `AK `/`AK ROTI `, & typo (mis. `double chees`) | `55` variasi mentah → `53` SKU | Produk gagal bergabung (*join*) ke katalog & HPP |
| **Transmart** | Item tumpang tindih pada cabang & tanggal yang sama dari 2 nomor invoice berbeda | `17` baris item | Melanggar Primary Key komposit `(sale_id, product_id)` |
| **Event Bazar** | Baris transaksi berharga `Rp 0` pada event `BRILIAN` (`22–23 Sep 2026`, kemungkinan tester/bonus) | `6` baris (`6` unit, HPP `Rp 41.700`) | Melanggar constraint `price > 0` pada `sale_items` |
| **Event Bazar** | *Outlier* harga ekstrem (`price > 1,5×` harga katalog; contoh `P002` tercatat `Rp 166.000` vs katalog `Rp 16.800`) | `6` baris (selisih `+Rp 311.800`) | Menggelembungkan total omzet & merusak rata-rata harga |
| **Event Bazar** | Inkonsistensi penulisan `ICE_BSD` vs `ICE BSD` serta jeda antar-hari pada event `SMESCO` | `1` nama event & `3` periode | Event terpecah di visualisasi & durasi periode salah |
| **Pengeluaran** | Baris non-tabular (header/footer laporan), `1` typo tahun (`2029 → 2026`), `3` kategori kosong, `5` salah kategori (`keju parmesan`, `plastik`, `foil mini`), & `6` variasi metode bayar (termasuk `rekening bank`, `shopee`) | `152` baris aktif (`9` override) | Gagal parsing, salah klasifikasi OpEx vs COGS, & gagal enum |
| **Pengeluaran** | Pasangan *exact-duplicate* resmi pada laporan *Cash Book* (`01 Feb 2026 \| sukma jaya plastik \| QRIS \| Rp 75.000`) & data Januari hanya memuat `4` baris gaji | `1` pasang & `4` baris Jan | Jika dihapus, total tidak cocok dengan Cash Book; jika Jan disamakan bulan penuh, tren MoM bias |
| **Forecasting** | *Forecast lead time* `6` hari + *reporting delay* `1` hari membuat data `t-1` belum tersedia saat prediksi; sel kosong antarpekan bukan berarti penjualan nol | `47` pekan × `53` SKU | Kebocoran data (*data leakage*) & evaluasi model bias |

### 4.3 Cleaning, Transformasi Relasional, Feature Engineering, & Quality Gate

1. **Stage 2 — Cleaning Transmart ([`00_transmart_cleaning.ipynb`](pipelines/00_transmart_cleaning.ipynb)):**
   - Normalisasi nama produk & cabang via [`product_alias_mapping.csv`](pipelines/config/product_alias_mapping.csv) (`55` alias → `53` SKU) dan [`master_transmart_branches.csv`](pipelines/config/master_transmart_branches.csv) (`9` cabang).
   - Deduplikasi dengan prioritas `PFI > DRAFT` memangkas `2.098 → 2.093` baris (`257` invoice unik, `6.461` unit, `Rp 94.979.796`).
   - Menjalankan **Quality Gate `9/9 PASS`** (`0` produk/cabang tak terpetakan); jika suatu saat muncul item baru, baris otomatis diekspor ke `datasets/ingestion/review/unmapped_rows/`.
2. **Stage 3 — Integrasi Penjualan ke Skema Relasional ([`01_income_processing.ipynb`](pipelines/01_income_processing.ipynb)):**
   - **Porsi Transmart:** Agregasi header `sales` per `(branch_id, transaction_date)` (`252` transaksi) dan `sale_items` per `(branch_id, transaction_date, product_id)` (`2.076` item setelah validasi 1 harga & 1 HPP unik per grup).
   - **Porsi Event:** Menghapus `6` baris `price <= 0` (`393 → 387` transaksi), mengimputasi `6` *outlier* harga dengan **median harga non-outlier produk yang sama di event** (koreksi `−Rp 311.800`), menormalisasi `ICE_BSD → ICE BSD`, dan memecah `event_periods` apabila jeda antar-tanggal `> 7` hari (`SMESCO` menjadi `3` periode). Karena bazar tidak memiliki `order_number`, dipertahankan relasi `1:1` (`387` `sales` ↔ `387` `sale_items`, `534` unit, `Rp 10.209.825`).
   - **Validasi Dinamis (`36/36 PASS`):** Lulus uji PK, seluruh FK, aturan XOR `sales`, `subtotal == quantity * unit_price`, dan rekonsiliasi 100% (`639` `sales`, `2.463` `sale_items`, `6.995` unit, `Rp 105.189.621`).
3. **Pipeline Pengeluaran *Cash Book* ([`03_expense_processing.ipynb`](pipelines/03_expense_processing.ipynb)):**
   - Mem-parsing `raw_cashbook_jan_mar_2026.csv`, menerapkan `expense_payment_mapping.csv` (`rekening bank` & `shopee` → `TRANSFER`), `expense_category_mapping.csv`, dan `expense_manual_overrides.csv` (`9/9` aturan).
   - Mempertahankan pasangan *exact-duplicate* resmi dengan log audit agar rekonsiliasi `Rp 0` selisih (`Rp 78.705.947`).
   - Memecah ke `expense_categories.csv` (`12` kategori) dan `expenses.csv` (`152` transaksi) dengan **11/11 validasi PASS**.
4. **Stage 4 — Feature Engineering Forecasting Anti-Leakage ([`02_forecasting_feature_engineering.ipynb`](pipelines/02_forecasting_feature_engineering.ipynb)):**
   - Mengagregasi penjualan Transmart pada grid mingguan `W-TUE` (Rabu–Selasa) dan menyeleksi **`12` SKU *eligible*** (syarat: `>= 20` pekan observasi, *effective coverage* `>= 75%`, *trailing gap* `<= 2` pekan: `P006`, `P008`, `P009`, `P010`, `P015`, `P016`, `P017`, `P019`, `P020`, `P022`, `P023`, `P024`).
   - Menerapkan split kronologis *walk-forward*: `35` pekan `Train` / `6` pekan `Validation` (mulai `2026-09-03`) / `6` pekan `Test` (mulai `2026-10-15`).
   - Menjamin nol kebocoran data: `lag_1` dinonaktifkan (`availability_rule: available_at_proxy <= forecast_origin`), hanya `lag_2..lag_5`, statistik bergulir (`rolling_mean_2/4`, `rolling_std_4`, `rolling_median_4`, `rolling_observed_count_4`, `weeks_since_last_observation`), dan fitur cabang (`branch_count_lag_2`, `branch_count_rolling_mean_4`) yang diaktifkan, lalu diverifikasi lewat *Integrity & Round-Trip Validation*.

> **Menangani Produk/Cabang/Kategori Baru Tanpa Mengubah Kode:**  
> Jika *Quality Gate* menemukan baris baru di `datasets/ingestion/review/unmapped_rows/`, tambahkan pemetaannya ke file CSV di `pipelines/config/` (`product_alias_mapping.csv`, `master_transmart_branches.csv`, `expense_category_mapping.csv`, atau `*_manual_overrides.csv`), lalu jalankan ulang notebook pipeline terkait.

---

### 4.4 Jawaban Pertanyaan Bisnis, Rekomendasi, & Keterbatasan

#### Ringkasan Jawaban 9 Pertanyaan Bisnis

1. **Q-01 — Pareto Produk Transmart:**
   - **Top 10 SKU** menyumbang **`4.945` unit (`76,54%`)** dari total `6.461` unit (`P016` *Double Choco Sweet Bread* `666` / `10,31%`, `P024` *Double Cheese* `644` / `9,97%`, `P017` *Sosis* `630` / `9,75%`, diikuti `P015`, `P022`, `P021`, `P019`, `P023`, `P020`, `P006`).
   - Batas **80% kumulatif** terlampaui pada **produk ke-12**, yakni `P001` (*Cranberry Cheese Sourdough*, `127` unit, kumulatif **`81,04%`**). Sembilan varian *Sweet Bread* teratas saja menyumbang **`73,98%`** total volume.
2. **Q-02 — Tren 4 Pekan Terakhir (`04 Nov – 01 Des` vs `07 Okt – 03 Nov 2026`):**
   - Total volume naik **`+17,5%`** (`343 → 403` unit).
   - **8 Produk Naik `> +25%`:** Volume besar: `P017` (`+83,3%`, `24 → 44`), `P020` (`+79,2%`, `24 → 43`), `P018` (`+45,7%`, `35 → 51`), `P019` (`+41,7%`, `12 → 17`), `P016` (`+33,3%`, `33 → 44`); basis kecil: `P009` (`+166,7%`), `P062` (`+133,3%`), `P007` (`+60,0%`).
   - **2 Produk Turun `< -25%`:** `P064` *Bolu Banana Bogo Bbm* (`-93,8%`, `16 → 1`) dan `P003` *Smoke Beef Sourdough* (`-100,0%`, `3 → 0`). `9` produk stabil (`±25%`), `1` produk baru muncul (`P065` *Cheese*, `0 → 4`).
3. **Q-03 — Estimasi Laba Kotor & 4 Kuadran (`53` SKU Transmart):**
   - Seluruh `53` SKU bermargin positif (`19,05%–77,54%`) dengan total estimasi laba kotor **`Rp 53.968.746`** (margin **`56,8%`**; laba kotor historis aktual `Rp 53.996.496`).
   - **Kuadran 1 — Unggulan (`5` SKU: `P028`, `P053`, `P063`, `P066`, `P064` | `Rp 7,69 jt`):** Volume & margin tinggi.
   - **Kuadran 2 — Penggerak Volume (`23` SKU | `Rp 39,83 jt` / `73,8%` total laba):** Tulang punggung harian (*Sweet Bread*, *White Bread*, *Sourdough*).
   - **Kuadran 3 — Spesialis / Musiman (`22` SKU | `Rp 6,07 jt`):** Margin/unit sangat tinggi (`Rp 47–60 rb/unit`), mayoritas *Cookies* & *Hampers* Hari Raya.
   - **Kuadran 4 — Prioritas Evaluasi (`3` SKU: `P025` `Rp 213 rb`, `P030` `Rp 97,2 rb`, `P029` `Rp 62,5 rb`):** Volume & margin di bawah median (`17` unit & `Rp 24.869/unit`).
4. **Q-04 — Performa 9 Cabang Transmart per Pekan Aktif (`W-TUE`):**
   - Cabang mapan (`>= 10` pkn aktif) terproduktif: **Transmart Cibubur** (`45` pkn: **`47,0` unit/pkn**, **`Rp 609.234/pkn`**), **Bintaro Jakarta** (`44` pkn: `34,2` unit/pkn, `Rp 400.807/pkn`), **Central Park** (`40` pkn: `31,5` unit/pkn, **`Rp 499.171/pkn`**), dan **Kota Kasablanka** (`39` pkn: `17,5` unit/pkn namun omzet tinggi **`Rp 420.354/pkn`** karena seluruh Top 5-nya adalah *White Bread*).
   - `Bekasi Juanda` (`3` pkn: `35,3` unit/pkn) & `Cilandak` (`5` pkn: `3,6` unit/pkn) ditandai sebagai **sampel pendek (`< 10` pkn)**.
5. **Q-05 — Performa Event Bazar (`31 Agu – 29 Okt 2026`):**
   - **KEMENHUT** mencatat rata-rata harian tertinggi (`Rp 1.384.000/hari`, `66` pcs), namun baru `1` hari transaksi. Event terbaik & paling stabil multi-hari adalah **MENARA MERDEKA** (`2` hari berturut-turut, `103` pcs, omzet terbesar `Rp 1.961.600` atau **`Rp 980.800/hari`**), diikuti `DETOS` (`Rp 620.650/hari`) dan `BRILIAN` (`Rp 608.533/hari`).
   - Event instansi/kantor (`KEMENHUT`, `MENARA MERDEKA`, `DETOS`, `WALKOT`, `BMS`) didominasi **`salt bread`** (*Original Salt Bread* `113` pcs lintas 6 event & *Garlic Cheese Salt Bread* `48` pcs), sedangkan `BRILIAN` & `SMESCO` condong ke **`sourdough`** (*Cranberry Cheese Sourdough*).
6. **Q-06 — Kontribusi Kategori Sepanjang 2026 (`6.995` pcs, `Rp 105.189.621`):**
   - Porsi kanal: **Mitra Bisnis (Transmart)** **`90,3%` omzet** (`Rp 94,98 jt`, `6.461` pcs) dan **Event** **`9,7%` omzet** (`Rp 10,21 jt`, `534` pcs).
   - **Top 2 kategori** (`sweet bread` `47,7%` omzet / `73,1%` qty + `white bread` `20,3%` omzet / `12,2%` qty) menyumbang **`68,0%` omzet & `85,3%` volume**; **Top 4** (+ `hampers` `7,7%` + `sourdough` `6,7%`) menembus **`82,5%` omzet**.
   - **`salt bread`** (`2,6%` omzet tahunan) baru dijual 2 bulan eksklusif di Event (`0%` Transmart) tetapi langsung menjadi **#1 volume (`32,8%`) & #2 omzet (`27,0%`) Event**. Tiga kategori terbawah sejati (`roll bread`, `loaf bread`, `chiffon`) hanya menyumbang **`2,0%` omzet** gabungan.
7. **Q-07 — Struktur & Pareto Pengeluaran (`Rp 78.705.947`, `152` trx, `31` hari aktif):**
   - Klasifikasi akuntansi: `OPERATING_EXPENSE` **`Rp 41.678.000` (`52,95%`)**, `COGS_PURCHASE` **`Rp 34.860.447` (`44,29%`)**, `OWNER_DRAW_OR_PETTY_CASH` `Rp 1.302.500` (`1,65%`), dan `UNCLASSIFIED` `Rp 865.000` (`1,10%`).
   - Cukup **3 kategori teratas** sudah melewati Pareto 80% (**`86,98%`**): `Gaji & Upah` (`Rp 33,60 jt` / `42,69%`), `Bahan Baku` (`Rp 26,06 jt` / `33,11%`), dan `Perlengkapan Packaging` (`Rp 8,80 jt` / `11,18%`).
8. **Q-08 — Pola Waktu & Siklus Arus Kas Keluar:**
   - Hampir separuh kas keluar terkonsentrasi pada **Siklus Gajian (Tgl 10–11)** sebesar **`Rp 36.739.427` (`46,68%`)**, diikuti Tengah Bulan Tgl 12–25 (`21,67%`), Akhir Bulan/Rekap Tgl 26–31 (`19,22%`), dan Awal Bulan Tgl 1–9 (`12,42%`).
   - Pengeluaran **Maret 2026** (`Rp 28.208.185`, `26` trx) turun **`-27,11%`** (`-Rp 10.489.577`) dibanding **Februari 2026** (`Rp 38.697.762`, `122` trx). Januari (`Rp 11.800.000`) hanya memuat `4` transaksi gaji `10 Jan 2026`.
9. **Q-09 — Profil Metode Pembayaran & Pos Khusus:**
   - **`TRANSFER`** mendominasi nilai (**`Rp 41.305.900` / `52,48%`**, `54` trx, mean `Rp 764.924`, median `Rp 149.750`), **`TUNAI`** sebesar `Rp 26.506.327` (`33,68%`, `38` trx, median `Rp 170.288`, max `Rp 7.500.000`), sedangkan **`QRIS`** tertinggi secara frekuensi (**`60` trx / `39,47%`**) namun hanya `13,84%` nilai (`Rp 10.893.720`, median `Rp 102.500`).
   - Pos `Kas Kecil` (`7` trx, `Rp 1,30 jt`) dan `Lain-lain` (`5` trx, `Rp 865 rb`) dipisahkan agar tidak bercampur dengan beban operasional maupun belanja bahan.

#### Rekomendasi Bisnis untuk Pemilik Usaha (Owner)

| Area Keputusan | Rekomendasi Konkret | Dampak Bisnis yang Diharapkan |
|---|---|---|
| **Produksi Harian & Tren** | Amankan stok `12` SKU Pareto 80% (khususnya `9` varian *Sweet Bread*); naikkan kuota mingguan `5` SKU *Sweet Bread* yang tumbuh `> +25%` (`P017`, `P020`, `P018`, `P019`, `P016`); evaluasi SKU Kuadran 4 (`P025`, `P029`, `P030`) & `P064`/`P003`. | Mencegah *stock-out* produk penyumbang omzet utama dan mengurangi risiko roti tidak terjual. |
| **Alokasi Cabang Transmart** | Prioritaskan kuota *White Bread* di **Kota Kasablanka**, dan fokuskan *Sweet Bread* di **Cibubur**, **Bintaro**, **Central Park**, **Cempaka Putih**, & **Cijantung**. | Penjualan per cabang lebih efisien mengikuti karakter pembeli lokal. |
| **Ekspansi Event & Produk** | Utamakan event instansi/perkantoran (`MENARA MERDEKA`, `KEMENHUT`) dengan stok utama *Salt Bread*, naikkan porsi *Sourdough* di bazar tipe `BRILIAN`/`SMESCO`, **uji coba memasukkan `salt bread` ke konsinyasi Transmart**, serta pertimbangkan sistem *made-to-order* untuk `roll bread`, `loaf bread`, dan `chiffon`. | Mengoptimalkan ROI bazar harian sekaligus membuka sumber omzet baru di kanal konsinyasi. |
| **Pengendalian Kas & Biaya** | Siapkan *cash buffer* menjelang **tanggal 10–11** (`46,68%` arus kas keluar) dan **akhir bulan** (`19,22%`); fokuskan negosiasi pemasok pada `Bahan Baku` & `Perlengkapan Packaging`; kurangi pos `Lain-lain` (`UNCLASSIFIED`) pada pencatatan kas berikutnya. | Menjaga likuiditas operasional dan meningkatkan akurasi laporan laba usaha. |

---

## 5. Petunjuk Setup Environment, Menjalankan Aplikasi, & Dokumentasi Dasbor

### 5.1 Setup Environment Lokal

```powershell
# 1. Masuk ke folder data-science
cd data-science

# 2. Buat & aktifkan virtual environment
python -m venv .venv
# Windows (PowerShell):
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

# 3. Install dependencies utama (analisis, dashboard Streamlit, pengujian pytest)
pip install -r requirements.txt

# 4. (Opsional) Install dependency scanner PDF Stage 1 (PyMuPDF)
pip install -r requirements-ingest.txt

# 5. (Opsional) Jika pytest belum terpasang di environment Anda
pip install pytest
```

### 5.2 Urutan Menjalankan Pipeline & Notebook (Lokal & Google Colab)

Jalankan tahapan dari hulu ke hilir secara berurutan:
1. `python pipelines/extract_transmart_pdf.py` — Scan PDF baru secara inkremental ke `raw_transmart_invoices.csv` (tambahkan `--rebuild` untuk scan ulang penuh).
2. [`pipelines/00_transmart_cleaning.ipynb`](pipelines/00_transmart_cleaning.ipynb) — Standarisasi, mapping alias, deduplikasi, dan **Quality Gate** → `clean_transmart_transaction.csv`.
3. [`pipelines/01_income_processing.ipynb`](pipelines/01_income_processing.ipynb) — Gabung Transmart + Event + Katalog → `9` tabel relasional penjualan di `datasets/processed/relational/`.
4. [`pipelines/03_expense_processing.ipynb`](pipelines/03_expense_processing.ipynb) — Bersihkan *Cash Book* → `expense_categories.csv` & `expenses.csv` di `datasets/processed/relational/`.
5. [`pipelines/02_forecasting_feature_engineering.ipynb`](pipelines/02_forecasting_feature_engineering.ipynb) — Hasilkan 4 artefak siap latih di `datasets/processed/forecasting/`.
6. Jalankan notebook analisis di `notebooks/`: [`02_transmart_sales_analysis.ipynb`](notebooks/02_transmart_sales_analysis.ipynb), [`03_event_sales_analysis.ipynb`](notebooks/03_event_sales_analysis.ipynb), [`04_forecasting_data_exploration.ipynb`](notebooks/04_forecasting_data_exploration.ipynb), dan [`05_expense_analysis.ipynb`](notebooks/05_expense_analysis.ipynb).

> **Mode Lokal vs Google Colab:** Notebook menyediakan switch `IS_COLAB` pada sel konfigurasi awal (`False` untuk lokal di VS Code/Jupyter, `True` untuk Google Colab dengan Google Drive; khusus `03_event_sales_analysis.ipynb` mendeteksi environment secara otomatis).

### 5.3 Dokumentasi Dasbor Interaktif Streamlit (`dashboard/app.py`)

> **Akses Live Dashboard (Streamlit Community Cloud):** [https://adiskiranibakerydashboard.streamlit.app/](https://adiskiranibakerydashboard.streamlit.app/)

```powershell
# Pastikan berada di folder data-science dengan .venv aktif
streamlit run dashboard/app.py
```
Buka browser di **`http://localhost:8501`**.

#### Peta 4 Halaman Dasbor & Fitur Utama

| Halaman Sidebar | Sumber Data Default | KPI & Tab Analisis | Fitur Interaktif Khusus |
|---|---|---|---|
| **1. Konsinyasi Transmart** | `datasets/processed/relational/` (kanal `CONSIGNMENT`) | **5 KPI Executive Pulse** + **5 Tab**: `Ringkasan Tren`, `Pareto Produk` (`Q-01`), `Tren Kuota` (`Q-02`), `Estimasi Laba` (`Q-03` 4 kuadran), `Performa Cabang` (`Q-04`) + **4 Kartu Sorotan Aksi Cepat** | Preset kategori *Produk Harian Saja*, filter cabang & tanggal, unggah CSV Transmart + tombol unduh template, ekspor CSV |
| **2. Event & Kategori** | `datasets/processed/relational/` (lintas kanal `EVENT` + `CONSIGNMENT`) | **5 KPI** + **3 Tab**: `Performa Event` (`Q-05`), `Produk Event` (`Q-05` Top-N & Heatmap Event × Produk), `Kategori & Kanal` (`Q-06` 11 kategori) + **3 Kartu Insight** | Sakelar basis rata-rata harian (*Hari Transaksi* vs *Hari Terjadwal*), preset periode 1 klik, unggah CSV Event + template |
| **3. Pengeluaran & Arus Kas** | `datasets/processed/relational/` (`expenses.csv`, `expense_categories.csv`) | **5 KPI** + **3 Tab**: `Struktur Biaya` (`Q-07` + slider batas Pareto), `Pola Waktu` (`Q-08` siklus & MoM Feb vs Mar), `Pembayaran & Pos Khusus` (`Q-09` + transparansi `Kas Kecil` & `Lain-lain`) + **3 Kartu Insight** | Preset *Operasional Penuh (Feb–Mar 2026)*, filter klasifikasi akuntansi/kategori/metode bayar, unggah CSV Pengeluaran + template |
| **4. Forecasting Mingguan** | `datasets/processed/forecasting/` + bundel model `.joblib` (`model-dev/model_artifacts/adiskirani_forecast_bundle.joblib`, fallback `ai-service/models/sales_forecasting/`) | **5 KPI** + **3 Tab**: `Prediksi & Simulasi`, `Histori & Akurasi` (backtest 47 pekan), `Evaluasi Model` (benchmark 17 model & error per SKU) + **3 Kartu Insight** | **Dual-Mode Inferensi** (Bundle Lokal `.joblib` vs **Live API FastAPI** `POST /api/v1/forecast`), **Simulator *What-If*** interaktif (`lag_2`, `lag_3`, `rolling_mean_4`), filter cakupan `12` SKU utama vs semua `53` SKU |

- **Fitur Global Lintas Halaman:** Filter interaktif di sidebar, tombol **Reset Filter**, tombol **Unduh CSV** pada setiap tabel detail, validasi unggahan file CSV dengan *fallback* otomatis ke dataset lokal jika file tidak valid, catatan metodologi & keterbatasan di tiap halaman, serta sakelar tema **Light / Dark Mode**.
- **Integrasi ke Aplikasi Web Tim:**
  - **Tim Full-Stack:** Seluruh definisi metrik, tabel relasional, dan spesifikasi tata letak di [`docs/specs/2026-12-13-overall-dashboard-fullstack-handover.md`](docs/specs/2026-12-13-overall-dashboard-fullstack-handover.md) diintegrasikan ke panel pemilik usaha (`/superadmin`) pada aplikasi web utama menggunakan endpoint `backend/src/routes/report.routes.js` (`/api/v1/reports/*`).
  - **Tim Gen AI:** Halaman `Forecasting Mingguan` terintegrasi langsung dengan bundel model dari `model-dev/` maupun live endpoint FastAPI (`ai-service/app/api/endpoints/forecast.py` & `backend/src/routes/forecast.routes.js`).

### 5.4 Menjalankan Pengujian Otomatis (`pytest`)

```powershell
# Dari dalam folder data-science/ dengan .venv aktif
pytest tests/ -v
```
Suite pengujian mencakup **`50` uji otomatis** (`23` Transmart, `15` Event & Kategori, `6` Pengeluaran, `6` Forecasting) yang memverifikasi rekonsiliasi 100% terhadap hasil notebook, *edge case* filter, validasi unggahan CSV, *builder* grafik Plotly (Light/Dark Mode), paritas inferensi *forecasting*, serta uji runtime `streamlit.testing.v1.AppTest`.

---

## Referensi Dokumen Pendukung
- Dokumentasi Teknis Lengkap (Track Event & Transmart): [`DATA_SCIENCE_DOCUMENTATION.md`](DATA_SCIENCE_DOCUMENTATION.md)
- Kontrak Skema Ekstraksi PDF Stage 1: [`pipelines/README.md`](pipelines/README.md)
- Definisi Skema Relasional: [`docs/data_schema.txt`](docs/data_schema.txt)
- Daftar Pertanyaan Bisnis: [`docs/analytical_questions.txt`](docs/analytical_questions.txt)
- Spesifikasi Serah-Terima Full-Stack: [`docs/specs/2026-12-13-overall-dashboard-fullstack-handover.md`](docs/specs/2026-12-13-overall-dashboard-fullstack-handover.md)
