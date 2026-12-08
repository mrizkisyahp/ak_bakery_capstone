# PLAN — Pipeline Pemecahan Dataset Produk, Transmart, & Event (Revisi 9 Tabel — Event Tanpa Agregasi & Imputasi Outlier)

## 1. Ringkasan

Membangun pipeline tabular di [01_dataset_processing.ipynb](../../pipelines/01_dataset_processing.ipynb) menggunakan Python (`pandas`, `numpy`, `matplotlib`, `seaborn`) dengan satu switch `IS_COLAB` (Google Drive untuk Colab; lokal-first `datasets/raw/` dengan fallback URL Drive). Pipeline memproses **3 tabel input** (`all_product.csv`: 66 × 7; `clean_transmart_transaction.csv`: kini `1.911 × 15` pasca standarisasi & deduplikasi di `pipelines/00_transmart_cleaning.ipynb`, sebelumnya `1.916 × 15`; `clean_event_transaction.csv`: 393 × 8) menjadi **9 tabel output CSV** di `datasets/processed/relational/` sesuai dependensi FK (`product_categories` -> `products` -> `sales_channels` -> `consignment_partners` -> `consignment_branches` -> `events` -> `event_periods` -> `sales` -> `sale_items`). Revisi terbaru menetapkan: **konsinyasi tetap identik** (`sales.id 1..226`, `1.894` item), sedangkan **event diproses TANPA agregasi** (`1 baris bersih = 1 sales [id 227..613] = 1 sale_items`, total `613` sales & `2.281` item) disertai **imputasi median non-outlier pada 6 baris outlier harga (`> 1,5×` katalog, delta omzet −Rp 311.800)**, serta suite validasi Cell 27 yang kini bersifat **dinamis** (siap menerima batch PDF baru) dengan cek baseline historis kondisional (`37/37 PASS` pada baseline historis, `36/36 PASS` pada batch baru). Keputusan terbuka difinalisasi (`1A, 2A`); status: **selesai diimplementasikan & tervalidasi (9/9 CSV diekspor)**.

---

## 2. Scope & Non-goals

**Scope (Dikerjakan):**
- Satu cell konfigurasi terpusat di awal notebook dengan switch tunggal `IS_COLAB` (Colab Drive vs lokal URL Drive dengan fallback otomatis ke `datasets/raw/`).
- Inspeksi awal (*assessing*) dan pra-pemrosesan:
  - Transmart: validasi `YYYY-MM-DD`, numerik positif & bulat, deduplikasi 5 baris ganda `order_number = 107252022` (`1.916 -> 1.911`).
  - Event: normalisasi `ICE_BSD -> ICE BSD`, validasi `YYYY-MM-DD`, numerik bulat & positif (`qty`, `hpp`), validasi silang `product_id`/`product_clean`/`hpp` vs katalog, cek `total_price == qty * price`, hapus **6 baris `price <= 0`** (`393 -> 387`), serta **imputasi 6 baris outlier harga (`> 1,5×` katalog)** memakai median non-outlier produk yang sama di data event (fallback harga katalog) dan hitung ulang `total_price = qty * price`.
- Pembentukan **9 tabel output CSV** sesuai dependensi FK:
  - `events` (8 baris, `id 1..8`) dan `event_periods` (10 baris, split jeda > 7 hari, lokasi `DETOS -> Depok`, `ICE BSD -> Tangerang`, lainnya `Jakarta`).
  - `sales`: `226` baris konsinyasi (`id 1..226`, teragregasi harian per cabang, tidak berubah) + `387` baris event (`id 227..613`, **tanpa agregasi**, 1 baris bersih = 1 sales) = **`613` baris**.
  - `sale_items`: `1.894` baris konsinyasi + `387` baris event (**tanpa agregasi**, 1:1 terhadap `sales` event via kunci sementara urutan baris asli) = **`2.281` baris**, sehingga `subtotal == quantity * unit_price` berlaku ketat 100% di seluruh tabel.
- *Assessing* otomatis (`shape`, `dtypes`, `null`, `duplicates`, sampel) setelah setiap aksi, suite validasi & rekonsiliasi penuh (termasuk audit delta imputasi outlier), serta visualisasi *sanity check* (`matplotlib`/`seaborn`).

**Non-goals (Sengaja Tidak Dikerjakan):**
- Tidak mengagregasi transaksi event per hari/produk maupun mewajibkan kombinasi `(event_period_id, transaction_date)` unik pada `sales` event.
- Tidak menghapus baris berulang/exact-duplicate pada `event_transaction` (karena tidak ada `order_number` dan tiap baris merepresentasikan transaksi pembeli bazar).
- Tidak membangun model forecasting/ML, dashboard interaktif, atau migrasi langsung ke database SQL, serta tidak memodifikasi file mentah di `datasets/raw/`.

---

## 3. Diagram Alur Pipeline

