# API Contract — FAQ Synchronization & AI Service Integration

**Project:** Adiskirani Bakery  
**Service:** FastAPI AI Service  
**Consumer:** Express.js Backend  
**Version:** 1.3
**Status:** Draft — Menyesuaikan Keputusan Backend & Desain DB v1.2
**Tanggal:** 4 Desember 2026

---

## 1. Overview

Dokumen ini menjelaskan kontrak komunikasi antara Express.js Backend dan FastAPI AI Service untuk pemrosesan chatbot serta sinkronisasi data FAQ dari PostgreSQL ke Qdrant.

PostgreSQL tetap menjadi **single source of truth** untuk data FAQ. Qdrant hanya digunakan untuk menyimpan embedding dan payload FAQ yang diperlukan oleh proses retrieval.

Sinkronisasi FAQ dilakukan secara incremental menggunakan pola **hybrid synchronization (try-now + retry)**. Setelah perubahan FAQ berhasil di-commit ke PostgreSQL, Express.js langsung mencoba mengirim perubahan ke FastAPI satu kali. Jika terjadi kegagalan sementara, pekerjaan akan dilanjutkan melalui mekanisme retry menggunakan tabel `sync_jobs`.

### 1.1 Arsitektur

```text
                    PostgreSQL
                   /          \
                  /            \
             faqs table      sync_jobs
                  |               |
                  +-------+-------+
                          |
                          v
                   Express.js Backend
                          |
                   HTTP Request
                     X-API-Key
                          |
                          v
                    FastAPI AI Service
                          |
                  +-------+-------+
                  |               |
             ChatService      FAQService
                  |               |
                  v               v
             RAG Pipeline    EmbeddingService
                  |               |
                  v               v
                Gonka          Qdrant
```

### 1.2 Pembagian Tanggung Jawab

| Komponen | Tanggung Jawab |
|---|---|
| PostgreSQL | Menyimpan data FAQ sebagai sumber utama |
| `faqs` | Menyimpan data FAQ dan versi perubahan |
| `sync_jobs` | Menyimpan pekerjaan sinkronisasi, status, dan informasi retry |
| Express.js | Mengelola CRUD FAQ, membuat dan memperbarui sync job, try-now, retry, serta konsistensi sinkronisasi |
| FastAPI | Memproses request, membuat embedding, dan mengelola point FAQ di Qdrant |
| Gonka | Menyediakan layanan embedding dan LLM |
| Qdrant | Menyimpan vector dan payload FAQ untuk kebutuhan retrieval |

**Ketentuan utama:**

1. FastAPI tidak melakukan koneksi langsung ke PostgreSQL.
2. Express.js bertanggung jawab atas seluruh proses sinkronisasi dan retry.
3. Qdrant bukan sumber utama data FAQ.
4. Sinkronisasi dilakukan secara incremental.
5. Setiap FAQ menggunakan UUID yang sama sebagai identitas di PostgreSQL dan Qdrant.
6. Sinkronisasi PostgreSQL dan Qdrant tidak dianggap sebagai satu transaksi atomik.

---

## 2. Base URL

Base URL development:

```text
http://localhost:8000
```

Base URL production menyesuaikan alamat deployment AI Service.

Komunikasi antarlayanan pada production harus menggunakan HTTPS atau jaringan internal yang aman.

---

## 3. Database Structure

### 3.1 Tabel `faqs`

Tabel `faqs` merupakan sumber utama data FAQ.

Struktur tabel tetap mengikuti baseline desain database v1.1, yaitu **7 kolom tanpa penambahan kolom sinkronisasi maupun `deleted_at`**.

| Kolom | Type | Keterangan |
|---|---|---|
| id | UUID | Primary key FAQ |
| question | text | Pertanyaan FAQ |
| answer | text | Jawaban FAQ |
| is_active | boolean | Status aktif FAQ |
| version | integer | Versi perubahan FAQ |
| created_at | timestamptz | Waktu pembuatan |
| updated_at | timestamptz | Waktu pembaruan |

`version` digunakan untuk mendeteksi perubahan FAQ dan mencegah pekerjaan sinkronisasi versi lama menimpa status sinkronisasi versi terbaru.

