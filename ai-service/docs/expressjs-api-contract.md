# API Contract — FAQ Synchronization

**Project:** Adiskirani Bakery  
**Service:** FastAPI AI Service  
**Consumer:** Express.js Backend  
**Version:** 1.2  
**Status:** Draft — Internal Integration

---

## 1. Overview

Dokumentasi ini menjelaskan kontrak komunikasi antara Express.js Backend dan FastAPI AI Service untuk melakukan sinkronisasi data FAQ dari PostgreSQL ke Qdrant.

Sinkronisasi dilakukan secara incremental. Setiap perubahan FAQ dikirimkan secara individual melalui Express.js ke FastAPI.

### 1.1 Arsitektur

```text
PostgreSQL
    |
    | FAQ Data + Synchronization Status
    v
Express.js Backend
    |
    | HTTP Request + X-API-Key
    v
FastAPI AI Service
    |
    v
FAQService
    |
    +--> EmbeddingService (Gonka)
    |
    v
Qdrant
```

### 1.2 Pembagian Tanggung Jawab

| Komponen | Tanggung Jawab |
|---|---|
| PostgreSQL | Menjadi sumber utama (source of truth) data FAQ dan menyimpan status sinkronisasi |
| Express.js | Mengelola data FAQ, soft delete, mengirim perubahan ke FastAPI, dan menjalankan mekanisme retry |
| FastAPI | Menerima request, membuat embedding, dan mengelola data FAQ di Qdrant |
| Gonka | Menghasilkan embedding dari pertanyaan FAQ |
| Qdrant | Menyimpan vector dan payload FAQ untuk kebutuhan retrieval |

**Penting:**
- FastAPI tidak melakukan koneksi langsung ke PostgreSQL.
- Express.js bertanggung jawab terhadap seluruh proses sinkronisasi dan retry.
- Qdrant bukan sumber utama data FAQ.
- Sinkronisasi menggunakan pendekatan incremental, bukan batch synchronization.

---

## 2. Base URL

Base URL untuk development:

```text
http://localhost:8000
```

Base URL untuk production akan disesuaikan dengan alamat deployment AI Service.

Komunikasi antarlayanan di production harus menggunakan HTTPS atau jaringan internal yang aman.

---

## 3. Database Structure — FAQ

PostgreSQL tetap menggunakan tabel `faq` sebagai sumber utama data.

Untuk mendukung soft delete dan mekanisme retry, tabel FAQ direkomendasikan memiliki struktur berikut.

### 3.1 Existing Columns

| Kolom | Type | Keterangan |
|---|---|---|
| id | integer | Primary key FAQ |
| question | text | Pertanyaan FAQ |
| answer | text | Jawaban FAQ |
| is_active | boolean | Status aktif FAQ |
| created_at | timestamp | Waktu pembuatan |
| updated_at | timestamp | Waktu pembaruan |

### 3.2 Additional Columns

Tambahkan empat kolom berikut:

| Kolom | Type | Default | Keterangan |
|---|---|---|---|
| deleted_at | timestamp nullable | NULL | Waktu penghapusan secara logis |
| sync_status | varchar | `pending` | Status sinkronisasi ke Qdrant |
| sync_attempts | integer | 0 | Jumlah percobaan sinkronisasi |
| next_retry_at | timestamp nullable | NULL | Waktu percobaan berikutnya |

### 3.3 Synchronization Status

Kolom `sync_status` menggunakan nilai berikut:

| Status | Keterangan |
|---|---|
| pending | Menunggu proses sinkronisasi atau retry |
| processing | Sedang diproses oleh background worker |
| synced | Berhasil disinkronisasi ke Qdrant |
| failed | Gagal setelah mencapai batas percobaan otomatis |

### 3.4 Aturan Penggunaan Kolom

