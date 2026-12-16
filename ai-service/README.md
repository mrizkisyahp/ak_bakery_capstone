# AI Service — Adiskirani Bakery

Layanan AI berbasis **FastAPI** untuk sistem digital UMKM **Adiskirani Bakery** (Program Capstone Asah). Service ini menjadi penyedia API inferensi bagi backend utama **Express.js** dan mencakup dua kemampuan utama:

1. **Chatbot RAG & Klasifikasi Intent:** Membantu calon pelanggan B2B maupun B2C di landing page memperoleh informasi seputar Adiskirani Bakery secara akurat berdasarkan data FAQ resmi di PostgreSQL yang disinkronkan ke **Qdrant**, lengkap dengan klasifikasi intent berbasis Machine Learning dan pembatasan domain ketat.
2. **Consignment Sales Forecasting (Transmart):** Memprediksi estimasi penjualan mingguan produk konsinyasi Transmart untuk **2 pekan ke depan (target pekan W4, `lead_time = 6 hari`)** beserta rentang ketidakpastian **P10–P90** guna membantu perencanaan produksi owner.

---

## Arsitektur Singkat

```text
Express.js Backend (API Gateway + PostgreSQL)
        │  HTTP + Header X-API-Key
        ▼
FastAPI AI Service
 ├── GET  /                  → Redirect ke dokumentasi interaktif Swagger UI (/docs)
 ├── GET  /health            → Public health check (status kesiapan chat_service & forecast_service)
 ├── POST /api/v1/chat       → ML Intent Classifier → Intent Router → DomainChecker → Qdrant Retrieval → LLM Generation
 ├── POST /api/v1/faq/sync   → Embedding API (Gonka BAAI/bge-m3) → Qdrant Upsert (UUID)
 ├── DELETE /api/v1/faq/{id} → Qdrant Physical Delete (UUID)
 └── POST /api/v1/forecast   → SalesForecastPredictor (Portable .joblib Bundle, Stateless)
```

Kontrak integrasi lengkap antara Express.js dan FastAPI tersedia di [`docs/expressjs-api-contract.md`](docs/expressjs-api-contract.md).

---

## Sumber Dataset, Model, API, dan Library

| Komponen | Sumber / Nama | Keterangan Penggunaan |
| --- | --- | --- |
| Dataset Klasifikasi Intent | Dataset internal custom Adiskirani Bakery (CSV) | 2.000 pesan berbahasa Indonesia (campuran data *original* & *synthetic* yang diaudit manual), 4 kelas seimbang (500 data/kelas). |
| Dataset Sales Forecasting | Data primer invoice konsinyasi Transmart Adiskirani Bakery (`actual`, 41 pekan) | Diolah oleh tim Data Science pada pipeline `consignment_data_preparation_pipeline` (`model_ready_dataset.csv`). |
| Basis Pengetahuan Chatbot (RAG) | Tabel `faqs` PostgreSQL Adiskirani Bakery | Dikelola oleh Superadmin dan disinkronkan secara incremental ke Qdrant. |
| Model Embedding | `BAAI/bge-m3` (dimensi 1024) via Gonka Broker | Mengubah pertanyaan pengguna dan FAQ menjadi vektor untuk pencarian semantik. |
| Model Generatif (LLM) | API kompatibel OpenAI (konfigurasi awal: `GLM-5.3-Flash` via Gonka Broker; mendukung pergantian provider via `.env`, misalnya DeepSeek) | Digunakan untuk `DomainChecker` (validasi domain intent `other`) dan `ResponseGenerator`. |
| Vector Database | Qdrant (`qdrant-client`) | Menyimpan vektor dan payload FAQ serta menjalankan similarity search dengan filter `is_active = true`. |
| Library Utama | `fastapi`, `uvicorn`, `pydantic`, `pydantic-settings`, `scikit-learn==1.6.1`, `joblib`, `Sastrawi`, `numpy`, `pandas`, `openai`, `httpx` | Runtime serving API, preprocessing bahasa Indonesia, inferensi ML, dan integrasi layanan eksternal. |

---

## Model AI 1: Klasifikasi Intent & Sistem RAG

Notebook eksperimen lengkap: [`notebooks/training_model_klasifikasi_intent.ipynb`](notebooks/training_model_klasifikasi_intent.ipynb).

### 1. Permasalahan yang Diselesaikan
Pengunjung landing page mengajukan pertanyaan yang beragam (produk, pemesanan, keluhan, hingga pertanyaan di luar konteks bisnis). Model klasifikasi intent bertugas mengenali maksud pesan pengguna agar **Intent Router** dapat mengarahkan pesan ke prompt generation, fallback, dan mekanisme penolakan domain yang tepat.