```mermaid
flowchart TD
    CFG["1. Konfigurasi Path & Parameter (Switch IS_COLAB)"] --> LOAD["2. Load 3 CSV Sumber (Drive / Fallback src/)"]
    LOAD --> SRC1["all_product.csv (66 x 7)"]
    LOAD --> SRC2["clean_transmart_transaction.csv (1.916 x 15)"]
    LOAD --> SRC3["clean_event_transaction.csv (393 x 8)"]

    SRC1 --> ASS1["3a. Assessing Produk (66 baris)"]
    SRC2 --> ASS2["3b. Cleaning & Dedup Transmart (1.916 -> 1.911 baris)"]
    SRC3 --> ASS3["3c. Cleaning Event: ICE_BSD->ICE BSD, Hapus 6 price=0 -> 387, Imputasi 6 Outlier Median"]

    ASS1 --> T1["4a. product_categories (11 baris, id 1..11)"]
    T1 --> T2["4b. products (66 baris, PK: P001..P066)"]
    ASS1 --> T2

    CFG --> T3["4c. sales_channels (2 baris: id=1 CONSIGNMENT, id=2 EVENT)"]
    CFG --> T4["4d. consignment_partners (1 baris: id=1 Transmart)"]

    T4 --> T5["4e. consignment_branches (9 baris, id 1..9)"]
    ASS2 --> T5

    ASS3 --> T6["4f. events (8 baris, id 1..8)"]
    T6 --> T7["4g. event_periods (10 baris, split gap > 7 hari, id 1..10)"]
    ASS3 --> T7

    ASS2 --> PREP_C["4h-1. Agregasi Harian Konsinyasi (226 sales, 1.894 items)"]
    T5 --> PREP_C
    T2 --> PREP_C

    ASS3 --> PREP_E["4h-2. Event TANPA Agregasi: 1 baris = 1 sales (387 sales, 387 items)"]
    T7 --> PREP_E
    T2 --> PREP_E

    PREP_C --> T8["4i. sales (613 baris: id 1..226 konsinyasi + 227..613 event)"]
    PREP_E --> T8
    T3 --> T8

    PREP_C --> T9["4j. sale_items (2.281 baris: 1.894 konsinyasi + 387 event)"]
    PREP_E --> T9
    T8 --> T9

    T1 --> VAL["5. Validasi Integritas & Rekonsiliasi (9 Tabel + Audit Outlier)"]
    T2 --> VAL
    T3 --> VAL
    T4 --> VAL
    T5 --> VAL
    T6 --> VAL
    T7 --> VAL
    T8 --> VAL
    T9 --> VAL

    VAL --> PLOT["6. Visualisasi Sanity Check (Konsinyasi vs Event)"]
    PLOT --> EXP["7. Export 9 File CSV ke OUT_DIR & Read-Back Check"]
```

### Versi ASCII (Untuk Jupyter / Google Colab)

```text
[1. Konfigurasi IS_COLAB]
           |
           v
[2. Load 3 CSV: Drive / Fallback src/]
   +----------------------------+------------------------------+
   |                            |                              |
   v                            v                              v
[all_product (66x7)]   [transmart_trx (1916x15)]      [event_trx (393x8)]
   |                            |                              |
   v                            v                              v
[3a. Assess Produk]    [3b. Clean & Dedup -> 1911]    [3c. Clean Event -> 387]
   |                            |                      (-6 price=0, imputasi 6 outlier)
   +-> [4a. product_categories (11)]                           |
   |          |                                                |
   +----------+-> [4b. products (66, P001..P066)]              |
                      |         |                              |
[Hardcode] -> [4c. sales_channels (2: id=1 CONSIGNMENT, id=2 EVENT)]
[Hardcode] -> [4d. consignment_partners (1: id=1 Transmart)]   |
                      |         |                              |
                      |         +-> [4e. consignment_branches (9)]
                      |         |                              |
                      |         |                              +-> [4f. events (8)]
                      |         |                              |          |
                      |         |                              +----------+-> [4g. event_periods (10)]
                      |         |                                                     |
                      +---------+-> [4h-1. Agregasi Konsinyasi (226 sales, 1894 items)]|
                      +---------------------------------------------------------------+-> [4h-2. Event TANPA Agregasi
                                                                                           (387 sales, 387 items)]
                                                |                                                 |
                                                +-----------------------+-------------------------+
                                                                        v
                                              [4i. sales (613: id 1..226 konsinyasi + 227..613 event)]
                                                                        |
                                                                        v
                                              [4j. sale_items (2281: 1894 konsinyasi + 387 event)]
                                                                        |
                                                                        v
                                              [5. Validasi PK/FK/Null/Subtotal/Rekonsiliasi 9 Tabel]
                                                                        |
                                                                        v
                                              [6. Sanity Plot & 7. Export 9 CSV ke OUT_DIR]
```

---

