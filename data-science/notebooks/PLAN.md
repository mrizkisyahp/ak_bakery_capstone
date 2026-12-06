# PLAN — Pipeline Pemecahan Dataset Transmart & Produk (Finalisasi Plan)

## 1. Ringkasan

Membangun pipeline tabular di [dataset_process.ipynb](dataset_process.ipynb) menggunakan Python (`pandas`, `numpy`, `matplotlib`, `seaborn`) dengan satu switch `IS_COLAB` (Google Drive untuk Colab; URL Drive + fallback `src/` untuk lokal). Pipeline membaca **2 tabel input** (`all_product.csv`: 66 × 7; `clean_transmart_transaction.csv`: 1.916 × 15) dan memecahnya menjadi **7 tabel output** di `out/` (`product_categories`, `products`, `sales_channels`, `consignment_partners`, `consignment_branches`, `sales`, `sale_items`). Seluruh 7 keputusan desain telah difinalisasi: 7 file CSV, 11 kategori dari `all_product`, `address = NaN`, dedup 5 baris ganda `order_number = 107252022`, `sales` per `(branch_id, transaction_date)` (226 baris) dengan FK `channel_id = 1`, `sale_items` teragregasi (1.894 baris) memakai harga transaksi aktual, serta `products.id` tetap string `P001`–`P066`. Status: **selesai diimplementasikan & tervalidasi (29/29 PASS, 7/7 CSV diekspor)** .

---

## 2. Scope & Non-goals

**Scope (Dikerjakan):**
- Satu cell konfigurasi terpusat di awal notebook dengan switch `IS_COLAB` (Colab Drive vs lokal URL Drive dengan fallback otomatis ke `src/`).
- Inspeksi awal (*assessing*) dan pembersihan transaksi (validasi tanggal `YYYY-MM-DD`, validasi numerik bulat non-negatif, deduplikasi 5 baris ganda pada `order_number = 107252022`).
- Pembentukan **7 tabel output CSV** sesuai urutan dependensi PK/FK, termasuk agregasi `sales` per `(branch_id, transaction_date)` dan penggabungan item tumpang tindih pada `sale_items`.
- *Assessing* otomatis (`shape`, `dtypes`, `null`, `duplicates`, sampel) setelah setiap aksi transformasi untuk memastikan tidak ada perubahan data di luar aksi.
- Validasi integritas menyeluruh (PK, FK, null wajib, konsistensi `sum(subtotal) == total_amount`, rekonsiliasi jumlah baris/qty/omzet/HPP sumber vs output) serta visualisasi sanity check ringkas (`matplotlib`/`seaborn`).

**Non-goals (Sengaja Tidak Dikerjakan):**
- Tidak membuat file CSV untuk `events` dan `event_periods` (di luar 7 tabel output yang disetujui; tidak ada data sumber event).
- Tidak membangun model forecasting/ML, dashboard, atau migrasi langsung ke PostgreSQL.
- Tidak memodifikasi file mentah di `src/` maupun mengarang nilai `description`, `composition`, atau `address` yang tidak tersedia di sumber.
- Tidak mengubah kapitalisasi katalog asli (`P051`) atau menghapus prefix `'Transmart '` hasil slicing murni `branch_code`.

---

## 3. Diagram Alur Pipeline

```mermaid
flowchart TD
    CFG["1. Konfigurasi Path (Switch IS_COLAB)"] --> LOAD["2. Load Data Sumber (Drive / Fallback src/)"]
    LOAD --> SRC1["all_product.csv (66 x 7)"]
    LOAD --> SRC2["clean_transmart_transaction.csv (1.916 x 15)"]

    SRC1 --> ASS1["3a. Assessing Produk (66 baris)"]
    SRC2 --> ASS2["3b. Assessing & Cleaning Transaksi (Dedup 5 baris ganda -> 1.911 baris)"]

    ASS1 --> T1["4a. product_categories (11 baris, PK: id 1..11)"]
    T1 --> T2["4b. products (66 baris, PK: P001..P066, FK: product_category_id)"]
    ASS1 --> T2

    CFG --> T3["4c. sales_channels (1 baris, id=1, Mitra Bisnis, CONSIGNMENT)"]
    CFG --> T4["4d. consignment_partners (1 baris, id=1, Transmart)"]

    T4 --> T5["4e. consignment_branches (9 baris, FK: partner_id=1, address=NaN)"]
    ASS2 --> T5

    ASS2 --> PREP["4f. Lookup branch_id & Agregasi Item per (branch_id, transaction_date, product_id) -> 1.894 baris"]
    T5 --> PREP
    T2 --> PREP

    PREP --> T6["4g. sales (226 baris, per branch_id & transaction_date, FK: channel_id=1, branch_id)"]
    T3 --> T6

    PREP --> T7["4h. sale_items (1.894 baris, PK/FK: sale_id, product_id)"]
    T6 --> T7

    T1 --> VAL["5. Validasi Output (PK, FK, Null, Subtotal, Rekonsiliasi)"]
    T2 --> VAL
    T3 --> VAL
    T4 --> VAL
    T5 --> VAL
    T6 --> VAL
    T7 --> VAL

    VAL --> EXP["6. Export 7 File CSV ke OUT_DIR (out/)"]
```

