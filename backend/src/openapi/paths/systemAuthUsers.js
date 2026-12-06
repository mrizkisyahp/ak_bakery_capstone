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

const paths = {
    '/': {
        get: op({
            operationId: 'getRootWelcome',
            tags: ['System'],
            summary: 'Root API welcome message',
            security: [],
            errorCodes: [500],
            responses: {
                200: {
                    description: 'Pesan sambutan API backend.',
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['status', 'message'],
                                properties: {
                                    status: { type: 'string', enum: ['success'] },
                                    message: { type: 'string' },
                                },
                            },
                        },
                    },
                },
            },
        }),
    },
    '/api/v1/health': {
        get: op({
            operationId: 'getHealth',
            tags: ['System'],
            summary: 'Health check API backend',
            security: [],
            errorCodes: [500],
            responses: {
                200: okRes('Backend berjalan normal.', {
                    type: 'object',
                    required: ['service', 'version', 'timestamp'],
                    properties: {
                        service: { type: 'string', example: 'ak_bakery_backend' },
                        version: { type: 'string', example: '1.0.0' },
                        timestamp: timestampSchema(),
                    },
                }),
            },
        }),
    },
    '/api/v1/auth/login': {
        post: op({
            operationId: 'authLogin',
            tags: ['Auth'],
            summary: 'Login akun staf dan buat sesi HttpOnly',
            description: 'Memvalidasi username/email + password (Argon2id), menegakkan dual rate limit (IPv6 /64 + identifier), dan menyetel cookie sesi HttpOnly.',
            security: [],
            requestBody: jsonBody({
                type: 'object',
                required: ['identifier', 'password'],
                additionalProperties: false,
                properties: {
                    identifier: { type: 'string', example: 'owner_ak', description: 'Username atau email aktif.' },
                    password: { type: 'string', format: 'password', example: 'KataSandiContoh!123' },
                },
            }),
            errorCodes: [400, 401, 403, 500],
            responses: {
                200: okRes('Login berhasil.', {
                    type: 'object',
                    required: ['user'],
                    properties: {
                        user: { $ref: '#/components/schemas/UserSummary' },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/auth/me': {
        get: op({
            operationId: 'authMe',
            tags: ['Auth'],
            summary: 'Ambil data sesi aktif',
            description: 'Diizinkan bahkan saat `must_change_password = true` agar frontend dapat mengarahkan ke alur ganti password.',
            errorCodes: [401, 500],
            responses: {
                200: okRes('Data sesi aktif.', {
                    type: 'object',
                    required: ['user'],
                    properties: {
                        user: { $ref: '#/components/schemas/UserSummary' },
                    },
                }),
            },
        }),
    },
    '/api/v1/auth/logout': {
        post: op({
            operationId: 'authLogout',
            tags: ['Auth'],
            summary: 'Logout dan cabut sesi aktif',
            errorCodes: [401, 403, 500],
            responses: {
                200: okRes('Logout berhasil.', { type: 'object', nullable: true, example: null }),
            },
        }),
    },
    '/api/v1/auth/change-password': {
        post: op({
            operationId: 'authChangePassword',
            tags: ['Auth'],
            summary: 'Ganti password akun aktif dan rotasi sesi',
            requestBody: jsonBody({
                type: 'object',
                required: ['current_password', 'new_password'],
                additionalProperties: false,
                properties: {
                    current_password: { type: 'string', format: 'password' },
                    new_password: { type: 'string', format: 'password', minLength: 8 },
                },
            }),
            errorCodes: [400, 401, 403, 500],
            responses: {
                200: okRes('Password berhasil diperbarui dan sesi dirotasi.', {
                    type: 'object',
                    properties: {
                        user: { $ref: '#/components/schemas/UserSummary' },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/auth/forgot-password': {
        post: op({
            operationId: 'authForgotPassword',
            tags: ['Auth'],
            summary: 'Minta tautan reset password via email',
            description: 'Mengembalikan respons `200` identik (anti-enumerasi akun) dan mengirim email via Brevo HTTP API di luar transaksi DB.',
            security: [],
            requestBody: jsonBody({
                type: 'object',
                required: ['email'],
                additionalProperties: false,
                properties: {
                    email: { type: 'string', format: 'email', example: 'user@example.invalid' },
                },
            }),
            errorCodes: [400, 403, 500],
            responses: {
                200: okRes('Permintaan reset password diterima.', { type: 'object', nullable: true, example: null }),
                415: { $ref: '#/components/responses/GenericError' },
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/auth/reset-password': {
        post: op({
            operationId: 'authResetPassword',
            tags: ['Auth'],
            summary: 'Tetapkan password baru memakai token reset satu kali pakai',
            security: [],
            requestBody: jsonBody({
                type: 'object',
                required: ['token', 'new_password'],
                additionalProperties: false,
                properties: {
                    token: { type: 'string', minLength: 20, example: 'tok_contoh_reset_satu_kali_pakai' },
                    new_password: { type: 'string', format: 'password', minLength: 8 },
                },
            }),
            errorCodes: [400, 403, 500],
            responses: {
                200: okRes('Password berhasil direset.', {
                    type: 'object',
                    nullable: true,
                    example: null,
                }),
                415: { $ref: '#/components/responses/GenericError' },
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/users/me': {
        get: op({
            operationId: 'getMyUserProfile',
            tags: ['Users'],
            summary: 'Ambil profil pengguna aktif',
            errorCodes: [401, 500],
            responses: {
                200: okRes('Profil akun aktif.', {
                    type: 'object',
                    properties: { user: { $ref: '#/components/schemas/UserSummary' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateMyUserProfile',
            tags: ['Users'],
            summary: 'Perbarui profil diri sendiri (optimistic lock version opsional)',
            requestBody: jsonBody({
                type: 'object',
                additionalProperties: false,
                properties: {
                    full_name: { type: 'string', minLength: 2, maxLength: 120 },
                    email: { type: 'string', format: 'email' },
                    phone_number: { type: 'string', example: '081234567890' },
                    address: { type: 'string', maxLength: 500 },
                    version: { type: 'integer', minimum: 1 },
                },
            }),
            errorCodes: [400, 401, 403, 409, 500],
            responses: {
                200: okRes('Profil berhasil diperbarui.', {
                    type: 'object',
                    properties: { user: { $ref: '#/components/schemas/UserSummary' } },
                }),
            },
        }),
    },
    '/api/v1/users': {
        get: op({
            operationId: 'listUsers',
            tags: ['Users'],
            summary: 'Daftar akun pengguna (SUPERADMIN)',
            parameters: [
                qParam('page', { type: 'integer', minimum: 1, maximum: 10000, default: 1 }, 'Nomor halaman.'),
                qParam('limit', { type: 'integer', minimum: 1, maximum: 100, default: 20 }, 'Jumlah item per halaman.'),
                enumParam('role', ['SUPERADMIN', 'ADMIN', 'SPG'], 'Filter role pengguna.'),
                boolStringParam('is_active', 'Filter status aktif akun.'),
                qParam('search', { type: 'string', maxLength: 100 }, 'Cari berdasarkan nama, username, atau email.'),
            ],
            responses: {
                200: okRes('Daftar pengguna.', {
                    type: 'object',
                    properties: {
                        users: { type: 'array', items: { $ref: '#/components/schemas/UserSummary' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createUser',
            tags: ['Users'],
            summary: 'Buat akun staf baru (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['full_name', 'username', 'email', 'phone_number', 'address', 'role', 'temporary_password'],
                additionalProperties: false,
                properties: {
                    full_name: { type: 'string', example: 'Budi Kasir' },
                    username: { type: 'string', example: 'budi_spg' },
                    email: { type: 'string', format: 'email', example: 'budi@example.invalid' },
                    phone_number: { type: 'string', example: '081234567891' },
                    address: { type: 'string', example: 'Jl. Contoh No. 2' },
                    role: { type: 'string', enum: ['SUPERADMIN', 'ADMIN', 'SPG'] },
                    temporary_password: { type: 'string', format: 'password', minLength: 8 },
                },
            }),
            errorCodes: [400, 401, 403, 409, 500],
            responses: {
                201: createdRes('Pengguna berhasil dibuat.', {
                    type: 'object',
                    properties: { user: { $ref: '#/components/schemas/UserSummary' } },
                }),
            },
        }),
    },
    '/api/v1/users/{id}': {
        parameters: [pathUuidParam('id', 'UUID pengguna.')],
        get: op({
            operationId: 'getUserById',
            tags: ['Users'],
            summary: 'Detail pengguna (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail pengguna.', {
                    type: 'object',
                    properties: { user: { $ref: '#/components/schemas/UserSummary' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateUserById',
            tags: ['Users'],
            summary: 'Perbarui role/status/profil pengguna (SUPERADMIN)',
            description: 'Menjaga kuorum minimal 1 SUPERADMIN aktif melalui advisory lock dan mencabut sesi/token reset bila role/status/email berubah. Optimistic lock `version` bersifat opsional pada schema namun disarankan.',
            requestBody: jsonBody({
                type: 'object',
                additionalProperties: false,
                properties: {
                    full_name: { type: 'string' },
                    username: { type: 'string' },
                    email: { type: 'string', format: 'email' },
                    phone_number: { type: 'string' },
                    address: { type: 'string' },
                    role: { type: 'string', enum: ['SUPERADMIN', 'ADMIN', 'SPG'] },
                    is_active: { type: 'boolean' },
                    version: { type: 'integer', minimum: 1 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Pengguna berhasil diperbarui.', {
                    type: 'object',
                    properties: { user: { $ref: '#/components/schemas/UserSummary' } },
                }),
            },
        }),
    },
    '/api/v1/audit-logs': {
        get: op({
            operationId: 'listAuditLogs',
            tags: ['Audit'],
            summary: 'Daftar log audit append-only (SUPERADMIN)',
            parameters: [
                ...stdListParams({ defaultSortOrder: 'desc', includeSearch: false }),
                qParam('entity_type', { type: 'string' }, 'Jenis entitas target.'),
                qParam('entity_id', uuidSchema(), 'UUID entitas target.'),
                qParam('actor_id', uuidSchema(), 'UUID aktor pelaku.'),
                qParam('operation_id', uuidSchema(), 'UUID operasi transaksi.'),
                qParam('action', { type: 'string' }, 'Nama aksi audit.'),
                qParam('from_date', wibDateSchema(), 'Filter tanggal mulai WIB (YYYY-MM-DD).'),
                qParam('to_date', wibDateSchema(), 'Filter tanggal akhir WIB (YYYY-MM-DD).'),
            ],
            responses: {
                200: okRes('Daftar log audit.', {
                    type: 'object',
                    properties: {
                        audit_logs: {
                            type: 'array',
                            items: {
                                type: 'object',
                                properties: {
                                    id: uuidSchema(),
                                    actor_id: { ...uuidSchema(), nullable: true },
                                    action: { type: 'string' },
                                    entity_type: { type: 'string' },
                                    entity_id: uuidSchema(),
                                    operation_id: uuidSchema(),
                                    before_data: { type: 'object', additionalProperties: true, nullable: true },
                                    after_data: { type: 'object', additionalProperties: true, nullable: true },
                                    reason: { type: 'string', nullable: true },
                                    created_at: timestampSchema(),
                                },
                            },
                        },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
    },
};

module.exports = paths;