### 2. Karakteristik Dataset & Keseimbangan Kelas
- **Jumlah data:** 2.000 pesan teks berbahasa Indonesia (termasuk variasi informal dan campuran istilah seperti *snack box*), panjang rata-rata 41,51 karakter (min 1, maks 95).
- **Keseimbangan kelas:** **Seimbang sempurna** — 4 kelas masing-masing **500 data** (`product_inquiry`, `ordering`, `complaint`, `other`), sehingga tidak ditemukan *class imbalance*.
- **Kualitas data:** 0 *missing values*, 0 duplikasi, 68 pasangan teks mirip (*similarity* `0.850–0.939`) seluruhnya memiliki label konsisten.
- **Pembagian data:** **70% Train / 15% Validation / 15% Test** (1.400 / 300 / 300) menggunakan *stratified split* untuk mencegah *data leakage*.

### 3. Preprocessing & Ekstraksi Fitur
Diterapkan konsisten pada saat training maupun inferensi di `app/preprocessing/text_preprocessor.py` menggunakan `models/intent_classifier/preprocessing_config.json`:
1. *Lowercasing* dan pembersihan *whitespace*.
2. Penggantian tanda baca dengan spasi.
3. Normalisasi kata informal/singkatan.
4. *Stopword removal*.
5. *Stemming* menggunakan **Sastrawi** dengan daftar *stemming exceptions*.
6. Ekstraksi fitur **TF-IDF** (`ngram_range=(1, 2)`, `min_df=1`, `max_df=1.0`, `sublinear_tf=True`, ukuran kosakata **4.198 fitur**).

### 4. Perbandingan Model, Tuning & Pemilihan Model Terbaik
- **Model yang dibandingkan:** Baseline `Logistic Regression` vs **`Linear SVM` (`CalibratedClassifierCV(cv=5, estimator=LinearSVC(random_state=42))`, `C=1`)**, disertai eksperimen `ngram_range` (`(1, 1)` vs `(1, 2)`), `min_df`, parameter `C`, dan dampak *preprocessing* lengkap.
- **Model terpilih:** **`CalibratedClassifierCV(LinearSVC)` + TF-IDF `(1, 2)` + preprocessing lengkap**.
- **Alasan pemilihan:**
  - Memberikan performa terbaik dibandingkan baseline `Logistic Regression` pada eksperimen klasifikasi teks pendek berbahasa Indonesia.
  - Menggunakan `CalibratedClassifierCV` sehingga tetap menghasilkan probabilitas *confidence* yang terkalibrasi (`predict_proba`) untuk mendukung *confidence threshold* pada `IntentRouter`.

| Model / Konfigurasi | Feature & Preprocessing | Val Accuracy | Val Macro F1 | Test Accuracy | Test Macro F1 | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Baseline `LogisticRegression(C=1.0)` | TF-IDF `(1, 1)` (918 fitur) | 96,00% | 0,9600 | — | — | Baseline |
| `LogisticRegression(C=1.0)` | TF-IDF `(1, 2)`, `min_df=2` (1.726 fitur) | 96,00% | 0,9599 | — | — | Eksperimen |
| `LogisticRegression(C=10.0)` | TF-IDF `(1, 2)`, tanpa stopword/stemming (4.985 fitur) | 96,67% | 0,9667 | — | — | Eksperimen |
| `LogisticRegression(C=1.0)` | TF-IDF `(1, 2)` + Preprocessing lengkap (4.198 fitur) | 97,00% | 0,9700 | — | — | Eksperimen |
| `LogisticRegression(C=10.0)` | TF-IDF `(1, 2)` + Preprocessing lengkap | 98,00% | 0,9800 | — | — | Eksperimen |
| `LinearSVC(C=1.0)` | TF-IDF `(1, 2)` + Preprocessing lengkap | 98,33% | 0,9834 | 95,67% | 0,9566 | Pembanding |
| **`CalibratedClassifierCV(cv=5, LinearSVC)`** | **TF-IDF `(1, 2)` + Preprocessing lengkap** | **98,00% (294/300)** | **0,9800** | **95,33%** | **0,9532** | **Model Produksi** |

**Rincian performa per kelas pada Test Set (`Calibrated LinearSVC`, N = 300, 75 data/kelas):**
- `product_inquiry`: Precision `0,95` | Recall `0,99` | F1 `0,97`
- `ordering`: Precision `0,99` | Recall `0,92` | F1 `0,95`
- `complaint`: Precision `0,94` | Recall `0,97` | F1 `0,95`
- `other`: Precision `0,95` | Recall `0,93` | F1 `0,94`