## 4. Diagram Skema Output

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

    product_categories ||--o{ products : "mengkategorikan"
    consignment_partners ||--o{ consignment_branches : "memiliki cabang"
    events ||--|{ event_periods : "memiliki periode"
    sales_channels ||--o{ sales : "kanal penjualan"
    consignment_branches |o--o{ sales : "cabang konsinyasi (nullable)"
    event_periods |o--o{ sales : "periode event (nullable)"
    sales ||--|{ sale_items : "terdiri dari item"
    products ||--o{ sale_items : "terjual pada"
```

---

## 5. Mapping Sumber ke Output

| Tabel Output | Kolom Output | Sumber (`file.kolom`) | Aturan Transformasi | Catatan |
|---|---|---|---|---|
| `product_categories` | `id` | *(di-generate)* | Increment `1..11` setelah sort alfabetis | Deterministik |
| `product_categories` | `category_name` | `all_product.category` | Nilai unik (`drop_duplicates`), sort alfabetis | 11 kategori |
| `products` | `id` | `all_product.id` | Salin kode string `'P001'`–`'P066'` | PK string dipertahankan |
| `products` | `product_category_id` | `all_product.category` -> `product_categories.id` | Lookup kategori; fallback `pd.NA` (`Int64`) | Aktual 0 null |
| `products` | `product_name` | `all_product.name` | Rename `name -> product_name` | Teks asli dipertahankan (termasuk `P051`) |
| `products` | `price` | `all_product.price` | Salin langsung (`int64`) | Harga katalog |
| `products` | `hpp` | `all_product.hpp` | Salin langsung (`int64`) | Cocok 100% dengan `transmart.hpp` & `event.hpp` |
| `products` | `description` | `all_product.description` | Salin langsung | 66/66 `NaN` di sumber |
| `products` | `composition` | `all_product.composition` | Salin langsung | 42/66 `NaN` di sumber |
| `sales_channels` | `id` | *(di-generate / hardcode)* | Baris 1: `1`; Baris 2: `2` (`int64`) | PK dirujuk `sales.channel_id` |
| `sales_channels` | `sales_channel_name` | *(di-generate / hardcode)* | Baris 1: `'Mitra Bisnis'`; Baris 2: `'Event'` | Hardcode sesuai skema |
| `sales_channels` | `channel_kind` | *(di-generate / hardcode)* | Baris 1: `'CONSIGNMENT'`; Baris 2: `'EVENT'` | Enum: `EVENT`, `CONSIGNMENT`, `ONLINE`, `DIRECT` |
| `consignment_partners` | `id` | *(di-generate / hardcode)* | Nilai tetap `1` (`int64`) | PK dirujuk `consignment_branches.partner_id` |
| `consignment_partners` | `consignment_partner_name` | *(di-generate / hardcode)* | Nilai tetap `'Transmart'` | Hardcode |
| `consignment_branches` | `id` | *(di-generate)* | Increment `1..9`, urut `transmart_id` | Selaras 1:1 dengan `transmart_id` |
| `consignment_branches` | `partner_id` | *(di-generate / FK)* | Nilai tetap `1` (`int64`) | FK ke `consignment_partners.id` |
| `consignment_branches` | `consignment_branch_name` | `transmart.branch_code` | `branch_code[3:-2].replace('-', '').strip()` | 9 unik; prefix `'Transmart '` dibiarkan apa adanya |
| `consignment_branches` | `address` | *(kosong — tidak ada di sumber)* | Isi `pd.NA` / `NaN` | Tidak tersedia di sumber |
| `consignment_branches` | `city` | `transmart.city` | Nilai unik per `branch_code` | 9 cabang, 8 kota unik |
| `consignment_branches` | `branch_code` | `transmart.branch_code` | Nilai unik per cabang | Kunci lookup `branch_id` |
| `events` | `id` | *(di-generate)* | Increment `1..8`, urut `(min(transaction_date), event_name)` | Deterministik |
| `events` | `event_name` | `event.event` | `.str.strip()`, normalisasi `'ICE_BSD' -> 'ICE BSD'` | 8 event unik |
| `events` | `description` | *(kosong — tidak ada di sumber)* | Isi `pd.NA` / `NaN` | Nullable sesuai skema |
| `event_periods` | `id` | *(di-generate)* | Increment `1..10`, urut `(starts_at, event_id)` | Split periode bila jeda > 7 hari (`SMESCO` 3 periode) |
| `event_periods` | `event_id` | `event.event` -> `events.id` | Lookup `event_name` ke `events.id` (`int64`) | FK wajib, 0 null |
| `event_periods` | `starts_at` | `event.transaction_date` | `min(transaction_date)` per periode (`YYYY-MM-DD`) | Format ISO |
| `event_periods` | `ends_at` | `event.transaction_date` | `max(transaction_date)` per periode (`YYYY-MM-DD`) | Format ISO |
| `event_periods` | `location` | *(mapping — tidak ada di sumber)* | `DETOS -> 'Depok'`, `ICE BSD -> 'Tangerang'`, lainnya `'Jakarta'` | 0 null |
| `sales` | `id` | *(di-generate)* | Konsinyasi: `1..226` urut `(transaction_date, branch_id)`; Event: `227..613` urut `(transaction_date, event_period_id, _orig_row)` | Total **613 baris**; baris `1..226` tidak berubah; event **tanpa agregasi** (1 baris = 1 sales) |
| `sales` | `channel_id` | *(di-generate / FK)* | Konsinyasi: `1`; Event: `2` (`int64`) | FK ke `sales_channels.id` |
| `sales` | `branch_id` | `transmart.branch_code` -> `consignment_branches.id` | Konsinyasi: `1..9`; Event: `pd.NA` (`Int64` nullable) | Saling eksklusif (XOR) dengan `event_period_id` |
| `sales` | `event_period_id` | `(event.event, transaction_date)` -> `event_periods.id` | Konsinyasi: `pd.NA`; Event: `1..10` (`Int64` nullable) | Tidak unique bersama `transaction_date` (1 hari banyak sales event) |
| `sales` | `transaction_date` | `transmart.transaction_date` / `event.transaction_date` | Validasi `YYYY-MM-DD` | Rentang gabungan `2026-01-13` s.d. `2026-10-29` |
| `sales` | `total_amount` | `qty * price` (Transmart & Event bersih terimputasi) | Konsinyasi: Rp 88.343.924 (`226` baris); Event: Rp 10.209.825 (`387` baris, pasca imputasi 6 outlier) | Total **Rp 98.553.749** (`int64`) |
| `sale_items` | `sale_id` | Lookup ke `sales.id` | Konsinyasi via `(branch_id, date)`; Event via kunci sementara `_orig_row` (1:1 terhadap `sales` event, tidak ikut ke output) | Composite PK + FK ke `sales.id` |
| `sale_items` | `product_id` | `transmart.product_id` / `event.product_id` | Kode string `'P001'`–`'P066'` | Composite PK + FK ke `products.id` |
| `sale_items` | `quantity` | `transmart.qty` / `event.qty` | Konsinyasi: `sum(qty)` (`5.917`); Event: `qty` langsung tanpa agregasi (`534`) | Total **6.451 unit** (`int64`) |
| `sale_items` | `unit_price` | `transmart.price` / `event.price` (pasca imputasi outlier) | Konsinyasi: `first(price)`; Event: `price` bersih per baris | 100% harga aktual/terimputasi bulat (`int64`) |
| `sale_items` | `unit_hpp` | `transmart.hpp` / `event.hpp` | Konsinyasi: `first(hpp)`; Event: `hpp` langsung dari `event_transaction` (cross-check `products.hpp` 0 mismatch) | `int64` |
| `sale_items` | `subtotal` | `quantity * unit_price` | Derivasi ketat `quantity * unit_price` di seluruh 2.281 baris | Konsinyasi Rp 88.343.924 + Event Rp 10.209.825 = **Rp 98.553.749** |
| `sale_items` | `hpp_total` | `quantity * unit_hpp` | Derivasi ketat `quantity * unit_hpp` di seluruh 2.281 baris | Konsinyasi Rp 38.054.700 + Event Rp 3.552.000 = **Rp 41.606.700** |

*Kolom sementara `_orig_row` (urutan baris asli di `clean_event_transaction.csv`) hanya dipakai secara internal untuk tie-breaker pengurutan `sales` event dan lookup 1:1 `sale_id` ke `sale_items` event, lalu dibuang sebelum export.*

---

## 6. Aturan Pembuatan ID & FK

1. **Urutan Pembentukan Tabel (Sesuai Dependensi FK):**
   1. `product_categories` (independen)
   2. `products` (FK -> `product_categories`)
   3. `sales_channels` (independen, hardcode 2 baris)
   4. `consignment_partners` (independen, hardcode 1 baris)
   5. `consignment_branches` (FK -> `consignment_partners`)
   6. `events` (independen, dari `event_transaction` bersih)
   7. `event_periods` (FK -> `events`)
   8. `sales` (FK -> `sales_channels`, `consignment_branches` [nullable], `event_periods` [nullable])
   9. `sale_items` (FK -> `sales`, `products`)

2. **Aturan Pembuatan PK (Deterministik):**
   - `product_categories.id`: `1..11`, urut alfabetis `category_name`.
   - `products.id`: string asli `'P001'`–`'P066'`.
   - `sales_channels.id`: hardcode `1` (`Mitra Bisnis` / `CONSIGNMENT`) dan `2` (`Event` / `EVENT`).
   - `consignment_partners.id`: hardcode `1` (`Transmart`).
   - `consignment_branches.id`: `1..9`, urut `transmart_id`.
   - `events.id`: `1..8`, urut `(min(transaction_date), event_name)`.
   - `event_periods.id`: `1..10`, split jeda > 7 hari, urut `(starts_at, event_id)`.
   - `sales.id`:
     - Konsinyasi: `1..226`, urut `(transaction_date, branch_id)` — **tidak berubah**.
     - Event: melanjutkan `227..613` (`387` baris), urut `(transaction_date, event_period_id, _orig_row)`.
   - `sale_items`: composite PK `(sale_id, product_id)` tanpa kolom `id` tambahan, urut `(sale_id, product_id)` (`2.281` baris: `1.894` konsinyasi + `387` event). Karena setiap `sale_id` event (`227..613`) memiliki tepat 1 baris item, composite PK `(sale_id, product_id)` dijamin 100% unik.

3. **Jaminan Integritas FK & Lookup:**
   - Simpan kolom sementara `_orig_row = range(len(df_event_raw))` sejak awal pembersihan event agar pengurutan deterministik dan pemetaan 1:1 `sales` event -> `sale_items` event tidak ambigu meskipun terdapat 113 baris exact-duplicate.
   - Lookup `event_period_id` mencocokkan `event_id` dan `starts_at <= transaction_date <= ends_at`, dengan assertion tepat 1 periode per baris (0 mismatch, 0 overlap).
   - Kolom `sales.branch_id` dan `sales.event_period_id` bertipe nullable `Int64` dengan aturan XOR ketat (`channel_id == 1` vs `channel_id == 2`).

---

## 7. Pengecekan Kualitas Data Sumber

Hasil inspeksi aktual terhadap `datasets/raw/all_product.csv` (66 × 7), `datasets/raw/clean_transmart_transaction.csv` (1.916 × 15), dan `datasets/raw/clean_event_transaction.csv` (393 × 8):

| Dimensi Kualitas | Temuan Aktual pada Data Sumber | Rencana Penanganan |
|---|---|---|
| **Null / Missing Values** | - `all_product`: `description` 66/66 null, `composition` 42/66 null.<br>- `transmart`: `document_name` 40/1.916 null; kolom `address` tidak ada.<br>- `event`: **0 null** di 8 kolom; `description` & `location` tidak ada. | Pertahankan null pada `products.description` & `composition`; isi `pd.NA` pada `consignment_branches.address` & `events.description`; petakan `event_periods.location` (`DETOS -> Depok`, `ICE BSD -> Tangerang`, lainnya `Jakarta`). |
| **Duplikat & Baris Berulang** | - `all_product`: 0 duplikat.<br>- `transmart`: 5 duplikat `(order_number, product_id)` pada `107252022` + 17 item overlap antar-invoice.<br>- `event`: pasca hapus 6 baris `price = 0` (387 baris), terdapat **111 baris exact-duplicate** dan **181 baris kelebihan** pada `(event, transaction_date, product_id)`. | - Transmart: hapus 5 baris non-PDF (`1.916 -> 1.911`), gabungkan 17 overlap (`1.911 -> 1.894`).<br>- Event: **jangan dihapus** (tidak ada `order_number`, transaksi per pembeli bazar); tiap baris menjadi 1 `sales` + 1 `sale_items` terpisah (**konfirmasi #1**). |
| **Format Tanggal & Multi-Periode** | - `transmart`: `2026-01-13` s.d. `2026-10-20` (89 tanggal), 0 invalid.<br>- `event`: `2026-08-31` s.d. `2026-10-29` (17 tanggal), 0 invalid.<br>- `SMESCO` terpaut +14 & +44 hari; `BMS` +3 hari; 6 event lain 1 hari/berurutan. | Validasi `pd.to_datetime(..., format='%Y-%m-%d', errors='raise')`. Pecah `event_periods` bila jeda > 7 hari -> 10 periode (`SMESCO` 3 periode, `BMS` 1 periode). |
| **Nilai Nol & Outlier Harga Event** | - `transmart` & `all_product`: 0 nilai ≤ 0, 0 pecahan desimal.<br>- `event`: 0 pecahan desimal, 0 selisih `total_price == qty * price`, tetapi ada:<br>  1) **6 baris `price = 0`** di `BRILIAN` (6 unit, HPP Rp 41.700).<br>  2) **6 baris outlier atas (`price > 1,5×` katalog)** — seluruh 6 produk memiliki 8–34 baris non-outlier di data event dengan **median bulat 100%** (tidak ada pecahan, 0 fallback katalog): `P022` `40.300 -> 12.500` (qty=2), `P001` `35.000 -> 16.600`, `P009` `85.000 -> 35.000`, `P008` `40.000 -> 25.000`, `P003` `40.000 -> 16.600`, `P002` `166.000 -> 16.600` (total delta omzet **−Rp 311.800**).<br>  3) **4 baris harga rendah (`< 0,7×` katalog)** (`P063` 29.500 vs 45.869; `P010` 20.000 vs 30.500; `P008` 15.000 vs 24.900; `P006` 20.000 vs 35.000), seluruhnya masih `> hpp` (0 kasus `price < hpp`). | 1) Hapus 6 baris `price <= 0` (`393 -> 387`) + cetak audit.<br>2) Imputasi 6 baris outlier atas memakai median non-outlier produk yang sama (fallback harga katalog), hitung ulang `total_price = qty * price`, dan cetak tabel perbandingan sebelum vs sesudah.<br>3) Pertahankan 4 baris diskon bazar `< 0,7×` katalog apa adanya (**konfirmasi #2**). |
| **Inkonsistensi Penulisan & Cross-Table** | - Whitespace: 0 di ketiga file.<br>- `event` vs `all_product`: 26/26 `product_id` valid, 0 mismatch `product_clean`, 0 mismatch `hpp`.<br>- `ICE_BSD` memakai underscore sementara `MENARA MERDEKA` memakai spasi. | Terapkan `.str.strip()` defensif dan normalisasi `'ICE_BSD' -> 'ICE BSD'`. Pertahankan teks asli `P051` dan slicing murni `branch_code`. |

---

## 8. Langkah Implementasi

- [x] **Langkah 1 — Setup & Konfigurasi:** Import library (`pandas`, `numpy`, `matplotlib`, `seaborn`, `pathlib`) dan satu cell konfigurasi `IS_COLAB` untuk 3 file sumber, URL Drive + fallback `datasets/raw/`, `OUT_DIR`, `EVENT_PERIOD_MAX_GAP_DAYS = 7`, `EVENT_LOCATION_MAP`, dan `OUTLIER_PRICE_RATIO = 1.5`. *Hasil terperiksa:* ketiga path aktif dan parameter tercetak jelas.
- [x] **Langkah 2 — Fungsi Bantu Load & Assessing:** Siapkan `load_csv_with_fallback()` dan `assess_dataframe(df, name)` (`shape`, `dtypes`, `null`, `duplicates`, sampel 3 baris). *Hasil terperiksa:* kedua fungsi siap digunakan di seluruh notebook.
- [x] **Langkah 3 — Load & Assessing 3 Data Sumber:** Muat `df_product_raw` (66 × 7), `df_trx_raw` (1.916 × 15), dan `df_event_raw` (393 × 8), lalu jalankan `assess_dataframe`. *Hasil terperiksa:* ketiga DataFrame termuat utuh.
- [x] **Langkah 4 — Pra-pemrosesan & Cleaning Transmart:** Validasi `transaction_date` (`YYYY-MM-DD`), cek `qty`/`price`/`hpp` bulat & positif, deduplikasi 5 baris ganda `order_number = 107252022`, lalu *assess*. *Hasil terperiksa:* `df_trx_clean` (1.911 × 15), 0 duplikat `(order_number, product_id)`.
- [x] **Langkah 5 — Pra-pemrosesan, Filter `price <= 0`, & Imputasi Outlier Event:** Simpan `_orig_row`, normalisasi `ICE_BSD -> ICE BSD`, validasi tanggal/numerik/`product_id`/`product_clean`/`hpp`/`total_price`, hapus 6 baris `price <= 0` (`393 -> 387`), imputasi 6 baris outlier (`price > 1,5×` katalog) dengan median non-outlier produk sama (fallback katalog), hitung ulang `total_price = qty * price`, cetak log perbandingan sebelum vs sesudah + audit duplikat `(event, date, product_id)`, lalu *assess*. *Hasil terperiksa:* `df_event_clean` (387 baris, omzet `Rp 10.209.825`, delta `−Rp 311.800`).
- [x] **Langkah 6 — Bangun Tabel `product_categories` (Tabel 1):** 11 kategori unik urut alfabetis, `id 1..11`, lalu *assess*. *Hasil terperiksa:* `df_product_categories` (11 × 2).
- [x] **Langkah 7 — Bangun Tabel `products` (Tabel 2):** Pertahankan `id` `'P001'`–`'P066'`, lookup `product_category_id` (`Int64`, fallback `pd.NA`), lalu *assess*. *Hasil terperiksa:* `df_products` (66 × 7).
- [x] **Langkah 8 — Bangun Tabel `sales_channels` & `consignment_partners` (Tabel 3 & 4):** 2 kanal (`1: Mitra Bisnis / CONSIGNMENT`, `2: Event / EVENT`) & 1 partner (`1: Transmart`), lalu *assess*. *Hasil terperiksa:* `df_sales_channels` (2 × 3) dan `df_consignment_partners` (1 × 2).
- [x] **Langkah 9 — Bangun Tabel `consignment_branches` (Tabel 5):** 9 cabang urut `transmart_id`, slicing `branch_code`, `partner_id = 1`, `address = pd.NA`, lalu *assess*. *Hasil terperiksa:* `df_consignment_branches` (9 × 6).
- [x] **Langkah 10 — Bangun Tabel `events` & `event_periods` (Tabel 6 & 7):** 8 event unik urut `(min_date, event_name)` (`id 1..8`) dan 10 periode (split gap > 7 hari, `id 1..10`, mapping `location`), lalu *assess*. *Hasil terperiksa:* `df_events` (8 × 3) dan `df_event_periods` (10 × 5), 0 overlap.
- [x] **Langkah 11 — Bangun Tabel `sales` Gabungan (Tabel 8):** (a) Konsinyasi teragregasi harian (`id 1..226`, tidak berubah); (b) Event **tanpa agregasi** (1 baris = 1 sales, urut `(transaction_date, event_period_id, _orig_row)`, `id 227..613`, `total_amount = qty * price`), simpan pemetaan `_orig_row -> sale_id` sementara; (c) gabungkan menjadi `df_sales` (613 × 6), lalu *assess*. *Hasil terperiksa:* `df_sales` (613 × 6), total omzet `Rp 98.553.749`.
- [x] **Langkah 12 — Bangun Tabel `sale_items` Gabungan (Tabel 9):** (a) Konsinyasi (`1.894` baris); (b) Event **tanpa agregasi** (`387` baris, lookup `sale_id` via `_orig_row`, `quantity = qty`, `unit_price = price`, `unit_hpp = hpp`, `subtotal = quantity * unit_price`, `hpp_total = quantity * unit_hpp`); (c) gabungkan & urut `(sale_id, product_id)`, lalu *assess*. *Hasil terperiksa:* `df_sale_items` (2.281 × 7), composite PK unik 100%, tidak ada kolom `_orig_row`.
- [x] **Langkah 13 — Validasi Menyeluruh, Rekonsiliasi & Sanity Plot:** Jalankan suite assertion 8 kategori validasi + 3 grafik sanity check (`matplotlib`/`seaborn`). *Hasil terperiksa:* seluruh cek `PASS` (36/36).
- [x] **Langkah 14 — Export 9 CSV & Verifikasi Read-Back:** Simpan 9 DataFrame ke `OUT_DIR` (`index=False`), baca ulang tiap CSV untuk verifikasi kolom & baris. *Hasil terperiksa:* 9/9 file CSV valid tersimpan di `datasets/processed/relational/`.

---

## 9. Rencana Validasi Output

| # | Kategori Cek | Implementasi Pengecekan | Kriteria Lulus |
|---|---|---|---|
| 1 | **Unik PK & Kunci Alami** | `.is_unique` pada `id` di 8 tabel; unik `(branch_id, transaction_date)` pada `sales` konsinyasi (`226`); unik composite `(sale_id, product_id)` pada `sale_items` (`2.281`); tidak ada overlap `(starts_at, ends_at)` pada `event_id` sama. *(Untuk `sales` event, `(event_period_id, transaction_date)` sengaja boleh berulang.)* | 0 duplikat PK & 0 overlap periode di seluruh 9 tabel. |
| 2 | **Integritas 8 Relasi FK** | Cek `.isin()` ke PK tabel induk pada seluruh 8 relasi FK (`products.product_category_id`, `consignment_branches.partner_id`, `event_periods.event_id`, `sales.channel_id`, `sales.branch_id` non-null, `sales.event_period_id` non-null, `sale_items.sale_id`, `sale_items.product_id`). | 0 FK yatim di semua 8 relasi. |
| 3 | **Null Kolom Wajib & XOR `sales`** | Cek `.isna().sum()` pada seluruh kolom wajib (di luar kolom nullable yang diizinkan) serta XOR `sales`: `channel_id == 1` wajib `branch_id` non-null & `event_period_id` null; `channel_id == 2` sebaliknya. Pastikan `_orig_row` tidak bocor ke tabel output. | 0 null wajib, 0 pelanggaran XOR, 0 kolom sementara tersisa. |
| 4 | **Invariansi Konsinyasi (Regresi)** | Pastikan `sales` baris `1..226` (`channel_id == 1`) memiliki `total_amount = Rp 88.343.924`, dan `1.894` baris `sale_items` konsinyasi memiliki `sum(quantity) = 5.917`, `sum(subtotal) = Rp 88.343.924`, `sum(hpp_total) = Rp 38.054.700`. | Cocok 100% (selisih = `0`) terhadap baseline. |
| 5 | **Aritmetika & Rentang Nilai Ketat** | Di **seluruh 2.281 baris** `sale_items` (baik konsinyasi maupun event): cek `quantity > 0`, `unit_price > 0`, `unit_hpp > 0`, `subtotal == quantity * unit_price`, dan `hpp_total == quantity * unit_hpp`. Pada `df_event_clean`: cek 0 sisa outlier (`price <= 1,5× catalog_price`). | 0 pelanggaran rumus, 0 nilai ≤ 0, 0 sisa outlier event. |
| 6 | **Konsistensi `sum(subtotal)` = `total_amount`** | Group `sale_items` per `sale_id`, hitung `sum(subtotal)`, lalu bandingkan terhadap `sales.total_amount` untuk seluruh **613 `sale_id`** (`226` konsinyasi + `387` event). Cek juga relasi 1:1 antara `sales` event (`387`) dan `sale_items` event (`387`). | Selisih = `0` pada 613/613 `sale_id`. |
| 7 | **Rekonsiliasi Sumber vs Output (Termasuk Delta Imputasi)** | Verifikasi: (a) `products` (`66 == 66`); (b) Transmart `1.916 − 5 − 17 = 1.894` item & `226` sales; (c) Event `393 − 6 (price=0) = 387` sales & `387` item; (d) total qty (`5.917 + 534 = 6.451`); (e) omzet event mentah positif (`Rp 10.521.625`) + delta imputasi 6 outlier (`−Rp 311.800`) == omzet event output (`Rp 10.209.825`); (f) total omzet gabungan `Rp 98.553.749` & total HPP gabungan `Rp 41.606.700`. | Seluruh angka sumber, delta imputasi, dan output cocok 100% (selisih = `0`). |
| 8 | **Verifikasi File Output (Read-Back)** | Baca ulang seluruh **9 CSV** dari `OUT_DIR` dan cocokkan daftar kolom serta jumlah baris terhadap DataFrame di memori. | 9/9 file terbaca bersih & identik. |

---

## 10. Asumsi & Risiko

| # | Asumsi Eksplisit | Dampak Jika Salah | Mitigasi |
|---|---|---|---|
| A1 | Setiap baris pada `clean_event_transaction.csv` (termasuk 111 exact-duplicate pasca filter `price > 0`) adalah transaksi pembeli/struk individual yang terpisah sehingga valid menjadi 1 baris `sales` & 1 baris `sale_items`. | Jika sebagian exact-duplicate adalah entri ganda sistem POS, jumlah transaksi (`sales`) dan omzet event akan tercatat lebih tinggi dari aktual. | Cetak laporan jumlah baris berulang pada cell pra-pemrosesan event; konfirmasi di Pertanyaan #1. |
| A2 | 6 baris dengan `price > 1,5×` harga katalog pada data event adalah anomali input/typo harga (mis. `P002 = 166.000` vs katalog `16.800`) sehingga tepat diimputasi dengan median non-outlier produk yang sama. | Jika salah satu baris sebenarnya adalah harga paket/bundling (bukan typo), omzet event berkurang hingga Rp 311.800. | Cetak tabel log perbandingan lengkap (sebelum vs sesudah + selisih tiap baris) agar mudah diaudit. |
| A3 | 4 baris event berharga `< 0,7×` katalog (semuanya masih `> hpp`) adalah potongan harga/diskon bazar yang sah sehingga tidak perlu diimputasi. | Jika ternyata salah input harga, omzet pada 4 transaksi tersebut sedikit lebih rendah dari harga normal. | Laporkan 4 baris tersebut dalam audit dan konfirmasi di Pertanyaan #2. |
| A4 | Karena tidak ada `order_number` pada data event, 1 pelanggan yang membeli 2 jenis roti berbeda pada saat bersamaan akan tercatat sebagai 2 `sales` terpisah (`1 sale = 1 sale_item` untuk kanal event). | Metrik *average basket size* / rata-rata item per transaksi pada kanal event akan selalu bernilai `1` jenis produk per `sale_id`. | Dokumentasikan perbedaan granularitas konsinyasi (harian per cabang) vs event (per baris transaksi) secara jelas di markdown notebook. |
| A5 | File di `data-science/datasets/raw/` sinkron dengan URL Google Drive lokal dan Google Drive Colab. | Jika salah satu sumber lebih baru, hasil rekonsiliasi dapat berbeda saat fallback aktif. | Sumber aktual (Drive vs `datasets/raw/`) dan angka rekonsiliasi dicetak setiap kali notebook dijalankan. |

---

## 11. Pertanyaan Terbuka

**Seluruh pertanyaan terbuka telah diputuskan dan disetujui — 0 pertanyaan tersisa:**

1. **Baris Exact-Duplicate pada `event_transaction` (`[KEPUTUSAN #2]`):** **Diputuskan — Opsi A** (pertahankan seluruh **387 baris** tanpa deduplikasi karena 1 baris = 1 transaksi pembeli bazar → `387` sales `id 227..613` & `387` sale_items).
2. **4 Baris Harga Rendah (`< 0,7×` Katalog, Masih `> HPP`):** **Diputuskan — Opsi A** (pertahankan apa adanya sebagai diskon bazar yang wajar; hanya imputasi 6 outlier atas `> 1,5×` katalog).

---

## 12. Struktur Notebook

Urutan cell di [01_dataset_processing.ipynb](../../pipelines/01_dataset_processing.ipynb) (setiap aksi didahului cell Markdown penjelasan dan diikuti *assessing*):

| # | Tipe | Judul / Ringkasan Isi Cell |
|---|---|---|
| 1 | Markdown | **Judul & Tujuan Pipeline** — Ringkasan 3 sumber -> 9 tabel output (konsinyasi agregasi harian + event tanpa agregasi) & panduan `IS_COLAB`. |
| 2 | Code | **Import Library** — `pandas`, `numpy`, `matplotlib.pyplot`, `seaborn`, `pathlib`. |
| 3 | Markdown | **Konfigurasi Environment, Path, & Parameter** — Penjelasan switch `IS_COLAB`, URL Drive, fallback `datasets/raw/`, `EVENT_PERIOD_MAX_GAP_DAYS`, `EVENT_LOCATION_MAP`, `OUTLIER_PRICE_RATIO`. |
| 4 | Code | **Konfigurasi Path & Parameter** — Seluruh konstanta & konfigurasi dalam satu cell. |
| 5 | Markdown | **Fungsi Bantu (Load & Assessing)** — Penjelasan `load_csv_with_fallback()` dan `assess_dataframe()`. |
| 6 | Code | **Definisi Fungsi Bantu** — Implementasi sederhana fungsi baca CSV fallback dan fungsi assessing standar. |
| 7 | Markdown | **Load & Inspeksi 3 Data Sumber** — Memuat `all_product.csv`, `clean_transmart_transaction.csv`, dan `clean_event_transaction.csv`. |
| 8 | Code | **Load 3 Data Sumber & Assessing Awal** — Memuat `df_product_raw` (66 × 7), `df_trx_raw` (1.916 × 15), `df_event_raw` (393 × 8) + assessing awal. |
| 9 | Markdown | **Pra-pemrosesan & Cleaning Transaksi Transmart** — Validasi tanggal/numerik dan deduplikasi 5 baris ganda `order_number = 107252022`. |
| 10 | Code | **Cleaning Transmart & Assessing Pasca-Cleaning** — Membentuk `df_trx_clean` (1.911 × 15), mencetak 5 baris terbuang, lalu assessing. |
| 11 | Markdown | **Pra-pemrosesan, Cleaning, & Imputasi Outlier Event** — Normalisasi `ICE_BSD -> ICE BSD`, validasi tanggal/numerik/katalog/`total_price`, hapus 6 baris `price <= 0`, imputasi median 6 baris outlier (`> 1,5×` katalog), dan audit duplikat. |
| 12 | Code | **Cleaning Event & Imputasi Outlier + Assessing** — Membentuk `df_event_clean` (387 baris + `_orig_row`), mencetak log 6 baris `price = 0` & tabel sebelum vs sesudah 6 outlier (delta −Rp 311.800), lalu assessing. |
| 13 | Markdown | **1. Pembentukan Tabel `product_categories`** — 11 kategori unik dari `all_product`, sort alfabetis, `id 1..11`. |
| 14 | Code | **Build `product_categories` & Assessing** — Membentuk `df_product_categories` (11 × 2) dan `category_lookup`. |
| 15 | Markdown | **2. Pembentukan Tabel `products`** — Pertahankan `id` `'P001'`–`'P066'`, lookup `product_category_id` (`Int64`, fallback `pd.NA`). |
| 16 | Code | **Build `products` & Assessing** — Membentuk `df_products` (66 × 7) + assessing. |
| 17 | Markdown | **3 & 4. Pembentukan Tabel `sales_channels` dan `consignment_partners`** — 2 kanal (`Mitra Bisnis` / `CONSIGNMENT`, `Event` / `EVENT`) & partner `Transmart`. |
| 18 | Code | **Build `sales_channels` & `consignment_partners` + Assessing** — Membentuk `df_sales_channels` (2 × 3) dan `df_consignment_partners` (1 × 2) + assessing. |
| 19 | Markdown | **5. Pembentukan Tabel `consignment_branches`** — 9 cabang urut `transmart_id`, slicing `branch_code`, `partner_id = 1`, `address = pd.NA`. |
| 20 | Code | **Build `consignment_branches` & Assessing** — Membentuk `df_consignment_branches` (9 × 6) dan `branch_lookup` + assessing. |
| 21 | Markdown | **6 & 7. Pembentukan Tabel `events` dan `event_periods`** — 8 event unik urut tanggal terawal dan 10 periode (gap > 7 hari) + mapping `location`. |
| 22 | Code | **Build `events` & `event_periods` + Assessing** — Membentuk `df_events` (8 × 3) dan `df_event_periods` (10 × 5) + assessing. |
| 23 | Markdown | **8. Pembentukan Tabel `sales` (Konsinyasi Agregasi + Event Tanpa Agregasi)** — Konsinyasi (`id 1..226`, tidak berubah) + Event (`id 227..613`, 1 baris = 1 sales, urut `(transaction_date, event_period_id, _orig_row)`). |
| 24 | Code | **Build `sales` Gabungan & Assessing** — Membentuk `df_sales_consignment`, `df_sales_event` (dan lookup `_orig_row -> sale_id`), lalu `df_sales` (613 × 6) + assessing. |
| 25 | Markdown | **9. Pembentukan Tabel `sale_items` (Konsinyasi + Event 1:1 Tanpa Agregasi)** — Konsinyasi (`1.894`) + Event (`387` via `_orig_row`, tanpa agregasi), lalu gabungkan urut `(sale_id, product_id)`. |
| 26 | Code | **Build `sale_items` Gabungan & Assessing** — Membentuk `df_sale_items` (2.281 × 7) + assessing & cek unik composite PK. |
| 27 | Markdown | **Validasi Integritas & Rekonsiliasi 9 Tabel** — Daftar 8 kategori validasi otomatis (termasuk rekonsiliasi delta imputasi −Rp 311.800). |
| 28 | Code | **Suite Validasi Output & Rekonsiliasi** — Assertion PK, 8 FK, null wajib, XOR `sales`, invariansi konsinyasi, rumus ketat `subtotal == quantity * unit_price`, `sum(subtotal) == total_amount`, dan rekonsiliasi penuh. |
| 29 | Markdown | **Visualisasi Sanity Check** — Perbandingan omzet bulanan per kanal, omzet per cabang konsinyasi, dan omzet per event. |
| 30 | Code | **Plot Sanity Check (`matplotlib`/`seaborn`)** — 3 grafik ringkas langsung dari tabel output. |
| 31 | Markdown | **Export 9 File CSV & Verifikasi Akhir** — Menyimpan 9 tabel ke `OUT_DIR` dan memverifikasi hasil baca ulang. |
| 32 | Code | **Export 9 CSV & Read-Back Check** — `to_csv(..., index=False)` untuk 9 tabel + tabel verifikasi jumlah baris & kolom. |
