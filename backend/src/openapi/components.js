const uuidSchema = (description) => ({
    type: 'string',
    format: 'uuid',
    ...(description ? { description } : {}),
});

const moneySchema = (example = '15000.00', description) => ({
    type: 'string',
    pattern: '^-?[0-9]+\\.[0-9]{2}$',
    example,
    ...(description ? { description } : {}),
});

const wibDateSchema = (example = '2026-10-15', description) => ({
    type: 'string',
    format: 'date',
    pattern: '^\\d{4}-\\d{2}-\\d{2}$',
    example,
    ...(description ? { description } : {}),
});

const timestampSchema = (example = '2026-10-15T10:30:00.000Z') => ({
    type: 'string',
    format: 'date-time',
    example,
});

const qParam = (name, schema, description, required = false) => ({
    name,
    in: 'query',
    required,
    description,
    schema,
});

const pathUuidParam = (name = 'id', description = 'Resource UUID') => ({
    name,
    in: 'path',
    required: true,
    description,
    schema: uuidSchema(),
});

const enumParam = (name, values, description, defaultValue) =>
    qParam(
        name,
        {
            type: 'string',
            enum: values,
            ...(defaultValue !== undefined ? { default: defaultValue } : {}),
        },
        description
    );

const boolStringParam = (name, description, defaultValue) =>
    qParam(
        name,
        {
            type: 'string',
            enum: ['true', 'false'],
            ...(defaultValue !== undefined ? { default: defaultValue } : {}),
        },
        description
    );

const stdListParams = ({
    sortFields = null,
    defaultSortBy,
    defaultSortOrder = 'desc',
    defaultLimit = 20,
    maxLimit = 100,
    includeSearch = true,
} = {}) => {
    const params = [
        qParam('page', { type: 'integer', minimum: 1, maximum: 10000, default: 1 }, 'Nomor halaman (1-10000).'),
        qParam('limit', { type: 'integer', minimum: 1, maximum: maxLimit, default: defaultLimit }, `Jumlah item per halaman (1-${maxLimit}).`),
    ];
    if (includeSearch) {
        params.push(qParam('search', { type: 'string', maxLength: 100 }, 'Kata kunci pencarian parsial (opsional).'));
    }
    if (Array.isArray(sortFields) && sortFields.length > 0) {
        params.push(
            enumParam('sort_by', sortFields, 'Kolom pengurutan yang diizinkan.', defaultSortBy || sortFields[0])
        );
    }
    params.push(enumParam('sort_order', ['asc', 'desc'], 'Arah pengurutan.', defaultSortOrder));
    return params;
};

const jsonBody = (schemaRefOrObj, required = true) => ({
    required,
    content: {
        'application/json': {
            schema: typeof schemaRefOrObj === 'string'
                ? { $ref: `#/components/schemas/${schemaRefOrObj}` }
                : schemaRefOrObj,
        },
    },
});

const envelopeSchema = (dataSchema, exampleMessage = 'Operasi berhasil.') => ({
    type: 'object',
    required: ['status', 'message', 'data'],
    properties: {
        status: { type: 'string', enum: ['success'], example: 'success' },
        message: { type: 'string', example: exampleMessage },
        data: dataSchema,
    },
});

const okRes = (description, dataSchema, exampleMessage = 'Berhasil.') => ({
    description,
    content: {
        'application/json': {
            schema: envelopeSchema(dataSchema, exampleMessage),
        },
    },
});

const createdRes = (description, dataSchema, exampleMessage = 'Berhasil dibuat.') => ({
    description,
    content: {
        'application/json': {
            schema: envelopeSchema(dataSchema, exampleMessage),
        },
    },
});

const STD_ERROR_REFS = Object.freeze({
    400: { $ref: '#/components/responses/ValidationError' },
    401: { $ref: '#/components/responses/UnauthorizedError' },
    403: { $ref: '#/components/responses/ForbiddenError' },
    404: { $ref: '#/components/responses/NotFoundError' },
    409: { $ref: '#/components/responses/ConflictError' },
    500: { $ref: '#/components/responses/InternalError' },
});