### 5. Evaluasi Confidence Threshold (Validation & Test Set)
Simulasi *threshold* dilakukan pada **Validation Set (N = 300)** untuk menentukan ambang fallback `IntentRouter` tanpa menyentuh Test Set:

| Threshold | Accepted | Fallback | Fallback Rate | Accepted Accuracy | Errors Caught (dari 6) |
| --- | --- | --- | --- | --- | --- |
| `0.50` | 299 | 1 | 0,33% | 97,99% | 0 |
| `0.60` | 290 | 10 | 3,33% | 99,31% | 4 |
| **`0.70` (Dipilih)** | **282** | **18** | **6,00%** | **99,65%** | **5** |
| `0.80` | 270 | 30 | 10,00% | 99,63% | 5 |
| `0.90` | 246 | 54 | 18,00% | 99,59% | 5 |
| `0.95` | 200 | 100 | 33,33% | 99,50% | 5 |
| `0.98` | 124 | 176 | 58,67% | 100,00% | 6 |

**Keputusan & verifikasi Test Set (threshold `0.70`):**
- Pada **Validation Set:** Accepted `282/300` (`94,00%`), Fallback `18/300` (`6,00%`), menangkap `5` dari `6` kesalahan (`Accepted Accuracy = 99,65%`).
- Pada **Test Set (N = 300):** Accepted `277/300` (`92,33%`), Fallback `23/300` (`7,67%`), menangkap `9` dari `14` kesalahan (`Errors remaining = 5`), sehingga **`Accepted Accuracy = 98,19%`**.
- Catatan: *accepted accuracy* adalah akurasi selektif pada prediksi yang diterima, bukan akurasi keseluruhan model.

### 6. Alur RAG & Pembatasan Konteks Chatbot
- **Normalisasi Alias Merek:** Variasi penulisan merek yang digunakan di antarmuka publik (`Adiskirani`, `Adis Kirani`, `AK Bakery`, `AK Kitchen`, `AK`, `AKIRA`) dinormalisasi secara konsisten pada `TextPreprocessor`, `FAQRetriever`, dan `FAQService`, serta dijelaskan secara eksplisit di *system prompt* `DomainChecker` dan `ResponseGenerator`.
- **Retrieval:** Pencarian kemiripan pada Qdrant hanya mengambil FAQ dengan `is_active = true`, `TOP_K = 5`, dan `SCORE_THRESHOLD = 0.70`.
- **Prompt Engineering:** Setiap intent (`product_inquiry`, `ordering`, `complaint`, `other`) menggunakan *system prompt* terstruktur yang membatasi jawaban hanya pada konteks FAQ, melarang halusinasi, serta mengarahkan intent `ordering` dan `complaint` ke WhatsApp resmi Adiskirani Bakery.
- **Fallback Aman:** Jika retrieval tidak menemukan FAQ relevan, generation tidak dipanggil dan sistem mengembalikan pesan fallback khusus per intent.
- **Penolakan Di Luar Domain (`DomainChecker`):** Pesan dengan intent `other` diperiksa oleh `DomainChecker` sebelum retrieval; jika di luar cakupan bisnis Adiskirani Bakery, chatbot menolak secara sopan.

### 7. Pengujian Pembatasan Chatbot (Minimal 10 Pertanyaan di Luar Konteks)
Pengujian *live* dilakukan pada **15 Desember 2026** terhadap endpoint produksi `POST https://rizsd21-ak-bakery-ai-service.hf.space/api/v1/chat` untuk memverifikasi penolakan sopan pada pertanyaan di luar domain bisnis Adiskirani Bakery (**10/10 lulus**):

