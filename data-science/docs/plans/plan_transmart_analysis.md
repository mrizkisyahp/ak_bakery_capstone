# PLAN — Analisis Penjualan Konsinyasi Transmart (Adiskirani Bakery)

> **Audiens:** Nugroho Nur Cahyo (Mahasiswa Semester 5, Data Science Pemula — Role Data Science Tim Capstone)  
> **Lokasi Dokumen Plan:** `data-science/docs/plans/plan_transmart_analysis.md`  
> **Target Notebook:** `data-science/notebooks/02_transmart_sales_analysis.ipynb`  
> **Status Keputusan Terbuka:** Final (Q1–Q3: `1A, 2A, 3B, 4A, 5A`; Q4 / A3: `1A, 2A, 3A, 4A`) — **selesai diimplementasikan & tervalidasi (6/6 PASS, 0 error, 0 warning)**.

---

## 1. Ringkasan

Menyusun notebook analisis data end-to-end di `data-science/notebooks/02_transmart_sales_analysis.ipynb` menggunakan sintaks dasar Python (`pandas`, `numpy`, `matplotlib.pyplot`, `seaborn`) yang kompatibel dengan **Google Colab dan lokal (VS Code)** melalui satu switch `IS_COLAB`. Analisis memanfaatkan **7 dari 9 tabel CSV** di `data-science/datasets/processed/relational/` (`sale_items` sebagai tabel utama dengan `2.281` baris, lalu difilter ke `1.894` baris transaksi konsinyasi **Transmart** periode `2026-01-13` s.d. `2026-10-20`) untuk menjawab **4 pertanyaan bisnis Transmart**: (1) **A1** prioritas produksi Pareto Top 10 & ambang kumulatif 80%, (2) **A2** tren perubahan rata-rata kuantitas mingguan 4 pekan terakhir vs 4 pekan sebelumnya secara dinamis dengan ambang **`±25%`**, (3) **C2** estimasi laba kotor per unit & total per produk menggunakan **harga bersih transaksi terbaru (`latest_unit_price`)** dengan HPP tetap, serta (4) **A3** performa 9 cabang Transmart dinormalisasi per pekan aktif (`W-TUE`) dan Top 5 produk terlaris di tiap cabang. Proses mengikuti alur **Question -> Data Wrangling (Load/Join -> Assessing 6 Dimensi -> Cleaning Define-Code-Test) -> EDA -> Data Visualization (6 grafik) -> Conclusion** seolah data belum pernah dibersihkan sebelumnya. Seluruh keputusan terbuka telah disetujui dan tervalidasi **6/6 PASS**.

---

## 2. Scope & Non-goals

**Scope (Dikerjakan):**
- Menjawab secara tuntas **3 pertanyaan analisis bisnis Transmart** periode `13 Januari – 20 Oktober 2026`.
- Menjalankan **Data Wrangling dari awal** (seolah data di `datasets/processed/relational/` belum pernah melalui tahap wrangling):
  - Memuat tabel relevan dari `datasets/processed/relational/`, menggabungkan (*left join*) kolom relevan ke tabel utama `sale_items`, serta memverifikasi jumlah baris sebelum dan sesudah join.
  - Melakukan *Data Assessing* 6 dimensi dengan sintaks dasar `pandas`: `missing value`, `invalid value`, `duplicate data`, `inaccurate value`, `inconsistent value`, dan `outlier` menggunakan metode **IQR**.
  - Melakukan *Data Cleaning* terstruktur dengan pola **Define -> Code -> Test**.
- Melakukan **EDA terfokus** (mendefinisikan sub-pertanyaan & metrik yang belum dinyatakan eksplisit pada pertanyaan bisnis, eksplorasi parameter dasar, dan agregasi untuk Q1, Q2, dan Q3).
- Membuat **visualisasi jelas & sederhana** (`matplotlib.pyplot` & `seaborn`) yang langsung mendukung jawaban Q1, Q2, dan Q3.
- Menyusun **kesimpulan & rekomendasi operasional** yang membumi bagi pemilik Adiskirani Bakery dengan menjaga istilah **"estimasi laba kotor"** secara jujur dan transparan terhadap keterbatasan data.
- Menulis kode **sederhana, mudah dibaca pemula, clean code**, dengan komentar penjelasan di atas setiap blok kode, serta konfigurasi 1 switch `IS_COLAB` agar jalan mulus di Google Colab dan lokal.

**Non-goals (Sengaja Tidak Dikerjakan):**
- Tidak menganalisis kanal **Event / Bazar** (tabel `events.csv` dan `event_periods.csv` tidak diikutkan dalam analisis karena di luar scope 3 pertanyaan bisnis).
- Tidak melakukan analisis cabang per cabang, analisis per kota, atau segmentasi tambahan yang tidak diminta oleh 3 pertanyaan bisnis.
- Tidak membangun model Machine Learning / forecasting deret waktu maupun dashboard web interaktif.
- Tidak menghitung **laba bersih aktual** (karena komponen biaya operasional, ongkir, dan retur/produk rusak konsinyasi tidak tersedia di dataset).
- Tidak memodifikasi file CSV sumber di `data-science/datasets/processed/relational/`.

---

## 3. Diagram Alur Analisis

