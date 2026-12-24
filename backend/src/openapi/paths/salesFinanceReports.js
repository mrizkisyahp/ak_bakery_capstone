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
    moneySchema,
    wibDateSchema,
    timestampSchema,
} = require('../components');

const reportScopeParams = [
    qParam('from_date', wibDateSchema(), 'Filter tanggal awal WIB (YYYY-MM-DD, rentang from_date..to_date maksimal 366 hari inklusif).'),
    qParam('to_date', wibDateSchema(), 'Filter tanggal akhir WIB (YYYY-MM-DD, rentang from_date..to_date maksimal 366 hari inklusif).'),
    qParam('channel_id', uuidSchema(), 'Filter UUID kanal penjualan.'),
    enumParam('channel_kind', ['EVENT', 'CONSIGNMENT', 'ONLINE', 'DIRECT'], 'Filter jenis kanal penjualan.'),
    qParam('partner_id', uuidSchema(), 'Filter UUID mitra konsinyasi.'),
    qParam('branch_id', uuidSchema(), 'Filter UUID cabang konsinyasi.'),
    qParam('event_id', uuidSchema(), 'Filter UUID event.'),
    qParam('period_id', uuidSchema(), 'Filter UUID periode event.'),
];

const dashboardPeriodParams = [
    enumParam('period', ['all', 'this_month', 'last_3_months', 'year', 'custom'], 'Mode periode filter global dashboard (default: this_month).'),
    qParam('year', { type: 'integer', minimum: 2020, maximum: 2100 }, 'Tahun kalender (wajib saat period=year).'),
    qParam('from_date', wibDateSchema(), 'Tanggal awal WIB YYYY-MM-DD (wajib saat period=custom).'),
    qParam('to_date', wibDateSchema(), 'Tanggal akhir WIB YYYY-MM-DD (wajib saat period=custom).'),
];

