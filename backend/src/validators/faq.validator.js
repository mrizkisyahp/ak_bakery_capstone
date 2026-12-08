const Joi = require('joi');
const { UUID_REGEX, DEFAULT_PAGE, DEFAULT_LIMIT, MAX_LIMIT } = require('../utils/query.util');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;

const SYNC_ENTITY_TYPES = Object.freeze(['FAQ']);
const SYNC_OPERATIONS = Object.freeze(['UPSERT', 'DELETE']);
const SYNC_JOB_STATUSES = Object.freeze(['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED']);
const FAQ_SORT_FIELDS = Object.freeze(['created_at', 'updated_at', 'is_active', 'question']);
const PUBLIC_FAQ_MAX_LIMIT = 50;
const SYNC_JOB_SORT_FIELDS = Object.freeze([
    'updated_at',
    'created_at',
    'next_retry_at',
    'attempt_count',
]);

const textField = (label, maxLen) =>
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

const emptyQuerySchema = Joi.object({}).unknown(false).messages({
    'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
});

const createFaqSchema = Joi.object({
    question: textField('Pertanyaan FAQ', 1000).required(),
    answer: textField('Jawaban FAQ', 4000).required(),
    is_active: strictBoolField('Status is_active').optional(),
})
    .required()
    .unknown(false)
    .messages({
        'any.required': 'Payload FAQ wajib berupa objek JSON.',
        'object.base': 'Payload FAQ harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan.',
    });

const updateFaqSchema = Joi.object({
    version: versionField,
    question: textField('Pertanyaan FAQ', 1000).optional(),
    answer: textField('Jawaban FAQ', 4000).optional(),
    is_active: strictBoolField('Status is_active').optional(),
})
    .required()
    .or('question', 'answer', 'is_active')
    .unknown(false)
    .messages({
        'any.required': 'Payload pembaruan FAQ wajib berupa objek JSON.',
        'object.base': 'Payload pembaruan FAQ harus berupa objek JSON.',
        'object.missing': 'Minimal satu field pembaruan FAQ wajib diisi.',
        'object.unknown': 'Field "{#label}" tidak diizinkan.',
    });

const deleteFaqQuerySchema = Joi.object({
    version: Joi.string()
        .trim()
        .pattern(/^[1-9]\d*$/)
        .custom((val, helpers) => {
            const parsed = Number(val);
            if (!Number.isSafeInteger(parsed) || parsed < 1) {
                return helpers.error('version.range');
            }
            return parsed;
        })
        .optional()
        .messages({
            'string.base': 'Parameter version wajib berupa angka bulat positif.',
            'string.pattern.base': 'Parameter version wajib berupa angka bulat positif.',
            'version.range': 'Parameter version melebihi batas maksimum.',
        }),
})
    .unknown(false)
    .messages({
        'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
    });

const listFaqsQuerySchema = Joi.object({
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
    is_active: Joi.string().valid('true', 'false').optional().messages({
        'any.only': 'Parameter is_active harus bernilai true atau false.',
    }),
    sync_status: Joi.string()
        .valid(...SYNC_JOB_STATUSES)
        .optional()
        .messages({
            'any.only': `Parameter sync_status harus salah satu dari ${SYNC_JOB_STATUSES.join(', ')}.`,
        }),
    search: Joi.string().trim().max(200).pattern(NO_NUL_BYTE_REGEX).allow('').optional().messages({
        'string.base': 'Parameter search wajib berupa teks.',
        'string.max': 'Parameter search maksimal 200 karakter.',
        'string.pattern.base': 'Parameter search mengandung karakter yang tidak diizinkan.',
    }),
    sort_by: Joi.string()
        .valid(...FAQ_SORT_FIELDS)
        .default('updated_at')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${FAQ_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: Joi.string().trim().lowercase().valid('asc', 'desc').default('desc').messages({
        'any.only': 'Parameter sort_order harus asc atau desc.',
    }),
})
    .unknown(false)
    .messages({
        'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
    });

const listSyncJobsQuerySchema = Joi.object({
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
    entity_type: Joi.string()
        .valid(...SYNC_ENTITY_TYPES)
        .optional()
        .messages({
            'any.only': `Parameter entity_type harus salah satu dari ${SYNC_ENTITY_TYPES.join(', ')}.`,
        }),
    entity_id: Joi.string().pattern(UUID_REGEX).lowercase().optional().messages({
        'string.pattern.base': 'Parameter entity_id wajib berupa UUID yang valid.',
    }),
    operation: Joi.string()
        .valid(...SYNC_OPERATIONS)
        .optional()
        .messages({
            'any.only': `Parameter operation harus salah satu dari ${SYNC_OPERATIONS.join(', ')}.`,
        }),
    status: Joi.string()
        .valid(...SYNC_JOB_STATUSES)
        .optional()
        .messages({
            'any.only': `Parameter status harus salah satu dari ${SYNC_JOB_STATUSES.join(', ')}.`,
        }),
    sort_by: Joi.string()
        .valid(...SYNC_JOB_SORT_FIELDS)
        .default('updated_at')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${SYNC_JOB_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: Joi.string().trim().lowercase().valid('asc', 'desc').default('desc').messages({
        'any.only': 'Parameter sort_order harus asc atau desc.',
    }),
})
    .unknown(false)
    .messages({
        'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
    });

const processSyncJobsSchema = Joi.object({
    limit: Joi.number().integer().min(1).max(50).strict().default(10).messages({
        'number.base': 'Parameter limit wajib berupa angka bulat 1-50.',
        'number.integer': 'Parameter limit wajib berupa angka bulat 1-50.',
        'number.min': 'Parameter limit minimal 1.',
        'number.max': 'Parameter limit maksimal 50.',
    }),
})
    .required()
    .unknown(false)
    .messages({
        'any.required': 'Payload pemrosesan sync_jobs wajib berupa objek JSON.',
        'object.base': 'Payload pemrosesan sync_jobs harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan.',
    });

const listPublicFaqsQuerySchema = Joi.object({
    limit: Joi.number().integer().min(1).max(PUBLIC_FAQ_MAX_LIMIT).default(DEFAULT_LIMIT).messages({
        'number.base': `Parameter limit wajib berupa angka bulat 1-${PUBLIC_FAQ_MAX_LIMIT}.`,
        'number.integer': `Parameter limit wajib berupa angka bulat 1-${PUBLIC_FAQ_MAX_LIMIT}.`,
        'number.min': 'Parameter limit minimal 1.',
        'number.max': `Parameter limit maksimal ${PUBLIC_FAQ_MAX_LIMIT}.`,
    }),
})
    .unknown(false)
    .messages({
        'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
    });

module.exports = {
    SYNC_ENTITY_TYPES,
    SYNC_OPERATIONS,
    SYNC_JOB_STATUSES,
    FAQ_SORT_FIELDS,
    SYNC_JOB_SORT_FIELDS,
    PUBLIC_FAQ_MAX_LIMIT,
    emptyQuerySchema,
    createFaqSchema,
    updateFaqSchema,
    deleteFaqQuerySchema,
    listFaqsQuerySchema,
    listPublicFaqsQuerySchema,
    listSyncJobsQuerySchema,
    processSyncJobsSchema,
};