```mermaid
flowchart TD
    Q["1. Business Questions (Q1: Pareto, Q2: Tren 4 Pekan, Q3: Estimasi Laba Kotor)"] --> CFG["2a. Konfigurasi Path (Switch IS_COLAB: Colab Drive vs Lokal ../out)"]
    CFG --> LOAD["2b. Load 7 Tabel CSV Relevan dari out/"]

    LOAD --> MAIN["Tabel Utama: sale_items (2.281 baris)"]
    LOAD --> DIM["6 Tabel Pendukung (hanya kolom relevan):<br/>sales, sales_channels, consignment_branches,<br/>consignment_partners, products, product_categories"]

    MAIN --> JOIN["2c. Left Join Bertahap ke sale_items"]
    DIM --> JOIN
    JOIN --> ROWCHK["2d. Cek Jumlah Baris Join<br/>(Wajib tetap 2.281 baris)"]

    ROWCHK --> ASS["2e. Data Assessing 6 Dimensi<br/>(Missing, Invalid, Duplicate, Inaccurate, Inconsistent, Outlier IQR)"]
    ASS --> DEF["2f. Data Cleaning — DEFINE<br/>(Rancangan aturan filter Transmart, tipe tanggal, & keputusan outlier)"]
    DEF --> CODE["2g. Data Cleaning — CODE<br/>(Filter Transmart 13 Jan–20 Okt 2026 -> 1.894 baris, ubah datetime)"]
    CODE --> TEST["2h. Data Cleaning — TEST<br/>(Verifikasi .isna, .duplicated, rentang tanggal, rumus, & IQR)"]

    TEST --> EDA_Q["3a. EDA — Definisi Sub-Pertanyaan & Metrik<br/>(Termasuk ambang X%, basis 0, & 2 produk beda harga)"]
    EDA_Q --> EDA_P["3b. EDA — Eksplorasi Parameter Dasar<br/>(describe, jumlah produk aktif, ringkasan periode)"]
    EDA_P --> EDA_AGG["3c. EDA — Agregasi per Pertanyaan"]

    EDA_AGG --> Q1["Agregasi Q1:<br/>Total Qty, % Kontribusi, % Kumulatif, Top 10 & Titik >= 80%"]
    EDA_AGG --> Q2["Agregasi Q2:<br/>Rata-rata Qty/Pekan 4w Akhir vs 4w Awal, % Perubahan, Filter > +-X%"]
    EDA_AGG --> Q3["Agregasi Q3:<br/>Estimasi Laba Kotor/Unit & Total Laba Kotor per Produk"]

    Q1 --> VIZ1["4a. Visualisasi Q1: Pareto Chart (Bar Qty + Kurva Kumulatif 80%)"]
    Q2 --> VIZ2["4b. Visualisasi Q2: Diverging Bar Chart Perubahan % Mingguan"]
    Q3 --> VIZ3["4c. Visualisasi Q3: Top/Bottom Laba Kotor & Kuadran Volume vs Margin"]

    VIZ1 --> CONC["5. Draw Conclusion & Communicate<br/>(Ringkasan Temuan, Rekomendasi Produksi & Produk, Keterbatasan Data)"]
    VIZ2 --> CONC
    VIZ3 --> CONC
```

### Versi ASCII (Untuk Jupyter / Google Colab)

```text
[1. Business Questions: Q1 Pareto | Q2 Tren 4 Pekan | Q3 Estimasi Laba Kotor]
                                     |
                                     v
[2a. Setup & Konfigurasi IS_COLAB (Colab Drive vs Lokal ../out)]
                                     |
                                     v
[2b. Load 7 Tabel CSV Relevan]
   +-------------------------------+-------------------------------+
   |                                                               |
   v                                                               v
[Tabel Utama: sale_items (2.281)]               [6 Tabel Pendukung (kolom relevan)]
   |                                                               |
   +-------------------------------+-------------------------------+
                                   v
         [2c. Left Join Bertahap -> 2d. Cek Row Count == 2.281]
                                   |
                                   v
  [2e. Data Assessing 6 Dimensi: Missing, Invalid, Dup, Inaccurate, Inconsistent, IQR]
                                   |
                                   v
  [2f-h. Data Cleaning: DEFINE -> CODE (Filter Transmart -> 1.894) -> TEST]
                                   |
                                   v
  [3a. EDA: Sub-Pertanyaan & Metrik] -> [3b. Eksplorasi Parameter] -> [3c. Agregasi]
         +-------------------------+-------------------------+
         |                         |                         |
         v                         v                         v
  [Q1: Pareto & 80%]      [Q2: 4w vs 4w (+-X%)]     [Q3: Laba Kotor Unit & Total]
         |                         |                         |
         v                         v                         v
  [4a. Pareto Chart]      [4b. Diverging Bar]       [4c. Bar Laba + Kuadran]
         +-------------------------+-------------------------+
                                   v
          [5. Draw Conclusion & Communicate (Rekomendasi + Keterbatasan)]
```

---

## 4. Pemetaan Dataset & Rencana Join (`datasets/processed/relational/` -> DataFrame Analisis)

Dari 9 tabel CSV yang tersedia di `data-science/datasets/processed/relational/`, kita hanya memuat **7 tabel relevan** dan hanya mengambil **kolom yang diperlukan** agar DataFrame bersih, hemat memori, dan mudah dipahami pemula:

| Urutan | Tabel CSV (`datasets/processed/relational/`) | Peran | Jumlah Baris | Kolom yang Diambil | Kunci Join | Alasan Relevansi |
|---|---|---|---|---|---|---|
| 1 | `sale_items.csv` | **Tabel Utama** | 2.281 | `sale_id`, `product_id`, `quantity`, `unit_price`, `unit_hpp`, `subtotal`, `hpp_total` | *(basis join)* | Berisi kuantitas, harga bersih aktual, HPP satuan, subtotal, dan total HPP per transaksi-produk (inti Q1, Q2, Q3). |
| 2 | `sales.csv` | Pendukung | 613 | `id`, `channel_id`, `branch_id`, `transaction_date` | `sale_items.sale_id = sales.id` | Menyediakan `transaction_date` (filter periode Q1 & jendela 4 pekan Q2) serta `channel_id` dan `branch_id` untuk identifikasi Transmart. |
| 3 | `sales_channels.csv` | Pendukung | 2 | `id`, `channel_kind` | `sales.channel_id = sales_channels.id` | Memastikan filter kanal `CONSIGNMENT` secara eksplisit (bukan menebak ID). |
| 4 | `consignment_branches.csv` | Pendukung | 9 | `id`, `partner_id`, `consignment_branch_name`, `city` | `sales.branch_id = consignment_branches.id` | Menyediakan nama cabang dan kota untuk analisis A3 serta penghubung FK ke mitra konsinyasi (`partner_id`). |
| 5 | `consignment_partners.csv` | Pendukung | 1 | `id`, `consignment_partner_name` | `consignment_branches.partner_id = consignment_partners.id` | Memastikan filter mitra secara tegas `== 'Transmart'`. |
| 6 | `products.csv` | Pendukung | 66 | `id`, `product_name`, `product_category_id`, `price`, `hpp` | `sale_items.product_id = products.id` | Menyediakan nama produk untuk pelaporan, `hpp` & `price` katalog untuk validasi akurasi (`unit_hpp` vs `hpp`, serta memastikan `unit_price` memang harga bersih Transmart < harga katalog). |
| 7 | `product_categories.csv` | Pendukung | 11 | `id`, `category_name` | `products.product_category_id = product_categories.id` | Memberi konteks kategori saat memverifikasi outlier harga (`cookies`/`hampers`) dan meringkas pola produk dominan (`sweet bread`). |
| — | `events.csv` | *Tidak dipakai* | 8 | — | — | Di luar scope (khusus kanal Event). |
| — | `event_periods.csv` | *Tidak dipakai* | 10 | — | — | Di luar scope (khusus kanal Event). |

