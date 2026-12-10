const Joi = require('joi');
const { isValidDateString, normalizeInstantForSql } = require('../utils/wibDate.util');
const { UUID_REGEX, DEFAULT_PAGE, DEFAULT_LIMIT, MAX_LIMIT } = require('../utils/query.util');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;
const DATE_STRING_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const DELIVERY_STATUSES = Object.freeze([
    'IN_TRANSIT',
    'NEEDS_REVIEW',
    'RECEIVED',
    'CANCELLED',
]);

const versionField = Joi.number().integer().min(1).strict().messages({
    'number.base': 'Version wajib berupa angka bulat.',
    'number.integer': 'Version wajib berupa angka bulat.',
    'number.min': 'Version minimal 1.',
    'any.required': 'Version wajib diisi.',
});

const uuidField = (label) =>
    Joi.string()
        .pattern(UUID_REGEX)
        .lowercase()
        .messages({
            'string.base': `${label} wajib berupa UUID.`,
            'string.pattern.base': `Format ${label} harus berupa UUID yang valid.`,
            'any.required': `${label} wajib diisi.`,
        });

const requiredTextField = (label, maxLen = 1000) =>
    Joi.string()
        .trim()
        .min(1)
        .max(maxLen)
        .pattern(NO_NUL_BYTE_REGEX)
        .messages({
            'string.base': `${label} wajib berupa teks.`,
            'string.empty': `${label} wajib diisi.`,
            'string.min': `${label} wajib diisi.`,
            'string.max': `${label} maksimal ${maxLen} karakter.`,
            'string.pattern.base': `${label} mengandung karakter yang tidak diizinkan.`,
            'any.required': `${label} wajib diisi.`,
        });

const nullableTextField = (label, maxLen = 1000) =>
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

const calendarDateField = (label) =>
    Joi.any()
        .custom((value, helpers) => {
            if (typeof value !== 'string') {
                return helpers.error('calendarDate.type');
            }
            const trimmed = value.trim();
            if (!trimmed) {
                return helpers.error('calendarDate.empty');
            }
            if (!DATE_STRING_REGEX.test(trimmed) || !isValidDateString(trimmed)) {
                return helpers.error('calendarDate.invalid');
            }
            return trimmed;
        })
        .messages({
            'calendarDate.type': `${label} wajib berupa teks tanggal YYYY-MM-DD.`,
            'calendarDate.empty': `${label} wajib diisi.`,
            'calendarDate.invalid': `Format ${label} harus YYYY-MM-DD yang valid.`,
            'any.required': `${label} wajib diisi.`,
        });

const nullableStrictIsoTimestampField = (label) =>
    Joi.any()
        .custom((value, helpers) => {
            if (value === null) return null;
            if (typeof value !== 'string') {
                return helpers.error('isoTimestamp.type');
            }
            const trimmed = value.trim();
            if (!trimmed) {
                return helpers.error('isoTimestamp.invalid');
            }
            try {
                return normalizeInstantForSql(trimmed);
            } catch {
                return helpers.error('isoTimestamp.invalid');
            }
        })
        .messages({
            'isoTimestamp.type': `${label} wajib berupa string ISO timestamp berzona waktu atau null.`,
            'isoTimestamp.invalid': `Format ${label} harus ISO timestamp kalender valid dengan zona waktu eksplisit (Z atau ±HH:MM).`,
        });

const positiveIntField = (label, max = 1000000) =>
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

const nonNegativeIntField = (label, max = 10000000) =>
    Joi.number()
        .integer()
        .min(0)
        .max(max)
        .strict()
        .messages({
            'number.base': `${label} wajib berupa angka bulat >= 0.`,
            'number.integer': `${label} wajib berupa angka bulat >= 0.`,
            'number.min': `${label} minimal 0.`,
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

const boolQueryField = (paramName) =>
    Joi.string()
        .valid('true', 'false')
        .messages({
            'any.only': `Parameter ${paramName} harus bernilai "true" atau "false".`,
        });

const deliveryItemInputSchema = Joi.object({
    product_id: uuidField('ID produk').required(),
    quantity: positiveIntField('Jumlah pengiriman (quantity)', 1000000).required(),
}).unknown(false);

const createStockDeliverySchema = Joi.object({
    period_id: uuidField('ID periode event').required(),
    target_date: calendarDateField('Tanggal target stok (target_date)').required(),
    dispatch_note: nullableTextField('Catatan pengiriman', 1000).optional().default(null),
    sent_at: nullableStrictIsoTimestampField('Waktu kirim (sent_at)').optional().default(null),
    items: Joi.array()
        .items(deliveryItemInputSchema)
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
            'array.base': 'Daftar item pengiriman (items) wajib berupa array.',
            'array.min': 'Minimal 1 item produk wajib diisi dalam pengiriman.',
            'array.max': 'Maksimal 100 item produk dalam satu pengiriman.',
            'any.required': 'Daftar item pengiriman (items) wajib diisi.',
            'items.duplicateProduct': 'Tidak boleh ada product_id duplikat dalam satu pengiriman.',
        }),
})
    .unknown(false)
    .required();

