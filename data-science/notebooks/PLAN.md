# PLAN — Pipeline Pemecahan Dataset Produk, Transmart, & Event (Finalisasi Plan — 9 Tabel Output)

## 1. Ringkasan

Membangun pipeline tabular di [dataset_process.ipynb](dataset_process.ipynb) menggunakan Python (`pandas`, `numpy`, `matplotlib`, `seaborn`) dengan satu switch `IS_COLAB` (Google Drive untuk Colab; URL Drive + fallback lokal `src/`). Pipeline memproses **3 tabel input** (`all_product.csv`: 66 × 7; `clean_transmart_transaction.csv`: 1.916 × 15; `clean_event_transaction.csv`: 393 × 8) menjadi **9 tabel output CSV** di `out/` (`product_categories`, `products`, `sales_channels`, `consignment_partners`, `consignment_branches`, `events`, `event_periods`, `sales`, `sale_items`) tanpa mengubah baris konsinyasi (`sales.id = 1..226`). Seluruh **keputusan desain event telah difinalisasi (`1A, 2A, 3A, 4B + imputasi median outlier, 5B, 6B`)**: split periode gap > 7 hari (10 periode), tanpa dedup baris berulang event, `subtotal = sum(qty * price)` & `unit_price = round(subtotal / quantity)` untuk event, hapus 6 baris `price = 0` (`393 -> 387` baris), imputasi 6 outlier harga event (`> 1,5x` katalog) dengan median non-outlier per produk di event (−Rp 311.800), `unit_hpp` event dari `event_transaction.hpp`, normalisasi `ICE_BSD -> ICE BSD`, serta lokasi `DETOS = Depok`, `ICE BSD = Tangerang`, lainnya `Jakarta`. Status: **selesai diimplementasikan & tervalidasi (35/35 PASS, 9/9 CSV diekspor)**.

---

## 2. Scope & Non-goals

**Scope (Dikerjakan):**
- Satu cell konfigurasi terpusat di awal notebook dengan switch tunggal `IS_COLAB` (Colab Drive vs lokal URL Drive dengan fallback otomatis ke `src/`).
- Inspeksi awal (*assessing*) dan pra-pemrosesan kedua dataset transaksi: validasi tanggal `YYYY-MM-DD`, validasi numerik positif & bulat, deduplikasi 5 baris ganda Transmart (`order_number = 107252022`), penghapusan 6 baris `price = 0` pada event, normalisasi `ICE_BSD -> ICE BSD`, pembersihan 6 outlier harga event (`> 1,5x` harga katalog) dengan imputasi median non-outlier per produk di event, serta audit kualitas data event (`total_price == qty * price`, konsistensi `product_id`/`product_clean`/`hpp`, dan grup multi-harga).
- Pembentukan **9 tabel output CSV** sesuai urutan dependensi FK: `product_categories -> products -> sales_channels -> consignment_partners -> consignment_branches -> events -> event_periods -> sales -> sale_items`.
- Menjaga hasil konsinyasi tetap identik (`sales.id` 1..226; 1.894 item konsinyasi) lalu menambahkan baris event (`sales.id` 227..243; 206 item event).
- *Assessing* otomatis (`shape`, `dtypes`, `null`, `duplicates`, sampel) setelah setiap aksi transformasi, suite validasi integritas & rekonsiliasi penuh, serta visualisasi *sanity check* ringkas (`matplotlib`/`seaborn`).

**Non-goals (Sengaja Tidak Dikerjakan):**
- Tidak membangun model forecasting/ML, dashboard interaktif, atau skrip migrasi langsung ke database SQL.
- Tidak memodifikasi file mentah di `src/` maupun mengarang nilai kolom kosong (`products.description`, `products.composition`, `consignment_branches.address`, `events.description`).
- Tidak mengubah kapitalisasi teks asli produk (`P051`) atau prefix `'Transmart '` hasil slicing murni `branch_code`.

---

## 3. Diagram Alur Pipeline

