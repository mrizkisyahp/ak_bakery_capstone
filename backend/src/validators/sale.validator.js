const Joi = require('joi');
const { UUID_REGEX, DEFAULT_PAGE, DEFAULT_LIMIT, MAX_LIMIT } = require('../utils/query.util');
const { parseNonNegativeMoney, MAX_MONEY_INTEGER_DIGITS } = require('../utils/money.util');
const { isValidDateString, normalizeInstantForSql } = require('../utils/wibDate.util');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;
const WHATSAPP_PATTERN = /^\+?[0-9][0-9 -]{6,29}$/;

const PAYMENT_METHODS = Object.freeze(['TUNAI', 'QRIS', 'TRANSFER']);
const FINANCIAL_STATUSES = Object.freeze(['POSTED', 'VOID']);
const POS_HISTORY_SORT_FIELDS = Object.freeze([
    'transaction_at',
    'total_amount',
    'created_at',
]);
const MANUAL_ENTRY_MODES = Object.freeze(['OWNER_MANUAL', 'OWNER_EVENT_BACKFILL']);
const ALL_ENTRY_MODES = Object.freeze(['POS', 'OWNER_MANUAL', 'OWNER_EVENT_BACKFILL']);
const CHANNEL_KINDS = Object.freeze(['EVENT', 'CONSIGNMENT', 'ONLINE', 'DIRECT']);
const TIMING_BASES = Object.freeze(['EXACT', 'DATE_ONLY']);
const OWNER_SALES_SORT_FIELDS = Object.freeze([
    'transaction_date',
    'transaction_at',
    'total_amount',
    'created_at',
]);

const uuidField = (label) =>
    Joi.string()
        .pattern(UUID_REGEX)
        .lowercase()
        .messages({
            'string.base': `${label} wajib berupa UUID.`,
            'string.pattern.base': `Format ${label} harus berupa UUID yang valid.`,
            'any.required': `${label} wajib diisi.`,
        });

const nullableTextField = (label, maxLen = 120) =>
    Joi.any()
        .custom((value, helpers) => {
            if (value === null) return null;
            if (typeof value !== 'string') {
                return helpers.error('nullableText.type');
            }
            const trimmed = value.trim();
            if (trimmed.length === 0) return null;
            if (trimmed.length > maxLen) {
                return helpers.error('nullableText.max');
            }
            if (!NO_NUL_BYTE_REGEX.test(trimmed)) {
                return helpers.error('nullableText.nul');
            }
            return trimmed;
        })
        .messages({
            'nullableText.type': `${label} wajib berupa teks atau null.`,
            'nullableText.max': `${label} maksimal ${maxLen} karakter.`,
            'nullableText.nul': `${label} mengandung karakter yang tidak diizinkan.`,
        });

const nullableWhatsappField = (label) =>
    Joi.any()
        .custom((value, helpers) => {
            if (value === null) return null;
            if (typeof value !== 'string') {
                return helpers.error('whatsapp.type');
            }
            const trimmed = value.trim();
            if (trimmed.length === 0) return null;
            if (!NO_NUL_BYTE_REGEX.test(trimmed)) {
                return helpers.error('whatsapp.invalid');
            }
            if (trimmed.length > 30) {
                return helpers.error('whatsapp.max');
            }
            if (!WHATSAPP_PATTERN.test(trimmed)) {
                return helpers.error('whatsapp.invalid');
            }
            const digitCount = trimmed.replace(/\D/g, '').length;
            if (digitCount < 8 || digitCount > 20) {
                return helpers.error('whatsapp.invalid');
            }
            return trimmed;
        })
        .messages({
            'whatsapp.type': `${label} wajib berupa teks atau null.`,
            'whatsapp.max': `${label} maksimal 30 karakter.`,
            'whatsapp.invalid': `Format ${label} tidak valid (gunakan 8-20 digit angka, boleh diawali +).`,
        });