- `deleted_at = NULL`: FAQ belum dihapus secara logis.
- `deleted_at != NULL`: FAQ sudah dihapus secara logis.
- `sync_status = pending`: FAQ perlu disinkronisasi.
- `sync_status = processing`: FAQ sedang diproses.
- `sync_status = synced`: Kondisi FAQ terakhir berhasil disinkronisasi.
- `sync_status = failed`: Sinkronisasi gagal setelah seluruh percobaan otomatis digunakan.
- `sync_attempts`: Direset menjadi 0 ketika terjadi perubahan FAQ baru yang membutuhkan sinkronisasi.
- `next_retry_at`: Bernilai NULL ketika belum ada retry yang dijadwalkan atau pekerjaan sudah selesai.

**Catatan:** Kolom `updated_at` perlu diperbarui setiap kali data FAQ berubah. Nilainya juga digunakan untuk membantu memastikan pekerjaan sinkronisasi tidak menimpa versi FAQ yang lebih baru.

---

## 4. API Endpoints

### 4.1 Sinkronisasi FAQ

Digunakan untuk menambahkan FAQ baru atau memperbarui FAQ yang sudah ada di Qdrant.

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
  "faq_id": 1,
  "question": "Apakah Adiskirani Bakery menerima pesanan snack box?",
  "answer": "Ya, kami menerima pesanan snack box untuk berbagai acara.",
  "is_active": true
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| faq_id | integer | Yes | ID FAQ dari PostgreSQL, harus lebih besar dari 0 |
| question | string | Yes | Pertanyaan FAQ, tidak boleh kosong |
| answer | string | Yes | Jawaban FAQ, tidak boleh kosong |
| is_active | boolean | Yes | Status aktif FAQ |

Endpoint ini hanya digunakan untuk FAQ yang belum dihapus secara logis.

#### Success Response

**HTTP Status:** `200 OK`

```json
{
  "success": true,
  "faq_id": 1,
  "sync_status": "synced",
  "message": "FAQ berhasil disinkronisasi ke Qdrant."
}
```

Respons `200 OK` menandakan embedding berhasil dibuat dan data berhasil di-upsert ke Qdrant.

#### Error Responses

**HTTP 401 — Unauthorized**

Diberikan apabila API key tidak dikirim atau tidak valid.

**HTTP 422 — Validation Error**

Diberikan apabila request body tidak sesuai dengan schema.

Contoh:
- `faq_id` bukan integer.
- `faq_id` kurang dari atau sama dengan 0.
- `question` kosong.
- `answer` kosong.
- Field wajib tidak dikirim.
- Tipe data field tidak sesuai.

**HTTP 400 — Bad Request**

Diberikan apabila terjadi kesalahan validasi request yang ditangani sebagai `ValueError` oleh implementasi service saat ini.

**HTTP 500 — Internal Server Error**

Diberikan apabila terjadi kegagalan internal saat proses embedding atau sinkronisasi ke Qdrant.

---

### 4.2 Menghapus FAQ dari Qdrant

Digunakan untuk menghapus FAQ dari Qdrant ketika FAQ sudah dihapus secara logis di PostgreSQL.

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
| faq_id | integer | Yes | ID FAQ yang akan dihapus dari Qdrant |

Contoh request:

```http
DELETE /api/v1/faq/1
```

#### Success Response

**HTTP Status:** `200 OK`

```json
{
  "success": true,
  "faq_id": 1,
  "message": "FAQ berhasil dihapus dari Qdrant."
}
```

#### Error Responses

**HTTP 401 — Unauthorized**

Diberikan apabila API key tidak dikirim atau tidak valid.

**HTTP 400 — Bad Request**

Diberikan apabila `faq_id` kurang dari atau sama dengan 0.

**HTTP 422 — Validation Error**

Diberikan apabila format `faq_id` tidak sesuai dengan tipe integer.

**HTTP 500 — Internal Server Error**

Diberikan apabila terjadi kegagalan internal ketika menghapus FAQ dari Qdrant.

**Catatan:** Penghapusan ID yang tidak ditemukan di Qdrant tidak dianggap sebagai error. Operasi delete bersifat idempotent.

---

## 5. FAQ Synchronization Rules

### 5.1 Create FAQ

Ketika owner atau superadmin menambahkan FAQ baru:

1. Express.js menyimpan FAQ ke PostgreSQL.
2. `deleted_at` diatur menjadi NULL.
3. `sync_status` diatur menjadi `pending`.
4. `sync_attempts` diatur menjadi 0.
5. Express.js melakukan commit transaksi.
6. Background worker mengambil FAQ yang menunggu sinkronisasi.
7. Express.js mengirim data FAQ ke endpoint `POST /api/v1/faq/sync`.
8. FastAPI membuat embedding dari field `question`.
9. FastAPI menyimpan vector dan payload ke Qdrant.
10. Jika berhasil, Express.js mengubah `sync_status` menjadi `synced`.

### 5.2 Update FAQ

Ketika FAQ diperbarui:

1. Express.js memperbarui data FAQ di PostgreSQL.
2. `updated_at` diperbarui.
3. `sync_status` diatur menjadi `pending`.
4. `sync_attempts` direset menjadi 0.
5. `next_retry_at` diatur menjadi NULL.
6. Express.js melakukan commit transaksi.
7. Background worker mengambil data FAQ terbaru.
8. Express.js mengirim data ke endpoint `POST /api/v1/faq/sync`.
9. FastAPI membuat embedding baru dan melakukan upsert ke Qdrant.
10. Jika berhasil, Express.js mengubah `sync_status` menjadi `synced`.

**Upsert:** Jika `faq_id` sudah tersedia, data lama akan diperbarui. Jika belum tersedia, data baru akan dibuat.

Dengan demikian, satu FAQ tidak akan menghasilkan duplikasi point selama menggunakan ID yang sama.

### 5.3 Deactivate FAQ

Ketika FAQ dinonaktifkan:

1. Express.js mengubah `is_active` menjadi `false`.
2. `sync_status` diatur menjadi `pending`.
3. `sync_attempts` direset menjadi 0.
4. Express.js melakukan commit transaksi.
5. Background worker mengambil data FAQ terbaru.
6. Express.js mengirim data ke endpoint `POST /api/v1/faq/sync`.
7. FastAPI memperbarui payload FAQ di Qdrant dengan `is_active: false`.
8. FAQ tetap tersimpan di Qdrant, tetapi tidak dapat ditemukan oleh FAQ Retriever.

### 5.4 Activate FAQ

Ketika FAQ diaktifkan kembali:

1. Express.js mengubah `is_active` menjadi `true`.
2. `sync_status` diatur menjadi `pending`.
3. `sync_attempts` direset menjadi 0.
4. Express.js melakukan commit transaksi.
5. Background worker mengambil data FAQ terbaru.
6. Express.js mengirim data ke endpoint `POST /api/v1/faq/sync`.
7. FastAPI memperbarui payload dan vector FAQ di Qdrant.
8. FAQ dapat ditemukan kembali oleh FAQ Retriever.

### 5.5 Delete FAQ — Soft Delete

Ketika owner atau superadmin menghapus FAQ:

1. Express.js mengisi `deleted_at` dengan waktu penghapusan.
2. Express.js mengubah `is_active` menjadi `false`.
3. `sync_status` diatur menjadi `pending`.
4. `sync_attempts` direset menjadi 0.
5. `next_retry_at` diatur menjadi NULL.
6. Express.js melakukan commit transaksi.
7. Background worker mendeteksi FAQ dengan `deleted_at != NULL` dan `sync_status = pending`.
8. Express.js mengirim request `DELETE /api/v1/faq/{faq_id}` ke FastAPI.
9. FastAPI menghapus point FAQ dari Qdrant.
10. Jika berhasil, Express.js mengubah `sync_status` menjadi `synced`.

**Penting:**
- FAQ tidak dihapus secara fisik dari PostgreSQL.
- FAQ yang sudah dihapus secara logis tidak boleh ditampilkan sebagai FAQ aktif.
- FAQ yang sudah dihapus secara logis tidak boleh dikirim menggunakan endpoint POST sync.
- `faq_id` harus tetap tersedia agar Express.js dapat menghapus point yang sesuai di Qdrant.

### 5.6 Restore FAQ

Jika diperlukan fitur pemulihan FAQ yang sudah dihapus secara logis:

1. Express.js mengubah `deleted_at` menjadi NULL.
2. Express.js memperbarui `is_active` sesuai keputusan owner.
3. `sync_status` diatur menjadi `pending`.
4. `sync_attempts` direset menjadi 0.
5. Express.js melakukan commit transaksi.
6. Background worker mengirim FAQ kembali menggunakan endpoint POST sync.
7. Jika berhasil, `sync_status` diubah menjadi `synced`.

Fitur restore merupakan perilaku yang direkomendasikan apabila aplikasi menyediakan pemulihan data FAQ.

---

## 6. Integration Rules for Express.js

Beberapa aturan yang harus diperhatikan:

1. PostgreSQL tetap menjadi sumber data utama FAQ.
2. Express.js bertanggung jawab mengirim data FAQ ke FastAPI.
3. FastAPI tidak melakukan koneksi langsung ke PostgreSQL.
4. FAQ yang sudah dihapus secara logis tidak boleh dikirim menggunakan endpoint POST sync.
5. Gunakan endpoint DELETE untuk menghapus FAQ dari Qdrant.
6. Gunakan `faq_id` yang sama dengan primary key PostgreSQL.
7. Kegagalan sinkronisasi tidak boleh membatalkan perubahan utama di PostgreSQL.
8. Status sinkronisasi harus diperbarui berdasarkan hasil request FastAPI.
9. Retry harus mengambil data FAQ terbaru dari PostgreSQL untuk operasi upsert.
10. Retry untuk operasi delete harus menggunakan `faq_id` yang tersimpan pada tabel FAQ.
11. Pekerjaan untuk FAQ dengan ID yang sama harus diproses secara berurutan.
12. Jangan menandai pekerjaan sebagai `synced` jika perubahan terbaru belum berhasil dikirim ke Qdrant.

### 6.1 Rekomendasi Urutan Operasi

Untuk create, update, activate, dan deactivate:

```text
1. Mulai transaksi PostgreSQL.
2. Simpan perubahan FAQ.
3. Set sync_status = pending.
4. Set sync_attempts = 0.
5. Set next_retry_at = NULL.
6. Commit transaksi.
7. Background worker mengambil FAQ pending.
8. Worker mengirim data terbaru ke FastAPI.
9. Jika berhasil, tandai synced.
10. Jika gagal sementara, jadwalkan retry.
```

Untuk soft delete:

```text
1. Mulai transaksi PostgreSQL.
2. Set deleted_at = waktu sekarang.
3. Set is_active = false.
4. Set sync_status = pending.
5. Set sync_attempts = 0.
6. Set next_retry_at = NULL.
7. Commit transaksi.
8. Background worker mengambil FAQ pending.
9. Worker mengirim request DELETE ke FastAPI.
10. Jika berhasil, tandai synced.
11. Jika gagal sementara, jadwalkan retry.
```

Pembaruan data FAQ dan status sinkronisasi harus dilakukan dalam satu transaksi PostgreSQL.

---

## 7. Authentication

**Status: Implemented and tested.**

Seluruh endpoint pada router `/api/v1` dilindungi menggunakan API key.

Setiap request dari Express.js ke FastAPI wajib menyertakan header:

```http
X-API-Key: <AI_SERVICE_API_KEY>
```

### 7.1 Environment Variables

FastAPI:
- `AI_SERVICE_API_KEY`

Express.js:
- `AI_SERVICE_API_KEY`

Kedua service harus menggunakan nilai API key yang sama.

### 7.2 Authentication Behavior

| Kondisi | HTTP Status |
|---|---|
| API key tidak dikirim | 401 Unauthorized |
| API key tidak valid | 401 Unauthorized |
| API key valid | Request diteruskan ke endpoint |
| API key FastAPI belum dikonfigurasi | 500 Internal Server Error |

API key harus disimpan sebagai environment variable dan tidak boleh ditulis langsung di source code atau dikirim melalui Git.

Komunikasi antarlayanan di production harus menggunakan koneksi yang aman dan akses jaringan yang dibatasi.

---

## 8. Synchronization Failure and Retry Policy

