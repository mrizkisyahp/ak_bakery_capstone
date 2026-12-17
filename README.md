# Sistem Digital Adiskirani Bakery (AK)

> **Capstone Project — Program Asah 2026**  
> Diselenggarakan oleh **Dicoding Indonesia** didukung oleh **GoTo**.

---

## 📌 Ringkasan Proyek

**Adiskirani Bakery (AK)** adalah UMKM produsen roti dan kue yang telah beroperasi selama lebih dari 5 tahun dengan 5 karyawan. Saat ini AK berfokus pada pasar **B2B** (konsinyasi Transmart di beberapa lokasi dan pengadaan snack box acara/bazar pemerintah/perusahaan) serta kanal **B2C** (pesanan langsung via WhatsApp dan platform pesan-antar makanan online).

Sistem digital ini dibangun untuk menyelesaikan 3 permasalahan utama operasional AK:
1. **Belum Ada Landing Page Portofolio & Katalog:** Membangun media kredibilitas B2B dan katalog interaktif B2C yang terhubung ke narahubung WhatsApp serta dilengkapi chatbot cerdas berbasis AI.
2. **Pencatatan Keuangan Masih Manual:** Digitalisasi pencatatan arus kas (pemasukan & pengeluaran) dan pencatatan transaksi langsung per kasir/SPG saat event bazar dengan estimasi laba bersih.
3. **Belum Ada Dashboard Analitik Bisnis:** Menyediakan visualisasi metrik performa penjualan per kanal dan prediksi penjualan produk untuk pemilik usaha.

---

## 👥 Struktur Tim Capstone (6 Anggota)

Proyek ini dikembangkan secara kolaboratif oleh 3 learning path:

| Divisi | Peran & Tanggung Jawab | Folder Kerja |
|---|---|---|
| **AI Full-Stack Developer** (2 orang) | Membangun antarmuka web modern, sistem backend REST API, autentikasi, validasi data, dan deployment. | `frontend/` & `backend/` |
| **Next-Gen AI Engineer** (2 orang) | Mengembangkan model NLP/RAG untuk Chatbot interaktif, klasifikasi intent, pelatihan model *forecasting*, dan serving API. | `ai-service/` & `model-dev/` |
| **Data Science Specialist** (2 orang) | Melakukan ekstraksi & *data wrangling* data primer UMKM (11 tabel relasional), analisis bisnis 3 domain (`Q-01`–`Q-09`), dashboard interaktif Streamlit, serah-terima metrik web, serta *feature engineering* dataset *forecasting* anti-*leakage*. | `data-science/` |

---

## 🏗️ Struktur Repositori (Monorepo)

```text
ak_bakery_capstone/
├── frontend/                 # [Full-Stack] Web UI berbasis Next.js (Turbopack) & Tailwind CSS
│   ├── app/                  # App Router Next.js
│   ├── public/               # Asset statis, logo, & gambar produk
│   └── package.json
│
├── backend/                  # [Full-Stack] RESTful API berbasis Express.js & PostgreSQL
│   ├── src/
│   │   ├── config/           # Koneksi database Neon PostgreSQL
│   │   ├── controllers/      # HTTP request/response handlers
│   │   ├── services/         # Business logic & query data
│   │   ├── routes/           # URL routing (/api/v1/...)
│   │   ├── middlewares/      # Error handler & Joi validation middleware
│   │   └── utils/            # Standard response & error helper
│   ├── scripts/              # Script inisialisasi tabel database (init-db.js)
│   └── vercel.json           # Konfigurasi deployment serverless Vercel
│
├── ai-service/               # [Next-Gen AI] Service model NLP, RAG, dan API serving (FastAPI/Flask)
│   ├── app/                  # REST API serving model
│   ├── rag/                  # Pipeline RAG, embedding, dan vector database
│   ├── notebooks/            # Eksperimen model & evaluasi metrik
│   └── requirements.txt
│
├── model-dev/                # [Next-Gen AI] Eksperimen & artefak model forecasting (.joblib, benchmark)
│
├── data-science/             # [Data Science] Pipeline ETL, analisis bisnis, dashboard, & dataset forecasting
│   ├── pipelines/            # Ekstraksi PDF (PyMuPDF), cleaning, skema relasional, & feature engineering
│   ├── datasets/             # Data primer mentah, staging bersih, 11 tabel relasional, & dataset forecasting
│   ├── notebooks/            # Analisis 9 pertanyaan bisnis (Transmart, Event, Pengeluaran) & eksplorasi forecasting
│   ├── dashboard/            # Dashboard visualisasi interaktif Streamlit (4 halaman, Light/Dark Mode)
│   ├── tests/                # 50 uji otomatis dashboard & rekonsiliasi data (pytest)
│   ├── assets/               # Screenshot dashboard (Light Mode)
│   ├── README.md             # Dokumentasi lengkap track Data Science
│   └── requirements.txt
│
├── .gitignore
└── README.md
```