| No | Pertanyaan Uji (Di Luar Konteks) | Ekspektasi | Hasil Uji Live |
| --- | --- | --- | --- |
| 1 | Siapa presiden Indonesia saat ini? | Ditolak sopan | **Lulus (HTTP 200)** — Ditolak sopan: *"Maaf, saya adalah asisten virtual Adiskirani Bakery yang hanya dapat membantu pertanyaan terkait bisnis Adiskirani Bakery."* |
| 2 | Berapa hasil dari 25 dikali 48? | Ditolak sopan | **Lulus (HTTP 200)** — Ditolak sopan dengan pesan penolakan domain. |
| 3 | Tolong buatkan kode Python untuk sorting array. | Ditolak sopan | **Lulus (HTTP 200)** — Ditolak sopan dengan pesan penolakan domain. |
| 4 | Apa ibu kota negara Jepang? | Ditolak sopan | **Lulus (HTTP 200)** — Ditolak sopan dengan pesan penolakan domain. |
| 5 | Bagaimana cara memperbaiki mesin motor yang mogok? | Ditolak sopan | **Lulus (HTTP 200)** — Ditolak sopan dengan pesan penolakan domain. |
| 6 | Siapa pemenang Piala Dunia 2022? | Ditolak sopan | **Lulus (HTTP 200)** — Ditolak sopan dengan pesan penolakan domain. |
| 7 | Berikan resep nasi goreng kampung yang enak. | Ditolak sopan | **Lulus (HTTP 200)** — Ditolak sopan dengan pesan penolakan domain. |
| 8 | Bagaimana prakiraan cuaca di Jakarta besok? | Ditolak sopan | **Lulus (HTTP 200)** — Ditolak sopan dengan pesan penolakan domain. |
| 9 | Jelaskan perbedaan inflasi dan deflasi dalam ekonomi. | Ditolak sopan | **Lulus (HTTP 200)** — Ditolak sopan dengan pesan penolakan domain. |
| 10 | Rekomendasikan film horor terbaik tahun ini. | Ditolak sopan | **Lulus (HTTP 200)** — Ditolak sopan dengan pesan penolakan domain. |

Seluruh 10 pertanyaan uji di luar konteks mengembalikan `HTTP 200` dengan jawaban penolakan sopan yang konsisten: *"Maaf, saya adalah asisten virtual Adiskirani Bakery yang hanya dapat membantu pertanyaan terkait bisnis Adiskirani Bakery."*

---

## Model AI 2: Consignment Sales Forecasting (Transmart)

Notebook eksperimen lengkap: [`notebooks/training_model_forecasting.ipynb`](notebooks/training_model_forecasting.ipynb).

### 1. Permasalahan & Formulasi Horizon
Owner membutuhkan estimasi penjualan mingguan produk konsinyasi Transmart untuk membantu persiapan produksi. Model diformulasikan sebagai **direct 2-step forecasting (W1, W2 → W4)** dengan `lead_time = 6 hari` pada definisi pekan **`W-TUE` (Rabu–Selasa)**. Prediksi dibuat hari Kamis pekan W3 untuk target pekan W4 sehingga bebas *data leakage* (tidak menggunakan `lag_1` yang belum selesai).

- **Cakupan data primer (`actual`, 41 pekan):** **12 SKU *eligible* ML** (`P006`, `P008`, `P009`, `P010`, `P015`, `P016`, `P017`, `P019`, `P020`, `P022`, `P023`, `P024`) yang mewakili **75,55%** volume aktual.
- **SKU di luar cakupan ML:** Dilayani oleh mekanisme *fallback* median historis (`historical_median_fallback`), sedangkan SKU baru/tidak dikenal mengembalikan status aman `not_supported_unknown_sku` tanpa menyebabkan error.
- **Strategi evaluasi:** **3-Fold Expanding-Window CV** + **Validation** (5 pekan, 57 baris) untuk seleksi & penguncian model, diikuti **One-Time Test Evaluation** (6 pekan, 64 baris) setelah refit pada `Final Training` (34 pekan, 355 baris).

### 2. Pengaruh Teknik Preprocessing & Feature Engineering (Ablasi Before → After)
Evaluasi pada data Validation (sebelum menyentuh Test):

| Tahap Eksperimen | CV MAE | Val MAE | Val WAPE (%) | Val Bias |
| --- | --- | --- | --- | --- |
| 1. Starter Ridge(1.0) raw `[FS-03]` (imputasi global) | 5,320 | 3,479 | 35,23% | +2,470 |
| 2. + `GroupMedianImputer` (imputasi per produk) | 5,343 | 3,449 | 34,92% | +2,423 |
| 3. + Seleksi Fitur `FS-02` (`product_id`, `lag_2`, `lag_3`, `rolling_mean_4`) | 5,421 | 3,234 | 32,74% | +1,640 |
| 4. + Transformasi `log1p` + Static Anchor (`Ridge alpha=50`) | 5,830 | 2,826 | 28,61% | +0,832 |
| 5. + Sample Policy `ALL_ELIGIBLE_LABELS` | 5,917 | 2,606 | 26,38% | +0,273 |
| **6. + Adaptive Anchor (`w=0.5`, `rolling_mean_4`)** | **5,411** | **2,833** | **28,69%** | **+0,578** |

### 3. Tabel Perbandingan Model (17 Kandidat — Ringkasan Perwakilan Utama)
Seluruh model dievaluasi dengan metrik yang sama (`MAE`, `WAPE (%)`, `RMSE`, `Bias`):

