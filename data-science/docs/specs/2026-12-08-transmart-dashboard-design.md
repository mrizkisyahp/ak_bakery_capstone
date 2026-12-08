# Spesifikasi Desain — Dashboard Analitik Konsinyasi Transmart (Adiskirani Bakery)

> **Tanggal:** 2026-12-08  
> **Basis Analisis:** [`02_transmart_sales_analysis.ipynb`](../../notebooks/02_transmart_sales_analysis.ipynb) *(tervalidasi `6/6 PASS`, rentang data aktual `2026-01-13` s.d. `2026-12-01`)*  
> **Target Implementasi:** `data-science/dashboard/` *(Streamlit + Plotly)*  
> **Status:** Siap Review — Menunggu Persetujuan sebelum Rencana Implementasi

---

## 1. Ringkasan Eksekutif & Keputusan Terkunci

Dokumen ini merangkum spesifikasi desain final untuk membangun **Dashboard Analitik Konsinyasi Transmart** dari proses Analisis 02 agar owner **Adiskirani Bakery** dapat mengambil 4 keputusan operasional mingguan berbasis data, sekaligus memenuhi kebutuhan portofolio & checklist **Data Science Specialist** pada program Asah (bagian `8.3.f`).

### Empat Keputusan Arsitektur yang Disetujui
1. **Bentuk Aplikasi:** Dashboard **Streamlit mandiri** di `data-science/dashboard/` (terpisah dari UI Next.js, siap dipakai langsung dan didemokan dalam sisa durasi pengembangan menuju 20 Desember 2026).
2. **Kerangka Navigasi Modular:** Halaman aktif utama **Konsinyasi Transmart (Analisis 02)** dibangun penuh di dalam kerangka multi-halaman yang siap ditempeli **Event & Kategori (Analisis 03)** dan **Forecasting Mingguan** sebagai halaman tambahan tanpa angka dummy palsu.
3. **Sumber & Pembaruan Data:** Secara default membaca **7 CSV relasional** dari `data-science/datasets/processed/relational/`, ditambah fitur **Unggah 1 File CSV** di sidebar (dengan normalisasi skema, validasi ketat, dan *fallback* otomatis ke dataset lokal jika gagal) serta pemisahan modul loader agar konektor API backend (`/api/v1/ds/*`) mudah ditambahkan nanti.
4. **Pendekatan Cerita (*Story*) & Visualisasi:** **Executive Pulse + 4 Tab Alur Keputusan** (`A1 -> A2 -> C2 -> A3`) menggunakan grafik **Plotly** interaktif.

### Kriteria Keberhasilan
- **Rekonsiliasi Default `100%` (`6/6 PASS`):** Saat dashboard dibuka dengan seluruh filter default, seluruh metrik, daftar peringkat, kuadran, dan ringkasan cabang **cocok persis** dengan output [`02_transmart_sales_analysis.ipynb`](../../notebooks/02_transmart_sales_analysis.ipynb) (`2.076` baris, `6.461` unit, omzet `Rp 94.979.796`, estimasi laba kotor `Rp 53.968.746`, `9` cabang).
- **Transparansi Finansial & Statistik:** Seluruh angka profit wajib berlabel **estimasi laba kotor**; grafik waktu tidak memasang garis regresi tren linear ($R^2 \le 0,1665$); cabang sampel pendek (`< 10` pekan aktif) ditandai secara eksplisit.
- **Ketahanan Operasional:** Seluruh kombinasi filter ekstrem (*0 baris*, *1 cabang*, *rentang pendek < 8 pekan*, *upload CSV rusak*) ditangani rapi tanpa *crash* atau angka menyesatkan.

---

## 2. Scope & Non-Goals

### Scope (Dikerjakan)
- Halaman lengkap **Konsinyasi Transmart (Analisis 02)**: *Executive Pulse*, 4 tab alur keputusan (**A1**, **A2**, **C2**, **A3**), seluruh filter global & lokal, chart utama + chart turunan (*drill-down*), kotak *Sorotan Aksi Cepat* dinamis, tombol ekspor tabel ke CSV, dan *expander* metodologi/keterbatasan data.
- Dua halaman slot terstruktur (**Event & Kategori** dan **Forecasting Mingguan**) yang menampilkan status kesiapan & referensi sumber data secara jujur (tanpa metrik/grafik dummy).
- Modul layanan data (`services/`) yang murni Python/Pandas tanpa ketergantungan `streamlit`, mencakup loader 7 CSV relasional lokal serta parser/validator CSV unggahan (+ tombol unduh contoh template CSV).
- Suite pengujian otomatis di `data-science/tests/test_dashboard_transmart.py` untuk verifikasi rekonsiliasi `6/6 PASS`, *edge case* filter, dan validasi unggahan CSV.

### Non-Goals (Tidak Dikerjakan pada Tahap Ini)
- Tidak membangun isi analitik & grafik **Analisis 03 (Event & Kategori)** maupun **Forecasting Mingguan** (hanya menyiapkan kerangka navigasi dan modul yang bersih untuk ditempel).
- Tidak menghubungkan langsung ke endpoint backend Express `/api/v1/ds/*` atau merender komponen di frontend Next.js.
- Tidak menghitung **laba bersih aktual** (komponen biaya operasional, tenaga kerja, listrik, pengiriman, dan retur konsinyasi belum tersedia pada dataset).
- Tidak memodifikasi file CSV sumber di `data-science/datasets/`.
- Tidak menambah dependency eksternal baru di luar [`data-science/requirements.txt`](../../requirements.txt) (`streamlit`, `pandas`, `numpy`, `plotly`).