Mekanisme retry dijalankan oleh Express.js Backend.

FastAPI hanya bertanggung jawab memproses request dan mengembalikan respons sesuai hasil pemrosesan.

### 8.1 Retry Strategy

Menggunakan exponential backoff dengan maksimal **5 percobaan total**, termasuk request pertama.

| Percobaan | Waktu |
|---|---|
| Percobaan pertama | Langsung |
| Percobaan kedua | 5 detik setelah kegagalan pertama |
| Percobaan ketiga | 15 detik setelah kegagalan kedua |
| Percobaan keempat | 45 detik setelah kegagalan ketiga |
| Percobaan kelima | 2 menit setelah kegagalan keempat |

Jika seluruh percobaan gagal, `sync_status` diubah menjadi `failed` dan memerlukan retry manual.

### 8.2 Kondisi Retry

| Kondisi | Tindakan |
|---|---|
| HTTP 200 | Tandai synced |
| HTTP 400 | Tidak melakukan retry otomatis |
| HTTP 401 | Tidak melakukan retry otomatis; periksa API key |
| HTTP 422 | Tidak melakukan retry otomatis; perbaiki request |
| HTTP 500 | Retry otomatis |
| HTTP 502 | Retry otomatis |
| HTTP 503 | Retry otomatis |
| HTTP 504 | Retry otomatis |
| Network error | Retry otomatis |
| Request timeout | Retry otomatis |

Kesalahan autentikasi dan validasi tidak perlu diulang karena pengulangan request yang sama tidak akan menyelesaikan penyebab kegagalan.

### 8.3 Pengelolaan Retry

1. Background worker mencari FAQ dengan `sync_status = pending`.
2. Worker hanya mengambil pekerjaan yang `next_retry_at`-nya NULL atau sudah jatuh tempo.
3. Worker mengubah status menjadi `processing` sebelum memulai request.
4. Worker mengirim request ke FastAPI.
5. Jika berhasil, status diubah menjadi `synced`.
6. Jika gagal sementara, `sync_attempts` bertambah dan `next_retry_at` ditentukan berdasarkan jadwal exponential backoff.
7. Jika jumlah percobaan mencapai 5, status diubah menjadi `failed`.
8. Pekerjaan berstatus `failed` dapat dicoba kembali secara manual setelah penyebab kegagalan diperbaiki.

### 8.4 Retry Manual

Jika sinkronisasi berstatus `failed`, administrator dapat memicu retry manual.

Aturan:
- `sync_status` diubah menjadi `pending`.
- `sync_attempts` direset menjadi 0.
- `next_retry_at` diatur menjadi NULL.
- Worker mengambil pekerjaan kembali berdasarkan kondisi FAQ terbaru.

Untuk FAQ yang sudah dihapus secara logis, retry manual tetap menggunakan endpoint DELETE.

### 8.5 Konsistensi Data

Untuk mencegah perubahan lama menimpa perubahan terbaru:

1. Worker mengambil snapshot data FAQ beserta nilai `updated_at`.
2. Worker mengirim data ke FastAPI.
3. Setelah mendapat respons sukses, worker memeriksa kembali `updated_at` di PostgreSQL.
4. Jika `updated_at` masih sama, status dapat diubah menjadi `synced`.
5. Jika `updated_at` sudah berubah, pekerjaan harus tetap `pending` agar data terbaru dikirim kembali.

Untuk operasi delete, worker juga harus memastikan bahwa FAQ masih berstatus soft deleted sebelum menandai sinkronisasi selesai.

Untuk MVP, direkomendasikan menggunakan satu background worker yang memproses pekerjaan secara berurutan. Jika nantinya menggunakan beberapa worker, diperlukan mekanisme locking agar pekerjaan FAQ yang sama tidak diproses bersamaan.

**Catatan:** Jika Express.js berhenti ketika status masih `processing`, worker harus memiliki mekanisme pemulihan agar pekerjaan yang tertinggal dapat dikembalikan ke `pending`.

---

## 9. Integration Status

Status berikut menggambarkan progres implementasi berdasarkan pengujian yang sudah dilakukan.

