const Joi = require('joi');
const { UUID_REGEX, DEFAULT_PAGE, DEFAULT_LIMIT, MAX_LIMIT } = require('../utils/query.util');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;
const WHATSAPP_PATTERN = /^\+?[0-9][0-9 -]{6,29}$/;

const PAYMENT_METHODS = Object.freeze(['TUNAI', 'QRIS', 'TRANSFER']);
const FINANCIAL_STATUSES = Object.freeze(['POSTED', 'VOID']);
const POS_HISTORY_SORT_FIELDS = Object.freeze([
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

module.exports = {
    PAYMENT_METHODS,
    FINANCIAL_STATUSES,
    POS_HISTORY_SORT_FIELDS,
    createPosSaleSchema,
    listPosMyHistoryQuerySchema,
    emptyQuerySchema,
};