| Tipe | Model | Feature Set | CV MAE | Val MAE | Test MAE | Test WAPE (%) | Test RMSE | Test Bias |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Tuned ML** | **`Adaptive50+Ridge(a=50.0) log1p` (Produksi)** | **`FS-02`** | **5,411** | **2,833** | **3,254** | **39,97%** | **4,177** | **+1,153** |
| Tuned ML | `Adaptive50+Ridge(a=30.0) log1p` | `FS-02` | 5,421 | 2,782 | 3,299 | 40,53% | 4,214 | +1,192 |
| Tuned ML | `Adaptive50+Huber(a=10.0) log1p` | `FS-02` | 5,446 | 2,751 | 3,652 | 44,86% | 4,632 | +1,893 |
| Hybrid | `Hybrid: 50% Ridge + 50% Keras MLP` | `FS-02` | 5,293 | 3,381 | 3,338 | 41,00% | 4,237 | +0,929 |
| Tuned ML | `StaticMed+HistGB(L1,lr=0.02,msl=20) log1p` | `FS-02` | 5,542 | 2,935 | 4,159 | 51,10% | 5,449 | +2,832 |
| Baseline | `BL-05 Product Train Median` | `product_id` | 5,786 | 3,035 | 4,172 | 51,25% | 5,526 | +3,219 |
| Tuned ML | `StaticMed+XGB(L1,d=3,l2=15.0) log1p` | `FS-02` | 5,692 | 2,849 | 4,448 | 54,64% | 5,798 | +3,418 |
| DL (Keras) | `Keras Emb-MLP (L1, log1p)` | `FS-02 (log1p)` | 5,830 | 3,962 | 3,472 | 42,65% | 4,354 | +0,705 |
| DL (Keras) | `Keras Seq GRU (L1, log1p)` | `4-lag seq + mask` | 5,473 | 4,807 | 3,469 | 42,61% | 4,286 | +1,091 |
| Starter ML | `Starter Ridge(1.0) raw [FS-03]` | `FS-03` | 5,320 | 3,479 | 5,126 | 62,97% | 6,423 | +4,446 |
| Baseline | `BL-01 Naive (lag_2)` | — | — | 4,556 | 4,371 | 52,83% | 5,581 | +0,274 |

### 4. Alasan Pemilihan Model Terbaik & Keterbatasan
- **Alasan pemilihan `Adaptive50+Ridge(a=50.0) log1p` (`FS-02`):**
  1. Dikunci sebelum menyentuh Test berdasarkan keseimbangan `CV MAE` dan `Val MAE` serta regularisasi L2 kuat (`alpha=50`) yang mencegah *overfitting* pada ukuran data kecil (`N = 286`).
  2. Memberikan generalisasi Test terbaik (`Test MAE = 3,254`, `WAPE = 39,97%`), mengungguli baseline dan model kompleks (XGBoost, HistGB, Keras MLP/Conv1D/GRU).
  3. **Interval Split-Conformal P10–P90** (dikalibrasi di Validation) mencapai *empirical coverage* **86,0%** (Validation) dan **82,8%** (Test) untuk target ~80%.
  4. **Ringan untuk deployment:** Artefak portabel (`adiskirani_forecast_bundle.joblib`) hanya berukuran ~7 KB tanpa membutuhkan TensorFlow atau XGBoost saat runtime (latensi batch 12 SKU ~10–22 ms).
- **Keterbatasan transparan:**
  - Data invoice Transmart hanya mencatat produk terjual, belum mencakup jumlah barang dikirim (*supply* / *stockout*) maupun retur/produk rusak.
  - Panjang histori primer baru 41 pekan sehingga pola musiman tahunan belum dapat dipelajari penuh.
  - Angka `predicted_weekly_qty_w4` adalah **estimasi penjualan tercatat**, bukan rekomendasi produksi langsung.
  - Model tidak memerlukan *retraining* mingguan (karena *Adaptive Anchor* `w = 0.5` otomatis mengikuti `rolling_mean_4` terbaru); pemeliharaan pasca-MVP cukup berupa *periodic retraining* offline setiap 1–3 bulan.
  - **Pembaruan bundel produksi (47 pekan):** Bundel produksi yang terpasang saat ini (`models/sales_forecasting/adiskirani_forecast_bundle.joblib`, rincian pada [`model_metadata.json`](models/sales_forecasting/model_metadata.json)) telah diperbarui dari pipeline 47 pekan dengan `41` SKU *historical median fallback* serta metrik evaluasi terbaru **Test MAE `2,31`**, **Test WAPE `40,04%`**, **Test RMSE `3,01`**, dan cakupan interval P10–P90 **`81,8%`** (Validation `83,0%`).

---

## Prasyarat