### Versi ASCII (Untuk Jupyter / Google Colab)

```text
[1. Config IS_COLAB]
        |
        v
[2. Load CSV: Drive / Fallback src/]
   +-----------------------------------+
   |                                   |
   v                                   v
[all_product.csv (66x7)]     [clean_transmart_transaction.csv (1916x15)]
   |                                   |
   v                                   v
[3a. Assess Produk (66)]     [3b. Assess & Clean Trx (Dedup -> 1911 baris)]
   |                                   |
   +--> [4a. product_categories (11)]  |
   |           |                       |
   +-----------+--> [4b. products (66, id=P001..P066)]
                       |               |
[Hardcode] --> [4c. sales_channels (1, id=1)]
[Hardcode] --> [4d. consignment_partners (1, id=1, Transmart)]
                       |               |
                       +---------------+--> [4e. consignment_branches (9, address=NaN)]
                       |                               |
                       +-------------------------------+--> [4f. Lookup branch_id & Agregasi per
                                                                 (branch_id, transaction_date, product_id)
                                                                 -> 1894 baris (17 overlap digabung)]
                                                                       |
                                                                       v
                                                            [4g. sales (226 baris, channel_id=1)]
                                                                       |
                                                                       v
                                                            [4h. sale_items (1894 baris)]
                                                                       |
                                                                       v
                                                    [5. Validasi PK/FK/Null/Subtotal/Rekonsiliasi]
                                                                       |
                                                                       v
                                                       [6. Export 7 CSV ke OUT_DIR]
```

---

## 4. Diagram Skema Output

