const Joi = require('joi');
const { UUID_REGEX, DEFAULT_PAGE, DEFAULT_LIMIT, MAX_LIMIT } = require('../utils/query.util');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;
const PUBLIC_CODE_REGEX = /^[A-Za-z0-9_-]{16,128}$/;

const FEEDBACK_PUBLICATION_STATUSES = Object.freeze(['PENDING', 'PUBLISHED', 'HIDDEN']);
const MODERATABLE_FEEDBACK_STATUSES = Object.freeze(['PUBLISHED', 'HIDDEN']);
const FEEDBACK_LINK_SORT_FIELDS = Object.freeze(['created_at', 'revoked_at']);
const ADMIN_FEEDBACK_SORT_FIELDS = Object.freeze([
    'submitted_at',
    'rating',
    'publication_status',
    'moderated_at',
]);
const PUBLIC_FEEDBACK_SORT_FIELDS = Object.freeze(['submitted_at', 'rating']);

const uuidField = (label) =>
    Joi.string()
        .pattern(UUID_REGEX)
        .lowercase()
        .messages({
            'string.base': `${label} wajib berupa UUID.`,
            'string.pattern.base': `Format ${label} harus berupa UUID yang valid.`,
            'any.required': `${label} wajib diisi.`,
        });

const requiredTextField = (label, maxLen) =>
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

const nullableTextField = (label, maxLen) =>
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

const positiveVersionBodyField = Joi.number()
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

const positiveVersionQueryField = Joi.string()
    .trim()
    .pattern(/^[1-9]\d*$/)
    .custom((val, helpers) => {
        const parsed = Number(val);
        if (!Number.isSafeInteger(parsed) || parsed < 1) {
            return helpers.error('version.range');
        }
        return parsed;
    })
    .required()
    .messages({
        'string.base': 'Parameter version wajib berupa angka bulat positif.',
        'string.pattern.base': 'Parameter version wajib berupa angka bulat positif.',
        'version.range': 'Parameter version melebihi batas maksimum.',
        'any.required': 'Parameter version wajib diisi.',
    });