const paths = {
    '/api/v1/sales/pos': {
        post: op({
            operationId: 'createPosSale',
            tags: ['Sales & POS'],
            summary: 'Catat penjualan POS event online-only (SPG tertugas / SUPERADMIN, wajib Idempotency-Key)',
            description: 'Harga & HPP dihitung 100% di server dari `product_price_histories` dan memotong `event_daily_stocks` secara atomik. Snackbox ditolak pada POS event.',
            parameters: [{ $ref: '#/components/parameters/IdempotencyKeyHeader' }],
            requestBody: jsonBody({
                type: 'object',
                required: ['payment_method', 'items'],
                additionalProperties: false,
                properties: {
                    period_id: { ...uuidSchema(), description: 'Opsional untuk SPG (diambil dari penugasan aktif); wajib bila SUPERADMIN mencatat POS.' },
                    channel_id: uuidSchema(),
                    payment_method: { type: 'string', enum: ['TUNAI', 'QRIS', 'TRANSFER'] },
                    customer_name: { type: 'string', nullable: true },
                    customer_whatsapp: { type: 'string', nullable: true },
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
                201: createdRes('Penjualan POS berhasil dicatat.', {
                    type: 'object',
                    required: ['sale'],
                    properties: {
                        sale: {
                            oneOf: [
                                { $ref: '#/components/schemas/PosSaleRecord' },
                                { $ref: '#/components/schemas/OwnerSaleRecord' },
                            ],
                            description: 'SPG menerima PosSaleRecord tanpa HPP; SUPERADMIN menerima OwnerSaleRecord penuh dengan total_hpp, gross_margin, dan components.',
                        },
                    },
                }),
            },
        }),
    },
    '/api/v1/sales/pos/my-history': {
        get: op({
            operationId: 'listMyPosSales',
            tags: ['Sales & POS'],
            summary: 'Riwayat penjualan POS hari ini (WIB) milik SPG pada periode aktif (bebas HPP/margin per D6)',
            parameters: [
                ...stdListParams({ sortFields: ['transaction_at', 'total_amount', 'created_at'], defaultSortBy: 'transaction_at', defaultSortOrder: 'desc', includeSearch: false }),
                enumParam('payment_method', ['TUNAI', 'QRIS', 'TRANSFER'], 'Filter metode pembayaran.'),
                enumParam('status', ['POSTED', 'VOID'], 'Filter status transaksi.'),
            ],
            responses: {
                200: okRes('Riwayat penjualan POS hari ini.', {
                    type: 'object',
                    required: ['sales', 'summary', 'pagination'],
                    properties: {
                        sales: { type: 'array', items: { $ref: '#/components/schemas/PosSaleRecord' } },
                        summary: { $ref: '#/components/schemas/PosSalesListSummary' },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
    },
    '/api/v1/sales/pos/my-history/{id}': {
        parameters: [pathUuidParam('id', 'UUID penjualan POS.')],
        get: op({
            operationId: 'getMyPosSaleById',
            tags: ['Sales & POS'],
            summary: 'Detail transaksi POS hari ini milik SPG yang login (bebas HPP/margin)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail penjualan POS.', {
                    type: 'object',
                    required: ['sale'],
                    properties: { sale: { $ref: '#/components/schemas/PosSaleRecord' } },
                }),
            },
        }),
    },
    '/api/v1/sales': {
        get: op({
            operationId: 'listSales',
            tags: ['Sales & POS'],
            summary: 'Daftar penjualan seluruh kanal + summary omzet/HPP bebas VOID (SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['transaction_date', 'transaction_at', 'total_amount', 'created_at'], defaultSortBy: 'transaction_date', defaultSortOrder: 'desc', includeSearch: true }),
                ...reportScopeParams,
                enumParam('entry_mode', ['POS', 'OWNER_MANUAL', 'OWNER_EVENT_BACKFILL'], 'Filter mode entri penjualan.'),
                enumParam('status', ['POSTED', 'VOID'], 'Filter status penjualan.'),
                enumParam('payment_method', ['TUNAI', 'QRIS', 'TRANSFER'], 'Filter metode pembayaran.'),
                boolStringParam('include_items', 'Sertakan array items & components per penjualan (set false untuk mode ringkas).', 'true'),
            ],
            responses: {
                200: okRes('Daftar penjualan berhasil dimuat.', {
                    type: 'object',
                    required: ['sales', 'summary', 'pagination'],
                    properties: {
                        sales: { type: 'array', items: { $ref: '#/components/schemas/OwnerSaleRecord' } },
                        summary: { $ref: '#/components/schemas/SalesListSummary' },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createManualSale',
            tags: ['Sales & POS'],
            summary: 'Catat penjualan manual (CONSIGNMENT/ONLINE/DIRECT) atau backfill event (SUPERADMIN, wajib Idempotency-Key)',
            parameters: [{ $ref: '#/components/parameters/IdempotencyKeyHeader' }],
            requestBody: jsonBody({
                type: 'object',
                required: ['entry_mode', 'channel_id', 'transaction_date', 'timing_basis', 'payment_method', 'items'],
                additionalProperties: false,
                properties: {
                    entry_mode: { type: 'string', enum: ['OWNER_MANUAL', 'OWNER_EVENT_BACKFILL'] },
                    entry_reason: { type: 'string', nullable: true, description: 'Wajib untuk OWNER_EVENT_BACKFILL.' },
                    channel_id: uuidSchema(),
                    branch_id: { ...uuidSchema(), nullable: true, description: 'Wajib untuk CONSIGNMENT.' },
                    period_id: { ...uuidSchema(), nullable: true, description: 'Wajib untuk OWNER_EVENT_BACKFILL.' },
                    transaction_date: wibDateSchema(),
                    timing_basis: { type: 'string', enum: ['EXACT', 'DATE_ONLY'] },
                    transaction_at: { ...timestampSchema(), nullable: true, description: 'Wajib bila timing_basis = EXACT.' },
                    payment_method: { type: 'string', enum: ['TUNAI', 'QRIS', 'TRANSFER'] },
                    customer_name: { type: 'string', nullable: true },
                    customer_whatsapp: { type: 'string', nullable: true },
                    items: {
                        type: 'array',
                        minItems: 1,
                        items: {
                            type: 'object',
                            required: ['quantity'],
                            additionalProperties: false,
                            properties: {
                                product_id: uuidSchema(),
                                snackbox_id: uuidSchema(),
                                quantity: { type: 'integer', minimum: 1 },
                                unit_price: { ...moneySchema('12000.00'), description: 'Wajib untuk OWNER_MANUAL; opsional override untuk OWNER_EVENT_BACKFILL (default histori harga server).' },
                                unit_hpp: { ...moneySchema('5000.00'), description: 'Opsional override HPP satuan oleh SUPERADMIN (jika berbeda dari master, hpp_basis dicatat sebagai MANUAL_OVERRIDE dan dilacak di audit_logs).' },
                                components: {
                                    type: 'array',
                                    description: 'Override komposisi snackbox per transaksi (OWNER_OVERRIDE).',
                                    items: {
                                        type: 'object',
                                        required: ['product_id', 'quantity_per_package'],
                                        properties: {
                                            product_id: uuidSchema(),
                                            quantity_per_package: { type: 'integer', minimum: 1 },
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                201: createdRes('Penjualan manual / backfill berhasil dicatat.', {
                    type: 'object',
                    properties: { sale: { $ref: '#/components/schemas/OwnerSaleRecord' } },
                }),
            },
        }),
    },
    '/api/v1/sales/{id}': {
        parameters: [pathUuidParam('id', 'UUID penjualan.')],
        get: op({
            operationId: 'getSaleById',
            tags: ['Sales & POS'],
            summary: 'Detail lengkap penjualan beserta rincian item & komponen (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail penjualan.', {
                    type: 'object',
                    properties: { sale: { $ref: '#/components/schemas/OwnerSaleRecord' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateSale',
            tags: ['Sales & POS'],
            summary: 'Koreksi penjualan dengan rekonsiliasi stok event atomik & audit alasan (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version', 'reason'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    reason: { type: 'string', minLength: 1, maxLength: 500 },
                    payment_method: { type: 'string', enum: ['TUNAI', 'QRIS', 'TRANSFER'] },
                    customer_name: { type: 'string', nullable: true },
                    customer_whatsapp: { type: 'string', nullable: true },
                    branch_id: { ...uuidSchema(), nullable: true },
                    entry_reason: { type: 'string', nullable: true },
                    transaction_date: wibDateSchema(),
                    timing_basis: { type: 'string', enum: ['EXACT', 'DATE_ONLY'] },
                    transaction_at: { ...timestampSchema(), nullable: true },
                    items: {
                        type: 'array',
                        minItems: 1,
                        maxItems: 100,
                        items: {
                            type: 'object',
                            required: ['quantity'],
                            additionalProperties: false,
                            properties: {
                                id: uuidSchema('ID item penjualan lama (opsional untuk mempertahankan snapshot).'),
                                product_id: uuidSchema(),
                                snackbox_id: uuidSchema(),
                                quantity: { type: 'integer', minimum: 1, maximum: 100000 },
                                unit_price: moneySchema('12000.00'),
                                components: {
                                    type: 'array',
                                    minItems: 1,
                                    maxItems: 50,
                                    items: {
                                        type: 'object',
                                        required: ['product_id', 'quantity_per_package'],
                                        additionalProperties: false,
                                        properties: {
                                            product_id: uuidSchema(),
                                            quantity_per_package: { type: 'integer', minimum: 1 },
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Penjualan berhasil dikoreksi.', {
                    type: 'object',
                    properties: { sale: { $ref: '#/components/schemas/OwnerSaleRecord' } },
                }),
            },
        }),
    },
    '/api/v1/sales/{id}/void': {
        parameters: [pathUuidParam('id', 'UUID penjualan.')],
        post: op({
            operationId: 'voidSale',
            tags: ['Sales & POS'],
            summary: 'VOID penjualan POSTED, kembalikan stok event tepat 1x, dan simpan histori (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version', 'void_reason'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    void_reason: { type: 'string', minLength: 1, maxLength: 500 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Penjualan berhasil di-VOID.', {
                    type: 'object',
                    properties: { sale: { $ref: '#/components/schemas/OwnerSaleRecord' } },
                }),
            },
        }),
    },
    '/api/v1/income-categories': {
        get: op({
            operationId: 'listIncomeCategories',
            tags: ['Finance'],
            summary: 'Daftar kategori pemasukan non-penjualan (SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['name', 'income_class', 'created_at', 'updated_at'], defaultSortBy: 'name', defaultSortOrder: 'asc' }),
                boolStringParam('is_active', 'Filter status aktif kategori.'),
                enumParam('income_class', ['OTHER_REVENUE', 'CAPITAL'], 'Filter klasifikasi pemasukan.'),
            ],
            responses: {
                200: okRes('Daftar kategori pemasukan.', {
                    type: 'object',
                    properties: {
                        income_categories: { type: 'array', items: { $ref: '#/components/schemas/IncomeCategory' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createIncomeCategory',
            tags: ['Finance'],
            summary: 'Buat kategori pemasukan OTHER_REVENUE/CAPITAL (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['name', 'income_class'],
                additionalProperties: false,
                properties: {
                    name: { type: 'string', example: 'Setoran Modal Owner' },
                    income_class: { type: 'string', enum: ['OTHER_REVENUE', 'CAPITAL'] },
                    is_active: { type: 'boolean', default: true },
                },
            }),
            errorCodes: [400, 401, 403, 409, 500],
            responses: {
                201: createdRes('Kategori pemasukan berhasil dibuat.', {
                    type: 'object',
                    properties: { income_category: { $ref: '#/components/schemas/IncomeCategory' } },
                }),
            },
        }),
    },
    '/api/v1/income-categories/{id}': {
        parameters: [pathUuidParam('id', 'UUID kategori pemasukan.')],
        get: op({
            operationId: 'getIncomeCategoryById',
            tags: ['Finance'],
            summary: 'Detail kategori pemasukan (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail kategori pemasukan.', {
                    type: 'object',
                    properties: { income_category: { $ref: '#/components/schemas/IncomeCategory' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateIncomeCategory',
            tags: ['Finance'],
            summary: 'Perbarui kategori pemasukan (income_class terkunci setelah dipakai)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    name: { type: 'string' },
                    income_class: { type: 'string', enum: ['OTHER_REVENUE', 'CAPITAL'] },
                    is_active: { type: 'boolean' },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Kategori pemasukan berhasil diperbarui.', {
                    type: 'object',
                    properties: { income_category: { $ref: '#/components/schemas/IncomeCategory' } },
                }),
            },
        }),
    },
    '/api/v1/expense-categories': {
        get: op({
            operationId: 'listExpenseCategories',
            tags: ['Finance'],
            summary: 'Daftar kategori pengeluaran (SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['name', 'report_treatment', 'created_at', 'updated_at'], defaultSortBy: 'name', defaultSortOrder: 'asc' }),
                boolStringParam('is_active', 'Filter status aktif kategori.'),
                enumParam('report_treatment', ['OPERATING_EXPENSE', 'COGS_PURCHASE', 'OWNER_DRAW_OR_PETTY_CASH', 'UNCLASSIFIED'], 'Filter klasifikasi laporan D1.'),
            ],
            responses: {
                200: okRes('Daftar kategori pengeluaran.', {
                    type: 'object',
                    properties: {
                        expense_categories: { type: 'array', items: { $ref: '#/components/schemas/ExpenseCategory' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createExpenseCategory',
            tags: ['Finance'],
            summary: 'Buat kategori pengeluaran dengan report_treatment D1 opsional (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['name'],
                additionalProperties: false,
                properties: {
                    name: { type: 'string', example: 'Sewa Booth Event' },
                    report_treatment: {
                        type: 'string',
                        nullable: true,
                        enum: ['OPERATING_EXPENSE', 'COGS_PURCHASE', 'OWNER_DRAW_OR_PETTY_CASH'],
                    },
                    is_active: { type: 'boolean', default: true },
                },
            }),
            errorCodes: [400, 401, 403, 409, 500],
            responses: {
                201: createdRes('Kategori pengeluaran berhasil dibuat.', {
                    type: 'object',
                    properties: { expense_category: { $ref: '#/components/schemas/ExpenseCategory' } },
                }),
            },
        }),
    },
    '/api/v1/expense-categories/{id}': {
        parameters: [pathUuidParam('id', 'UUID kategori pengeluaran.')],
        get: op({
            operationId: 'getExpenseCategoryById',
            tags: ['Finance'],
            summary: 'Detail kategori pengeluaran (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail kategori pengeluaran.', {
                    type: 'object',
                    properties: { expense_category: { $ref: '#/components/schemas/ExpenseCategory' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateExpenseCategory',
            tags: ['Finance'],
            summary: 'Perbarui kategori pengeluaran (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    name: { type: 'string' },
                    report_treatment: {
                        type: 'string',
                        nullable: true,
                        enum: ['OPERATING_EXPENSE', 'COGS_PURCHASE', 'OWNER_DRAW_OR_PETTY_CASH'],
                    },
                    is_active: { type: 'boolean' },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Kategori pengeluaran berhasil diperbarui.', {
                    type: 'object',
                    properties: { expense_category: { $ref: '#/components/schemas/ExpenseCategory' } },
                }),
            },
        }),
    },
    '/api/v1/incomes': {
        get: op({
            operationId: 'listIncomes',
            tags: ['Finance'],
            summary: 'Daftar pemasukan non-penjualan + summary (SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['transaction_date', 'amount', 'created_at', 'updated_at'], defaultSortBy: 'transaction_date', defaultSortOrder: 'desc' }),
                qParam('category_id', uuidSchema(), 'Filter kategori pemasukan.'),
                enumParam('income_class', ['OTHER_REVENUE', 'CAPITAL'], 'Filter klasifikasi pemasukan.'),
                enumParam('payment_method', ['TUNAI', 'QRIS', 'TRANSFER'], 'Filter metode pembayaran.'),
                enumParam('status', ['POSTED', 'VOID'], 'Filter status transaksi.'),
                qParam('from_date', wibDateSchema(), 'Filter tanggal awal WIB.'),
                qParam('to_date', wibDateSchema(), 'Filter tanggal akhir WIB.'),
            ],
            responses: {
                200: okRes('Daftar pemasukan berhasil dimuat.', {
                    type: 'object',
                    required: ['incomes', 'summary', 'pagination'],
                    properties: {
                        incomes: { type: 'array', items: { $ref: '#/components/schemas/IncomeRecord' } },
                        summary: { $ref: '#/components/schemas/IncomeListSummary' },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createIncome',
            tags: ['Finance'],
            summary: 'Catat pemasukan lain/modal (SUPERADMIN, wajib Idempotency-Key)',
            parameters: [{ $ref: '#/components/parameters/IdempotencyKeyHeader' }],
            requestBody: jsonBody({
                type: 'object',
                required: ['category_id', 'transaction_date', 'amount', 'payment_method'],
                additionalProperties: false,
                properties: {
                    category_id: uuidSchema(),
                    transaction_date: wibDateSchema(),
                    amount: moneySchema('500000.00'),
                    payment_method: { type: 'string', enum: ['TUNAI', 'QRIS', 'TRANSFER'] },
                    description: { type: 'string', nullable: true },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                201: createdRes('Pemasukan berhasil dicatat.', {
                    type: 'object',
                    properties: { income: { $ref: '#/components/schemas/IncomeRecord' } },
                }),
            },
        }),
    },
    '/api/v1/incomes/{id}': {
        parameters: [pathUuidParam('id', 'UUID pemasukan.')],
        get: op({
            operationId: 'getIncomeById',
            tags: ['Finance'],
            summary: 'Detail pemasukan non-penjualan (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail pemasukan.', {
                    type: 'object',
                    properties: { income: { $ref: '#/components/schemas/IncomeRecord' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateIncome',
            tags: ['Finance'],
            summary: 'Koreksi pemasukan non-VOID (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version', 'reason'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    reason: { type: 'string', minLength: 1 },
                    category_id: uuidSchema(),
                    transaction_date: wibDateSchema(),
                    amount: moneySchema('500000.00'),
                    payment_method: { type: 'string', enum: ['TUNAI', 'QRIS', 'TRANSFER'] },
                    description: { type: 'string', nullable: true },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Pemasukan berhasil dikoreksi.', {
                    type: 'object',
                    properties: { income: { $ref: '#/components/schemas/IncomeRecord' } },
                }),
            },
        }),
    },
    '/api/v1/incomes/{id}/void': {
        parameters: [pathUuidParam('id', 'UUID pemasukan.')],
        post: op({
            operationId: 'voidIncome',
            tags: ['Finance'],
            summary: 'VOID pemasukan non-penjualan (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version', 'void_reason'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    void_reason: { type: 'string', minLength: 1 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Pemasukan berhasil di-VOID.', {
                    type: 'object',
                    properties: { income: { $ref: '#/components/schemas/IncomeRecord' } },
                }),
            },
        }),
    },
    '/api/v1/expenses': {
        get: op({
            operationId: 'listExpenses',
            tags: ['Finance'],
            summary: 'Daftar pengeluaran + summary per treatment (SUPERADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['transaction_date', 'amount', 'created_at', 'updated_at'], defaultSortBy: 'transaction_date', defaultSortOrder: 'desc' }),
                qParam('category_id', uuidSchema(), 'Filter kategori pengeluaran.'),
                enumParam('report_treatment', ['OPERATING_EXPENSE', 'COGS_PURCHASE', 'OWNER_DRAW_OR_PETTY_CASH', 'UNCLASSIFIED'], 'Filter perlakuan laporan.'),
                enumParam('scope', ['GENERAL', 'EVENT', 'CONSIGNMENT'], 'Filter cakupan lokasi/periode pengeluaran.'),
                qParam('period_id', uuidSchema(), 'Filter UUID periode event.'),
                qParam('event_id', uuidSchema(), 'Filter UUID event.'),
                qParam('branch_id', uuidSchema(), 'Filter UUID cabang konsinyasi.'),
                qParam('partner_id', uuidSchema(), 'Filter UUID mitra konsinyasi.'),
                enumParam('payment_method', ['TUNAI', 'QRIS', 'TRANSFER'], 'Filter metode pembayaran.'),
                enumParam('status', ['POSTED', 'VOID'], 'Filter status pengeluaran.'),
                qParam('from_date', wibDateSchema(), 'Filter tanggal awal WIB.'),
                qParam('to_date', wibDateSchema(), 'Filter tanggal akhir WIB.'),
            ],
            responses: {
                200: okRes('Daftar pengeluaran berhasil dimuat.', {
                    type: 'object',
                    required: ['expenses', 'summary', 'pagination'],
                    properties: {
                        expenses: { type: 'array', items: { $ref: '#/components/schemas/ExpenseRecord' } },
                        summary: { $ref: '#/components/schemas/ExpenseListSummary' },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createExpense',
            tags: ['Finance'],
            summary: 'Catat pengeluaran umum, event (period_id), atau konsinyasi (branch_id) (SUPERADMIN, wajib Idempotency-Key)',
            parameters: [{ $ref: '#/components/parameters/IdempotencyKeyHeader' }],
            requestBody: jsonBody({
                type: 'object',
                required: ['category_id', 'transaction_date', 'amount', 'payment_method'],
                additionalProperties: false,
                properties: {
                    category_id: uuidSchema(),
                    transaction_date: wibDateSchema(),
                    amount: moneySchema('120000.00'),
                    payment_method: { type: 'string', enum: ['TUNAI', 'QRIS', 'TRANSFER'] },
                    description: { type: 'string', nullable: true },
                    period_id: { ...uuidSchema(), nullable: true },
                    branch_id: { ...uuidSchema(), nullable: true },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                201: createdRes('Pengeluaran berhasil dicatat.', {
                    type: 'object',
                    properties: { expense: { $ref: '#/components/schemas/ExpenseRecord' } },
                }),
            },
        }),
    },
    '/api/v1/expenses/{id}': {
        parameters: [pathUuidParam('id', 'UUID pengeluaran.')],
        get: op({
            operationId: 'getExpenseById',
            tags: ['Finance'],
            summary: 'Detail pengeluaran (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail pengeluaran.', {
                    type: 'object',
                    properties: { expense: { $ref: '#/components/schemas/ExpenseRecord' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateExpense',
            tags: ['Finance'],
            summary: 'Koreksi pengeluaran non-VOID (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version', 'reason'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    reason: { type: 'string', minLength: 1 },
                    category_id: uuidSchema(),
                    transaction_date: wibDateSchema(),
                    amount: moneySchema('120000.00'),
                    payment_method: { type: 'string', enum: ['TUNAI', 'QRIS', 'TRANSFER'] },
                    description: { type: 'string', nullable: true },
                    period_id: { ...uuidSchema(), nullable: true },
                    branch_id: { ...uuidSchema(), nullable: true },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Pengeluaran berhasil dikoreksi.', {
                    type: 'object',
                    properties: { expense: { $ref: '#/components/schemas/ExpenseRecord' } },
                }),
            },
        }),
    },
    '/api/v1/expenses/{id}/void': {
        parameters: [pathUuidParam('id', 'UUID pengeluaran.')],
        post: op({
            operationId: 'voidExpense',
            tags: ['Finance'],
            summary: 'VOID pengeluaran (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version', 'void_reason'],
                additionalProperties: false,
                properties: {
                    version: { type: 'integer', minimum: 1 },
                    void_reason: { type: 'string', minLength: 1 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Pengeluaran berhasil di-VOID.', {
                    type: 'object',
                    properties: { expense: { $ref: '#/components/schemas/ExpenseRecord' } },
                }),
            },
        }),
    },
    '/api/v1/reports/financial-summary': {
        get: op({
            operationId: 'getFinancialSummaryReport',
            tags: ['Reports'],
            summary: 'Ringkasan laporan keuangan 3-blok D1 (Laba Kotor, Estimasi Operasional, Arus Kas) (SUPERADMIN)',
            parameters: reportScopeParams,
            responses: {
                200: okRes('Ringkasan laporan keuangan owner.', { $ref: '#/components/schemas/FinancialSummaryData' }),
            },
        }),
    },
    '/api/v1/reports/sales-breakdown': {
        get: op({
            operationId: 'getSalesBreakdownReport',
            tags: ['Reports'],
            summary: 'Breakdown omzet & HPP per kanal, metode pembayaran, mitra/cabang, event period, dan tanggal WIB (SUPERADMIN)',
            parameters: [
                ...reportScopeParams,
                enumParam('payment_method', ['TUNAI', 'QRIS', 'TRANSFER'], 'Filter metode pembayaran.'),
            ],
            responses: {
                200: okRes('Breakdown penjualan owner.', { $ref: '#/components/schemas/SalesBreakdownData' }),
            },
        }),
    },
    '/api/v1/reports/product-sales': {
        get: op({
            operationId: 'getProductSalesReport',
            tags: ['Reports'],
            summary: 'Laporan penjualan produk satuan & ekspansi komponen snackbox anti double-count (SUPERADMIN)',
            parameters: [
                ...stdListParams({
                    sortFields: ['total_units_sold', 'standalone_units_sold', 'package_component_units_sold', 'standalone_revenue', 'product_name'],
                    defaultSortBy: 'total_units_sold',
                    defaultSortOrder: 'desc',
                    defaultLimit: 50,
                    includeSearch: false,
                }),
                ...reportScopeParams,
                enumParam('payment_method', ['TUNAI', 'QRIS', 'TRANSFER'], 'Filter metode pembayaran.'),
                qParam('product_id', uuidSchema(), 'Filter UUID produk.'),
                qParam('category_id', uuidSchema(), 'Filter UUID kategori produk.'),
                qParam('snackbox_id', uuidSchema(), 'Filter UUID snackbox.'),
            ],
            responses: {
                200: okRes('Laporan penjualan produk & snackbox.', { $ref: '#/components/schemas/ProductSalesReportData' }),
            },
        }),
    },
    '/api/v1/reports/event-stock-utilization': {
        get: op({
            operationId: 'getEventStockUtilizationReport',
            tags: ['Reports'],
            summary: 'Laporan utilisasi stok event harian (alokasi, penerimaan, terjual, koreksi, sisa) (SUPERADMIN)',
            parameters: [
                ...stdListParams({
                    sortFields: ['stock_date', 'allocated_stock', 'received_stock', 'sold_quantity', 'remaining_stock', 'sales_revenue', 'product_name'],
                    defaultSortBy: 'stock_date',
                    defaultSortOrder: 'desc',
                    defaultLimit: 50,
                    includeSearch: false,
                }),
                qParam('from_date', wibDateSchema(), 'Filter tanggal stok awal WIB (rentang from_date..to_date maksimal 366 hari inklusif).'),
                qParam('to_date', wibDateSchema(), 'Filter tanggal stok akhir WIB (rentang from_date..to_date maksimal 366 hari inklusif).'),
                qParam('event_id', uuidSchema(), 'Filter UUID event.'),
                qParam('period_id', uuidSchema(), 'Filter UUID periode event.'),
                qParam('product_id', uuidSchema(), 'Filter UUID produk.'),
                qParam('category_id', uuidSchema(), 'Filter UUID kategori produk.'),
            ],
            responses: {
                200: okRes('Laporan utilisasi stok event harian.', { $ref: '#/components/schemas/EventStockUtilizationData' }),
            },
        }),
    },
    '/api/v1/reports/dashboard-overview': {
        get: op({
            operationId: 'getDashboardOverviewReport',
            tags: ['Reports'],
            summary: 'Snapshot terpadu Overall Dashboard Owner: KPI Keuangan, Produk & Snackbox, Kepuasan Pelanggan, 6 panel visual, dan opsi drill-down (SUPERADMIN)',
            parameters: [
                ...dashboardPeriodParams,
                enumParam('trend_granularity', ['week', 'day', 'month'], 'Granularitas bucket Chart #1 (default: week).'),
            ],
            responses: {
                200: okRes('Ringkasan overall dashboard owner.', { $ref: '#/components/schemas/DashboardOverviewData' }),
            },
        }),
    },
    '/api/v1/reports/dashboard-overview/drilldown/finance': {
        get: op({
            operationId: 'getDashboardFinanceDrilldown',
            tags: ['Reports'],
            summary: 'Drill-down Tab 1 Keuangan (sub-kanal/cabang/event pemasukan atau lingkup/transaksi terbesar pengeluaran) (SUPERADMIN)',
            parameters: [
                ...dashboardPeriodParams,
                {
                    name: 'section',
                    in: 'query',
                    required: true,
                    description: 'Bagian keuangan yang di-drill-down (income atau expense).',
                    schema: { type: 'string', enum: ['income', 'expense'] },
                },
                enumParam('channel_kind', ['CONSIGNMENT', 'EVENT', 'ONLINE', 'DIRECT'], 'Kanal untuk section=income (default: CONSIGNMENT).'),
                qParam('category_id', uuidSchema(), 'Filter kategori pengeluaran untuk section=expense.'),
                enumParam('scope_type', ['ALL', 'GENERAL', 'EVENT', 'CONSIGNMENT'], 'Lingkup biaya untuk section=expense (default: ALL).'),
            ],
            responses: {
                200: okRes('Detail drill-down keuangan dashboard.', {
                    oneOf: [
                        { $ref: '#/components/schemas/DashboardFinanceIncomeDrilldownData' },
                        { $ref: '#/components/schemas/DashboardFinanceExpenseDrilldownData' },
                    ],
                }),
            },
        }),
    },
    '/api/v1/reports/dashboard-overview/drilldown/products': {
        get: op({
            operationId: 'getDashboardProductsDrilldown',
            tags: ['Reports'],
            summary: 'Drill-down Tab 2 Top 5 / Top 10 produk terlaris (unit riil satuan + komponen snackbox) per kanal & lokasi (SUPERADMIN)',
            parameters: [
                ...dashboardPeriodParams,
                enumParam('channel_kind', ['ALL', 'CONSIGNMENT', 'EVENT', 'ONLINE', 'DIRECT'], 'Filter jenis kanal (default: CONSIGNMENT).'),
                qParam('branch_id', uuidSchema(), 'Filter UUID cabang konsinyasi.'),
                qParam('period_id', uuidSchema(), 'Filter UUID periode event.'),
                qParam('channel_name', { type: 'string', minLength: 1, maxLength: 120 }, 'Filter nama kanal ONLINE/DIRECT.'),
                qParam('category_id', uuidSchema(), 'Filter UUID kategori produk.'),
                qParam('limit', { type: 'integer', enum: [5, 10], default: 10 }, 'Jumlah produk teratas (5 atau 10).'),
            ],
            responses: {
                200: okRes('Detail drill-down produk terlaris dashboard.', { $ref: '#/components/schemas/DashboardProductsDrilldownData' }),
            },
        }),
    },
    '/api/v1/reports/dashboard-overview/drilldown/price-history/{productId}': {
        get: op({
            operationId: 'getDashboardPriceHistoryDrilldown',
            tags: ['Reports'],
            summary: 'Drill-down Tab 2 riwayat perubahan harga jual, HPP, dan margin 1 produk (fallback maks 12 entri terakhir) (SUPERADMIN)',
            parameters: [
                pathUuidParam('productId', 'UUID produk.'),
                ...dashboardPeriodParams,
            ],
            responses: {
                200: okRes('Riwayat perubahan harga & HPP produk.', { $ref: '#/components/schemas/DashboardPriceHistoryDrilldownData' }),
                404: { $ref: '#/components/responses/NotFoundError' },
            },
        }),
    },
    '/api/v1/reports/dashboard-overview/drilldown/feedback': {
        get: op({
            operationId: 'getDashboardFeedbackDrilldown',
            tags: ['Reports'],
            summary: 'Drill-down Tab 3 perbandingan rating per event/sumber dan daftar ulasan pelanggan terfilter (SUPERADMIN)',
            parameters: [
                ...dashboardPeriodParams,
                enumParam('view_mode', ['event', 'source'], 'Mode grafik perbandingan (default: event).'),
                enumParam('rating_filter', ['all', 'low', '5', '4', '3', '2', '1'], 'Filter bintang ulasan (default: all).'),
                qParam('source_label', { type: 'string', minLength: 1, maxLength: 120 }, 'Filter sumber ulasan hasil normalisasi (mis. Event, Instagram, WhatsApp).'),
                qParam('period_id', uuidSchema(), 'Filter UUID periode event.'),
                qParam('limit', { type: 'integer', minimum: 5, maximum: 10, default: 10 }, 'Jumlah ulasan yang dikembalikan (5-10).'),
            ],
            responses: {
                200: okRes('Detail drill-down ulasan pelanggan dashboard.', { $ref: '#/components/schemas/DashboardFeedbackDrilldownData' }),
            },
        }),
    },
};

module.exports = paths;
