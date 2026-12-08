const Joi = require('joi');
const AppError = require('../utils/appError');
const { isValidDateString } = require('../utils/wibDate.util');
const { UUID_REGEX, DEFAULT_PAGE, DEFAULT_LIMIT, MAX_LIMIT } = require('../utils/query.util');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;
const REQUEST_KEY_REGEX = /^[A-Za-z0-9._:-]+$/;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_REQUEST_KEY_LENGTH = 128;

const CHAT_ROLES = Object.freeze(['USER', 'ASSISTANT']);
const CHAT_REQUEST_STATUSES = Object.freeze(['PENDING', 'SUCCEEDED', 'FAILED']);
const CHAT_SESSION_SORT_FIELDS = Object.freeze(['last_activity_at', 'created_at']);
const CHAT_REQUEST_SORT_FIELDS = Object.freeze(['created_at', 'finished_at']);

const pageQueryField = () =>
    Joi.number().integer().min(1).max(10000).default(DEFAULT_PAGE).messages({
        'number.base': 'Parameter page wajib berupa angka bulat 1-10000.',
        'number.integer': 'Parameter page wajib berupa angka bulat 1-10000.',
        'number.min': 'Parameter page minimal 1.',
        'number.max': 'Parameter page maksimal 10000.',
    });

const limitQueryField = (defaultLimit = DEFAULT_LIMIT) =>
    Joi.number().integer().min(1).max(MAX_LIMIT).default(defaultLimit).messages({
        'number.base': `Parameter limit wajib berupa angka bulat 1-${MAX_LIMIT}.`,
        'number.integer': `Parameter limit wajib berupa angka bulat 1-${MAX_LIMIT}.`,
        'number.min': 'Parameter limit minimal 1.',
        'number.max': `Parameter limit maksimal ${MAX_LIMIT}.`,
    });

const wibDateQueryField = (label) =>
    Joi.string()
        .trim()
        .custom((value, helpers) => {
            if (!isValidDateString(value)) {
                return helpers.error('date.wibInvalid');
            }
            return value;
        })
        .messages({
            'string.base': `Parameter ${label} wajib berupa teks YYYY-MM-DD.`,
            'string.empty': `Parameter ${label} wajib berupa teks YYYY-MM-DD.`,
            'date.wibInvalid': `Format ${label} harus YYYY-MM-DD yang valid.`,
        });

function validateRequestKeyValue(rawValue, sourceLabel = 'request_key') {
    if (typeof rawValue !== 'string') {
        throw new AppError(`${sourceLabel} wajib berupa teks.`, 400);
    }
    const trimmed = rawValue.trim();
    if (!trimmed) {
        throw new AppError(`${sourceLabel} wajib diisi.`, 400);
    }
    if (trimmed.length > MAX_REQUEST_KEY_LENGTH) {
        throw new AppError(`${sourceLabel} maksimal ${MAX_REQUEST_KEY_LENGTH} karakter.`, 400);
    }
    if (!REQUEST_KEY_REGEX.test(trimmed)) {
        throw new AppError(
            `${sourceLabel} hanya boleh berisi huruf, angka, titik, garis bawah, titik dua, atau tanda hubung.`,
            400
        );
    }
    return trimmed;
}

const emptyQuerySchema = Joi.object({}).unknown(false).messages({
    'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
});

const sendPublicChatMessageSchema = Joi.object({
    message: Joi.string()
        .trim()
        .min(1)
        .max(MAX_MESSAGE_LENGTH)
        .pattern(NO_NUL_BYTE_REGEX)
        .required()
        .messages({
            'string.base': 'Pesan wajib berupa teks.',
            'string.empty': 'Pesan tidak boleh kosong.',
            'string.min': 'Pesan tidak boleh kosong.',
            'string.max': `Pesan maksimal ${MAX_MESSAGE_LENGTH} karakter.`,
            'string.pattern.base': 'Pesan mengandung karakter yang tidak diizinkan.',
            'any.required': 'Pesan wajib diisi.',
        }),
    request_key: Joi.string()
        .trim()
        .min(1)
        .max(MAX_REQUEST_KEY_LENGTH)
        .pattern(REQUEST_KEY_REGEX)
        .optional()
        .messages({
            'string.base': 'request_key wajib berupa teks.',
            'string.empty': 'request_key tidak boleh kosong.',
            'string.min': 'request_key tidak boleh kosong.',
            'string.max': `request_key maksimal ${MAX_REQUEST_KEY_LENGTH} karakter.`,
            'string.pattern.base':
                'request_key hanya boleh berisi huruf, angka, titik, garis bawah, titik dua, atau tanda hubung.',
        }),
})
    .required()
    .unknown(false)
    .messages({
        'any.required': 'Payload pesan chat wajib berupa objek JSON.',
        'object.base': 'Payload pesan chat harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan.',
    });