```mermaid
flowchart TD
    CFG["1. Konfigurasi Path (Switch IS_COLAB)"] --> LOAD["2. Load 3 CSV Sumber (Drive / Fallback src/)"]
    LOAD --> SRC1["all_product.csv (66 x 7)"]
    LOAD --> SRC2["clean_transmart_transaction.csv (1.916 x 15)"]
    LOAD --> SRC3["clean_event_transaction.csv (393 x 8)"]

    SRC1 --> ASS1["3a. Assessing Produk (66 baris)"]
    SRC2 --> ASS2["3b. Cleaning & Dedup Transmart (1.916 -> 1.911 baris)"]
    SRC3 --> ASS3["3c. Pra-pemrosesan Event (Hapus 6 baris price=0, ICE_BSD->ICE BSD, Imputasi 6 Outlier Harga -> 387 baris)"]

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

    ASS3 --> PREP_E["4h-2. Agregasi Harian Event (17 sales, 206 items)"]
    T7 --> PREP_E
    T2 --> PREP_E

    PREP_C --> T8["4i. sales (243 baris: id 1..226 konsinyasi + 227..243 event)"]
    PREP_E --> T8
    T3 --> T8

    PREP_C --> T9["4j. sale_items (2.100 baris: 1.894 konsinyasi + 206 event)"]
    PREP_E --> T9
    T8 --> T9

    T1 --> VAL["5. Validasi Integritas & Rekonsiliasi (9 Tabel)"]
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
[3a. Assess Produk]    [3b. Clean & Dedup -> 1911]    [3c. Clean Event -> 387 (-6 price=0, imputasi 6 outlier)]
   |                            |                              |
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
                      +---------------------------------------------------------------+-> [4h-2. Agregasi Event (17 sales, 206 items)]
                                                |                                                 |
                                                +-----------------------+-------------------------+
                                                                        v
                                               [4i. sales (243: id 1..226 konsinyasi + 227..243 event)]
                                                                        |
                                                                        v
                                               [4j. sale_items (2100: 1894 konsinyasi + 206 event)]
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
| `product_categories` | `category_name` | `all_product.category` | Nilai unik (`drop_duplicates`), sort alfabetis | 11 kategori (termasuk `salt bread`, kini terjual di event) |
| `products` | `id` | `all_product.id` | Salin kode string `'P001'`–`'P066'` | PK string dipertahankan |
| `products` | `product_category_id` | `all_product.category` -> `product_categories.id` | Lookup kategori; fallback `pd.NA` (`Int64`) | Aktual 0 null |
| `products` | `product_name` | `all_product.name` | Rename `name -> product_name` | Penulisan asli dipertahankan (termasuk `P051`) |
| `products` | `price` | `all_product.price` | Salin langsung (`int64`) | Harga katalog |
| `products` | `hpp` | `all_product.hpp` | Salin langsung (`int64`) | Cocok 100% dengan `transmart.hpp` & `event.hpp` |
| `products` | `description` | `all_product.description` | Salin langsung | 66/66 `NaN` di sumber; dipertahankan |
| `products` | `composition` | `all_product.composition` | Salin langsung | 42/66 `NaN` di sumber; dipertahankan |
| `sales_channels` | `id` | *(di-generate / hardcode)* | Baris 1: `1`; Baris 2: `2` (`int64`) | PK dirujuk `sales.channel_id` |
| `sales_channels` | `sales_channel_name` | *(di-generate / hardcode)* | Baris 1: `'Mitra Bisnis'`; Baris 2: `'Event'` | Sesuai spesifikasi |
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
| `events` | `event_name` | `event.event` | `.str.strip()`, normalisasi `'ICE_BSD' -> 'ICE BSD'` | 8 event unik — Final 6B |
| `events` | `description` | *(kosong — tidak ada di sumber)* | Isi `pd.NA` / `NaN` | Nullable sesuai skema |
| `event_periods` | `id` | *(di-generate)* | Increment `1..10`, urut `(starts_at, event_id)` | Split periode bila jeda > 7 hari (`SMESCO` 3 periode) — Final 1A |
| `event_periods` | `event_id` | `event.event` -> `events.id` | Lookup `event_name` ke `events.id` (`int64`) | FK wajib, 0 null |
| `event_periods` | `starts_at` | `event.transaction_date` | `min(transaction_date)` per periode (`YYYY-MM-DD`) | Format ISO |
| `event_periods` | `ends_at` | `event.transaction_date` | `max(transaction_date)` per periode (`YYYY-MM-DD`) | Format ISO |
| `event_periods` | `location` | *(mapping — tidak ada di sumber)* | `DETOS -> 'Depok'`, `ICE BSD -> 'Tangerang'`, lainnya `'Jakarta'` | Final 6B |
| `sales` | `id` | *(di-generate)* | Konsinyasi: `1..226` urut `(transaction_date, branch_id)`; Event: `227..243` urut `(transaction_date, event_period_id)` | Total 243 baris; baris `1..226` konsinyasi tidak berubah |
| `sales` | `channel_id` | *(di-generate / FK)* | Konsinyasi: `1`; Event: `2` (`int64`) | FK ke `sales_channels.id` |
| `sales` | `branch_id` | `transmart.branch_code` -> `consignment_branches.id` | Konsinyasi: lookup (`1..9`); Event: `pd.NA` (`Int64` nullable) | Saling eksklusif dengan `event_period_id` |
| `sales` | `event_period_id` | `(event.event, transaction_date)` -> `event_periods.id` | Konsinyasi: `pd.NA`; Event: lookup periode (`1..10`, `Int64` nullable) | Saling eksklusif dengan `branch_id` |
| `sales` | `transaction_date` | `transmart.transaction_date` / `event.transaction_date` | Validasi `YYYY-MM-DD`, bagian dari kunci grouping | Rentang gabungan `2026-01-13` s.d. `2026-10-29` |
| `sales` | `total_amount` | `qty * price` (Transmart & Event) | Konsinyasi: Rp 88.343.924 (226 baris); Event: Rp 10.209.825 (17 baris, pasca koreksi 6 outlier harga) | Total Rp 98.553.749 (`int64`) |
| `sale_items` | `sale_id` | Lookup ke `sales.id` | Konsinyasi via `(branch_id, date)`; Event via `(event_period_id, date)` (`int64`) | Composite PK + FK ke `sales.id` |
| `sale_items` | `product_id` | `transmart.product_id` / `event.product_id` | Kode string `'P001'`–`'P066'` | Composite PK + FK ke `products.id` |
| `sale_items` | `quantity` | `transmart.qty` / `event.qty` | `sum(qty)` per `(sale_id, product_id)` (`int64`) | Konsinyasi 5.917 + Event 534 = 6.451 unit — Final 2A & 4B |
| `sale_items` | `unit_price` | `transmart.price` / `event.price` | Konsinyasi: `first(price)` (assert 1 harga/grup); Event: `round(subtotal / quantity)` pasca imputasi median outlier (`int64`) | Rata-rata tertimbang bulat untuk event — Final 3A |
| `sale_items` | `unit_hpp` | `transmart.hpp` / `event.hpp` | `first(hpp)` (assert `nunique == 1` per grup + cross-check `products.hpp`) | `int64` — Final 5B |
| `sale_items` | `subtotal` | Derivasi | Konsinyasi: `quantity * unit_price`; Event: `sum(qty * price)` aktual pasca koreksi outlier | Konsinyasi Rp 88.343.924 + Event Rp 10.209.825 = Rp 98.553.749 — Final 3A |
| `sale_items` | `hpp_total` | `quantity * unit_hpp` | Derivasi `quantity * unit_hpp` (`int64`) | Konsinyasi Rp 38.054.700 + Event Rp 3.552.000 = Rp 41.606.700 — Final 4B |

*Kolom sumber yang tidak masuk ke skema output: Transmart (`order_number`, `supplier_invoice_number`, `invoice_date`, `document_name`, `transmart_id`, `consignment`, `category`, `product_name`); Event (`product_clean` hanya untuk validasi nama produk; `total_price` hanya untuk validasi `qty * price`).*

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
   - `events.id`: `1..8`, urut `(min(transaction_date), event_name)`:
     `1: SMESCO`, `2: BRILIAN`, `3: DETOS`, `4: MENARA MERDEKA`, `5: KEMENHUT`, `6: ICE BSD`, `7: WALKOT`, `8: BMS`.
   - `event_periods.id`: `1..10`, split jeda > 7 hari, urut `(starts_at, event_id)`:
     `1: SMESCO (2026-08-31)`, `2: SMESCO (2026-09-14)`, `3: BRILIAN (2026-09-21..23)`, `4: DETOS (2026-10-02..03)`, `5: MENARA MERDEKA (2026-10-06..07)`, `6: KEMENHUT (2026-10-15)`, `7: ICE BSD (2026-10-16)`, `8: WALKOT (2026-10-21..23)`, `9: BMS (2026-10-26..29)`, `10: SMESCO (2026-10-28)`.
   - `sales.id`:
     - Konsinyasi: `1..226`, urut `(transaction_date, branch_id)` — **tidak berubah**.
     - Event: melanjutkan `227..243` (17 baris), urut `(transaction_date, event_period_id)`.
   - `sale_items`: composite PK `(sale_id, product_id)` tanpa kolom `id` tambahan, urut `(sale_id, product_id)` (total `2.100` baris: `1.894` konsinyasi + `206` event).

3. **Jaminan Integritas FK & Lookup:**
   - Setiap lookup (`category -> product_category_id`, `branch_code -> branch_id`, `event_name -> event_id`, `(event_id, transaction_date) -> event_period_id`, `(branch_id/event_period_id, transaction_date) -> sale_id`) langsung diikuti assertion 0 null (kecuali kolom nullable yang diizinkan).
   - Lookup `event_period_id` mencocokkan `event_id` dan rentang `starts_at <= transaction_date <= ends_at`, serta di-assert setiap baris event cocok dengan **tepat 1 periode** (0 mismatch, 0 overlap).
   - Kolom `sales.branch_id` dan `sales.event_period_id` bertipe `Int64` nullable dengan aturan XOR: `channel_id == 1` wajib `branch_id` non-null & `event_period_id` null; `channel_id == 2` sebaliknya.

---

## 7. Pengecekan Kualitas Data Sumber

Hasil inspeksi aktual terhadap `src/all_product.csv` (66 × 7), `src/clean_transmart_transaction.csv` (1.916 × 15), dan `src/clean_event_transaction.csv` (393 × 8):

| Dimensi Kualitas | Temuan Aktual pada Data Sumber | Penanganan Final |
|---|---|---|
| **Null / Missing Values** | - `all_product`: `description` 66/66 null, `composition` 42/66 null.<br>- `transmart`: `document_name` 40/1.916 null; kolom `address` tidak ada.<br>- `event`: **0 null** di 8 kolom; kolom `description` & `location` tidak ada. | Pertahankan null pada `products.description` & `composition`; isi `pd.NA` pada `consignment_branches.address` & `events.description`; petakan `event_periods.location` (`DETOS -> Depok`, `ICE BSD -> Tangerang`, lainnya `Jakarta`). |
| **Duplikat & Baris Berulang** | - `all_product`: 0 duplikat.<br>- `transmart`: 5 duplikat `(order_number, product_id)` di `107252022` + 17 item overlap antar-invoice di 4 pasang `(branch, date)`.<br>- `event`: 185 baris kelebihan pada `(event, transaction_date, product_id)` (113 exact-duplicate); setelah hapus `price = 0`: 387 baris -> 206 grup unik. | - Transmart: hapus 5 baris non-PDF (`1.916 -> 1.911`), gabungkan 17 overlap (`1.911 -> 1.894`).<br>- Event: tidak dihapus otomatis (transaksi per pembeli) — agregasikan per `(event_period_id, transaction_date, product_id)` (`387 -> 206` item) — Final 2A. |
| **Format Tanggal & Multi-Periode** | - `transmart`: `2026-01-13` s.d. `2026-10-20` (89 tanggal), 0 invalid.<br>- `event`: `2026-08-31` s.d. `2026-10-29` (17 tanggal), 0 invalid.<br>- `SMESCO` terpaut +14 & +44 hari; `BMS` +3 hari; 6 event lainnya 1 hari atau berurutan (+1 hari). | Validasi `pd.to_datetime(..., format='%Y-%m-%d', errors='raise')`. Pecah `event_periods` bila jeda > 7 hari -> 10 periode (`SMESCO` 3 periode, `BMS` 1 periode) — Final 1A. |
| **Nilai Nol / Positif / Outlier Harga** | - `transmart` & `all_product`: 0 nilai ≤ 0, 0 pecahan desimal.<br>- `event`: 0 pecahan desimal, 0 selisih `total_price == qty * price`, namun ada **6 baris `price = 0`** di `BRILIAN` (6 unit, HPP Rp 41.700) dan **6 outlier harga** (`> 1,5×` katalog: `P022` Rp 40.300, `P001` Rp 35.000, `P009` Rp 85.000, `P008` Rp 40.000, `P003` Rp 40.000, `P002` Rp 166.000). | 1) Hapus 6 baris `price = 0` (`393 -> 387` baris) agar syarat `price > 0` terpenuhi — Final 4B.<br>2) Imputasi 6 baris outlier harga (`> 1,5×` katalog) dengan **median harga non-outlier produk yang sama di data event** (fallback ke harga katalog), hitung ulang `total_price = qty * price` (koreksi omzet −Rp 311.800; baris, qty, & HPP tetap utuh), dan tampilkan tabel log audit sebelum vs sesudah. |
| **Variasi Harga dalam 1 Grup Harian** | - `transmart`: 0 grup multi-harga (`max nunique = 1`).<br>- `event`: **33 dari 206 grup** (pasca filter `price > 0`) memiliki 2–4 harga berbeda di hari & event sama. | Hitung `subtotal = sum(qty * price)` aktual dan `unit_price = round(subtotal / quantity)` (`int64`) agar `sum(subtotal) == total_amount` 0 selisih — Final 3A. |
| **Inkonsistensi Penulisan & Cross-Table** | - Whitespace: 0 di ketiga file.<br>- `event` vs `all_product`: 26/26 `product_id` valid, 0 mismatch `product_clean`, 0 mismatch `hpp`.<br>- `ICE_BSD` memakai underscore sementara `MENARA MERDEKA` memakai spasi. | Normalisasi `'ICE_BSD' -> 'ICE BSD'` (Final 6B); ambil `unit_hpp` event dari `event.hpp` + cross-check `products.hpp` (Final 5B). |

---

## 8. Langkah Implementasi

- [x] **Langkah 1 — Setup & Konfigurasi:** Import library (`pandas`, `numpy`, `matplotlib`, `seaborn`, `pathlib`) dan satu cell konfigurasi `IS_COLAB` untuk 3 file sumber, URL Drive + fallback `src/`, `OUT_DIR`, `EVENT_PERIOD_MAX_GAP_DAYS = 7`, dan `EVENT_LOCATION_MAP`. *Hasil terperiksa:* ketiga path aktif dan direktori output tercetak jelas.
- [x] **Langkah 2 — Fungsi Bantu Load & Assessing:** Siapkan `load_csv_with_fallback()` dan `assess_dataframe(df, name)` (`shape`, `dtypes`, `null`, `duplicates`, sampel 3 baris). *Hasil terperiksa:* kedua fungsi siap digunakan di seluruh notebook.
- [x] **Langkah 3 — Load & Assessing 3 Data Sumber:** Muat `df_product_raw` (66 × 7), `df_trx_raw` (1.916 × 15), dan `df_event_raw` (393 × 8), lalu jalankan `assess_dataframe`. *Hasil terperiksa:* ketiga DataFrame termuat utuh dengan shape & kolom sesuai skema input.
- [x] **Langkah 4 — Pra-pemrosesan & Cleaning Transmart:** Validasi `transaction_date` (`YYYY-MM-DD`), cek `qty`/`price`/`hpp` bulat & positif, deduplikasi 5 baris ganda `order_number = 107252022`, lalu *assess*. *Hasil terperiksa:* `df_trx_clean` (1.911 × 15), 0 duplikat `(order_number, product_id)`, 5 baris terbuang tercetak.
- [x] **Langkah 5 — Pra-pemrosesan & Cleaning Event:** Normalisasi `ICE_BSD -> ICE BSD`, validasi tanggal/numerik, hapus 6 baris `price = 0` (`393 -> 387` baris), cek `product_id`/`product_clean`/`hpp`/`total_price`, cetak log audit (6 baris `price = 0`, 6 outlier harga, baris berulang, grup multi-harga), lalu *assess*. *Hasil terperiksa:* `df_event_clean` (387 × 8) dengan semua `qty`, `price`, `hpp` bulat & positif.
- [x] **Langkah 5b — Pembersihan Outlier Harga Event (`> 1,5x` Katalog):** Imputasi 6 baris outlier harga pada `df_event_clean` menggunakan median harga non-outlier per produk di data event (fallback ke harga katalog), hitung ulang `total_price = qty * price`, cetak tabel perbandingan sebelum vs sesudah (−Rp 311.800), assert 0 outlier tersisa, lalu *assess*. *Hasil terperiksa:* `df_event_clean` tetap 387 × 8 (534 unit, HPP Rp 3.552.000), 0 outlier harga tersisa, omzet event terkoreksi menjadi Rp 10.209.825.
- [x] **Langkah 6 — Bangun Tabel `product_categories` (Tabel 1):** Ambil 11 kategori unik dari `df_product_raw`, sort alfabetis, beri `id` `1..11`, lalu *assess*. *Hasil terperiksa:* `df_product_categories` (11 × 2), PK unik, 0 null.
- [x] **Langkah 7 — Bangun Tabel `products` (Tabel 2):** Pertahankan `id` `'P001'`–`'P066'`, lookup `product_category_id` (`Int64`, fallback `pd.NA`), rename `name -> product_name`, lalu *assess*. *Hasil terperiksa:* `df_products` (66 × 7), 0 null pada `product_category_id`.
- [x] **Langkah 8 — Bangun Tabel `sales_channels` & `consignment_partners` (Tabel 3 & 4):** Buat `df_sales_channels` 2 baris (`1: Mitra Bisnis / CONSIGNMENT`, `2: Event / EVENT`) dan `df_consignment_partners` 1 baris (`1: Transmart`), lalu *assess*. *Hasil terperiksa:* kedua master tabel valid dengan PK unik.
- [x] **Langkah 9 — Bangun Tabel `consignment_branches` (Tabel 5):** Deduplikasi 9 cabang urut `transmart_id`, ekstrak `consignment_branch_name`, isi `partner_id = 1` dan `address = pd.NA`, lalu *assess*. *Hasil terperiksa:* `df_consignment_branches` (9 × 6), 9 kode & nama unik.
- [x] **Langkah 10 — Bangun Tabel `events` & `event_periods` (Tabel 6 & 7):** Ekstrak 8 event unik urut `(min_date, event_name)` untuk `df_events` (`id 1..8`, `description = pd.NA`); pecah periode dengan gap > 7 hari untuk `df_event_periods` (`id 1..10`, urut `starts_at`, mapping `location`), lalu *assess*. *Hasil terperiksa:* `df_events` (8 × 3) dan `df_event_periods` (10 × 5), 0 overlap periode per event.
- [x] **Langkah 11 — Bangun Tabel `sales` Gabungan (Tabel 8):** Bentuk `df_sales_consignment` (`id 1..226`, `channel_id = 1`, `branch_id`, `event_period_id = pd.NA`) dan `df_sales_event` (`id 227..243`, `channel_id = 2`, `branch_id = pd.NA`, `event_period_id`), gabungkan menjadi `df_sales` (243 × 6), lalu *assess*. *Hasil terperiksa:* `df_sales` (243 × 6), baris 1..226 konsinyasi tidak berubah, total omzet Rp 98.553.749.
- [x] **Langkah 12 — Bangun Tabel `sale_items` Gabungan (Tabel 9):** Bentuk `df_sale_items_consignment` (1.894 × 7) dan `df_sale_items_event` (206 × 7 dengan `subtotal = sum(qty * price)`, `unit_price = round(subtotal / quantity)`, `unit_hpp = first(hpp)`), gabungkan & urut `(sale_id, product_id)`, lalu *assess*. *Hasil terperiksa:* `df_sale_items` (2.100 × 7), composite PK `(sale_id, product_id)` unik 100%.
- [x] **Langkah 13 — Validasi Menyeluruh, Rekonsiliasi & Sanity Plot:** Jalankan suite assertion 35 cek (termasuk 0 outlier harga event) + visualisasi ringkas perbandingan omzet konsinyasi vs event (`matplotlib`/`seaborn`). *Hasil terperiksa:* seluruh 35/35 cek berstatus `PASS`.
- [x] **Langkah 14 — Export 9 CSV & Verifikasi Read-Back:** Simpan 9 DataFrame ke `OUT_DIR` (`index=False`), baca ulang tiap CSV untuk memastikan skema & jumlah baris identik. *Hasil terperiksa:* 9/9 file CSV valid tersimpan di `out/`.

---

## 9. Rencana Validasi Output

| # | Kategori Cek | Implementasi Pengecekan | Kriteria Lulus |
|---|---|---|---|
| 1 | **Unik PK & Kunci Alami** | `.is_unique` pada `id` di 8 tabel; unik `(branch_id, transaction_date)` pada `sales` konsinyasi; unik `(event_period_id, transaction_date)` pada `sales` event; unik composite `(sale_id, product_id)` pada `sale_items`; tidak ada overlap `(starts_at, ends_at)` pada `event_id` sama. | 0 duplikat & 0 overlap di seluruh 9 tabel. |
| 2 | **Integritas FK (Tidak Yatim)** | Cek `.isin()` ke PK tabel induk pada seluruh 8 relasi FK: `products.product_category_id -> product_categories.id`, `consignment_branches.partner_id -> consignment_partners.id`, `event_periods.event_id -> events.id`, `sales.channel_id -> sales_channels.id`, `sales.branch_id -> consignment_branches.id` (non-null), `sales.event_period_id -> event_periods.id` (non-null), `sale_items.sale_id -> sales.id`, `sale_items.product_id -> products.id`. | 0 FK yatim pada seluruh 8 relasi. |
| 3 | **Null pada Kolom Wajib & Aturan XOR `sales`** | Cek `.isna().sum()` pada seluruh kolom wajib (di luar `products.description`, `products.composition`, `consignment_branches.address`, `events.description`, `sales.branch_id`, `sales.event_period_id`). Cek aturan XOR: `channel_id == 1` wajib `branch_id` non-null & `event_period_id` null; `channel_id == 2` sebaliknya. | 0 null wajib & 0 pelanggaran XOR pada 243 baris `sales`. |
| 4 | **Invariansi Konsinyasi (Regresi)** | Pastikan 226 baris pertama `sales` (`id 1..226`, `channel_id == 1`) memiliki `total_amount = Rp 88.343.924`, dan 1.894 baris konsinyasi di `sale_items` memiliki `sum(quantity) = 5.917`, `sum(subtotal) = Rp 88.343.924`, `sum(hpp_total) = Rp 38.054.700`. | Cocok 100% (selisih = `0`) terhadap baseline 7-tabel sebelumnya. |
| 5 | **Aritmetika, Outlier & Rentang Nilai Item** | Cek `0` baris outlier harga event (`price > 1,5x` katalog); cek `quantity > 0`, `unit_price > 0`, `unit_hpp > 0`, `hpp_total == quantity * unit_hpp` di seluruh 2.100 item; cek ketat `subtotal == quantity * unit_price` pada 1.894 item konsinyasi; cek `subtotal == sum(qty * price)` bersih & `unit_price == round(subtotal / quantity)` pada 206 item event. | 0 outlier tersisa & 0 pelanggaran rumus/rentang nilai. |
| 6 | **Konsistensi `sum(subtotal)` = `total_amount`** | Group `sale_items` per `sale_id`, hitung `sum(subtotal)`, lalu bandingkan terhadap `sales.total_amount` untuk seluruh 243 `sale_id` (226 konsinyasi + 17 event). | Selisih = `0` pada 243/243 `sale_id`. |
| 7 | **Rekonsiliasi Sumber vs Output** | Verifikasi: (a) `all_product` (66) == `products` (66); (b) Transmart `1.916 - 5 - 17 = 1.894` item & 226 sales; (c) Event `393 - 6 (price=0) = 387` baris bersih (dengan 6 outlier diimputasi −Rp 311.800) -> `17` sales & `206` item; (d) total `qty` gabungan (`5.917 + 534 = 6.451`), total omzet (`88.343.924 + 10.209.825 = Rp 98.553.749`), total HPP (`38.054.700 + 3.552.000 = Rp 41.606.700`). | Seluruh angka sumber vs output cocok 100% (selisih = `0`). |
| 8 | **Verifikasi File Output (Read-Back)** | Baca ulang seluruh **9 CSV** dari `OUT_DIR` dan cocokkan daftar kolom serta jumlah baris terhadap DataFrame di memori. | 9/9 file terbaca bersih & identik. |

---

## 10. Asumsi & Risiko

| # | Asumsi Eksplisit | Dampak Jika Salah | Mitigasi |
|---|---|---|---|
| A1 | Baris berulang pada `clean_event_transaction.csv` adalah transaksi per pembeli/struk bazar sehingga seluruh 387 baris `price > 0` valid untuk diagregasi. | Jika sebagian exact-duplicate adalah duplikasi sistem POS, omzet & qty event tercatat lebih tinggi. | Ringkasan baris berulang dicetak pada log audit pra-pemrosesan. |
| A2 | Jeda > 7 hari menandakan periode bazar berbeda (`SMESCO` 3 periode; `BMS` +3 hari tetap 1 periode). | Jika `BMS` ternyata 2 event terpisah, durasi periode `BMS` tercatat 4 hari. | Parameter `EVENT_PERIOD_MAX_GAP_DAYS = 7` diletakkan di cell konfigurasi agar mudah disesuaikan. |
| A3 | Pada 33 grup event multi-harga, `subtotal` menyimpan total aktual `sum(qty * price)` sedangkan `unit_price` menyimpan rata-rata tertimbang bulat (`int64`). | Query downstream yang menghitung `quantity * unit_price` pada 15 grup pecahan akan mendapati selisih pembulatan kecil dibanding `subtotal`. | Gunakan kolom `subtotal` sebagai sumber kebenaran omzet dan dokumentasikan pada markdown notebook. |
| A4 | 6 baris `price = 0` di `BRILIAN` dihapus agar seluruh item terjual berharga positif; 6 baris outlier harga (`> 1,5x` katalog, termasuk `P002 = 166.000`) dianggap typo/anomali pencatatan sehingga diimputasi dengan harga median non-outlier produk yang sama di data event (koreksi −Rp 311.800). | HPP 6 item gratis (Rp 41.700) tidak masuk ke `sale_items`; jika salah satu dari 6 outlier harga ternyata adalah transaksi bundling dengan `qty` tercatat 1, omzet event menjadi sedikit lebih konservatif. | Kedua kelompok baris (`price = 0` yang dihapus dan 6 baris outlier sebelum vs sesudah imputasi) dicetak lengkap pada log audit notebook. |
| A5 | Lokasi event non-`DETOS` dan non-`ICE BSD` diasumsikan berada di `Jakarta`. | Jika ada venue seperti `WALKOT` atau `BMS` di luar DKI, klasifikasi kota bisa kurang presisi. | Mapping `EVENT_LOCATION_MAP` dipusatkan di cell konfigurasi agar mudah diperbarui. |
| A6 | File di `data-science/notebooks/src/` sinkron dengan URL Google Drive lokal dan Google Drive Colab. | Jika salah satu sumber lebih baru, hasil rekonsiliasi dapat berbeda saat fallback aktif. | Sumber aktual (Drive vs `src/`) dan total nominal dicetak setiap kali notebook dijalankan. |

---

## 11. Pertanyaan Terbuka

**Seluruh 6 pertanyaan terbuka telah diputuskan dan disetujui — 0 pertanyaan tersisa:**

1. **Pemecahan Multi-Periode `event_periods` (`[KEPUTUSAN #1]`):** **Diputuskan — Opsi A** (split periode bila jeda > 7 hari → **10 `event_periods`**: `SMESCO` 3 periode, `BMS` tetap 1 periode).
2. **Baris Berulang `(event, transaction_date, product_id)` (`[KEPUTUSAN #2]`):** **Diputuskan — Opsi A** (pertahankan semua baris tanpa dedup, agregasi `sum(qty)` per `(event_period_id, transaction_date, product_id)`).
3. **Konflik 35 (33 pasca filter) Grup Multi-Harga Event:** **Diputuskan — Opsi A** (`subtotal = sum(qty * price)` aktual agar cocok 100% dengan `sales.total_amount`, dan `unit_price = round(subtotal / quantity)` bertipe `int64`).
4. **Penanganan 6 Baris `price = 0` & 6 Outlier Harga Event:** **Diputuskan — Opsi B + Imputasi Median Outlier** (hapus 6 baris `price = 0` → `387` baris / `206` item event, HPP event Rp 3.552.000; imputasi 6 baris outlier harga `> 1,5x` katalog dengan harga median non-outlier produk yang sama di dataset event, fallback ke harga katalog → koreksi omzet event −Rp 311.800 menjadi Rp 10.209.825).
5. **Sumber `unit_hpp` Event & Cek `total_price == qty * price` (`[KEPUTUSAN #4]`):** **Diputuskan — Opsi B** (ambil `unit_hpp` langsung dari `event_transaction.hpp` dengan cross-check 0 mismatch terhadap `products.hpp` + tetap cek defensif `total_price == qty * price`).
6. **Kolom `event_periods.location` & Penulisan `event_name`:** **Diputuskan — Opsi B** (ganti `ICE_BSD -> ICE BSD`; `location`: `DETOS -> Depok`, `ICE BSD -> Tangerang`, event lainnya `Jakarta`).

---

## 12. Struktur Notebook

Urutan cell di [dataset_process.ipynb](dataset_process.ipynb) (setiap aksi didahului cell Markdown penjelasan dan diikuti *assessing*):

| # | Tipe | Judul / Ringkasan Isi Cell |
|---|---|---|
| 1 | Markdown | **Judul & Tujuan Pipeline** — Ringkasan 3 sumber -> 9 tabel output dan panduan switch `IS_COLAB`. |
| 2 | Code | **Import Library** — `pandas`, `numpy`, `matplotlib.pyplot`, `seaborn`, `pathlib`. |
| 3 | Markdown | **Konfigurasi Environment & Path** — Penjelasan satu switch `IS_COLAB`, URL Drive, fallback lokal `src/`, dan parameter pipeline. |
| 4 | Code | **Konfigurasi Path & Parameter** — Switch `IS_COLAB`, path 3 file sumber (Colab/lokal), `OUT_DIR`, `EVENT_PERIOD_MAX_GAP_DAYS`, `EVENT_LOCATION_MAP`. |
| 5 | Markdown | **Fungsi Bantu (Load & Assessing)** — Penjelasan `load_csv_with_fallback()` dan `assess_dataframe()`. |
| 6 | Code | **Definisi Fungsi Bantu** — Implementasi sederhana fungsi baca CSV fallback dan fungsi assessing standar. |
| 7 | Markdown | **Load & Inspeksi 3 Data Sumber** — Memuat `all_product.csv`, `clean_transmart_transaction.csv`, dan `clean_event_transaction.csv`. |
| 8 | Code | **Load 3 Data Sumber & Assessing Awal** — Memuat `df_product_raw` (66 × 7), `df_trx_raw` (1.916 × 15), `df_event_raw` (393 × 8) + assessing awal. |
| 9 | Markdown | **Pra-pemrosesan & Cleaning Transaksi Transmart** — Validasi tanggal/numerik dan deduplikasi 5 baris ganda `order_number = 107252022`. |
| 10 | Code | **Cleaning Transmart & Assessing Pasca-Cleaning** — Membentuk `df_trx_clean` (1.911 × 15), mencetak 5 baris terbuang, lalu assessing. |
| 11 | Markdown | **Pra-pemrosesan & Cleaning Transaksi Event** — Normalisasi `ICE_BSD -> ICE BSD`, hapus 6 baris `price = 0`, validasi tanggal/numerik/`product_id`/`product_clean`/`hpp`/`total_price`, serta audit outlier & multi-harga. |
| 12 | Code | **Cleaning Event & Assessing Pasca-Cleaning** — Membentuk `df_event_clean` (387 × 8), mencetak laporan audit kualitas event, lalu assessing. |
| 13 | Markdown | **5b. Pembersihan Outlier Harga Event (`> 1,5x` Harga Katalog)** — Penjelasan imputasi 6 baris outlier menggunakan median harga non-outlier per produk di data event (fallback ke harga katalog). |
| 14 | Code | **Pembersihan Outlier Harga Event & Assessing** — Mengoreksi 6 baris outlier harga (−Rp 311.800), menghitung ulang `total_price`, mencetak tabel audit sebelum vs sesudah, assert 0 outlier tersisa, lalu assessing. |
| 15 | Markdown | **1. Pembentukan Tabel `product_categories`** — Mengambil 11 kategori unik dari `all_product` dan membuat `id` `1..11`. |
| 16 | Code | **Build `product_categories` & Assessing** — Membentuk `df_product_categories` (11 × 2) dan `category_lookup`. |
| 17 | Markdown | **2. Pembentukan Tabel `products`** — Mempertahankan `id` `'P001'`–`'P066'`, lookup `product_category_id` (`Int64`, fallback `pd.NA`), dan rename kolom. |
| 18 | Code | **Build `products` & Assessing** — Membentuk `df_products` (66 × 7) + assessing. |
| 19 | Markdown | **3 & 4. Pembentukan Tabel `sales_channels` dan `consignment_partners`** — Master 2 kanal (`Mitra Bisnis` / `CONSIGNMENT` dan `Event` / `EVENT`) & partner `Transmart`. |
| 20 | Code | **Build `sales_channels` & `consignment_partners` + Assessing** — Membentuk `df_sales_channels` (2 × 3) dan `df_consignment_partners` (1 × 2) + assessing. |
| 21 | Markdown | **5. Pembentukan Tabel `consignment_branches`** — Deduplikasi 9 cabang urut `transmart_id`, slicing `branch_code`, `partner_id = 1`, `address = pd.NA`. |
| 22 | Code | **Build `consignment_branches` & Assessing** — Membentuk `df_consignment_branches` (9 × 6) dan `branch_lookup` + assessing. |
| 23 | Markdown | **6 & 7. Pembentukan Tabel `events` dan `event_periods`** — Ekstrak 8 event unik urut tanggal terawal dan pecah periode event (gap > 7 hari) beserta mapping `location`. |
| 24 | Code | **Build `events` & `event_periods` + Assessing** — Membentuk `df_events` (8 × 3) dan `df_event_periods` (10 × 5) + cek 0 overlap. |
| 25 | Markdown | **8. Pembentukan Tabel `sales` (Konsinyasi + Event)** — Agregasi harian konsinyasi (`id 1..226`, tidak berubah) lalu tambah agregasi harian event (`id 227..243`). |
| 26 | Code | **Build `sales` Gabungan & Assessing** — Membentuk `df_sales_consignment`, `df_sales_event`, lalu `df_sales` (243 × 6) + assessing. |
| 27 | Markdown | **9. Pembentukan Tabel `sale_items` (Konsinyasi + Event)** — Agregasi item konsinyasi (1.894) dan item event (206), lookup `sale_id`, lalu gabungkan urut `(sale_id, product_id)`. |
| 28 | Code | **Build `sale_items` Gabungan & Assessing** — Membentuk `df_sale_items` (2.100 × 7) + assessing & cek unik composite PK. |
| 29 | Markdown | **Validasi Integritas & Rekonsiliasi 9 Tabel** — Daftar validasi otomatis sebelum export (35 pengecekan). |
| 30 | Code | **Suite Validasi Output & Rekonsiliasi** — Assertion PK, 8 FK, null wajib, aturan XOR `sales`, invariansi konsinyasi, 0 outlier harga event, `sum(subtotal) == total_amount`, dan rekonsiliasi penuh. |
| 31 | Markdown | **Visualisasi Sanity Check** — Perbandingan tren omzet bulanan per kanal & omzet per cabang / per event. |
| 32 | Code | **Plot Sanity Check (`matplotlib`/`seaborn`)** — 3 grafik ringkas (`matplotlib`/`seaborn`) langsung dari tabel output. |
| 33 | Markdown | **Export 9 File CSV & Verifikasi Akhir** — Menyimpan seluruh 9 tabel ke `OUT_DIR` dan memverifikasi hasil baca ulang. |
| 34 | Code | **Export 9 CSV & Read-Back Check** — `to_csv(..., index=False)` untuk 9 tabel + tabel verifikasi jumlah baris & kolom. |