Setiap perubahan data FAQ harus meningkatkan nilai `version`.

> Catatan: Nama dan struktur kolom mengikuti keputusan desain database backend. `version` merupakan bagian dari desain FAQ yang digunakan untuk anti-stale.

### 3.2 Tabel `sync_jobs`

Seluruh state sinkronisasi disimpan terpisah dari tabel `faqs`.

Tabel `sync_jobs` menggunakan pendekatan polimorfik agar dapat digunakan untuk berbagai entitas.

Kolom dan aturan penting:

| Kolom / Constraint | Keterangan |
|---|---|
| entity_type | Jenis entitas, untuk FAQ menggunakan nilai `FAQ` |
| entity_id | Identitas entitas, untuk FAQ menggunakan UUID |
| entity_version | Versi entitas yang sedang diproses, diisi dari `faqs.version` |
| locked_until | Batas waktu lease untuk pemulihan pekerjaan yang tertinggal dalam status PROCESSING |
| last_error | Informasi kesalahan terakhir untuk diagnosa pekerjaan FAILED |
| UNIQUE (`entity_type`, `entity_id`) | Memastikan satu pekerjaan aktif per entitas |

Tabel ini juga perlu mendukung informasi operasi sinkronisasi, status pekerjaan, jumlah percobaan, dan waktu retry sesuai implementasi backend.

Detail nama kolom, tipe data, dan constraint tambahan mengikuti desain database yang dikelola tim backend.

**Ketentuan:**

- `entity_type` untuk FAQ harus bernilai `FAQ`.
- `entity_id` menyimpan UUID FAQ.
- `entity_version` menyimpan versi FAQ yang akan disinkronkan.
- Pekerjaan untuk entitas yang sama diperbarui secara atomik melalui mekanisme upsert.
- Record pekerjaan harus tetap tersedia meskipun record FAQ sudah dihapus secara fisik dari PostgreSQL.

### 3.3 Status Sinkronisasi

Secara konseptual, pekerjaan sinkronisasi memiliki status berikut:

| Status | Keterangan |
|---|---|
| PENDING | Menunggu pemrosesan atau retry |
| PROCESSING | Sedang diproses |
| SYNCED | Berhasil disinkronkan |
| FAILED | Gagal setelah seluruh percobaan otomatis digunakan |

Status ini merupakan state pekerjaan pada `sync_jobs`, bukan kolom pada `faqs`.

---

## 4. API Authentication

Seluruh endpoint pada router `/api/v1` dilindungi menggunakan API key.

Setiap request dari Express.js ke FastAPI wajib menyertakan:

```http
X-API-Key: <AI_SERVICE_API_KEY>
```

### 4.1 Environment Variables

FastAPI:

```env
AI_SERVICE_API_KEY=your-secret-key
```

Express.js:

```env
AI_SERVICE_API_KEY=your-secret-key
```

Kedua service harus menggunakan nilai API key yang sama.

### 4.2 Authentication Behavior

| Kondisi | HTTP Status |
|---|---|
| API key tidak dikirim | 401 Unauthorized |
| API key tidak valid | 401 Unauthorized |
| API key valid | Request diteruskan |
| API key FastAPI belum dikonfigurasi | 500 Internal Server Error |

API key tidak boleh ditulis langsung di source code atau dikirim melalui Git.

---

## 5. FAQ API Endpoints

### 5.1 POST `/api/v1/faq/sync`

Digunakan untuk membuat atau memperbarui FAQ di Qdrant.

Endpoint ini juga digunakan ketika FAQ diaktifkan kembali.

**HTTP Method:** `POST`

**Endpoint:**

```http
/api/v1/faq/sync
```

#### Request Headers

```http
Content-Type: application/json
X-API-Key: <AI_SERVICE_API_KEY>
```

#### Request Body