const listPublicChatMessagesQuerySchema = Joi.object({
    page: pageQueryField(),
    limit: limitQueryField(50),
    sort_order: Joi.string().trim().lowercase().valid('asc', 'desc').default('asc').messages({
        'any.only': 'Parameter sort_order harus asc atau desc.',
    }),
})
    .unknown(false)
    .messages({
        'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
    });

const listChatSessionsQuerySchema = Joi.object({
    page: pageQueryField(),
    limit: limitQueryField(DEFAULT_LIMIT),
    include_expired: Joi.string().valid('true', 'false').default('true').messages({
        'any.only': 'Parameter include_expired harus bernilai true atau false.',
    }),
    has_failed_request: Joi.string().valid('true', 'false').optional().messages({
        'any.only': 'Parameter has_failed_request harus bernilai true atau false.',
    }),
    created_from: wibDateQueryField('created_from').optional(),
    created_to: wibDateQueryField('created_to').optional(),
    sort_by: Joi.string()
        .valid(...CHAT_SESSION_SORT_FIELDS)
        .default('last_activity_at')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${CHAT_SESSION_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: Joi.string().trim().lowercase().valid('asc', 'desc').default('desc').messages({
        'any.only': 'Parameter sort_order harus asc atau desc.',
    }),
})
    .custom((value, helpers) => {
        if (value.created_from && value.created_to && value.created_from > value.created_to) {
            return helpers.error('dateRange.invalid');
        }
        return value;
    })
    .unknown(false)
    .messages({
        'dateRange.invalid': 'Tanggal created_from tidak boleh melebihi created_to.',
        'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
    });

const listOwnerChatMessagesQuerySchema = Joi.object({
    page: pageQueryField(),
    limit: limitQueryField(50),
    role: Joi.string()
        .valid(...CHAT_ROLES)
        .optional()
        .messages({
            'any.only': `Parameter role harus salah satu dari ${CHAT_ROLES.join(', ')}.`,
        }),
    sort_order: Joi.string().trim().lowercase().valid('asc', 'desc').default('asc').messages({
        'any.only': 'Parameter sort_order harus asc atau desc.',
    }),
})
    .unknown(false)
    .messages({
        'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
    });

const listChatRequestsQuerySchema = Joi.object({
    page: pageQueryField(),
    limit: limitQueryField(DEFAULT_LIMIT),
    session_id: Joi.string().pattern(UUID_REGEX).lowercase().optional().messages({
        'string.base': 'Parameter session_id tidak valid.',
        'string.pattern.base': 'Parameter session_id wajib berupa UUID yang valid.',
    }),
    status: Joi.string()
        .valid(...CHAT_REQUEST_STATUSES)
        .optional()
        .messages({
            'any.only': `Parameter status harus salah satu dari ${CHAT_REQUEST_STATUSES.join(', ')}.`,
        }),
    error_code: Joi.string()
        .trim()
        .min(1)
        .max(100)
        .pattern(NO_NUL_BYTE_REGEX)
        .optional()
        .messages({
            'string.base': 'Parameter error_code wajib berupa teks.',
            'string.empty': 'Parameter error_code tidak boleh kosong.',
            'string.max': 'Parameter error_code maksimal 100 karakter.',
            'string.pattern.base': 'Parameter error_code mengandung karakter yang tidak diizinkan.',
        }),
    created_from: wibDateQueryField('created_from').optional(),
    created_to: wibDateQueryField('created_to').optional(),
    sort_by: Joi.string()
        .valid(...CHAT_REQUEST_SORT_FIELDS)
        .default('created_at')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${CHAT_REQUEST_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: Joi.string().trim().lowercase().valid('asc', 'desc').default('desc').messages({
        'any.only': 'Parameter sort_order harus asc atau desc.',
    }),
})
    .custom((value, helpers) => {
        if (value.created_from && value.created_to && value.created_from > value.created_to) {
            return helpers.error('dateRange.invalid');
        }
        return value;
    })
    .unknown(false)
    .messages({
        'dateRange.invalid': 'Tanggal created_from tidak boleh melebihi created_to.',
        'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
    });

const retentionCleanupSchema = Joi.object({})
    .required()
    .unknown(false)
    .messages({
        'any.required': 'Payload pembersihan retensi chat wajib berupa objek JSON.',
        'object.base': 'Payload pembersihan retensi chat harus berupa objek JSON.',
        'object.unknown': 'Field "{#label}" tidak diizinkan.',
    });

module.exports = {
    REQUEST_KEY_REGEX,
    MAX_MESSAGE_LENGTH,
    MAX_REQUEST_KEY_LENGTH,
    CHAT_ROLES,
    CHAT_REQUEST_STATUSES,
    CHAT_SESSION_SORT_FIELDS,
    CHAT_REQUEST_SORT_FIELDS,
    validateRequestKeyValue,
    emptyQuerySchema,
    sendPublicChatMessageSchema,
    listPublicChatMessagesQuerySchema,
    listChatSessionsQuerySchema,
    listOwnerChatMessagesQuerySchema,
    listChatRequestsQuerySchema,
    retentionCleanupSchema,
};