---

## 3. Alur Cerita (*Story*) & Struktur Halaman

### 3.1 Navigasi Sidebar Atas
Sidebar paling atas menyediakan pemilih halaman:
1. **Konsinyasi Transmart** *(Aktif — dibangun tuntas dari Analisis 02)*
2. **Event & Kategori** *(Slot siap pakai untuk Analisis 03)*
3. **Forecasting Mingguan** *(Slot siap pakai setelah integrasi model/API)*

### 3.2 Diagram Alur Cerita Halaman Konsinyasi Transmart

```mermaid
flowchart TD
    SB["Sidebar: Sumber Data + Filter Global + Reset"] --> PULSE["Bab 0: Executive Pulse (5 KPI + Pulse Timeline + 4 Sorotan Aksi Cepat)"]
    PULSE --> T1["Tab 1 - A1: Produk Prioritas Produksi (Pareto 80% & Drill-down Produk)"]
    PULSE --> T2["Tab 2 - A2: Penyesuaian Kuota 4 Pekan (+-25% & Konteks Volume Dumbbell)"]
    PULSE --> T3["Tab 3 - C2: Estimasi Laba Kotor & Peta 4 Kuadran Kelayakan"]
    PULSE --> T4["Tab 4 - A3: Performa Cabang per Pekan Aktif & Alokasi Produk per Cabang"]
    T1 --> FOOT["Expander Footer: Catatan Metodologi & Keterbatasan Data"]
    T2 --> FOOT
    T3 --> FOOT
    T4 --> FOOT
```

### 3.3 Bab 0 — *Executive Pulse* (Selalu Terlihat di Atas 4 Tab)
Dirancang agar dalam **10 detik pertama**, owner memahami kondisi menyeluruh konsinyasi Transmart pada filter aktif sebelum masuk ke keputusan detail:

1. **Header & Status Strip:**
   - Judul halaman + lencana informasi: **rentang tanggal terfilter** (default `13 Jan 2026 – 1 Des 2026`), **jumlah baris/transaksi aktif** (`2.076 baris • 252 transaksi`), **sumber data aktif** (`Dataset Lokal` atau `CSV Unggahan: <nama_file>`), dan pengingat singkat bahwa angka keuntungan adalah **estimasi laba kotor**.
2. **Baris 5 KPI Utama (beserta angka acuan default):**
   - **Total Unit Terjual:** `6.461 unit` *(caption: `53 dari 66 produk katalog aktif`)*
   - **Total Omzet Bersih:** `Rp 94.979.796` *(caption: `Harga bersih diterima dari Transmart`)*
   - **Estimasi Laba Kotor:** `Rp 53.968.746` *(caption: `Est. margin 56,8% • harga terbaru & HPP tetap`)*
   - **Perubahan 4 Pekan Terakhir:** `+17,5%` *(caption: `403 vs 343 unit (04 Nov–01 Des vs 07 Okt–03 Nov)`)*
   - **Cabang Paling Produktif:** `Transmart Cibubur` *(caption: `47,0 unit/pkn aktif • 9 cabang aktif`)*
3. **Grafik Konteks Waktu Ringkas (*Pulse Timeline*):**
   - Grafik bar/area ringkas yang dapat diganti granularitasnya (**Mingguan `W-TUE`** sebagai default vs **Bulanan**) dan metriknya (**Kuantitas** sebagai default vs **Omzet Bersih**).
   - Memperlihatkan kontras musiman aktual secara jujur: **Maret 2026** melonjak secara omzet (`Rp 18,52 jt` / `698` unit akibat *Cookies & Hampers* Lebaran), sedangkan **Juli 2026** adalah puncak volume roti harian (`1.023` unit / `Rp 13,55 jt`).
   - **Tanpa garis regresi tren linear** karena korelasi tren linear jangka panjang sangat lemah ($R^2 \le 0,1665$).
4. **Kotak Dinamis "Sorotan Aksi Cepat":**
   - Empat ringkasan operasional 1 kalimat yang **dihitung otomatis dari data terfilter** (bukan teks statis):
     - **Prioritas Stok (A1):** jumlah SKU penembus batas kumulatif `80%` beserta kontribusi Top 10 & kategori dominan.
     - **Aksi Pekan Ini (A2):** jumlah produk naik signifikan (`> +X%`) untuk tambah kuota & produk turun signifikan (`< -X%`) untuk evaluasi/kurangi.
     - **Evaluasi Profit (C2):** jumlah SKU pada kuadran *Unggulan*, tulang punggung *Penggerak Volume*, serta daftar SKU di *Kuadran 4 (Prioritas Evaluasi)*.
     - **Strategi Cabang (A3):** cabang peringkat #1 per pekan aktif dan catatan kontras bauran produk (mis. *Kota Kasablanka* didominasi `white bread` dibanding cabang `sweet bread`).

### 3.4 Benang Merah 4 Tab Keputusan & Footer Transparansi
1. **Tab 1 — Prioritas Produksi (A1):** *"Roti apa yang menjadi tulang punggung 80% penjualan dan wajib diamankan stoknya?"*
2. **Tab 2 — Penyesuaian Kuota 4 Pekan (A2):** *"Mana produk yang melonjak atau melemah dalam 4 pekan terakhir sehingga kuota produksinya perlu disesuaikan minggu ini?"*
3. **Tab 3 — Estimasi Laba & Kelayakan (C2):** *"Dari sisi margin dan total estimasi laba kotor, mana produk unggulan, inti harian, musiman, dan prioritas evaluasi?"*
4. **Tab 4 — Performa & Alokasi Cabang (A3):** *"Cabang mana yang paling produktif per pekan aktif, dan produk apa yang sebaiknya diprioritaskan di tiap cabang?"*
5. **Expander Footer — Catatan Metodologi & Keterbatasan Data:** Panel lipat di bawah tab berisi 5 poin keterbatasan data secara transparan (lihat Bagian 8.2).