```json
{
  "faq_id": "550e8400-e29b-41d4-a716-446655440000",
  "question": "Apakah Adiskirani Bakery menerima pesanan snack box?",
  "answer": "Ya, kami menerima pesanan snack box untuk berbagai acara.",
  "version": 3
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| faq_id | UUID | Yes | Identitas FAQ yang sama dengan primary key PostgreSQL |
| question | string | Yes | Pertanyaan FAQ, tidak boleh kosong |
| answer | string | Yes | Jawaban FAQ, tidak boleh kosong |
| version | integer | Yes | Versi FAQ dari PostgreSQL |

`version` disertakan agar FastAPI dapat mengidentifikasi versi FAQ yang sedang diproses dan menyimpan versi tersebut dalam payload Qdrant.

#### Proses di FastAPI

1. Memvalidasi request.
2. Membuat embedding dari `question` menggunakan Gonka.
3. Memeriksa versi FAQ yang sudah tersimpan di Qdrant apabila point telah tersedia.
4. Memastikan request versi lama tidak menimpa versi yang lebih baru.
5. Melakukan upsert point FAQ menggunakan UUID sebagai point ID.
6. Menyimpan payload FAQ beserta `version`.

Contoh payload Qdrant:

```json
{
  "faq_id": "550e8400-e29b-41d4-a716-446655440000",
  "question": "Apakah Adiskirani Bakery menerima pesanan snack box?",
  "answer": "Ya, kami menerima pesanan snack box untuk berbagai acara.",
  "version": 3
}
```

**Ketentuan versi:**

- Versi request yang lebih baru dapat memperbarui versi sebelumnya.
- Request dengan versi yang lebih lama tidak boleh menimpa data dengan versi lebih baru.
- Request dengan versi yang sama dapat diperlakukan sebagai pengulangan operasi yang idempotent.
- Implementasi pemeriksaan versi harus mempertimbangkan kemungkinan request bersamaan agar pemeriksaan dan upsert tidak menimbulkan race condition.

#### Success Response

**HTTP Status:** `200 OK`

```json
{
  "success": true,
  "faq_id": "550e8400-e29b-41d4-a716-446655440000",
  "version": 3,
  "message": "FAQ berhasil disinkronisasi ke Qdrant."
}
```

HTTP 200 menandakan proses sinkronisasi berhasil diproses dan perubahan yang sesuai dengan versi request telah diterapkan atau sudah tersedia di Qdrant.

#### Error Responses

| HTTP Status | Kondisi |
|---|---|
| 400 Bad Request | Input tidak valid secara semantik atau gagal diproses sebagai request klien |
| 401 Unauthorized | API key tidak valid atau tidak dikirim |
| 422 Unprocessable Entity | Request body tidak sesuai schema |
| 500 Internal Server Error | Kesalahan internal FastAPI |
| 502 Bad Gateway | Gonka atau layanan upstream mengembalikan kegagalan |
| 503 Service Unavailable | Layanan upstream tidak tersedia atau kuota layanan tidak mencukupi |
| 504 Gateway Timeout | Layanan upstream melewati batas waktu |

Contoh kesalahan validasi:

- `faq_id` bukan UUID yang valid.
- `question` kosong.
- `answer` kosong.
- `version` bukan integer yang valid.
- Field wajib tidak dikirim.

Kesalahan input klien tidak boleh dikembalikan sebagai HTTP 500 hanya karena ditangkap oleh generic exception handler.

---

### 5.2 DELETE `/api/v1/faq/{faq_id}`

Digunakan untuk menghapus point FAQ dari Qdrant.

Endpoint ini digunakan untuk dua kondisi:

1. FAQ dinonaktifkan (`is_active = false`).
2. FAQ dihapus secara fisik dari PostgreSQL.

**HTTP Method:** `DELETE`

**Endpoint:**

```http
/api/v1/faq/{faq_id}
```

#### Request Headers

```http
X-API-Key: <AI_SERVICE_API_KEY>
```

#### Path Parameters

| Parameter | Type | Required | Keterangan |
|---|---|---|---|
| faq_id | UUID | Yes | Identitas FAQ yang akan dihapus dari Qdrant |

Contoh:

```http
DELETE /api/v1/faq/550e8400-e29b-41d4-a716-446655440000
```

#### Proses di FastAPI

1. Memvalidasi UUID.
2. Menghapus point FAQ dari Qdrant menggunakan UUID.
3. Mengembalikan respons sukses jika operasi berhasil.

Penghapusan point yang tidak ditemukan di Qdrant tetap dianggap berhasil. Operasi DELETE bersifat idempotent.

#### Success Response

**HTTP Status:** `200 OK`

```json
{
  "success": true,
  "faq_id": "550e8400-e29b-41d4-a716-446655440000",
  "message": "FAQ berhasil dihapus dari Qdrant."
}
```

#### Error Responses

| HTTP Status | Kondisi |
|---|---|
| 400 Bad Request | Parameter atau input tidak valid |
| 401 Unauthorized | API key tidak valid atau tidak dikirim |
| 422 Unprocessable Entity | Format UUID tidak valid |
| 500 Internal Server Error | Kesalahan internal FastAPI |
| 502 Bad Gateway | Layanan upstream mengalami kegagalan |
| 503 Service Unavailable | Layanan tidak tersedia |
| 504 Gateway Timeout | Operasi melewati batas waktu |

---

## 6. FAQ Synchronization Rules

### 6.1 Create FAQ

Ketika owner atau superadmin membuat FAQ baru:

1. Express.js memvalidasi input.
2. Express.js menyimpan FAQ ke PostgreSQL.
3. `version` diinisialisasi sesuai aturan versi pada database.
4. Express.js membuat atau memperbarui pekerjaan `sync_jobs` dengan operasi UPSERT.
5. `entity_type` diisi `FAQ`.
6. `entity_id` diisi UUID FAQ.
7. `entity_version` diisi dengan `faqs.version`.
8. Express.js melakukan commit transaksi.
9. Setelah commit, Express.js langsung mencoba mengirim request POST ke FastAPI satu kali.
10. Jika berhasil, pekerjaan ditandai SYNCED setelah validasi versi.
11. Jika gagal sementara, pekerjaan dijadwalkan untuk retry.

### 6.2 Update FAQ

Ketika FAQ diperbarui:

1. Express.js memperbarui data FAQ di PostgreSQL.
2. `version` dinaikkan.
3. `updated_at` diperbarui.
4. Express.js melakukan upsert pekerjaan `sync_jobs`.
5. `entity_version` diperbarui sesuai versi FAQ terbaru.
6. Perubahan FAQ dan pekerjaan sinkronisasi disimpan dalam transaksi PostgreSQL.
7. Setelah commit, Express.js mencoba mengirim data FAQ terbaru ke FastAPI satu kali.
8. FastAPI membuat embedding baru.
9. FastAPI melakukan upsert point FAQ di Qdrant.
10. Jika berhasil dan versi pekerjaan masih sesuai, pekerjaan ditandai SYNCED.

Penggunaan UUID yang sama sebagai point ID memastikan update tidak membuat point duplikat.

### 6.3 Deactivate FAQ

Ketika FAQ dinonaktifkan:

1. Express.js mengubah `is_active` menjadi `false` di PostgreSQL.
2. `version` dinaikkan.
3. `updated_at` diperbarui.
4. Express.js membuat atau memperbarui pekerjaan `sync_jobs` dengan operasi DELETE.
5. `entity_version` diisi dengan versi FAQ terbaru.
6. Express.js melakukan commit transaksi.
7. Express.js mencoba mengirim request DELETE ke FastAPI satu kali.
8. FastAPI menghapus point FAQ dari Qdrant.
9. Jika berhasil, pekerjaan ditandai SYNCED setelah validasi versi.

**Ketentuan:** FAQ tetap tersimpan di PostgreSQL dengan `is_active = false`, tetapi point-nya tidak lagi tersedia di Qdrant.

Dengan demikian, FAQ nonaktif tidak dapat ditemukan oleh FAQ Retriever.

Proses deactivate tidak memerlukan embedding baru.

### 6.4 Activate FAQ

Ketika FAQ diaktifkan kembali:

1. Express.js mengubah `is_active` menjadi `true`.
2. `version` dinaikkan.
3. `updated_at` diperbarui.
4. Express.js membuat atau memperbarui pekerjaan `sync_jobs` dengan operasi UPSERT.
5. `entity_version` diisi dengan versi FAQ terbaru.
6. Express.js melakukan commit transaksi.
7. Express.js mencoba mengirim request POST ke FastAPI satu kali.
8. FastAPI membuat embedding baru.
9. FastAPI melakukan upsert point FAQ ke Qdrant.
10. Jika berhasil, pekerjaan ditandai SYNCED setelah validasi versi.

FAQ dapat ditemukan kembali oleh FAQ Retriever setelah point berhasil disinkronkan.

### 6.5 Delete FAQ — Hard Delete

Ketika owner atau superadmin menghapus FAQ:

1. Express.js menyiapkan pekerjaan sinkronisasi dengan operasi DELETE.
2. Pekerjaan menyimpan `entity_type = FAQ`, `entity_id`, dan `entity_version` yang relevan.
3. Express.js menghapus record FAQ secara fisik dari PostgreSQL.
4. Perubahan FAQ dan pekerjaan sinkronisasi di-commit dalam transaksi PostgreSQL yang sama.
5. Setelah commit, Express.js mencoba mengirim request DELETE ke FastAPI satu kali.
6. FastAPI menghapus point FAQ dari Qdrant.
7. Jika berhasil, pekerjaan ditandai SYNCED.

**Ketentuan penting:**

- FAQ dihapus secara fisik dari PostgreSQL.
- Tidak menggunakan `deleted_at`.
- Identitas FAQ tetap disimpan di `sync_jobs` agar proses penghapusan Qdrant tetap dapat dilakukan.
- Pekerjaan DELETE tidak boleh bergantung pada pembacaan ulang record FAQ yang sudah tidak ada.
- Jika sinkronisasi gagal, pekerjaan tetap tersedia untuk retry.

### 6.6 Anti-Stale Synchronization

Untuk mencegah request versi lama menimpa data terbaru, sistem menggunakan `faqs.version`.

Contoh:

```text
FAQ version 1
     |
     v
