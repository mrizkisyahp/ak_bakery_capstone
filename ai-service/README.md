# AI Service — Adiskirani Bakery

Layanan chatbot Adiskirani Bakery berbasis FastAPI. Service ini mengklasifikasikan intent pertanyaan, mengambil FAQ yang relevan dari Qdrant, lalu menggunakan Gonka untuk membuat embedding dan jawaban.

## Prasyarat

- Python 3.11 (versi yang digunakan pada environment pengembangan saat ini).
- Kredensial API Gonka.
- Instance Qdrant yang dapat diakses.

## Instalasi dan menjalankan

Dari root repository, buka PowerShell:

```powershell
cd ai-service
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

Salin template konfigurasi jika file `.env` belum ada:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Isi nilai yang sesuai di `.env`, lalu jalankan server:

```powershell
python -m uvicorn app.main:app --reload
```

API berjalan di `http://127.0.0.1:8000`. Dokumentasi interaktif tersedia di `http://127.0.0.1:8000/docs`.

Jika PowerShell tidak mengizinkan aktivasi virtual environment, jalankan Uvicorn langsung:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

## Konfigurasi

Template konfigurasi tersedia di [`.env.example`](.env.example). Jangan commit atau membagikan file `.env` karena berisi kredensial.

| Variabel | Keterangan |
| --- | --- |
| `APP_NAME` | Nama aplikasi FastAPI. |
| `APP_ENV` | Lingkungan aplikasi: `development`, `staging`, atau `production`. |
| `APP_DEBUG` | Mengaktifkan mode debug. |
| `AI_SERVICE_API_KEY` | Wajib. Kunci untuk autentikasi seluruh endpoint; dikirim melalui header `X-API-Key`. |
| `GONKA_API_KEY` | Wajib untuk inisialisasi layanan chatbot dan pemanggilan Gonka untuk embedding/LLM. |
| `GONKA_BASE_URL` | URL base Gonka; template menyediakan nilai default. |
| `EMBEDDING_PROVIDER` | Provider embedding; default `gonka`. |
| `EMBEDDING_MODEL` | Model embedding; default `BAAI/bge-m3`. |
| `EMBEDDING_DIMENSION` | Dimensi vektor embedding; default `1024`, harus sesuai dengan collection Qdrant. |
| `LLM_PROVIDER` | Provider LLM; default `gonka`. |
| `LLM_MODEL` | Wajib. Nama model LLM yang tersedia pada provider. |
| `QDRANT_URL` | URL instance Qdrant. |
| `QDRANT_API_KEY` | API key Qdrant, jika instance memerlukannya. |
| `QDRANT_COLLECTION_NAME` | Nama collection FAQ; default `adiskirani_faq`. |

`AI_SERVICE_API_KEY`, `GONKA_API_KEY`, dan `LLM_MODEL` perlu diisi agar aplikasi dapat berjalan. Agar chat dan sinkronisasi FAQ berfungsi, Qdrant juga harus dapat diakses dan collection yang dikonfigurasi harus tersedia dengan dimensi vektor yang sesuai.

## Endpoint

Semua endpoint di bawah memerlukan header `X-API-Key`.

| Method | Path | Keterangan |
| --- | --- | --- |
| `POST` | `/api/v1/chat` | Mengirim pesan ke chatbot. Body JSON: `{"message":"Apakah tersedia roti cokelat?"}`. |
| `POST` | `/api/v1/faq/sync` | Membuat atau memperbarui FAQ di Qdrant. Body JSON berisi `faq_id` (UUID), `question`, `answer`, dan `is_active`. |
| `DELETE` | `/api/v1/faq/{faq_id}` | Menghapus FAQ dari Qdrant berdasarkan UUID. |

Contoh respons chat:

```json
{
  "answer": "..."
}
```

Gunakan halaman `/docs` untuk melihat skema request dan response, serta mencoba endpoint dengan API key.

## Pengujian

Test suite berada di folder `tests/`. Dependensi runtime pada `requirements.txt` belum menyertakan pytest; pasang pytest di virtual environment untuk menjalankan tes:

```powershell
python -m pip install pytest
python -m pytest
```

Tes integrasi atau tes manual yang berinteraksi dengan layanan Gonka/Qdrant memerlukan konfigurasi `.env` dan akses ke layanan tersebut.

## Struktur direktori

```text
ai-service/
├── app/
│   ├── api/             # Router dan endpoint FastAPI
│   ├── classifier/      # Klasifikasi intent
│   ├── core/            # Konfigurasi, keamanan, dan exception
│   ├── domain/          # Pemeriksaan domain pertanyaan
│   ├── integrations/    # Klien Gonka dan Qdrant
│   ├── intent/          # Routing intent dan prompt
│   ├── preprocessing/   # Preprocessing teks
│   ├── rag/             # Embedding, retrieval, generation, dan pipeline
│   ├── schemas/         # Skema request/response API
│   ├── services/        # Logika layanan chat dan FAQ
│   └── main.py          # Inisialisasi aplikasi FastAPI
├── data/                # Data FAQ untuk pengujian
├── docs/                # Kontrak API
├── models/              # Artefak model dan konfigurasi preprocessing
├── scripts/             # Utilitas pengecekan dan pengelolaan data Qdrant
├── tests/               # Unit, integration, dan manual tests
├── .env.example         # Template environment variables
└── requirements.txt     # Dependensi Python
```