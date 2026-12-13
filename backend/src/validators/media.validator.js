const Joi = require('joi');
const { UUID_REGEX, DEFAULT_PAGE, DEFAULT_LIMIT, MAX_LIMIT } = require('../utils/query.util');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;
const ALLOWED_MEDIA_UPLOAD_FOLDERS = Object.freeze(['events', 'hero']);

const uploadGenericMediaFieldsSchema = Joi.object({
    folder: Joi.string()
        .trim()
        .lowercase()
        .valid(...ALLOWED_MEDIA_UPLOAD_FOLDERS)
        .required()
        .messages({
            'string.base': 'Field folder wajib berupa teks (events atau hero).',
            'string.empty': 'Field folder wajib diisi (events atau hero).',
            'any.only': `Field folder harus salah satu dari ${ALLOWED_MEDIA_UPLOAD_FOLDERS.join(', ')}.`,
            'any.required': 'Field folder wajib diisi (events atau hero).',
        }),
})
    .unknown(false)
    .required()
    .messages({
        'object.unknown': 'Field "{#label}" tidak diizinkan.',
    });

const strictBoolField = (label) =>
    Joi.boolean().strict().messages({
        'boolean.base': `${label} wajib berupa boolean (true/false).`,
        'any.required': `${label} wajib diisi.`,
    });

const uploadImageFieldsSchema = Joi.object({
    is_primary: Joi.any()
        .custom((value, helpers) => {
            if (typeof value === 'boolean') return value;
            if (value === 'true') return true;
            if (value === 'false') return false;
            return helpers.error('boolField.invalid');
        })
        .optional()
        .messages({
            'boolField.invalid': 'Field is_primary harus berupa boolean true atau false.',
        }),
    position: Joi.any()
        .custom((value, helpers) => {
            if (typeof value === 'number') {
                if (Number.isInteger(value) && value >= 0 && value <= 1000) return value;
                return helpers.error('position.invalid');
            }
            if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
                const parsed = Number(value.trim());
                if (Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= 1000) return parsed;
            }
            return helpers.error('position.invalid');
        })
        .optional()
        .messages({
            'position.invalid': 'Field position wajib berupa bilangan bulat 0-1000.',
        }),
})
    .unknown(false)
    .default({});

const updateImageSchema = Joi.object({
    is_primary: strictBoolField('Status is_primary').optional(),
    position: Joi.number().integer().min(0).max(1000).strict().optional().messages({
        'number.base': 'Field position wajib berupa bilangan bulat.',
        'number.integer': 'Field position wajib berupa bilangan bulat.',
        'number.min': 'Field position minimal 0.',
        'number.max': 'Field position maksimal 1000.',
    }),
})
    .or('is_primary', 'position')
    .unknown(false)
    .required()
    .messages({
        'object.missing': 'Minimal satu field (is_primary atau position) wajib diisi.',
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

const listPublicProductsQuerySchema = Joi.object({
    ...paginationQueryFields,
    category_id: Joi.string()
        .pattern(UUID_REGEX)
        .lowercase()
        .optional()
        .messages({
            'string.base': 'Parameter category_id wajib berupa UUID.',
            'string.pattern.base': 'Format category_id harus berupa UUID yang valid.',
        }),
    search: Joi.string().trim().max(100).pattern(NO_NUL_BYTE_REGEX).allow('').optional().messages({
        'string.max': 'Parameter search maksimal 100 karakter.',
        'string.pattern.base': 'Parameter search mengandung karakter yang tidak diizinkan.',
    }),
    sort_by: Joi.string()
        .valid('name', 'retail_price')
        .default('name')
        .messages({
            'any.only': 'Parameter sort_by harus salah satu dari name atau retail_price.',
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

const listPublicSnackboxesQuerySchema = Joi.object({
    ...paginationQueryFields,
    search: Joi.string().trim().max(100).pattern(NO_NUL_BYTE_REGEX).allow('').optional().messages({
        'string.max': 'Parameter search maksimal 100 karakter.',
        'string.pattern.base': 'Parameter search mengandung karakter yang tidak diizinkan.',
    }),
    sort_by: Joi.string()
        .valid('name', 'created_at')
        .default('name')
        .messages({
            'any.only': 'Parameter sort_by harus salah satu dari name atau created_at.',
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

const listPublicBestSellersQuerySchema = Joi.object({
    limit: Joi.number().integer().min(1).max(10).default(4).messages({
        'number.base': 'Parameter limit wajib berupa angka bulat 1-10.',
        'number.integer': 'Parameter limit wajib berupa angka bulat 1-10.',
        'number.min': 'Parameter limit minimal 1.',
        'number.max': 'Parameter limit maksimal 10.',
    }),
    window_days: Joi.number().integer().min(7).max(365).default(90).messages({
        'number.base': 'Parameter window_days wajib berupa angka bulat 7-365.',
        'number.integer': 'Parameter window_days wajib berupa angka bulat 7-365.',
        'number.min': 'Parameter window_days minimal 7.',
        'number.max': 'Parameter window_days maksimal 365.',
    }),
}).unknown(false);

const listPublicSnackboxItemsQuerySchema = Joi.object({
    ...paginationQueryFields,
    search: Joi.string().trim().max(100).pattern(NO_NUL_BYTE_REGEX).allow('').optional().messages({
        'string.max': 'Parameter search maksimal 100 karakter.',
        'string.pattern.base': 'Parameter search mengandung karakter yang tidak diizinkan.',
    }),
    sort_by: Joi.string()
        .valid('name')
        .default('name')
        .messages({
            'any.only': 'Parameter sort_by harus bernilai name.',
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

module.exports = {
    ALLOWED_MEDIA_UPLOAD_FOLDERS,
    uploadGenericMediaFieldsSchema,
    uploadImageFieldsSchema,
    updateImageSchema,
    listPublicProductsQuerySchema,
    listPublicSnackboxesQuerySchema,
    listPublicBestSellersQuerySchema,
    listPublicSnackboxItemsQuerySchema,
};
