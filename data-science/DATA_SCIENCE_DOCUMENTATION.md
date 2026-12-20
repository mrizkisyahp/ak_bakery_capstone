# Dokumentasi Teknis Tim Data Science — Adiskirani Bakery (AK)

> **Proyek:** Capstone Project — Adiskirani Bakery (`ak_bakery_capstone`) — Program ASAH 2026 (Dicoding Indonesia × GoTo)  
> **Divisi:** Data Science Specialist Track (`data-science/`)  
> **Status Data:** `100% Data Primer UMKM` · **Pengujian:** `50/50 pytest PASS` · **Live Dashboard:** [adiskiranibakerydashboard.streamlit.app](https://adiskiranibakerydashboard.streamlit.app/)  
> **Cakupan Dokumen:** Dokumentasi teknis mendalam *end-to-end* seluruh alur kerja tim Data Science untuk **3 Domain** (**Event & Kontribusi Kategori**, **Konsinyasi Transmart & Forecasting**, serta **Pengeluaran & Arus Kas**), mulai dari *ingestion* & *data wrangling*, pembentukan **11 tabel relasional**, analisis **9 pertanyaan bisnis (`Q-01` s.d. `Q-09`)**, penyajian di **Dashboard Streamlit 4 Halaman**, kesiapan dataset *forecasting* anti-*data leakage*, hingga integrasi lintas tim (*Full-Stack* & *Next-Gen AI*).

---

## Daftar Isi
1. [Ringkasan Eksekutif & Arsitektur End-to-End](#1-ringkasan-eksekutif--arsitektur-end-to-end)
2. [Skema Relasional Bersama (11 Tabel Data Science)](#2-skema-relasional-bersama-11-tabel-data-science)
3. [Track A — Data Event & Kontribusi Kategori Produk (`Q-05` & `Q-06`)](#3-track-a--data-event--kontribusi-kategori-produk-q-05--q-06)
4. [Track B — Konsinyasi Transmart & Forecasting (`Q-01` s.d. `Q-04`)](#4-track-b--konsinyasi-transmart--forecasting-q-01-sd-q-04)
5. [Track C — Pengeluaran & Arus Kas *Cash Book* (`Q-07` s.d. `Q-09`)](#5-track-c--pengeluaran--arus-kas-cash-book-q-07-sd-q-09)
6. [Integrasi Lintas Tim & Panduan Reproduksibilitas](#6-integrasi-lintas-tim--panduan-reproduksibilitas)

---

## 1. Ringkasan Eksekutif & Arsitektur End-to-End

Tim Data Science mengolah seluruh data primer operasional **Adiskirani Bakery (AK)**—meliputi arsip PDF invoice konsinyasi **Transmart** (`9` cabang), rekap bazar **Event** instansi, katalog produk, dan laporan ***Cash Book***—menjadi satu basis data relasional terstandar (`11` tabel CSV), menjawab **9 pertanyaan bisnis (`Q-01` s.d. `Q-09`)**, menyajikannya dalam **Dashboard Analitik Streamlit 4 Halaman** yang modular, menyerahkan spesifikasi metrik ke tim *Full-Stack*, serta menyiapkan dataset panel mingguan anti-*data leakage* untuk tim *Next-Gen AI*.

### Alur Kerja End-to-End Tim Data Science

```mermaid
flowchart LR
    subgraph S1["Tahap 1: Gathering & Cleaning Mentah (100% Data Primer)"]
        E1["Rekap Transaksi Event"] --> E3["datasets/raw/clean_event_transaction.csv (393 x 8)"]
        T1["258 PDF Invoice Transmart"] --> T2["extract_transmart_pdf.py + 00_transmart_cleaning.ipynb (QG 9/9)"]
        T2 --> T3["datasets/raw/clean_transmart_transaction.csv (2.093 x 15)"]
        C1["Cash Book Jan–Mar 2026"] --> C2["pipelines/03_expense_processing.ipynb"]
        P1["Katalog 66 SKU"] --> P2["datasets/raw/all_product.csv (66 x 7)"]
    end

    subgraph S2["Tahap 2: ETL 11 Tabel Skema Relasional"]
        E3 --> ETL["pipelines/01_income_processing.ipynb (36/36 cek)"]
        T3 --> ETL
        P2 --> ETL
        ETL --> REL["datasets/processed/relational/ (11 Tabel CSV: 9 Penjualan + 2 Pengeluaran)"]
        C2 -->|"152 baris (11/11 cek)"| REL
    end

    subgraph S3["Tahap 3: Analisis Bisnis & Forecasting Prep"]
        REL --> AN_E["notebooks/03_event_sales_analysis.ipynb (Q-05, Q-06)"]
        REL --> AN_T["notebooks/02_transmart_sales_analysis.ipynb (Q-01 s.d. Q-04)"]
        REL --> AN_X["notebooks/05_expense_analysis.ipynb (Q-07 s.d. Q-09)"]
        REL --> FC["04_forecasting_data_exploration.ipynb + 02_forecasting_feature_engineering.ipynb"]
        FC --> FC_OUT["datasets/processed/forecasting/ (564 x 25) → Tim Gen AI"]
    end

    subgraph S4["Tahap 4: Dashboard 4 Halaman, Testing, & Handover"]
        REL --> APP["dashboard/app.py (4 Halaman Streamlit + Plotly)"]
        FC_OUT --> APP
        AN_E -. rekonsiliasi 100% .-> APP
        AN_T -. rekonsiliasi 100% .-> APP
        AN_X -. rekonsiliasi 100% .-> APP
        APP --> TEST["pytest tests/ (50 Uji Otomatis PASS)"]
        REL -.->|"Handover Spec"| WEB["Web App /superadmin → Tim Full-Stack"]
    end
```

### Peta Artefak Tiga Domain

| Komponen | Track A — Event & Kontribusi Kategori | Track B — Konsinyasi Transmart & Forecasting | Track C — Pengeluaran & Arus Kas |
|---|---|---|---|
| **Pertanyaan Bisnis** | `Q-05` (Performa Event & Top-3 Produk) & `Q-06` (Kontribusi Kategori 2026) | `Q-01` (Pareto), `Q-02` (Tren 4 Pekan), `Q-03` (Estimasi Laba Kotor), & `Q-04` (Performa 9 Cabang) | `Q-07` (Struktur & Pareto Biaya), `Q-08` (Siklus Harian & MoM Feb–Mar), & `Q-09` (Metode Bayar & Pos Khusus) |
| **Ingestion & Cleaning** | `datasets/raw/clean_event_transaction.csv` (`393 × 8`) | `pipelines/extract_transmart_pdf.py` + `pipelines/00_transmart_cleaning.ipynb` + `pipelines/config/` → `clean_transmart_transaction.csv` (`2.093 × 15`) | `datasets/ingestion/` (`raw_cashbook_jan_mar_2026.csv`) + `pipelines/config/expense_*.csv` → `clean_expense_transaction.csv` (`152 × 8`) |
| **ETL Skema Relasional** | `pipelines/01_income_processing.ipynb` → `9` tabel penjualan | `pipelines/01_income_processing.ipynb` → `9` tabel penjualan | `pipelines/03_expense_processing.ipynb` → `2` tabel pengeluaran (`expense_categories`, `expenses`) |
| **Notebook Analisis** | `notebooks/03_event_sales_analysis.ipynb` | `notebooks/02_transmart_sales_analysis.ipynb` | `notebooks/05_expense_analysis.ipynb` |
| **Forecasting Prep** | — | `notebooks/04_forecasting_data_exploration.ipynb` & `pipelines/02_forecasting_feature_engineering.ipynb` → `datasets/processed/forecasting/` | — |
| **Halaman Dashboard** | `dashboard/pages_view/event_category_page.py` | `dashboard/pages_view/transmart_page.py` & `dashboard/pages_view/forecast_page.py` | `dashboard/pages_view/expense_page.py` |
| **Pengujian Otomatis** | `tests/test_dashboard_event_category.py` (`15` uji) | `tests/test_dashboard_transmart.py` (`23` uji) & `tests/test_dashboard_forecast.py` (`6` uji) | `tests/test_dashboard_expense.py` (`6` uji) |

---

## 2. Skema Relasional Bersama (11 Tabel Data Science)

Seluruh hasil pembersihan dari Track Event (`clean_event_transaction.csv`), Track Transmart (`clean_transmart_transaction.csv`), dan katalog master produk (`all_product.csv`) disatukan oleh [`pipelines/01_income_processing.ipynb`](pipelines/01_income_processing.ipynb) menjadi **9 tabel relasional penjualan**, sementara [`pipelines/03_expense_processing.ipynb`](pipelines/03_expense_processing.ipynb) menghasilkan **2 tabel relasional pengeluaran**. Seluruh **11 tabel** disimpan di `datasets/processed/relational/` sesuai spesifikasi [`docs/data_schema.txt`](docs/data_schema.txt).

### Urutan Pembentukan Tabel (Mengikuti Dependensi Foreign Key)
```text
product_categories -> products -> sales_channels -> consignment_partners -> consignment_branches -> events -> event_periods -> sales -> sale_items
expense_categories -> expenses
```

### Diagram Entitas-Relasi (ERD)

```mermaid
erDiagram
    product_categories {
        int id PK
        string category_name
    }
    products {
        string id PK
        int product_category_id FK
        string product_name
        int price
        int hpp
        string description
        string composition
    }
    sales_channels {
        int id PK
        string sales_channel_name
        string channel_kind
    }
    consignment_partners {
        int id PK
        string consignment_partner_name
    }
    consignment_branches {
        int id PK
        int partner_id FK
        string consignment_branch_name
        string address
        string city
        string branch_code
    }
    events {
        int id PK
        string event_name
        string description
    }
    event_periods {
        int id PK
        int event_id FK
        date starts_at
        date ends_at
        string location
    }
    sales {
        int id PK
        int channel_id FK
        int branch_id FK
        int event_period_id FK
        date transaction_date
        int total_amount
    }
    sale_items {
        int sale_id PK, FK
        string product_id PK, FK
        int quantity
        int unit_price
        int unit_hpp
        int subtotal
        int hpp_total
    }
    expense_categories {
        int id PK
        string category_name
        string report_treatment
    }
    expenses {
        int id PK
        int category_id FK
        date transaction_date
        int amount
        string payment_method
        string description
    }

    product_categories ||--o{ products : "mengkategorikan"
    consignment_partners ||--o{ consignment_branches : "memiliki cabang"
    events ||--|{ event_periods : "memiliki periode"
    sales_channels ||--o{ sales : "kanal penjualan"
    consignment_branches |o--o{ sales : "cabang konsinyasi (nullable)"
    event_periods |o--o{ sales : "periode event (nullable)"
    sales ||--|{ sale_items : "terdiri dari item"
    products ||--o{ sale_items : "terjual pada"
    expense_categories ||--o{ expenses : "mengkategorikan"
```

### Ringkasan Dataset Relasional Terkini

| # | Nama Tabel (`datasets/processed/relational/`) | Dimensi (Baris × Kolom) | Peran Utama |
|---|---|---:|---|
| 1 | `product_categories.csv` | `11 × 2` | Master 11 kategori produk (urut alfabetis, `id 1..11`) |
| 2 | `products.csv` | `66 × 7` | Master 66 SKU produk (`P001`–`P066`) beserta harga katalog & HPP (`56` SKU aktif terjual lintas channel) |
| 3 | `sales_channels.csv` | `2 × 3` | `1: Mitra Bisnis (CONSIGNMENT)`, `2: Event (EVENT)` |
| 4 | `consignment_partners.csv` | `1 × 2` | `1: Transmart` |
| 5 | `consignment_branches.csv` | `9 × 6` | Master 9 cabang Transmart (urut `transmart_id 1..9`) |
| 6 | `events.csv` | `8 × 3` | Master 8 nama event bazar unik (`id 1..8`) |
| 7 | `event_periods.csv` | `10 × 5` | 10 periode penyelenggaraan event (`SMESCO` 3 periode, 7 event lain 1 periode) |
| 8 | `sales.csv` | `639 × 6` | Header transaksi (`252` Mitra Bisnis + `387` Event; `branch_id` dan `event_period_id` XOR); total omzet **Rp 105.189.621** (`2026-01-13` s.d. `2026-12-01`) |
| 9 | `sale_items.csv` | `2.463 × 7` | Detail item transaksi (`2.076` Mitra Bisnis + `387` Event); composite PK `(sale_id, product_id)`; total **`6.995` unit** & HPP **Rp 44.535.300** |
| 10 | `expense_categories.csv` | `12 × 3` | Master 12 kategori pengeluaran & klasifikasi `report_treatment` |
| 11 | `expenses.csv` | `152 × 6` | Transaksi arus kas keluar *Cash Book* (`2026-01-10` s.d. `2026-03-29`); total **Rp 78.705.947** |

---

## 3. Track A — Data Event & Kontribusi Kategori Produk (`Q-05` & `Q-06`)

### 3.1 Ruang Lingkup & Pertanyaan Bisnis
Track Event menangani seluruh alur data penjualan **Event / Bazar** Adiskirani Bakery serta analisis **Kontribusi Kategori Produk** lintas channel sepanjang 2026, menjawab dua pertanyaan bisnis dari [`docs/analytical_questions.txt`](docs/analytical_questions.txt):
1. **`Q-05` (Performa Event):** *Event mana yang memiliki rata-rata penjualan per hari terbaik beserta 3 produk terlaris di setiap event (`31 Agu – 29 Okt 2026`)?*
2. **`Q-06` (Kontribusi Kategori Lintas Kanal):** *Berapa kontribusi (`%`) tiap kategori produk terhadap total kuantitas dan total omzet sepanjang `2026` (`13 Jan – 1 Des 2026`, lintas Konsinyasi & Event)?*

---

### 3.2 Tahap 1 — Pembersihan Data Mentah Event (`Raw -> clean_event_transaction.csv`)
Rekap transaksi mentah dari masing-masing bazar dibersihkan untuk menyatukan seluruh catatan event ke format tabular tunggal, menstandarkan nama kolom & format tanggal (`YYYY-MM-DD`), membersihkan variasi nama produk mentah menjadi `product_clean`, memetakan ke `product_id` (`P001`–`P066`) dan `hpp` dari `all_product.csv`, serta menghitung `total_price = qty * price`.

#### Output Tahap 1 — [`datasets/raw/clean_event_transaction.csv`](datasets/raw/clean_event_transaction.csv)
- **Dimensi & Kelengkapan:** `393` baris × `8` kolom (`product_id`, `product_clean`, `transaction_date`, `event`, `price`, `qty`, `total_price`, `hpp`), **`0` null** di seluruh kolom.
- **Cakupan Data:**
  - **Rentang tanggal:** `2026-08-31` s.d. `2026-10-29` (`17` hari bertransaksi unik).
  - **Jumlah event:** `8` event unik (`SMESCO`, `BRILIAN`, `DETOS`, `MENARA MERDEKA`, `KEMENHUT`, `ICE_BSD`, `WALKOT`, `BMS`).
  - **Kesesuaian katalog:** `26` SKU aktif, cocok `100%` terhadap `all_product.csv` (`0` mismatch pada `product_id`, `product_clean`, maupun `hpp`), termasuk 3 produk kategori `salt bread` (`P011`, `P013`, `P014`) yang **eksklusif terjual di channel Event**.
  - **Konsistensi aritmetika awal:** `0` selisih pada `total_price == qty * price`; total awal `540` unit, omzet `Rp 10.521.625`, HPP `Rp 3.593.700`.

---

### 3.3 Tahap 2 — Ekstraksi ke Skema Relasional Data Science (`pipelines/01_income_processing.ipynb`)
File `clean_event_transaction.csv` diproses di [`pipelines/01_income_processing.ipynb`](pipelines/01_income_processing.ipynb) (rincian desain pada [`docs/plans/plan_dataset_processing.md`](docs/plans/plan_dataset_processing.md)) bersama katalog produk dan data Transmart.

#### A. Pra-Pemrosesan & Pembersihan Lanjutan Data Event
1. **Kunci Urutan Sementara (`_orig_row`):** Menyimpan indeks baris asli CSV sebagai *tie-breaker* pengurutan deterministik dan pemetaan 1:1 `sales` -> `sale_items` (dihapus sebelum ekspor).
2. **Normalisasi Teks & Nama Event:** Merapikan spasi tepi (`.str.strip()`) dan menormalisasi `ICE_BSD` -> `ICE BSD`.
3. **Validasi Ketat:** Memastikan `transaction_date` valid `YYYY-MM-DD`, seluruh nilai numerik bulat (`int64`), `qty > 0`, `hpp > 0`, `total_price == qty * price`, serta `0` mismatch terhadap `all_product.csv`.
4. **Penghapusan Baris `price <= 0` (`393 -> 387` baris):** Menghapus **6 baris berharga `Rp 0`** pada event `BRILIAN` (`2026-09-22` dan `2026-09-23`, total `6` unit, HPP `Rp 41.700`, kemungkinan tester/bonus) dengan log audit lengkap agar seluruh item memenuhi syarat ketat `price > 0`.
5. **Imputasi 6 Baris Outlier Harga (`price > 1,5×` harga katalog):** Setiap outlier harga tinggi diimputasi memakai **median harga non-outlier produk yang sama di data event** (fallback harga katalog jika tidak ada transaksi non-outlier), lalu `total_price` dihitung ulang (`qty * price`). Seluruh 6 produk memiliki `8–34` transaksi pembanding dengan median bulat `100%` (total koreksi omzet **−Rp 311.800**):

| Baris Asli | Event & Tanggal | Produk | Qty | Harga Katalog | Harga Lama | Median Baru | Selisih Omzet |
|---:|---|---|---:|---:|---:|---:|---:|
| 11 | `SMESCO` (`2026-08-31`) | `P022` — *Smoke Beef Personal Sweet Bread* | 2 | Rp12.500 | Rp40.300 | Rp12.500 | −Rp55.600 |
| 91 | `WALKOT` (`2026-10-21`) | `P001` — *Cranberry Cheese Sourdough* | 1 | Rp16.800 | Rp35.000 | Rp16.600 | −Rp18.400 |
| 139 | `DETOS` (`2026-10-03`) | `P009` — *Whole Chocochips White Bread* | 1 | Rp35.000 | Rp85.000 | Rp35.000 | −Rp50.000 |
| 184 | `DETOS` (`2026-10-03`) | `P008` — *Tawar Jadul White Bread* | 1 | Rp24.900 | Rp40.000 | Rp25.000 | −Rp15.000 |
| 291 | `BRILIAN` (`2026-09-22`) | `P003` — *Smoke Beef Sourdough* | 1 | Rp16.800 | Rp40.000 | Rp16.600 | −Rp23.400 |
| 354 | `BRILIAN` (`2026-09-21`) | `P002` — *Cranberry Choco Sourdough* | 1 | Rp16.800 | Rp166.000 | Rp16.600 | −Rp149.400 |

6. **Tanpa Deduplikasi & Tanpa Agregasi (`1 baris bersih = 1 transaksi`):** Karena catatan bazar tidak memiliki `order_number`, baris berulang pada `(event, transaction_date, product_id)` merepresentasikan transaksi pembeli yang berbeda pada hari yang sama sehingga dipertahankan utuh (`387` transaksi).

#### B. Pemetaan ke Tabel Relasional & Rekonsiliasi Event
- **`sales_channels`:** `id = 2`, `sales_channel_name = "Event"`, `channel_kind = "EVENT"`.
- **`events` (`8` baris, `id 1..8`):** Urut tanggal transaksi terawal lalu alfabetis (`1: SMESCO`, `2: BRILIAN`, `3: DETOS`, `4: MENARA MERDEKA`, `5: KEMENHUT`, `6: ICE BSD`, `7: WALKOT`, `8: BMS`).
- **`event_periods` (`10` baris, `id 1..10`):** Memecah periode jika jeda antar-tanggal **> 7 hari** (`SMESCO` terpecah menjadi **3 periode**: `2026-08-31`, `2026-09-14`, `2026-10-28`; `BMS` tetap 1 periode `2026-10-26..2026-10-29`). Lokasi: `DETOS -> Depok`, `ICE BSD -> Tangerang`, lainnya `Jakarta`.
- **`sales` & `sale_items` (porsi Event):** Tepat **`387` baris `sales`** (`channel_id = 2`, `branch_id = NULL`, `event_period_id` terisi) berelasi **1:1** dengan **`387` baris `sale_items`** via `_orig_row`, dengan `subtotal == quantity * unit_price` dan `hpp_total == quantity * unit_hpp` lulus ketat (`0` selisih).
- **Rekonsiliasi Akhir Event:** `393 − 6 (price=0) = 387` baris | **`534` unit** | Omzet `Rp 10.521.625 − Rp 311.800` = **`Rp 10.209.825`** | HPP **`Rp 3.552.000`**.

---

### 3.4 Tahap 3 — Analisis Bisnis Event & Kontribusi Kategori (`notebooks/03_event_sales_analysis.ipynb`)
Notebook [`notebooks/03_event_sales_analysis.ipynb`](notebooks/03_event_sales_analysis.ipynb) (mendukung deteksi otomatis Google Colab vs Lokal) memuat tabel relasional dari `datasets/processed/relational/`, memverifikasi integritas (`0` transaksi kosong, `0` item yatim, `0` selisih subtotal), dan menjawab `Q-05` & `Q-06`.

#### Hasil `Q-05` — Performa Event Bazar & Top-3 Produk (`31 Agu – 29 Okt 2026`)

| Peringkat | Event | Lokasi | Periode | Hari Jadwal / Trx | Jumlah Trx | Total Qty | Total Omzet | Omzet / Hari Trx | Produk #1 (Qty) |
|---:|---|---|---:|---:|---:|---:|---:|---:|---|
| 1 | **KEMENHUT** *(1 hari)* | Jakarta | 1 | 1 / 1 | 54 | 66 | Rp1.384.000 | **Rp1.384.000** | *Original Salt Bread* (23) |
| 2 | **MENARA MERDEKA** *(paling stabil)* | Jakarta | 1 | 2 / 2 | 68 | 103 | Rp1.961.600 | **Rp980.800** | *Original Salt Bread* (40) |
| 3 | **DETOS** | Depok | 1 | 2 / 2 | 55 | 65 | Rp1.241.300 | **Rp620.650** | *Original Salt Bread* (17) |
| 4 | **BRILIAN** | Jakarta | 1 | 3 / 3 | 84 | 97 | Rp1.825.600 | **Rp608.533** | *Cranberry Cheese Sourdough* (13) |
| 5 | **WALKOT** | Jakarta | 1 | 3 / 3 | 61 | 77 | Rp1.557.400 | **Rp519.133** | *Original Salt Bread* (19) |
| 6 | **BMS** | Jakarta | 1 | 4 / 2 | 26 | 51 | Rp895.400 | **Rp447.700** | *Garlic Cheese Salt Bread* (17) |
| 7 | **SMESCO** | Jakarta | 3 | 3 / 3 | 36 | 70 | Rp1.184.725 | **Rp394.908** | *Cranberry Cheese Sourdough* (13) |
| 8 | **ICE BSD** *(sampel sangat kecil)* | Tangerang | 1 | 1 / 1 | 3 | 5 | Rp159.800 | **Rp159.800** | *Cranberry Choco Sourdough* (3) |

- **Event terbaik & paling konsisten:** **MENARA MERDEKA** (`2` hari berturut-turut, volume tertinggi `103` pcs, omzet terbesar `Rp 1,96 jt`). **KEMENHUT** unggul pada rata-rata harian (`Rp 1,38 jt/hari`), namun sampelnya baru `1` hari.
- **Sensitivitas basis pembagi hari (`BMS`):** Dengan basis hari transaksi (`2` hari), `BMS` di posisi `#6` (`Rp 447,7 rb/hari`, di atas `SMESCO`); jika dibagi hari terjadwal (`4` hari), turun menjadi `Rp 223,9 rb/hari`.
- **Pola produk unggulan:** Event instansi/kantor (`KEMENHUT`, `MENARA MERDEKA`, `DETOS`, `WALKOT`, `BMS`) didominasi **salt bread** (*Original Salt Bread* `113` pcs lintas 6 event & *Garlic Cheese Salt Bread* `48` pcs). Event `BRILIAN` dan `SMESCO` condong ke **sourdough** (*Cranberry Cheese Sourdough* `13` pcs di masing-masing event).

#### Hasil `Q-06` — Kontribusi Kategori Produk Sepanjang 2026 (`13 Jan – 1 Des 2026`)
Total lintas channel: **`6.995` pcs** dan **`Rp 105.189.621`** (**Mitra Bisnis:** `Rp 94,98 jt` / `90,3%` omzet & `6.461` pcs; **Event:** `Rp 10,21 jt` / `9,7%` omzet & `534` pcs).

| Kategori | Qty (pcs) | Kontribusi Qty | Omzet | Kontribusi Omzet | Kumulatif Omzet | Harga Rata-Rata/pcs | Porsi Transmart (% Omzet) | Porsi Event (% Omzet) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `sweet bread` | 5.115 | 73,1% | Rp50.227.575 | 47,7% | 47,7% | Rp9.820 | 50,8% | 19,3% |
| `white bread` | 854 | 12,2% | Rp21.353.500 | 20,3% | 68,0% | Rp25.004 | 19,1% | 31,7% |
| `hampers` | 68 | 1,0% | Rp8.085.000 | 7,7% | 75,7% | Rp118.897 | 8,5% | 0,0% |
| `sourdough` | 469 | 6,7% | Rp7.095.600 | 6,7% | 82,5% | Rp15.129 | 5,3% | 20,1% |
| `cookies` | 62 | 0,9% | Rp4.625.000 | 4,4% | 86,9% | Rp74.597 | 4,9% | 0,0% |
| `cake` | 111 | 1,6% | Rp4.575.772 | 4,4% | 91,2% | Rp41.223 | 4,8% | 0,0% |
| `sponge cake` | 95 | 1,4% | Rp4.329.774 | 4,1% | 95,3% | Rp45.577 | 4,4% | 1,2% |
| `salt bread` | 175 | 2,5% | Rp2.759.900 | 2,6% | 98,0% | Rp15.771 | 0,0% | 27,0% |
| `roll bread` | 18 | 0,3% | Rp1.080.000 | 1,0% | 99,0% | Rp60.000 | 1,1% | 0,0% |
| `loaf bread` | 11 | 0,2% | Rp625.000 | 0,6% | 99,6% | Rp56.818 | 0,6% | 0,7% |
| `chiffon` | 17 | 0,2% | Rp432.500 | 0,4% | 100,0% | Rp25.441 | 0,5% | 0,0% |

- **Konsentrasi Pareto:** Top-2 (`sweet bread` + `white bread`) menyumbang **85,3% volume** & **68,0% omzet**; Top-3 (+ `hampers`) = **75,7% omzet**; Top-4 (+ `sourdough`) = **82,5% omzet**.
- **Kontras volume vs nilai per pcs:** `sweet bread` mendominasi volume (`73,1%`) namun hanya `47,7%` omzet (`≈Rp 9,8 rb/pcs`), sedangkan kategori *high-ticket* (`hampers` `≈Rp 118,9 rb/pcs`, `cookies` `≈Rp 74,6 rb/pcs`, `cake`, `sponge cake`, `white bread`) menghasilkan porsi omzet jauh melampaui volumenya.
- **Pemisahan `salt bread` dari 3 kategori buntut:** Tiga kategori terbawah sejati (`roll bread`, `loaf bread`, `chiffon`) hanya menyumbang **2,0% omzet & 0,7% qty** gabungan sepanjang 11 bulan. Sebaliknya, **`salt bread` (`2,6%` omzet tahunan) adalah bintang baru Event** — baru dijual 2 bulan di Event (`0%` di Transmart) namun langsung menjadi **#1 volume (`32,8%` qty) & #2 omzet (`27,0%`) di Event**.

---

### 3.5 Tahap 4 — Dashboard Streamlit & Pengujian (Halaman Event & Kategori)
Implementasi halaman **Event & Kategori** di [`dashboard/app.py`](dashboard/app.py) menggunakan arsitektur modular bebas duplikasi:

| Modul (`data-science/`) | Tanggung Jawab |
|---|---|
| `dashboard/components/sidebar.py` | Filter global halaman Event & Kategori: sumber data (Lokal vs Unggah CSV Event), preset periode 1 klik (`Sepanjang 2026` / `Periode Event 31 Agu–30 Okt` / `Manual`), filter Channel, Event, Kategori, & Reset. |
| `dashboard/services/event_category_loader.py` | Loader CSV relasional lintas channel (bebas `streamlit`) + parser unggahan 1 file CSV Event (mendukung `clean_event_transaction.csv` & template standar, auto-lookup kategori katalog, validasi ketat, & *fallback* aman ke dataset lokal). |
| `dashboard/services/event_category_metrics.py` | Perhitungan murni (`100%` sinkron Notebook 03): 5 KPI, statistik 8 event (sakelar *Hari Transaksi* vs *Hari Terjadwal*), Top-N produk + Heatmap Event × Produk, serta kontribusi 11 kategori & komposisi channel. |
| `dashboard/services/event_category_insights.py` | Generator dinamis **3 kartu Insight** + 5 catatan keterbatasan metodologi. |
| `dashboard/components/event_category_charts.py` | Builder grafik Plotly interaktif untuk 3 tab dengan kode warna terstandar (keandalan sampel, kontras channel, semantik kategori). |
| `dashboard/pages_view/event_category_page.py` | Layout: **5 KPI** → **Tab 1 (`Performa Event`)** → **Tab 2 (`Produk Event`)** → **Tab 3 (`Kategori & Kanal`)** → **3 Kartu Insight** + **Expander Metodologi** + tombol ekspor CSV. |
| `tests/test_dashboard_event_category.py` | **15 uji otomatis (`pytest`)**: rekonsiliasi 100% terhadap Notebook 03, *edge case* filter, upload CSV Event, builder Plotly, & uji runtime `AppTest`. |

### 3.6 Rekomendasi Bisnis & Keterbatasan Track Event
- **Rekomendasi:** Utamakan event instansi/kantor (tipe `MENARA MERDEKA`, `KEMENHUT`) dengan stok utama *salt bread* (*Original* & *Garlic Cheese*) + pendamping *Cranberry Cheese Sourdough*; naikkan *sourdough* pada event tipe `BRILIAN`/`SMESCO`; **uji coba membawa `salt bread` masuk ke konsinyasi Transmart**; dan pertimbangkan sistem *by-order* untuk `roll bread`, `loaf bread`, serta `chiffon`.
- **Keterbatasan:** Event baru berdurasi `1–3` hari transaksi (`ICE BSD` hanya `3` transaksi), data 2026 baru hingga `1 Des 2026` (puncak Natal/akhir tahun belum penuh), dan biaya booth, event batal, serta stok awal/sisa (*sell-through*) belum tercatat.

---

## 4. Track B — Konsinyasi Transmart & Forecasting (`Q-01` s.d. `Q-04`)

### 4.1 Ruang Lingkup & Pertanyaan Bisnis
Track Transmart mengolah seluruh arsip invoice konsinyasi **Transmart** (`258` dokumen PDF, `9` cabang, rentang **`13 Januari – 1 Desember 2026`**), menjawab **4 pertanyaan bisnis operasional** (`Q-01` s.d. `Q-04`), membangun halaman **Konsinyasi Transmart** & **Forecasting Mingguan** di Dashboard Streamlit, serta menyiapkan dataset panel forecasting mingguan:
1. **`Q-01` (Pareto Kuantitas):** Produk apa saja yang masuk **Top 10 penyumbang kuantitas terbesar**, berapa `%` kontribusinya, dan pada produk ke berapa kumulatif melewati **80%** sebagai prioritas produksi?
2. **`Q-02` (Tren 4 Pekan):** Berapa `%` perubahan rata-rata kuantitas per pekan tiap produk pada **4 pekan terakhir (`04 Nov – 01 Des 2026`)** dibanding **4 pekan sebelumnya (`07 Okt – 03 Nov 2026`)**, dan produk mana yang melewati ambang **`±25%`**?
3. **`Q-03` (Estimasi Laba Kotor):** Berapa estimasi laba kotor per unit (`harga bersih terbaru − HPP tetap`) dan total laba kotor per produk untuk menentukan kelayakan produk (4 kuadran)?
4. **`Q-04` (Performa Cabang):** Cabang Transmart mana yang paling produktif per **pekan aktif (`W-TUE`)**, dan produk apa saja Top 5 di tiap cabang sebagai dasar alokasi stok?

---

### 4.2 Tahap 1 — Ingestion PDF & Data Cleaning Transmart (`PDF -> clean_transmart_transaction.csv`)
Rancangan lengkap terdokumentasi di [`docs/plans/plan_transmart_cleaning_pipeline.md`](docs/plans/plan_transmart_cleaning_pipeline.md) dan [`pipelines/README.md`](pipelines/README.md), terbagi menjadi 2 tahap modular dengan aturan berbasis file konfigurasi (dapat diperbarui tanpa mengubah kode):

#### Stage 1 — Ekstraksi PDF (`pipelines/extract_transmart_pdf.py`)
- **Teknologi:** Skrip Python berbasis `PyMuPDF` (`requirements-ingest.txt`) yang mendukung 2 template dokumen Transmart: **Proforma Invoice (`PFI`)** dan **Invoice `DRAFT`**.
- **Mekanisme Idempoten & Audit:** Menggunakan manifest SHA-256 (`datasets/ingestion/pdf/ingestion_manifest.csv`) sehingga re-run inkremental hanya memindai PDF baru (`0,12` detik jika tidak ada file baru; `--rebuild` penuh `~3,0` detik). PDF rusak dicatat ke `datasets/ingestion/review/failed_pdfs/failed_pdfs_log.csv` tanpa menghentikan pipeline.
- **Kasus Khusus Tertangani:** PDF multi-halaman (hingga 3 halaman), halaman tanpa tabel, nama produk 2 baris (*wrapped text*), `22` nomor order alfanumerik (mis. `4017A4583`), validasi silang `abs(sum(qty * harga_float) - TOTAL HARGA) <= 1.0`, serta pembulatan harga desimal 3 SKU BOGO (`44338`, `45869`, `46946`).
- **Hasil Stage 1:** **`258/258` PDF PASS** (`252` PFI + `6` DRAFT, `0` gagal) → **`datasets/ingestion/extracted/raw_transmart_invoices.csv` (`2.098` baris × `12` kolom)**.

#### Stage 2 — Standarisasi, Mapping, & Quality Gate (`pipelines/00_transmart_cleaning.ipynb`)
- **Konfigurasi Eksternal (`pipelines/config/`):**
  - `product_alias_mapping.csv`: `55` pemetaan eksak nama mentah invoice (huruf kecil & lepas prefiks `AK `/`AK ROTI `, termasuk typo VMS seperti `double chees -> P024`) → `53` SKU valid di `all_product.csv`.
  - `master_transmart_branches.csv`: master `9` cabang Transmart beserta kode cabang 3 digit (`branch_num`) & prefiks order 4 digit (`order_prefix`).
  - `manual_overrides.csv`: tabel koreksi anomali teraudit berbasis nomor invoice (`0` aturan aktif saat ini karena seluruh tanggal telah terekstrak akurat dari PDF).
- **Deduplikasi & Quality Gate:** Membuang `5` baris duplikat `DRAFT` pada `order_number = 107252022` (prioritas `PFI > DRAFT`), memeriksa **Quality Gate `9/9 PASS`** (`0` unmapped produk/cabang; bila ada batch baru yang belum terdaftar, baris diekspor ke `datasets/ingestion/review/unmapped_rows/`), lalu mengekspor ke **`datasets/raw/clean_transmart_transaction.csv` (`2.093` baris × `15` kolom, `257` invoice unik, `53` SKU aktif, `6.461` unit, omzet `Rp 94.979.796`)**.

---

### 4.3 Tahap 2 — Ekstraksi ke Skema Relasional Data Science (`pipelines/01_income_processing.ipynb`)
File `clean_transmart_transaction.csv` diproses pada [`pipelines/01_income_processing.ipynb`](pipelines/01_income_processing.ipynb) (`dtype={"order_number": str}` untuk mendukung nomor order alfanumerik, lokal-first dengan fallback Google Drive):
- **Pra-pemrosesan Transmart:** Validasi tanggal `YYYY-MM-DD`, nilai `qty`/`price`/`hpp` positif & bulat (`int64`), serta deduplikasi protektif pada `(order_number, product_id)` dengan prioritas `document_name` non-null.
- **Pemetaan ke Tabel Relasional:**
  - **`sales_channels`:** `id = 1`, `sales_channel_name = "Mitra Bisnis"`, `channel_kind = "CONSIGNMENT"`.
  - **`consignment_partners`:** `id = 1`, `consignment_partner_name = "Transmart"`.
  - **`consignment_branches` (`9` baris, `id 1..9`):** Urut `transmart_id`, nama cabang diekstrak dari `branch_code`, `partner_id = 1`, `address = NULL` (tidak tersedia di sumber).
  - **`sales` (porsi Konsinyasi = `252` baris, `id 1..252`):** Agregasi harian per kombinasi unik `(branch_id, transaction_date)` urut kronologis, `channel_id = 1`, `event_period_id = NULL`, total omzet bersih **`Rp 94.979.796`**.
  - **`sale_items` (porsi Konsinyasi = `2.076` baris):** Agregasi per `(branch_id, transaction_date, product_id)` setelah assertion `1` harga & `1` HPP unik per grup (menggabungkan `17` baris item tumpang tindih dari 2 invoice di cabang & tanggal sama), memakai **harga aktual invoice** (`unit_price`), total **`6.461` unit**, omzet **`Rp 94.979.796`**, dan HPP **`Rp 40.983.300`**.
- **Validasi Dinamis (`36/36 PASS`):** Lulus seluruh uji PK, 8 FK, XOR `sales`, `subtotal == quantity * unit_price`, `sum(subtotal) == total_amount`, dan rekonsiliasi sumber vs output.

---

### 4.4 Tahap 3 — Analisis Bisnis Konsinyasi Transmart (`notebooks/02_transmart_sales_analysis.ipynb`)
Notebook [`notebooks/02_transmart_sales_analysis.ipynb`](notebooks/02_transmart_sales_analysis.ipynb) (rencana pada [`docs/plans/plan_transmart_analysis.md`](docs/plans/plan_transmart_analysis.md)) memuat tabel relasional khusus `CONSIGNMENT` / `Transmart` (`2.076` baris item, `252` transaksi, `6.461` unit, `Rp 94.979.796`, `53` SKU aktif, `9` cabang, periode **`13 Jan – 1 Des 2026`**).

#### 1. Hasil `Q-01` — Produk Prioritas Produksi (Pareto Kuantitas)
- **Top 10 penyumbang kuantitas** menghasilkan **`4.945` unit (`76,54%`)** dari total `6.461` unit:
  `P016` *Double Choco Sweet Bread* (`666` / `10,31%`), `P024` *Double Cheese* (`644` / `9,97%`), `P017` *Sosis* (`630` / `9,75%`), `P015` *Choco Banana* (`541` / `8,37%`), `P022` *Smoke Beef Personal* (`490` / `7,58%`), `P021` *Mesis* (`487` / `7,54%`), `P019` *Choco* (`483` / `7,48%`), `P023` *Strawberry Cheese* (`436` / `6,75%`), `P020` *Choco Cheese* (`403` / `6,24%`), dan `P006` *Milk Cheese White Bread* (`165` / `2,55%`).
- **Titik tembus 80%:** Tercapai pada **produk ke-12**, yaitu `P001` (*Cranberry Cheese Sourdough*, `127` unit, kumulatif **`81,04%`**), tepat setelah produk ke-11 (`P010` *Tawar Gandum White Bread*, `164` unit, kumulatif `79,07%`). Sembilan varian *Sweet Bread* teratas sendiri sudah menyumbang **`73,98%`** total volume.

#### 2. Hasil `Q-02` — Tren 4 Pekan Terakhir vs 4 Pekan Sebelumnya (Ambang `±25%`)
- Total volume 4 pekan terakhir (`04 Nov – 01 Des 2026`: **`403` unit**) naik **`+17,5%`** dibanding 4 pekan sebelumnya (`07 Okt – 03 Nov 2026`: **`343` unit**), dengan `20` produk aktif (`33` produk lain `0`, mayoritas musiman *Cookies* & *Hampers*).
- **8 Produk Naik `> +25%` (Indikasi Tambah Produksi):**
  - *Volume besar (tambah kuota harian):* `P017` (`+83,3%`, `24 -> 44` unit), `P020` (`+79,2%`, `24 -> 43`), `P018` (`+45,7%`, `35 -> 51` — penjualan tertinggi 4 pekan terakhir), `P019` (`+41,7%`, `12 -> 17`), `P016` (`+33,3%`, `33 -> 44`).
  - *Basis kecil (tambah bertahap):* `P009` (`+166,7%`, `3 -> 8`), `P062` (`+133,3%`, `3 -> 7`), `P007` (`+60,0%`, `5 -> 8`).
- **2 Produk Turun `< -25%` (Indikasi Kurangi / Evaluasi):** `P064` *Bolu Banana Bogo Bbm* (`-93,8%`, `16 -> 1` unit) dan `P003` *Smoke Beef Sourdough* (`-100,0%`, `3 -> 0` unit).
- **9 Produk Stabil (dalam `±25%`):** `P006`, `P022`, `P024`, `P010`, `P008`, `P021`, `P005`, `P023`, `P015`. **1 Produk Baru Muncul:** `P065` *Cheese* (`0 -> 4` unit).

#### 3. Hasil `Q-03` — Estimasi Laba Kotor & 4 Kuadran Kelayakan Produk
- Berbasis **harga bersih terbaru** & **HPP tetap**, seluruh 53 produk bermargin positif (`19,05%`–`77,54%`) dengan **total estimasi laba kotor `Rp 53.968.746`** (estimasi margin **`56,8%`**; pembanding laba kotor historis aktual **`Rp 53.996.496`**, selisih `−Rp 27.750` dari 2 tingkat harga historis pada `P018` dan `P062`).
- **Klasifikasi 4 Kuadran** (median `17` unit & `Rp 24.869/unit`):
  1. **Kuadran 1 — Unggulan (`5` SKU: `P028`, `P053`, `P063`, `P066`, `P064` | `Rp 7,69 jt`):** Volume & margin tinggi → wajib dipertahankan & dioptimalkan.
  2. **Kuadran 2 — Penggerak Volume (`23` SKU: *Sweet Bread* utama, *White Bread*, *Sourdough* | `Rp 39,83 jt`):** Tulang punggung laba harian (`73,8%` total estimasi laba, margin `~55–60%`) → pertahankan sebagai produk inti harian.
  3. **Kuadran 3 — Spesialis / Musiman (`22` SKU: *Cookies* & *Hampers* lainnya | `Rp 6,07 jt`):** Margin satuan sangat tinggi (`Rp 47 rb – Rp 60 rb/unit`), volume musiman → pertahankan khusus momen Hari Raya / *made-to-order*.
  4. **Kuadran 4 — Prioritas Evaluasi (`3` SKU: `P025` `Rp 213 rb`, `P030` `Rp 97,2 rb`, `P029` `Rp 62,5 rb`):** Volume & margin di bawah median → evaluasi ulang SKU (khususnya `P029` & `P030` dibanding `P028 Chiffon Cake Bogo` senilai `Rp 2,52 jt`).

#### 4. Hasil `Q-04` — Performa 9 Cabang per Pekan Aktif (`W-TUE`) & Alokasi Produk
- **Cabang mapan (`>= 10` pekan aktif) terproduktif:**
  1. **Transmart Cibubur (`45` pkn aktif):** #1 di volume & omzet — **`47,0` unit/pkn** & **`Rp 609.234/pkn`** (total `2.114` unit / `Rp 27,42 jt`).
  2. **Bintaro Jakarta (`44` pkn):** **`34,2` unit/pkn** & **`Rp 400.807/pkn`** (`1.503` unit / `Rp 17,64 jt`).
  3. **Central Park (`40` pkn):** **`31,5` unit/pkn** & **`Rp 499.171/pkn`** (#2 omzet/pkn; `1.260` unit / `Rp 19,97 jt`).
  4. **Kota Kasablanka (`39` pkn):** **`17,5` unit/pkn**, namun omzetnya tinggi di **`Rp 420.354/pkn`** karena **seluruh Top 5 produknya adalah *White Bread*** bernilai lebih tinggi (`P006`, `P010`, `P005`, `P009`, `P007`), berkebalikan dengan cabang lain yang didominasi *Sweet Bread*.
  5. **Cempaka Putih (`10` pkn):** `21,5` unit/pkn; **Mall Graha Cijantung (`27` pkn):** `16,4` unit/pkn; **Tangerang City (`10` pkn):** `11,8` unit/pkn.
- **Cabang sampel pendek (`< 10` pkn aktif):** `Transmart Bekasi Juanda` (`3` pkn: `35,3` unit/pkn) & `Cilandak` (`5` pkn: `3,6` unit/pkn) ditandai eksplisit sebagai sampel pendek.

---

### 4.5 Tahap 4 — Dashboard Streamlit & Pengujian (Halaman Konsinyasi Transmart)
Halaman **Konsinyasi Transmart** di [`dashboard/app.py`](dashboard/app.py) diimplementasikan mengikuti spesifikasi [`docs/specs/2026-12-08-transmart-dashboard-design.md`](docs/specs/2026-12-08-transmart-dashboard-design.md):

| Modul (`data-science/`) | Tanggung Jawab |
|---|---|
| `dashboard/services/data_loader.py` | Loader CSV relasional lokal + parser/validator unggahan 1 file CSV (mendukung tombol unduh template CSV & *fallback* aman ke dataset lokal). |
| `dashboard/services/transmart_metrics.py` | Perhitungan murni (`100%` sinkron Notebook 02): Executive Pulse (5 KPI + timeline `W-TUE`/bulanan), Pareto `Q-01`, Tren 4 Pekan `Q-02`, Estimasi Laba & 4 Kuadran `Q-03`, dan Performa Cabang `Q-04`. |
| `dashboard/services/insights.py` | Generator dinamis **4 kartu Sorotan Aksi Cepat** (Stok `Q-01`, Aksi Pekan Ini `Q-02`, Evaluasi Profit `Q-03`, Strategi Cabang `Q-04`) & 5 catatan metodologi. |
| `dashboard/components/transmart_charts.py` | Builder grafik Plotly interaktif (Pulse Timeline tanpa garis regresi linear karena $R^2 \le 0,1665$, Pareto dual-axis, Diverging Bar & Dumbbell `Q-02`, Scatter 4 Kuadran Log-Log/Linear `Q-03`, Ranking & Heatmap Cabang `Q-04`). |
| `dashboard/pages_view/transmart_page.py` | Layout **5 KPI** + **5 Tab** (`Ringkasan Tren`, `Pareto Produk`, `Tren Kuota`, `Estimasi Laba`, `Performa Cabang`) + filter global (termasuk preset *Produk Harian Saja* mengecualikan musiman) + tombol ekspor CSV per tabel. |
| `tests/test_dashboard_transmart.py` | **23 uji otomatis (`pytest`)**: rekonsiliasi `6/6` terhadap Notebook 02, *edge case* filter, validasi upload CSV, builder chart Plotly, & uji runtime `AppTest`. |

---

### 4.6 Tahap 5 — Eksplorasi & Feature Engineering Forecasting
Sebagai jembatan menuju tim `model-dev/` dan `ai-service/`, tim Data Science menyiapkan kontrak & dataset siap latih untuk forecasting penjualan mingguan konsinyasi Transmart melalui [`notebooks/04_forecasting_data_exploration.ipynb`](notebooks/04_forecasting_data_exploration.ipynb) dan [`pipelines/02_forecasting_feature_engineering.ipynb`](pipelines/02_forecasting_feature_engineering.ipynb):
- **Temuan Eksplorasi:** `96,26%` volume konsinyasi tercatat pada Senin (`34,07%`) & Selasa (`62,19%`); granularitas `product-week` (`33,08%` coverage) jauh lebih layak dibanding `product-branch-week` (`16,85%`, terlalu *sparse*); sinyal terkuat adalah `branch_count` ($r = 0,7771$) dan autokorelasi `lag_2` (hingga `0,5207`).
- **Output (`datasets/processed/forecasting/`):**
  - `model_ready_dataset.csv`: dataset panel mingguan **`564` baris × `25` kolom** (`12` produk *eligible* × `47` pekan `W-TUE`, `2026-01-13` s.d. `2026-12-01`).
  - `feature_dictionary.csv`: kamus dokumentasi lengkap 25 kolom.
  - `feature_sets.json`: definisi 7 paket fitur (`FS-01` s.d. `FS-07`, default `FS-02 = ["product_id", "lag_2", "lag_3", "rolling_mean_4"]`).
  - `forecasting_spec.json`: kontrak spesifikasi lengkap anti-*data leakage*.
- **Aturan & Desain Anti-Leakage:**
  - **Kriteria 12 SKU Eligible:** minimal `20` pekan terobservasi, *effective coverage* `>= 75%`, dan *max trailing gap* `<= 2` pekan (`P006`, `P008`, `P009`, `P010`, `P015`, `P016`, `P017`, `P019`, `P020`, `P022`, `P023`, `P024`).
  - **Split Kronologis *Walk-Forward*:** `35` pekan Train, `6` pekan Validation (mulai `2026-09-03`), `6` pekan Test (mulai `2026-10-15`).
  - **Fitur Aman Ketersediaan Data:** Karena *forecast lead time* `6` hari + *reporting delay* `1` hari, `lag_1` dinonaktifkan agar tidak terjadi kebocoran data; fitur aktif memakai `lag_2..lag_5`, statistik bergulir (`rolling_mean_2/4`, `rolling_std_4`, `rolling_median_4`, `rolling_observed_count_4`, `weeks_since_last_observation`), dan fitur sebaran cabang (`branch_count_lag_2`, `branch_count_rolling_mean_4`).
  - **Baseline & Metrik Evaluasi:** 3 baseline (`BL-01 Naive lag_2`, `BL-02 MA-2`, `BL-03 MA-4`) dievaluasi dengan metrik utama **`MAE`** dan **`WAPE`** (pendukung: `RMSE`, `Bias`, `Prediction Coverage`).

---

### 4.7 Tahap 6 — Dashboard Halaman 4: Forecasting Mingguan (`forecast_page.py`)
Halaman **Forecasting Mingguan** diimplementasikan mengikuti rencana [`docs/plans/plan_forecasting_dashboard.md`](docs/plans/plan_forecasting_dashboard.md) untuk menyajikan prediksi permintaan mingguan `W4` (model aktif `Adaptive50+Ridge` / `FS-02`) beserta interval konformal `p10–p90`:

| Modul (`data-science/`) | Tanggung Jawab |
|---|---|
| `dashboard/services/forecast_loader.py` | Loader artefak forecasting (`model_ready_dataset.csv`, benchmark & evaluasi) serta klien **Live API FastAPI** (`POST /api/v1/forecast`). |
| `dashboard/services/forecast_metrics.py` | Logika **Dual-Mode Inferensi** (Bundle Lokal `.joblib` vs Live API FastAPI), *backtest* 47 pekan, perhitungan 5 KPI, dan cakupan `12` SKU utama vs `53` SKU. |
| `dashboard/services/forecast_insights.py` | Generator dinamis **3 kartu Insight** serta catatan keterbatasan (*limitations notes*) forecasting. |
| `dashboard/components/forecast_charts.py` | **6 builder grafik Plotly**: Bar Horizontal W4 + *error bars* `p10–p90`, Bar Perbandingan *Simulator What-If*, Time-Series *Backtest* + *shaded band* `p10–p90`, Grouped Bar Aktual vs Prediksi (12 SKU), Benchmark 17 Model (`Val MAE` vs `Test MAE`), dan Error Uji per Produk (`MAE` & `WAPE %`). |
| `dashboard/pages_view/forecast_page.py` | Layout **5 KPI** + **3 Tab** (`Prediksi & Simulasi` lengkap dengan **Simulator *What-If*** & unduh CSV, `Histori & Akurasi`, `Evaluasi Model`) + **3 Kartu Insight**. |
| `tests/test_dashboard_forecast.py` | **6 uji otomatis (`pytest`)**: validasi inferensi lokal, filter cakupan SKU, builder grafik Plotly, & uji halaman `forecast_page`. |

### 4.8 Rekomendasi Bisnis & Keterbatasan Track Transmart
- **Rekomendasi Operasional:** Amankan stok 12 SKU Pareto 80% (khususnya 9 varian *Sweet Bread*); naikkan kuota mingguan 5 SKU *Sweet Bread* yang tumbuh `> +25%` (`P017`, `P020`, `P018`, `P019`, `P016`); pertahankan *Cookies* & *Hampers* secara musiman; evaluasi 3 SKU Kuadran 4 (`P025`, `P029`, `P030`); bedakan alokasi stok cabang (**White Bread** lebih besar di **Kota Kasablanka**, **Sweet Bread** di **Cibubur, Bintaro, Central Park, Cempaka Putih, Cijantung**); dan gunakan prediksi mingguan sebagai bahan pertimbangan perencanaan produksi serta belanja bahan baku.
- **Keterbatasan:** Angka profit merupakan **estimasi laba kotor** (HPP tetap, belum memperhitungkan biaya operasional, distribusi, maupun retur/roti rusak); `13` SKU katalog belum memiliki histori Transmart; `Bekasi Juanda` (`3` pkn) & `Cilandak` (`5` pkn) masih sampel pendek; dan pada forecasting, observasi kosong tidak otomatis berarti penjualan nol.

---

## 5. Track C — Pengeluaran & Arus Kas *Cash Book* (`Q-07` s.d. `Q-09`)

### 5.1 Ruang Lingkup & Pertanyaan Bisnis
Track Pengeluaran mengolah laporan ***Cash Book* Q1 (`10 Januari – 29 Maret 2026`)** (`152` transaksi pada `31` hari aktif, total **`Rp 78.705.947`**), menjawab **3 pertanyaan bisnis arus kas keluar** (`Q-07` s.d. `Q-09`) serta menyajikan halaman **Pengeluaran & Arus Kas** di Dashboard Streamlit:
1. **`Q-07` (Struktur & Pareto Biaya):** Bagaimana komposisi pengeluaran berdasarkan `report_treatment` dan `category_name`, serta kategori mana yang menembus **Pareto 80%**?
2. **`Q-08` (Pola Waktu & Pergeseran MoM):** Kapan lonjakan arus kas keluar terjadi secara harian/siklus bulanan, dan bagaimana pergeseran struktur **Februari vs Maret 2026**?
3. **`Q-09` (Metode Bayar & Pos Khusus):** Bagaimana perbandingan porsi nilai (Rp) terhadap frekuensi transaksi dan ukuran tiket antar metode (`TRANSFER`, `TUNAI`, `QRIS`), serta transparansi `Kas Kecil` & `Lain-lain`?

---

### 5.2 Tahap 1 & 2 — Pipeline Pembersihan & Skema Relasional (`pipelines/03_expense_processing.ipynb`)
Dirancang berdasarkan [`docs/plans/plan_expense_processing.md`](docs/plans/plan_expense_processing.md), [`pipelines/03_expense_processing.ipynb`](pipelines/03_expense_processing.ipynb) memproses `raw_cashbook_jan_mar_2026.csv` dengan aturan eksternal berbasis CSV di `pipelines/config/`:
- **Konfigurasi Eksternal:**
  - `expense_category_mapping.csv`: memetakan `16` variasi kategori mentah → `12` kategori standar dan klasifikasi `report_treatment` (`OPERATING_EXPENSE`, `COGS_PURCHASE`, `OWNER_DRAW_OR_PETTY_CASH`, atau `NULL` untuk `Lain-lain`).
  - `expense_payment_mapping.csv`: menormalisasi `6` variasi metode pembayaran → enum `TUNAI`, `QRIS`, atau `TRANSFER`.
  - `expense_manual_overrides.csv`: `9` aturan koreksi teraudit (termasuk `1` typo tahun `2029 -> 2026`, `3` kategori kosong, `5` salah kategori, serta pembersihan baris non-tabular).
- **Penanganan Kasus Khusus & Quality Gate (`11/11 PASS`):**
  - Pasangan *exact-duplicate* resmi *Cash Book* (`01 Feb | sukma jaya plastik | Rp 75.000`) dipertahankan karena memang transaksi sah (selisih rekonsiliasi **`Rp 0`** terhadap total *Cash Book* `Rp 78.705.947`).
  - Data Januari hanya memiliki `4` baris gaji, sehingga perbandingan *Month-over-Month* (MoM) dibatasi pada **Februari vs Maret 2026**.
  - Menghasilkan staging `datasets/raw/clean_expense_transaction.csv` (`152 × 8`) dan **2 tabel relasional** di `datasets/processed/relational/`: `expense_categories.csv` (`12 × 3`) dan `expenses.csv` (`152 × 6`).

---

### 5.3 Tahap 3 — Analisis Pengeluaran & Arus Kas (`notebooks/05_expense_analysis.ipynb`)
Notebook [`notebooks/05_expense_analysis.ipynb`](notebooks/05_expense_analysis.ipynb) menjawab `Q-07` s.d. `Q-09` dengan temuan utama:
- **Pareto Biaya (`Q-07`):** `OPERATING_EXPENSE` (`52,95%`) + `COGS_PURCHASE` (`44,29%`) menyerap **`97,25%`** arus kas keluar. **Top 3 kategori** sudah menembus Pareto 80% (**`86,98%`**): *Gaji & Upah* (`42,69%`), *Bahan Baku* (`33,11%`), dan *Packaging* (`11,18%`).
- **Siklus Waktu & MoM (`Q-08`):** **Tgl 10–11 (Siklus Gajian)** menyerap **`46,68%`** (`Rp 36,74 jt`) hanya dalam `5` hari aktif; **Akhir Bulan (Tgl 26–31)** menyerap **`19,22%`**. Total pengeluaran Maret (`Rp 28,21 jt`) turun **`-27,11%`** dari Februari (`Rp 38,70 jt`) karena `COGS_PURCHASE` turun `-55,12%` sementara *Gaji & Upah* naik `+175,86%`.
- **Metode Bayar & Pos Khusus (`Q-09`):** `TRANSFER` terbesar secara nilai (**`52,48%`**), disusul `TUNAI` (`33,68%`), sedangkan `QRIS` terbanyak secara frekuensi (**`39,47%`** / `60` transaksi) namun hanya **`13,84%`** nilai (belanja eceran). Terdapat `5` pos *Lain-lain* (`Rp 865 rb`) berstatus `UNCLASSIFIED`.

---

### 5.4 Tahap 4 — Dashboard & Pengujian (Halaman Pengeluaran & Arus Kas)

| Modul (`data-science/`) | Tanggung Jawab |
|---|---|
| `dashboard/services/expense_loader.py` | Loader `expenses.csv` & `expense_categories.csv` + parser unggahan CSV pengeluaran beserta validasi & *fallback* aman. |
| `dashboard/services/expense_metrics.py` | Perhitungan murni (`100%` sinkron Notebook 05): 5 KPI, struktur biaya & Pareto, pola waktu harian/siklus & MoM Feb–Mar, serta analisis metode pembayaran & pos khusus. |
| `dashboard/services/expense_insights.py` | Generator dinamis **3 kartu Insight** + catatan keterbatasan Q1. |
| `dashboard/components/expense_charts.py` | Builder grafik Plotly interaktif untuk 3 tab pengeluaran. |
| `dashboard/pages_view/expense_page.py` | Layout **5 KPI** + **3 Tab** (`Struktur Biaya` dengan slider Pareto, `Pola Waktu`, `Pembayaran & Pos Khusus`) + preset *Operasional Penuh (Feb–Mar 2026)* + **3 Kartu Insight**. |
| `tests/test_dashboard_expense.py` | **6 uji otomatis (`pytest`)**: rekonsiliasi angka Notebook 05, filter *report treatment*/kategori/metode bayar, & validasi chart. |

### 5.5 Rekomendasi Bisnis & Keterbatasan Track Pengeluaran
- **Rekomendasi:** Siapkan *cash buffer* **`~Rp 12 jt`** sebelum tanggal 10 tiap bulan untuk menghadapi puncak gajian; gabungkan belanja eceran `QRIS` (*Bahan Baku* & *Packaging*) menjadi belanja berkala; catat pengeluaran per tanggal kejadian; serta reklasifikasi `5` pos *Lain-lain* (`Rp 865 rb`).
- **Keterbatasan:** Cakupan data baru Q1 (`10 Jan – 29 Mar 2026`, dengan Januari hanya `4` baris gaji), sehingga **tidak boleh** dikurangkan langsung dari total omzet tahunan untuk menghitung laba bersih perusahaan.

---

## 6. Integrasi Lintas Tim & Panduan Reproduksibilitas

### 6.1 Titik Integrasi Lintas Tim
- **Tim Full-Stack (`backend/`, `frontend/`):** Menggunakan 11 tabel relasional sebagai acuan skema DB PostgreSQL dan mengimplementasikan spesifikasi metrik pada [`docs/specs/2026-12-13-overall-dashboard-fullstack-handover.md`](docs/specs/2026-12-13-overall-dashboard-fullstack-handover.md) ke panel `/superadmin` melalui `backend/src/routes/report.routes.js` (`/api/v1/reports/*`).
- **Tim Next-Gen AI (`ai-service/`, `model-dev/`):** Mengonsumsi `model_ready_dataset.csv`, `feature_sets.json`, dan `forecasting_spec.json` untuk pelatihan & evaluasi model, serta menyediakan endpoint prediksi `POST /api/v1/forecast` (`ai-service/app/api/endpoints/forecast.py` & `backend/src/routes/forecast.routes.js`) yang dikonsumsi langsung oleh halaman **Forecasting Mingguan** di Dashboard Streamlit.

### 6.2 Panduan Reproduksibilitas (Lokal & Google Colab)

Pastikan menggunakan virtual environment khusus `data-science/.venv`:

```powershell
# 1. Masuk ke folder data-science & buat/aktifkan virtual environment (Windows PowerShell)
cd data-science
python -m venv .venv
.\.venv\Scripts\Activate.ps1
# (macOS / Linux: source .venv/bin/activate)

# 2. Pasang dependency utama (+ opsional PyMuPDF untuk scanner PDF Stage 1)
pip install -r requirements.txt
pip install -r requirements-ingest.txt

# 3. (Opsional) Scan batch PDF Transmart baru secara incremental (--rebuild untuk scan ulang penuh)
python pipelines/extract_transmart_pdf.py

# 4. Jalankan notebook pipeline & analisis secara berurutan (pilih kernel data-science\.venv):
#    - pipelines/00_transmart_cleaning.ipynb
#    - pipelines/01_income_processing.ipynb
#    - pipelines/03_expense_processing.ipynb
#    - pipelines/02_forecasting_feature_engineering.ipynb
#    - notebooks/02_transmart_sales_analysis.ipynb
#    - notebooks/03_event_sales_analysis.ipynb
#    - notebooks/04_forecasting_data_exploration.ipynb
#    - notebooks/05_expense_analysis.ipynb

# 5. Jalankan seluruh 50 pengujian otomatis dashboard (23 Transmart + 15 Event & Kategori + 6 Expense + 6 Forecast)
pytest tests/ -v

# 6. Jalankan Dashboard Streamlit (buka http://localhost:8501)
streamlit run dashboard/app.py
```

> **Catatan Google Colab:** Seluruh notebook menyediakan switch `IS_COLAB = True` pada sel konfigurasi awal (khusus `03_event_sales_analysis.ipynb` mendeteksi Google Colab vs Lokal secara otomatis).