const op = ({
    operationId,
    tags,
    summary,
    description,
    security,
    parameters,
    requestBody,
    responses,
    errorCodes = [400, 401, 403, 500],
}) => {
    const mergedResponses = { ...responses };
    for (const code of errorCodes) {
        if (!mergedResponses[code] && STD_ERROR_REFS[code]) {
            mergedResponses[code] = STD_ERROR_REFS[code];
        } else if (!mergedResponses[code]) {
            mergedResponses[code] = { $ref: '#/components/responses/GenericError' };
        }
    }
    const result = {
        operationId,
        tags,
        summary,
        ...(description ? { description } : {}),
        ...(security !== undefined ? { security } : { security: [{ cookieAuth: [] }] }),
        ...(parameters && parameters.length > 0 ? { parameters } : {}),
        ...(requestBody ? { requestBody } : {}),
        responses: mergedResponses,
    };
    return result;
};

const OPENAPI_BASE = {
    openapi: '3.0.3',
    info: {
        title: 'Adis Kirani Bakery (AK Bakery) Backend API',
        version: '1.0.0',
        description: [
            'Kontrak REST API resmi Backend Adis Kirani Bakery (Express 5 + PostgreSQL).',
            '',
            '### Konvensi Utama',
            '- **Envelope Respons:** `{ "status": "success" | "fail" | "error", "message": string, "data"?: object|null }` (`fail` untuk 4xx, `error` untuk 5xx).',
            '- **Nominal Uang:** Seluruh nominal harga, HPP, pemasukan, pengeluaran, dan laporan direpresentasikan sebagai string desimal tetap 2 angka di belakang koma (contoh `"15000.00"`), dihitung presisi sen (`BigInt`) di server.',
            '- **Zona Waktu Bisnis:** Seluruh tanggal kalender transaksi (`transaction_date`, `stock_date`, filter `from_date`/`to_date`) mengacu pada **WIB (`Asia/Jakarta`, UTC+7)**.',
            '- **Optimistic Locking:** Endpoint `PATCH`/`POST` mutasi entitas berversi mewajibkan `version` integer (`>= 1`) yang dikembalikan oleh server (konflik versi menghasilkan `409 Conflict`).',
            '- **Idempotency (`Idempotency-Key`):** Pembuatan pengiriman stok, penjualan POS, penjualan manual, pemasukan, dan pengeluaran mewajibkan header `Idempotency-Key` unik per aksi dan melakukan re-otorisasi pemanggil saat replay.',
            '- **Autentikasi Cookie Same-Origin:** Sesi staf (`SUPERADMIN`, `ADMIN`, `SPG`) menggunakan cookie `HttpOnly` (`__Host-ak_session` di production), sedangkan sesi chatbot publik menggunakan cookie anonim terpisah (`__Host-ak_chat_session` di production).',
            '- **Role Access Matrix (Ringkas):** `SUPERADMIN` memiliki akses penuh; `ADMIN` murni CMS katalog non-harga, visibilitas event (`description`, `image_url`, `is_published` + read-only `event-periods`), galeri media, moderasi feedback (tanpa delete), & `website_settings` publik; `SPG` dibatasi ke `spg/active-assignment`, `spg/assignments`, stok harian/riwayat/pengiriman event aktif, dan POS event + riwayat POS hari ini tanpa HPP/margin.',
        ].join('\n'),
        contact: {
            name: 'Adis Kirani Bakery Backend Engineering',
        },
    },
    servers: [
        {
            url: 'http://localhost:5000',
            description: 'Local Development Server',
        },
        {
            url: 'https://api.example.invalid',
            description: 'Production / Staging Reverse Proxy Base URL',
        },
    ],
    tags: [
        { name: 'System', description: 'Status root dan health check service.' },
        { name: 'Auth', description: 'Autentikasi sesi HttpOnly, ganti password, dan reset password.' },
        { name: 'Users', description: 'Profil pengguna dan manajemen akun oleh SUPERADMIN.' },
        { name: 'Audit', description: 'Audit trail append-only teredaksi.' },
        { name: 'Catalog', description: 'Master kategori, produk, histori harga/HPP, dan snackbox versioned.' },
        { name: 'Media', description: 'Upload dan manajemen galeri gambar produk/snackbox.' },
        { name: 'Public Catalog', description: 'Endpoint publik katalog produk & snackbox tanpa login (arahan ke WhatsApp).' },
        { name: 'Channels & Consignment', description: 'Kanal penjualan, mitra konsinyasi, dan cabang konsinyasi.' },
        { name: 'Events & SPG', description: 'Master event, periode [starts_at, ends_at), penugasan SPG non-overlap, dan status SPG.' },
        { name: 'Event Stock', description: 'Alokasi stok harian event, pengiriman stok, konfirmasi/selisih/revisi, dan koreksi.' },
        { name: 'Sales & POS', description: 'Penjualan POS event (SPG/Owner), penjualan manual & backfill owner, koreksi, dan VOID.' },
        { name: 'Finance', description: 'Kategori dan transaksi pemasukan lain/modal serta pengeluaran operasional/HPP/kas kecil + VOID.' },
        { name: 'Reports', description: 'Laporan snapshot REPEATABLE READ owner (ringkasan keuangan, breakdown, produk, utilisasi stok).' },
        { name: 'FAQ & AI Sync', description: 'Manajemen FAQ PostgreSQL, antrean outbox sync_jobs ke RAG AI, dan cron internal.' },
        { name: 'Chatbot', description: 'Gateway chatbot publik berkookie anonim, inspeksi sesi owner, dan cleanup retensi 30 hari.' },
        { name: 'Feedback & CMS', description: 'Tautan QR feedback event, feedback publik/moderasi, dan pengaturan website CMS.' },
        { name: 'Data Science & Forecast', description: 'Kredensial DS_READ, dataset kurasi read-only (/api/v1/ds/*), dan proxy forecast demand.' },
    ],
    components: {
        securitySchemes: {
            cookieAuth: {
                type: 'apiKey',
                in: 'cookie',
                name: 'ak_session',
                description: 'Cookie sesi staf HttpOnly (di production memakai prefix __Host-ak_session).',
            },
            chatCookieAuth: {
                type: 'apiKey',
                in: 'cookie',
                name: 'ak_chat_session',
                description: 'Cookie sesi anonim chatbot publik HttpOnly (di production __Host-ak_chat_session).',
            },
            serviceBearerAuth: {
                type: 'http',
                scheme: 'bearer',
                description: 'Token kredensial DS_READ berformat `ak_ds_<64hex>` melalui `Authorization: Bearer <token>`.',
            },
            serviceTokenHeader: {
                type: 'apiKey',
                in: 'header',
                name: 'X-Service-Token',
                description: 'Alternatif header token kredensial DS_READ (`ak_ds_<64hex>`). Jangan kirim bersamaan dengan Authorization jika nilainya berbeda.',
            },
            cronSecretAuth: {
                type: 'apiKey',
                in: 'header',
                name: 'X-Cron-Secret',
                description: 'Secret cron internal minimal 32 karakter (`SYNC_JOB_CRON_SECRET`) dengan perbandingan timing-safe.',
            },
        },
        parameters: {
            IdPathParam: pathUuidParam('id', 'UUID resource.'),
            IdempotencyKeyHeader: {
                name: 'Idempotency-Key',
                in: 'header',
                required: true,
                description: 'Kunci idempotensi unik per operasi tulis (1-128 karakter `[A-Za-z0-9._:-]+`). Replay dengan payload sama mengembalikan respons asal + header `Idempotency-Replayed: true`; payload beda mengembalikan `409`/`422`.',
                schema: { type: 'string', minLength: 1, maxLength: 128, pattern: '^[A-Za-z0-9._:-]+$' },
            },
        },
        responses: {
            ValidationError: {
                description: 'Input body, parameter path, atau query tidak valid (`400 Bad Request`).',
                content: {
                    'application/json': {
                        schema: { $ref: '#/components/schemas/ErrorEnvelope' },
                        example: { status: 'fail', message: 'Parameter atau input yang dikirim tidak valid.' },
                    },
                },
            },
            UnauthorizedError: {
                description: 'Kredensial sesi, token layanan, atau cron secret tidak valid / tidak ada (`401 Unauthorized`).',
                content: {
                    'application/json': {
                        schema: { $ref: '#/components/schemas/ErrorEnvelope' },
                        example: { status: 'fail', message: 'Sesi atau kredensial tidak valid atau sudah berakhir.' },
                    },
                },
            },
            ForbiddenError: {
                description: 'Role pengguna atau cakupan penugasan tidak memiliki izin untuk aksi atau field yang dikirim (`403 Forbidden`).',
                content: {
                    'application/json': {
                        schema: { $ref: '#/components/schemas/ErrorEnvelope' },
                        example: { status: 'fail', message: 'Anda tidak memiliki izin untuk mengakses resource ini.' },
                    },
                },
            },
            NotFoundError: {
                description: 'Resource yang diminta tidak ditemukan (`404 Not Found`).',
                content: {
                    'application/json': {
                        schema: { $ref: '#/components/schemas/ErrorEnvelope' },
                        example: { status: 'fail', message: 'Data yang diminta tidak ditemukan.' },
                    },
                },
            },
            ConflictError: {
                description: 'Konflik state, stale optimistic `version`, constraint DB, atau idempotency conflict (`409 Conflict`).',
                content: {
                    'application/json': {
                        schema: { $ref: '#/components/schemas/ErrorEnvelope' },
                        example: { status: 'fail', message: 'Data telah berubah atau bentrok dengan data yang sudah ada.' },
                    },
                },
            },
            RateLimitError: {
                description: 'Batas rate limit terlampaui (`429 Too Many Requests`, menyertakan header `Retry-After`).',
                content: {
                    'application/json': {
                        schema: { $ref: '#/components/schemas/ErrorEnvelope' },
                        example: { status: 'fail', message: 'Terlalu banyak permintaan. Coba lagi beberapa saat lagi.' },
                    },
                },
            },
            UpstreamUnavailableError: {
                description: 'Layanan upstream, rate limiter fail-closed, atau database sedang sibuk/tidak tersedia (`503 Service Unavailable`).',
                content: {
                    'application/json': {
                        schema: { $ref: '#/components/schemas/ErrorEnvelope' },
                        example: { status: 'error', message: 'Layanan sementara tidak tersedia. Coba lagi nanti.' },
                    },
                },
            },
            UpstreamGatewayError: {
                description: 'Upstream gagal merespons dengan benar (`502 Bad Gateway`) atau melewati batas waktu (`504 Gateway Timeout`).',
                content: {
                    'application/json': {
                        schema: { $ref: '#/components/schemas/ErrorEnvelope' },
                        example: { status: 'error', message: 'Layanan eksternal gagal merespons tepat waktu.' },
                    },
                },
            },
            InternalError: {
                description: 'Kesalahan internal server (`500 Internal Server Error`, pesan tersanitasi di non-dev).',
                content: {
                    'application/json': {
                        schema: { $ref: '#/components/schemas/ErrorEnvelope' },
                        example: { status: 'error', message: 'Terjadi kesalahan internal pada server.' },
                    },
                },
            },
            GenericError: {
                description: 'Error HTTP operasional.',
                content: {
                    'application/json': {
                        schema: { $ref: '#/components/schemas/ErrorEnvelope' },
                        example: { status: 'fail', message: 'Permintaan tidak dapat diproses.' },
                    },
                },
            },
        },
        schemas: {
            ErrorEnvelope: {
                type: 'object',
                required: ['status', 'message'],
                properties: {
                    status: { type: 'string', enum: ['fail', 'error'] },
                    message: { type: 'string' },
                },
            },
            PaginationMeta: {
                type: 'object',
                required: ['page', 'limit', 'total', 'total_pages'],
                properties: {
                    page: { type: 'integer', minimum: 1, example: 1 },
                    limit: { type: 'integer', minimum: 1, example: 20 },
                    total: { type: 'integer', minimum: 0, example: 42 },
                    total_pages: { type: 'integer', minimum: 0, example: 3 },
                },
            },
            UserSummary: {
                type: 'object',
                required: ['id', 'full_name', 'username', 'email', 'role', 'is_active', 'must_change_password', 'version'],
                properties: {
                    id: uuidSchema(),
                    full_name: { type: 'string', example: 'Sari Pemilik' },
                    username: { type: 'string', example: 'owner_ak' },
                    email: { type: 'string', format: 'email', example: 'owner@example.invalid' },
                    phone_number: { type: 'string', example: '081234567890' },
                    address: { type: 'string', example: 'Jl. Melati No. 10, Depok' },
                    role: { type: 'string', enum: ['SUPERADMIN', 'ADMIN', 'SPG'] },
                    is_active: { type: 'boolean' },
                    must_change_password: { type: 'boolean' },
                    version: { type: 'integer', minimum: 1 },
                    created_at: timestampSchema(),
                    updated_at: timestampSchema(),
                },
            },
            MediaImage: {
                type: 'object',
                required: ['id', 'url', 'position', 'is_primary'],
                properties: {
                    id: uuidSchema(),
                    product_id: uuidSchema('UUID produk induk (terisi untuk gambar produk).'),
                    snackbox_id: uuidSchema('UUID snackbox induk (terisi untuk gambar snackbox).'),
                    url: { type: 'string', format: 'uri', example: 'https://res.cloudinary.com/demo/image/upload/v1/ak-bakery/item.webp' },
                    position: { type: 'integer', minimum: 0, example: 0 },
                    is_primary: { type: 'boolean' },
                    created_at: timestampSchema(),
                },
            },
            Product: {
                type: 'object',
                required: ['id', 'product_category_id', 'name', 'is_active', 'can_sell_individually', 'is_published', 'version'],
                properties: {
                    id: uuidSchema(),
                    product_category_id: uuidSchema(),
                    category_name: { type: 'string', example: 'Roti Manis' },
                    product_code: {
                        type: 'string',
                        nullable: true,
                        maxLength: 32,
                        pattern: '^[A-Z0-9][A-Z0-9_-]{0,31}$',
                        example: 'P001',
                        description: 'Kode bisnis/SKU stabil opsional untuk sinkronisasi Data Science (unik case-insensitive, hanya diubah SUPERADMIN).',
                    },
                    name: { type: 'string', example: 'Roti Cokelat Keju' },
                    retail_price: moneySchema('12000.00', 'Harga jual satuan produk (terlihat untuk SUPERADMIN & ADMIN; hanya SUPERADMIN yang dapat mengubah).'),
                    hpp: moneySchema('5500.00', 'Hanya dikembalikan ke SUPERADMIN (D2)'),
                    is_active: { type: 'boolean' },
                    can_sell_individually: { type: 'boolean' },
                    is_published: { type: 'boolean' },
                    description: { type: 'string', nullable: true },
                    composition: { type: 'string', nullable: true },
                    version: { type: 'integer', minimum: 1 },
                    created_at: timestampSchema(),
                    updated_at: timestampSchema(),
                },
            },
            Snackbox: {
                type: 'object',
                required: ['id', 'name', 'is_active', 'is_published', 'version'],
                properties: {
                    id: uuidSchema(),
                    name: { type: 'string', example: 'Paket Snackbox Rapat A' },
                    packaging_cost: moneySchema('2500.00', 'Hanya SUPERADMIN (D2)'),
                    suggested_retail_price: moneySchema('26500.00', 'Harga saran paket dihitung server (terlihat untuk SUPERADMIN & ADMIN).'),
                    estimated_hpp: moneySchema('14500.00', 'Hanya SUPERADMIN (D2)'),
                    is_active: { type: 'boolean' },
                    is_published: { type: 'boolean' },
                    description: { type: 'string', nullable: true },
                    version: { type: 'integer', minimum: 1 },
                    items: {
                        type: 'array',
                        items: {
                            type: 'object',
                            properties: {
                                product_id: uuidSchema(),
                                product_name: { type: 'string' },
                                quantity: { type: 'integer', minimum: 1 },
                            },
                        },
                    },
                    created_at: timestampSchema(),
                    updated_at: timestampSchema(),
                },
            },
            SaleRecord: {
                type: 'object',
                required: ['id', 'entry_mode', 'channel_id', 'transaction_date', 'timing_basis', 'payment_method', 'total_amount', 'status', 'version'],
                properties: {
                    id: uuidSchema(),
                    entry_mode: { type: 'string', enum: ['POS', 'OWNER_MANUAL', 'OWNER_EVENT_BACKFILL'] },
                    entry_reason: { type: 'string', nullable: true },
                    channel_id: uuidSchema(),
                    branch_id: { ...uuidSchema(), nullable: true },
                    period_id: { ...uuidSchema(), nullable: true },
                    transaction_date: wibDateSchema(),
                    transaction_at: { ...timestampSchema(), nullable: true },
                    timing_basis: { type: 'string', enum: ['EXACT', 'DATE_ONLY'] },
                    payment_method: { type: 'string', enum: ['TUNAI', 'QRIS', 'TRANSFER'] },
                    customer_name: { type: 'string', nullable: true },
                    customer_whatsapp: { type: 'string', nullable: true },
                    total_amount: moneySchema('36000.00'),
                    status: { type: 'string', enum: ['POSTED', 'VOID'] },
                    version: { type: 'integer', minimum: 1 },
                    created_at: timestampSchema(),
                    updated_at: timestampSchema(),
                },
            },
            FinancialRecord: {
                type: 'object',
                required: ['id', 'category_id', 'transaction_date', 'amount', 'payment_method', 'status', 'version'],
                properties: {
                    id: uuidSchema(),
                    category_id: uuidSchema(),
                    transaction_date: wibDateSchema(),
                    amount: moneySchema('150000.00'),
                    payment_method: { type: 'string', enum: ['TUNAI', 'QRIS', 'TRANSFER'] },
                    description: { type: 'string', nullable: true },
                    period_id: { ...uuidSchema(), nullable: true },
                    branch_id: { ...uuidSchema(), nullable: true },
                    status: { type: 'string', enum: ['POSTED', 'VOID'] },
                    version: { type: 'integer', minimum: 1 },
                    created_at: timestampSchema(),
                    updated_at: timestampSchema(),
                },
            },
            FaqItem: {
                type: 'object',
                required: ['id', 'question', 'answer', 'is_active', 'version'],
                properties: {
                    id: uuidSchema(),
                    question: { type: 'string', example: 'Apakah menerima pesanan snackbox minimal 20 kotak?' },
                    answer: { type: 'string', example: 'Ya, pemesanan snackbox dilayani minimal 20 kotak melalui WhatsApp resmi.' },
                    is_active: { type: 'boolean' },
                    version: { type: 'integer', minimum: 1 },
                    created_at: timestampSchema(),
                    updated_at: timestampSchema(),
                },
            },
            FeedbackRecord: {
                type: 'object',
                required: ['id', 'customer_name', 'rating', 'review', 'publication_status', 'version'],
                properties: {
                    id: uuidSchema(),
                    period_id: { ...uuidSchema(), nullable: true },
                    source_text: { type: 'string', nullable: true },
                    customer_name: { type: 'string', example: 'Rina' },
                    rating: { type: 'integer', minimum: 1, maximum: 5, example: 5 },
                    review: { type: 'string', example: 'Rotinya lembut dan pengantaran tepat waktu.' },
                    publication_status: { type: 'string', enum: ['PENDING', 'PUBLISHED', 'HIDDEN'] },
                    version: { type: 'integer', minimum: 1 },
                    submitted_at: timestampSchema(),
                    moderated_at: { ...timestampSchema(), nullable: true },
                    deleted_at: { ...timestampSchema(), nullable: true },
                },
            },
            PublicFeedbackRecord: {
                type: 'object',
                required: [
                    'id',
                    'customer_name',
                    'rating',
                    'review',
                    'is_event_feedback',
                    'publication_status',
                    'submitted_at',
                ],
                properties: {
                    id: uuidSchema(),
                    customer_name: { type: 'string', example: 'Dina' },
                    rating: { type: 'integer', minimum: 1, maximum: 5, example: 5 },
                    review: { type: 'string', example: 'Rotinya lembut dan pengantaran tepat waktu.' },
                    source_text: { type: 'string', nullable: true, example: 'Instagram' },
                    is_event_feedback: { type: 'boolean', example: false },
                    publication_status: { type: 'string', enum: ['PENDING', 'PUBLISHED', 'HIDDEN'] },
                    submitted_at: timestampSchema(),
                },
            },
            PublicProduct: {
                type: 'object',
                required: ['id', 'category_id', 'category_name', 'name', 'retail_price', 'primary_image_url', 'images'],
                properties: {
                    id: uuidSchema(),
                    category_id: uuidSchema(),
                    category_name: { type: 'string', example: 'Roti Manis' },
                    name: { type: 'string', example: 'Double Choco' },
                    retail_price: moneySchema('12000.00'),
                    description: { type: 'string', nullable: true },
                    composition: { type: 'string', nullable: true },
                    primary_image_url: { type: 'string', format: 'uri', nullable: true },
                    images: {
                        type: 'array',
                        items: {
                            type: 'object',
                            required: ['id', 'url', 'position', 'is_primary'],
                            properties: {
                                id: uuidSchema(),
                                url: { type: 'string', format: 'uri' },
                                position: { type: 'integer', minimum: 0 },
                                is_primary: { type: 'boolean' },
                            },
                        },
                    },
                },
            },
            PublicSnackboxItem: {
                type: 'object',
                required: ['id', 'category_id', 'category_name', 'name', 'primary_image_url', 'images'],
                properties: {
                    id: uuidSchema(),
                    category_id: uuidSchema(),
                    category_name: { type: 'string', example: 'Kue Basah' },
                    name: { type: 'string', example: 'Lemper Ayam' },
                    description: { type: 'string', nullable: true },
                    composition: { type: 'string', nullable: true },
                    primary_image_url: { type: 'string', format: 'uri', nullable: true },
                    images: {
                        type: 'array',
                        items: {
                            type: 'object',
                            required: ['id', 'url', 'position', 'is_primary'],
                            properties: {
                                id: uuidSchema(),
                                url: { type: 'string', format: 'uri' },
                                position: { type: 'integer', minimum: 0 },
                                is_primary: { type: 'boolean' },
                            },
                        },
                    },
                },
            },
            PublicEventPeriod: {
                type: 'object',
                required: ['id', 'starts_at', 'ends_at', 'location'],
                properties: {
                    id: uuidSchema(),
                    starts_at: timestampSchema(),
                    ends_at: timestampSchema(),
                    location: { type: 'string', example: 'Gedung Smesco Lt. 3, Jakarta Selatan' },
                },
            },
            PublicEventTopProduct: {
                type: 'object',
                required: ['id', 'name', 'primary_image_url'],
                properties: {
                    id: uuidSchema(),
                    name: { type: 'string', example: 'Double Choco' },
                    primary_image_url: { type: 'string', format: 'uri', nullable: true },
                },
            },
            PublicEvent: {
                type: 'object',
                required: ['id', 'name', 'description', 'image_url', 'status', 'starts_at', 'ends_at', 'location', 'periods', 'top_products'],
                properties: {
                    id: uuidSchema(),
                    name: { type: 'string', example: 'Bazar Smesco Jakarta' },
                    description: { type: 'string', nullable: true },
                    image_url: { type: 'string', format: 'uri', nullable: true },
                    status: { type: 'string', enum: ['ongoing', 'upcoming', 'completed'] },
                    starts_at: timestampSchema(),
                    ends_at: timestampSchema(),
                    location: { type: 'string', example: 'Gedung Smesco Lt. 3, Jakarta Selatan' },
                    periods: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/PublicEventPeriod' },
                    },
                    top_products: {
                        type: 'array',
                        maxItems: 2,
                        items: { $ref: '#/components/schemas/PublicEventTopProduct' },
                    },
                },
            },
            PublicFaq: {
                type: 'object',
                required: ['id', 'question', 'answer'],
                properties: {
                    id: uuidSchema(),
                    question: { type: 'string', example: 'Apakah menerima pesanan snack box minimal 20 kotak?' },
                    answer: { type: 'string', example: 'Ya, pemesanan snack box dilayani melalui WhatsApp resmi.' },
                },
            },
            DemandForecastFeatureSummary: {
                type: 'object',
                required: ['lag_2', 'lag_3', 'rolling_mean_4'],
                properties: {
                    lag_2: { type: 'number', nullable: true, example: 6 },
                    lag_3: { type: 'number', nullable: true, example: 10 },
                    rolling_mean_4: { type: 'number', nullable: true, example: 7.5 },
                },
            },
            DemandForecastPredictionItem: {
                type: 'object',
                required: [
                    'product_id',
                    'product_code',
                    'product_name',
                    'forecast_date',
                    'target_week_start',
                    'target_week_end',
                    'eligible',
                    'prediction_mode',
                    'predicted_weekly_qty_w4',
                    'lower_bound_p10',
                    'upper_bound_p90',
                    'note',
                    'features',
                ],
                properties: {
                    product_id: uuidSchema('UUID produk di database AK Bakery.'),
                    product_code: { type: 'string', nullable: true, example: 'P015' },
                    product_name: { type: 'string', example: 'Bolen Coklat Keju' },
                    forecast_date: wibDateSchema('Tanggal awal pekan target W4 (sama dengan target_week_start).'),
                    target_week_start: wibDateSchema('Tanggal mulai pekan target W4 (Rabu).'),
                    target_week_end: wibDateSchema('Tanggal selesai pekan target W4 (Selasa).'),
                    eligible: { type: 'boolean', example: true },
                    prediction_mode: {
                        type: 'string',
                        enum: ['ml_adaptive_ridge_fs02', 'historical_median_fallback', 'not_supported_unknown_sku'],
                        example: 'ml_adaptive_ridge_fs02',
                    },
                    predicted_weekly_qty_w4: { type: 'number', nullable: true, example: 8.69 },
                    lower_bound_p10: { type: 'number', nullable: true, example: 3.46 },
                    upper_bound_p90: { type: 'number', nullable: true, example: 13.19 },
                    note: { type: 'string' },
                    features: { $ref: '#/components/schemas/DemandForecastFeatureSummary' },
                },
            },
            DemandForecastData: {
                type: 'object',
                required: [
                    'model_name',
                    'model_version',
                    'channel_kind',
                    'week_definition',
                    'lead_time_days',
                    'as_of_date',
                    'origin_week_start',
                    'origin_week_end',
                    'target_week_start',
                    'target_week_end',
                    'generated_at',
                    'warnings',
                    'predictions',
                ],
                properties: {
                    model_name: { type: 'string', nullable: true, example: 'Adaptive50+Ridge(a=50.0) log1p' },
                    model_version: { type: 'string', nullable: true, example: '1.1.0' },
                    channel_kind: { type: 'string', enum: ['CONSIGNMENT'], example: 'CONSIGNMENT' },
                    week_definition: { type: 'string', enum: ['W-TUE'], example: 'W-TUE' },
                    lead_time_days: { type: 'integer', example: 6 },
                    as_of_date: wibDateSchema('Tanggal acuan analisis WIB.'),
                    origin_week_start: wibDateSchema('Tanggal mulai pekan asal W3 (Rabu).'),
                    origin_week_end: wibDateSchema('Tanggal selesai pekan asal W3 (Selasa).'),
                    target_week_start: wibDateSchema('Tanggal mulai pekan target W4 (Rabu).'),
                    target_week_end: wibDateSchema('Tanggal selesai pekan target W4 (Selasa).'),
                    generated_at: timestampSchema(),
                    warnings: { type: 'array', items: { type: 'string' } },
                    predictions: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/DemandForecastPredictionItem' },
                    },
                },
            },
        },
    },
};

module.exports = {
    OPENAPI_BASE,
    uuidSchema,
    moneySchema,
    wibDateSchema,
    timestampSchema,
    qParam,
    pathUuidParam,
    enumParam,
    boolStringParam,
    stdListParams,
    jsonBody,
    okRes,
    createdRes,
    op,
};
