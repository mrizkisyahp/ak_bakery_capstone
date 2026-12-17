# Data Science — Sistem Digital Adiskirani Bakery (AK)

> **Capstone Project — Program ASAH 2026 (Dicoding Indonesia × GoTo)**  
> **Track:** Data Science Specialist (`data-science/`)  
> **Status Data:** `100% Data Primer UMKM` · **Pengujian:** `50/50 pytest PASS` · **Live Dashboard:** [adiskiranibakerydashboard.streamlit.app](https://adiskiranibakerydashboard.streamlit.app/)

**Navigasi Cepat:** [Peta Pencapaian](#1-ringkasan-eksekutif--peta-pencapaian-tim-ds) · [Alur End-to-End](#2-alur-kerja-end-to-end) · [Insight & Rekomendasi](#3-sorotan-insight--rekomendasi-bisnis) · [Showcase Dashboard](#4-showcase-dashboard-interaktif-streamlit) · [Detail Teknis & Kamus Data](#5-detail-teknis-data-wrangling--kamus-data) · [Quick Start](#6-quick-start-setup-pipeline-dashboard--testing)

---

## 1. Ringkasan Eksekutif & Peta Pencapaian Tim DS

**Adiskirani Bakery (AK)** adalah UMKM produsen roti dan kue (beroperasi >5 tahun, melayani konsinyasi di 9 cabang **Transmart**, bazar/**Event** instansi, serta pesanan B2C). Sebelumnya, data penjualan dan pengeluaran masih tersebar di arsip PDF invoice konsinyasi, rekap bazar, dan *Cash Book*, sehingga pemilik usaha kesulitan menentukan kuota produksi harian, alokasi cabang, kontrol arus kas, dan perencanaan stok mingguan.

Tim **Data Science** mengubah seluruh data primer operasional tersebut menjadi basis data relasional terstandar, analisis 9 pertanyaan bisnis, dashboard analitik interaktif 4 halaman, spesifikasi metrik untuk aplikasi web utama, serta dataset *forecasting* anti-*data leakage* untuk tim Gen AI.

### Peta Pencapaian Utama ("At a Glance")

| Pilar Pekerjaan | Apa yang Dikerjakan Tim DS | Angka & Hasil Kunci | Artefak Utama |
|---|---|---|---|
| **1. Pipeline ETL & Skema Relasional** | Ekstraksi otomatis PDF invoice Transmart (`PyMuPDF` + manifest SHA-256), pembersihan data Event & *Cash Book* berbasis 6 tabel aturan CSV, serta *Quality Gate* otomatis. | `258/258` PDF PASS (`0` gagal) → **11 tabel relasional** (`639` transaksi, `2.463` item, `152` pengeluaran, `100%` data primer). | [`pipelines/`](pipelines/), [`datasets/processed/relational/`](datasets/processed/relational/) |
| **2. Analisis Bisnis 3 Domain** | Menjawab **9 pertanyaan bisnis (`Q-01` s.d. `Q-09`)** secara runtut dari *assessing* 6 dimensi hingga rekomendasi operasional untuk Owner. | `4` notebook analisis + validasi rekonsiliasi `100%` (`6.995` unit, omzet `Rp 105,19 jt`, pengeluaran Q1 `Rp 78,71 jt`). | [`notebooks/02–05`](notebooks/), [`DATA_SCIENCE_DOCUMENTATION.md`](DATA_SCIENCE_DOCUMENTATION.md) |
| **3. Dashboard Analitik & Integrasi Web** | Membangun dasbor Streamlit 4 halaman (Light/Dark Mode, unggah CSV, unduh laporan, *what-if simulator*) serta menyerahkan spesifikasi metrik ke tim Full-Stack. | Live di Streamlit Cloud, **50/50 uji `pytest` PASS**, & terintegrasi ke panel `/superadmin` (`/api/v1/reports/*`). | [`dashboard/app.py`](dashboard/app.py), [`tests/`](tests/), [`docs/specs/`](docs/specs/2026-12-13-overall-dashboard-fullstack-handover.md) |
| **4. Dataset Forecasting Anti-Leakage** | Eksplorasi deret waktu `47` pekan `W-TUE`, seleksi *train-only* `12` SKU *eligible*, split kronologis, `7` paket fitur (`FS-01..FS-07`), & kamus data 25 kolom. | `model_ready_dataset.csv` (`564 × 25`), `lead_time = 6` hari (`lag_1` nonaktif), nol kebocoran data, resmi dipakai tim Gen AI. | [`datasets/processed/forecasting/`](datasets/processed/forecasting/), [`02_forecasting_feature_engineering.ipynb`](pipelines/02_forecasting_feature_engineering.ipynb) |

### Pembagian Peran & Batas Tanggung Jawab Lintas Tim

| Divisi | Tanggung Jawab Utama | Titik Integrasi dengan Tim DS |
|---|---|---|
| **Data Science (`data-science/`)** | Ekstraksi PDF/CSV, *data wrangling* & Quality Gate, 11 tabel relasional, analisis bisnis (`Q-01..Q-09`), Dashboard Streamlit 4 halaman + 50 uji `pytest`, serta *feature engineering* & kontrak anti-*leakage* *forecasting*. | Pemilik tunggal seluruh artefak di folder `data-science/`. |
| **Full-Stack (`backend/`, `frontend/`)** | Database produksi PostgreSQL, REST API, serta implementasi **Overall Dashboard Owner** di web app (`/superadmin`). | Menggunakan 11 tabel relasional sebagai acuan skema DB & spesifikasi metrik DS pada [`2026-12-13-overall-dashboard-fullstack-handover.md`](docs/specs/2026-12-13-overall-dashboard-fullstack-handover.md) (`backend/src/routes/report.routes.js`). |
| **Next-Gen AI (`ai-service/`, `model-dev/`)** | Pelatihan, evaluasi perbandingan model *forecasting*, chatbot RAG/intent, dan *serving* API FastAPI. | Mengonsumsi `model_ready_dataset.csv`, `feature_sets.json`, dan `forecasting_spec.json` dari tim DS; rumus fitur `W-TUE` diselaraskan lintas tim. |

---

## 2. Alur Kerja End-to-End

```mermaid
flowchart LR
    subgraph G["1. Gathering & Ingestion (100% Data Primer)"]
        P["258 PDF Transmart (PFI & DRAFT)"] --> S1["extract_transmart_pdf.py (SHA-256)"]
        E["Rekap Event Bazar"] --> R2["clean_event_transaction.csv (393)"]
        C["Cash Book Jan–Mar 2026"] --> P3["03_expense_processing.ipynb"]
        K["Katalog 66 SKU"] --> R4["all_product.csv (66)"]
    end

    subgraph AC["2. Assessing, Cleaning, & Skema Relasional"]
        S1 -->|"2.098 baris"| P0["00_transmart_cleaning.ipynb (QG 9/9)"]
        P0 -->|"2.093 baris"| P1["01_income_processing.ipynb (36/36 cek)"]
        R2 --> P1
        R4 --> P1
        P1 --> REL["11 Tabel Relasional CSV (datasets/processed/relational/)"]
        P3 -->|"152 baris (11/11 cek)"| REL
    end

    subgraph OUT["3. Analisis, Dashboard, & Handover Lintas Tim"]
        REL --> NB["Notebooks Analisis (02, 03, 04, 05)"]
        REL --> FE["02_forecasting_feature_engineering.ipynb"]
        FE --> FC["Dataset Model-Ready (564×25) → Tim Gen AI"]
        REL --> APP["Dashboard Streamlit (4 Halaman, 50 pytest)"]
        FC --> APP
        REL -.->|"Handover Spec"| WEB["Web App /superadmin → Tim Full-Stack"]
    end
```

---

## 3. Sorotan Insight & Rekomendasi Bisnis

### Ringkasan Temuan per Domain

| Domain & Notebook | Periode & Skala | Insight Utama |
|---|---|---|
| **Konsinyasi Transmart**<br>[`02_transmart_sales_analysis.ipynb`](notebooks/02_transmart_sales_analysis.ipynb)<br>*(Q-01 s.d. Q-04)* | `13 Jan – 1 Des 2026`<br>`6.461` unit · `Rp 94,98 jt`<br>`9` cabang · `53/66` SKU aktif | • **Pareto (Q-01):** Top 10 SKU menyumbang **76,54%** volume (`4.945` unit); batas **80%** tembus pada **produk ke-12** (`P001`, kumulatif `81,04%`). Sembilan varian *Sweet Bread* teratas saja menyumbang **73,98%**.<br>• **Tren 4 Pekan (Q-02):** Total volume naik **+17,5%** (`343 → 403` unit). **8 SKU** naik `> +25%` (volume besar: `P017` `+83,3%`, `P020` `+79,2%`, `P018` `+45,7%`, `P019` `+41,7%`, `P016` `+33,3%`); **2 SKU** turun `< -25%` (`P064` `-93,8%`, `P003` `-100%`).<br>• **Estimasi Laba Kotor (Q-03):** Total **Rp 53,97 jt** (margin `56,8%`, seluruh `53` SKU positif). `23` SKU *Penggerak Volume* menyumbang `73,8%` laba (`Rp 39,83 jt`); `5` SKU *Unggulan* (`P028`, `P053`, `P063`, `P066`, `P064`); `3` SKU *Kuadran 4* perlu evaluasi (`P025`, `P029`, `P030`).<br>• **Performa Cabang (Q-04):** **Transmart Cibubur** #1 di kedua metrik (`47,0` unit/pkn, `Rp 609 rb/pkn`), diikuti **Bintaro** (`34,2` unit/pkn) & **Central Park** (`31,5` unit/pkn). **Kota Kasablanka** unik: seluruh Top 5-nya *White Bread*, sehingga omzetnya (`Rp 420 rb/pkn`) melampaui Bintaro meski volumenya separuh. |
| **Event & Lintas Kanal**<br>[`03_event_sales_analysis.ipynb`](notebooks/03_event_sales_analysis.ipynb)<br>*(Q-05 & Q-06)* | Event: `31 Agu – 29 Okt 2026` (`8` event, `10` periode)<br>Lintas Kanal: `6.995` unit · `Rp 105,19 jt` | • **Event Terbaik (Q-05):** **MENARA MERDEKA** adalah event multi-hari terbaik & paling stabil (`2` hari, `103` pcs, `Rp 980.800/hari`); **KEMENHUT** tertinggi secara angka (`Rp 1.384.000/hari`) namun baru `1` hari. Event instansi/kantor didominasi ***Salt Bread***, sedangkan *BRILIAN* & *SMESCO* condong ke ***Sourdough***.<br>• **Kontribusi Kategori (Q-06):** Transmart menyumbang **90,3%** omzet dan Event **9,7%**. *Sweet Bread* (`47,7%` omzet / `73,1%` qty) + *White Bread* (`20,3%` omzet) = **68,0% omzet**. *Hampers* hanya `1,0%` qty tapi **7,7% omzet**. *Salt Bread* baru dijual 2 bulan eksklusif di Event tapi langsung jadi **#1 volume Event (`32,8%`)**. Tiga kategori terbawah (*Roll*, *Loaf*, *Chiffon*) hanya `2,0%` omzet gabungan. |
| **Pengeluaran & Arus Kas**<br>[`05_expense_analysis.ipynb`](notebooks/05_expense_analysis.ipynb)<br>*(Q-07 s.d. Q-09)* | `10 Jan – 29 Mar 2026`<br>`152` transaksi · `31` hari aktif<br>Total `Rp 78,71 jt` | • **Pareto Biaya (Q-07):** `OPERATING_EXPENSE` (`52,95%`) + `COGS_PURCHASE` (`44,29%`) = **97,25%** arus kas keluar. **Top 3 kategori** sudah menembus Pareto 80% (**86,98%**): *Gaji & Upah* (`42,69%`), *Bahan Baku* (`33,11%`), & *Packaging* (`11,18%`).<br>• **Siklus Waktu (Q-08):** **Tgl 10–11 (Siklus Gajian)** menyerap **46,68%** (`Rp 36,74 jt`) hanya dalam `5` hari aktif; **Akhir Bulan (Tgl 26–31)** menyerap **19,22%**. Total Maret (`Rp 28,21 jt`) turun `-27,11%` dari Februari (`Rp 38,70 jt`) karena `COGS_PURCHASE` turun `-55,12%` sementara *Gaji & Upah* naik `+175,86%`.<br>• **Metode Bayar (Q-09):** `TRANSFER` terbesar secara nilai (**52,48%**), `TUNAI` (`33,68%`), sedangkan `QRIS` terbanyak secara frekuensi (**39,47%** / `60` trx) namun hanya `13,84%` nilai (belanja eceran). Terdapat `5` pos *Lain-lain* (`Rp 865 rb`) berstatus `UNCLASSIFIED`. |
| **Eksplorasi Forecasting**<br>[`04_forecasting_data_exploration.ipynb`](notebooks/04_forecasting_data_exploration.ipynb) | `47` pekan penuh `W-TUE`<br>`53` SKU × `47` pekan | • **96,26%** volume konsinyasi tercatat Senin (`34,07%`) & Selasa (`62,19%`).<br>• Granularitas `product-week` (`33,08%` coverage) jauh lebih layak dibanding `product-branch-week` (`16,85%`, terlalu *sparse*); sel kosong dipertahankan sebagai `NaN`.<br>• Sinyal terkuat adalah `branch_count` (Pearson $r = 0,7771$) dan autokorelasi `lag_2` (hingga `0,5207`). Karena *lead time* `6` hari, seluruh fitur historis wajib dimulai dari **`lag_2`** untuk mencegah *data leakage*. |

### Rekomendasi Bisnis Prioritas untuk Owner

| Area Keputusan | Rekomendasi Konkret | Dampak yang Diharapkan |
|---|---|---|
| **Produksi Harian & Tren** | Amankan stok `12` SKU Pareto 80% (utamanya `9` varian *Sweet Bread*); tambah kuota mingguan `5` SKU bertumbuh `> +25%` (`P017`, `P020`, `P018`, `P019`, `P016`); evaluasi `P025`, `P029`, `P030`, `P064`, dan `P003`. | Mencegah *stock-out* pada penopang omzet utama sekaligus menekan risiko roti tidak terjual. |
| **Alokasi per Cabang** | Prioritaskan porsi ***White Bread*** lebih besar di **Kota Kasablanka**; fokuskan ***Sweet Bread*** di **Cibubur**, **Bintaro**, **Central Park**, **Cempaka Putih**, dan **Cijantung**. | Penjualan tiap cabang lebih optimal mengikuti preferensi pelanggan lokal. |
| **Strategi Event & Katalog** | Prioritaskan event instansi/kantor (*Menara Merdeka*, *Kemenhut*) dengan stok utama ***Salt Bread***; tingkatkan ***Sourdough*** di bazar tipe *BRILIAN*/*SMESCO*; **uji coba *Salt Bread* masuk Transmart**; pertimbangkan *by-order* untuk *Roll/Loaf Bread* & *Chiffon* non-Bogo. | Meningkatkan ROI bazar harian & membuka potensi omzet baru di konsinyasi. |
| **Pengendalian Kas & SOP** | Siapkan *cash buffer* **`~Rp 12 jt`** sebelum tanggal 10 tiap bulan; gabungkan belanja eceran `QRIS` (*Bahan Baku* & *Packaging*) menjadi belanja berkala; catat pengeluaran per tanggal kejadian & reklasifikasi `5` pos *Lain-lain* (`Rp 865 rb`). | Likuiditas terjaga saat puncak gajian & laporan keuangan lebih akurat. |

> **Guardrail & Keterbatasan Analisis:**
> 1. **Tidak menghitung laba bersih perusahaan (`sales - expenses`):** Data pengeluaran baru mencakup Q1 (`Jan–Mar`, dengan Januari hanya `4` baris gaji), sedangkan data penjualan Q1 baru mencakup kanal Transmart (`Rp 25,19 jt`).
> 2. **Estimasi laba kotor memakai HPP tetap:** Belum memperhitungkan retur/roti rusak konsinyasi, biaya distribusi, maupun biaya sewa booth & sisa stok event.
> 3. **Sampel singkat pada sebagian entitas:** Cabang `Bekasi Juanda` (`3` pkn) & `Cilandak` (`5` pkn) serta event `KEMENHUT` (`1` hari) & `ICE BSD` (`3` trx) bersifat indikatif.

---

## 4. Showcase Dashboard Interaktif Streamlit

> **Akses Live Dashboard:** [https://adiskiranibakerydashboard.streamlit.app/](https://adiskiranibakerydashboard.streamlit.app/) *(tampilan di bawah diambil pada **Light Mode**)*

| Konsinyasi Transmart (`Q-01` s.d. `Q-04`) | Event & Kategori Produk (`Q-05` & `Q-06`) |
| :---: | :---: |
| ![Dashboard Konsinyasi Transmart (Light Mode)](assets/screenshots/dashboard_transmart_light.png) | ![Dashboard Event & Kategori Produk (Light Mode)](assets/screenshots/dashboard_event_kategori_light.png) |
| **Pengeluaran & Arus Kas (`Q-07` s.d. `Q-09`)** | **Forecasting Mingguan — Transmart** |
| ![Dashboard Pengeluaran & Arus Kas (Light Mode)](assets/screenshots/dashboard_pengeluaran_light.png) | ![Dashboard Forecasting Mingguan (Light Mode)](assets/screenshots/dashboard_forecasting_light.png) |

### Ringkasan Fitur 4 Halaman Dasbor

| Halaman Sidebar | KPI & Tab Analisis | Fitur Interaktif Utama |
|---|---|---|
| **1. Konsinyasi Transmart** | **5 KPI** + **5 Tab**: `Ringkasan Tren`, `Pareto Produk`, `Tren Kuota`, `Estimasi Laba` (4 kuadran), `Performa Cabang` + **4 Kartu Aksi Cepat** | Preset *Produk Harian Saja*, filter cabang & tanggal, unggah CSV Transmart + unduh template, ekspor CSV |
| **2. Event & Kategori** | **5 KPI** + **3 Tab**: `Performa Event`, `Produk Event` (Top-N & Heatmap), `Kategori & Kanal` + **3 Kartu Insight** | Sakelar basis harian (*Hari Transaksi* vs *Hari Terjadwal*), preset periode 1 klik, unggah CSV Event + template |
| **3. Pengeluaran & Arus Kas** | **5 KPI** + **3 Tab**: `Struktur Biaya` (slider Pareto), `Pola Waktu` (siklus & MoM), `Pembayaran & Pos Khusus` + **3 Kartu Insight** | Preset *Operasional Penuh (Feb–Mar 2026)*, filter klasifikasi akuntansi/kategori/metode bayar, unggah CSV Pengeluaran |
| **4. Forecasting Mingguan** | **5 KPI** + **3 Tab**: `Prediksi & Simulasi`, `Histori & Akurasi` (backtest 47 pkn), `Evaluasi Model` (benchmark 17 model & error/SKU) + **3 Kartu Insight** | **Dual-Mode Inferensi** (Bundle Lokal `.joblib` vs **Live API FastAPI** `POST /api/v1/forecast`), **Simulator *What-If***, cakupan `12` SKU utama vs `53` SKU |

- **Fitur Global Lintas Halaman:** Filter sidebar, tombol **Reset Filter**, **Unduh CSV** di setiap tabel, validasi unggahan CSV dengan *fallback* aman, catatan keterbatasan data, serta sakelar tema **Light / Dark Mode**.
- **Integrasi ke Aplikasi Web Tim:** Definisi metrik di [`2026-12-13-overall-dashboard-fullstack-handover.md`](docs/specs/2026-12-13-overall-dashboard-fullstack-handover.md) telah diimplementasikan ke `/superadmin` via `backend/src/routes/report.routes.js` (`/api/v1/reports/*`), dan fitur prediksi terhubung dengan endpoint `backend/src/routes/forecast.routes.js` & `ai-service/app/api/endpoints/forecast.py`.

---

## 5. Detail Teknis, Data Wrangling, & Kamus Data

> Klik tiap bagian di bawah ini untuk membuka detail teknis lengkap (struktur folder, daftar pertanyaan bisnis, audit *wrangling*, dan kamus data penuh).

<details>
<summary><strong>📂 Struktur Folder <code>data-science/</code></strong></summary>

```text
data-science/
├── README.md                                       # Dokumentasi utama track Data Science (dokumen ini)
├── DATA_SCIENCE_DOCUMENTATION.md                   # Dokumentasi teknis mendalam (Track Event & Transmart)
├── requirements.txt                                # Dependency utama (dashboard, analisis, ML inference, pytest)
├── requirements-ingest.txt                         # Dependency ringan Stage 1 scanner PDF (pymupdf, pandas)
├── .streamlit/config.toml                          # Konfigurasi tema & server Streamlit
├── assets/
│   └── screenshots/                                # 4 screenshot Light Mode dashboard untuk README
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
│   ├── ingestion/                                  # Sumber mentah (PDF manifest, Cash Book, hasil scan, review/)
│   ├── raw/                                        # Staging bersih (all_product, clean_*_transaction.csv)
│   └── processed/
│       ├── relational/                             # 11 tabel relasional CSV (9 penjualan + 2 pengeluaran)
│       └── forecasting/                            # 4 artefak siap latih (model_ready_dataset, dictionary, sets, spec)
├── dashboard/                                      # Aplikasi Dashboard Analitik Streamlit (4 halaman)
│   ├── app.py                                      # Entry point dashboard
│   ├── components/                                 # Sidebar, theme, UI shell, & 4 modul grafik Plotly
│   ├── pages_view/                                 # View halaman (Transmart, Event & Kategori, Expense, Forecasting)
│   └── services/                                   # Data loader, metrics, & generator insight per domain
├── tests/                                          # Suite pengujian otomatis pytest (50 test cases)
│   ├── test_dashboard_transmart.py                 # 23 uji
│   ├── test_dashboard_event_category.py            # 15 uji
│   ├── test_dashboard_expense.py                   # 6 uji
│   └── test_dashboard_forecast.py                  # 6 uji
└── docs/                                           # Spesifikasi, rencana kerja, pertanyaan bisnis, & laporan
```

</details>

<details>
<summary><strong>❓ Daftar Lengkap 9 Pertanyaan Bisnis (Q-01 s.d. Q-09)</strong></summary>

Mengacu pada [`docs/analytical_questions.txt`](docs/analytical_questions.txt) ditambah analisis cabang (`Q-04`):

| ID | Domain / Notebook | Rumusan Pertanyaan Bisnis | Periode Data | Keputusan Bisnis yang Didukung |
|---|---|---|---|---|
| **Q-01** | Transmart (`02_transmart_sales_analysis.ipynb`) | Produk apa saja yang masuk **Top 10 penyumbang kuantitas terbesar**, berapa `%` kontribusinya, dan pada produk ke berapa kumulatif melewati **80%**? | `13 Jan – 1 Des 2026` | Menetapkan daftar SKU prioritas produksi harian (*Pareto 80%*). |
| **Q-02** | Transmart (`02_transmart_sales_analysis.ipynb`) | Berapa `%` perubahan rata-rata kuantitas per pekan tiap produk pada **4 pekan terakhir** (`04 Nov – 01 Des`) dibanding **4 pekan sebelumnya** (`07 Okt – 03 Nov`), dan produk mana melewati `±25%`? | `07 Okt – 01 Des 2026` | Sinyal operasional untuk menaikkan atau mengurangi kuota produksi mingguan. |
| **Q-03** | Transmart (`02_transmart_sales_analysis.ipynb`) | Berapa estimasi laba kotor per unit (*harga bersih terbaru − HPP tetap*) dan total estimasi laba kotor tiap produk (klasifikasi **4 kuadran**)? | `13 Jan – 1 Des 2026` | Menentukan SKU unggulan, tulang punggung volume, musiman, dan kandidat evaluasi. |
| **Q-04** | Transmart (`02_transmart_sales_analysis.ipynb`) | Cabang Transmart mana yang paling produktif per **pekan aktif (`W-TUE`)**, dan apa saja Top 5 produk di masing-masing dari 9 cabang? | `13 Jan – 1 Des 2026` | Penyesuaian alokasi dan bauran produk (*White Bread* vs *Sweet Bread*) per cabang. |
| **Q-05** | Event Bazar (`03_event_sales_analysis.ipynb`) | Event mana yang memiliki **rata-rata penjualan per hari terbaik** beserta **3 produk terlaris** di setiap event? | `31 Agu – 29 Okt 2026` | Memilih jenis lokasi event yang paling potensial dan stok produk bazar yang tepat. |
| **Q-06** | Lintas Kanal (`03_event_sales_analysis.ipynb`) | Berapa kontribusi (`%`) tiap **kategori produk** terhadap total kuantitas dan total omzet sepanjang 2026 (lintas Konsinyasi & Event)? | `13 Jan – 1 Des 2026` | Mengetahui kategori penopang utama, bernilai tinggi, dan kandidat *made-to-order*. |
| **Q-07** | Pengeluaran (`05_expense_analysis.ipynb`) | Bagaimana komposisi pengeluaran berdasarkan `report_treatment` dan `category_name`, serta kategori mana yang menembus **Pareto 80%**? | `10 Jan – 29 Mar 2026` | Memfokuskan pengendalian biaya pada pos terbesar tanpa salah hitung COGS vs OpEx. |
| **Q-08** | Pengeluaran (`05_expense_analysis.ipynb`) | Kapan lonjakan arus kas keluar terjadi secara harian/siklus bulanan, dan bagaimana pergeseran struktur **Februari vs Maret 2026**? | `10 Jan – 29 Mar 2026` | Perencanaan cadangan kas (*cash buffer*) menjelang tanggal gajian & akhir bulan. |
| **Q-09** | Pengeluaran (`05_expense_analysis.ipynb`) | Bagaimana perbandingan porsi nilai (Rp) terhadap frekuensi transaksi dan ukuran tiket antar metode (`TRANSFER`, `TUNAI`, `QRIS`), serta transparansi `Kas Kecil` & `Lain-lain`? | `10 Jan – 29 Mar 2026` | Evaluasi efisiensi kanal pembayaran & tata kelola pencatatan pos khusus. |

</details>

<details>
<summary><strong>🧹 Detail Data Wrangling: Gathering, Assessing, Cleaning, & Quality Gate</strong></summary>

#### 1. Gathering (Ekstraksi & Pengumpulan)
- **PDF Invoice Transmart ([`extract_transmart_pdf.py`](pipelines/extract_transmart_pdf.py)):** Scanner `PyMuPDF` tanpa OCR untuk 2 format resmi (`PFI` 8 kolom & `DRAFT` 10 kolom) dengan manifest SHA-256 inkremental, dukungan multi-halaman, *wrapped product text*, `22` order alfanumerik, serta validasi silang `abs(sum(qty * harga_float) - TOTAL HARGA) <= 1.0` → **`258/258` PDF PASS** (`2.098` baris terekstrak).
- **Event, *Cash Book*, & Katalog:** Rekap bazar (`393` baris), ekspor mentah *Cash Book* (`raw_cashbook_jan_mar_2026.csv`, rekonsiliasi `Rp 78.705.947`), dan katalog `all_product.csv` (`66` SKU).

#### 2. Temuan Assessing Kualitas Data

| Sumber Data | Temuan Kualitas Data (*Assessing*) | Cakupan | Tindakan Cleaning |
|---|---|---|---|
| **Transmart** | Duplikasi `DRAFT` vs `PFI` pada `order_number = 107252022` | `5` baris | Deduplikasi prioritas `PFI > DRAFT` (`2.098 → 2.093` baris). |
| **Transmart** | Variasi nama produk VMS, prefiks `AK `, & typo (`double chees`) | `55` variasi → `53` SKU | Normalisasi via [`product_alias_mapping.csv`](pipelines/config/product_alias_mapping.csv) & [`master_transmart_branches.csv`](pipelines/config/master_transmart_branches.csv). |
| **Transmart** | Item tumpang tindih pada cabang & tanggal sama dari 2 invoice berbeda | `17` item | Agregasi ke grain `(branch_id, transaction_date, product_id)` setelah verifikasi 1 harga & 1 HPP unik (`2.076` item). |
| **Event Bazar** | Transaksi berharga `Rp 0` (`BRILIAN`, tester/bonus) | `6` baris | Dihapus agar memenuhi constraint `price > 0` (`393 → 387` transaksi). |
| **Event Bazar** | *Outlier* harga ekstrem (`> 1,5×` katalog, selisih `+Rp 311.800`) | `6` baris | Diimputasi dengan median harga non-outlier produk yang sama di event. |
| **Event Bazar** | Inkonsistensi `ICE_BSD` & jeda multi-periode pada `SMESCO` | `1` nama & `3` periode | Normalisasi `ICE_BSD → ICE BSD`; pemecahan `event_periods` bila jeda `> 7` hari. |
| **Pengeluaran** | Baris non-tabular, `1` typo tahun (`2029 → 2026`), `3` kategori kosong, `5` salah kategori, & `6` variasi metode bayar | `152` baris (`9` override) | Parsing terstruktur + `expense_category_mapping.csv`, `expense_payment_mapping.csv`, & `expense_manual_overrides.csv`. |
| **Pengeluaran** | Pasangan *exact-duplicate* resmi *Cash Book* (`01 Feb \| sukma jaya plastik \| Rp 75.000`) & Jan hanya `4` baris gaji | `1` pasang & `4` baris | Duplikat resmi dipertahankan (selisih rekonsiliasi `Rp 0`); MoM dibatasi ke Feb vs Mar. |
| **Forecasting** | *Lead time* `6` hari + *reporting delay* `1` hari; pekan kosong bukan penjualan nol | `47` pkn × `53` SKU | `lag_1` dinonaktifkan (`available_at_proxy <= forecast_origin`), `NaN` dipertahankan, & seleksi SKU *train-only*. |

#### 3. Hasil Quality Gate & Penanganan Data Baru
- **Stage 2 Cleaning Transmart:** Quality Gate **`9/9 PASS`** (`0` unmapped).
- **Stage 3 Integrasi Penjualan Relasional:** Validasi Dinamis **`36/36 PASS`** (PK, FK, XOR `sales`, rekonsiliasi `100%`).
- **Pipeline Pengeluaran:** **`11/11 PASS`** (selisih `Rp 0` terhadap *Cash Book*).
- **Stage 4 Feature Engineering Forecasting:** *Integrity & Round-Trip Validation* **`PASS`** (`0` *data leakage*).
- **Tanpa ubah kode saat ada item baru:** Baris tak terpetakan otomatis masuk `datasets/ingestion/review/unmapped_rows/`; cukup tambahkan mapping di `pipelines/config/*.csv` lalu jalankan ulang notebook terkait.

</details>

<details>
<summary><strong>🗄️ Sumber Data Primer & Kamus Data 11 Tabel Relasional (<code>datasets/processed/relational/</code>)</strong></summary>

#### Labeling Sumber Data (`100% DATA PRIMER UMKM`)

| Sumber Data | Status | Asal & Format | Periode | Volume Record | Keterbatasan Utama |
|---|---|---|---|---|---|
| **Invoice Konsinyasi Transmart** | `DATA PRIMER UMKM` | `258` PDF (`252` PFI + `6` DRAFT) dari Owner AK | `13 Jan – 1 Des 2026` (`47` pkn) | `252` `sales` & `2.076` `sale_items` | Tanpa data retur/roti rusak; `Bekasi Juanda` (`3` pkn) & `Cilandak` (`5` pkn) sampel pendek; file `*.pdf` di-ignore Git. |
| **Rekap Event / Bazar** | `DATA PRIMER UMKM` | Rekap bazar Owner AK (`clean_event_transaction.csv`) | `31 Agu – 29 Okt 2026` (`8` event) | `387` `sales` & `387` `sale_items` | Durasi singkat (`1–3` hari); tanpa biaya booth & stok sisa; relasi 1:1 karena tanpa `order_number`. |
| **Laporan *Cash Book*** | `DATA PRIMER UMKM` | `raw_cashbook_jan_mar_2026.csv` | `10 Jan – 29 Mar 2026` | `152` `expenses` (`Rp 78,71 jt`) | Januari hanya `4` baris gaji; cakupan Q1 tidak boleh dikurangkan langsung dari omzet tahunan. |
| **Master Katalog Produk** | `DATA PRIMER UMKM` | `all_product.csv` dari Owner AK | Katalog aktif `2026` | `66` SKU (`56` terjual) | `hpp` diasumsikan tetap (estimasi laba kotor); `10` SKU belum memiliki histori transaksi. |

#### Ringkasan 11 Tabel Relasional
Urutan dependensi *Foreign Key*:
```text
product_categories -> products -> sales_channels -> consignment_partners -> consignment_branches -> events -> event_periods -> sales -> sale_items
expense_categories -> expenses
```

| # | Nama File CSV | Baris × Kolom | Primary Key | Peran Utama |
|---:|---|---:|---|---|
| 1 | [`product_categories.csv`](datasets/processed/relational/product_categories.csv) | `11 × 2` | `id` | Master 11 kategori produk (`1..11`) |
| 2 | [`products.csv`](datasets/processed/relational/products.csv) | `66 × 7` | `id` | Master 66 SKU produk (`P001`–`P066`), harga katalog, & HPP |
| 3 | [`sales_channels.csv`](datasets/processed/relational/sales_channels.csv) | `2 × 3` | `id` | Master kanal (`1: Mitra Bisnis/CONSIGNMENT`, `2: Event/EVENT`) |
| 4 | [`consignment_partners.csv`](datasets/processed/relational/consignment_partners.csv) | `1 × 2` | `id` | Master mitra konsinyasi (`1: Transmart`) |
| 5 | [`consignment_branches.csv`](datasets/processed/relational/consignment_branches.csv) | `9 × 6` | `id` | Master 9 cabang Transmart (`1..9`) |
| 6 | [`events.csv`](datasets/processed/relational/events.csv) | `8 × 3` | `id` | Master 8 nama event bazar unik (`1..8`) |
| 7 | [`event_periods.csv`](datasets/processed/relational/event_periods.csv) | `10 × 5` | `id` | 10 periode penyelenggaraan event (`SMESCO` 3 periode) |
| 8 | [`sales.csv`](datasets/processed/relational/sales.csv) | `639 × 6` | `id` | Header transaksi (`252` Konsinyasi + `387` Event; `Rp 105.189.621`) |
| 9 | [`sale_items.csv`](datasets/processed/relational/sale_items.csv) | `2.463 × 7` | `(sale_id, product_id)` | Detail item (`6.995` unit; HPP `Rp 44.535.300`) |
| 10 | [`expense_categories.csv`](datasets/processed/relational/expense_categories.csv) | `12 × 3` | `id` | Master 12 kategori pengeluaran & `report_treatment` |
| 11 | [`expenses.csv`](datasets/processed/relational/expenses.csv) | `152 × 6` | `id` | Transaksi arus kas keluar *Cash Book* (`Rp 78.705.947`) |

#### Definisi Kolom Seluruh Tabel Relasional

| Tabel | Kolom | Tipe Data | Kunci / Nullable | Deskripsi & Aturan Nilai |
|---|---|---|---|---|
| `product_categories` | `id` | `int64` | PK, Not Null | Identifier kategori (`1`–`11`) |
| `product_categories` | `category_name` | `string` | Not Null | Nama kategori (`sweet bread`, `white bread`, `salt bread`, `sourdough`, `hampers`, `cookies`, `cake`, `sponge cake`, `roll bread`, `loaf bread`, `chiffon`) |
| `products` | `id` | `string` | PK, Not Null | Kode SKU produk (`P001`–`P066`) |
| `products` | `product_category_id` | `int64` | FK, Nullable | Referensi `product_categories.id` |
| `products` | `product_name` | `string` | Not Null | Nama produk resmi di katalog AK |
| `products` | `price` | `int64` | Not Null | Harga jual katalog standar (Rp) |
| `products` | `hpp` | `int64` | Not Null | HPP standar per unit (Rp, asumsi tetap) |
| `products` | `description` | `string` | Nullable | Deskripsi produk untuk katalog/chatbot |
| `products` | `composition` | `string` | Nullable | Komposisi bahan produk |
| `sales_channels` | `id` | `int64` | PK, Not Null | Identifier kanal (`1`: Mitra Bisnis, `2`: Event) |
| `sales_channels` | `sales_channel_name` | `string` | Not Null | Nama kanal (`Mitra Bisnis`, `Event`) |
| `sales_channels` | `channel_kind` | `string` | Not Null | Enum jenis kanal (`CONSIGNMENT`, `EVENT`, `ONLINE`, `DIRECT`) |
| `consignment_partners` | `id` | `int64` | PK, Not Null | Identifier mitra (`1`) |
| `consignment_partners` | `consignment_partner_name` | `string` | Not Null | Nama mitra konsinyasi (`Transmart`) |
| `consignment_branches` | `id` | `int64` | PK, Not Null | Identifier cabang (`1`–`9`) |
| `consignment_branches` | `partner_id` | `int64` | FK, Not Null | Referensi `consignment_partners.id` |
| `consignment_branches` | `consignment_branch_name` | `string` | Not Null | Nama cabang bersih |
| `consignment_branches` | `address` | `string` | Nullable | Alamat cabang (`NULL` pada data PDF saat ini) |
| `consignment_branches` | `city` | `string` | Not Null | Kota/wilayah cabang |
| `consignment_branches` | `branch_code` | `string` | Not Null | Kode cabang lengkap dari invoice (mis. `417 - Bintaro Jakarta - ZC`) |
| `events` | `id` | `int64` | PK, Not Null | Identifier event (`1`–`8`) |
| `events` | `event_name` | `string` | Not Null | Nama event ternormalisasi (`SMESCO`, `BRILIAN`, `DETOS`, `MENARA MERDEKA`, `KEMENHUT`, `ICE BSD`, `WALKOT`, `BMS`) |
| `events` | `description` | `string` | Nullable | Deskripsi event |
| `event_periods` | `id` | `int64` | PK, Not Null | Identifier periode penyelenggaraan (`1`–`10`) |
| `event_periods` | `event_id` | `int64` | FK, Not Null | Referensi `events.id` |
| `event_periods` | `starts_at` | `date` | Not Null | Tanggal mulai periode event (`YYYY-MM-DD`) |
| `event_periods` | `ends_at` | `date` | Not Null | Tanggal selesai periode event (`YYYY-MM-DD`) |
| `event_periods` | `location` | `string` | Not Null | Kota/lokasi event (`Jakarta`, `Depok`, `Tangerang`) |
| `sales` | `id` | `int64` | PK, Not Null | Identifier transaksi header (`1`–`639`) |
| `sales` | `channel_id` | `int64` | FK, Not Null | Referensi `sales_channels.id` (`1` atau `2`) |
| `sales` | `branch_id` | `int64` | FK, Nullable | Terisi saat `channel_id = 1` (XOR dengan `event_period_id`) |
| `sales` | `event_period_id` | `int64` | FK, Nullable | Terisi saat `channel_id = 2` (XOR dengan `branch_id`) |
| `sales` | `transaction_date` | `date` | Not Null | Tanggal transaksi (`YYYY-MM-DD`) |
| `sales` | `total_amount` | `int64` | Not Null | Total omzet transaksi (`== sum(sale_items.subtotal)`) |
| `sale_items` | `sale_id` | `int64` | PK, FK, Not Null | Referensi `sales.id` |
| `sale_items` | `product_id` | `string` | PK, FK, Not Null | Referensi `products.id` |
| `sale_items` | `quantity` | `int64` | Not Null | Jumlah unit terjual (`> 0`) |
| `sale_items` | `unit_price` | `int64` | Not Null | Harga satuan aktual pada transaksi (`> 0`) |
| `sale_items` | `unit_hpp` | `int64` | Not Null | HPP per unit saat transaksi (`> 0`) |
| `sale_items` | `subtotal` | `int64` | Not Null | Subtotal item (`== quantity * unit_price`) |
| `sale_items` | `hpp_total` | `int64` | Not Null | Total HPP item (`== quantity * unit_hpp`) |
| `expense_categories` | `id` | `int64` | PK, Not Null | Identifier kategori pengeluaran (`1`–`12`) |
| `expense_categories` | `category_name` | `string` | Not Null | Nama kategori standar |
| `expense_categories` | `report_treatment` | `string` | Nullable | `OPERATING_EXPENSE`, `COGS_PURCHASE`, `OWNER_DRAW_OR_PETTY_CASH`, atau `NULL` (`Lain-lain`) |
| `expenses` | `id` | `int64` | PK, Not Null | Identifier transaksi pengeluaran (`1`–`152`) |
| `expenses` | `category_id` | `int64` | FK, Not Null | Referensi `expense_categories.id` |
| `expenses` | `transaction_date` | `date` | Not Null | Tanggal transaksi pengeluaran (`YYYY-MM-DD`) |
| `expenses` | `amount` | `int64` | Not Null | Nominal arus kas keluar dalam Rupiah (`> 0`) |
| `expenses` | `payment_method` | `string` | Not Null | Enum metode pembayaran: `TUNAI`, `QRIS`, atau `TRANSFER` |
| `expenses` | `description` | `string` | Not Null | Keterangan asli transaksi pengeluaran |

</details>

<details>
<summary><strong>📈 Kamus Data Dataset Forecasting Anti-Leakage (25 Kolom) & Aturan Konfigurasi</strong></summary>

Artefak di `datasets/processed/forecasting/`:
- [`model_ready_dataset.csv`](datasets/processed/forecasting/model_ready_dataset.csv) (`564 × 25`): `12` SKU *eligible* (`P006`, `P008`, `P009`, `P010`, `P015`, `P016`, `P017`, `P019`, `P020`, `P022`, `P023`, `P024`) × `47` pekan `W-TUE`.
- [`feature_dictionary.csv`](datasets/processed/forecasting/feature_dictionary.csv): kamus resmi 25 kolom.
- [`feature_sets.json`](datasets/processed/forecasting/feature_sets.json): 7 paket fitur eksperimen (`FS-01` s.d. `FS-07`; default `FS-02 = ["product_id", "lag_2", "lag_3", "rolling_mean_4"]`).
- [`forecasting_spec.json`](datasets/processed/forecasting/forecasting_spec.json): kontrak `W-TUE`, `lead_time = 6` hari, `reporting_delay = 1` hari, split kronologis (`35` Train / `6` Val / `6` Test), & 3 baseline (`BL-01..BL-03`).

| Kolom | Peran (*Role*) | Tipe Data | Nullable | Satuan | Deskripsi |
|---|---|---|---|---|---|
| `product_id` | Candidate Feature | `object` | Tidak | Identifier | Identifier unik produk (`12` SKU *eligible*) |
| `week_start` | Metadata | `datetime64[ns]` | Tidak | Date | Awal periode mingguan (`Rabu`) |
| `week_end` | Metadata | `datetime64[ns]` | Tidak | Date | Akhir periode mingguan inklusif (`Selasa`) |
| `weekly_qty` | **Target** | `float64` | Ya | Product units | Total penjualan mingguan seluruh cabang Transmart (*`NaN` = tidak ada observasi, bukan 0*) |
| `branch_count` | Metadata | `float64` | Ya | Branches | Jumlah cabang tercatat pada periode target (bukan input fitur) |
| `dataset_split` | Metadata | `object` | Tidak | Category | Split kronologis: `Train`, `Validation`, atau `Test` |
| `forecast_origin` | Metadata | `datetime64[ns]` | Tidak | Datetime | Waktu acuan prediksi (`week_start - 6` hari, WIB) |
| `available_at_proxy` | Metadata | `datetime64[ns]` | Ya | Datetime | Estimasi waktu ketersediaan agregat (`week_end + 1 + reporting_delay_days`) |
| `initial_training_label` | Metadata | `bool` | Tidak | Boolean | Target `Train` tersedia pada `first_validation_origin` (`2026-09-03`) |
| `validation_selection_label` | Metadata | `bool` | Tidak | Boolean | Target `Validation` tersedia pada `first_test_origin` (`2026-10-15`) |
| `final_training_label` | Metadata | `bool` | Tidak | Boolean | Target `Train`/`Validation` tersedia untuk *retraining* akhir |
| `test_evaluation_label` | Metadata | `bool` | Tidak | Boolean | Baris `Test` dengan aktual untuk evaluasi akhir |
| `lag_2`..`lag_5` *(4 kolom)* | Candidate Feature | `float64` | Ya | Product units | Penjualan 2–5 pekan sebelum target yang sudah tersedia pada `forecast_origin` |
| `rolling_mean_2` | Candidate Feature | `float64` | Ya | Product units | Rata-rata historis `Lag 2–3` (min. 2 observasi) |
| `rolling_mean_4` | Candidate Feature | `float64` | Ya | Product units | Rata-rata historis `Lag 2–5` (min. 2 observasi) |
| `rolling_std_4` | Candidate Feature | `float64` | Ya | Product units | Standar deviasi sampel (`ddof=1`) `Lag 2–5` (min. 3 observasi) |
| `rolling_median_4` | Candidate Feature | `float64` | Ya | Product units | Median historis `Lag 2–5` (min. 2 observasi) |
| `rolling_observed_count_4` | Candidate Feature | `int64` | Tidak | Observations | Jumlah observasi tersedia pada jendela `Lag 2–5` |
| `weeks_since_last_observation` | Candidate Feature | `float64` | Ya | Weeks | Jarak pekan sejak observasi terakhir yang tersedia |
| `branch_count_lag_2` | Candidate Feature | `float64` | Ya | Branches | Jumlah cabang tercatat 2 pekan sebelum target |
| `branch_count_rolling_mean_4` | Candidate Feature | `float64` | Ya | Branches | Rata-rata jumlah cabang pada `Lag 2–5` (min. 2 observasi) |
| `historical_information_status` | Metadata | `object` | Tidak | Category | Kategori kecukupan histori berbasis *rolling count* & *recency* |

**Ringkasan Staging & Konfigurasi (`datasets/raw/` & `pipelines/config/`):**
- Staging: `all_product.csv` (`66×7`), `clean_transmart_transaction.csv` (`2.093×15`), `clean_event_transaction.csv` (`393×8`), `clean_expense_transaction.csv` (`152×8`).
- Config CSV: `master_transmart_branches.csv` (`9`), `product_alias_mapping.csv` (`55`), `manual_overrides.csv` (`0`), `expense_category_mapping.csv` (`16`), `expense_payment_mapping.csv` (`6`), `expense_manual_overrides.csv` (`9`).

</details>

---

## 6. Quick Start (Setup, Pipeline, Dashboard, & Testing)

### 6.1 Setup Environment Lokal

```powershell
cd data-science
python -m venv .venv

# Windows (PowerShell):
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

pip install -r requirements.txt
# Opsional — hanya jika menjalankan scanner PDF Stage 1 (PyMuPDF):
pip install -r requirements-ingest.txt
```

### 6.2 Menjalankan Dashboard Streamlit & Pengujian Otomatis

```powershell
# 1. Jalankan dashboard interaktif (buka http://localhost:8501)
streamlit run dashboard/app.py

# 2. Jalankan 50 uji otomatis (rekonsiliasi notebook, filter, upload CSV, chart, AppTest)
pytest tests/ -v
```

### 6.3 Urutan Reproduksi Pipeline & Notebook (Lokal / Google Colab)

1. `python pipelines/extract_transmart_pdf.py` *(scan PDF inkremental; tambah `--rebuild` untuk scan ulang penuh)*
2. [`pipelines/00_transmart_cleaning.ipynb`](pipelines/00_transmart_cleaning.ipynb) → `clean_transmart_transaction.csv`
3. [`pipelines/01_income_processing.ipynb`](pipelines/01_income_processing.ipynb) → `9` tabel relasional penjualan
4. [`pipelines/03_expense_processing.ipynb`](pipelines/03_expense_processing.ipynb) → `2` tabel relasional pengeluaran
5. [`pipelines/02_forecasting_feature_engineering.ipynb`](pipelines/02_forecasting_feature_engineering.ipynb) → `4` artefak siap latih di `datasets/processed/forecasting/`
6. Notebook analisis: [`02_transmart_sales_analysis.ipynb`](notebooks/02_transmart_sales_analysis.ipynb), [`03_event_sales_analysis.ipynb`](notebooks/03_event_sales_analysis.ipynb), [`04_forecasting_data_exploration.ipynb`](notebooks/04_forecasting_data_exploration.ipynb), dan [`05_expense_analysis.ipynb`](notebooks/05_expense_analysis.ipynb).

> **Catatan Google Colab:** Seluruh notebook menyediakan switch `IS_COLAB` pada sel konfigurasi awal (`False` lokal, `True` Google Colab; `03_event_sales_analysis.ipynb` mendeteksi environment secara otomatis).

---