---

## 4. Rancangan Filter (Global, Lokal, & Aturan *Edge Case*)

Prinsip pemisahan filter: **filter global** hanya mengatur dimensi konteks lintas analisis, sedangkan **parameter metodologi & *drill-down*** ditempatkan sebagai **filter lokal** di masing-masing tab.

### 4.1 Filter Global (Sidebar — Mempengaruhi *Executive Pulse* & Semua 4 Tab)
1. **Sumber Data:** Radio `Dataset Lokal (Default)` vs `Unggah File CSV` (+ tombol `Unduh Template CSV` dan uploader `.csv`).
2. **Rentang Tanggal (`Dari` – `Sampai`):** Date input dengan batas `min` dan `max` otomatis mengikuti tanggal data yang dimuat (default penuh: `2026-01-13` s.d. `2026-12-01`).
3. **Cabang Transmart (`Multiselect`):** Default **kosong = semua cabang aktif (`9` cabang)** agar sidebar ringkas.
4. **Mode & Kategori Produk:**
   - `Semua Kategori (10)` *(default — sinkron 100% dengan Analisis 02)*
   - `Produk Harian Saja` *(1 klik mengecualikan kategori `cookies` & `hampers` untuk menilai operasional roti harian bebas distorsi musiman Lebaran)*
   - `Pilih Manual` *(memunculkan multiselect kategori produk)*
5. **Tombol "Reset Semua Filter":** Mengembalikan tanggal, cabang, mode kategori, serta kontrol lokal utama ke nilai default Analisis 02.

> **Alasan Desain (Filter Produk Tunggal Tidak Ditaruh di Sidebar Global):** Jika pengguna memfilter 1 SKU saja secara global, kurva Pareto `80%` (Tab 1) kehilangan arti karena langsung `100%`, garis median Kuadran (Tab 3) runtuh menjadi 1 titik, dan ranking cabang (Tab 4) kehilangan konteks bauran produk. Oleh karena itu, fokus per produk dibuat sebagai **filter *drill-down* lokal** di dalam Tab 1.

### 4.2 Filter & Kontrol Lokal (Per Area / Tab)

| Lokasi | Kontrol Lokal | Nilai Default (Sinkron Analisis 02) | Fungsi bagi Owner |
|---|---|---|---|
| **Executive Pulse** | • Granularitas waktu (`Mingguan (W-TUE)` / `Bulanan`)<br>• Metrik timeline (`Kuantitas (Unit)` / `Omzet Bersih (Rp)`) | • `Mingguan (W-TUE)`<br>• `Kuantitas (Unit)` | Membedakan puncak volume roti harian vs lonjakan omzet musiman. |
| **Tab 1 — A1 (Pareto)** | • Tampilkan `Top N` (`10` / `15` / `20` / `Semua`)<br>• Slider ambang kumulatif (`70%` – `90%`)<br>• Pilih 1 Produk untuk *drill-down* | • `15`<br>• `80%`<br>• Produk #1 aktif (`P016 - Double Choco Sweet Bread`) | Menguji batas prioritas produksi dan memeriksa konsistensi mingguan & sebaran cabang 1 produk. |
| **Tab 2 — A2 (4 Pekan)** | • Slider ambang perubahan `±X%` (`10%` – `50%`, step `5%`)<br>• Durasi jendela perbandingan (`2` / `4` / `6` / `8` pekan)<br>• Filter status (`Semua` / `Naik > +X%` / `Turun < -X%` / `Stabil`)<br>• Checkbox *"Sembunyikan volume kecil (< 10 unit / 2 jendela)"* | • `25%`<br>• `4 Pekan`<br>• `Semua`<br>• Nonaktif (`False`) | Menguji sensitivitas ambang keputusan dan menyaring fluktuasi basis kecil (mis. `3 -> 0` unit). |
| **Tab 3 — C2 (Laba)** | • Filter kuadran (`Semua` / `K1` / `K2` / `K3` / `K4`)<br>• Metrik urut tabel & bar (`Est. Laba Kotor Total` / `Est. Margin/Unit` / `Margin %`)<br>• Skala scatter kuadran (`Log-Log Simetris` / `Linear`) | • `Semua Kuadran`<br>• `Est. Laba Kotor Total`<br>• `Log-Log Simetris` | Memisahkan roti harian, spesialis musiman, dan produk prioritas evaluasi. |
| **Tab 4 — A3 (Cabang)** | • Checkbox *"Sertakan sampel pendek (< 10 pkn aktif)"*<br>• Jumlah `Top N` produk per cabang (`3` / `5` / `10`)<br>• Pilih 1 Cabang untuk *drill-down* | • Aktif (`True`, ditandai warna Slate)<br>• `5`<br>• Cabang #1 aktif (`Transmart Cibubur`) | Membandingkan cabang mapan saja vs semua cabang, lalu memilih paket produk untuk cabang tertentu. |