**Aturan Verifikasi Join (Sesuai Usulan Proses Analisis):**
1. Catat jumlah baris tabel utama sebelum join: `initial_row_count = len(df_sale_items)` -> **`2.281` baris**.
2. Lakukan `pd.merge(..., how="left")` satu per satu menggunakan kolom relevan saja, lalu buang kolom `id` duplikat hasil merge di tiap langkah agar nama kolom tetap bersih.
3. Setelah seluruh join selesai, cek `len(df_joined) == initial_row_count` -> wajib **tetap `2.281` baris** (0 baris hilang, 0 baris terduplikasi akibat fan-out).

---

## 5. Rencana Data Assessing & Data Cleaning

Di dalam notebook, kita memperlakukan data seolah belum pernah melalui proses wrangling sebelumnya. Seluruh pengecekan menggunakan sintaks dasar `pandas`. Berikut hasil inspeksi awal untuk menyusun rancangan **Assessing -> Define -> Code -> Test**:

### 5.1 Temuan Data Assessing (6 Dimensi)

| # | Dimensi Assessing | Cara Cek (Sintaks Dasar Pandas) | Temuan Aktual pada Data Gabungan (`2.281` Baris) | Status & Catatan Mentor |
|---|---|---|---|---|
| 1 | **Missing Value** | `df.isna().sum()` | Ditemukan **387 missing values** pada `branch_id`, `partner_id`, dan `consignment_partner_name`; **0 missing value** pada kolom transaksi inti (`quantity`, `unit_price`, `unit_hpp`, `subtotal`, `hpp_total`, `transaction_date`, `product_name`). | 387 `NaN` berasal dari transaksi kanal `EVENT` yang memang tidak memiliki cabang konsinyasi -> akan hilang saat data difilter khusus **Transmart**. |
| 2 | **Invalid Value** | `df.dtypes`, cek `<= 0` pada kolom numerik, cek `min()`/`max()` tanggal | - `transaction_date` masih bertipe teks (`object`/`string`), belum `datetime`.<br>- `0` nilai `<= 0` pada `quantity`, `unit_price`, `unit_hpp`, `subtotal`, `hpp_total`.<br>- Tanggal maksimum mencapai `2026-10-29` (melewati batas pertanyaan `2026-10-20` karena transaksi Event). | Perlu konversi `transaction_date` ke `datetime` dan filter rentang tanggal `2026-01-13` s.d. `2026-10-20`. |
| 3 | **Duplicate Data** | `df.duplicated().sum()` dan `df.duplicated(subset=['sale_id', 'product_id']).sum()` | **0 exact duplicate** dan **0 duplikat kunci komposit** `(sale_id, product_id)`. | Data aman dari duplikasi; tetap didokumentasikan dan diuji ulang di tahap Test. |
| 4 | **Inaccurate Value** | Bandingkan `subtotal != quantity * unit_price`, `hpp_total != quantity * unit_hpp`, `unit_hpp != hpp`, dan `unit_price < unit_hpp` | **0 baris selisih** pada seluruh pemeriksaan aritmetika dan konsistensi HPP; **0 baris** dengan margin negatif (`unit_price < unit_hpp`). | Rumus subtotal, HPP total, dan konsistensi HPP katalog terverifikasi akurat 100%. |
| 5 | **Inconsistent Value** | Cek `.str.strip()`, kapitalisasi pada kolom teks, serta cek jumlah `unit_price` unik per `product_id` pada Transmart | - **0 masalah spasi tepi** pada nama produk/kategori/mitra.<br>- Ditemukan **2 produk Transmart dengan 2 tingkat `unit_price`**:<br>  1) `P018` (*Abon Ayam Sweet Bread*): Rp10.000 (12 baris / 49 unit) & Rp12.750 (4 baris / 6 unit di Bintaro & Cempaka Putih).<br>  2) `P062` (*Tawar Sourdough*): Rp20.000 (6 baris Jan–Mei / 6 unit) & Rp25.000 (22 baris Mei–Okt / 43 unit). | **Bukan error penulisan**, melainkan variasi harga cabang / penyesuaian harga seiring waktu. Wajib diperhitungkan secara eksplisit saat menghitung margin per unit pada Q3 (**Pertanyaan Terbuka #3**). |
| 6 | **Outlier (Metode IQR)** | Hitung `q1 = quantile(0.25)`, `q3 = quantile(0.75)`, `iqr = q3 - q1`, `lower_bound = q1 - 1.5*iqr`, `upper_bound = q3 + 1.5*iqr` pada data Transmart (`1.894` baris) | Terdeteksi secara statistik:<br>- `quantity` (`> 8,5`): **72 baris** (3,8%), maks `33` unit (`P016` Double Choco di Bekasi Juanda).<br>- `unit_price` (`> Rp47.500`): **130 baris** (6,9%), maks `Rp315.000` (seluruhnya kategori `cookies`, `hampers`, `loaf bread`, `roll bread`).<br>- `unit_hpp` (`> Rp26.500`): **39 baris** (2,1%).<br>- `subtotal` (`> Rp104.250`): **83 baris** (4,4%). | **Pelajaran Penting Data Science:** *Outlier statistik ≠ data error!* Nilai tinggi pada `quantity` adalah roti terlaris saat cabang ramai, sedangkan `unit_price` tinggi adalah produk premium/musiman (Cookies & Hampers). Jika dibuang, Q1 dan Q3 menjadi bias! (**Pertanyaan Terbuka #2**). |

### 5.2 Rancangan Data Cleaning (`Define -> Code -> Test`)

1. **DEFINE (Rencana Pembersihan Berdasarkan Temuan Assessing):**
   - **Aksi 1:** Ubah tipe kolom `transaction_date` menjadi `datetime` menggunakan `pd.to_datetime()`.
   - **Aksi 2:** Filter data sesuai scope pertanyaan bisnis: `channel_kind == 'CONSIGNMENT'`, `consignment_partner_name == 'Transmart'`, dan `transaction_date` antara `2026-01-13` sampai `2026-10-20` (inklusif). Jumlah baris akan menyusut secara sengaja dari `2.281` menjadi **`1.894` baris** (menghilangkan 387 baris Event beserta seluruh `NaN` pada kolom konsinyasi).
   - **Aksi 3:** Pilih dan rapikan hanya kolom yang dibutuhkan untuk tahap EDA & Visualisasi (buang kolom bantu filter/cross-check yang tidak diperlukan lagi, seperti `channel_id`, `branch_id`, `partner_id`, `product_category_id`, `price`, `hpp`, setelah validasi selesai), lalu `reset_index(drop=True)`.
   - **Aksi 4 (Outlier IQR):** Pertahankan seluruh baris outlier IQR yang telah diverifikasi sebagai transaksi bisnis yang sah *(menunggu konfirmasi Pertanyaan Terbuka #2)* dan dokumentasikan alasannya secara tertulis di markdown notebook.
2. **CODE:** Implementasi Aksi 1–4 pada `df_transmart` (salinan bersih dari hasil join) dengan sintaks dasar `pandas` tanpa chained expression yang rumit.
3. **TEST:** Verifikasi ulang pada `df_transmart`:
   - `df_transmart.shape` -> `(1894, ...)`
   - `df_transmart.isna().sum()` -> seluruh kolom `0`
   - `df_transmart.duplicated().sum()` -> `0`
   - `df_transmart['transaction_date'].min()` dan `.max()` -> `2026-01-13` s.d. `2026-10-20`
   - Cek ulang `subtotal == quantity * unit_price` & `hpp_total == quantity * unit_hpp` -> `0` selisih
   - Cek ringkasan IQR & catatan keputusan outlier.

---

## 6. Definisi Metrik & Rencana EDA per Pertanyaan Bisnis

Pada tahap EDA, kita memecah setiap pertanyaan bisnis menjadi sub-pertanyaan dan mendefinisikan secara eksplisit seluruh metrik yang belum dinyatakan di soal:

### Pertanyaan 1 — Produk Prioritas Produksi (Pareto Kuantitas)
- **Pertanyaan Bisnis:** Dari penjualan Transmart periode 13 Jan–20 Okt 2026, produk apa saja yang termasuk 10 penyumbang kuantitas terbesar, berapa `%` total kuantitas yang disumbangkan, dan pada produk ke berapa `%` kumulatif melewati 80%?
- **Sub-pertanyaan & Definisi Metrik:**
  - Agregasi per `(product_id, product_name, category_name)`: `total_qty = sum(quantity)`.
  - Urutkan dari `total_qty` terbesar ke terkecil (tie-breaker: `product_id` menaik agar deterministik).
  - `rank = 1..53`
  - `qty_share_pct = (total_qty / grand_total_qty) * 100`
  - `cumulative_pct = qty_share_pct.cumsum()`
  - Identifikasi **Top 10**, total kontribusi `%` Top 10, dan **peringkat pertama** saat `cumulative_pct >= 80%`.
- **Gambaran Temuan Awal (untuk acuan validasi):** Total `5.917` unit dari `53` produk; Top 10 menyumbang `4.539` unit (**`76,71%`**, didominasi 9 varian *Sweet Bread* + 1 *White Bread*); persentase kumulatif melewati `80%` pada **produk ke-12** (`P001 - Cranberry Cheese Sourdough`, kumulatif **`81,39%`**).

### Pertanyaan 2 — Tren Perubahan Rata-Rata Kuantitas Mingguan (4 Pekan Terakhir vs 4 Pekan Sebelumnya)
- **Pertanyaan Bisnis:** Berapa `%` perubahan rata-rata kuantitas per pekan tiap produk di Transmart pada 4 pekan terakhir (`Rabu 23 Sep – Selasa 20 Okt 2026`) dibanding 4 pekan sebelumnya (`Rabu 26 Agu – Selasa 22 Sep 2026`), dan produk mana yang berubah melebihi ambang `X%`?
- **Sub-pertanyaan & Metrik yang Perlu Dideklarasikan di EDA:**
  1. **Pembagi rata-rata per pekan:** Setiap jendela berdurasi tepat 28 hari = **4 pekan penuh**. Maka:
     - `avg_weekly_prev = qty_prev_4w / 4`
     - `avg_weekly_last = qty_last_4w / 4`
     *(Memakai pembagi tetap `4` agar pekan tanpa penjualan tetap dihitung `0`, bukan dibuang.)*
  2. **Rumus persentase perubahan:**
     - Jika `avg_weekly_prev > 0`: `pct_change = ((avg_weekly_last - avg_weekly_prev) / avg_weekly_prev) * 100`
     - Jika `avg_weekly_prev == 0` dan `avg_weekly_last > 0` (terdapat 2 produk: `P003` 0->3 unit, `P065` 0->1 unit): **tidak dihitung `%` karena pembagian nol**, diberi status khusus `"Baru Muncul di 4 Pekan Terakhir"` dan dilaporkan terpisah agar tidak hilang dari perhatian owner.
     - Jika keduanya `0` (`30` produk Transmart lain, mayoritas musiman/cookies/hampers): dilaporkan jumlahnya sebagai `"Tidak Terjual di Kedua Periode (8 Pekan)"` agar tabel utama tetap fokus pada **23 produk aktif**.
  3. **Ambang Batas `X%`:** Disimpan sebagai konstanta `CHANGE_THRESHOLD_PCT = 25` di cell konfigurasi (Keputusan 1A).
     - Status kategori keputusan (`trend_status`):
       - `pct_change > +25%` -> **Naik Signifikan (Indikasi Tambah Produksi)**
       - `pct_change < -25%` -> **Turun Signifikan (Indikasi Kurangi / Evaluasi Produksi)**
       - `-25% <= pct_change <= +25%` -> **Stabil (Pertahankan Produksi)**
  4. **Konteks volume absolut:** Selalu tampilkan `qty_prev_4w`, `qty_last_4w`, `avg_weekly_prev`, `avg_weekly_last`, dan `avg_weekly_diff` di samping `%` perubahan, supaya produk bervolume sangat kecil (mis. `1 -> 0` = `-100%`) tidak disamakan bobotnya dengan produk volume besar (`P017 Sosis Sweet Bread`: `48 -> 29` unit = `-39,58%`).

### Pertanyaan 3 — Estimasi Laba Kotor per Unit & Total per Produk
- **Pertanyaan Bisnis:** Berapa estimasi laba kotor per unit (`harga bersih Transmart - HPP`) dan estimasi laba kotor total (`margin per unit * kuantitas terjual`) untuk setiap produk, dengan HPP diasumsikan tetap, sebagai dasar menentukan produk yang layak dipertahankan?
- **Sub-pertanyaan & Definisi Metrik:**
  1. **Konfirmasi "Harga Bersih Transmart":** Kolom `sale_items.unit_price` sudah merepresentasikan harga bersih yang diterima Adiskirani Bakery dari Transmart (~71–72% dari harga katalog `products.price`).
  2. **Cakupan produk:** `53` produk yang pernah terjual di Transmart selama `13 Jan – 20 Okt 2026` (karena `13` produk lain di katalog belum pernah memiliki transaksi maupun harga bersih Transmart — tetap dicatat di keterangan).
  3. **Perhitungan margin per unit & laba kotor total (Keputusan 3B — Harga Transaksi Terbaru):**
     - Urutkan data Transmart berdasarkan `transaction_date` dan `sale_id` secara menaik, lalu agregasi per produk: `total_qty = sum(quantity)`, `latest_unit_price = last(unit_price)`, `unit_hpp = first(unit_hpp)`, serta simpan juga `historical_revenue = sum(subtotal)` dan `historical_hpp = sum(hpp_total)` sebagai bahan rekonsiliasi transparan.
     - Hitung `est_unit_gross_profit = latest_unit_price - unit_hpp` dan `est_total_gross_profit = est_unit_gross_profit * total_qty`.
     - Untuk **51 produk** berharga tunggal, hasil identik 100% dengan laba kotor historis; untuk **2 produk** yang pernah berubah/berbeda harga (`P018` Rp 10.000 terbaru vs sebagian Rp 12.750; `P062` Rp 25.000 terbaru vs awal Rp 20.000), dicetak tabel perbandingan transparan (`est_total_gross_profit = Rp 50.302.724` vs `historical_gross_profit = Rp 50.289.224`, selisih hanya `+Rp 13.500`).
     - Metrik bantu penilai kelayakan: `margin_pct = (est_unit_gross_profit / latest_unit_price) * 100` dan `profit_share_pct = (est_total_gross_profit / grand_total_est_profit) * 100`.
  4. **Klasifikasi Kelayakan Produk (Kuadran Sederhana):** Mengelompokkan produk berdasarkan median `total_qty` (`median_qty`) dan median `est_unit_gross_profit` (`median_unit_margin`) menjadi 4 kuadran sederhana agar owner mudah melihat mana produk unggulan volume, produk margin tinggi musiman (Hampers/Cookies), dan produk yang perlu dievaluasi (`Chiffon`, `Chiffon Pandan`, dll.).

### Pertanyaan 4 (A3) — Performa Cabang Transmart & Produk Laku per Cabang
- **Pertanyaan Bisnis:** Cabang Transmart mana yang rata-rata penjualannya tinggi (dinormalisasi per pekan aktif karena rentang histori antarcabang berbeda antara `15` s.d. `281` hari), dan produk apa saja yang paling laku di tiap cabang, sebagai dasar memilih produk per cabang?
- **Sub-pertanyaan & Definisi Metrik (Keputusan A3: `1A, 2A, 3A, 4A`):**
  1. **Definisi Pekan Aktif (`active_weeks`):** Jumlah pekan unik bertransaksi pada kalender invoice Transmart **`W-TUE` (Rabu–Selasa)** untuk tiap cabang.
  2. **Normalisasi & Urutan Peringkat:** `avg_qty_per_active_week = total_qty / active_weeks` (acuan urutan utama cabang) dan `avg_revenue_per_active_week = total_revenue / active_weeks` (ditampilkan berdampingan).
  3. **Penandaan Sampel Pendek:** Cabang dengan `active_weeks < 10` (`MIN_ACTIVE_WEEKS_RELIABLE = 10`, yaitu `Transmart Bekasi Juanda` 3 pekan & `Cilandak` 5 pekan) ditandai `"Sampel Pendek (< 10 pekan aktif)"`.
  4. **Produk Laku per Cabang:** Menampilkan **Top 5 produk terlaris** (`TOP_N_BRANCH_PRODUCTS = 5`) per cabang berdasarkan `product_qty` (*tie-breaker* `product_revenue`) beserta `branch_qty_share_pct`.

---

## 7. Rencana Visualisasi (`matplotlib.pyplot` & `seaborn`)

Seluruh grafik menggunakan sintaks dasar `matplotlib`/`seaborn`, diberi judul informatif, label sumbu jelas, angka anotasi langsung di batang/titik, serta palet warna yang konsisten:

| # | Pertanyaan | Jenis Grafik | Isi & Fokus Pesan Visual |
|---|---|---|---|
| 1 | **Q1 (Pareto)** | **Pareto Chart** (Bar Vertikal + Garis Kumulatif pada sumbu Y kedua) | Menampilkan 15 produk teratas dengan palet netral keluarga biru & abu-abu (tanpa merah/hijau/kuning), menyorot **Top 10**, garis putus-putus *slate* di **80%**, serta anotasi titik tembus pada **produk ke-12 (`P001`, 81,39%)**. |
| 2 | **Q2 (Tren 4 Pekan)** | **Diverging Horizontal Bar Chart** | Menampilkan `%` perubahan rata-rata kuantitas/pekan untuk seluruh produk dengan basis > 0 (`21` produk), diurutkan dari kenaikan tertinggi ke penurunan terdalam, lengkap dengan garis batas `+25%` dan `-25%`, pewarnaan 3 status semantik (Hijau = Naik > +25%, Merah = Turun < -25%, Abu-abu = Stabil), serta kotak catatan untuk 2 produk "Baru Muncul". |
| 3 | **Q3 (Laba Kotor Total)** | **Horizontal Bar Chart (2 Panel: Top 10 & Bottom 10)** | Membandingkan 10 produk penyumbang estimasi laba kotor total terbesar (biru) vs 10 produk terkecil (abu-abu *slate* netral) lengkap dengan label nominal Rupiah. |
| 4 | **Q3 (Kelayakan Produk)** | **Scatter Plot Kuadran** (`Total Kuantitas` vs `Estimasi Margin per Unit`, Skala Log-Log Simetris) | Memetakan 53 produk dengan garis median X & Y berpotongan tepat di tengah grafik (50%–50%), serta pewarnaan titik sesuai makna kuadran (Hijau = Unggulan, Biru = Penggerak Volume, Ungu = Spesialis/Musiman, Merah = Perlu Evaluasi) agar bebas salah tafsir warna. |
| 5 | **Q4 / A3 (Performa Cabang)** | **Horizontal Bar Chart (2 Panel)** | Membandingkan `avg_qty_per_active_week` dan `avg_revenue_per_active_week` pada 9 cabang Transmart lengkap dengan jumlah pekan aktif, warna biru tua (`>= 10` pekan) vs abu-abu *slate* (`< 10` pekan — sampel pendek). |
| 6 | **Q4 / A3 (Produk per Cabang)** | **Heatmap Monokrom Biru (`sns.heatmap`, `cmap="Blues"`)** | Memetakan persentase kontribusi kuantitas (`%`) 10 produk unggulan (gabungan Top 3 tiap cabang dengan `qty >= 5`) di seluruh 9 cabang untuk langsung menampakkan kontras *Kota Kasablanka* (*White Bread*) vs cabang *Sweet Bread* lainnya. |

---

## 8. Langkah Implementasi

Urutan pengerjaan di notebook `data-science/notebooks/02_transmart_sales_analysis.ipynb` (setelah plan disetujui):

- [x] **Langkah 1 — Setup Library & Konfigurasi (`IS_COLAB`):** Import `pandas`, `numpy`, `matplotlib.pyplot`, `seaborn`, `pathlib`, serta satu cell konfigurasi path Colab vs lokal (`../datasets/processed/relational`), rentang tanggal Q1, konstanta `NUM_WEEKS = 4` (batas 4 pekan Q2 dihitung dinamis dari tanggal terakhir data), dan `CHANGE_THRESHOLD_PCT`. *Hasil terperiksa:* mode aktif, folder dataset valid, dan seluruh parameter tercetak.
- [x] **Langkah 2 — Data Loading & Join Bertahap:** Muat 7 file CSV dari `datasets/processed/relational/`, catat `len(df_sale_items)` (`2.281`), lakukan `left join` bertahap hanya dengan kolom relevan, dan cek jumlah baris akhir. *Hasil terperiksa:* jumlah baris pasca-join tepat `2.281` (tidak bertambah/berkurang).
- [x] **Langkah 3 — Data Assessing (6 Dimensi):** Jalankan pengecekan missing value, invalid value (tipe data, `<= 0`, rentang tanggal), duplicate data, inaccurate value (cek rumus & HPP), inconsistent value (teks & variasi harga produk), serta deteksi outlier metode **IQR**. *Hasil terperiksa:* seluruh temuan (387 null dari Event, tipe string tanggal, 2 produk beda harga, outlier IQR) tercetak rapi.
- [x] **Langkah 4 — Data Cleaning (`Define -> Code -> Test`):** Tulis rancangan cleaning di cell Markdown (*Define*), jalankan pembersihan (`datetime`, filter Transmart & periode `13 Jan–20 Okt 2026`, rapikan kolom, catat keputusan outlier) (*Code*), lalu verifikasi ulang dengan `.isna().sum()`, `.duplicated().sum()`, validasi rumus, dan ringkasan IQR (*Test*). *Hasil terperiksa:* `df_transmart` bersih `1.894` baris, `0` null, `0` duplikat.
- [x] **Langkah 5 — EDA Dasar & Analisis Q1 (Pareto):** Definisikan metrik, eksplorasi parameter dasar (`describe()`, total produk/transaksi), lalu hitung agregasi kuantitas, `%` kontribusi, `%` kumulatif, Top 10, dan produk penembus 80%. *Hasil terperiksa:* total `5.917` unit, Top 10 = `76,71%`, tembus 80% di peringkat 12 (`P001`, `81,39%`).
- [x] **Langkah 6 — EDA & Analisis Q2 (Tren 4 Pekan):** Filter periode 4 pekan awal (`26 Agu–22 Sep`) dan 4 pekan akhir (`23 Sep–20 Okt`), hitung rata-rata/pekan, `%` perubahan, klasifikasi status terhadap `±25%`, serta pisahkan produk "Baru Muncul" dan "Tidak Terjual". *Hasil terperiksa:* rekonsiliasi total qty `462` vs `472` unit, daftar produk melewati ambang `±25%` tercetak jelas.
- [x] **Langkah 7 — EDA & Analisis Q3 (Estimasi Laba Kotor — Harga Terbaru):** Urutkan transaksi dan agregasi per 53 produk (`total_qty`, `latest_unit_price`, `unit_hpp`, `est_unit_gross_profit`, `margin_pct`, `est_total_gross_profit`), cetak perbandingan transparan `P018` & `P062` vs laba kotor historis, dan buat pengelompokan kuadran kelayakan. *Hasil terperiksa:* omzet historis `Rp 88.343.924`, HPP `Rp 38.054.700`, estimasi laba kotor harga terbaru `Rp 50.302.724` (vs historis `Rp 50.289.224`, selisih `+Rp 13.500`).
- [x] **Langkah 8 — Visualisasi Data (Q1, Q2, Q3):** Bangun 4 grafik utama (Pareto Chart Q1, Diverging Bar Q2, Top/Bottom Laba Kotor Q3, dan Scatter Kuadran Kelayakan Q3) dengan sintaks dasar `matplotlib`/`seaborn`. *Hasil terperiksa:* seluruh grafik ter-render bersih tanpa teks bertumpuk.
- [x] **Langkah 9 — Kesimpulan & Rekomendasi Bisnis:** Susun ringkasan jawaban langsung untuk Q1, Q2, dan Q3, rekomendasi tindakan produksi & evaluasi produk, serta catatan keterbatasan data secara transparan. *Hasil terperiksa:* seluruh angka di kesimpulan sinkron 100% dengan output cell kode.
- [x] **Langkah 10 — Eksekusi End-to-End & Validasi Output:** Jalankan seluruh cell notebook dari atas ke bawah (*Restart & Run All*) dan verifikasi seluruh kriteria validasi lulus 100%. *Hasil terperiksa:* 0 error, seluruh assertion/validasi PASS.

---

## 9. Rencana Validasi Output

| # | Kategori Cek | Implementasi Pengecekan | Kriteria Lulus |
|---|---|---|---|
| 1 | **Integritas Join** | Bandingkan `len(df_joined)` terhadap `len(df_sale_items)` sebelum filter. | Tepat sama: `2.281 == 2.281` (selisih = `0`). |
| 2 | **Kebersihan Pasca-Cleaning (`Test`)** | Cek `shape`, `.isna().sum().sum()`, `.duplicated().sum()`, tipe `transaction_date`, `channel_kind == 'CONSIGNMENT'`, `consignment_partner_name == 'Transmart'`, dan rentang tanggal. | `1.894` baris, `0` null, `0` duplikat, rentang tepat `2026-01-13` s.d. `2026-10-20`. |
| 3 | **Rekonsiliasi Q1 (Pareto)** | Verifikasi `sum(total_qty)` tabel Pareto == `df_transmart['quantity'].sum()` dan nilai terakhir `cumulative_pct` == `100.00%`. | `5.917 == 5.917` unit; kumulatif akhir `100,00%` (toleransi pembulatan float `< 1e-6`). |
| 4 | **Rekonsiliasi Q2 (4 Pekan vs 4 Pekan)** | Verifikasi `sum(qty_prev_4w)` == `462` dan `sum(qty_last_4w)` == `472`; pastikan tidak ada nilai `inf` pada `pct_change`; pastikan produk `qty_prev_4w == 0` tertangani sebagai `"Baru Muncul"`. | Selisih qty = `0`, `0` nilai `inf`, seluruh 23 produk aktif terklasifikasi. |
| 5 | **Rekonsiliasi Q3 (Estimasi Laba Kotor — Opsi 3B)** | Verifikasi `sum(historical_revenue)` == `Rp 88.343.924`, `sum(historical_hpp)` == `Rp 38.054.700`, `sum(historical_gross_profit)` == `Rp 50.289.224`, `sum(est_total_gross_profit)` == `Rp 50.302.724` (selisih `+Rp 13.500` hanya pada `P018` & `P062`), dan `est_unit_gross_profit * total_qty == est_total_gross_profit` pada seluruh 53 produk. | Selisih = `0` pada rumus per produk dan rekonsiliasi historis vs estimasi harga terbaru tepat `Rp 13.500`. |
| 6 | **Rekonsiliasi Q4 / A3 (Performa Cabang & Produk per Cabang)** | Verifikasi jumlah cabang == `9`, `sum(total_qty)` == `5.917`, `sum(total_revenue)` == `Rp 88.343.924`, seluruh `active_weeks > 0`, total qty agregasi cabang-produk == `5.917`, dan peringkat #1 adalah `Transmart Cibubur` (`48,44` unit/pkn aktif). | Selisih = `0`, 9 cabang lengkap, seluruh metrik terverifikasi. |
| 7 | **Keterbacaan Kode & Kompatibilitas** | Review setiap blok kode memiliki komentar di atasnya, memakai sintaks dasar pandas/matplotlib/seaborn, seluruh identifier berbahasa Inggris (`197` identifier), dan eksekusi notebook penuh dari cell 1 sampai 33. | Notebook selesai dijalankan `100%` (`6/6 PASS`, `0` warning); siap dijalankan di lokal maupun Colab (`IS_COLAB = True`). |

---

## 10. Asumsi, Keterbatasan Data & Risiko

| # | Asumsi / Keterbatasan Eksplisit | Dampak Jika Tidak Diperhatikan | Mitigasi dalam Notebook |
|---|---|---|---|
| A1 | **HPP diasumsikan tetap** selama periode Jan–Okt 2026 (`sale_items.unit_hpp == products.hpp` 100%). | Jika biaya bahan baku sebenarnya naik di pertengahan tahun, estimasi laba kotor pada bulan-bulan akhir sedikit terlalu tinggi (*overstated*). | Sebut selalu sebagai **"estimasi laba kotor"** sesuai asumsi soal dan tulis keterbatasan ini di bagian kesimpulan. |
| A2 | **Belum ada data retur/produk rusak & biaya operasional** (gaji, listrik, pengiriman ke 9 cabang Transmart). | Laba kotor bukan laba bersih akhir UMKM; produk roti yang cepat basi bisa punya tingkat retur lebih tinggi di lapangan. | Tegaskan di kesimpulan bahwa angka merupakan **estimasi laba kotor** (omzet bersih dikurangi HPP terjual), belum dikurangi retur/biaya operasional. |
| A3 | **Harga bersih Transmart = `sale_items.unit_price`** (rata-rata ~71–72% dari harga katalog `products.price`). | Jika ternyata masih ada potongan komisi tambahan dari `unit_price`, margin aktual akan lebih kecil. | Lakukan cross-check rasio `unit_price / products.price` di tahap assessing & jelaskan dasar asumsi ini. |
| A4 | **Sensitivitas basis kecil pada Pertanyaan 2:** perubahan dari `1` ke `0` unit terlihat `-100%`, atau `7` ke `21` unit terlihat `+200%`. | Jika hanya melihat `%` tanpa volume absolut, keputusan tambah/kurangi produksi bisa salah prioritas. | Sajikan selalu kolom volume absolut (`qty` & `rata-rata/pekan`) berdampingan dengan `%` perubahan di tabel dan kesimpulan. |
| A5 | **Efek musiman (Lebaran/Hari Raya):** kategori `cookies` dan `hampers` terjual tinggi di musim tertentu lalu `0` pada jendela Agu–Okt 2026. | Produk musiman bisa keliru dianggap "tidak laku" pada Q2 jika tidak diberi konteks musiman. | Pisahkan 30 produk non-aktif di jendela 8 pekan dengan catatan bahwa sebagian besar merupakan produk musiman (Cookies & Hampers). |
| A6 | **13 produk katalog tidak pernah terjual di Transmart** selama Jan–Okt 2026. | Tidak dapat dihitung margin Transmart aktualnya karena tidak memiliki `unit_price` Transmart. | Fokuskan tabel Q3 pada `53` produk yang memiliki transaksi Transmart, dan tampilkan catatan ringkas 13 produk katalog yang belum masuk/terjual di Transmart. |

---

## 11. Pertanyaan Terbuka (Sudah Diputuskan & Disetujui)

Seluruh **5 keputusan terbuka telah dikonfirmasi** (0 pertanyaan tersisa):

1. **Nilai Ambang Batas `X%` pada Pertanyaan 2:** **Diputuskan — Opsi A (`CHANGE_THRESHOLD_PCT = 25`, yaitu `±25%`)**.
2. **Penanganan Outlier Metode IQR pada Data Cleaning:** **Diputuskan — Opsi A (pertahankan seluruh outlier IQR yang valid secara bisnis, tetap tampilkan perhitungan IQR di *Assessing* & *Test*, serta jelaskan alasannya di *Define*)**.
3. **Perhitungan Estimasi Margin per Unit pada 2 Produk dengan 2 Tingkat Harga (`P018` & `P062`) di Pertanyaan 3:** **Diputuskan — Opsi B (gunakan harga transaksi terbaru `last unit_price` dengan catatan perbandingan transparan terhadap total laba kotor historis: `Rp 50.302.724` vs `Rp 50.289.224`, selisih `+Rp 13.500`)**.
4. **Path Sumber Dataset Mode Google Colab (`IS_COLAB = True`):** **Diputuskan — Opsi A (`/content/drive/MyDrive/CAPSTONE/AK DATASET/DATA SCIENCE/FINAL_ALL_DATASET/output` untuk Colab dan otomatis `../datasets/processed/relational` / `data-science/datasets/processed/relational` untuk lokal)**.
5. **Jumlah & Nama File Notebook di `data-science/notebooks/`:** **Diputuskan — Opsi A (satu notebook terpadu: `02_transmart_sales_analysis.ipynb`)**.

---

## 12. Struktur Notebook

Rancangan urutan cell pada `data-science/notebooks/02_transmart_sales_analysis.ipynb` (setiap aksi didahului cell Markdown edukatif dan setiap blok kode diawali komentar fungsi):

| # | Tipe | Judul / Ringkasan Isi Cell |
|---|---|---|
| 1 | Markdown | **Judul, Profil Analisis & Pertanyaan Bisnis (Tahap 1: Question)** — Menuliskan secara eksplisit 3 pertanyaan bisnis Transmart dan tujuan analisis. |
| 2 | Code | **Import Library & Pengaturan Tampilan** — Import `pandas`, `numpy`, `matplotlib.pyplot`, `seaborn`, `pathlib`, dan pengaturan display dasar. |
| 3 | Markdown | **Konfigurasi Environment & Parameter Analisis** — Penjelasan switch tunggal `IS_COLAB`, path sumber `datasets/processed/relational/`, rentang tanggal Q1 & Q2, serta parameter `CHANGE_THRESHOLD_PCT`. |
| 4 | Code | **Cell Konfigurasi Terpusat** — Seluruh konstanta path (Colab & lokal) dan parameter tanggal/ambang dalam satu cell. |
| 5 | Markdown | **Tahap 2a: Data Loading & Join Data** — Penjelasan pemilihan `sale_items` sebagai tabel utama dan 6 tabel pendukung (hanya kolom relevan). |
| 6 | Code | **Load 7 Tabel CSV & Cek Jumlah Baris Awal** — Membaca 7 CSV dengan `pd.read_csv()` dan mencetak jumlah baris `sale_items` (`2.281`). |
| 7 | Code | **Join Bertahap ke Tabel Utama & Verifikasi Jumlah Baris** — `pd.merge(..., how="left")` satu per satu dengan kolom relevan, lalu memverifikasi baris tetap `2.281`. |
| 8 | Markdown | **Tahap 2b: Data Assessing (6 Dimensi)** — Penjelasan 6 dimensi kualitas data yang akan diperiksa dengan sintaks dasar `pandas`. |
| 9 | Code | **Assessing 1–3: Missing Value, Invalid Value, & Duplicate Data** — `.isna().sum()`, `.dtypes`, cek nilai `<= 0`, cek rentang tanggal, dan `.duplicated().sum()`. |
| 10 | Code | **Assessing 4–5: Inaccurate Value & Inconsistent Value** — Cek rumus `subtotal` & `hpp_total`, cross-check `unit_hpp == hpp`, cek teks/whitespace, serta cek produk dengan >1 `unit_price`. |
| 11 | Code | **Assessing 6: Deteksi Outlier Menggunakan Metode IQR** — Menghitung Q1, Q3, IQR, batas bawah/atas pada kolom numerik data Transmart, serta menampilkan sampel baris outlier untuk inspeksi konteks bisnis. |
| 12 | Markdown | **Tahap 2c: Data Cleaning — DEFINE** — Rancangan eksplisit langkah pembersihan (ubah tipe tanggal, filter Transmart & periode, rapikan kolom, serta alasan keputusan outlier IQR). |
| 13 | Code | **Tahap 2c: Data Cleaning — CODE** — Eksekusi pembersihan membentuk `df_transmart` (`1.894` baris bersih). |
| 14 | Code | **Tahap 2c: Data Cleaning — TEST** — Pengecekan ulang `.shape`, `.dtypes`, `.isna().sum()`, `.duplicated().sum()`, rentang tanggal, validasi rumus, dan ringkasan IQR pasca-cleaning. |
| 15 | Markdown | **Tahap 3: Exploratory Data Analysis (EDA) — Definisi Sub-Pertanyaan & Metrik** — Menjelaskan metrik tambahan (pembagi 4 pekan, status "Baru Muncul", ambang `±25%`, serta harga bersih transaksi terbaru `last unit_price`). |
| 16 | Code | **EDA 1: Eksplorasi Parameter Dasar Data Transmart** — Statistik deskriptif (`.describe()`), jumlah transaksi, jumlah produk aktif vs katalog, total kuantitas, dan total omzet. |
| 17 | Markdown | **EDA 2: Agregasi Pertanyaan 1 (Top 10 Kuantitas & Pareto 80%)** — Penjelasan langkah agregasi dan perhitungan kontribusi kumulatif. |
| 18 | Code | **Perhitungan Pareto, Top 10, & Produk Penembus 80%** — Tabel terurut, persentase Top 10, dan identifikasi peringkat penembus `>= 80%`. |
| 19 | Markdown | **EDA 3: Agregasi Pertanyaan 2 (Tren 4 Pekan Terakhir vs 4 Pekan Sebelumnya)** — Penjelasan pembagian dua jendela 28 hari dan klasifikasi terhadap `±X%`. |
| 20 | Code | **Perhitungan Perubahan Rata-Rata Kuantitas/Pekan & Filter Ambang `±X%`** — Tabel perbandingan 23 produk aktif, daftar naik > `+X%`, turun < `-X%`, produk "Baru Muncul", serta jumlah produk non-aktif. |
| 21 | Markdown | **EDA 4: Agregasi Pertanyaan 3 (Estimasi Laba Kotor per Unit & Total)** — Penjelasan asumsi HPP tetap, harga bersih Transmart, catatan `P018`/`P062`, dan kuadran kelayakan. |
| 22 | Code | **Perhitungan Estimasi Laba Kotor per Unit, Total, & Kuadran Produk** — Tabel 53 produk terurut berdasarkan estimasi laba kotor total, Top 10 vs Bottom 10, serta ringkasan 4 kuadran kelayakan. |
| 23 | Markdown | **Tahap 4: Data Visualization** — Pengantar visualisasi hasil EDA untuk Q1, Q2, dan Q3. |
| 24 | Code | **Visualisasi Q1: Pareto Chart Kuantitas Penjualan Transmart** — Bar kuantitas Top 15 + garis `%` kumulatif + garis ambang `80%`. |
| 25 | Code | **Visualisasi Q2: Diverging Bar Chart Perubahan Penjualan Mingguan (4 Pekan)** — Grafik perubahan `%` tiap produk aktif + garis `±X%` + kode warna 3 status. |
| 26 | Code | **Visualisasi Q3a: Top 10 vs Bottom 10 Estimasi Laba Kotor Total** — Grafik batang horizontal 2 panel dengan label nominal Rupiah. |
| 27 | Code | **Visualisasi Q3b: Peta Kuadran Kelayakan Produk (Volume vs Estimasi Margin/Unit)** — Scatter plot 53 produk dengan garis median kuantitas & margin per unit. |
| 28 | Code | **Validasi Rekonsiliasi Akhir (Assertion Check)** — Pengecekan otomatis seluruh kriteria validasi (row count join, cleaning, rekonsiliasi angka Q1, Q2, dan Q3). |
| 29 | Markdown | **Tahap 5: Draw Conclusion & Communicate** — Ringkasan jawaban tegas untuk Q1, Q2, dan Q3, rekomendasi prioritas produksi/penyesuaian stok/evaluasi produk, serta keterbatasan data. |