const positiveIntField = (label, max = 100000) =>
    Joi.number()
        .integer()
        .min(1)
        .max(max)
        .strict()
        .messages({
            'number.base': `${label} wajib berupa angka bulat >= 1.`,
            'number.integer': `${label} wajib berupa angka bulat >= 1.`,
            'number.min': `${label} minimal 1.`,
            'number.max': `${label} maksimal ${max}.`,
            'any.required': `${label} wajib diisi.`,
        });

const paginationQueryFields = {
    page: Joi.number().integer().min(1).max(10000).default(DEFAULT_PAGE).messages({
        'number.base': 'Parameter page wajib berupa angka bulat >= 1.',
        'number.integer': 'Parameter page wajib berupa angka bulat >= 1.',
        'number.min': 'Parameter page minimal 1.',
        'number.max': 'Parameter page maksimal 10000.',
    }),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT).messages({
        'number.base': `Parameter limit wajib berupa angka bulat 1-${MAX_LIMIT}.`,
        'number.integer': `Parameter limit wajib berupa angka bulat 1-${MAX_LIMIT}.`,
        'number.min': 'Parameter limit minimal 1.',
        'number.max': `Parameter limit maksimal ${MAX_LIMIT}.`,
    }),
};

const sortOrderQueryField = (defaultOrder = 'desc') =>
    Joi.string()
        .trim()
        .lowercase()
        .valid('asc', 'desc')
        .default(defaultOrder)
        .messages({
            'any.only': 'Parameter sort_order harus bernilai "asc" atau "desc".',
        });

const posSaleItemInputSchema = Joi.object({
    product_id: uuidField('ID produk (product_id)').required(),
    quantity: positiveIntField('Jumlah item (quantity)', 100000).required(),
}).unknown(false);

const createPosSaleSchema = Joi.object({
    period_id: uuidField('ID periode event (period_id)').optional(),
    channel_id: uuidField('ID kanal penjualan (channel_id)').optional(),
    payment_method: Joi.string()
        .valid(...PAYMENT_METHODS)
        .required()
        .messages({
            'string.base': 'Metode pembayaran wajib berupa teks.',
            'any.only': `Metode pembayaran harus salah satu dari ${PAYMENT_METHODS.join(', ')}.`,
            'any.required': 'Metode pembayaran wajib diisi.',
        }),
    customer_name: nullableTextField('Nama pembeli', 120).optional().default(null),
    customer_whatsapp: nullableWhatsappField('Nomor WhatsApp pembeli').optional().default(null),
    items: Joi.array()
        .items(posSaleItemInputSchema)
        .min(1)
        .max(100)
        .required()
        .custom((items, helpers) => {
            const seen = new Set();
            for (const item of items) {
                if (!item || typeof item.product_id !== 'string') {
                    continue;
                }
                const key = item.product_id.toLowerCase();
                if (seen.has(key)) {
                    return helpers.error('items.duplicateProduct');
                }
                seen.add(key);
            }
            return items;
        })
        .messages({
            'array.base': 'Daftar item penjualan (items) wajib berupa array.',
            'array.min': 'Minimal 1 item produk wajib diisi dalam penjualan POS.',
            'array.max': 'Maksimal 100 item produk dalam satu transaksi POS.',
            'any.required': 'Daftar item penjualan (items) wajib diisi.',
            'items.duplicateProduct': 'Tidak boleh ada product_id duplikat dalam satu transaksi POS.',
        }),
})
    .unknown(false)
    .required();

