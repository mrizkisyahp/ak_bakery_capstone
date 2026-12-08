# PLAN — Pipeline Standarisasi & Cleaning Transmart (Opsi B: Minim Breaking Change)

> **Status:** **FASE 1 & FASE 2 SELESAI DIIMPLEMENTASIKAN & TERVALIDASI END-TO-END.**  
> - **Stage 1 (`extract_transmart_pdf.py`):** **258/258 PDF PASS** (`252` Proforma Invoice + `6` Invoice DRAFT, `0` gagal, `2.098` baris, durasi `~3,0` detik, idempoten `0,12` detik pada re-run).  
> - **Stage 2 (`00_transmart_cleaning.ipynb`):** **Quality Gate `9/9 PASS`**, `0` unmapped, **`2.093` baris bersih** (`2026-01-13` s.d. `2026-12-01`, `257` invoice unik, `53` SKU aktif, `6.461` unit, omzet `Rp 94.979.796`), auto-sync identik ke 2 path.  
> - **Stage 3 (`01_dataset_processing.ipynb`):** **`36/36 PASS`**, 9 tabel relasional ter-update (`639` sales: `252` konsinyasi + `387` event; `2.463` sale_items; total omzet `Rp 105.189.621`).

---

## 1. Ringkasan Keputusan Arsitektur

- **Opsi Terpilih:** **Opsi B (Minim Breaking Change)** dengan struktur folder rapi: seluruh alur ETL & konfigurasi disatukan di `data-science/pipelines/` (`config/`, `extract_transmart_pdf.py`, `00_transmart_cleaning.ipynb`, `01_dataset_processing.ipynb`), sedangkan data hulu PDF berada di `datasets/ingestion/{pdf, extracted, review}` tanpa mengubah path eksisting `datasets/raw/` dan `datasets/processed/`.
- **Pembagian Format:**
  - **Stage 1 (Scan PDF → Extracted CSV):** Skrip Python (`pipelines/extract_transmart_pdf.py` + `requirements-ingest.txt`).
  - **Stage 2 (Normalize & Cleaning):** Notebook (`pipelines/00_transmart_cleaning.ipynb`).
  - **Stage 3 (Separating 9 Tabel Relasional):** Notebook (`pipelines/01_dataset_processing.ipynb`).
- **Kompatibilitas Tim:** `backend/`, `frontend/`, `ai-service/`, `notebooks/02_transmart_sales_analysis.ipynb`, `notebooks/03_event_sales_analysis.ipynb`, dan `models/consignment_forecasting_experiment.py` tetap berjalan tanpa perubahan path.

---

## 2. Daftar Artefak Terimplementasi

| File | Peran | Status Verifikasi |
|---|---|---|
| `data-science/requirements-ingest.txt` | Dependency terisolasi khusus scanner PDF (`pymupdf`, `pandas`) | PASS |
| `data-science/pipelines/extract_transmart_pdf.py` | Scanner PDF Python berbasis `PyMuPDF` untuk 2 template (`PFI` & `DRAFT`), SHA-256 manifest idempoten, validasi `TOTAL HARGA`, dukungan multi-halaman/wrapped text/order alfanumerik, & log PDF gagal | PASS (`258/258`, `0` gagal) |
| `data-science/pipelines/config/master_transmart_branches.csv` | Master 9 cabang Transmart + `branch_num` 3 digit + `order_prefix` 4 digit | PASS (`9/9` unik) |
| `data-science/pipelines/config/product_alias_mapping.csv` | 55 pemetaan eksak `raw_product_norm -> product_id` (termasuk `double chees -> P024` dari VMS Transmart) | PASS (`55/55` valid ke `53` SKU) |
| `data-science/pipelines/config/manual_overrides.csv` | Tabel koreksi manual teraudit (saat ini `0` aturan aktif karena tanggal asli `CTRI26050236239929` telah diekstrak akurat `2026-05-01` dari PDF) | PASS |
| `data-science/pipelines/README.md` | Kontrak skema ekstraksi & panduan CLI Stage 1 | PASS |
| `data-science/datasets/ingestion/extracted/raw_transmart_invoices.csv` | Output ekstraksi Stage 1 (`2.098` baris mentah dari 258 PDF) | PASS |
| `data-science/pipelines/00_transmart_cleaning.ipynb` | Pipeline cleaning modular: lepas prefiks `AK `/`AK ROTI `, alias lookup eksak, dedup natural key dengan prioritas `PFI > DRAFT`, Quality Gate, auto-sync 2 path | PASS (`9/9` Quality Gate, `2.093` baris) |
| `data-science/pipelines/01_dataset_processing.ipynb` | Update lokal-first (fallback Drive), `dtype={"order_number": str}` untuk order alfanumerik, & assertion dinamis | PASS (`36/36` assertion, 9 CSV read-back PASS) |

---

## 3. Hasil Verifikasi End-to-End (Fase 1 + Fase 2)

1. **Stage 1 (`extract_transmart_pdf.py`):**
   - `--rebuild` pada 258 PDF: **258/258 sukses** (`252` PFI + `6` DRAFT), `0` gagal, `2.098` baris (`3,00` detik).
   - Spot-check kasus khusus: PDF 3 halaman (`780644993.pdf`: 23 baris), halaman 2 tanpa tabel (`786039816.pdf`: 11 baris), teks 2 baris (`90550374.pdf`: `AK BOLU BANANA BOGO BBM`), tanggal asli `90451821-DONE.pdf` (`2026-05-01`), `22` nomor order alfanumerik (`4017A4583`, dst.), dan 3 SKU BOGO berharga desimal tervalidasi float lalu dibulatkan (`44338`, `45869`, `46946`).
   - Re-run inkremental: `258` dilewati, `0` diproses ulang (`0,12` detik), SHA-256 CSV identik.
   - Uji terisolasi file duplikat biner & PDF rusak: duplikat dilewati via SHA-256, PDF rusak dicatat ke `failed_pdfs_log.csv` tanpa crash.
2. **Stage 2 (`pipelines/00_transmart_cleaning.ipynb`):** `2.098` baris → `0` unmapped produk/cabang → `5` baris duplikat order `107252022` (DRAFT) dibuang dengan prioritas PFI → **`2.093` baris bersih** (`2026-01-13` s.d. `2026-12-01`), Quality Gate **`9/9 PASS`**, auto-sync `clean_transmart_transaction.csv` dan `income_transmart_dataset.csv` identik byte-per-byte.
3. **Stage 3 (`pipelines/01_dataset_processing.ipynb`):** **`36/36 PASS`**, 9 tabel relasional di `datasets/processed/relational/` ter-update dan lulus read-back check.
4. **Konsumen Hilir:** `notebooks/02_transmart_sales_analysis.ipynb`, `notebooks/03_event_sales_analysis.ipynb`, dan `models/consignment_forecasting_experiment.py` `build_panel()` terverifikasi berjalan mulus pada dataset Desember 2026.
