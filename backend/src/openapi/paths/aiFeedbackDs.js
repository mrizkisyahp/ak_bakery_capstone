const {
    op,
    jsonBody,
    okRes,
    createdRes,
    qParam,
    pathUuidParam,
    enumParam,
    boolStringParam,
    stdListParams,
    uuidSchema,
    wibDateSchema,
    timestampSchema,
} = require('../components');

const WEBSITE_SETTING_KEYS = ['brand_profile', 'whatsapp_order', 'contact_info', 'social_links', 'announcement_banner', 'hero_slides'];

const dsScopeParams = [
    qParam('from_date', wibDateSchema(), 'Filter tanggal awal WIB (rentang from_date..to_date maksimal 731 hari inklusif).'),
    qParam('to_date', wibDateSchema(), 'Filter tanggal akhir WIB (rentang from_date..to_date maksimal 731 hari inklusif).'),
    qParam('channel_id', uuidSchema(), 'Filter UUID kanal penjualan.'),
    enumParam('channel_kind', ['EVENT', 'CONSIGNMENT', 'ONLINE', 'DIRECT'], 'Filter jenis kanal penjualan.'),
    qParam('partner_id', uuidSchema(), 'Filter UUID mitra konsinyasi.'),
    qParam('branch_id', uuidSchema(), 'Filter UUID cabang konsinyasi.'),
    qParam('event_id', uuidSchema(), 'Filter UUID event.'),
    qParam('period_id', uuidSchema(), 'Filter UUID periode event.'),
];

