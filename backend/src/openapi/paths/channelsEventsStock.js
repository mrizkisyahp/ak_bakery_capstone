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
    '/api/v1/sales-channels': {
        get: op({
            operationId: 'listSalesChannels',
            tags: ['Channels & Consignment'],
            summary: 'Daftar kanal penjualan (SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['name', 'channel_kind', 'created_at', 'updated_at'], defaultSortBy: 'name', defaultSortOrder: 'asc' }),
                boolStringParam('is_active', 'Filter status aktif kanal.'),
                enumParam('channel_kind', ['EVENT', 'CONSIGNMENT', 'ONLINE', 'DIRECT'], 'Filter jenis kanal penjualan.'),
            ],
            responses: {
                200: okRes('Daftar kanal penjualan.', {
                    type: 'object',
                    properties: {
                        sales_channels: { type: 'array', items: { $ref: '#/components/schemas/SalesChannel' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createSalesChannel',
            tags: ['Channels & Consignment'],
            summary: 'Buat kanal penjualan baru (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['name', 'channel_kind'],
                additionalProperties: false,
                properties: {
                    name: { type: 'string', example: 'Bazaar Akhir Pekan' },
                    channel_kind: { type: 'string', enum: ['EVENT', 'CONSIGNMENT', 'ONLINE', 'DIRECT'] },
                    is_active: { type: 'boolean', default: true },
                },
            }),
            errorCodes: [400, 401, 403, 409, 500],
            responses: {
                201: createdRes('Kanal penjualan berhasil dibuat.', {
                    type: 'object',
                    properties: { sales_channel: { $ref: '#/components/schemas/SalesChannel' } },
                }),
            },
        }),
    },
    '/api/v1/sales-channels/{id}': {
        parameters: [pathUuidParam('id', 'UUID kanal penjualan.')],
        get: op({
            operationId: 'getSalesChannelById',
            tags: ['Channels & Consignment'],
            summary: 'Detail kanal penjualan (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail kanal penjualan.', {
                    type: 'object',
                    properties: { sales_channel: { $ref: '#/components/schemas/SalesChannel' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateSalesChannel',
            tags: ['Channels & Consignment'],
            summary: 'Perbarui kanal penjualan (SUPERADMIN; cegah ubah channel_kind bila sudah dipakai transaksi)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version'],
                additionalProperties: false,
                properties: {
                    name: { type: 'string' },
                    channel_kind: { type: 'string', enum: ['EVENT', 'CONSIGNMENT', 'ONLINE', 'DIRECT'] },
                    is_active: { type: 'boolean' },
                    version: { type: 'integer', minimum: 1 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Kanal penjualan berhasil diperbarui.', {
                    type: 'object',
                    properties: { sales_channel: { $ref: '#/components/schemas/SalesChannel' } },
                }),
            },
        }),
    },
    '/api/v1/consignment-partners': {
        get: op({
            operationId: 'listConsignmentPartners',
            tags: ['Channels & Consignment'],
            summary: 'Daftar mitra konsinyasi (SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['name', 'created_at', 'updated_at'], defaultSortBy: 'name', defaultSortOrder: 'asc' }),
                boolStringParam('is_active', 'Filter status aktif mitra.'),
            ],
            responses: {
                200: okRes('Daftar mitra konsinyasi.', {
                    type: 'object',
                    properties: {
                        partners: { type: 'array', items: { $ref: '#/components/schemas/ConsignmentPartner' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createConsignmentPartner',
            tags: ['Channels & Consignment'],
            summary: 'Buat mitra konsinyasi baru (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['name'],
                additionalProperties: false,
                properties: {
                    name: { type: 'string', example: 'Transmart' },
                    is_active: { type: 'boolean', default: true },
                },
            }),
            errorCodes: [400, 401, 403, 409, 500],
            responses: {
                201: createdRes('Mitra konsinyasi berhasil dibuat.', {
                    type: 'object',
                    properties: { partner: { $ref: '#/components/schemas/ConsignmentPartner' } },
                }),
            },
        }),
    },
    '/api/v1/consignment-partners/{id}': {
        parameters: [pathUuidParam('id', 'UUID mitra konsinyasi.')],
        get: op({
            operationId: 'getConsignmentPartnerById',
            tags: ['Channels & Consignment'],
            summary: 'Detail mitra konsinyasi (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail mitra konsinyasi.', {
                    type: 'object',
                    properties: { partner: { $ref: '#/components/schemas/ConsignmentPartner' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateConsignmentPartner',
            tags: ['Channels & Consignment'],
            summary: 'Perbarui mitra konsinyasi (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version'],
                additionalProperties: false,
                properties: {
                    name: { type: 'string' },
                    is_active: { type: 'boolean' },
                    version: { type: 'integer', minimum: 1 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Mitra konsinyasi berhasil diperbarui.', {
                    type: 'object',
                    properties: { partner: { $ref: '#/components/schemas/ConsignmentPartner' } },
                }),
            },
        }),
    },
    '/api/v1/consignment-branches': {
        get: op({
            operationId: 'listConsignmentBranches',
            tags: ['Channels & Consignment'],
            summary: 'Daftar cabang konsinyasi (SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['name', 'created_at', 'updated_at'], defaultSortBy: 'name', defaultSortOrder: 'asc' }),
                qParam('partner_id', uuidSchema(), 'Filter UUID mitra konsinyasi.'),
                boolStringParam('is_active', 'Filter status aktif cabang.'),
            ],
            responses: {
                200: okRes('Daftar cabang konsinyasi.', {
                    type: 'object',
                    properties: {
                        branches: { type: 'array', items: { $ref: '#/components/schemas/ConsignmentBranch' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createConsignmentBranch',
            tags: ['Channels & Consignment'],
            summary: 'Buat cabang konsinyasi baru (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['partner_id', 'name'],
                additionalProperties: false,
                properties: {
                    partner_id: uuidSchema(),
                    name: { type: 'string', example: 'Transmart Dewi Sartika' },
                    address: { type: 'string', nullable: true },
                    city: { type: 'string', nullable: true, example: 'Depok' },
                    branch_code: { type: 'string', nullable: true, example: 'TM-DPK-01' },
                    is_active: { type: 'boolean', default: true },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                201: createdRes('Cabang konsinyasi berhasil dibuat.', {
                    type: 'object',
                    properties: { branch: { $ref: '#/components/schemas/ConsignmentBranch' } },
                }),
            },
        }),
    },
    '/api/v1/consignment-branches/{id}': {
        parameters: [pathUuidParam('id', 'UUID cabang konsinyasi.')],
        get: op({
            operationId: 'getConsignmentBranchById',
            tags: ['Channels & Consignment'],
            summary: 'Detail cabang konsinyasi (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail cabang konsinyasi.', {
                    type: 'object',
                    properties: { branch: { $ref: '#/components/schemas/ConsignmentBranch' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateConsignmentBranch',
            tags: ['Channels & Consignment'],
            summary: 'Perbarui cabang konsinyasi (SUPERADMIN; cegah reparent jika sudah direferensikan di keuangan)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version'],
                additionalProperties: false,
                properties: {
                    partner_id: uuidSchema(),
                    name: { type: 'string' },
                    address: { type: 'string', nullable: true },
                    city: { type: 'string', nullable: true },
                    branch_code: { type: 'string', nullable: true },
                    is_active: { type: 'boolean' },
                    version: { type: 'integer', minimum: 1 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Cabang konsinyasi berhasil diperbarui.', {
                    type: 'object',
                    properties: { branch: { $ref: '#/components/schemas/ConsignmentBranch' } },
                }),
            },
        }),
    },
    '/api/v1/events': {
        get: op({
            operationId: 'listEvents',
            tags: ['Events & SPG'],
            summary: 'Daftar master event (SUPERADMIN & ADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['name', 'created_at', 'updated_at'], defaultSortBy: 'created_at', defaultSortOrder: 'desc' }),
                boolStringParam('is_active', 'Filter status aktif operasional event.'),
                boolStringParam('is_published', 'Filter status publikasi landing page event.'),
            ],
            responses: {
                200: okRes('Daftar event.', {
                    type: 'object',
                    properties: {
                        events: { type: 'array', items: { $ref: '#/components/schemas/EventRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createEvent',
            tags: ['Events & SPG'],
            summary: 'Buat master event baru (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['name'],
                additionalProperties: false,
                properties: {
                    name: { type: 'string', example: 'Bazaar Ramadhan 2026' },
                    description: { type: 'string', nullable: true },
                    image_url: { type: 'string', format: 'uri', nullable: true },
                    is_active: { type: 'boolean', default: true },
                    is_published: { type: 'boolean', default: false },
                },
            }),
            errorCodes: [400, 401, 403, 500],
            responses: {
                201: createdRes('Event berhasil dibuat.', {
                    type: 'object',
                    properties: { event: { $ref: '#/components/schemas/EventRecord' } },
                }),
            },
        }),
    },
    '/api/v1/events/{id}': {
        parameters: [pathUuidParam('id', 'UUID event.')],
        get: op({
            operationId: 'getEventById',
            tags: ['Events & SPG'],
            summary: 'Detail event (SUPERADMIN & ADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail event.', {
                    type: 'object',
                    properties: { event: { $ref: '#/components/schemas/EventRecord' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateEvent',
            tags: ['Events & SPG'],
            summary: 'Perbarui event (SUPERADMIN penuh; ADMIN hanya description, image_url, is_published)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version'],
                additionalProperties: false,
                properties: {
                    name: { type: 'string' },
                    description: { type: 'string', nullable: true },
                    image_url: { type: 'string', format: 'uri', nullable: true },
                    is_active: { type: 'boolean' },
                    is_published: { type: 'boolean' },
                    version: { type: 'integer', minimum: 1 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Event berhasil diperbarui.', {
                    type: 'object',
                    properties: { event: { $ref: '#/components/schemas/EventRecord' } },
                }),
            },
        }),
        delete: op({
            operationId: 'deleteEvent',
            tags: ['Events & SPG'],
            summary: 'Hapus permanen event tanpa transaksi keuangan (SUPERADMIN, Safe Hard Delete)',
            requestBody: jsonBody({
                type: 'object',
                required: ['reason'],
                additionalProperties: false,
                properties: {
                    reason: { type: 'string', minLength: 5, maxLength: 500, example: 'Event dibatalkan sebelum dimulai.' },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Event berhasil dihapus permanen.', {
                    type: 'object',
                    properties: {
                        deleted_event_id: uuidSchema(),
                        deleted_periods_count: { type: 'integer' },
                        deleted_counts: { type: 'object' },
                    },
                }),
            },
        }),
    },
    '/api/v1/event-periods': {
        get: op({
            operationId: 'listEventPeriods',
            tags: ['Events & SPG'],
            summary: 'Daftar periode event (SUPERADMIN & ADMIN read-only)',
            parameters: [
                ...stdListParams({ sortFields: ['starts_at', 'ends_at', 'created_at', 'updated_at'], defaultSortBy: 'starts_at', defaultSortOrder: 'desc' }),
                qParam('event_id', uuidSchema(), 'Filter UUID event.'),
                boolStringParam('active_only', 'Tampilkan hanya periode yang sedang aktif sekarang.'),
            ],
            responses: {
                200: okRes('Daftar periode event.', {
                    type: 'object',
                    properties: {
                        periods: { type: 'array', items: { $ref: '#/components/schemas/EventPeriodRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createEventPeriod',
            tags: ['Events & SPG'],
            summary: 'Buat periode event [starts_at, ends_at) baru (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['event_id', 'starts_at', 'ends_at', 'location'],
                additionalProperties: false,
                properties: {
                    event_id: uuidSchema(),
                    starts_at: { type: 'string', example: '2026-10-10', description: 'Tanggal YYYY-MM-DD (00:00 WIB) atau ISO timestamp berzona waktu.' },
                    ends_at: { type: 'string', example: '2026-10-12', description: 'Tanggal YYYY-MM-DD (inklusif di UI -> 00:00 WIB hari berikutnya) atau ISO timestamp eksklusif.' },
                    location: { type: 'string', example: 'Atrium Utama Mall Margocity' },
                },
            }),
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                201: createdRes('Periode event berhasil dibuat.', {
                    type: 'object',
                    properties: { period: { $ref: '#/components/schemas/EventPeriodRecord' } },
                }),
            },
        }),
    },
    '/api/v1/event-periods/{id}': {
        parameters: [pathUuidParam('id', 'UUID periode event.')],
        get: op({
            operationId: 'getEventPeriodById',
            tags: ['Events & SPG'],
            summary: 'Detail periode event (SUPERADMIN & ADMIN read-only)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail periode event.', {
                    type: 'object',
                    properties: { period: { $ref: '#/components/schemas/EventPeriodRecord' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateEventPeriod',
            tags: ['Events & SPG'],
            summary: 'Perbarui periode event (SUPERADMIN; dijaga Range Mutation Guard)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version'],
                additionalProperties: false,
                properties: {
                    starts_at: { type: 'string' },
                    ends_at: { type: 'string' },
                    location: { type: 'string' },
                    version: { type: 'integer', minimum: 1 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Periode event berhasil diperbarui.', {
                    type: 'object',
                    properties: { period: { $ref: '#/components/schemas/EventPeriodRecord' } },
                }),
            },
        }),
        delete: op({
            operationId: 'deleteEventPeriod',
            tags: ['Events & SPG'],
            summary: 'Hapus permanen periode event beserta seluruh data turunannya (SUPERADMIN, Cascade Hard Delete)',
            requestBody: jsonBody({
                type: 'object',
                required: ['reason', 'cascade'],
                additionalProperties: false,
                properties: {
                    reason: { type: 'string', minLength: 5, maxLength: 500, example: 'Jadwal bazar batal atau salah input tanggal.' },
                    cascade: { type: 'boolean', enum: [true] },
                },
            }),
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Periode event beserta data turunannya berhasil dihapus permanen.', {
                    type: 'object',
                    properties: {
                        deleted_period_id: uuidSchema(),
                        event_id: uuidSchema(),
                        deleted_counts: { type: 'object' },
                        financial_impact: { type: 'object' },
                    },
                }),
            },
        }),
    },
    '/api/v1/event-periods/{id}/delete-impact': {
        parameters: [pathUuidParam('id', 'UUID periode event.')],
        get: op({
            operationId: 'getEventPeriodDeleteImpact',
            tags: ['Events & SPG'],
            summary: 'Preview dampak & kerugian sebelum cascade hard delete periode event (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Ringkasan dampak penghapusan periode event.', {
                    type: 'object',
                    properties: {
                        period: { type: 'object' },
                        counts: { type: 'object' },
                        financial_impact: { type: 'object' },
                        warnings: { type: 'array', items: { type: 'string' } },
                    },
                }),
            },
        }),
    },
    '/api/v1/event-assignments': {
        get: op({
            operationId: 'listEventAssignments',
            tags: ['Events & SPG'],
            summary: 'Daftar penugasan SPG ke periode event (SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['starts_at', 'ends_at', 'created_at'], defaultSortBy: 'starts_at', defaultSortOrder: 'desc', includeSearch: false }),
                qParam('period_id', uuidSchema(), 'Filter UUID periode event.'),
                qParam('user_id', uuidSchema(), 'Filter UUID SPG.'),
                boolStringParam('include_revoked', 'Sertakan penugasan yang sudah dicabut.', 'false'),
                boolStringParam('active_only', 'Tampilkan hanya penugasan aktif saat ini.'),
                boolStringParam('include_summary', 'Sertakan ringkasan performa penjualan SPG & sisa stok booth periode.', 'false'),
            ],
            responses: {
                200: okRes('Daftar penugasan event.', {
                    type: 'object',
                    properties: {
                        assignments: { type: 'array', items: { $ref: '#/components/schemas/EventAssignmentRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createEventAssignment',
            tags: ['Events & SPG'],
            summary: 'Buat penugasan SPG non-overlap via GiST constraint (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['period_id', 'user_id'],
                additionalProperties: false,
                properties: {
                    period_id: uuidSchema(),
                    user_id: uuidSchema(),
                    starts_at: { type: 'string', example: '2026-10-10', description: 'Tanggal YYYY-MM-DD atau ISO-8601 berzona waktu (tidak boleh null).' },
                    ends_at: { type: 'string', example: '2026-10-12', description: 'Tanggal YYYY-MM-DD atau ISO-8601 berzona waktu (tidak boleh null).' },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                201: createdRes('Penugasan event berhasil dibuat.', {
                    type: 'object',
                    properties: { assignment: { $ref: '#/components/schemas/EventAssignmentRecord' } },
                }),
            },
        }),
    },
    '/api/v1/event-assignments/{id}': {
        parameters: [pathUuidParam('id', 'UUID penugasan event.')],
        get: op({
            operationId: 'getEventAssignmentById',
            tags: ['Events & SPG'],
            summary: 'Detail penugasan event (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail penugasan event.', {
                    type: 'object',
                    properties: { assignment: { $ref: '#/components/schemas/EventAssignmentRecord' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateEventAssignment',
            tags: ['Events & SPG'],
            summary: 'Ubah rentang waktu penugasan SPG (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version'],
                additionalProperties: false,
                properties: {
                    starts_at: { type: 'string', example: '2026-10-10', description: 'Tanggal YYYY-MM-DD atau ISO-8601 berzona waktu (tidak boleh null).' },
                    ends_at: { type: 'string', example: '2026-10-12', description: 'Tanggal YYYY-MM-DD atau ISO-8601 berzona waktu (tidak boleh null).' },
                    version: { type: 'integer', minimum: 1 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Penugasan event berhasil diperbarui.', {
                    type: 'object',
                    properties: { assignment: { $ref: '#/components/schemas/EventAssignmentRecord' } },
                }),
            },
        }),
    },
    '/api/v1/event-assignments/{id}/revoke': {
        parameters: [pathUuidParam('id', 'UUID penugasan event.')],
        post: op({
            operationId: 'revokeEventAssignment',
            tags: ['Events & SPG'],
            summary: 'Cabut penugasan SPG secara permanen (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Penugasan event berhasil dicabut.', {
                    type: 'object',
                    properties: { assignment: { $ref: '#/components/schemas/EventAssignmentRecord' } },
                }),
            },
        }),
    },
    '/api/v1/spg/active-assignment': {
        get: op({
            operationId: 'getSpgActiveAssignment',
            tags: ['Events & SPG'],
            summary: 'Status penugasan event aktif milik SPG yang login',
            responses: {
                200: okRes('Status penugasan aktif SPG.', {
                    type: 'object',
                    properties: {
                        has_active_assignment: { type: 'boolean' },
                        assignment: { allOf: [{ $ref: '#/components/schemas/EventAssignmentRecord' }], nullable: true },
                    },
                }),
            },
        }),
    },
    '/api/v1/spg/assignments': {
        get: op({
            operationId: 'listSpgAssignments',
            tags: ['Events & SPG'],
            summary: 'Daftar penugasan event milik SPG yang login (aktif, mendatang, atau selesai)',
            parameters: [
                ...stdListParams({ defaultSortOrder: 'asc', includeSearch: false }),
                enumParam(
                    'status',
                    ['active', 'ongoing', 'upcoming', 'completed', 'all'],
                    'Filter status jadwal penugasan SPG (default active = ongoing + upcoming).',
                    'active'
                ),
            ],
            responses: {
                200: okRes('Daftar penugasan event SPG.', {
                    type: 'object',
                    properties: {
                        assignments: { type: 'array', items: { $ref: '#/components/schemas/SpgAssignmentRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
    },
    '/api/v1/event-daily-stocks': {
        get: op({
            operationId: 'listEventDailyStocks',
            tags: ['Event Stock'],
            summary: 'Daftar alokasi & saldo stok harian event (SUPERADMIN & SPG aktif)',
            parameters: [
                ...stdListParams({ sortFields: ['stock_date', 'product_name', 'initial_stock', 'real_time_stock', 'created_at', 'updated_at'], defaultSortBy: 'stock_date', defaultSortOrder: 'desc', includeSearch: false }),
                qParam('period_id', uuidSchema(), 'Filter UUID periode event.'),
                qParam('product_id', uuidSchema(), 'Filter UUID produk.'),
                qParam('stock_date', wibDateSchema(), 'Filter tanggal stok persis (YYYY-MM-DD).'),
                qParam('from_date', wibDateSchema(), 'Filter tanggal stok awal.'),
                qParam('to_date', wibDateSchema(), 'Filter tanggal stok akhir.'),
            ],
            responses: {
                200: okRes('Daftar stok harian event.', {
                    type: 'object',
                    properties: {
                        daily_stocks: { type: 'array', items: { $ref: '#/components/schemas/EventDailyStockRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
    },
    '/api/v1/event-daily-stocks/{id}': {
        parameters: [pathUuidParam('id', 'UUID stok harian event.')],
        get: op({
            operationId: 'getEventDailyStockById',
            tags: ['Event Stock'],
            summary: 'Detail stok harian event tanpa daftar item pengiriman (SUPERADMIN & SPG aktif)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail stok harian event.', {
                    type: 'object',
                    properties: { daily_stock: { $ref: '#/components/schemas/EventDailyStockRecord' } },
                }),
            },
        }),
    },
    '/api/v1/event-daily-stocks/{id}/history': {
        parameters: [pathUuidParam('id', 'UUID stok harian event.')],
        get: op({
            operationId: 'listEventDailyStockHistory',
            tags: ['Event Stock'],
            summary: 'Riwayat mutasi stok_history per stok harian (SUPERADMIN & SPG aktif)',
            parameters: stdListParams({ defaultSortOrder: 'desc', includeSearch: false }),
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Riwayat mutasi stok harian event.', {
                    type: 'object',
                    properties: {
                        daily_stock: { $ref: '#/components/schemas/EventDailyStockRecord' },
                        history: { type: 'array', items: { $ref: '#/components/schemas/StockHistoryRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
    },
    '/api/v1/event-daily-stocks/{id}/correct': {
        parameters: [pathUuidParam('id', 'UUID stok harian event.')],
        post: op({
            operationId: 'correctEventDailyStock',
            tags: ['Event Stock'],
            summary: 'Koreksi saldo alokasi/tersedia stok harian secara teraudit (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version', 'reason'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    initial_stock: { type: 'integer', minimum: 0 },
                    real_time_stock: { type: 'integer', minimum: 0 },
                    reason: { type: 'string', minLength: 1, maxLength: 1000 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Stok harian event berhasil dikoreksi.', {
                    type: 'object',
                    properties: { daily_stock: { $ref: '#/components/schemas/EventDailyStockRecord' } },
                }),
            },
        }),
    },
    '/api/v1/stock-deliveries': {
        get: op({
            operationId: 'listStockDeliveries',
            tags: ['Event Stock'],
            summary: 'Daftar pengiriman stok event (SUPERADMIN & SPG aktif)',
            parameters: [
                ...stdListParams({ sortFields: ['sent_at', 'created_at'], defaultSortBy: 'sent_at', defaultSortOrder: 'desc', includeSearch: false }),
                qParam('period_id', uuidSchema(), 'Filter UUID periode event.'),
                enumParam('item_status', ['IN_TRANSIT', 'NEEDS_REVIEW', 'RECEIVED', 'CANCELLED'], 'Filter status item pengiriman.'),
                qParam('from_date', wibDateSchema(), 'Filter tanggal kirim awal.'),
                qParam('to_date', wibDateSchema(), 'Filter tanggal kirim akhir.'),
                boolStringParam('include_items', 'Sertakan array items pada tiap pengiriman (set false untuk header + item_counts saja).', 'true'),
            ],
            responses: {
                200: okRes('Daftar pengiriman stok event.', {
                    type: 'object',
                    properties: {
                        deliveries: { type: 'array', items: { $ref: '#/components/schemas/StockDeliveryRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createStockDelivery',
            tags: ['Event Stock'],
            summary: 'Buat pengiriman stok multi-produk ke periode event (SUPERADMIN, wajib Idempotency-Key)',
            parameters: [{ $ref: '#/components/parameters/IdempotencyKeyHeader' }],
            requestBody: jsonBody({
                type: 'object',
                required: ['period_id', 'target_date', 'items'],
                additionalProperties: false,
                properties: {
                    period_id: uuidSchema(),
                    target_date: wibDateSchema(),
                    dispatch_note: { type: 'string', nullable: true },
                    sent_at: { ...timestampSchema(), nullable: true },
                    items: {
                        type: 'array',
                        minItems: 1,
                        items: {
                            type: 'object',
                            required: ['product_id', 'quantity'],
                            additionalProperties: false,
                            properties: {
                                product_id: uuidSchema(),
                                quantity: { type: 'integer', minimum: 1 },
                            },
                        },
                    },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                201: createdRes('Pengiriman stok event berhasil dibuat.', {
                    type: 'object',
                    properties: { delivery: { $ref: '#/components/schemas/StockDeliveryRecord' } },
                }),
            },
        }),
    },
    '/api/v1/stock-deliveries/{id}': {
        parameters: [pathUuidParam('id', 'UUID pengiriman stok.')],
        get: op({
            operationId: 'getStockDeliveryById',
            tags: ['Event Stock'],
            summary: 'Detail pengiriman stok event (SUPERADMIN & SPG aktif)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail pengiriman stok event.', {
                    type: 'object',
                    properties: { delivery: { $ref: '#/components/schemas/StockDeliveryRecord' } },
                }),
            },
        }),
    },
    '/api/v1/stock-delivery-items/{id}': {
        parameters: [pathUuidParam('id', 'UUID item pengiriman stok.')],
        get: op({
            operationId: 'getStockDeliveryItemById',
            tags: ['Event Stock'],
            summary: 'Detail item pengiriman stok (SUPERADMIN & SPG aktif)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail item pengiriman stok.', {
                    type: 'object',
                    properties: { delivery_item: { $ref: '#/components/schemas/StockDeliveryItemRecord' } },
                }),
            },
        }),
    },
    '/api/v1/stock-delivery-items/{id}/confirm': {
        parameters: [pathUuidParam('id', 'UUID item pengiriman stok.')],
        post: op({
            operationId: 'confirmStockDeliveryItem',
            tags: ['Event Stock'],
            summary: 'Konfirmasi penerimaan item stok (SPG tertugas atau SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    received_at: { ...timestampSchema(), nullable: true },
                    confirmation_reason: { type: 'string', nullable: true },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Penerimaan item pengiriman stok berhasil dikonfirmasi.', {
                    type: 'object',
                    properties: { delivery_item: { $ref: '#/components/schemas/StockDeliveryItemRecord' } },
                }),
            },
        }),
    },
    '/api/v1/stock-delivery-items/{id}/report-discrepancy': {
        parameters: [pathUuidParam('id', 'UUID item pengiriman stok.')],
        post: op({
            operationId: 'reportStockDeliveryDiscrepancy',
            tags: ['Event Stock'],
            summary: 'Laporkan selisih jumlah fisik pengiriman pada tanggal hari ini WIB (SPG / SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version', 'reported_quantity', 'review_note'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    reported_quantity: { type: 'integer', minimum: 0 },
                    review_note: { type: 'string', minLength: 1, maxLength: 1000 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Selisih penerimaan berhasil dilaporkan.', {
                    type: 'object',
                    properties: { delivery_item: { $ref: '#/components/schemas/StockDeliveryItemRecord' } },
                }),
            },
        }),
    },
    '/api/v1/stock-delivery-items/{id}/revise': {
        parameters: [pathUuidParam('id', 'UUID item pengiriman stok.')],
        post: op({
            operationId: 'reviseStockDeliveryItem',
            tags: ['Event Stock'],
            summary: 'Revisi qty pengiriman berstatus NEEDS_REVIEW dan reset ke IN_TRANSIT (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version', 'quantity', 'reason'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    quantity: { type: 'integer', minimum: 1 },
                    reason: { type: 'string', minLength: 1, maxLength: 1000 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Item pengiriman berhasil direvisi.', {
                    type: 'object',
                    properties: { delivery_item: { $ref: '#/components/schemas/StockDeliveryItemRecord' } },
                }),
            },
        }),
    },
    '/api/v1/stock-delivery-items/{id}/cancel': {
        parameters: [pathUuidParam('id', 'UUID item pengiriman stok.')],
        post: op({
            operationId: 'cancelStockDeliveryItem',
            tags: ['Event Stock'],
            summary: 'Batalkan item pengiriman pending (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version', 'cancel_reason'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    cancel_reason: { type: 'string', minLength: 1, maxLength: 1000 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Item pengiriman pending berhasil dibatalkan.', {
                    type: 'object',
                    properties: { delivery_item: { $ref: '#/components/schemas/StockDeliveryItemRecord' } },
                }),
            },
        }),
    },
    '/api/v1/public/events': {
        get: op({
            operationId: 'listPublicEvents',
            tags: ['Events & SPG'],
            summary: 'Daftar event aktif & terpublikasi beserta periode & maks 2 top produk terlaris tanpa data internal/omzet (tanpa login)',
            security: [],
            parameters: [
                qParam('page', { type: 'integer', minimum: 1, maximum: 10000, default: 1 }, 'Nomor halaman (1-10000).'),
                qParam('limit', { type: 'integer', minimum: 1, maximum: 100, default: 20 }, 'Jumlah event per halaman (1-100).'),
                enumParam('status', ['all', 'active', 'ongoing', 'upcoming', 'completed'], 'Filter status event publik.', 'all'),
            ],
            errorCodes: [400, 500],
            responses: {
                200: okRes('Daftar event publik.', {
                    type: 'object',
                    properties: {
                        events: { type: 'array', items: { $ref: '#/components/schemas/PublicEvent' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/stock-delivery-items/{id}/reschedule': {
        parameters: [pathUuidParam('id', 'UUID item pengiriman stok.')],
        post: op({
            operationId: 'rescheduleStockDeliveryItem',
            tags: ['Event Stock'],
            summary: 'Pindahkan tanggal target item pengiriman pending dalam period_id sama (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version', 'target_date', 'reason'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    target_date: wibDateSchema(),
                    reason: { type: 'string', minLength: 1, maxLength: 1000 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Jadwal item pengiriman berhasil dipindahkan.', {
                    type: 'object',
                    required: ['delivery_item', 'origin_daily_stock', 'destination_daily_stock'],
                    properties: {
                        delivery_item: { $ref: '#/components/schemas/StockDeliveryItemRecord' },
                        origin_daily_stock: { $ref: '#/components/schemas/EventDailyStockRecord' },
                        destination_daily_stock: { $ref: '#/components/schemas/EventDailyStockRecord' },
                    },
                }),
            },
        }),
    },
};

module.exports = paths;
