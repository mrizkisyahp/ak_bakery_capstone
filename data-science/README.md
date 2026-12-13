# Data Science (Data Science Specialist Track)

Bagian ini didedikasikan untuk pengolahan data, analisis bisnis, visualisasi, dan pemodelan prediktif bagi **Adiskirani Bakery (AK)**:
1. **Data Pipelines (`pipelines/`):** Seluruh alur pengolahan data mulai dari konfigurasi aturan (`pipelines/config/`), scanner PDF Python (`extract_transmart_pdf.py`), standarisasi & cleaning Transmart (`00_transmart_cleaning.ipynb`), pemecahan 9 tabel relasional (`01_dataset_processing.ipynb`), hingga feature engineering forecasting (`02_forecasting_feature_engineering.ipynb`).
2. **Analisis Bisnis & Eksplorasi (`notebooks/`):** Menjawab 6 pertanyaan bisnis dashboard untuk konsinyasi Transmart (`02_transmart_sales_analysis.ipynb`), Event/Kategori (`03_event_sales_analysis.ipynb`), serta eksplorasi dataset forecasting (`04_forecasting_data_exploration.ipynb`).
3. **Dashboard Interaktif Streamlit (`dashboard/app.py`):** Kerangka dashboard analitik bisnis.

---

## Struktur Folder

```text
data-science/
├── README.md
├── requirements.txt
├── requirements-ingest.txt                         # Dependency khusus Stage 1 scanner PDF (pymupdf, pandas)
├── pipelines/                                      # Seluruh alur ETL & konfigurasi (PDF -> Cleaning -> 9 Tabel)
│   ├── README.md                                   # Kontrak skema ekstraksi & panduan CLI Stage 1
│   ├── config/                                     # Aturan & tabel referensi (bisa diedit tanpa ubah kode)
│   │   ├── manual_overrides.csv                    # Koreksi anomali teraudit (berbasis nomor invoice)
│   │   ├── master_transmart_branches.csv           # Master 9 cabang + kode 3 digit & prefix order
│   │   ├── product_alias_mapping.csv               # 55 pemetaan eksak nama mentah invoice -> product_id
│   │   ├── expense_category_mapping.csv            # Pemetaan kategori pengeluaran -> kategori & report_treatment
│   │   ├── expense_manual_overrides.csv            # Koreksi teraudit pengeluaran (typo tahun, kategori kosong, reklasifikasi)
│   │   └── expense_payment_mapping.csv             # Pemetaan metode pembayaran pengeluaran -> enum backend
│   ├── extract_transmart_pdf.py                    # Stage 1: Scanner PDF Python (PFI + DRAFT, SHA-256 manifest)
│   ├── 00_transmart_cleaning.ipynb                 # Stage 2: Normalize, alias mapping, dedup, Quality Gate
│   ├── 01_dataset_processing.ipynb                 # Stage 3: ETL 3 CSV -> 9 tabel relasional (assertion dinamis)
│   ├── 02_forecasting_feature_engineering.ipynb    # Stage 4: Feature engineering forecasting mingguan W-TUE
│   └── 03_expense_processing.ipynb                 # Pipeline pengeluaran Cash Book -> 2 tabel relasional pengeluaran
├── notebooks/                                      # Notebook analisis bisnis & eksplorasi forecasting
│   ├── 02_transmart_sales_analysis.ipynb           # Pertanyaan bisnis Transmart (A1, A2, A3, C2)
│   ├── 03_event_sales_analysis.ipynb               # Analisis penjualan Event & kontribusi kategori (B1, C1)
│   ├── 04_forecasting_data_exploration.ipynb       # Eksplorasi data sebagai dasar keputusan modeling forecasting
│   └── 05_expense_analysis.ipynb                   # Analisis pengeluaran & arus kas Cash Book (D1, D2, D3)
├── datasets/
│   ├── ingestion/                                  # Seluruh proses masuknya data PDF sebelum masuk ke raw/
│   │   ├── pdf/                                    # File PDF invoice asli (di-ignore Git via *.pdf) + manifest
│   │   ├── expense/                                # File ekspor mentah Cash Book pengeluaran (*.csv)
│   │   ├── extracted/
│   │   │   └── raw_transmart_invoices.csv          # Data tabular mentah hasil scan PDF (2.098 baris)
│   │   └── review/
│   │       ├── failed_pdfs/                        # Log PDF yang gagal di-scan (failed_pdfs_log.csv)
│   │       └── unmapped_rows/                      # Baris produk/cabang/pengeluaran baru yang belum ada di pipelines/config/
│   ├── raw/                                        # Data bersih input ETL (path lama dipertahankan)
│   │   ├── all_product.csv
│   │   ├── clean_event_transaction.csv
│   │   ├── clean_expense_transaction.csv           # Output staging 03_expense_processing.ipynb (152 baris bersih)
│   │   └── clean_transmart_transaction.csv         # Output 00_transmart_cleaning.ipynb (2.093 baris bersih)
│   └── processed/
│       ├── relational/                             # 11 tabel relasional (9 penjualan + 2 pengeluaran)
│       │   ├── consignment_branches.csv
│       │   ├── consignment_partners.csv
│       │   ├── event_periods.csv
│       │   ├── events.csv
│       │   ├── expense_categories.csv
│       │   ├── expenses.csv
│       │   ├── product_categories.csv
│       │   ├── products.csv
│       │   ├── sale_items.csv
│       │   ├── sales.csv
│       │   └── sales_channels.csv
│       └── forecasting/                            # Output model-ready forecasting hasil 02_forecasting_feature_engineering.ipynb
│           ├── model_ready_dataset.csv             # Dataset panel mingguan eligible (564 x 25)
│           ├── feature_dictionary.csv              # Dokumentasi lengkap 25 kolom
│           ├── feature_sets.json                   # Definisi feature sets FS-01 s.d. FS-07
│           └── forecasting_spec.json               # Konfigurasi & kontrak spesifikasi forecasting
├── docs/                                           # Skema, daftar pertanyaan bisnis, rencana kerja, & arsip prompt
│   ├── data_schema.txt
│   ├── analytical_questions.txt
│   ├── plans/
│   │   ├── plan_transmart_cleaning_pipeline.md
│   │   ├── plan_dataset_processing.md
│   │   ├── plan_expense_processing.md
│   │   └── plan_transmart_analysis.md
│   └── prompts/
│       ├── data_science_context.txt
│       ├── prompt_dataset_processing.txt
│       ├── prompt_forecasting_data_prep.txt
│       └── prompt_transmart_analysis.txt
├── models/                                         # Skrip & laporan eksperimen forecasting
│   ├── consignment_forecasting_experiment.py
│   └── consignment_forecasting_results.md
└── dashboard/
    └── app.py                                      # Dashboard analitik Streamlit
```