const paginationQueryFields = {
    page: Joi.number().integer().min(1).max(10000).default(DEFAULT_PAGE).messages({
        'number.base': 'Parameter page wajib berupa angka bulat 1-10000.',
        'number.integer': 'Parameter page wajib berupa angka bulat 1-10000.',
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

const searchQueryField = Joi.string()
    .trim()
    .max(100)
    .pattern(NO_NUL_BYTE_REGEX)
    .allow('')
    .optional()
    .messages({
        'string.base': 'Parameter search wajib berupa teks.',
        'string.max': 'Parameter search maksimal 100 karakter.',
        'string.pattern.base': 'Parameter search mengandung karakter yang tidak diizinkan.',
    });

const sortOrderQueryField = (defaultOrder = 'desc') =>
    Joi.string()
        .trim()
        .lowercase()
        .valid('asc', 'desc')
        .default(defaultOrder)
        .messages({
            'any.only': 'Parameter sort_order harus bernilai "asc" atau "desc".',
        });

const emptyQuerySchema = Joi.object({}).unknown(false).messages({
    'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
});

const createFeedbackLinkSchema = Joi.object({
    period_id: uuidField('period_id').required(),
})
    .required()
    .unknown(false)
    .messages({
        'any.required': 'Payload tautan feedback wajib berupa objek JSON.',
        'object.base': 'Payload tautan feedback harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan.',
    });

const revokeFeedbackLinkSchema = Joi.object({
    reason: nullableTextField('Alasan pencabutan', 500).optional(),
})
    .default({})
    .unknown(false)
    .messages({
        'object.base': 'Payload pencabutan tautan harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan.',
    });

const listFeedbackLinksQuerySchema = Joi.object({
    ...paginationQueryFields,
    period_id: uuidField('period_id').optional(),
    event_id: uuidField('event_id').optional(),
    is_revoked: boolQueryField('is_revoked').optional(),
    search: searchQueryField,
    sort_by: Joi.string()
        .valid(...FEEDBACK_LINK_SORT_FIELDS)
        .default('created_at')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${FEEDBACK_LINK_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: sortOrderQueryField('desc'),
})
    .unknown(false)
    .messages({
        'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
    });

const submitPublicFeedbackSchema = Joi.object({
    public_code: Joi.string()
        .trim()
        .pattern(PUBLIC_CODE_REGEX)
        .allow(null)
        .optional()
        .default(null)
        .messages({
            'string.base': 'Kode tautan QR wajib berupa teks.',
            'string.empty': 'Kode tautan QR tidak valid.',
            'string.pattern.base': 'Format kode tautan QR tidak valid.',
        }),
    customer_name: requiredTextField('Nama pelanggan', 120).required(),
    organization: nullableTextField('Asal instansi / perusahaan', 120).optional().default(null),
    rating: Joi.number()
        .integer()
        .min(1)
        .max(5)
        .strict()
        .required()
        .messages({
            'number.base': 'Rating wajib berupa angka bulat 1 sampai 5.',
            'number.integer': 'Rating wajib berupa angka bulat 1 sampai 5.',
            'number.min': 'Rating minimal 1.',
            'number.max': 'Rating maksimal 5.',
            'any.required': 'Rating wajib diisi.',
        }),
    review: requiredTextField('Ulasan feedback', 2000).required(),
    source_text: nullableTextField('Sumber feedback', 150).optional().default(null),
})
    .required()
    .unknown(false)
    .custom((value, helpers) => {
        const hasPublicCode = typeof value.public_code === 'string' && value.public_code.length > 0;
        if (hasPublicCode && value.source_text !== null) {
            return helpers.error('feedback.qrSourceForbidden');
        }
        if (!hasPublicCode && !value.source_text) {
            return helpers.error('feedback.generalSourceRequired');
        }
        return value;
    })
    .messages({
        'any.required': 'Payload feedback wajib berupa objek JSON.',
        'object.base': 'Payload feedback harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan.',
        'feedback.qrSourceForbidden':
            'source_text tidak boleh diisi secara manual saat mengirim feedback melalui tautan QR event.',
        'feedback.generalSourceRequired':
            'source_text wajib diisi untuk feedback umum tanpa tautan QR.',
    });

const listPublicFeedbacksQuerySchema = Joi.object({
    ...paginationQueryFields,
    rating: Joi.number().integer().min(1).max(5).optional().messages({
        'number.base': 'Parameter rating wajib berupa angka bulat 1 sampai 5.',
        'number.integer': 'Parameter rating wajib berupa angka bulat 1 sampai 5.',
        'number.min': 'Parameter rating minimal 1.',
        'number.max': 'Parameter rating maksimal 5.',
    }),
    sort_by: Joi.string()
        .valid(...PUBLIC_FEEDBACK_SORT_FIELDS)
        .default('submitted_at')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${PUBLIC_FEEDBACK_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: sortOrderQueryField('desc'),
})
    .unknown(false)
    .messages({
        'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
    });

const listAdminFeedbacksQuerySchema = Joi.object({
    ...paginationQueryFields,
    publication_status: Joi.string()
        .valid(...FEEDBACK_PUBLICATION_STATUSES)
        .optional()
        .messages({
            'any.only': `Parameter publication_status harus salah satu dari ${FEEDBACK_PUBLICATION_STATUSES.join(', ')}.`,
        }),
    period_id: uuidField('period_id').optional(),
    event_id: uuidField('event_id').optional(),
    rating: Joi.number().integer().min(1).max(5).optional().messages({
        'number.base': 'Parameter rating wajib berupa angka bulat 1 sampai 5.',
        'number.integer': 'Parameter rating wajib berupa angka bulat 1 sampai 5.',
        'number.min': 'Parameter rating minimal 1.',
        'number.max': 'Parameter rating maksimal 5.',
    }),
    include_deleted: boolQueryField('include_deleted').default('false'),
    search: searchQueryField,
    sort_by: Joi.string()
        .valid(...ADMIN_FEEDBACK_SORT_FIELDS)
        .default('submitted_at')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${ADMIN_FEEDBACK_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: sortOrderQueryField('desc'),
})
    .unknown(false)
    .messages({
        'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
    });

const moderateFeedbackSchema = Joi.object({
    version: positiveVersionBodyField,
    publication_status: Joi.string()
        .valid(...MODERATABLE_FEEDBACK_STATUSES)
        .required()
        .messages({
            'string.base': 'Status publikasi wajib berupa teks.',
            'any.only': `Status publikasi hanya dapat diatur ke ${MODERATABLE_FEEDBACK_STATUSES.join(' atau ')}.`,
            'any.required': 'Status publikasi wajib diisi.',
        }),
})
    .required()
    .unknown(false)
    .messages({
        'any.required': 'Payload moderasi feedback wajib berupa objek JSON.',
        'object.base': 'Payload moderasi feedback harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan.',
    });

const deleteFeedbackQuerySchema = Joi.object({
    version: positiveVersionQueryField,
})
    .unknown(false)
    .messages({
        'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
    });

module.exports = {
    PUBLIC_CODE_REGEX,
    FEEDBACK_PUBLICATION_STATUSES,
    MODERATABLE_FEEDBACK_STATUSES,
    FEEDBACK_LINK_SORT_FIELDS,
    ADMIN_FEEDBACK_SORT_FIELDS,
    PUBLIC_FEEDBACK_SORT_FIELDS,
    emptyQuerySchema,
    createFeedbackLinkSchema,
    revokeFeedbackLinkSchema,
    listFeedbackLinksQuerySchema,
    submitPublicFeedbackSchema,
    listPublicFeedbacksQuerySchema,
    listAdminFeedbacksQuerySchema,
    moderateFeedbackSchema,
    deleteFeedbackQuerySchema,
};
