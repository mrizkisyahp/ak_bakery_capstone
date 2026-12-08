const Joi = require('joi');
const { parseNonNegativeMoney } = require('../utils/money.util');
const { isValidDateString } = require('../utils/wibDate.util');
const { UUID_REGEX, DEFAULT_PAGE, DEFAULT_LIMIT, MAX_LIMIT } = require('../utils/query.util');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;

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

const nameField = (label, maxLen = 150) =>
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

const strictBoolField = (label) =>
    Joi.boolean().strict().messages({
        'boolean.base': `${label} wajib berupa boolean (true/false).`,
        'any.required': `${label} wajib diisi.`,
    });

const nullableTextField = (label, maxLen = 2000) =>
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

const moneyField = (label) =>
    Joi.any()
        .custom((value, helpers) => {
            try {
                return parseNonNegativeMoney(value, label);
            } catch (error) {
                return helpers.error('money.invalid', { customMessage: error.message });
            }
        })
        .messages({
            'money.invalid': '{{#customMessage}}',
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

const boolQueryField = (paramName) =>
    Joi.string()
        .valid('true', 'false')
        .messages({
            'any.only': `Parameter ${paramName} harus bernilai "true" atau "false".`,
        });

const wibDateQueryField = (label) =>
    Joi.string()
        .custom((value, helpers) => {
            if (!isValidDateString(value)) {
                return helpers.error('date.wibInvalid');
            }
            return value;
        })
        .messages({
            'string.base': `Parameter ${label} wajib berupa teks YYYY-MM-DD.`,
            'date.wibInvalid': `Format ${label} harus YYYY-MM-DD yang valid.`,
        });

const snackboxItemSchema = Joi.object({
    product_id: uuidField('ID produk komponen').required(),
    quantity: Joi.number().integer().min(1).max(10000).strict().required().messages({
        'number.base': 'Jumlah item komponen (quantity) wajib berupa angka bulat.',
        'number.integer': 'Jumlah item komponen (quantity) wajib berupa angka bulat.',
        'number.min': 'Jumlah item komponen (quantity) minimal 1.',
        'number.max': 'Jumlah item komponen (quantity) maksimal 10000.',
        'any.required': 'Jumlah item komponen (quantity) wajib diisi.',
    }),
})
    .unknown(false)
    .required();

const snackboxItemsArraySchema = Joi.array()
    .items(snackboxItemSchema)
    .min(1)
    .max(50)
    .custom((items, helpers) => {
        const seen = new Set();
        for (const item of items) {
            if (seen.has(item.product_id)) {
                return helpers.error('items.duplicate');
            }
            seen.add(item.product_id);
        }
        return items;
    })
    .messages({
        'array.base': 'Komposisi items snackbox wajib berupa array.',
        'array.min': 'Snackbox wajib memiliki minimal 1 produk komponen.',
        'array.max': 'Snackbox maksimal memiliki 50 produk komponen.',
        'items.duplicate': 'Produk komponen tidak boleh duplikat dalam satu snackbox.',
        'any.required': 'Komposisi items snackbox wajib diisi.',
    });

const createSnackboxSchema = Joi.object({
    name: nameField('Nama snackbox').required(),
    packaging_cost: moneyField('Biaya kemasan (packaging_cost)').required(),
    is_active: strictBoolField('Status is_active').optional().default(true),
    is_published: strictBoolField('Status is_published').optional().default(false),
    description: nullableTextField('Deskripsi snackbox').optional().default(null),
    items: snackboxItemsArraySchema.required(),
})
    .unknown(false)
    .required();

const updateSnackboxSchema = Joi.object({
    name: nameField('Nama snackbox').optional(),
    packaging_cost: moneyField('Biaya kemasan (packaging_cost)').optional(),
    is_active: strictBoolField('Status is_active').optional(),
    is_published: strictBoolField('Status is_published').optional(),
    description: nullableTextField('Deskripsi snackbox').optional(),
    items: snackboxItemsArraySchema.optional(),
    version: versionField.required(),
})
    .or('name', 'packaging_cost', 'is_active', 'is_published', 'description', 'items')
    .unknown(false)
    .required()
    .messages({
        'object.missing': 'Minimal satu field snackbox wajib diisi untuk pembaruan.',
    });

const listSnackboxesQuerySchema = Joi.object({
    ...paginationQueryFields,
    is_active: boolQueryField('is_active').optional(),
    is_published: boolQueryField('is_published').optional(),
    search: Joi.string().trim().max(100).pattern(NO_NUL_BYTE_REGEX).allow('').optional().messages({
        'string.max': 'Parameter search maksimal 100 karakter.',
        'string.pattern.base': 'Parameter search mengandung karakter yang tidak diizinkan.',
    }),
    sort_by: Joi.string()
        .valid('name', 'created_at', 'updated_at')
        .default('name')
        .messages({
            'any.only': 'Parameter sort_by harus salah satu dari name, created_at, atau updated_at.',
        }),
    sort_order: Joi.string()
        .trim()
        .lowercase()
        .valid('asc', 'desc')
        .default('asc')
        .messages({
            'any.only': 'Parameter sort_order harus bernilai "asc" atau "desc".',
        }),
}).unknown(false);

const listSnackboxVersionsQuerySchema = Joi.object({
    ...paginationQueryFields,
    from_date: wibDateQueryField('from_date').optional(),
    to_date: wibDateQueryField('to_date').optional(),
    sort_order: Joi.string()
        .trim()
        .lowercase()
        .valid('asc', 'desc')
        .default('desc')
        .messages({
            'any.only': 'Parameter sort_order harus bernilai "asc" atau "desc".',
        }),
})
    .custom((value, helpers) => {
        if (value.from_date && value.to_date && value.from_date > value.to_date) {
            return helpers.error('dateRange.invalid');
        }
        return value;
    })
    .unknown(false)
    .messages({
        'dateRange.invalid': 'Tanggal from_date tidak boleh melebihi to_date.',
    });

module.exports = {
    createSnackboxSchema,
    updateSnackboxSchema,
    listSnackboxesQuerySchema,
    listSnackboxVersionsQuerySchema,
};