### 4.3 Aturan Perilaku & Penanganan *Edge Case* Filter
1. **Rentang tanggal terlalu pendek pada Tab 2 (A2):** Jendela A2 selalu dihitung mundur dari `to_date` data terfilter (`2 × num_weeks × 7` hari, yaitu `56` hari untuk `4` pekan). Jika durasi rentang tanggal aktif `< 2 × num_weeks × 7` hari, dashboard tetap menampilkan peringatan eksplisit (`st.warning`: jumlah hari tersedia vs kebutuhan minimum `56` hari) dan menyarankan memperlebar rentang tanggal atau menurunkan jendela ke `2` pekan.
2. **Filter hanya `1` cabang pada Tab 4 (A3):** Ranking cabang tetap ditampilkan untuk 1 cabang tersebut beserta *drill-down* Top N produk & tren mingguannya; panel heatmap lintas cabang otomatis digantikan pesan informatif (*"Pilih minimal 2 cabang di sidebar untuk membandingkan pola bauran produk antarcabang"*).
3. **Perhitungan `latest_unit_price` pada Tab 3 (C2):** Dihitung dari transaksi paling akhir **di dalam data terfilter**, bukan dari seluruh data mentah. Jika owner memfilter Jan–Apr 2026, harga terbaru yang dipakai adalah harga yang berlaku hingga April 2026, lengkap dengan tabel rekonsiliasi terhadap laba historis.
4. **Filter menghasilkan `0` baris:** Seluruh KPI, grafik, dan tabel menampilkan *empty state* bersih (`st.info`) dengan tombol/petunjuk reset filter, tanpa pembagian nol (`ZeroDivisionError`) atau `IndexError`.
5. **Perlindungan skala Log-Log pada Tab 3 (C2):** Garis median & scatter plot memeriksa apakah seluruh titik pada data terfilter memiliki `total_qty > 0` dan `est_unit_gross_profit > 0`. Jika ada nilai `<= 0` (mis. dari CSV unggahan dengan promo rugi), scatter otomatis beralih ke skala `Linear` disertai pesan peringatan transparan.

---

## 5. Peta Chart Utama, Chart Turunan, & Sistem Warna

Seluruh grafik menggunakan **Plotly** (`plotly.graph_objects` / `plotly.express`) dengan hover detail berbahasa Indonesia dan pemformatan angka/Rupiah standar.

### 5.1 Sistem Warna Terstandar

| Kelompok | Peran Visual | Kode Hex | Aturan Pemakaian |
|---|---|---|---|
| **Netral / Hierarki** | Primary Blue | `#1D4ED8` | Top 10 Pareto, cabang mapan (`>= 10` pkn), Top 10 laba kotor total |
| **Netral / Hierarki** | Medium Blue | `#60A5FA` | Produk penembus batas `80%` (peringkat `11..k`), highlight sekunder |
| **Netral / Hierarki** | Slate Neutral | `#94A3B8` | Produk di luar batas `80%`, cabang sampel pendek (`< 10` pkn), Bottom 10 laba |
| **Netral / Hierarki** | Text & Grid | `#1E293B` / `#E2E8F0` | Warna teks judul/sumbu, garis batas `80%`, dan grid halus |
| **Semantik** | Hijau (*Positive / K1*) | `#16A34A` | Naik `> +X%` (A2) & Kuadran 1 Unggulan (C2) |
| **Semantik** | Biru (*Volume Driver / K2*) | `#2563EB` | Kuadran 2 Penggerak Volume (C2) |
| **Semantik** | Ungu (*Seasonal / K3*) | `#7C3AED` | Kuadran 3 Spesialis/Musiman (C2) & titik baru muncul |
| **Semantik** | Merah (*Warning / K4*) | `#DC2626` | Turun `< -X%` (A2) & Kuadran 4 Prioritas Evaluasi (C2) |
| **Semantik** | Abu-abu Gelap (*Stable*) | `#64748B` | Stabil dalam `±X%` (A2) & titik referensi periode sebelumnya |

### 5.2 Peta Chart Lengkap per Bagian