const paths = {
    '/api/v1/faqs': {
        get: op({
            operationId: 'listFaqs',
            tags: ['FAQ & AI Sync'],
            summary: 'Daftar FAQ knowledge base beserta status sync Qdrant terakhir (SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['created_at', 'updated_at', 'is_active', 'question'], defaultSortBy: 'updated_at', defaultSortOrder: 'desc', includeSearch: false }),
                qParam('search', { type: 'string', maxLength: 200 }, 'Kata kunci pencarian parsial pada pertanyaan/jawaban FAQ (maks 200 karakter).'),
                boolStringParam('is_active', 'Filter status aktif FAQ.'),
                enumParam('sync_status', ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'], 'Filter status sync_jobs terakhir.'),
            ],
            responses: {
                200: okRes('Daftar FAQ chatbot.', {
                    type: 'object',
                    properties: {
                        faqs: { type: 'array', items: { $ref: '#/components/schemas/FaqItem' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createFaq',
            tags: ['FAQ & AI Sync'],
            summary: 'Buat FAQ baru dan antrekan outbox sync_jobs ke RAG AI (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['question', 'answer'],
                additionalProperties: false,
                properties: {
                    question: { type: 'string', minLength: 1, maxLength: 1000 },
                    answer: { type: 'string', minLength: 1, maxLength: 4000 },
                    is_active: { type: 'boolean', default: true },
                },
            }),
            errorCodes: [400, 401, 403, 500],
            responses: {
                201: createdRes('FAQ chatbot berhasil dibuat.', {
                    type: 'object',
                    properties: {
                        faq: { $ref: '#/components/schemas/FaqItem' },
                    },
                }),
            },
        }),
    },
    '/api/v1/faqs/{id}': {
        parameters: [pathUuidParam('id', 'UUID FAQ.')],
        get: op({
            operationId: 'getFaqById',
            tags: ['FAQ & AI Sync'],
            summary: 'Detail FAQ chatbot (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail FAQ chatbot.', {
                    type: 'object',
                    properties: { faq: { $ref: '#/components/schemas/FaqItem' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateFaq',
            tags: ['FAQ & AI Sync'],
            summary: 'Perbarui/nonaktifkan FAQ dan trigger UPSERT/DELETE sync_jobs (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    question: { type: 'string', minLength: 1, maxLength: 1000 },
                    answer: { type: 'string', minLength: 1, maxLength: 4000 },
                    is_active: { type: 'boolean' },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('FAQ chatbot berhasil diperbarui.', {
                    type: 'object',
                    properties: {
                        faq: { $ref: '#/components/schemas/FaqItem' },
                    },
                }),
            },
        }),
        delete: op({
            operationId: 'deleteFaq',
            tags: ['FAQ & AI Sync'],
            summary: 'Hapus permanen FAQ dan jadwalkan DELETE ke Qdrant (SUPERADMIN)',
            parameters: [qParam('version', { type: 'integer', minimum: 1 }, 'Optimistic lock version opsional.')],
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('FAQ chatbot berhasil dihapus.', {
                    type: 'object',
                    required: ['deleted_faq_id', 'sync_job'],
                    properties: {
                        deleted_faq_id: uuidSchema(),
                        sync_job: { $ref: '#/components/schemas/SyncJobRecord' },
                    },
                }),
            },
        }),
    },
    '/api/v1/sync-jobs': {
        get: op({
            operationId: 'listSyncJobs',
            tags: ['FAQ & AI Sync'],
            summary: 'Daftar antrean outbox sync_jobs FAQ -> AI service (SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['updated_at', 'created_at', 'next_retry_at', 'attempt_count'], defaultSortBy: 'updated_at', defaultSortOrder: 'desc', includeSearch: false }),
                enumParam('entity_type', ['FAQ'], 'Filter jenis entitas.'),
                qParam('entity_id', uuidSchema(), 'Filter UUID entitas.'),
                enumParam('operation', ['UPSERT', 'DELETE'], 'Filter operasi sinkronisasi.'),
                enumParam('status', ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'], 'Filter status job.'),
            ],
            responses: {
                200: okRes('Daftar antrean sync_jobs.', {
                    type: 'object',
                    required: ['sync_jobs', 'summary', 'pagination'],
                    properties: {
                        sync_jobs: { type: 'array', items: { $ref: '#/components/schemas/SyncJobRecord' } },
                        summary: { $ref: '#/components/schemas/SyncJobListSummary' },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
    },
    '/api/v1/sync-jobs/{id}': {
        parameters: [pathUuidParam('id', 'UUID sync job.')],
        get: op({
            operationId: 'getSyncJobById',
            tags: ['FAQ & AI Sync'],
            summary: 'Detail sync job (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail sync job.', {
                    type: 'object',
                    properties: { sync_job: { $ref: '#/components/schemas/SyncJobRecord' } },
                }),
            },
        }),
    },
    '/api/v1/sync-jobs/process': {
        post: op({
            operationId: 'processSyncJobsAsOwner',
            tags: ['FAQ & AI Sync'],
            summary: 'Proses manual antrean sync_jobs jatuh tempo (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                additionalProperties: false,
                properties: {
                    limit: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
                },
            }, false),
            errorCodes: [400, 401, 403, 415, 500],
            responses: {
                200: okRes('Pemrosesan sync_jobs selesai.', { $ref: '#/components/schemas/SyncJobProcessResult' }),
            },
        }),
    },
    '/api/v1/sync-jobs/{id}/retry': {
        parameters: [pathUuidParam('id', 'UUID sync job.')],
        post: op({
            operationId: 'retrySyncJob',
            tags: ['FAQ & AI Sync'],
            summary: 'Paksa retry 1 sync job gagal/pending (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Retry sync job diproses.', {
                    type: 'object',
                    properties: { sync_job: { $ref: '#/components/schemas/SyncJobRecord' } },
                }),
            },
        }),
    },
    '/api/v1/internal/sync-jobs/process': {
        post: op({
            operationId: 'processSyncJobsInternalCron',
            tags: ['FAQ & AI Sync'],
            summary: 'Trigger worker cron internal pemroses sync_jobs (wajib header X-Cron-Secret)',
            security: [{ cronSecretAuth: [] }],
            requestBody: jsonBody({
                type: 'object',
                additionalProperties: false,
                properties: {
                    limit: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
                },
            }, false),
            errorCodes: [400, 401, 415, 500],
            responses: {
                200: okRes('Pemrosesan antrean sync_jobs selesai.', { $ref: '#/components/schemas/SyncJobProcessResult' }),
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/internal/idempotency/prune': {
        post: op({
            operationId: 'pruneIdempotencyInternalCron',
            tags: ['System'],
            summary: 'Bersihkan record idempotency final yang melewati batas retensi (wajib header X-Cron-Secret)',
            security: [{ cronSecretAuth: [] }],
            requestBody: jsonBody({
                type: 'object',
                additionalProperties: false,
                properties: {
                    retention_days: { type: 'integer', minimum: 1, maximum: 3650, default: 30 },
                    limit: { type: 'integer', minimum: 1, maximum: 10000, default: 1000 },
                },
            }, false),
            errorCodes: [400, 401, 415, 500],
            responses: {
                200: okRes('Pembersihan record idempotency selesai.', {
                    type: 'object',
                    required: ['deleted_count', 'retention_days', 'limit'],
                    properties: {
                        deleted_count: { type: 'integer', minimum: 0 },
                        retention_days: { type: 'integer', minimum: 1 },
                        limit: { type: 'integer', minimum: 1 },
                    },
                }),
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/public/chat/messages': {
        get: op({
            operationId: 'listPublicChatMessages',
            tags: ['Chatbot'],
            summary: 'Ambil riwayat percakapan chatbot milik cookie sesi browser aktif (tanpa login)',
            security: [{ chatCookieAuth: [] }, {}],
            parameters: [
                qParam('page', { type: 'integer', minimum: 1, maximum: 10000, default: 1 }, 'Nomor halaman.'),
                qParam('limit', { type: 'integer', minimum: 1, maximum: 100, default: 50 }, 'Jumlah pesan per halaman.'),
                enumParam('sort_order', ['asc', 'desc'], 'Urutan waktu pesan.', 'asc'),
            ],
            errorCodes: [400, 500],
            responses: {
                200: okRes('Riwayat percakapan chatbot.', {
                    type: 'object',
                    required: ['session', 'messages', 'pagination'],
                    properties: {
                        session: {
                            allOf: [{ $ref: '#/components/schemas/ChatSessionRecord' }],
                            nullable: true,
                        },
                        messages: { type: 'array', items: { $ref: '#/components/schemas/PublicChatMessage' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
        post: op({
            operationId: 'sendPublicChatMessage',
            tags: ['Chatbot'],
            summary: 'Kirim pesan ke gateway chatbot AI dan simpan sesi anonim cookie HttpOnly',
            description: 'Menyimpan pesan USER & `chat_requests(PENDING)` di TX1 -> memanggil FastAPI AI di luar transaksi -> menyimpan balasan ASSISTANT atau FAILED di TX2. Wajib mengirim salah satu antara header `Idempotency-Key` atau field body `request_key` (jika keduanya dikirim nilainya harus identik). Pesan publik tidak membocorkan `model_name`, `intent`, maupun `error_code`.',
            security: [{ chatCookieAuth: [] }, {}],
            parameters: [
                {
                    name: 'Idempotency-Key',
                    in: 'header',
                    required: false,
                    description: 'Alternatif untuk body.request_key (wajib kirim salah satu antara header Idempotency-Key atau body.request_key).',
                    schema: { type: 'string', minLength: 1, maxLength: 128, pattern: '^[A-Za-z0-9._:-]+$' },
                },
            ],
            requestBody: jsonBody({
                type: 'object',
                required: ['message'],
                additionalProperties: false,
                properties: {
                    message: { type: 'string', minLength: 1, maxLength: 2000, example: 'Apakah toko buka hari Minggu?' },
                    request_key: { type: 'string', minLength: 1, maxLength: 128, pattern: '^[A-Za-z0-9._:-]+$' },
                },
            }),
            errorCodes: [400, 403, 409, 415, 500],
            responses: {
                200: okRes('Respons chatbot (replay idempotent).', {
                    type: 'object',
                    required: ['session', 'request', 'user_message', 'assistant_message', 'idempotent_replay'],
                    properties: {
                        session: { $ref: '#/components/schemas/ChatSessionRecord' },
                        request: { $ref: '#/components/schemas/PublicChatRequest' },
                        user_message: { $ref: '#/components/schemas/PublicChatMessage' },
                        assistant_message: {
                            allOf: [{ $ref: '#/components/schemas/PublicChatMessage' }],
                            nullable: true,
                        },
                        idempotent_replay: { type: 'boolean', example: true },
                    },
                }),
                201: createdRes('Pesan diproses oleh layanan chatbot.', {
                    type: 'object',
                    required: ['session', 'request', 'user_message', 'assistant_message', 'idempotent_replay'],
                    properties: {
                        session: { $ref: '#/components/schemas/ChatSessionRecord' },
                        request: { $ref: '#/components/schemas/PublicChatRequest' },
                        user_message: { $ref: '#/components/schemas/PublicChatMessage' },
                        assistant_message: { $ref: '#/components/schemas/PublicChatMessage' },
                        idempotent_replay: { type: 'boolean', example: false },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                502: {
                    description: 'AI-Service gagal merespons dengan valid (`502 Bad Gateway`); pesan USER & status `FAILED` tetap tersimpan.',
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['status', 'message', 'data'],
                                properties: {
                                    status: { type: 'string', enum: ['error'] },
                                    message: { type: 'string' },
                                    data: {
                                        type: 'object',
                                        properties: {
                                            session: { $ref: '#/components/schemas/ChatSessionRecord' },
                                            request: { $ref: '#/components/schemas/PublicChatRequest' },
                                            user_message: { $ref: '#/components/schemas/PublicChatMessage' },
                                            assistant_message: { allOf: [{ $ref: '#/components/schemas/PublicChatMessage' }], nullable: true },
                                            idempotent_replay: { type: 'boolean', example: false },
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
                504: {
                    description: 'AI-Service melewati batas waktu (`504 Gateway Timeout`); pesan USER tetap tersimpan.',
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['status', 'message', 'data'],
                                properties: {
                                    status: { type: 'string', enum: ['error'] },
                                    message: { type: 'string' },
                                    data: {
                                        type: 'object',
                                        properties: {
                                            session: { $ref: '#/components/schemas/ChatSessionRecord' },
                                            request: { $ref: '#/components/schemas/PublicChatRequest' },
                                            user_message: { $ref: '#/components/schemas/PublicChatMessage' },
                                            assistant_message: { allOf: [{ $ref: '#/components/schemas/PublicChatMessage' }], nullable: true },
                                            idempotent_replay: { type: 'boolean', example: false },
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
            },
        }),
    },
    '/api/v1/chat-sessions': {
        get: op({
            operationId: 'listChatSessions',
            tags: ['Chatbot'],
            summary: 'Evaluasi daftar sesi chatbot anonim tanpa token_hash (SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['last_activity_at', 'created_at'], defaultSortBy: 'last_activity_at', defaultSortOrder: 'desc', includeSearch: false }),
                boolStringParam('include_expired', 'Sertakan sesi yang sudah kedaluwarsa.', 'true'),
                boolStringParam('has_failed_request', 'Filter sesi yang memiliki chat_requests FAILED.'),
                qParam('created_from', wibDateSchema(), 'Filter tanggal buat awal WIB.'),
                qParam('created_to', wibDateSchema(), 'Filter tanggal buat akhir WIB.'),
            ],
            responses: {
                200: okRes('Daftar sesi chatbot.', {
                    type: 'object',
                    required: ['sessions', 'pagination'],
                    properties: {
                        sessions: { type: 'array', items: { $ref: '#/components/schemas/ChatSessionRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
    },
    '/api/v1/chat-sessions/retention/cleanup': {
        post: op({
            operationId: 'cleanupChatRetentionAsOwner',
            tags: ['Chatbot'],
            summary: 'Jalankan manual cleanup retensi pesan chat > 30 hari & sesi kosong ber-batch (SUPERADMIN)',
            requestBody: jsonBody({ type: 'object', additionalProperties: false, properties: {} }, false),
            errorCodes: [400, 401, 403, 415, 500],
            responses: {
                200: okRes('Pembersihan retensi chat selesai.', { $ref: '#/components/schemas/ChatRetentionCleanupResult' }),
            },
        }),
    },
    '/api/v1/chat-sessions/{id}': {
        parameters: [pathUuidParam('id', 'UUID sesi chatbot.')],
        get: op({
            operationId: 'getChatSessionById',
            tags: ['Chatbot'],
            summary: 'Detail sesi chatbot anonim (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail sesi chatbot.', {
                    type: 'object',
                    properties: { session: { $ref: '#/components/schemas/ChatSessionRecord' } },
                }),
            },
        }),
    },
    '/api/v1/chat-sessions/{id}/messages': {
        parameters: [pathUuidParam('id', 'UUID sesi chatbot.')],
        get: op({
            operationId: 'listOwnerChatSessionMessages',
            tags: ['Chatbot'],
            summary: 'Riwayat pesan pada 1 sesi chatbot untuk evaluasi kualitas AI (SUPERADMIN)',
            parameters: [
                qParam('page', { type: 'integer', minimum: 1, maximum: 10000, default: 1 }, 'Nomor halaman.'),
                qParam('limit', { type: 'integer', minimum: 1, maximum: 100, default: 50 }, 'Jumlah pesan per halaman.'),
                enumParam('role', ['USER', 'ASSISTANT'], 'Filter pengirim pesan.'),
                enumParam('sort_order', ['asc', 'desc'], 'Urutan waktu pesan.', 'asc'),
            ],
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Riwayat pesan sesi chatbot.', {
                    type: 'object',
                    required: ['session', 'messages', 'pagination'],
                    properties: {
                        session: { $ref: '#/components/schemas/ChatSessionRecord' },
                        messages: { type: 'array', items: { $ref: '#/components/schemas/ChatMessageRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
    },
    '/api/v1/chat-requests': {
        get: op({
            operationId: 'listChatRequests',
            tags: ['Chatbot'],
            summary: 'Log status & latensi request chatbot ke AI service (SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['created_at', 'finished_at'], defaultSortBy: 'created_at', defaultSortOrder: 'desc', includeSearch: false }),
                qParam('session_id', uuidSchema(), 'Filter UUID sesi chat.'),
                enumParam('status', ['PENDING', 'SUCCEEDED', 'FAILED'], 'Filter status request.'),
                qParam('error_code', { type: 'string', maxLength: 100 }, 'Filter kode error AI.'),
                qParam('created_from', wibDateSchema(), 'Filter tanggal awal WIB.'),
                qParam('created_to', wibDateSchema(), 'Filter tanggal akhir WIB.'),
            ],
            responses: {
                200: okRes('Daftar permintaan chatbot.', {
                    type: 'object',
                    required: ['requests', 'pagination'],
                    properties: {
                        requests: { type: 'array', items: { $ref: '#/components/schemas/ChatRequestRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
    },
    '/api/v1/internal/chat/retention/cleanup': {
        post: op({
            operationId: 'cleanupChatRetentionInternalCron',
            tags: ['Chatbot'],
            summary: 'Cron cleanup retensi chat 30 hari (wajib header X-Cron-Secret)',
            security: [{ cronSecretAuth: [] }],
            requestBody: jsonBody({ type: 'object', additionalProperties: false, properties: {} }, false),
            errorCodes: [400, 401, 415, 500],
            responses: {
                200: okRes('Pembersihan retensi chat selesai.', { $ref: '#/components/schemas/ChatRetentionCleanupResult' }),
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/feedback-links': {
        get: op({
            operationId: 'listFeedbackLinks',
            tags: ['Feedback & CMS'],
            summary: 'Daftar tautan QR feedback event (ADMIN & SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['created_at', 'revoked_at'], defaultSortBy: 'created_at', defaultSortOrder: 'desc' }),
                qParam('period_id', uuidSchema(), 'Filter UUID periode event.'),
                qParam('event_id', uuidSchema(), 'Filter UUID event.'),
                boolStringParam('is_revoked', 'Filter status pencabutan tautan.'),
            ],
            responses: {
                200: okRes('Daftar tautan feedback QR.', {
                    type: 'object',
                    required: ['feedback_links', 'pagination'],
                    properties: {
                        feedback_links: { type: 'array', items: { $ref: '#/components/schemas/FeedbackLinkRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createFeedbackLink',
            tags: ['Feedback & CMS'],
            summary: 'Terbitkan tautan QR feedback untuk 1 periode event (ADMIN & SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['period_id'],
                additionalProperties: false,
                properties: {
                    period_id: uuidSchema(),
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 415, 500],
            responses: {
                201: createdRes('Tautan feedback QR berhasil dibuat.', {
                    type: 'object',
                    properties: { feedback_link: { $ref: '#/components/schemas/FeedbackLinkRecord' } },
                }),
            },
        }),
    },
    '/api/v1/feedback-links/{id}': {
        parameters: [pathUuidParam('id', 'UUID feedback link.')],
        get: op({
            operationId: 'getFeedbackLinkById',
            tags: ['Feedback & CMS'],
            summary: 'Detail tautan feedback QR (ADMIN & SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail tautan feedback QR.', {
                    type: 'object',
                    properties: { feedback_link: { $ref: '#/components/schemas/FeedbackLinkRecord' } },
                }),
            },
        }),
    },
    '/api/v1/feedback-links/{id}/revoke': {
        parameters: [pathUuidParam('id', 'UUID feedback link.')],
        post: op({
            operationId: 'revokeFeedbackLink',
            tags: ['Feedback & CMS'],
            summary: 'Cabut permanen tautan feedback QR (ADMIN & SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                additionalProperties: false,
                properties: {
                    reason: { type: 'string', nullable: true, maxLength: 500 },
                },
            }, false),
            errorCodes: [400, 401, 403, 404, 409, 415, 500],
            responses: {
                200: okRes('Tautan feedback QR berhasil dicabut.', {
                    type: 'object',
                    properties: { feedback_link: { $ref: '#/components/schemas/FeedbackLinkRecord' } },
                }),
            },
        }),
    },
    '/api/v1/feedbacks': {
        get: op({
            operationId: 'listAdminFeedbacks',
            tags: ['Feedback & CMS'],
            summary: 'Daftar ulasan pelanggan untuk moderasi (ADMIN & SUPERADMIN; include_deleted hanya SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['submitted_at', 'rating', 'publication_status', 'moderated_at'], defaultSortBy: 'submitted_at', defaultSortOrder: 'desc', includeSearch: false }),
                qParam('search', { type: 'string', maxLength: 100 }, 'Kata kunci pencarian parsial pada customer_name, organization, review, atau source_text (opsional).'),
                enumParam('publication_status', ['PENDING', 'PUBLISHED', 'HIDDEN'], 'Filter status moderasi.'),
                qParam('period_id', uuidSchema(), 'Filter UUID periode event.'),
                qParam('event_id', uuidSchema(), 'Filter UUID event.'),
                qParam('rating', { type: 'integer', minimum: 1, maximum: 5 }, 'Filter rating bintang 1-5.'),
                boolStringParam('include_deleted', 'Sertakan feedback soft-delete (khusus SUPERADMIN).', 'false'),
            ],
            responses: {
                200: okRes('Daftar feedback pelanggan.', {
                    type: 'object',
                    properties: {
                        feedbacks: { type: 'array', items: { $ref: '#/components/schemas/FeedbackRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
    },
    '/api/v1/feedbacks/{id}': {
        parameters: [pathUuidParam('id', 'UUID feedback.')],
        get: op({
            operationId: 'getAdminFeedbackById',
            tags: ['Feedback & CMS'],
            summary: 'Detail feedback pelanggan (ADMIN & SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail feedback pelanggan.', {
                    type: 'object',
                    properties: { feedback: { $ref: '#/components/schemas/FeedbackRecord' } },
                }),
            },
        }),
        delete: op({
            operationId: 'softDeleteFeedback',
            tags: ['Feedback & CMS'],
            summary: 'Soft-delete feedback pelanggan (SUPERADMIN-only per D2)',
            parameters: [qParam('version', { type: 'integer', minimum: 1 }, 'Optimistic lock version wajib.', true)],
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Feedback berhasil dihapus.', {
                    type: 'object',
                    properties: { feedback: { $ref: '#/components/schemas/FeedbackRecord' } },
                }),
            },
        }),
    },
    '/api/v1/feedbacks/{id}/moderation': {
        parameters: [pathUuidParam('id', 'UUID feedback.')],
        patch: op({
            operationId: 'moderateFeedback',
            tags: ['Feedback & CMS'],
            summary: 'Moderasi publikasi feedback ke PUBLISHED atau HIDDEN (ADMIN & SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version', 'publication_status'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    publication_status: { type: 'string', enum: ['PUBLISHED', 'HIDDEN'] },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 415, 500],
            responses: {
                200: okRes('Status moderasi feedback berhasil diperbarui.', {
                    type: 'object',
                    properties: { feedback: { $ref: '#/components/schemas/FeedbackRecord' } },
                }),
            },
        }),
    },
    '/api/v1/website-settings': {
        get: op({
            operationId: 'listWebsiteSettings',
            tags: ['Feedback & CMS'],
            summary: 'Daftar seluruh pengaturan CMS website terizinkan (ADMIN & SUPERADMIN)',
            responses: {
                200: okRes('Daftar pengaturan website.', {
                    type: 'object',
                    required: ['settings', 'available_keys'],
                    properties: {
                        settings: { type: 'array', items: { $ref: '#/components/schemas/WebsiteSettingRecord' } },
                        available_keys: { type: 'array', items: { type: 'string', enum: WEBSITE_SETTING_KEYS } },
                    },
                }),
            },
        }),
    },
    '/api/v1/website-settings/{key}': {
        parameters: [
            {
                name: 'key',
                in: 'path',
                required: true,
                description: 'Key pengaturan website yang diizinkan.',
                schema: { type: 'string', enum: WEBSITE_SETTING_KEYS },
            },
        ],
        get: op({
            operationId: 'getWebsiteSettingByKey',
            tags: ['Feedback & CMS'],
            summary: 'Detail pengaturan CMS website berdasarkan key (ADMIN & SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail pengaturan website.', {
                    type: 'object',
                    properties: { setting: { $ref: '#/components/schemas/WebsiteSettingRecord' } },
                }),
            },
        }),
        put: op({
            operationId: 'upsertWebsiteSetting',
            tags: ['Feedback & CMS'],
            summary: 'Buat atau perbarui pengaturan CMS website (ADMIN & SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['value'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1, description: 'Wajib saat update setting yang sudah ada.' },
                    value: { type: 'object', description: 'Objek JSON konfigurasi spesifik untuk key CMS terkait.' },
                },
            }),
            errorCodes: [400, 401, 403, 409, 415, 500],
            responses: {
                200: okRes('Pengaturan website berhasil diperbarui.', {
                    type: 'object',
                    properties: { setting: { $ref: '#/components/schemas/WebsiteSettingRecord' } },
                }),
                201: createdRes('Pengaturan website berhasil dibuat.', {
                    type: 'object',
                    properties: { setting: { $ref: '#/components/schemas/WebsiteSettingRecord' } },
                }),
            },
        }),
    },
    '/api/v1/public/feedback-links/{code}': {
        parameters: [
            {
                name: 'code',
                in: 'path',
                required: true,
                description: 'Public code URL-safe dari QR feedback event.',
                schema: { type: 'string', minLength: 16, maxLength: 128 },
            },
        ],
        get: op({
            operationId: 'getPublicFeedbackLinkByCode',
            tags: ['Feedback & CMS'],
            summary: 'Metadata dan status aktif tautan QR feedback publik (tanpa login)',
            security: [],
            errorCodes: [400, 404, 500],
            responses: {
                200: okRes('Metadata tautan feedback QR.', {
                    type: 'object',
                    properties: { feedback_link: { $ref: '#/components/schemas/PublicFeedbackLinkDto' } },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/public/feedbacks': {
        post: op({
            operationId: 'submitPublicFeedback',
            tags: ['Feedback & CMS'],
            summary: 'Kirim ulasan pelanggan (publik, QR public_code XOR source_text, selalu masuk PENDING)',
            description: 'Kirim `public_code` (tanpa `source_text`) untuk feedback QR event, ATAU kirim `source_text` (tanpa `public_code`) untuk feedback umum.',
            security: [],
            requestBody: jsonBody({
                oneOf: [
                    {
                        type: 'object',
                        required: ['public_code', 'customer_name', 'rating', 'review'],
                        additionalProperties: false,
                        properties: {
                            public_code: {
                                type: 'string',
                                minLength: 16,
                                maxLength: 128,
                                pattern: '^[A-Za-z0-9_-]{16,128}$',
                                description: 'Kode QR feedback periode event.',
                            },
                            customer_name: { type: 'string', minLength: 1, maxLength: 120, example: 'Dina' },
                            organization: { type: 'string', nullable: true, maxLength: 120, example: 'PT Maju Bersama' },
                            rating: { type: 'integer', minimum: 1, maximum: 5, example: 5 },
                            review: { type: 'string', minLength: 1, maxLength: 2000 },
                        },
                    },
                    {
                        type: 'object',
                        required: ['customer_name', 'rating', 'review', 'source_text'],
                        additionalProperties: false,
                        properties: {
                            customer_name: { type: 'string', minLength: 1, maxLength: 120, example: 'Dina' },
                            organization: { type: 'string', nullable: true, maxLength: 120, example: 'PT Maju Bersama' },
                            rating: { type: 'integer', minimum: 1, maximum: 5, example: 5 },
                            review: { type: 'string', minLength: 1, maxLength: 2000 },
                            source_text: { type: 'string', minLength: 1, maxLength: 150, example: 'Instagram' },
                        },
                    },
                ],
            }),
            errorCodes: [400, 403, 404, 409, 415, 500],
            responses: {
                201: createdRes('Feedback berhasil dikirim dan menunggu moderasi.', {
                    type: 'object',
                    properties: { feedback: { $ref: '#/components/schemas/PublicFeedbackRecord' } },
                }),
                410: {
                    description: 'Tautan QR feedback telah dicabut, kedaluwarsa, atau event sudah tidak aktif (`410 Gone`).',
                    content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
                },
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
        get: op({
            operationId: 'listPublicFeedbacks',
            tags: ['Feedback & CMS'],
            summary: 'Daftar ulasan pelanggan terpublikasi (PUBLISHED) beserta ringkasan rating (tanpa login)',
            security: [],
            parameters: [
                ...stdListParams({ sortFields: ['submitted_at', 'rating'], defaultSortBy: 'submitted_at', defaultSortOrder: 'desc', includeSearch: false }),
                qParam('rating', { type: 'integer', minimum: 1, maximum: 5 }, 'Filter rating 1-5.'),
            ],
            errorCodes: [400, 500],
            responses: {
                200: okRes('Daftar ulasan pelanggan terpublikasi.', {
                    type: 'object',
                    required: ['feedbacks', 'pagination', 'summary'],
                    properties: {
                        summary: { $ref: '#/components/schemas/FeedbackListSummary' },
                        feedbacks: { type: 'array', items: { $ref: '#/components/schemas/PublicFeedbackRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/public/website-settings': {
        get: op({
            operationId: 'listPublicWebsiteSettings',
            tags: ['Feedback & CMS'],
            summary: 'Ambil seluruh pengaturan publik CMS website (tanpa login)',
            security: [],
            errorCodes: [400, 500],
            responses: {
                200: okRes('Pengaturan publik website.', {
                    type: 'object',
                    required: ['settings'],
                    properties: {
                        settings: {
                            type: 'array',
                            items: { $ref: '#/components/schemas/PublicWebsiteSettingRecord' },
                        },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/public/website-settings/{key}': {
        parameters: [
            {
                name: 'key',
                in: 'path',
                required: true,
                description: 'Key pengaturan publik website yang diizinkan.',
                schema: { type: 'string', enum: WEBSITE_SETTING_KEYS },
            },
        ],
        get: op({
            operationId: 'getPublicWebsiteSettingByKey',
            tags: ['Feedback & CMS'],
            summary: 'Detail 1 key pengaturan publik CMS website (tanpa login)',
            security: [],
            errorCodes: [400, 404, 500],
            responses: {
                200: okRes('Detail pengaturan publik website.', {
                    type: 'object',
                    properties: { setting: { $ref: '#/components/schemas/PublicWebsiteSettingRecord' } },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/public/faqs': {
        get: op({
            operationId: 'listPublicFaqs',
            tags: ['FAQ & AI Sync'],
            summary: 'Daftar FAQ aktif untuk quick-question chips chatbot publik tanpa metadata sync internal (tanpa login)',
            security: [],
            parameters: [
                qParam('limit', { type: 'integer', minimum: 1, maximum: 50, default: 20 }, 'Jumlah maksimum FAQ aktif (1-50).'),
            ],
            errorCodes: [400, 500],
            responses: {
                200: okRes('Daftar FAQ publik.', {
                    type: 'object',
                    properties: {
                        faqs: { type: 'array', items: { $ref: '#/components/schemas/PublicFaq' } },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/service-credentials': {
        get: op({
            operationId: 'listServiceCredentials',
            tags: ['Data Science & Forecast'],
            summary: 'Daftar kredensial token layanan DS_READ tanpa token/hash (SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['created_at', 'expires_at', 'last_used_at', 'label'], defaultSortBy: 'created_at', defaultSortOrder: 'desc' }),
                enumParam('status', ['ACTIVE', 'EXPIRED', 'REVOKED'], 'Filter status kredensial.'),
                enumParam('scope', ['DS_READ'], 'Filter scope izin kredensial.'),
            ],
            responses: {
                200: okRes('Daftar kredensial layanan.', {
                    type: 'object',
                    required: ['items', 'pagination'],
                    properties: {
                        items: { type: 'array', items: { $ref: '#/components/schemas/ServiceCredentialRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createServiceCredential',
            tags: ['Data Science & Forecast'],
            summary: 'Terbitkan token DS_READ baru (`ak_ds_...`, plain token tampil tepat 1 kali) (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['label'],
                additionalProperties: false,
                properties: {
                    label: { type: 'string', minLength: 1, maxLength: 120, example: 'DS Notebook Pipeline' },
                    scope: { type: 'string', enum: ['DS_READ'], default: 'DS_READ' },
                    expires_in_days: { type: 'integer', minimum: 1, maximum: 365 },
                    expires_at: timestampSchema(),
                },
            }),
            errorCodes: [400, 401, 403, 415, 500],
            responses: {
                201: createdRes('Kredensial layanan berhasil dibuat.', {
                    type: 'object',
                    required: ['service_credential', 'token'],
                    properties: {
                        service_credential: { $ref: '#/components/schemas/ServiceCredentialRecord' },
                        token: { type: 'string', example: 'ak_ds_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef' },
                    },
                }),
            },
        }),
    },
    '/api/v1/service-credentials/{id}': {
        parameters: [pathUuidParam('id', 'UUID kredensial layanan.')],
        get: op({
            operationId: 'getServiceCredentialById',
            tags: ['Data Science & Forecast'],
            summary: 'Detail kredensial layanan DS_READ (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail kredensial layanan.', {
                    type: 'object',
                    properties: { service_credential: { $ref: '#/components/schemas/ServiceCredentialRecord' } },
                }),
            },
        }),
    },
    '/api/v1/service-credentials/{id}/revoke': {
        parameters: [pathUuidParam('id', 'UUID kredensial layanan.')],
        post: op({
            operationId: 'revokeServiceCredential',
            tags: ['Data Science & Forecast'],
            summary: 'Cabut token kredensial layanan DS_READ secara permanen (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                additionalProperties: false,
                properties: {
                    reason: { type: 'string', minLength: 1, maxLength: 500, nullable: true },
                },
            }, false),
            errorCodes: [400, 401, 403, 404, 409, 415, 500],
            responses: {
                200: okRes('Kredensial layanan berhasil dicabut.', {
                    type: 'object',
                    properties: { service_credential: { $ref: '#/components/schemas/ServiceCredentialRecord' } },
                }),
            },
        }),
    },
    '/api/v1/ds/sales-items': {
        get: op({
            operationId: 'getDsSalesItemsDataset',
            tags: ['Data Science & Forecast'],
            summary: 'Ekspor kurasi dataset sales-items (PRODUCT/SNACKBOX/PACKAGE_COMPONENT, bebas PII) (DS_READ)',
            description: 'Mendukung paginasi hingga `page * limit <= 100000` dan rentang `from_date..to_date` maksimal 731 hari inklusif.',
            security: [{ serviceBearerAuth: [] }, { serviceTokenHeader: [] }],
            parameters: [
                ...stdListParams({ defaultLimit: 100, maxLimit: 500, includeSearch: false }).filter((p) => p.name !== 'sort_order'),
                ...dsScopeParams,
                qParam('product_id', uuidSchema(), 'Filter UUID produk.'),
                qParam('snackbox_id', uuidSchema(), 'Filter UUID snackbox.'),
                enumParam('payment_method', ['TUNAI', 'QRIS', 'TRANSFER'], 'Filter metode pembayaran.'),
                enumParam('line_type', ['PRODUCT', 'SNACKBOX', 'PACKAGE_COMPONENT'], 'Filter jenis baris transaksi.'),
                boolStringParam('include_void', 'Sertakan transaksi VOID.', 'false'),
            ],
            errorCodes: [400, 401, 403, 500],
            responses: {
                200: okRes('Dataset item penjualan Data Science.', {
                    type: 'object',
                    required: ['dataset', 'dataset_meta', 'filters', 'items', 'pagination'],
                    properties: {
                        dataset: { type: 'string', example: 'sales_items' },
                        dataset_meta: { $ref: '#/components/schemas/DsDatasetMeta' },
                        filters: {
                            type: 'object',
                            properties: {
                                from_date: { ...wibDateSchema(), nullable: true },
                                to_date: { ...wibDateSchema(), nullable: true },
                                channel_id: { ...uuidSchema(), nullable: true },
                                channel_kind: { type: 'string', nullable: true },
                                partner_id: { ...uuidSchema(), nullable: true },
                                branch_id: { ...uuidSchema(), nullable: true },
                                event_id: { ...uuidSchema(), nullable: true },
                                period_id: { ...uuidSchema(), nullable: true },
                                product_id: { ...uuidSchema(), nullable: true },
                                snackbox_id: { ...uuidSchema(), nullable: true },
                                payment_method: { type: 'string', nullable: true },
                                line_type: { type: 'string', nullable: true },
                                include_void: { type: 'boolean' },
                            },
                        },
                        items: { type: 'array', items: { $ref: '#/components/schemas/DsSalesItemRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/ds/daily-stocks': {
        get: op({
            operationId: 'getDsDailyStocksDataset',
            tags: ['Data Science & Forecast'],
            summary: 'Ekspor kurasi dataset stok harian & sell-through event (DS_READ)',
            description: 'Mendukung paginasi hingga `page * limit <= 100000` dan rentang `from_date..to_date` maksimal 731 hari inklusif.',
            security: [{ serviceBearerAuth: [] }, { serviceTokenHeader: [] }],
            parameters: [
                ...stdListParams({ defaultLimit: 100, maxLimit: 500, includeSearch: false }).filter((p) => p.name !== 'sort_order'),
                qParam('from_date', wibDateSchema(), 'Filter tanggal stok awal WIB (maks 731 hari inklusif).'),
                qParam('to_date', wibDateSchema(), 'Filter tanggal stok akhir WIB (maks 731 hari inklusif).'),
                qParam('event_id', uuidSchema(), 'Filter UUID event.'),
                qParam('period_id', uuidSchema(), 'Filter UUID periode event.'),
                qParam('product_id', uuidSchema(), 'Filter UUID produk.'),
                qParam('category_id', uuidSchema(), 'Filter UUID kategori produk.'),
            ],
            errorCodes: [400, 401, 403, 500],
            responses: {
                200: okRes('Dataset stok harian event Data Science.', {
                    type: 'object',
                    required: ['dataset', 'dataset_meta', 'filters', 'items', 'pagination'],
                    properties: {
                        dataset: { type: 'string', example: 'daily_stocks' },
                        dataset_meta: { $ref: '#/components/schemas/DsDatasetMeta' },
                        filters: {
                            type: 'object',
                            properties: {
                                from_date: { ...wibDateSchema(), nullable: true },
                                to_date: { ...wibDateSchema(), nullable: true },
                                event_id: { ...uuidSchema(), nullable: true },
                                period_id: { ...uuidSchema(), nullable: true },
                                product_id: { ...uuidSchema(), nullable: true },
                                category_id: { ...uuidSchema(), nullable: true },
                            },
                        },
                        items: { type: 'array', items: { $ref: '#/components/schemas/DsDailyStockRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/ds/expenses': {
        get: op({
            operationId: 'getDsExpensesDataset',
            tags: ['Data Science & Forecast'],
            summary: 'Ekspor kurasi dataset pengeluaran & klasifikasi report_treatment (DS_READ)',
            description: 'Mendukung paginasi hingga `page * limit <= 100000` dan rentang `from_date..to_date` maksimal 731 hari inklusif.',
            security: [{ serviceBearerAuth: [] }, { serviceTokenHeader: [] }],
            parameters: [
                ...stdListParams({ defaultLimit: 100, maxLimit: 500, includeSearch: false }).filter((p) => p.name !== 'sort_order'),
                qParam('from_date', wibDateSchema(), 'Filter tanggal awal WIB (maks 731 hari inklusif).'),
                qParam('to_date', wibDateSchema(), 'Filter tanggal akhir WIB (maks 731 hari inklusif).'),
                qParam('category_id', uuidSchema(), 'Filter UUID kategori pengeluaran.'),
                enumParam('report_treatment', ['OPERATING_EXPENSE', 'COGS_PURCHASE', 'OWNER_DRAW_OR_PETTY_CASH', 'UNCLASSIFIED'], 'Filter perlakuan laporan D1.'),
                enumParam('payment_method', ['TUNAI', 'QRIS', 'TRANSFER'], 'Filter metode pembayaran.'),
                qParam('event_id', uuidSchema(), 'Filter UUID event.'),
                qParam('period_id', uuidSchema(), 'Filter UUID periode event.'),
                qParam('partner_id', uuidSchema(), 'Filter UUID mitra konsinyasi.'),
                qParam('branch_id', uuidSchema(), 'Filter UUID cabang konsinyasi.'),
                boolStringParam('include_void', 'Sertakan transaksi VOID.', 'false'),
            ],
            errorCodes: [400, 401, 403, 500],
            responses: {
                200: okRes('Dataset pengeluaran Data Science.', {
                    type: 'object',
                    required: ['dataset', 'dataset_meta', 'filters', 'items', 'pagination'],
                    properties: {
                        dataset: { type: 'string', example: 'expenses' },
                        dataset_meta: { $ref: '#/components/schemas/DsDatasetMeta' },
                        filters: {
                            type: 'object',
                            properties: {
                                from_date: { ...wibDateSchema(), nullable: true },
                                to_date: { ...wibDateSchema(), nullable: true },
                                category_id: { ...uuidSchema(), nullable: true },
                                report_treatment: { type: 'string', nullable: true },
                                payment_method: { type: 'string', nullable: true },
                                event_id: { ...uuidSchema(), nullable: true },
                                period_id: { ...uuidSchema(), nullable: true },
                                partner_id: { ...uuidSchema(), nullable: true },
                                branch_id: { ...uuidSchema(), nullable: true },
                                include_void: { type: 'boolean' },
                            },
                        },
                        items: { type: 'array', items: { $ref: '#/components/schemas/DsExpenseRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/ds/catalog': {
        get: op({
            operationId: 'getDsCatalogDataset',
            tags: ['Data Science & Forecast'],
            summary: 'Snapshot referensi master katalog, snackbox, & kanal untuk pipeline DS (DS_READ)',
            security: [{ serviceBearerAuth: [] }, { serviceTokenHeader: [] }],
            parameters: [boolStringParam('include_inactive', 'Sertakan entitas nonaktif.', 'true')],
            errorCodes: [400, 401, 403, 500],
            responses: {
                200: okRes('Dataset referensi katalog Data Science.', { $ref: '#/components/schemas/DsCatalogData' }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/forecasts/demand': {
        post: op({
            operationId: 'requestDemandForecast',
            tags: ['Data Science & Forecast'],
            summary: 'Hitung fitur mingguan W-TUE Transmart dan ambil prediksi permintaan mingguan dari service Python AI/DS (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                additionalProperties: false,
                properties: {
                    horizon_days: { type: 'integer', minimum: 1, maximum: 90, default: 14, example: 14 },
                    as_of_date: wibDateSchema(),
                    product_ids: { type: 'array', minItems: 1, maxItems: 100, uniqueItems: true, items: uuidSchema() },
                    channel_kind: { type: 'string', enum: ['CONSIGNMENT'] },
                    partner_id: uuidSchema(),
                    force_refresh: { type: 'boolean', default: false, description: 'Jika true, lewati cache snapshot dan hitung ulang langsung ke layanan AI.' },
                },
            }),
            errorCodes: [400, 401, 403, 404, 415, 500],
            responses: {
                200: okRes('Prediksi permintaan produk berhasil diambil.', { $ref: '#/components/schemas/DemandForecastData' }),
                502: { $ref: '#/components/responses/UpstreamGatewayError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
                504: { $ref: '#/components/responses/UpstreamGatewayError' },
            },
        }),
    },
};

module.exports = paths;