| Item | Status |
|---|---|
| POST `/api/v1/faq/sync` | Implemented and tested |
| DELETE `/api/v1/faq/{faq_id}` | Implemented and tested |
| FAQ embedding | Implemented |
| Qdrant upsert | Implemented and tested |
| Qdrant delete | Implemented and tested |
| FAQ active filtering | Implemented and tested |
| API key authentication | Implemented and tested |
| Soft delete design | Defined |
| FAQ synchronization columns | Proposed |
| Express.js integration | Pending |
| Retry policy design | Defined |
| Retry mechanism in Express.js | Pending |
| End-to-end synchronization test | Pending |

---

## 10. Integration Checklist

### 10.1 PostgreSQL

- [ ] Menambahkan kolom `deleted_at`.
- [ ] Menambahkan kolom `sync_status`.
- [ ] Menambahkan kolom `sync_attempts`.
- [ ] Menambahkan kolom `next_retry_at`.
- [ ] Memastikan `updated_at` diperbarui ketika FAQ berubah.
- [ ] Memastikan FAQ soft deleted tidak ditampilkan sebagai FAQ aktif.

### 10.2 Express.js

- [ ] Menggunakan base URL FastAPI yang sesuai.
- [ ] Mengirim header `X-API-Key` pada setiap request.
- [ ] Mengirim request body sesuai schema FastAPI.
- [ ] Mengirim data FAQ setelah transaksi PostgreSQL berhasil.
- [ ] Menggunakan soft delete untuk penghapusan FAQ.
- [ ] Menjalankan background worker untuk pekerjaan pending.
- [ ] Mengimplementasikan retry sesuai kebijakan.
- [ ] Mengambil data FAQ terbaru untuk operasi upsert.
- [ ] Menggunakan `faq_id` untuk operasi delete.
- [ ] Menangani pekerjaan failed dan retry manual.
- [ ] Memulihkan pekerjaan yang tertinggal dalam status processing.

### 10.3 FastAPI

- [x] Endpoint sinkronisasi FAQ tersedia.
- [x] Endpoint penghapusan FAQ tersedia.
- [x] Embedding FAQ menggunakan Gonka.
- [x] Qdrant upsert menggunakan `faq_id` sebagai point ID.
- [x] Qdrant delete menggunakan `faq_id`.
- [x] FAQ nonaktif tidak ditemukan oleh retriever.
- [x] Autentikasi API key diterapkan.

### 10.4 End-to-End Testing

- [ ] Create FAQ dari Express.js sampai Qdrant.
- [ ] Update FAQ dan memastikan point diperbarui.
- [ ] Deactivate FAQ dan memastikan retriever tidak menemukannya.
- [ ] Activate FAQ dan memastikan retriever dapat menemukannya kembali.
- [ ] Soft delete FAQ dan memastikan point dihapus dari Qdrant.
- [ ] Restore FAQ jika fitur restore disediakan.
- [ ] Request tanpa API key ditolak.
- [ ] Kegagalan sementara memicu retry.
- [ ] Restart Express.js tidak menghilangkan pekerjaan yang belum selesai.
- [ ] Retry tidak mengembalikan data FAQ versi lama.

---

## 11. Final Notes

1. PostgreSQL merupakan satu-satunya sumber utama data FAQ.
2. Qdrant hanya digunakan untuk penyimpanan vector dan payload yang diperlukan oleh RAG.
3. FastAPI tidak memiliki tanggung jawab untuk mengambil data FAQ dari PostgreSQL.
4. Express.js bertanggung jawab atas soft delete, status sinkronisasi, dan mekanisme retry.
5. API key digunakan untuk membatasi akses antarlayanan.
6. Soft delete mempertahankan identitas FAQ agar penghapusan dari Qdrant tetap dapat dilakukan meskipun FAQ tidak lagi ditampilkan di aplikasi.
7. Sinkronisasi menggunakan prinsip eventual consistency: PostgreSQL dan Qdrant dapat berbeda sementara ketika terjadi kegagalan, tetapi mekanisme retry bertujuan menyelaraskan keduanya kembali.

**End of API Contract**