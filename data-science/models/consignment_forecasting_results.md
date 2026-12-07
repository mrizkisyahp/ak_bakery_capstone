# Eksperimen forecasting konsinyasi Transmart

Eksperimen historis untuk 14 produk. Targetnya adalah unit yang tercatat per produk, dijumlahkan dari seluruh cabang, satu pekan ke depan.

## Data dan asumsi

- Kalender Senin–Minggu berdasarkan tanggal order. Waktu prediksi adalah Minggu pukul 23.59.59 WIB sebelum pekan target.
- Tanggal invoice menjadi perkiraan waktu ketersediaan. Fitur memakai volume dari invoice yang sudah terbit sampai batas itu. Ketersediaan dan kelengkapan laporan aktual masih perlu dikonfirmasi.
- Label memakai invoice sampai tujuh hari setelah akhir pekan target. Ini asumsi untuk simulasi pembaruan model. Ada 0 baris invoice kandidat yang terbit melewati batas label.
- Kalender memiliki 574 baris dan 483 target tercatat. Pekan batas dan target kosong dikeluarkan dari penilaian utama. Minggu batas terakhir tetap diprediksi dalam holdout.
- Validasi berjalan 13 putaran dari 2026-06-01 sampai 2026-08-24. Holdout mencakup 8 pekan mulai 2026-08-31 sampai 2026-10-19. Model dilatih ulang setiap putaran dengan histori dan label yang sudah tersedia.
- Versi paket adalah pandas 3.0.3, scikit-learn 1.9.0, dan XGBoost 3.4.1.

## Ketersediaan fitur pada waktu prediksi

| Periode | Target tercatat | Lag 1 tersedia | Lag 2 tersedia | Rata-rata 4 pekan tersedia |
| --- | --- | --- | --- | --- |
| Semua | 466 | 426 | 411 | 395 |
| Validasi | 179 | 178 | 176 | 177 |
| Holdout | 89 | 86 | 85 | 85 |

## Validasi berdasarkan urutan waktu

Set A memakai ID produk, lag 1, dan lag 2. Set B menambah rata-rata empat pekan. Set C menambah jumlah nilai tersedia dan dua penanda lag kosong. Ridge mengisi fitur kosong dengan median data pelatihan tiap putaran. XGBoost menerima fitur kosong.

| Model | Target sama | MAE | WAPE (%) | Prediksi tersedia | Baris kalender | Target terukur | Target tercatat |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Ridge A | 176 | 4.8 | 37.55 | 181 | 182 | 178 | 179 |
| Ridge B | 176 | 4.84 | 37.88 | 181 | 182 | 178 | 179 |
| Ridge C | 176 | 4.86 | 38.04 | 181 | 182 | 178 | 179 |
| XGBoost C | 176 | 4.87 | 38.09 | 181 | 182 | 178 | 179 |
| XGBoost B | 176 | 4.88 | 38.19 | 181 | 182 | 178 | 179 |
| XGBoost A | 176 | 4.94 | 38.64 | 181 | 182 | 178 | 179 |
| Catatan terbaru | 176 | 5.33 | 41.71 | 182 | 182 | 179 | 179 |
| Naif lag 1 | 176 | 5.33 | 41.71 | 181 | 182 | 178 | 179 |
| Rata-rata 4 pekan | 176 | 5.47 | 42.82 | 180 | 182 | 177 | 179 |

Pilihan berdasarkan MAE validasi adalah **Ridge A**. Jika MAE seri, pilih model dengan cakupan validasi lebih luas. Pembanding sederhana terbaik adalah **Catatan terbaru**. Model ML terbaik adalah **Ridge A**. Holdout memakai dua konfigurasi yang dipilih dari validasi.

## Evaluasi holdout

MAE adalah rata-rata selisih absolut dalam unit. WAPE adalah jumlah selisih absolut dibagi total unit aktual. Error dihitung pada target yang sama. Cakupan dilaporkan terpisah lewat jumlah prediksi dan target terukur.

| Model | Target sama | MAE | WAPE (%) | Prediksi tersedia | Baris kalender | Target terukur | Target tercatat |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Catatan terbaru | 89 | 3.89 | 49.5 | 112 | 112 | 89 | 89 |
| Ridge A | 89 | 3.73 | 47.48 | 112 | 112 | 89 | 89 |

### Error per produk

| Produk | Target tercatat | Target sama | MAE Catatan terbaru | MAE Ridge A |
| --- | --- | --- | --- | --- |
| P005 | 6 | 6 | 1.67 | 2.34 |
| P006 | 5 | 5 | 2.6 | 2.61 |
| P008 | 3 | 3 | 1.33 | 3.22 |
| P009 | 6 | 6 | 2.0 | 2.13 |
| P010 | 6 | 6 | 2.17 | 2.01 |
| P015 | 7 | 7 | 5.14 | 5.45 |
| P016 | 7 | 7 | 3.14 | 3.14 |
| P017 | 7 | 7 | 5.86 | 4.99 |
| P019 | 7 | 7 | 3.86 | 3.79 |
| P020 | 7 | 7 | 4.0 | 3.88 |
| P021 | 7 | 7 | 5.43 | 4.6 |
| P022 | 7 | 7 | 4.71 | 4.9 |
| P023 | 7 | 7 | 4.86 | 4.05 |
| P024 | 7 | 7 | 5.0 | 3.82 |

Hasil mengukur ketepatan terhadap volume tercatat. Cakupan laporan cabang belum bisa dipastikan dari CSV. Karena 14 produk dipilih setelah melihat histori penuh, hasil holdout ini merupakan evaluasi retrospektif.

## Reproduksi

Jalankan dari folder `data-science` memakai interpreter yang memiliki pandas, NumPy, scikit-learn, dan XGBoost.

```bash
python models/consignment_forecasting_experiment.py
```
