# API Contract — FAQ Synchronization
**Project:** Adiskirani Bakery  
**Service:** FastAPI AI Service  
**Consumer:** Express.js Backend  
**Version:** 1.0  
**Status:** Draft — Internal Integration

---

## 1. Overview

Dokumentasi ini menjelaskan kontrak komunikasi antara Express.js Backend dan FastAPI AI Service untuk melakukan sinkronisasi data FAQ dari PostgreSQL ke Qdrant.

### Arsitektur

```text
PostgreSQL
    |
    v
Express.js Backend
    |
    | HTTP Request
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

### Pembagian tanggung jawab

| Komponen | Tanggung Jawab |
|---|---|
| PostgreSQL | Menjadi sumber utama (source of truth) data FAQ |
| Express.js | Mengambil data FAQ dari PostgreSQL dan mengirim perubahan ke FastAPI |
| FastAPI | Menerima request, memproses sinkronisasi, dan mengelola data FAQ di Qdrant |
| Gonka | Menghasilkan embedding dari pertanyaan FAQ |
| Qdrant | Menyimpan vector dan payload FAQ untuk kebutuhan retrieval |

**Penting:** FastAPI tidak melakukan koneksi langsung ke PostgreSQL. Seluruh data FAQ dikirimkan oleh Express.js.

---

## 2. Base URL

Base URL untuk development:

```text
http://localhost:8000
```

Base URL untuk production akan disesuaikan dengan alamat deployment AI Service.

---

## 3. API Endpoints

### 3.1 Sinkronisasi FAQ

Digunakan untuk menambahkan FAQ baru atau memperbarui FAQ yang sudah ada di Qdrant.

**HTTP Method:** `POST`

**Endpoint:**

```http
/api/v1/faq/sync
```

**Request Headers:**

```http
Content-Type: application/json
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

#### Error Responses

**HTTP 422 — Validation Error**

Diberikan apabila request body tidak sesuai dengan schema.

Contoh:
- `faq_id` bukan integer.
- `faq_id` kurang dari atau sama dengan 0.
- `question` kosong.
- `answer` kosong.
- Field wajib tidak dikirim.

**HTTP 400 — Bad Request**

Diberikan apabila terjadi kesalahan validasi pada proses bisnis, misalnya input teks kosong yang ditolak oleh embedding service.

**HTTP 500 — Internal Server Error**

Diberikan apabila terjadi kegagalan internal saat proses sinkronisasi, misalnya kegagalan komunikasi dengan Gonka atau Qdrant.

---

### 3.2 Menghapus FAQ

Digunakan untuk menghapus FAQ dari Qdrant ketika data FAQ terkait dihapus dari PostgreSQL.

**HTTP Method:** `DELETE`

**Endpoint:**