| Bagian | Jenis & Peran Grafik | Sumbu, Anotasi & Informasi Hover |
|---|---|---|
| **Bab 0 — Pulse** | **Chart Utama:** Area/Bar Chart Riwayat Penjualan (`W-TUE` atau Bulanan) | X = Periode; Y = Kuantitas *(default)* atau Omzet Bersih. Hover: rentang tanggal pekan, unit, omzet, estimasi laba kotor, jumlah cabang aktif. Penanda halus pada puncak musiman (Maret 2026) bila tercakup. |
| **Tab 1 — A1** | **Chart Utama:** Pareto Chart (Bar Vertikal + Garis Kumulatif Dual-Axis) | X = Top `N` produk *(default `15`)*; Y kiri = Total Kuantitas; Y kanan = `%` Kumulatif (`0–105%`). Garis putus-putus horizontal pada `80%` + anotasi titik tembus pertama (`P001`, #12, `81,04%`). |
| **Tab 1 — A1** | **Chart Turunan 1:** Horizontal Bar Kuantitas per Kategori | Menjelaskan struktur kategori pembentuk konsentrasi Pareto (`sweet bread`, `white bread`, `sourdough`, dst.) beserta `%` share dan jumlah SKU aktif. |
| **Tab 1 — A1** | **Chart Turunan 2 (*Drill-down* 1 Produk):** Bar Tren Mingguan `W-TUE` + Bar Sebaran Cabang | Dua chart berdampingan untuk 1 SKU terpilih (*default `P016`*): mengecek konsistensi permintaan antarpekan dan cabang penyerap utama. |
| **Tab 2 — A2** | **Chart Utama:** Diverging Horizontal Bar (`%` Perubahan/Pekan) | Seluruh produk aktif berbasis `> 0`, urut dari `%` tertinggi ke terendah. Garis batas vertikal `+X%` & `-X%` *(default `±25%`)*. Hover wajib menampilkan volume absolut (`Qty Sebelum`, `Qty Akhir`, `Avg/Pkn Sebelum -> Akhir`). |
| **Tab 2 — A2** | **Chart Turunan 1:** Dumbbell Chart Rata-Rata Unit/Pekan (`Sebelum` vs `Terakhir`) | Titik abu-abu = `avg_weekly_prev`, titik hijau/merah/slate = `avg_weekly_last`, dihubungkan garis selisih. Mencegah salah prioritas akibat basis volume kecil (mis. `P009 +166,7%` `3->8` vs `P018 +45,7%` `35->51`). |
| **Tab 2 — A2** | **Chart Turunan 2 (Panel Kelompok Khusus):** Daftar Produk *"Baru Muncul"* & Ringkasan Non-Aktif | Menampilkan SKU berbasis `0 -> >0` (`P065: 0 -> 4` unit) dan ringkasan `33` produk non-aktif di jendela 8 pekan (disertai proporsi kategori musiman `cookies`/`hampers`). |
| **Tab 3 — C2** | **Chart Utama:** Scatter Plot Peta Kuadran Kelayakan (`Total Qty` vs `Est. Margin/Unit`) | Skala default `Log-Log Simetris` (switchable ke `Linear`), garis putus-putus **Median Kuantitas** (`17`) & **Median Margin/Unit** (`Rp 24.869`), 4 warna kuadran (`K1–K4`). |
| **Tab 3 — C2** | **Chart Turunan 1:** Horizontal Bar 2 Panel — Top 10 vs Bottom 10 Est. Laba Kotor Total | Panel kiri: Top 10 terbesar (`#1D4ED8`); Panel kanan: Bottom 10 terkecil (`#94A3B8`), lengkap dengan label Rupiah dan `%` margin. |
| **Tab 3 — C2** | **Chart Turunan 2:** Horizontal Bar Ringkasan Est. Laba Kotor per Kuadran (`K1–K4`) | Memperlihatkan bahwa walau margin/unit K2 lebih kecil dari K3, secara total Rupiah **K2 Penggerak Volume** menyumbang `Rp 39,83 jt` (`~73,8%` total estimasi laba). |
| **Tab 4 — A3** | **Chart Utama:** Horizontal Bar 2 Panel — Performa Cabang per Pekan Aktif | Kiri: `Avg Unit/Pkn Aktif` *(urutan utama)*; Kanan: `Avg Omzet/Pkn Aktif`. Warna `#1D4ED8` untuk cabang mapan (`>= 10` pkn) vs `#94A3B8` untuk sampel pendek (`< 10` pkn: `Bekasi Juanda`, `Cilandak`). |
| **Tab 4 — A3** | **Chart Turunan 1:** Heatmap Monokrom Biru (`Cabang × Produk Unggulan`) | Mengambil gabungan Top 3 produk tiap cabang dengan `product_qty >= 5` (`10` SKU unggulan pada default), menampilkan `%` kontribusi kuantitas di tiap cabang (`Blues` scale) agar kontras *Kota Kasablanka* (`white bread`) terlihat instan. |
| **Tab 4 — A3** | **Chart Turunan 2 (*Drill-down* 1 Cabang):** Bar Top `N` Produk Cabang + Tren Mingguan Cabang | Dua chart berdampingan untuk 1 cabang terpilih (*default `Transmart Cibubur`*): Top `N` (default `5`) produk terlaris dengan `%` share cabang & kategori, serta riwayat mingguan `W-TUE` untuk mengecek apakah cabang masih aktif di akhir periode. |

Setiap tab (Tab 1–4) juga dilengkapi **tabel detail** yang dapat diurutkan + tombol **Unduh CSV**, dan Tab 3 menyertakan **Expander Audit Transparansi** (perbandingan `P018` & `P062` serta daftar `13` SKU katalog yang belum pernah terjual di Transmart).

---

## 6. Spesifikasi Rumus & Metodologi (Kontrak Perhitungan Exact)

Seluruh fungsi di `services/transmart_metrics.py` wajib menerapkan definisi rumus yang identik dengan [`02_transmart_sales_analysis.ipynb`](../../notebooks/02_transmart_sales_analysis.ipynb):

1. **A1 — Pareto Kuantitas:**
   - Agregasi per `(product_id, product_name, category_name)`: `total_qty = sum(quantity)`.
   - Urutkan `sort_values(by=["total_qty", "product_id"], ascending=[False, True])`, `rank = 1..N`.
   - `qty_share_pct = (total_qty / total_qty.sum()) * 100` dan `cumulative_pct = qty_share_pct.cumsum()`.
   - Titik penembus: baris pertama dengan `cumulative_pct >= pareto_threshold_pct` (default `80`).
2. **A2 — Perbandingan Periode Mingguan:**
   - `window_days = num_weeks * 7`; `last_end = df["transaction_date"].max()`, `last_start = last_end - (window_days - 1) hari`, `prev_end = last_start - 1 hari`, `prev_start = prev_end - (window_days - 1) hari`.
   - Pembagi tetap `num_weeks` (default `4`): `avg_weekly_prev = qty_prev / num_weeks`, `avg_weekly_last = qty_last / num_weeks`, `avg_weekly_diff = avg_weekly_last - avg_weekly_prev`.
   - Jika `avg_weekly_prev > 0`: `pct_change = ((avg_weekly_last - avg_weekly_prev) / avg_weekly_prev) * 100`; jika `avg_weekly_prev == 0` dan `avg_weekly_last > 0`: `pct_change = NaN`, status `"Baru Muncul"`.
   - Klasifikasi terhadap `±threshold_pct` (default `25`): `> +threshold` -> `"Naik Signifikan"`, `< -threshold` -> `"Turun Signifikan"`, `-threshold .. +threshold` -> `"Stabil"`.
   - Label aksi produksi membedakan volume berdampak (`qty_prev + qty_last >= 10`) vs basis kecil (`< 10`): `Tambah Kuota` vs `Tambah Bertahap`, `Kurangi / Evaluasi` vs `Pantau Basis Kecil`, `Pertahankan`, dan `Pantau Produk Baru`.
3. **C2 — Estimasi Laba Kotor & Kuadran Kelayakan:**
   - Urutkan transaksi berdasarkan `["transaction_date", "sale_id"]` menaik agar `.last()` mengambil harga bersih transaksi paling akhir pada cakupan filter:
     - `total_qty = sum(quantity)`, `latest_unit_price = last(unit_price)`, `unit_hpp = first(unit_hpp)`, `historical_revenue = sum(subtotal)`, `historical_hpp = sum(hpp_total)`.
   - `est_unit_gross_profit = latest_unit_price - unit_hpp`
   - `margin_pct = (est_unit_gross_profit / latest_unit_price) * 100` *(guard `latest_unit_price > 0`)*
   - `est_total_gross_profit = est_unit_gross_profit * total_qty`
   - `historical_gross_profit = historical_revenue - historical_hpp`, `diff_vs_historical = est_total_gross_profit - historical_gross_profit`.
   - Batas kuadran memakai median (`median_qty`, `median_unit_margin`) dengan operator inklusif `>=`:
     - `K1 Unggulan`: `total_qty >= median_qty` dan `est_unit_gross_profit >= median_unit_margin`
     - `K2 Penggerak Volume`: `total_qty >= median_qty` dan `< median_unit_margin`
     - `K3 Spesialis/Musiman`: `< median_qty` dan `>= median_unit_margin`
     - `K4 Perlu Evaluasi`: `< median_qty` dan `< median_unit_margin`
   - Urutkan berdasarkan `["est_total_gross_profit", "product_id"]` `[False, True]`.
4. **A3 — Performa Cabang & Produk per Cabang:**
   - Tambahkan `week_period = transaction_date.dt.to_period("W-TUE")` (kalender invoice Transmart Rabu–Selasa).
   - Agregasi per `(branch_id, consignment_branch_name, city)`: `first_date`, `last_date`, `active_weeks = nunique(week_period)`, `total_qty`, `total_revenue`, `unique_products`.
   - `span_days = (last_date - first_date).days + 1`, `avg_qty_per_active_week = total_qty / active_weeks`, `avg_revenue_per_active_week = total_revenue / active_weeks`.
   - Label kecukupan sampel: `active_weeks < 10` -> `"Sampel Pendek (< 10 pekan aktif)"`, selainnya `"Memadai (>= 10 pekan aktif)"`.
   - Urutan cabang: `["avg_qty_per_active_week", "avg_revenue_per_active_week"]` `[False, False]`.
   - Produk per cabang: sort `["consignment_branch_name", "product_qty", "product_revenue", "product_id"]` `[True, False, False, True]`, `product_rank = cumcount() + 1`, `branch_qty_share_pct = (product_qty / branch_total_qty) * 100`.
   - Seleksi heatmap: SKU dengan `(product_rank <= 3) & (product_qty >= 5)`, diurutkan kolomnya berdasarkan prioritas kategori (`sweet bread=1`, `white bread=2`, `cake=3`, lainnya `=9`) lalu `total_qty` menurun.

---

## 7. Arsitektur Modul & Kontrak Data

### 7.1 Struktur Folder (`data-science/dashboard/`)

```text
data-science/dashboard/
├── app.py                        # Entry point: page_config, navigasi sidebar, manajemen state & cache
├── services/                     # Logika data & perhitungan murni (BEBAS import streamlit)
│   ├── __init__.py
│   ├── data_loader.py            # Loader 7 CSV relasional lokal + parser & validator CSV unggahan
│   ├── transmart_metrics.py      # Fungsi agregasi murni: Pulse, A1, A2, C2, A3, filter global
│   └── insights.py               # Generator dinamis 4 "Sorotan Aksi Cepat" & teks rekomendasi terfilter
├── components/                   # Komponen UI & pembuat figure Plotly yang reusable
│   ├── __init__.py
│   ├── theme.py                  # Palet warna tunggal, pemformat Rupiah/persen, layout Plotly standar
│   ├── sidebar.py                # Navigasi halaman, kontrol sumber/upload CSV, filter global, tombol Reset
│   └── transmart_charts.py       # Builder seluruh figure Plotly (Pulse + Tab 1–4 utama & turunan)
└── pages_view/                   # Modul tampilan per halaman
    ├── __init__.py
    ├── transmart_page.py         # Render halaman Konsinyasi Transmart (Pulse + 4 Tab + Expander)
    └── placeholder_pages.py      # Halaman slot terstruktur Event & Kategori (03) dan Forecasting
```

**Catatan Arsitektur Penting:**
- **Memakai `pages_view/`, bukan folder `pages/` otomatis Streamlit:** memberi kendali penuh atas urutan menu sidebar (`Navigasi -> Sumber Data -> Filter Global -> Reset`) dan mencegah filter Transmart muncul saat pengguna membuka halaman slot lain.
- **Lapisan `services/` bebas `import streamlit`:** seluruh perhitungan dan parsing CSV dapat diuji langsung lewat `pytest`/`unittest` tanpa menjalankan server web Streamlit.

### 7.2 Kontrak Skema DataFrame Kanonis
Seluruh fungsi di `transmart_metrics.py` dan `insights.py` menerima DataFrame `df_transmart` dengan skema wajib berikut:

| Kolom | Tipe | Keterangan |
|---|---|---|
| `sale_id` | `str` / `int` | ID transaksi (untuk pengurutan `latest_unit_price` deterministik) |
| `transaction_date` | `datetime64[ns]` | Tanggal transaksi |
| `product_id` | `str` | Kode produk (`P001`..`P066`) |
| `product_name` | `str` | Nama produk terstandar |
| `category_name` | `str` | Kategori produk (`sweet bread`, `white bread`, dst.) |
| `branch_id` | `str` / `int` | Identitas cabang |
| `consignment_branch_name` | `str` | Nama cabang Transmart bersih (tanpa prefix kode) |
| `city` | `str` | Kota cabang (isi `"Tidak diketahui"` bila tidak tersedia pada unggahan flat) |
| `quantity` | `int` | Kuantitas terjual (`> 0`) |
| `unit_price` | `float` / `int` | Harga bersih diterima dari Transmart (`> 0`) |
| `unit_hpp` | `float` / `int` | HPP per unit (`> 0`) |
| `subtotal` | `float` / `int` | `quantity * unit_price` |
| `hpp_total` | `float` / `int` | `quantity * unit_hpp` |

Selain `df_transmart`, `data_loader.py` juga menyediakan `df_catalog_products` (`product_id`, `product_name`, `category_name`, `price`, `hpp`) dari `products.csv` & `product_categories.csv` agar dashboard selalu bisa mendeteksi **13 produk katalog** yang belum pernah terjual di Transmart (atau merujuk katalog aktif saat memakai CSV unggahan).

### 7.3 Alur Loader Lokal & Validasi Unggahan CSV (`services/data_loader.py`)
1. **Mode Default Lokal:**
   - Menentukan direktori dataset secara relatif terhadap lokasi file (`Path(__file__).resolve().parents[1] / "datasets" / "processed" / "relational"`), sehingga aman dijalankan dari root repo maupun dari dalam `data-science/`.
   - Memuat 7 tabel (`sale_items`, `sales`, `sales_channels`, `consignment_branches`, `consignment_partners`, `products`, `product_categories`), melakukan `left join` bertahap, memverifikasi `len(df_joined) == len(df_sale_items)`, menyaring `channel_kind == "CONSIGNMENT"` & `consignment_partner_name == "Transmart"`, serta mengonversi `transaction_date` ke `datetime64[ns]`.
2. **Mode Unggah 1 File CSV (Praktis untuk Owner/Penguji):**
   - Mendukung 2 format praktis:
     - **Format A (Pipeline Stage 2):** skema [`clean_transmart_transaction.csv`](../../datasets/raw/clean_transmart_transaction.csv) (`transaction_date`, `product_id`, `product_name`, `category`, `qty`, `price`, `hpp`, `branch_code`, opsional `city`).
     - **Format B (Joined Standard):** skema kanonis (`transaction_date`, `product_id`, `product_name`, `category_name`, `consignment_branch_name`, `quantity`, `unit_price`, `unit_hpp`, opsional `sale_id`, `city`, `subtotal`, `hpp_total`).
   - **Normalisasi Otomatis:**
     - Pemetaan alias kolom: `qty -> quantity`, `price -> unit_price`, `hpp -> unit_hpp`, `category -> category_name`.
     - Jika `consignment_branch_name` belum ada tetapi `branch_code` ada (format `"417 - Bintaro Jakarta - ZC"`), ekstrak bagian tengah sebagai `consignment_branch_name` dan gunakan `branch_code` sebagai `branch_id`.
     - Jika `sale_id` tidak ada, bentuk ID deterministik per `(consignment_branch_name, transaction_date)` setelah mengurutkan baris.
     - Jika `subtotal` / `hpp_total` tidak ada, hitung dari `quantity * unit_price` dan `quantity * unit_hpp`.
   - **Validasi Ketat & Fallback Aman:**
     - Tolak file kosong, ekstensi non-CSV, kolom wajib yang hilang, `transaction_date` gagal parsing, atau adanya nilai `<= 0` / `NaN` pada `quantity`, `unit_price`, `unit_hpp`.
     - Jika validasi gagal, tampilkan pesan `st.error` yang spesifik menyebut kolom/baris penyebabnya, dan **otomatis fallback ke dataset lokal default** agar dashboard tetap berjalan utuh.
   - **Tombol Unduh Contoh Template CSV:** Tersedia langsung di bawah komponen uploader sidebar agar pengguna tahu format tepat yang diterima.

---

## 8. Error Handling, Transparansi & Rencana Validasi

### 8.1 Matriks Error Handling

| Skenario Gangguan | Respons Sistem |
|---|---|
| File CSV unggahan tidak valid / kolom kurang / nilai `<= 0` | Tampilkan `st.error` dengan daftar kesalahan spesifik dan **fallback otomatis** ke dataset lokal default. |
| Kombinasi filter menghasilkan `0` baris | Tampilkan *empty state* informatif dengan saran klik *Reset Semua Filter*; lewati kalkulasi agregasi agar tidak terjadi error. |
| Rentang tanggal filter `< 2 × num_weeks × 7` hari pada Tab 2 (A2) | Tampilkan `st.warning` dengan durasi hari aktif vs syarat minimal, tetap jaga grafik tidak error pembagian nol. |
| Hanya `1` cabang terpilih pada Tab 4 (A3) | Tampilkan ranking 1 cabang + *drill-down* produk & tren mingguannya; ganti heatmap antarcabang dengan `st.info`. |
| Terdapat margin atau kuantitas `<= 0` pada CSV unggahan di Tab 3 (C2) | Peringatkan pengguna dan alihkan scatter plot dari `Log-Log` ke skala `Linear` secara otomatis. |
| Folder dataset lokal tidak ditemukan (salah environment) | Tampilkan `st.error` berisi path yang dicari serta instruksi menjalankan pipeline atau mengunggah CSV manual. |

### 8.2 Catatan Transparansi Wajib (Expander Footer)
1. Seluruh angka laba adalah **estimasi laba kotor** (`harga bersih Transmart - HPP`), bukan laba bersih aktual, karena HPP diasumsikan tetap serta belum memperhitungkan biaya operasional (tenaga kerja, listrik, kemasan tambahan, distribusi cabang) maupun retur di lapangan.
2. Harga bersih Transmart (`unit_price`) berada di kisaran `~71–72%` dari harga katalog (`products.price`).
3. Terdapat perbedaan kecil `-Rp 27.750` antara estimasi berbasis `latest_unit_price` (`Rp 53.968.746`) dan laba kotor historis (`Rp 53.996.496`) yang berasal dari 2 SKU dengan 2 tingkat harga (`P018` selisih `-Rp 57.750` & `P062` selisih `+Rp 30.000`).
4. Sebanyak `13` produk katalog tidak memiliki catatan transaksi Transmart pada periode `13 Jan – 1 Des 2026` sehingga tidak dapat dihitung margin Transmart aktualnya.
5. Pada A3, `Transmart Bekasi Juanda` (`3` pekan aktif / `15` hari) dan `Cilandak` (`5` pekan aktif) berstatus sampel pendek (`< 10` pekan aktif), serta beberapa cabang (`Tangerang City`, `Cempaka Putih`, `Mall Graha Cijantung`) tidak memiliki transaksi baru di akhir tahun sehingga keputusan stok perlu dikonfirmasi dengan kondisi pengiriman aktual.

### 8.3 Rencana Pengujian & Kriteria Lulus (`data-science/tests/test_dashboard_transmart.py`)

1. **Suite Rekonsiliasi Default vs Analisis 02 (`6/6 PASS`):**
   - **Data Loader:** `2.076` baris Transmart bersih, `0` null pada kolom wajib, rentang `2026-01-13` s.d. `2026-12-01`, `66` produk katalog (`53` aktif + `13` belum terjual).
   - **A1 (Pareto):** total `6.461` unit; Top 10 = `4.945` unit (`76,54%`); `cumulative_pct` menembus `80%` pada peringkat `12` (`P001 - Cranberry Cheese Sourdough`, `81,04%`); kumulatif akhir `100,00%`.
   - **A2 (4 Pekan ±25%):** `2026-10-07..2026-11-03` = `343` unit vs `2026-11-04..2026-12-01` = `403` unit (`+17,49%`); `20` produk aktif (`8` naik `> +25%`, `2` turun `< -25%`, `9` stabil, `1` baru muncul `P065`); `33` produk non-aktif; `0` nilai `inf`.
   - **C2 (Estimasi Laba Kotor & Kuadran):** omzet historis `Rp 94.979.796`, HPP `Rp 40.983.300`, estimasi laba kotor harga terbaru `Rp 53.968.746` vs historis `Rp 53.996.496` (selisih `-Rp 27.750` pada `P018` & `P062`); median kuantitas = `17` unit, median margin/unit = `Rp 24.869`; jumlah SKU per kuadran `K1=5`, `K2=23`, `K3=22`, `K4=3` (`P025`, `P030`, `P029`).
   - **A3 (Cabang & Top 5):** `9` cabang; total `6.461` unit & `Rp 94.979.796`; peringkat #1 `Transmart Cibubur` (`45` pekan aktif, `46,98` unit/pkn aktif, `Rp 609.234`/pkn aktif); `2` cabang sampel pendek (`Transmart Bekasi Juanda`, `Cilandak`); Top 5 `Kota Kasablanka` seluruhnya berkategori `white bread` (`P006`, `P010`, `P005`, `P009`, `P007`).
2. **Suite *Edge Case* & Upload CSV:**
   - Uji filter mode `Produk Harian Saja` (memastikan `cookies` dan `hampers` tersaring penuh).
   - Uji filter `0` baris, `1` cabang, dan rentang tanggal `< 56` hari.
   - Uji upload CSV valid format `clean_transmart_transaction.csv` (termasuk parsing `branch_code`), uji upload CSV kolom kurang, dan uji nilai negatif/nol (wajib ditolak validator dengan pesan jelas).
3. **Verifikasi Runtime & Visual Streamlit:**
   - Menjalankan `streamlit run data-science/dashboard/app.py` di browser dan memastikan seluruh 3 halaman navigasi, *Executive Pulse*, 4 tab Analisis 02, seluruh chart Plotly, filter global/lokal, dan tombol unduh CSV berjalan mulus tanpa error konsol maupun teks bertumpuk.