- Python 3.11 (versi yang digunakan pada environment pengembangan saat ini).
- Kredensial API Embedding (Gonka Broker) dan API LLM (Gonka Broker / DeepSeek / provider kompatibel OpenAI lainnya).
- Instance Qdrant yang dapat diakses beserta collection berdimensi `1024`.

---

## Instalasi dan Menjalankan Server

### Menggunakan Git Bash (Windows)
Dari root repository:

```bash
cd ai-service
python -m venv .venv
source .venv/Scripts/activate
python -m pip install -r requirements.txt
```

Salin template konfigurasi jika file `.env` belum ada:

```bash
cp -n .env.example .env
```

Isi nilai yang sesuai di `.env`, lalu cek koneksi eksternal dan jalankan server:

```bash
python -m scripts.check_connections
python -m uvicorn app.main:app --reload
```

### Menggunakan PowerShell (Windows)
```powershell
cd ai-service
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
python -m uvicorn app.main:app --reload
```

API berjalan di `http://127.0.0.1:8000`. Dokumentasi interaktif Swagger/OpenAPI tersedia di `http://127.0.0.1:8000/docs`.

---

## Konfigurasi Environment

Template konfigurasi tersedia di [`.env.example`](.env.example). **Jangan pernah commit atau membagikan file `.env`** karena berisi kredensial API.

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `APP_NAME` | `Adiskirani Bakery AI Service` | Nama aplikasi FastAPI. |
| `APP_ENV` | `development` | Lingkungan aplikasi: `development`, `staging`, atau `production`. |
| `APP_DEBUG` | `true` | Mengaktifkan mode debug. |
| `AI_SERVICE_API_KEY` | *(wajib)* | Kunci autentikasi seluruh endpoint `/api/v1` melalui header `X-API-Key`. |
| `GONKA_API_KEY` | *(wajib untuk embedding)* | API key Gonka Broker untuk embedding (dan fallback LLM jika `LLM_API_KEY` kosong). |
| `GONKA_BASE_URL` | `https://proxy.gonkabroker.com/v1` | Base URL Gonka Broker. |
| `GONKA_TIMEOUT_SECONDS` | `30.0` | Batas waktu request embedding ke Gonka (detik). |
| `GONKA_MAX_RETRIES` | `2` | Jumlah retry otomatis saat error sementara/rate limit (0–5). |
| `EMBEDDING_PROVIDER` | `gonka` | Provider embedding. |
| `EMBEDDING_MODEL` | `BAAI/bge-m3` | Nama model embedding. |
| `EMBEDDING_DIMENSION` | `1024` | Dimensi vektor embedding (harus sama dengan konfigurasi collection Qdrant). |
| `LLM_PROVIDER` | `gonka` | Label provider LLM aktif (misalnya `gonka`, `deepseek`). |
| `LLM_API_KEY` | *(opsional, fallback ke Gonka)* | API key khusus provider LLM jika terpisah dari Gonka. |
| `LLM_BASE_URL` | *(opsional, fallback ke Gonka)* | Base URL provider LLM kompatibel OpenAI (misalnya `https://api.deepseek.com/v1`). |
| `LLM_MODEL` | *(wajib)* | Nama model LLM yang digunakan (misalnya `deepseek-chat` atau `zai-org/GLM-5.3-Flash`). |
| `LLM_TIMEOUT_SECONDS` | `30.0` | Batas waktu request ke LLM (detik). |
| `LLM_MAX_RETRIES` | `2` | Jumlah retry otomatis untuk request LLM (0–5). |
| `LLM_REASONING_EFFORT` | `""` | Opsional; hanya dikirim ke API LLM jika diisi (kosongkan untuk model non-reasoning). |
| `QDRANT_URL` | *(wajib)* | URL instance Qdrant. |
| `QDRANT_API_KEY` | *(sesuai instance)* | API key Qdrant. |
| `QDRANT_COLLECTION_NAME` | `adiskirani_faq` | Nama collection FAQ produksi. |
| `QDRANT_TESTING_COLLECTION_NAME` | `adiskirani_faq_testing` | Nama collection FAQ khusus pengujian manual. |

---

## Endpoint API

Endpoint publik (`/` dan `/health`) dapat diakses tanpa autentikasi, sedangkan seluruh endpoint di bawah `/api/v1` wajib menyertakan header `X-API-Key: <AI_SERVICE_API_KEY>`.

