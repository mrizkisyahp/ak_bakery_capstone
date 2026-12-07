# Data Science (Data Science Specialist Track)

Bagian ini didedikasikan untuk pengolahan data, analisis bisnis, visualisasi, dan pemodelan prediktif bagi **Adiskirani Bakery (AK)**:
1. **Data Processing (ETL 9 Tabel Relasional):** Memecah dan membersihkan data sumber produk, konsinyasi Transmart, dan bazar/event menjadi 9 tabel relasional tervalidasi.
2. **Analisis Penjualan Konsinyasi Transmart:** Menjawab 3 pertanyaan bisnis utama (prioritas produksi Pareto, tren perubahan 4 pekan, serta estimasi laba kotor & kuadran kelayakan produk).
3. **Eksperimen Forecasting:** Evaluasi *walk-forward* permintaan mingguan konsinyasi Transmart.
4. **Dashboard Interaktif Streamlit:** Kerangka dashboard analitik bisnis.

---

## Struktur Folder

```text
data-science/
├── README.md
├── requirements.txt
├── datasets/
│   ├── raw/                                        # Data mentah/sumber sebelum ETL
│   │   ├── all_product.csv
│   │   ├── clean_event_transaction.csv
│   │   └── clean_transmart_transaction.csv
│   └── processed/
│       ├── relational/                             # 9 tabel relasional hasil 01_dataset_processing.ipynb
│       │   ├── consignment_branches.csv
│       │   ├── consignment_partners.csv
│       │   ├── event_periods.csv
│       │   ├── events.csv
│       │   ├── product_categories.csv
│       │   ├── products.csv
│       │   ├── sale_items.csv
│       │   ├── sales.csv
│       │   └── sales_channels.csv
│       └── forecasting/                            # Dataset panel mingguan untuk eksperimen forecasting
│           ├── income_transmart_dataset.csv
│           └── transmart_weekly_forecast_training.csv
├── notebooks/                                      # Jupyter Notebook berurutan sesuai alur pipeline
│   ├── 01_dataset_processing.ipynb                 # ETL 3 CSV sumber -> 9 tabel relasional
│   └── 02_transmart_sales_analysis.ipynb           # Wrangling, EDA, & visualisasi 3 pertanyaan bisnis Transmart
├── docs/                                           # Skema, daftar pertanyaan bisnis, rencana kerja, & arsip prompt
│   ├── data_schema.txt
│   ├── analytical_questions.txt
│   ├── plans/
│   │   ├── plan_dataset_processing.md
│   │   └── plan_transmart_analysis.md
│   └── prompts/
│       ├── data_science_context.txt
│       ├── prompt_dataset_processing.txt
│       └── prompt_transmart_analysis.txt
├── models/                                         # Skrip & laporan eksperimen forecasting
│   ├── consignment_forecasting_experiment.py
│   └── consignment_forecasting_results.md
└── dashboard/
    └── app.py                                      # Dashboard analitik Streamlit
```

---

## Alur Menjalankan Notebook (Lokal & Google Colab)

Jalankan notebook sesuai urutan nomornya:
1. **`notebooks/01_dataset_processing.ipynb`** — Memproses 3 CSV dari `datasets/raw/` (atau Google Drive) menjadi 9 CSV relasional di `datasets/processed/relational/`.
2. **`notebooks/02_transmart_sales_analysis.ipynb`** — Membaca 7 tabel relevan dari `datasets/processed/relational/` untuk analisis bisnis Transmart.

> **Mode Google Colab vs Lokal:** Kedua notebook menyediakan satu switch `IS_COLAB` pada cell konfigurasi awal (`False` untuk lokal di VS Code/Jupyter, `True` untuk Google Colab dengan Google Drive).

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