Request UPSERT version 1
     |
     | Request mengalami timeout
     |
     v
FAQ diperbarui menjadi version 2
     |
     v
Request UPSERT version 2
     |
     v
Qdrant menyimpan version 2
     |
     v
Request version 1 terlambat selesai
     |
     v
Version 1 tidak boleh menimpa version 2
```

Aturan:

1. Setiap perubahan FAQ meningkatkan `version`.
2. Express.js menyimpan versi yang akan diproses pada `sync_jobs.entity_version`.
3. Request POST membawa nilai `version`.
4. FastAPI menyimpan `version` pada payload Qdrant.
5. FastAPI perlu menerapkan pemeriksaan versi agar request lama tidak menimpa data yang lebih baru.
6. Express.js hanya boleh menandai pekerjaan SYNCED apabila versi pekerjaan masih sesuai dengan versi terbaru yang harus disinkronkan.
7. Jika versi berubah selama proses request, pekerjaan harus tetap diproses menggunakan versi terbaru.

**Catatan implementasi:** Penyimpanan `version` pada payload saja belum cukup untuk menjamin anti-stale. FastAPI harus mengatur pemeriksaan versi dan penulisan point agar request bersamaan tidak menghasilkan race condition. Jaminan ini perlu diuji, terutama jika AI Service berjalan pada lebih dari satu instance.

---

## 7. Hybrid Synchronization & Retry Policy

### 7.1 Pola Try-Now + Retry

Express.js menggunakan pola hybrid:

1. Perubahan FAQ disimpan ke PostgreSQL.
2. Pekerjaan sinkronisasi dibuat atau diperbarui dalam transaksi yang sama.
3. Transaksi di-commit.
4. Express.js langsung mencoba request ke FastAPI satu kali dengan timeout pendek.
5. Jika berhasil, pekerjaan ditandai SYNCED setelah pemeriksaan versi.
6. Jika gagal sementara atau timeout, pekerjaan tetap tersedia di `sync_jobs` untuk retry.
7. Retry dilakukan oleh mekanisme worker Express.js.

Kegagalan FastAPI tidak boleh membatalkan perubahan FAQ yang sudah berhasil di-commit ke PostgreSQL.

### 7.2 Retry Conditions

| Kondisi | Tindakan |
|---|---|
| HTTP 200 | Tandai SYNCED setelah pemeriksaan versi |
| HTTP 400 | Tidak melakukan retry otomatis |
| HTTP 401 | Tidak melakukan retry otomatis; periksa API key |
| HTTP 422 | Tidak melakukan retry otomatis; perbaiki request |
| HTTP 429 | Tangani sesuai kebijakan kuota layanan |
| HTTP 500 | Retry otomatis |
| HTTP 502 | Retry otomatis |
| HTTP 503 | Retry otomatis |
| HTTP 504 | Retry otomatis |
| Network error | Retry otomatis |
| Request timeout | Retry otomatis |

Error input dan autentikasi tidak perlu diulang menggunakan request yang sama.

### 7.3 Retry Schedule

Jadwal berikut merupakan rekomendasi awal yang dipertahankan dari draft sebelumnya dan masih perlu disepakati oleh tim backend.

| Percobaan | Jadwal |
|---|---|
| Percobaan pertama | Langsung setelah commit |
| Retry pertama | 5 detik setelah kegagalan |
| Retry kedua | 15 detik setelah kegagalan |
| Retry ketiga | 45 detik setelah kegagalan |
| Retry keempat | 2 menit setelah kegagalan |

Maksimal terdapat 5 percobaan total termasuk percobaan pertama.

Jika seluruh percobaan gagal, pekerjaan ditandai FAILED dan dapat dicoba kembali secara manual setelah penyebab kegagalan diperbaiki.

### 7.4 Pengelolaan Pekerjaan

Express.js bertanggung jawab untuk:

1. Mengambil pekerjaan yang berstatus PENDING dan sudah waktunya diproses.
2. Mengubah pekerjaan menjadi PROCESSING.
3. Menggunakan `locked_until` sebagai lease untuk pekerjaan yang sedang diproses.
4. Mengirim request sesuai operasi UPSERT atau DELETE.
5. Memperbarui status berdasarkan hasil request.
6. Menyimpan informasi kesalahan pada `last_error`.
7. Menjadwalkan retry jika kegagalan bersifat sementara.
8. Menandai FAILED setelah batas percobaan otomatis tercapai.
9. Mendukung retry manual dari dashboard owner.

### 7.5 Recovery dan Concurrency

- Pekerjaan FAQ dengan identitas yang sama tidak boleh diproses secara bersamaan tanpa mekanisme koordinasi.
- `UNIQUE (entity_type, entity_id)` digunakan untuk memastikan satu pekerjaan aktif per entitas.
- Upsert pekerjaan harus dilakukan secara atomik.
- `locked_until` digunakan untuk memulihkan pekerjaan yang tertinggal dalam PROCESSING setelah Express.js mengalami crash.
- Pekerjaan yang lease-nya kedaluwarsa dapat dikembalikan untuk diproses kembali.
- Worker harus memeriksa versi pekerjaan sebelum memperbarui status akhir.
- Retry UPSERT harus mengambil data FAQ terbaru dari PostgreSQL.
- Retry DELETE menggunakan identitas dan informasi operasi yang sudah tersimpan di `sync_jobs`.

Untuk MVP, satu worker sequential merupakan pendekatan awal yang sederhana. Jika menggunakan beberapa worker, diperlukan locking atau mekanisme koordinasi yang menjamin urutan operasi per FAQ.

---

## 8. Timeout Policy

Timeout berikut merupakan usulan awal dan belum menjadi keputusan final:

| Komunikasi | Usulan Timeout |
|---|---|
| Express.js → FastAPI | 10–15 detik |
| FastAPI → Gonka | Sekitar 8 detik |
| FastAPI → Qdrant | Sekitar 8 detik |

Tujuannya agar FastAPI memiliki kesempatan mengembalikan error terstruktur sebelum timeout pada sisi Express.js terjadi.

Nilai final harus disesuaikan dengan hasil pengujian latency dan karakteristik layanan Gonka serta Qdrant.

---

## 9. Chat API Contract

### 9.1 POST `/api/v1/chat`

Digunakan untuk menerima pesan pengguna dan mengembalikan jawaban chatbot Adiskirani Bakery.

**HTTP Method:** `POST`

**Endpoint:**

```http
/api/v1/chat
```

#### Request Headers

```http
Content-Type: application/json
X-API-Key: <AI_SERVICE_API_KEY>
```

#### Request Body

```json
{
  "message": "Apakah Adiskirani Bakery menerima pesanan snack box?"
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| message | string | Yes | Pesan pengguna, panjang 1–2000 karakter setelah trimming |

#### Success Response

Bentuk response minimum:

```json
{
  "success": true,
  "answer": "Ya, Adiskirani Bakery menerima pesanan snack box."
}
```

#### Response Fields yang Masih Perlu Disepakati

| Field | Type | Status | Keterangan |
|---|---|---|---|
| success | boolean | Usulan | Status pemrosesan request |
| answer | string | Minimum | Jawaban chatbot |
| intent | string | Pending agreement | Hasil klasifikasi intent |
| model_name | string | Pending agreement | Nama model yang digunakan untuk generation |

Penambahan `intent` dan `model_name` perlu disepakati bersama backend sebelum integrasi final agar Express.js dapat menyimpan informasi yang dibutuhkan ke tabel `chat_messages`.

### 9.2 Chat Error Responses

| HTTP Status | Kondisi |
|---|---|
| 401 Unauthorized | API key tidak valid |
| 422 Unprocessable Entity | Input tidak sesuai schema |
| 429 Too Many Requests | Batas penggunaan API tercapai |
| 500 Internal Server Error | Kesalahan internal FastAPI |
| 502 Bad Gateway | Kegagalan layanan upstream |
| 503 Service Unavailable | Layanan upstream tidak tersedia |
| 504 Gateway Timeout | Layanan upstream timeout |

Format `error_code` yang stabil dan pemetaan error untuk penyimpanan ke `chat_requests.error_code` masih perlu disepakati.

---

## 10. Integration Status

Status berikut menggambarkan implementasi berdasarkan progres yang telah dikonfirmasi sebelum penyesuaian kontrak v1.3. Status ini bukan pernyataan bahwa seluruh perubahan v1.3 sudah selesai.

| Item | Status |
|---|---|
| POST `/api/v1/faq/sync` | Implemented and tested — perlu penyesuaian payload version |
| DELETE `/api/v1/faq/{faq_id}` | Implemented and tested |
| UUID pada schema dan path parameter | Implemented and tested |
| FAQ embedding menggunakan Gonka | Implemented |
| Qdrant upsert | Implemented and tested |
| Qdrant physical delete | Implemented and tested |
| API key authentication | Implemented |
| Qdrant payload version | Pending |
| Anti-stale version guard | Pending |
| HTTP error mapping | Pending review |
| Timeout configuration | Pending agreement |
| PostgreSQL `sync_jobs` | Keputusan desain backend |
| Hybrid try-now + retry | Pending implementation |
| Express.js integration | Pending |
| Chat response contract | Pending agreement |
| End-to-end synchronization test | Pending |

---

## 11. Integration Checklist

### 11.1 PostgreSQL & Backend

- [ ] Memastikan tabel `faqs` menggunakan UUID sebagai primary key.
- [ ] Memastikan kolom `version` tersedia dan meningkat pada setiap perubahan FAQ.
- [ ] Memastikan tabel `faqs` tetap mengikuti baseline 7 kolom.
- [ ] Mengimplementasikan tabel `sync_jobs`.
- [ ] Memastikan `UNIQUE (entity_type, entity_id)` diterapkan.
- [ ] Menyimpan `entity_version` sesuai versi FAQ.
- [ ] Mengimplementasikan `locked_until` untuk recovery.
- [ ] Menyimpan `last_error` untuk diagnosa.
- [ ] Memastikan perubahan FAQ dan pembuatan pekerjaan sinkronisasi berada dalam transaksi yang sama.
- [ ] Mengimplementasikan hard delete FAQ.

### 11.2 Express.js

- [ ] Menggunakan base URL FastAPI yang sesuai.
- [ ] Mengirim header `X-API-Key` pada setiap request.
- [ ] Mengirim UUID pada `faq_id`.
- [ ] Mengirim `version` pada request POST sync.
- [ ] Menggunakan POST sync untuk create, update, dan activate.
- [ ] Menggunakan DELETE untuk deactivate dan hard delete.
- [ ] Mengimplementasikan try-now setelah commit.
- [ ] Mengimplementasikan retry melalui `sync_jobs`.
- [ ] Mengimplementasikan retry manual.
- [ ] Mengimplementasikan recovery pekerjaan PROCESSING.
- [ ] Memastikan pekerjaan dengan FAQ ID yang sama diproses secara berurutan.
- [ ] Memastikan status SYNCED hanya diberikan untuk versi yang sesuai.

### 11.3 FastAPI

- [x] Endpoint POST sync tersedia.
- [x] Endpoint DELETE FAQ tersedia.
- [x] Schema FAQ menggunakan UUID.
- [x] FAQService menggunakan UUID.
- [x] Embedding FAQ menggunakan Gonka.
- [x] Qdrant upsert menggunakan UUID sebagai point ID.
- [x] Qdrant delete menggunakan UUID.
- [x] API key authentication diterapkan.
- [ ] Menambahkan field `version` pada schema sync.
- [ ] Menyimpan `version` pada payload Qdrant.
- [ ] Mengimplementasikan anti-stale version guard.
- [ ] Memastikan request bersamaan tidak menimbulkan race condition.
- [ ] Memetakan error validasi menjadi 400/422.
- [ ] Memetakan error upstream menjadi 502/503/504.
- [ ] Menyepakati timeout Gonka dan Qdrant.

### 11.4 Chat Integration

- [ ] Menyepakati response `POST /api/v1/chat`.
- [ ] Menentukan apakah response menyertakan `intent`.
- [ ] Menentukan apakah response menyertakan `model_name`.
- [ ] Menyepakati format `error_code`.
- [ ] Menyepakati pemetaan error untuk `chat_requests`.

### 11.5 End-to-End Testing

- [ ] Create FAQ dari Express.js sampai Qdrant.
- [ ] Update FAQ dan memastikan point diperbarui.
- [ ] Deactivate FAQ dan memastikan point dihapus dari Qdrant.
- [ ] Activate FAQ dan memastikan point dibuat kembali.
- [ ] Hard delete FAQ dan memastikan point dihapus dari Qdrant.
- [ ] Request tanpa API key ditolak.
- [ ] Request dengan UUID tidak valid menghasilkan error validasi.
- [ ] Kegagalan sementara memicu retry.
- [ ] Retry manual dapat dijalankan.
- [ ] Restart Express.js tidak menghilangkan pekerjaan yang belum selesai.
- [ ] Request versi lama tidak menimpa data versi terbaru.
- [ ] Operasi sinkronisasi yang dilakukan bersamaan tetap konsisten.

---

## 12. Final Notes

1. PostgreSQL merupakan satu-satunya sumber utama data FAQ.
2. Tabel `faqs` tetap mengikuti baseline desain database dan tidak menyimpan state sinkronisasi.
3. `sync_jobs` digunakan untuk mengelola pekerjaan sinkronisasi FAQ.
4. UUID digunakan sebagai identitas FAQ di PostgreSQL dan Qdrant.
5. `faqs.version` menjadi dasar anti-stale synchronization.
6. FAQ yang dinonaktifkan tetap tersimpan di PostgreSQL, tetapi point-nya dihapus dari Qdrant.
7. FAQ yang dihapus menggunakan hard delete di PostgreSQL dan penghapusan point di Qdrant.
8. Express.js bertanggung jawab atas try-now, retry, recovery, dan konsistensi sinkronisasi.
9. FastAPI tidak memiliki tanggung jawab untuk mengambil data FAQ dari PostgreSQL.
10. API key digunakan untuk membatasi akses antarlayanan.
11. Sinkronisasi menggunakan prinsip eventual consistency. PostgreSQL dan Qdrant dapat berbeda sementara ketika terjadi kegagalan, tetapi mekanisme retry bertujuan menyelaraskan keduanya kembali.
12. Timeout, detail response chat, dan beberapa detail implementasi anti-stale masih memerlukan kesepakatan teknis sebelum integrasi final.

**End of API Contract — Version 1.3**