```http
/api/v1/faq/{faq_id}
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

**HTTP 400 — Bad Request**

Diberikan apabila `faq_id` tidak valid, misalnya kurang dari atau sama dengan 0.

**HTTP 500 — Internal Server Error**

Diberikan apabila terjadi kegagalan internal ketika menghapus FAQ dari Qdrant.

**Catatan:** Penghapusan ID yang tidak ditemukan di Qdrant tidak dianggap sebagai error oleh operasi delete yang digunakan saat ini.

---

## 4. FAQ Synchronization Rules

### 4.1 Create FAQ

Ketika owner atau superadmin menambahkan FAQ baru:

1. Express.js menyimpan FAQ ke PostgreSQL.
2. Express.js mengirim data FAQ ke endpoint `POST /api/v1/faq/sync`.
3. FastAPI membuat embedding dari field `question`.
4. FastAPI menyimpan vector dan payload ke Qdrant.

### 4.2 Update FAQ

Ketika FAQ diperbarui:

1. Express.js memperbarui data FAQ di PostgreSQL.
2. Express.js mengirim data terbaru ke endpoint `POST /api/v1/faq/sync`.
3. FastAPI membuat embedding baru.
4. FastAPI melakukan upsert ke Qdrant.

**Upsert:** Jika `faq_id` sudah tersedia, data lama akan diperbarui. Jika belum tersedia, data baru akan dibuat.

Dengan demikian, satu FAQ tidak akan menghasilkan duplikasi point selama menggunakan ID yang sama.

### 4.3 Deactivate FAQ

Ketika FAQ dinonaktifkan:

1. Express.js mengubah `is_active` menjadi `false` di PostgreSQL.
2. Express.js mengirim data FAQ terbaru ke endpoint `POST /api/v1/faq/sync`.
3. FastAPI memperbarui payload FAQ di Qdrant dengan `is_active: false`.
4. FAQ tetap tersimpan di Qdrant, tetapi tidak dapat ditemukan oleh FAQ Retriever.

### 4.4 Activate FAQ

Ketika FAQ diaktifkan kembali:

1. Express.js mengubah `is_active` menjadi `true` di PostgreSQL.
2. Express.js mengirim data terbaru ke endpoint `POST /api/v1/faq/sync`.
3. FastAPI memperbarui payload dan vector FAQ di Qdrant.
4. FAQ dapat ditemukan kembali oleh FAQ Retriever.

### 4.5 Delete FAQ

Ketika FAQ benar-benar dihapus:

1. Express.js menghapus FAQ dari PostgreSQL.
2. Express.js mengirim request `DELETE /api/v1/faq/{faq_id}` ke FastAPI.
3. FastAPI menghapus point dengan ID tersebut dari Qdrant.

---

## 5. Qdrant Payload Structure

Setiap FAQ disimpan sebagai Qdrant point dengan struktur berikut:

```json
{
  "id": 1,
  "vector": [0.123, 0.456, 0.789],
  "payload": {
    "faq_id": 1,
    "question": "Apakah Adiskirani Bakery menerima pesanan snack box?",
    "answer": "Ya, kami menerima pesanan snack box untuk berbagai acara.",
    "is_active": true
  }
}
```

Keterangan:

- `id`: Menggunakan `faq_id` dari PostgreSQL sebagai point ID.
- `vector`: Hasil embedding dari teks pertanyaan FAQ menggunakan model BAAI/bge-m3.
- `faq_id`: ID FAQ dari PostgreSQL.
- `question`: Pertanyaan FAQ.
- `answer`: Jawaban FAQ.
- `is_active`: Status aktif FAQ.

Dimensi vector yang digunakan adalah **1024**.

---

## 6. Integration Rules for Express.js

Beberapa aturan yang perlu diperhatikan oleh tim backend:

1. PostgreSQL tetap menjadi sumber data utama FAQ.
2. Express.js bertanggung jawab mengirim data FAQ ke FastAPI setelah perubahan data berhasil disimpan di PostgreSQL.
3. Jangan mengirim FAQ yang sudah dihapus menggunakan endpoint sync. Gunakan endpoint DELETE.
4. Ketika `is_active` berubah, gunakan endpoint sync dengan status terbaru.
5. Gunakan `faq_id` yang sama dengan ID FAQ di PostgreSQL.
6. Jika request sinkronisasi gagal, data PostgreSQL tidak perlu dibatalkan. Catat kegagalan sinkronisasi dan lakukan retry.
7. Pastikan proses retry menggunakan data FAQ terbaru dari PostgreSQL.

### Rekomendasi urutan operasi

Untuk create dan update:

```text
1. Simpan perubahan ke PostgreSQL.
2. Commit transaksi.
3. Kirim request ke FastAPI.
4. Jika gagal, catat dan jadwalkan retry.
```

Untuk delete:

```text
1. Hapus FAQ dari PostgreSQL.
2. Commit transaksi.
3. Kirim request DELETE ke FastAPI.
4. Jika gagal, catat dan jadwalkan retry.
```

Dengan urutan tersebut, kegagalan AI Service tidak membuat operasi utama PostgreSQL kehilangan hasilnya.

---

## 7. Authentication

**Status: Belum diimplementasikan.**

Endpoint sinkronisasi dan penghapusan saat ini belum menggunakan autentikasi API key.

Rencana autentikasi komunikasi internal:

```http
X-API-Key: <AI_SERVICE_API_KEY>
```

Detail berikut masih perlu disepakati bersama tim backend:

- Nama environment variable di Express.js.
- Pengelolaan secret di kedua service.
- Implementasi validasi API key di FastAPI.
- Respons ketika API key tidak valid (`401 Unauthorized`).

Sebelum autentikasi diterapkan, endpoint tidak boleh diekspos sebagai endpoint publik tanpa pembatasan akses jaringan.

---

## 8. Integration Status

| Item | Status |
|---|---|
| POST `/api/v1/faq/sync` | Implemented |
| DELETE `/api/v1/faq/{faq_id}` | Implemented |
| FAQ embedding | Implemented |
| Qdrant upsert | Implemented |
| Qdrant delete | Implemented |
| FAQ active filtering | Implemented |
| Express.js integration | Pending |
| API key authentication | Pending |
| Retry mechanism | Pending |

---

## 9. Open Discussion

Hal-hal yang perlu dikonfirmasi bersama tim backend sebelum integrasi:

1. Apakah struktur tabel dan tipe ID FAQ PostgreSQL sudah sesuai dengan kontrak ini?
2. Apakah Express.js akan memanggil FastAPI secara langsung setelah transaksi PostgreSQL berhasil?
3. Bagaimana mekanisme retry jika FastAPI atau Gonka sedang tidak tersedia?
4. Apakah autentikasi menggunakan `X-API-Key` dapat diterapkan di kedua service?
5. Apakah diperlukan pencatatan status sinkronisasi FAQ di PostgreSQL?

---

**End of API Contract**