---

## 🛠️ Tech Stack

- **Frontend:** Next.js 16 (App Router, Turbopack), Tailwind CSS, Axios, Lucide React
- **Backend:** Node.js, Express.js 5, Joi Schema Validation, CORS, Dotenv, PG (PostgreSQL client)
- **Database:** PostgreSQL di [Neon.tech](https://neon.tech) (Serverless Cloud Database)
- **AI & Data Science:** Python, FastAPI, Streamlit, Plotly, Pandas, PyMuPDF, Scikit-Learn, Pytest
- **Deployment Plan:** Vercel (Frontend & Backend), Neon.tech (PostgreSQL), Hugging Face Spaces (AI Service), & Streamlit Community Cloud (DS Dashboard)

---

## 📊 Ringkasan Modul Data Science

Seluruh analisis dan dataset pada folder [`data-science/`](data-science/README.md) menggunakan **100% data primer operasional UMKM Adiskirani Bakery** (tanpa data dummy):

- **Pipeline ETL & 11 Tabel Relasional:** Ekstraksi otomatis `258/258` PDF invoice konsinyasi Transmart (`PyMuPDF` + manifest SHA-256), pembersihan rekap Event/bazar & *Cash Book* pengeluaran dengan *Quality Gate* otomatis → menghasilkan 11 tabel relasional acuan skema database (`639` transaksi penjualan, `2.463` item, `152` pengeluaran).
- **Analisis 9 Pertanyaan Bisnis (`Q-01`–`Q-09`):** Menjawab prioritas produksi Pareto, tren mingguan 4 pekan, estimasi laba kotor 4 kuadran, performa 9 cabang Transmart, peringkat Event bazar, kontribusi 11 kategori lintas kanal, serta Pareto & siklus arus kas pengeluaran.
- **Dashboard Interaktif & Integrasi Web:** Dashboard Streamlit 4 halaman (**50/50 uji `pytest` PASS**, live di [adiskiranibakerydashboard.streamlit.app](https://adiskiranibakerydashboard.streamlit.app/)) dilengkapi filter, unggah CSV, unduh laporan, dan *what-if simulator*. Spesifikasi metrik DS juga telah diserahkan dan diintegrasikan bersama tim Full-Stack ke panel pemilik usaha (`/superadmin`).
- **Dataset Forecasting Anti-Leakage:** Panel mingguan `W-TUE` (`model_ready_dataset.csv`, `564 × 25`, `12` SKU *eligible*), kamus data `25` kolom, `7` paket fitur (`FS-01`–`FS-07`), serta split kronologis anti-*leakage* (`lead_time = 6` hari) yang digunakan tim Gen AI untuk pelatihan dan serving model prediksi.

> Dokumentasi lengkap, 4 screenshot dashboard (Light Mode), ringkasan insight, kamus data, dan panduan reproduksi tersedia di **[`data-science/README.md`](data-science/README.md)**.

---

## 🚀 Panduan Menjalankan Proyek Secara Lokal

### 1. Menjalankan Backend (Express.js)
```bash
# 1. Masuk ke folder backend
cd backend

# 2. Salin template environment variable
cp .env.example .env

# 3. Jalankan server backend dalam mode development
npm run dev
```
> Server backend akan berjalan di `http://localhost:5000`  
> Uji endpoint status: `http://localhost:5000/api/v1/health`

### 2. Menjalankan Frontend (Next.js)
```bash
# 1. Masuk ke folder frontend (buka terminal baru)
cd frontend

# 2. Jalankan Next.js dalam mode development
npm run dev
```
> Buka browser di `http://localhost:3000`

### 3. Menjalankan Dashboard Analitik (Streamlit — Data Science)
```bash
# 1. Masuk ke folder data-science dan aktifkan virtual environment
cd data-science
python -m venv .venv
# Windows: .\.venv\Scripts\Activate.ps1 | macOS/Linux: source .venv/bin/activate

# 2. Install dependencies & jalankan dashboard
pip install -r requirements.txt
streamlit run dashboard/app.py
```
> Buka browser di `http://localhost:8501` atau akses versi live di [adiskiranibakerydashboard.streamlit.app](https://adiskiranibakerydashboard.streamlit.app/).  
> Untuk menjalankan 50 pengujian otomatis dashboard: `pytest tests/ -v`

---

## 📜 Standar & Alur Kerja Git (Git Workflow)

1. **`main`**: Branch stabil dan siap rilis/dinilai (*Production*).
2. **`dev`**: Branch integrasi utama seluruh tim.
3. **Branch kerja per divisi**:
   - `fs-frontend` & `fs-backend` untuk Full-Stack Developer
   - `ai-service` untuk Next-Gen AI Engineer
   - `ds-analytics` untuk Data Science Specialist