const listPosMyHistoryQuerySchema = Joi.object({
    ...paginationQueryFields,
    payment_method: Joi.string()
        .valid(...PAYMENT_METHODS)
        .optional()
        .messages({
            'any.only': `Parameter payment_method harus salah satu dari ${PAYMENT_METHODS.join(', ')}.`,
        }),
    status: Joi.string()
        .valid(...FINANCIAL_STATUSES)
        .optional()
        .messages({
            'any.only': `Parameter status harus salah satu dari ${FINANCIAL_STATUSES.join(', ')}.`,
        }),
    sort_by: Joi.string()
        .valid(...POS_HISTORY_SORT_FIELDS)
        .default('transaction_at')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${POS_HISTORY_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: sortOrderQueryField('desc'),
}).unknown(false);

const emptyQuerySchema = Joi.object({}).unknown(false);

const nonNegativeMoneyField = (label) =>
    Joi.any().custom((value, helpers) => {
        try {
            return parseNonNegativeMoney(value, label, {
                maxIntegerDigits: MAX_MONEY_INTEGER_DIGITS,
            });
        } catch (err) {
            return helpers.message(err.message);
        }
    });

const wibDateField = (label) =>
    Joi.string()
        .trim()
        .custom((value, helpers) => {
            if (!isValidDateString(value)) {
                return helpers.error('date.wib');
            }
            return value;
        })
        .messages({
            'string.base': `Format ${label} harus YYYY-MM-DD yang valid.`,
            'string.empty': `Format ${label} harus YYYY-MM-DD yang valid.`,
            'date.wib': `Format ${label} harus YYYY-MM-DD yang valid.`,
            'any.required': `${label} wajib diisi.`,
        });

const nullableIsoTimestampField = (label) =>
    Joi.any()
        .custom((value, helpers) => {
            if (value === null) return null;
            if (typeof value !== 'string') {
                return helpers.error('timestamp.type');
            }
            try {
                return normalizeInstantForSql(
                    value,
                    `Format ${label} tidak valid (sertakan zona waktu eksplisit Z atau ±HH:MM).`
                );
            } catch (err) {
                return helpers.message(err.message);
            }
        })
        .messages({
            'timestamp.type': `${label} wajib berupa ISO timestamp dengan zona waktu eksplisit atau null.`,
        });

const nullableUuidField = (label) =>
    Joi.any()
        .custom((value, helpers) => {
            if (value === null) return null;
            if (typeof value !== 'string' || !UUID_REGEX.test(value)) {
                return helpers.error('uuid.invalid');
            }
            return value.toLowerCase();
        })
        .messages({
            'uuid.invalid': `Format ${label} harus berupa UUID yang valid atau null.`,
        });

const manualSaleComponentInputSchema = Joi.object({
    product_id: uuidField('ID produk komponen (product_id)').required(),
    quantity_per_package: positiveIntField('Jumlah per paket (quantity_per_package)', 10000).required(),
}).unknown(false);

const manualSaleItemInputSchema = Joi.object({
    product_id: uuidField('ID produk (product_id)').optional(),
    snackbox_id: uuidField('ID snackbox (snackbox_id)').optional(),
    quantity: positiveIntField('Jumlah item (quantity)', 100000).required(),
    unit_price: nonNegativeMoneyField('Harga jual satuan (unit_price)').optional(),
    components: Joi.array()
        .items(manualSaleComponentInputSchema)
        .min(1)
        .max(50)
        .optional()
        .custom((components, helpers) => {
            const seen = new Set();
            for (const comp of components) {
                if (!comp || typeof comp !== 'object' || typeof comp.product_id !== 'string') {
                    continue;
                }
                const key = comp.product_id.toLowerCase();
                if (seen.has(key)) {
                    return helpers.error('components.duplicateProduct');
                }
                seen.add(key);
            }
            return components;
        })
        .messages({
            'array.base': 'Daftar komponen snackbox (components) wajib berupa array.',
            'array.min': 'Daftar komponen snackbox minimal berisi 1 produk.',
            'array.max': 'Daftar komponen snackbox maksimal 50 produk per item.',
            'components.duplicateProduct': 'Tidak boleh ada product_id duplikat pada komponen snackbox.',
        }),
})
    .unknown(false)
    .custom((item, helpers) => {
        if (!item || typeof item !== 'object') {
            return item;
        }
        const hasProduct = item.product_id !== undefined;
        const hasSnackbox = item.snackbox_id !== undefined;

        if (hasProduct && hasSnackbox) {
            return helpers.message('Setiap item hanya boleh berisi product_id atau snackbox_id, tidak keduanya.');
        }
        if (!hasProduct && !hasSnackbox) {
            return helpers.message('Setiap item wajib berisi product_id atau snackbox_id.');
        }
        if (hasProduct && item.components !== undefined) {
            return helpers.message('Field components hanya diizinkan untuk item snackbox.');
        }
        return item;
    });

const createManualSaleSchema = Joi.object({
    entry_mode: Joi.string()
        .valid(...MANUAL_ENTRY_MODES)
        .required()
        .messages({
            'string.base': 'entry_mode wajib berupa teks.',
            'any.only': 'entry_mode harus OWNER_MANUAL atau OWNER_EVENT_BACKFILL (gunakan POST /api/v1/sales/pos untuk POS).',
            'any.required': 'entry_mode wajib diisi.',
        }),
    entry_reason: nullableTextField('Alasan pencatatan (entry_reason)', 500).optional().default(null),
    channel_id: uuidField('ID kanal penjualan (channel_id)').required(),
    branch_id: nullableUuidField('ID cabang konsinyasi (branch_id)').optional().default(null),
    period_id: nullableUuidField('ID periode event (period_id)').optional().default(null),
    transaction_date: wibDateField('tanggal transaksi (transaction_date)').required(),
    timing_basis: Joi.string()
        .valid(...TIMING_BASES)
        .required()
        .messages({
            'string.base': 'timing_basis wajib berupa teks.',
            'any.only': `timing_basis harus salah satu dari ${TIMING_BASES.join(', ')}.`,
            'any.required': 'timing_basis wajib diisi.',
        }),
    transaction_at: nullableIsoTimestampField('waktu transaksi (transaction_at)').optional().default(null),
    payment_method: Joi.string()
        .valid(...PAYMENT_METHODS)
        .required()
        .messages({
            'string.base': 'Metode pembayaran wajib berupa teks.',
            'any.only': `Metode pembayaran harus salah satu dari ${PAYMENT_METHODS.join(', ')}.`,
            'any.required': 'Metode pembayaran wajib diisi.',
        }),
    customer_name: nullableTextField('Nama pembeli', 120).optional().default(null),
    customer_whatsapp: nullableWhatsappField('Nomor WhatsApp pembeli').optional().default(null),
    items: Joi.array()
        .items(manualSaleItemInputSchema)
        .min(1)
        .max(100)
        .required()
        .messages({
            'array.base': 'Daftar item penjualan (items) wajib berupa array.',
            'array.min': 'Minimal 1 item wajib diisi dalam penjualan.',
            'array.max': 'Maksimal 100 item dalam satu transaksi penjualan.',
            'any.required': 'Daftar item penjualan (items) wajib diisi.',
        }),
})
    .unknown(false)
    .required()
    .custom((value, helpers) => {
        if (!value || typeof value !== 'object') {
            return value;
        }

        if (value.branch_id !== null && value.period_id !== null) {
            return helpers.message('branch_id dan period_id tidak boleh diisi bersamaan.');
        }

        if (value.timing_basis === 'EXACT' && value.transaction_at === null) {
            return helpers.message('transaction_at wajib diisi saat timing_basis adalah EXACT.');
        }

        if (value.timing_basis === 'DATE_ONLY' && value.transaction_at !== null) {
            return helpers.message('transaction_at tidak boleh diisi saat timing_basis adalah DATE_ONLY.');
        }

        if (value.entry_mode === 'OWNER_EVENT_BACKFILL') {
            if (value.period_id === null) {
                return helpers.message('period_id wajib diisi untuk OWNER_EVENT_BACKFILL.');
            }
            if (value.branch_id !== null) {
                return helpers.message('branch_id tidak boleh diisi untuk OWNER_EVENT_BACKFILL.');
            }
            if (value.entry_reason === null) {
                return helpers.message('entry_reason wajib diisi dan tidak boleh kosong untuk OWNER_EVENT_BACKFILL.');
            }
        }

        if (value.entry_mode === 'OWNER_MANUAL' && value.period_id !== null) {
            return helpers.message('period_id tidak boleh diisi pada entry_mode OWNER_MANUAL.');
        }

        const items = Array.isArray(value.items) ? value.items : [];
        const seenStandaloneProducts = new Set();

        for (const item of items) {
            if (!item || typeof item !== 'object') {
                continue;
            }

            if (typeof item.product_id === 'string') {
                const key = item.product_id.toLowerCase();
                if (seenStandaloneProducts.has(key)) {
                    return helpers.message('Tidak boleh ada product_id produk satuan duplikat dalam satu transaksi penjualan.');
                }
                seenStandaloneProducts.add(key);
            }

            if (value.entry_mode === 'OWNER_EVENT_BACKFILL') {
                if (item.snackbox_id !== undefined) {
                    return helpers.message('Snackbox hanya tersedia untuk penjualan manual di luar event.');
                }
                if (item.unit_price !== undefined) {
                    return helpers.message('unit_price tidak boleh diisi pada OWNER_EVENT_BACKFILL karena harga ditentukan dari histori harga server.');
                }
            } else if (value.entry_mode === 'OWNER_MANUAL') {
                if (item.unit_price === undefined) {
                    return helpers.message('unit_price wajib diisi untuk setiap item pada penjualan manual owner (OWNER_MANUAL).');
                }
            }
        }

        return value;
    });

const listSalesQuerySchema = Joi.object({
    ...paginationQueryFields,
    channel_id: uuidField('Parameter channel_id').optional(),
    channel_kind: Joi.string()
        .valid(...CHANNEL_KINDS)
        .optional()
        .messages({
            'any.only': `Parameter channel_kind harus salah satu dari ${CHANNEL_KINDS.join(', ')}.`,
        }),
    branch_id: uuidField('Parameter branch_id').optional(),
    partner_id: uuidField('Parameter partner_id').optional(),
    period_id: uuidField('Parameter period_id').optional(),
    event_id: uuidField('Parameter event_id').optional(),
    entry_mode: Joi.string()
        .valid(...ALL_ENTRY_MODES)
        .optional()
        .messages({
            'any.only': `Parameter entry_mode harus salah satu dari ${ALL_ENTRY_MODES.join(', ')}.`,
        }),
    status: Joi.string()
        .valid(...FINANCIAL_STATUSES)
        .optional()
        .messages({
            'any.only': `Parameter status harus salah satu dari ${FINANCIAL_STATUSES.join(', ')}.`,
        }),
    payment_method: Joi.string()
        .valid(...PAYMENT_METHODS)
        .optional()
        .messages({
            'any.only': `Parameter payment_method harus salah satu dari ${PAYMENT_METHODS.join(', ')}.`,
        }),
    from_date: wibDateField('from_date').optional(),
    to_date: wibDateField('to_date').optional(),
    search: Joi.string()
        .trim()
        .max(100)
        .pattern(NO_NUL_BYTE_REGEX)
        .allow('')
        .optional()
        .messages({
            'string.base': 'Parameter search wajib berupa teks.',
            'string.max': 'Parameter search maksimal 100 karakter.',
            'string.pattern.base': 'Parameter search mengandung karakter tidak diizinkan.',
        }),
    sort_by: Joi.string()
        .valid(...OWNER_SALES_SORT_FIELDS)
        .default('transaction_date')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${OWNER_SALES_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: sortOrderQueryField('desc'),
    include_items: Joi.string()
        .valid('true', 'false')
        .default('true')
        .messages({
            'any.only': 'Parameter include_items harus bernilai "true" atau "false".',
        }),
})
    .unknown(false)
    .custom((value, helpers) => {
        if (
            value &&
            typeof value.from_date === 'string' &&
            typeof value.to_date === 'string' &&
            value.from_date > value.to_date
        ) {
            return helpers.message('Tanggal from_date tidak boleh melebihi to_date.');
        }
        return value;
    });

const versionField = Joi.number()
    .integer()
    .min(1)
    .max(Number.MAX_SAFE_INTEGER)
    .strict()
    .required()
    .messages({
        'number.base': 'Version wajib berupa angka bulat.',
        'number.integer': 'Version wajib berupa angka bulat.',
        'number.min': 'Version minimal 1.',
        'number.max': 'Nilai version melebihi batas maksimum.',
        'any.required': 'Version wajib diisi.',
    });

const requiredReasonField = (label, maxLen = 500) =>
    Joi.string()
        .trim()
        .min(1)
        .max(maxLen)
        .pattern(NO_NUL_BYTE_REGEX)
        .required()
        .messages({
            'string.base': `${label} wajib berupa teks.`,
            'string.empty': `${label} wajib diisi dan tidak boleh kosong.`,
            'string.min': `${label} wajib diisi dan tidak boleh kosong.`,
            'string.max': `${label} maksimal ${maxLen} karakter.`,
            'string.pattern.base': `${label} mengandung karakter yang tidak diizinkan.`,
            'any.required': `${label} wajib diisi.`,
        });

const voidSaleSchema = Joi.object({
    version: versionField,
    void_reason: requiredReasonField('Alasan VOID (void_reason)', 500),
})
    .unknown(false)
    .required();

const updateSaleItemInputSchema = Joi.object({
    id: uuidField('ID item penjualan (id)').optional(),
    product_id: uuidField('ID produk (product_id)').optional(),
    snackbox_id: uuidField('ID snackbox (snackbox_id)').optional(),
    quantity: positiveIntField('Jumlah item (quantity)', 100000).required(),
    unit_price: nonNegativeMoneyField('Harga jual satuan (unit_price)').optional(),
    components: Joi.array()
        .items(manualSaleComponentInputSchema)
        .min(1)
        .max(50)
        .optional()
        .custom((components, helpers) => {
            const seen = new Set();
            for (const comp of components) {
                if (!comp || typeof comp !== 'object' || typeof comp.product_id !== 'string') {
                    continue;
                }
                const key = comp.product_id.toLowerCase();
                if (seen.has(key)) {
                    return helpers.error('components.duplicateProduct');
                }
                seen.add(key);
            }
            return components;
        })
        .messages({
            'array.base': 'Daftar komponen snackbox (components) wajib berupa array.',
            'array.min': 'Daftar komponen snackbox minimal berisi 1 produk.',
            'array.max': 'Daftar komponen snackbox maksimal 50 produk per item.',
            'components.duplicateProduct': 'Tidak boleh ada product_id duplikat pada komponen snackbox.',
        }),
})
    .unknown(false)
    .custom((item, helpers) => {
        if (!item || typeof item !== 'object') {
            return item;
        }
        const hasProduct = item.product_id !== undefined;
        const hasSnackbox = item.snackbox_id !== undefined;

        if (hasProduct && hasSnackbox) {
            return helpers.message(
                'Setiap item hanya boleh berisi product_id atau snackbox_id, tidak keduanya.'
            );
        }
        if (!hasProduct && !hasSnackbox) {
            return helpers.message('Setiap item wajib berisi product_id atau snackbox_id.');
        }
        if (hasProduct && item.components !== undefined) {
            return helpers.message('Field components hanya diizinkan untuk item snackbox.');
        }
        return item;
    });

const UPDATE_SALE_MUTABLE_FIELDS = Object.freeze([
    'payment_method',
    'customer_name',
    'customer_whatsapp',
    'branch_id',
    'entry_reason',
    'transaction_date',
    'timing_basis',
    'transaction_at',
    'items',
]);

const updateSaleSchema = Joi.object({
    version: versionField,
    reason: requiredReasonField('Alasan koreksi (reason)', 500),
    payment_method: Joi.string()
        .valid(...PAYMENT_METHODS)
        .optional()
        .messages({
            'string.base': 'Metode pembayaran wajib berupa teks.',
            'any.only': `Metode pembayaran harus salah satu dari ${PAYMENT_METHODS.join(', ')}.`,
        }),
    customer_name: nullableTextField('Nama pembeli', 120).optional(),
    customer_whatsapp: nullableWhatsappField('Nomor WhatsApp pembeli').optional(),
    branch_id: nullableUuidField('ID cabang konsinyasi (branch_id)').optional(),
    entry_reason: nullableTextField('Alasan pencatatan (entry_reason)', 500).optional(),
    transaction_date: wibDateField('tanggal transaksi (transaction_date)').optional(),
    timing_basis: Joi.string()
        .valid(...TIMING_BASES)
        .optional()
        .messages({
            'string.base': 'timing_basis wajib berupa teks.',
            'any.only': `timing_basis harus salah satu dari ${TIMING_BASES.join(', ')}.`,
        }),
    transaction_at: nullableIsoTimestampField('waktu transaksi (transaction_at)').optional(),
    items: Joi.array()
        .items(updateSaleItemInputSchema)
        .min(1)
        .max(100)
        .optional()
        .messages({
            'array.base': 'Daftar item penjualan (items) wajib berupa array.',
            'array.min': 'Minimal 1 item wajib diisi dalam penjualan.',
            'array.max': 'Maksimal 100 item dalam satu transaksi penjualan.',
        }),
})
    .unknown(false)
    .required()
    .custom((value, helpers) => {
        if (!value || typeof value !== 'object') {
            return value;
        }

        const hasMutableField = UPDATE_SALE_MUTABLE_FIELDS.some(
            (field) => Object.prototype.hasOwnProperty.call(value, field) && value[field] !== undefined
        );
        if (!hasMutableField) {
            return helpers.message('Minimal satu field penjualan yang ingin dikoreksi wajib diisi.');
        }

        if (
            value.timing_basis === 'DATE_ONLY' &&
            value.transaction_at !== undefined &&
            value.transaction_at !== null
        ) {
            return helpers.message(
                'transaction_at tidak boleh diisi saat timing_basis adalah DATE_ONLY.'
            );
        }

        if (value.timing_basis === 'EXACT' && value.transaction_at === null) {
            return helpers.message(
                'transaction_at wajib diisi saat timing_basis adalah EXACT.'
            );
        }

        if (Array.isArray(value.items)) {
            const seenItemIds = new Set();
            const seenStandaloneProducts = new Set();

            for (const item of value.items) {
                if (!item || typeof item !== 'object') {
                    continue;
                }
                if (typeof item.id === 'string') {
                    const idKey = item.id.toLowerCase();
                    if (seenItemIds.has(idKey)) {
                        return helpers.message(
                            'Tidak boleh ada id item penjualan yang duplikat dalam satu koreksi.'
                        );
                    }
                    seenItemIds.add(idKey);
                }
                if (typeof item.product_id === 'string') {
                    const prodKey = item.product_id.toLowerCase();
                    if (seenStandaloneProducts.has(prodKey)) {
                        return helpers.message(
                            'Tidak boleh ada product_id produk satuan duplikat dalam satu transaksi penjualan.'
                        );
                    }
                    seenStandaloneProducts.add(prodKey);
                }
            }
        }

        return value;
    });

module.exports = {
    PAYMENT_METHODS,
    FINANCIAL_STATUSES,
    POS_HISTORY_SORT_FIELDS,
    MANUAL_ENTRY_MODES,
    ALL_ENTRY_MODES,
    CHANNEL_KINDS,
    TIMING_BASES,
    OWNER_SALES_SORT_FIELDS,
    createPosSaleSchema,
    listPosMyHistoryQuerySchema,
    emptyQuerySchema,
    createManualSaleSchema,
    listSalesQuerySchema,
    voidSaleSchema,
    updateSaleSchema,
};