---

## Alur Menjalankan Pipeline & Analisis (Lokal & Google Colab)

Jalankan tahapan secara berurutan dari hulu ke hilir:
1. **`python data-science/pipelines/extract_transmart_pdf.py`** — Memindai PDF baru dari `datasets/ingestion/pdf/` secara *incremental* (tambahkan `--rebuild` untuk scan ulang penuh) ke `datasets/ingestion/extracted/raw_transmart_invoices.csv`.
2. **`pipelines/00_transmart_cleaning.ipynb`** — Membersihkan `datasets/ingestion/extracted/raw_transmart_invoices.csv` memakai referensi di `pipelines/config/` + `datasets/raw/all_product.csv`, menjalankan **Quality Gate**, lalu mengekspor otomatis ke `datasets/raw/clean_transmart_transaction.csv`.
3. **`pipelines/01_dataset_processing.ipynb`** — Memproses 3 CSV dari `datasets/raw/` (utamakan file lokal terbaru, fallback otomatis ke Google Drive) menjadi 9 CSV relasional di `datasets/processed/relational/`.
4. **`notebooks/02_transmart_sales_analysis.ipynb`**, **`notebooks/03_event_sales_analysis.ipynb`**, **`notebooks/04_forecasting_data_exploration.ipynb`**, & **`notebooks/05_expense_analysis.ipynb`** — Membaca tabel dari `datasets/processed/relational/` untuk analisis bisnis Transmart, Event, eksplorasi forecasting, serta analisis pengeluaran (D1–D3).
5. **`pipelines/02_forecasting_feature_engineering.ipynb`** — Membaca tabel dari `datasets/processed/relational/` dan menghasilkan 4 artefak siap training di `datasets/processed/forecasting/`.

> **Mode Google Colab vs Lokal:** Notebook menyediakan switch tunggal `IS_COLAB` pada cell konfigurasi awal (`False` untuk lokal di VS Code/Jupyter, `True` untuk Google Colab dengan Google Drive).

---

## Cara Menangani Produk/Cabang Baru Tanpa Mengubah Kode

Jika ada batch invoice Transmart baru dan **Quality Gate** di `pipelines/00_transmart_cleaning.ipynb` mendeteksi nama produk atau cabang yang belum terdaftar:
1. Buka laporan review di `datasets/ingestion/review/unmapped_rows/unmapped_products.csv` (atau `unmapped_branches.csv`).
2. Tambahkan pemetaan baru ke `pipelines/config/product_alias_mapping.csv` (huruf kecil & spasi rapi → `product_id` dari `datasets/raw/all_product.csv`) atau tambahkan cabang ke `pipelines/config/master_transmart_branches.csv`.
3. Jika ada anomali spesifik pada invoice tertentu (mis. salah format tanggal di dokumen asli), catat di `pipelines/config/manual_overrides.csv` beserta alasannya.
4. Jalankan ulang `pipelines/00_transmart_cleaning.ipynb` → `pipelines/01_dataset_processing.ipynb`.

---

## Cara Menjalankan Eksperimen & Dashboard Secara Lokal

```bash
# 1. Masuk ke folder data-science
cd data-science

# 2. Buat & aktifkan virtual environment (disarankan)
python -m venv .venv
# Windows:
.\.venv\Scripts\activate
# Mac/Linux:
source .venv/bin/activate

# 3. Install dependencies
pip install -r requirements.txt

# 4. Jalankan eksperimen forecasting (opsional, membutuhkan xgboost)
python models/consignment_forecasting_experiment.py

# 5. Jalankan Dashboard Streamlit
streamlit run dashboard/app.py
```

> Buka browser di `http://localhost:8501` untuk melihat dashboard analitik interaktif.