> **Keputusan skema:** Pipeline mengekspor tepat **7 tabel aktif** (`product_categories`, `products`, `sales_channels`, `consignment_partners`, `consignment_branches`, `sales`, `sale_items`). Tabel `events` dan `event_periods` tidak dibuat pada pipeline ini (non-scope), namun kolom `sales.event_period_id` tetap dipertahankan sebagai `pd.NA` agar kompatibel dengan perluasan skema event di masa depan.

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

    sales {
        int id PK
        int channel_id FK
        int branch_id FK
        int event_period_id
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
    sales_channels ||--o{ sales : "kanal penjualan (channel_id)"
    consignment_branches ||--o{ sales : "lokasi cabang (branch_id)"
    sales ||--|{ sale_items : "terdiri dari item"
    products ||--o{ sale_items : "terjual pada"
```

---

## 5. Mapping Sumber ke Output

| Tabel Output | Kolom Output | Sumber (`file.kolom`) | Aturan Transformasi | Catatan |
|---|---|---|---|---|
| `product_categories` | `id` | *(di-generate)* | Integer increment `1..11` setelah sort alfabetis | Deterministik |
| `product_categories` | `category_name` | `all_product.category` | Nilai unik (`drop_duplicates`), sort alfabetis | 11 kategori (termasuk `salt bread`) — Final P2=A |
| `products` | `id` | `all_product.id` | Salin langsung kode string `'P001'`–`'P066'` | Dipertahankan string — Final P6a |
| `products` | `product_category_id` | `all_product.category` -> `product_categories.id` | Lookup `category` ke `product_categories.category_name`; fallback `NaN` jika tidak ketemu | Tipe `Int64` (nullable); aktual 0 null |
| `products` | `product_name` | `all_product.name` | Rename `name` -> `product_name` | Teks asli dipertahankan (termasuk `P051`) — Final P7c=A |
| `products` | `price` | `all_product.price` | Salin langsung (`int64`) | Harga katalog/retail resmi |
| `products` | `hpp` | `all_product.hpp` | Salin langsung (`int64`) | Cocok 100% dengan `trx.hpp` |
| `products` | `description` | `all_product.description` | Salin langsung | 100% `NaN` di sumber; dipertahankan sesuai skema |
| `products` | `composition` | `all_product.composition` | Salin langsung | 42/66 `NaN` di sumber; dipertahankan apa adanya |
| `sales_channels` | `id` | *(di-generate / hardcode)* | Nilai tetap `1` (`int64`) | PK dirujuk oleh `sales.channel_id` |
| `sales_channels` | `sales_channel_name` | *(di-generate / hardcode)* | Nilai tetap `'Mitra Bisnis'` | Nama kolom mengikuti prompt — Final P7b=A |
| `sales_channels` | `channel_kind` | *(di-generate / hardcode)* | Nilai tetap `'CONSIGNMENT'` | Enum: `EVENT`, `CONSIGNMENT`, `ONLINE`, `DIRECT` |
| `consignment_partners` | `id` | *(di-generate / hardcode)* | Nilai tetap `1` (`int64`) | PK dirujuk oleh `consignment_branches.partner_id` |
| `consignment_partners` | `consignment_partner_name` | *(di-generate / hardcode)* | Nilai tetap `'Transmart'` | Title Case — Final P7a=A |
| `consignment_branches` | `id` | *(di-generate)* | Integer increment `1..9`, urut `transmart_id` | Selaras 1:1 dengan `transmart_id` sumber (`1..9`) |
| `consignment_branches` | `partner_id` | *(di-generate / FK)* | Nilai tetap `1` (`int64`, FK ke `consignment_partners.id`) | Semua 9 cabang milik Transmart |
| `consignment_branches` | `consignment_branch_name` | `transmart_transaction.branch_code` | Hapus 3 karakter awal & 2 karakter akhir, hapus `-`, `.strip()` | 9 nama unik; 2 nama tetap ber-prefix `'Transmart '` — Final P7c=A |
| `consignment_branches` | `address` | *(kosong — tidak ada di sumber)* | Isi `pd.NA` / `NaN` | Tidak ada kolom `address` di sumber — Final P3=A |
| `consignment_branches` | `city` | `transmart_transaction.city` | Nilai unik per `branch_code` | 9 cabang, 8 kota unik |
| `consignment_branches` | `branch_code` | `transmart_transaction.branch_code` | Nilai unik per cabang | Kunci lookup untuk `sales.branch_id` |
| `sales` | `id` | *(di-generate)* | Integer increment `1..226`, urut `(transaction_date, branch_id)` | 1 baris = 1 kombinasi unik `(branch_id, transaction_date)` — Final P5a=B |
| `sales` | `channel_id` | *(di-generate / FK)* | Nilai tetap `1` (`int64`, FK ke `sales_channels.id`) | Menggantikan `channel_kind` — Final P5b |
| `sales` | `branch_id` | `transmart_transaction.branch_code` -> `consignment_branches.id` | Lookup `branch_code` ke `consignment_branches.id` (`int64`) | 0 null; 9 cabang valid |
| `sales` | `event_period_id` | *(kosong — non-event)* | Isi `pd.NA` (`Int64` nullable) | Selalu null untuk transaksi konsinyasi |
| `sales` | `transaction_date` | `transmart_transaction.transaction_date` | Validasi format `YYYY-MM-DD`, bagian dari kunci grouping | Rentang `2026-01-13` s.d. `2026-10-20` |
| `sales` | `total_amount` | `transmart_transaction.qty`, `price` | Agregasi `sum(subtotal)` per `(branch_id, transaction_date)` (`int64`) | Total Rp 88.343.924 (226 transaksi harian per cabang) |
| `sale_items` | `sale_id` | `(branch_id, transaction_date)` -> `sales.id` | Lookup kombinasi `(branch_id, transaction_date)` ke `sales.id` (`int64`) | Composite PK + FK ke `sales.id` — Final P6b=A |
| `sale_items` | `product_id` | `transmart_transaction.product_id` | Salin kode string `'P001'`–`'P066'` (validasi ada di `products.id`) | Composite PK + FK ke `products.id` — Final P6a |
| `sale_items` | `quantity` | `transmart_transaction.qty` | Agregasi `sum(qty)` per `(branch_id, transaction_date, product_id)` (`int64`) | Menggabungkan 17 item overlap di 4 cabang-tanggal (total 5.917 unit) |
| `sale_items` | `unit_price` | `transmart_transaction.price` | Ambil `first` (setelah assert `nunique == 1` per grup), cast `int64` | Harga aktual konsinyasi sesuai invoice — Final P5c=A |
| `sale_items` | `unit_hpp` | `transmart_transaction.hpp` | Ambil `first` (setelah assert `nunique == 1` per grup), cast `int64` | Cocok 100% dengan `all_product.hpp` |
| `sale_items` | `subtotal` | `quantity`, `unit_price` | Derivasi `quantity * unit_price` (`int64`) | Identik dengan `sum(qty * price)` sebelum agregasi (selisih = 0) |
| `sale_items` | `hpp_total` | `quantity`, `unit_hpp` | Derivasi `quantity * unit_hpp` (`int64`) | Total Rp 38.054.700 (selisih = 0) |

*Kolom sumber yang tidak masuk ke skema output: `order_number` (dipakai untuk dedup awal 5 baris ganda), `supplier_invoice_number`, `invoice_date`, `document_name` (tie-breaker dedup), `transmart_id` (urutan cabang), `consignment` (konstan `'Transmart'`).*

---

## 6. Aturan Pembuatan ID & FK

1. **Urutan Pembentukan Tabel (Mengikuti Dependensi FK):**
   1. `product_categories` (independen)
   2. `products` (bergantung pada `product_categories`)
   3. `sales_channels` (independen, hardcode)
   4. `consignment_partners` (independen, hardcode)
   5. `consignment_branches` (bergantung pada `consignment_partners`)
   6. `sales` (bergantung pada `sales_channels` & `consignment_branches`)
   7. `sale_items` (bergantung pada `sales` & `products`)

2. **Aturan Pembuatan PK (Deterministik):**
   - `product_categories.id`: `range(1, len + 1)` setelah sort alfabetis `category_name` (`1..11`).
   - `products.id`: mempertahankan string asli `all_product.id` (`'P001'`–`'P066'`).
   - `sales_channels.id`: hardcode `1`.
   - `consignment_partners.id`: hardcode `1`.
   - `consignment_branches.id`: `range(1, len + 1)` setelah deduplikasi `(transmart_id, branch_code, city)` dan sort berdasarkan `transmart_id` (`1..9`).
   - `sales.id`: `range(1, len + 1)` setelah agregasi per `(branch_id, transaction_date)` dan sort kronologis `(transaction_date, branch_id)` (`1..226`).
   - `sale_items`: composite PK `(sale_id, product_id)` tanpa kolom `id` tambahan (`1.894` baris unik).

3. **Alur Khusus Pembuatan `sales` & `sale_items` + Jaminan Integritas FK:**
   - **Langkah A (Dedup order ganda):** Urutkan `df_trx_raw` dengan `document_name` non-null di atas (`na_position='last'`), lalu `drop_duplicates(subset=['order_number', 'product_id'], keep='first')` → `df_trx_clean` (`1.911` baris).
   - **Langkah B (Lookup `branch_id` & Cek Pra-Agregasi):** Map `branch_code -> branch_id` menggunakan `branch_lookup` (assert 0 null) dan validasi `product_id` seluruhnya ada di `products.id`. Sebelum menggabungkan per `(branch_id, transaction_date, product_id)`, jalankan assertion bahwa setiap grup hanya memiliki **1 nilai `price` unik** dan **1 nilai `hpp` unik** (terverifikasi pada data saat ini: `max nunique = 1`).
   - **Langkah C (Agregasi Item Harian per Cabang):** Group `df_trx_clean` berdasarkan `['branch_id', 'transaction_date', 'product_id']` dengan `quantity = sum(qty)`, `unit_price = first(price)`, `unit_hpp = first(hpp)`, lalu hitung `subtotal = quantity * unit_price` dan `hpp_total = quantity * unit_hpp` → `df_daily_items` (`1.894` baris; menggabungkan 17 item produk tumpang tindih pada 4 cabang-tanggal).
   - **Langkah D (Pembentukan `sales`):** Group `df_daily_items` berdasarkan `['branch_id', 'transaction_date']` dengan `total_amount = sum(subtotal)`, urutkan berdasarkan `['transaction_date', 'branch_id']`, beri `id = 1..226`, tambahkan `channel_id = 1` dan `event_period_id = pd.NA`.
   - **Langkah E (Lookup `sale_id` untuk `sale_items`):** Merge `df_daily_items` dengan `df_sales[['id', 'branch_id', 'transaction_date']]` (rename `id -> sale_id`), assert 0 null, pilih tepat 7 kolom output, dan urutkan berdasarkan `['sale_id', 'product_id']`.

---

## 7. Pengecekan Kualitas Data Sumber

Hasil inspeksi aktual terhadap `src/all_product.csv` (66 × 7) dan `src/clean_transmart_transaction.csv` (1.916 × 15):

| Dimensi Kualitas | Temuan Aktual pada Data Sumber | Rencana Penanganan |
|---|---|---|
| **Null / Missing Values** | `all_product`: `description` 66/66 (100% null), `composition` 42/66 (63,6% null), kolom lain 0 null.<br>`trx`: `document_name` 40/1.916 (2,1% null pada 6 order), 14 kolom lain 0 null.<br>Kolom `address` **tidak ada** di file transaksi. | Pertahankan null pada `description` & `composition`. `document_name` hanya dipakai sebagai tie-breaker dedup. Kolom `address` pada `consignment_branches` diisi `pd.NA` / `NaN`. |
| **Duplikat & Tumpang Tindih Harian** | `all_product`: 0 duplikat.<br>`trx`: 0 duplikat exact, **5 baris duplikat pada `(order_number, product_id)`** di `order_number = 107252022` (`2026-05-18`, Kota Kasablanka: versi `781914241.pdf` vs versi `NaN`, senilai 11 unit / Rp 247.000).<br>Selain itu, terdapat **4 pasang `(branch_code, transaction_date)`** dengan 2 `order_number` berbeda yang memiliki **17 baris produk tumpang tindih** (seluruhnya terverifikasi memiliki `price` dan `hpp` 100% identik di hari & cabang yang sama). | 1) Hapus 5 baris ganda `order_number = 107252022` dengan mempertahankan versi ber-PDF (`1.916 -> 1.911` baris).<br>2) Gabungkan 17 item tumpang tindih per `(branch_id, transaction_date, product_id)` dengan `sum(qty)` (`1.911 -> 1.894` baris) setelah assert `price` & `hpp` seragam per grup. |
| **Format & Rentang Tanggal** | `transaction_date` (`2026-01-13` s.d. `2026-10-20`, 89 tanggal unik) & `invoice_date` (`2026-01-14` s.d. `2026-10-21`) seluruhnya valid `YYYY-MM-DD`, 0 unparseable, 0 kasus `transaction_date > invoice_date`. | Validasi ulang dengan `pd.to_datetime(..., format='%Y-%m-%d', errors='raise')` lalu format kembali sebagai string ISO `YYYY-MM-DD`. |
| **Nilai Negatif / Nol / Numerik** | `qty` (1–33), `price` trx (9.000–315.000), `hpp` (3.800–255.000), `price` produk (12.500–315.000): **0 nilai ≤ 0**, **0 kasus `hpp > price`**. `trx.price` bertipe `float64` tetapi 0 pecahan desimal. | Assert tidak ada pecahan desimal, lalu cast `unit_price`, `unit_hpp`, `subtotal`, `hpp_total`, dan `total_amount` ke `int64`. |
| **Inkonsistensi Penulisan & Cross-Table** | - **Whitespace**: 0 leading/trailing space dan 0 double space di seluruh kolom string kedua file.<br>- **Kategori**: `all_product` punya 11 kategori; `trx` 10 kategori (`salt bread` belum terjual di Transmart). 0 mismatch kategori.<br>- **Produk**: 53/53 `product_id` di `trx` cocok 100% dengan `all_product` (`name` & `hpp` 0 mismatch). `P051` memakai `'cookies'` huruf kecil.<br>- **Harga**: 1.762/1.916 baris `trx.price < all_product.price` (harga konsinyasi < retail); `P062` (20.000 -> 25.000) & `P018` (10.000 vs 12.750) berubah antar tanggal/cabang, namun selalu konsisten dalam 1 cabang-tanggal.<br>- **Cabang**: 9 `branch_code` berpola konsisten `NNN - <Nama> - ZC`; 2 cabang masih mengandung `'Transmart '` setelah slicing. | Terapkan `.str.strip()` defensif. Gunakan 11 kategori dari `all_product`, pertahankan teks asli `P051` & nama cabang hasil slicing murni, serta simpan harga retail di `products.price` dan harga aktual di `sale_items.unit_price`. |

---

## 8. Langkah Implementasi

- [x] **Langkah 1 — Setup & Konfigurasi:** Import library (`pandas`, `numpy`, `matplotlib`, `seaborn`, `pathlib`) dan definisikan satu cell konfigurasi dengan switch tunggal `IS_COLAB` (path Colab Drive vs URL Drive + fallback lokal `src/` dan output `out/`). *Hasil terperiksa:* path sumber aktif dan direktori output tercetak jelas.
- [x] **Langkah 2 — Fungsi Bantu Load & Assessing:** Buat `load_csv_with_fallback()` dan `assess_dataframe(df, name)` untuk mengecek `shape`, `dtypes`, `null`, `duplicates`, dan sampel 3 baris. *Hasil terperiksa:* kedua fungsi siap digunakan di seluruh notebook.
- [x] **Langkah 3 — Load & Assessing Data Sumber:** Muat `all_product.csv` dan `clean_transmart_transaction.csv`, lalu jalankan `assess_dataframe`. *Hasil terperiksa:* `df_product` (66 × 7) dan `df_trx_raw` (1.916 × 15) termuat utuh.
- [x] **Langkah 4 — Cleaning & Deduplikasi Transaksi:** Buat salinan `df_trx_clean`, validasi tanggal `YYYY-MM-DD`, pastikan `qty`/`price`/`hpp` positif & bulat, hapus 5 duplikat `(order_number, product_id)` dengan prioritas `document_name` non-null, lalu *assess*. *Hasil terperiksa:* `df_trx_clean` (1.911 × 15), 0 duplikat `(order_number, product_id)`, dan 5 baris yang dibuang tercetak jelas.
- [x] **Langkah 5 — Bangun Tabel `product_categories`:** Ambil 11 kategori unik dari `df_product`, sort alfabetis, beri `id` increment `1..11`, simpan `category_lookup`, lalu *assess*. *Hasil terperiksa:* `df_product_categories` (11 × 2), PK unik, 0 null.
- [x] **Langkah 6 — Bangun Tabel `products`:** Pertahankan `id` string `'P001'`–`'P066'`, petakan `category -> product_category_id` (fallback `NaN`, tipe `Int64`), pilih 7 kolom output, lalu *assess*. *Hasil terperiksa:* `df_products` (66 × 7), 0 null pada `product_category_id`.
- [x] **Langkah 7 — Bangun Tabel `sales_channels` & `consignment_partners`:** Buat kedua DataFrame master hardcode (`id=1, 'Mitra Bisnis', 'CONSIGNMENT'` dan `id=1, 'Transmart'`), lalu *assess*. *Hasil terperiksa:* masing-masing 1 baris dengan PK `id = 1`.
- [x] **Langkah 8 — Bangun Tabel `consignment_branches`:** Deduplikasi `(transmart_id, branch_code, city)`, urutkan berdasarkan `transmart_id`, ekstrak `consignment_branch_name` (`branch_code[3:-2].replace('-', '').strip()`), set `partner_id = 1` dan `address = pd.NA`, simpan `branch_lookup`, lalu *assess*. *Hasil terperiksa:* `df_consignment_branches` (9 × 6), 9 nama & kode cabang unik.
- [x] **Langkah 9 — Agregasi Harian per Cabang & Bangun Tabel `sales`:** Map `branch_id` pada `df_trx_clean`, assert 1 `price` & 1 `hpp` per `(branch_id, transaction_date, product_id)`, agregasi item harian (`1.894` baris), lalu agregasi per `(branch_id, transaction_date)` untuk membentuk `df_sales` (`id` `1..226`, `channel_id = 1`, `branch_id`, `event_period_id = pd.NA`, `transaction_date`, `total_amount`), lalu *assess*. *Hasil terperiksa:* `df_sales` (226 × 6), total `total_amount` = Rp 88.343.924.
- [x] **Langkah 10 — Bangun Tabel `sale_items`:** Gabungkan `df_daily_items` dengan `df_sales` pada `(branch_id, transaction_date)` untuk mendapatkan `sale_id`, pilih tepat 7 kolom (`sale_id`, `product_id`, `quantity`, `unit_price`, `unit_hpp`, `subtotal`, `hpp_total`), urutkan per `(sale_id, product_id)`, lalu *assess*. *Hasil terperiksa:* `df_sale_items` (1.894 × 7), composite `(sale_id, product_id)` unik 100%.
- [x] **Langkah 11 — Validasi Menyeluruh, Rekonsiliasi & Sanity Plot:** Jalankan suite assertion 7 kategori validasi + 1 visualisasi ringkas omzet bulanan & per cabang (`matplotlib`/`seaborn`). *Hasil terperiksa:* seluruh assertion berstatus `PASS`.
- [x] **Langkah 12 — Export 7 CSV & Verifikasi Read-Back:** Simpan 7 DataFrame ke `OUT_DIR` (`index=False`), baca ulang tiap file untuk memastikan nama kolom & jumlah baris identik. *Hasil terperiksa:* 7 file CSV valid tersimpan di `out/`.

---

## 9. Rencana Validasi Output

| # | Kategori Cek | Implementasi Pengecekan | Kriteria Lulus |
|---|---|---|---|
| 1 | **Unik PK & Kunci Alami** | Cek `.is_unique` pada `id` di 6 tabel master/header; cek `duplicated(subset=['branch_id', 'transaction_date'])` pada `sales`; cek `duplicated(subset=['sale_id', 'product_id'])` pada `sale_items`. | 0 duplikat di seluruh 7 tabel. |
| 2 | **Integritas FK (Tidak Yatim)** | Cek `isin` PK tabel induk untuk seluruh 6 relasi FK: `products.product_category_id -> product_categories.id`, `consignment_branches.partner_id -> consignment_partners.id`, `sales.channel_id -> sales_channels.id`, `sales.branch_id -> consignment_branches.id`, `sale_items.sale_id -> sales.id`, `sale_items.product_id -> products.id`. | 0 FK yatim (orphan = 0) di semua relasi. |
| 3 | **Null pada Kolom Wajib** | Cek `.isna().sum()` pada seluruh kolom **kecuali** kolom nullable yang diizinkan (`products.description`, `products.composition`, `consignment_branches.address`, `sales.event_period_id`). | 0 null pada seluruh kolom wajib. |
| 4 | **Konsistensi Harga & Aritmetika Item** | Sebelum agregasi: assert `nunique(price) == 1` & `nunique(hpp) == 1` per `(branch_id, transaction_date, product_id)`. Pada `sale_items`: assert `subtotal == quantity * unit_price`, `hpp_total == quantity * unit_hpp`, serta `quantity > 0`, `unit_price > 0`, `unit_hpp > 0`. | 0 pelanggaran rumus, 0 bentrok harga harian, 0 nilai ≤ 0. |
| 5 | **Konsistensi `sum(subtotal)` = `total_amount`** | Group `sale_items` per `sale_id`, hitung `sum(subtotal)`, lalu bandingkan dengan `sales.total_amount`. | Selisih = `0` pada seluruh 226 `sale_id`. |
| 6 | **Rekonsiliasi Sumber vs Output** | Verifikasi: (a) `all_product` (66) == `products` (66); (b) `trx_raw` (1.916) − dedup `107252022` (5) = `1.911` bersih − item overlap tergabung (17) == `sale_items` (1.894); (c) unik `(branch_code, transaction_date)` (226) == `sales` (226); (d) `sum(qty)` bersih (5.917) == `sum(sale_items.quantity)`; (e) `sum(qty*price)` bersih (Rp 88.343.924) == `sum(sales.total_amount)` == `sum(sale_items.subtotal)`; (f) `sum(qty*hpp)` bersih (Rp 38.054.700) == `sum(sale_items.hpp_total)`. | Seluruh angka cocok 100% (selisih = `0`). |
| 7 | **Verifikasi File Output** | Baca kembali 7 CSV hasil export dari `OUT_DIR` dan cocokkan daftar kolom serta jumlah baris terhadap DataFrame di memori. | 7/7 file terbaca bersih dengan skema & jumlah baris identik. |

---

## 10. Asumsi & Risiko

| # | Asumsi Eksplisit | Dampak Jika Salah | Mitigasi |
|---|---|---|---|
| A1 | 5 baris ganda pada `order_number = 107252022` adalah duplikasi invoice yang sama sehingga versi ber-PDF (`781914241.pdf`) adalah sumber kebenaran. | Jika ternyata pengiriman terpisah, omzet berkurang Rp 247.000 (11 unit). | Cetak 5 baris yang dihapus secara eksplisit pada log cleaning untuk audit trail. |
| A2 | Dalam satu `(branch_id, transaction_date, product_id)`, harga jual (`price`) dan `hpp` selalu seragam (terverifikasi `max nunique = 1` pada data saat ini). | Jika di batch data masa depan 1 produk dijual dengan 2 harga berbeda di cabang & hari yang sama, penggabungan `sum(qty)` + `first(price)` akan menghasilkan `subtotal` yang meleset. | Pasang assertion eksplisit `nunique(price) == 1` & `nunique(hpp) == 1` sebelum agregasi agar pipeline langsung berhenti memberi peringatan bila kondisi ini dilanggar di masa depan. |
| A3 | Pemakaian nama kolom `sales.channel_id` (FK integer ke `sales_channels.id`) sudah selaras dengan kebutuhan tim downstream (dashboard/backend). | Jika query downstream membaca `sales.channel_kind`, perlu melakukan `JOIN sales_channels ON sales.channel_id = sales_channels.id`. | Dokumentasikan perubahan skema `channel_kind -> channel_id` secara eksplisit di markdown notebook dan output rekonsiliasi. |
| A4 | Penggabungan 4 pasang cabang-tanggal yang memiliki 2 invoice PDF berbeda menjadi 1 baris `sales` per cabang per hari tidak menghilangkan kebutuhan audit per `order_number`. | Informasi detail nomor invoice/PDF per transaksi tidak lagi tersimpan di `sales`. | Simpan `df_trx_raw` dan `df_trx_clean` utuh tanpa menimpa file sumber di `src/`. |
| A5 | File di `data-science/notebooks/src/` sinkron dengan file pada URL Google Drive lokal dan Google Drive Colab. | Jika salah satu sumber lebih baru, hasil angka rekonsiliasi dapat berbeda saat fallback aktif. | Tampilkan sumber aktual yang dipakai (Drive vs `src/`) serta ringkasan shape dan total nominal setiap kali notebook dijalankan. |
| A6 | Format `branch_code` untuk cabang baru ke depan tetap mengikuti pola `NNN - <Nama Cabang> - ZC`. | Slicing `[3:-2]` dapat memotong nama cabang jika panjang prefix/suffix berubah. | Tambahkan validasi hasil `consignment_branch_name` tidak kosong dan tetap unik 1:1 terhadap `branch_code`. |

---

## 11. Pertanyaan Terbuka

**Seluruh 7 pertanyaan terbuka telah diputuskan dan disetujui — 0 pertanyaan tersisa:**

1. **Jumlah Tabel Output:** **Diputuskan — Opsi A** (export tepat **7 file CSV** sesuai daftar `output:`).
2. **Sumber `product_categories`:** **Diputuskan — Opsi A** (ambil seluruh **11 kategori unik** dari `all_product.csv`, urut alfabetis).
3. **Kolom `consignment_branches.address`:** **Diputuskan — Opsi A** (pertahankan kolom `address` berisi `pd.NA` / `NaN`).
4. **Duplikasi 5 Baris pada `order_number = 107252022`:** **Diputuskan — Opsi A** (deduplikasi mempertahankan versi ber-PDF `781914241.pdf` → 1.911 baris bersih).
5. **Desain `sales` & `sale_items`:**
   - **5a:** **Diputuskan — Opsi B** (1 baris `sales` per `(branch_id, transaction_date)` → **226 baris**, gabungkan 17 item overlap pada `sale_items` → **1.894 baris**).
   - **5b:** **Diputuskan — Ganti menjadi `channel_id = 1`** (FK integer ke `sales_channels.id`).
   - **5c:** **Diputuskan — Opsi A** (`sale_items.unit_price` memakai harga transaksi aktual `transmart_transaction.price`; `products.price` tetap memakai harga katalog `all_product.price`).
6. **Skema ID `products` & PK `sale_items`:**
   - **6a:** **Diputuskan — Pertahankan string `'P001'`–`'P066'`** untuk `products.id` dan `sale_items.product_id`.
   - **6b:** **Diputuskan — Opsi A** (`sale_items` tanpa kolom `id` tambahan, composite PK `(sale_id, product_id)`).
7. **Penamaan & Kapitalisasi Minor:**
   - **7a:** **Diputuskan — Opsi A** (`consignment_partner_name = 'Transmart'`).
   - **7b:** **Diputuskan — Opsi A** (`product_categories.category_name` & `sales_channels.sales_channel_name`).
   - **7c:** **Diputuskan — Opsi A** (biarkan prefix `'Transmart '` hasil slicing murni pada 2 nama cabang dan teks asli `P051`).

---

## 12. Struktur Notebook

Urutan cell di [dataset_process.ipynb](dataset_process.ipynb) (setiap aksi didahului cell Markdown penjelasan dan diikuti *assessing*):

| # | Tipe | Judul / Ringkasan Isi Cell |
|---|---|---|
| 1 | Markdown | **Judul & Tujuan Pipeline** — Ringkasan 2 sumber -> 7 tabel output dan panduan switch `IS_COLAB`. |
| 2 | Code | **Import Library** — `pandas`, `numpy`, `matplotlib.pyplot`, `seaborn`, `pathlib`. |
| 3 | Markdown | **Konfigurasi Environment & Path** — Penjelasan satu switch `IS_COLAB` dan fallback otomatis `src/`. |
| 4 | Code | **Konfigurasi Path & Nama File** — Switch `IS_COLAB`, path Colab Drive / URL Drive + fallback `src/` dan `out/`. |
| 5 | Markdown | **Fungsi Bantu (Load & Assessing)** — Penjelasan `load_csv_with_fallback()` dan `assess_dataframe()`. |
| 6 | Code | **Definisi Fungsi Bantu** — Implementasi sederhana fungsi baca CSV fallback dan fungsi assessing standar. |
| 7 | Markdown | **Load & Inspeksi Data Sumber** — Memuat `all_product.csv` dan `clean_transmart_transaction.csv`. |
| 8 | Code | **Load Data Sumber & Assessing Awal** — Memuat `df_product` (66 × 7) & `df_trx_raw` (1.916 × 15) + assessing awal. |
| 9 | Markdown | **Pembersihan & Deduplikasi Data Transaksi** — Validasi tanggal/numerik dan penghapusan 5 baris ganda `order_number = 107252022`. |
| 10 | Code | **Cleaning Transaksi & Assessing Pasca-Cleaning** — Membuat `df_trx_clean` (1.911 × 15), mencetak 5 baris yang dibuang, lalu assessing. |
| 11 | Markdown | **1. Pembentukan Tabel `product_categories`** — Mengambil 11 kategori unik dari `all_product` dan membuat `id` increment `1..11`. |
| 12 | Code | **Build `product_categories` & Assessing** — Membentuk `df_product_categories` (11 × 2) dan `category_lookup`. |
| 13 | Markdown | **2. Pembentukan Tabel `products`** — Mempertahankan `id` `'P001'`–`'P066'`, lookup `product_category_id` (fallback `NaN`), dan rename kolom. |
| 14 | Code | **Build `products` & Assessing** — Membentuk `df_products` (66 × 7) + assessing. |
| 15 | Markdown | **3 & 4. Pembentukan Tabel `sales_channels` dan `consignment_partners`** — Master tabel konsinyasi (`Mitra Bisnis` / `CONSIGNMENT` dan `Transmart`). |
| 16 | Code | **Build `sales_channels` & `consignment_partners` + Assessing** — Membentuk kedua DataFrame (masing-masing 1 baris) + assessing. |
| 17 | Markdown | **5. Pembentukan Tabel `consignment_branches`** — Deduplikasi 9 cabang, slicing `branch_code` -> `consignment_branch_name`, `partner_id = 1`, `address = NaN`. |
| 18 | Code | **Build `consignment_branches` & Assessing** — Membentuk `df_consignment_branches` (9 × 6) dan `branch_lookup` + assessing. |
| 19 | Markdown | **6. Agregasi Harian per Cabang & Pembentukan Tabel `sales`** — Lookup `branch_id`, verifikasi keseragaman harga per `(branch_id, transaction_date, product_id)`, agregasi item harian (`1.894` baris), dan pembentukan `sales` (`226` baris, `channel_id = 1`). |
| 20 | Code | **Build `sales` & Assessing** — Membentuk `df_daily_items` (1.894) dan `df_sales` (226 × 6) + assessing. |
| 21 | Markdown | **7. Pembentukan Tabel `sale_items`** — Lookup `sale_id` berdasarkan `(branch_id, transaction_date)`, pemilihan 7 kolom output (composite PK `sale_id, product_id`). |
| 22 | Code | **Build `sale_items` & Assessing** — Membentuk `df_sale_items` (1.894 × 7) + assessing & cek unik `(sale_id, product_id)`. |
| 23 | Markdown | **Validasi Integritas & Rekonsiliasi Output** — Daftar 7 kelompok pengecekan otomatis sebelum export. |
| 24 | Code | **Suite Validasi Output & Rekonsiliasi** — Assertion PK, FK (`channel_id`, `branch_id`, `sale_id`, `product_id`, dll.), null wajib, `sum(subtotal) == total_amount`, dan rekonsiliasi 1.916 − 5 − 17 = 1.894 baris. |
| 25 | Markdown | **Visualisasi Sanity Check** — Pemeriksaan cepat tren omzet bulanan dan omzet per cabang dari tabel output. |
| 26 | Code | **Plot Sanity Check (`matplotlib`/`seaborn`)** — Grafik omzet bulanan & distribusi omzet per cabang. |
| 27 | Markdown | **Export 7 File CSV & Verifikasi Akhir** — Menyimpan seluruh 7 tabel ke `OUT_DIR` dan memverifikasi file hasil baca ulang. |
| 28 | Code | **Export 7 CSV & Read-Back Check** — `to_csv(..., index=False)` untuk 7 tabel + tabel verifikasi jumlah baris & kolom. |
