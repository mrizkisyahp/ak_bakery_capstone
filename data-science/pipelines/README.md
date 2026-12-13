# Pipelines — Alur Pengolahan Data Adiskirani Bakery

Folder ini menyatukan seluruh alur pengolahan data dari hulu PDF hingga siap dianalisis dan dipakai model ML:

```text
data-science/pipelines/
├── config/                            # Aturan & tabel referensi (edit tanpa ubah kode)
│   ├── master_transmart_branches.csv
│   ├── product_alias_mapping.csv
│   ├── manual_overrides.csv
│   ├── expense_payment_mapping.csv
│   ├── expense_category_mapping.csv
│   └── expense_manual_overrides.csv
├── extract_transmart_pdf.py                    # [Stage 1] Scanner PDF Python (PFI + DRAFT, PyMuPDF)
├── 00_transmart_cleaning.ipynb                 # [Stage 2] Normalize, alias mapping, dedup, Quality Gate
├── 01_dataset_processing.ipynb                 # [Stage 3] Separating 3 CSV -> 9 tabel relasional
├── 02_forecasting_feature_engineering.ipynb    # [Stage 4] Feature engineering forecasting W-TUE -> datasets/processed/forecasting/
├── 03_expense_processing.ipynb                 # [Expense] Parse Cash Book -> Quality Gate -> expense_categories & expenses
└── README.md
```

---

## Urutan Alur Data

### A. Alur Penjualan (Income: Transmart & Event)

```text
datasets/ingestion/pdf/*.pdf  (258 PDF: 252 Proforma Invoice + 6 Invoice DRAFT)
   │
   ▼  [Stage 1 — python data-science/pipelines/extract_transmart_pdf.py]
   ├── Sukses  ──► datasets/ingestion/extracted/raw_transmart_invoices.csv (2.098 baris)
   ├── Log     ──► datasets/ingestion/pdf/ingestion_manifest.csv (SHA-256 hash, idempoten)
   └── Gagal   ──► datasets/ingestion/review/failed_pdfs/failed_pdfs_log.csv
   │
   ▼  [Stage 2 — 00_transmart_cleaning.ipynb + pipelines/config/]
   ├── Review  ──► datasets/ingestion/review/unmapped_rows/
   └── Utama   ──► datasets/raw/clean_transmart_transaction.csv (2.093 baris bersih)
   │
   ▼  [Stage 3 — 01_dataset_processing.ipynb]
   └── Output  ──► datasets/processed/relational/ (9 tabel CSV untuk notebooks/02_..04_)
   │
   ▼  [Stage 4 — 02_forecasting_feature_engineering.ipynb]
   └── Output  ──► datasets/processed/forecasting/ (model_ready_dataset, dictionary, feature_sets, spec)
```

### B. Alur Pengeluaran (Expense: Cash Book Report)

```text
datasets/ingestion/expense/*.csv  (Cash Book Report mentah, mis. raw_cashbook_jan_mar_2026.csv)
   │
   ▼  [03_expense_processing.ipynb + pipelines/config/expense_*.csv]
   ├── Review  ──► datasets/ingestion/review/unmapped_rows/ (jika ada kategori/payment baru)
   ├── Staging ──► datasets/raw/clean_expense_transaction.csv (152 baris terstandarisasi)
   └── Output  ──► datasets/processed/relational/
                   ├── expense_categories.csv (12 kategori x 3 kolom)
                   └── expenses.csv (152 transaksi x 6 kolom)
```

---

## Cara Menjalankan Stage 1 (`extract_transmart_pdf.py`)

```bash
# 1. Pasang dependency ringan khusus scanner PDF (cukup sekali)
pip install -r data-science/requirements-ingest.txt

# 2. Mode normal / inkremental (hanya scan PDF baru yang belum ada di ingestion_manifest.csv)
python data-science/pipelines/extract_transmart_pdf.py

# 3. Mode rebuild penuh (scan ulang seluruh PDF dari awal)
python data-science/pipelines/extract_transmart_pdf.py --rebuild
```