const confirmDeliveryItemSchema = Joi.object({
    version: versionField.required(),
    received_at: nullableStrictIsoTimestampField('Waktu penerimaan (received_at)')
        .optional()
        .default(null),
    confirmation_reason: nullableTextField('Alasan konfirmasi (confirmation_reason)', 1000)
        .optional()
        .default(null),
})
    .unknown(false)
    .required();

const reportDiscrepancySchema = Joi.object({
    version: versionField.required(),
    reported_quantity: nonNegativeIntField('Jumlah dilaporkan (reported_quantity)', 1000000).required(),
    review_note: requiredTextField('Catatan selisih (review_note)', 1000).required(),
})
    .unknown(false)
    .required();

const reviseDeliveryItemSchema = Joi.object({
    version: versionField.required(),
    quantity: positiveIntField('Jumlah revisi pengiriman (quantity)', 1000000).required(),
    reason: requiredTextField('Alasan revisi', 1000).required(),
})
    .unknown(false)
    .required();

const cancelDeliveryItemSchema = Joi.object({
    version: versionField.required(),
    cancel_reason: requiredTextField('Alasan pembatalan (cancel_reason)', 1000).required(),
})
    .unknown(false)
    .required();

const rescheduleDeliveryItemSchema = Joi.object({
    version: versionField.required(),
    target_date: calendarDateField('Tanggal target baru (target_date)').required(),
    reason: requiredTextField('Alasan pemindahan tanggal', 1000).required(),
})
    .unknown(false)
    .required();

const correctDailyStockSchema = Joi.object({
    version: versionField.required(),
    initial_stock: nonNegativeIntField('Stok alokasi (initial_stock)').optional(),
    real_time_stock: nonNegativeIntField('Stok tersedia (real_time_stock)').optional(),
    reason: requiredTextField('Alasan koreksi stok', 1000).required(),
})
    .or('initial_stock', 'real_time_stock')
    .unknown(false)
    .required()
    .messages({
        'object.missing': 'Minimal satu field (initial_stock atau real_time_stock) wajib diisi.',
    });

const dateRangeCustom = (value, helpers) => {
    if (value.from_date && value.to_date && value.from_date > value.to_date) {
        return helpers.error('dateRange.invalidOrder');
    }
    return value;
};

const listDailyStocksQuerySchema = Joi.object({
    ...paginationQueryFields,
    period_id: uuidField('period_id').optional(),
    product_id: uuidField('product_id').optional(),
    stock_date: calendarDateField('Parameter stock_date').optional(),
    from_date: calendarDateField('Parameter from_date').optional(),
    to_date: calendarDateField('Parameter to_date').optional(),
    sort_by: Joi.string()
        .valid(
            'stock_date',
            'product_name',
            'initial_stock',
            'real_time_stock',
            'created_at',
            'updated_at'
        )
        .default('stock_date')
        .messages({
            'any.only':
                'Parameter sort_by harus salah satu dari stock_date, product_name, initial_stock, real_time_stock, created_at, atau updated_at.',
        }),
    sort_order: sortOrderQueryField('desc'),
})
    .custom(dateRangeCustom)
    .unknown(false)
    .messages({
        'dateRange.invalidOrder': 'Parameter from_date tidak boleh lebih besar dari to_date.',
    });

const listStockHistoryQuerySchema = Joi.object({
    ...paginationQueryFields,
    sort_order: sortOrderQueryField('desc'),
}).unknown(false);

const listStockDeliveriesQuerySchema = Joi.object({
    ...paginationQueryFields,
    period_id: uuidField('period_id').optional(),
    item_status: Joi.string()
        .valid(...DELIVERY_STATUSES)
        .optional()
        .messages({
            'any.only': `Parameter item_status harus salah satu dari ${DELIVERY_STATUSES.join(', ')}.`,
        }),
    from_date: calendarDateField('Parameter from_date').optional(),
    to_date: calendarDateField('Parameter to_date').optional(),
    sort_by: Joi.string()
        .valid('sent_at', 'created_at')
        .default('sent_at')
        .messages({
            'any.only': 'Parameter sort_by harus salah satu dari sent_at atau created_at.',
        }),
    sort_order: sortOrderQueryField('desc'),
    include_items: boolQueryField('include_items').default('true'),
})
    .custom(dateRangeCustom)
    .unknown(false)
    .messages({
        'dateRange.invalidOrder': 'Parameter from_date tidak boleh lebih besar dari to_date.',
    });

module.exports = {
    DELIVERY_STATUSES,
    createStockDeliverySchema,
    confirmDeliveryItemSchema,
    reportDiscrepancySchema,
    reviseDeliveryItemSchema,
    cancelDeliveryItemSchema,
    rescheduleDeliveryItemSchema,
    correctDailyStockSchema,
    listDailyStocksQuerySchema,
    listStockHistoryQuerySchema,
    listStockDeliveriesQuerySchema,
};