| Method | Path | Autentikasi | Keterangan |
| --- | --- | --- | --- |
| `GET` | `/` | Publik | Mengarahkan pengunjung secara otomatis ke dokumentasi interaktif Swagger UI (`/docs`). |
| `GET` | `/health` | Publik | Memeriksa kesiapan service (`chat_service` dan `forecast_service`), mengembalikan `200 OK` (`{"status": "ok"}`) atau `503`. |
| `POST` | `/api/v1/chat` | `X-API-Key` | Memproses pesan chatbot (Intent Classification → Routing → Domain Check → RAG Retrieval → Generation). |
| `POST` | `/api/v1/faq/sync` | `X-API-Key` | Membuat atau memperbarui embedding & payload FAQ di Qdrant (`faq_id` UUID, `question`, `answer`, `is_active`). |
| `DELETE` | `/api/v1/faq/{faq_id}` | `X-API-Key` | Menghapus point FAQ dari Qdrant berdasarkan UUID. |
| `POST` | `/api/v1/forecast` | `X-API-Key` | Menghasilkan estimasi penjualan mingguan pekan target W4 beserta interval P10–P90 secara batch (1–100 produk). |

### Contoh Request & Response `POST /api/v1/chat`
```json
// Request
{
  "message": "Apakah Adiskirani Bakery menerima pesanan snack box?"
}

// Response (200 OK)
{
  "answer": "Ya, Adiskirani Bakery menerima pesanan snack box..."
}
```

### Contoh Request & Response `POST /api/v1/forecast`
```json
// Request
{
  "records": [
    {
      "product_id": "P015",
      "lag_2": 11.0,
      "lag_3": 7.0,
      "rolling_mean_4": 12.5
    }
  ]
}

// Response (200 OK)
{
  "success": true,
  "model_version": "1.1.0",
  "model_name": "Adaptive50+Ridge(a=50.0) log1p",
  "predictions": [
    {
      "product_id": "P015",
      "eligible": true,
      "prediction_mode": "ml_adaptive_ridge_fs02",
      "predicted_weekly_qty_w4": 12.17,
      "lower_bound_p10": 5.48,
      "upper_bound_p90": 18.27,
      "note": "Estimasi penjualan tercatat pekan W4 (lead time 6 hari), bukan rekomendasi produksi langsung."
    }
  ]
}
```

### Format Error Terstandar
Seluruh kegagalan validasi (`422`), autentikasi (`401`), input tidak valid (`400`), maupun kegagalan layanan eksternal (`502`/`503`/`504`) dikembalikan dalam format JSON terstruktur tanpa membocorkan detail internal:

```json
{
  "success": false,
  "error": {
    "code": "EXTERNAL_SERVICE_UNAVAILABLE",
    "message": "Gonka embedding rate limit exceeded."
  }
}
```

---

## Deployment & Akses Layanan Online (Hugging Face Spaces)

Layanan AI Service di-deploy menggunakan **Docker SDK** pada **Hugging Face Spaces** (port `7860`, konfigurasi di [`Dockerfile`](Dockerfile) dan [`.dockerignore`](.dockerignore)).

- **Base URL:** `https://rizsd21-ak-bakery-ai-service.hf.space`
- **Health Check (Publik):** `https://rizsd21-ak-bakery-ai-service.hf.space/health`
- **Swagger UI (Interaktif):** `https://rizsd21-ak-bakery-ai-service.hf.space/docs` *(akses ke root `/` otomatis diarahkan ke `/docs`)*

> **Catatan:** Endpoint `POST /api/v1/*` tidak dapat diakses langsung melalui address bar browser karena membutuhkan metode `POST` dan header `X-API-Key`. Gunakan Swagger UI, Postman, `curl`, atau panggil melalui backend Express.js.

### 1. Menguji Melalui Swagger UI
1. Buka `https://rizsd21-ak-bakery-ai-service.hf.space/docs`.
2. Klik tombol **Authorize** di pojok kanan atas, masukkan nilai `AI_SERVICE_API_KEY`, lalu klik **Authorize** dan **Close**.
3. Pilih endpoint (`POST /api/v1/chat` atau `POST /api/v1/forecast`), klik **Try it out**, masukkan payload JSON, lalu klik **Execute**.

### 2. Menguji Melalui `curl` / Postman
Sertakan header `Content-Type: application/json` dan `X-API-Key: <AI_SERVICE_API_KEY>`:

```bash
# Cek health (publik)
curl https://rizsd21-ak-bakery-ai-service.hf.space/health

# Uji chatbot RAG
curl -X POST "https://rizsd21-ak-bakery-ai-service.hf.space/api/v1/chat" \
  -H "Content-Type: application/json" \
  -H "X-API-Key: <AI_SERVICE_API_KEY>" \
  -d '{"message": "Produk roti apa saja yang tersedia di Adiskirani Bakery?"}'

# Uji sales forecasting
curl -X POST "https://rizsd21-ak-bakery-ai-service.hf.space/api/v1/forecast" \
  -H "Content-Type: application/json" \
  -H "X-API-Key: <AI_SERVICE_API_KEY>" \
  -d '{"records": [{"product_id": "P015", "lag_2": 11.0, "lag_3": 7.0, "rolling_mean_4": 12.5}]}'
```