### Fitur & Aturan Kerja Stage 1
1. **Mendukung 2 Template Resmi Tanpa OCR (`PyMuPDF`):**
   - `proforma_invoice` (PFI): 8 kolom tabel, cabang pada `Kode Penerima`, tanggal invoice pada `Tanggal PFI`, `CDT` di kanan atas.
   - `draft_invoice` (DRAFT): 10 kolom tabel, cabang pada `Toko Transmart`, tanggal invoice pada `Tanggal Invoice Supplier`, nomor & tanggal order di kolom kanan.
2. **Idempoten (Anti-Duplikat File):** Hash SHA-256 tiap PDF dicatat pada `datasets/ingestion/pdf/ingestion_manifest.csv`. File identik (mis. `779141337 (1).pdf`) otomatis dilewati.
3. **Validasi Matematika Internal:** Memastikan `abs(sum(qty * harga_float_asli) - TOTAL HARGA) <= 1.0` pada halaman terakhir (plus validasi subtotal baris pada DRAFT) sebelum dibulatkan (`round()`) ke integer.
4. **Dukungan Multi-Halaman, Wrapped Text, & Order Alfanumerik:** Memotong baris memakai garis pemisah horizontal vektor (`page.get_drawings()`), aman melewati halaman terakhir yang hanya berisi `TOTAL HARGA`, dan menjaga `order_number` sebagai string (`[A-Z0-9]+`, mis. `4017A4583`).
5. **Isolasi Dokumen Gagal:** PDF rusak/tak dikenal dicatat ke `datasets/ingestion/review/failed_pdfs/failed_pdfs_log.csv` tanpa menghentikan batch.

---

## Kontrak Skema Output Stage 1 (`datasets/ingestion/extracted/raw_transmart_invoices.csv`)

Notebook `00_transmart_cleaning.ipynb` mendukung pembacaan header standar berikut maupun header lama (`Nomor Order`, dst.):

| Kolom Standar | Nama Header Lama (Kompatibel) | Wajib | Format Target Stage 1 | Keterangan |
|---|---|---|---|---|
| `order_number` | `Nomor Order` | Ya | String alfanumerik (contoh `4017A4583`) | Nomor order Transmart |
| `supplier_invoice_number` | `Nomor Invoice Supplier` | Ya | String (contoh `CTRI26011436066242`) | Nomor invoice supplier (`CDT`) |
| `transaction_date` | `Tanggal Transaksi` | Ya | ISO `YYYY-MM-DD` | Tanggal transaksi/order |
| `invoice_date` | `Tanggal Invoice` | Ya | ISO `YYYY-MM-DD` | Tanggal terbit invoice (wajib untuk anti-leakage ML) |
| `raw_product_name` | `Produk` | Ya | String asli dari PDF (mis. `AK ROTI CHOCO BANANA`) | Prefiks `AK ` / `AK ROTI ` dinormalisasi di Stage 2 |
| `qty` | `QTY` | Ya | Integer positif | Kuantitas terjual |
| `price` | `Harga` | Ya | Integer positif (dibulatkan setelah validasi float) | Harga bersih satuan dari Transmart |
| `branch_code` | `Kode Cabang` | Ya | String (contoh `417 - Bintaro Jakarta - ZC`) | Kode & nama cabang |
| `line_total` | `Jumlah` | Opsional | Integer positif | `round(qty * harga_asli)` |
| `is_metadata_missing` | `is_metadata_missing` | Opsional | Boolean (`True`/`False`) | Penanda kelengkapan metadata |
| `document_name` | `nama_dokumen` | Opsional | String nama file PDF | Jejak audit sumber dokumen |
| `document_template` | — | Opsional | `proforma_invoice` / `draft_invoice` | Penanda template untuk prioritas deduplikasi Stage 2 |