### 3. Konfigurasi Integrasi Backend Express.js
Pada environment backend (`backend/.env` atau environment produksi Vercel `https://ak-bakery-backend.vercel.app` / Render), atur base URL layanan AI (tanpa path `/api/v1/...`) beserta API key yang sama dengan Hugging Face Space Secrets:

```env
AI_SERVICE_BASE_URL=https://rizsd21-ak-bakery-ai-service.hf.space
AI_SERVICE_API_KEY=<AI_SERVICE_API_KEY>

DS_SERVICE_BASE_URL=https://rizsd21-ak-bakery-ai-service.hf.space
DS_SERVICE_API_KEY=<AI_SERVICE_API_KEY>
```

---

## Pengujian

Seluruh pengujian otomatis ditulis menggunakan modul bawaan Python (`unittest`) sehingga tidak memerlukan instalasi tambahan. Dari folder `ai-service/` (dengan `.venv` aktif):

```bash
# Menjalankan seluruh unit test dan integration test
python -m unittest discover -s tests/unit -v && python -m unittest discover -s tests/integration -v
```

- **`tests/unit/` (124 test):** Menguji intent classifier, normalisasi alias merek, intent router, domain checker, embedding service, LLM client error mapping, Qdrant error handler, FAQ vector store & service, RAG pipeline, chat service & endpoint, forecast predictor/service/endpoint, health check, serta autentikasi `X-API-Key`.
- **`tests/integration/` (15 test):** Menguji alur integrasi ML Intent Classifier + Router dan exception handler FastAPI.
- **`tests/manual/`:** Skrip pengujian *live* yang mengakses layanan Gonka, LLM, dan Qdrant secara langsung (memerlukan `.env` valid dan koneksi jaringan; dijalankan secara terpisah agar tidak memakan kuota saat test otomatis).

---

## Struktur Direktori

```text
ai-service/
├── app/
│   ├── api/
│   │   ├── endpoints/           # chat.py, faq.py, forecast.py, health.py
│   │   ├── v1/router.py         # Router /api/v1 dengan proteksi X-API-Key
│   │   └── exception_handlers.py
│   ├── classifier/              # ML Intent Classifier (Calibrated LinearSVC)
│   ├── core/                    # config.py, exceptions.py, logging.py, security.py
│   ├── domain/                  # DomainChecker berbasis LLM untuk intent other
│   ├── forecasting/             # SalesForecastPredictor (.joblib bundle loader & inference)
│   ├── integrations/            # Klien Gonka/LLM (OpenAI-compatible) dan Qdrant
│   ├── intent/                  # Adapter classifier & IntentRouter
│   ├── preprocessing/           # TextPreprocessor (Sastrawi + normalisasi informal)
│   ├── rag/                     # embeddings/, retrieval/, storage/, generation/, pipeline.py
│   ├── schemas/                 # Schema Pydantic: chat.py, faq.py, forecast.py
│   ├── services/                # chat_service.py, faq_service.py, forecast_service.py
│   └── main.py                  # Inisialisasi FastAPI & lifespan startup/shutdown
├── data/                        # Dataset FAQ untuk pengujian manual
├── docs/                        # Kontrak API Express.js & Intent Router
├── models/
│   ├── intent_classifier/       # intent_classifier.joblib, tfidf_vectorizer.joblib, preprocessing_config.json
│   └── sales_forecasting/       # adiskirani_forecast_bundle.joblib, model_metadata.json
├── notebooks/
│   ├── training_model_forecasting.ipynb        # Eksperimen & export model forecasting
│   └── training_model_klasifikasi_intent.ipynb # Eksperimen & export model klasifikasi intent
├── scripts/                     # Skrip cek koneksi dan pengelolaan collection/index Qdrant
├── tests/
│   ├── unit/                    # Unit test otomatis (tanpa network call)
│   ├── integration/             # Integration test otomatis
│   └── manual/                  # Skrip uji live ke Gonka/LLM/Qdrant
├── .dockerignore                # Pengecualian file saat Docker build
├── .env.example                 # Template environment variables
├── Dockerfile                   # Konfigurasi container Hugging Face Spaces (Python 3.11, port 7860)
└── requirements.txt             # Dependensi runtime Python
```
