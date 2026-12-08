const Joi = require('joi');
const { normalizeInstantForSql } = require('../utils/wibDate.util');
const { DEFAULT_PAGE, DEFAULT_LIMIT, MAX_LIMIT } = require('../utils/query.util');

const ALLOWED_SERVICE_SCOPES = Object.freeze(['DS_READ']);
const SERVICE_CREDENTIAL_STATUSES = Object.freeze(['ACTIVE', 'EXPIRED', 'REVOKED']);
const SERVICE_CREDENTIAL_SORT_FIELDS = Object.freeze([
    'created_at',
    'expires_at',
    'last_used_at',
    'label',
]);
const SERVICE_TOKEN_PREFIX = 'ak_ds_';
const SERVICE_TOKEN_REGEX = /^ak_ds_[0-9a-f]{64}$/;

function noControlOrNul(value, helpers) {
    if (typeof value === 'string' && /[\u0000\r\n]/.test(value)) {
        return helpers.error('string.controlChars');
    }
    return value;
}

function noNul(value, helpers) {
    if (typeof value === 'string' && value.includes('\u0000')) {
        return helpers.error('string.nulChar');
    }
    return value;
}

function isoTimestampField(value, helpers) {
    try {
        return normalizeInstantForSql(value);
    } catch {
        return helpers.error('date.isoTzInvalid');
    }
}

const emptyQuerySchema = Joi.object({}).unknown(false).messages({
    'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
});

function createCreateServiceCredentialSchema(maxTtlDays = 365) {
    const safeMaxTtl =
        Number.isInteger(maxTtlDays) && maxTtlDays >= 1 && maxTtlDays <= 365 ? maxTtlDays : 365;

    return Joi.object({
        label: Joi.string()
            .trim()
            .min(1)
            .max(120)
            .custom(noControlOrNul)
            .required()
            .messages({
                'any.required': 'Label kredensial wajib diisi.',
                'string.base': 'Label kredensial harus berupa teks.',
                'string.empty': 'Label kredensial tidak boleh kosong.',
                'string.min': 'Label kredensial minimal 1 karakter.',
                'string.max': 'Label kredensial maksimal 120 karakter.',
                'string.controlChars':
                    'Label kredensial tidak boleh mengandung karakter kontrol atau baris baru.',
            }),
        scope: Joi.string()
            .valid(...ALLOWED_SERVICE_SCOPES)
            .default('DS_READ')
            .messages({
                'string.base': 'Scope kredensial harus berupa teks.',
                'any.only': `Scope kredensial harus salah satu dari ${ALLOWED_SERVICE_SCOPES.join(', ')}.`,
            }),
        expires_in_days: Joi.number()
            .integer()
            .min(1)
            .max(safeMaxTtl)
            .optional()
            .messages({
                'number.base': `Parameter expires_in_days harus berupa bilangan bulat 1-${safeMaxTtl}.`,
                'number.integer': `Parameter expires_in_days harus berupa bilangan bulat 1-${safeMaxTtl}.`,
                'number.min': 'Parameter expires_in_days minimal 1 hari.',
                'number.max': `Parameter expires_in_days maksimal ${safeMaxTtl} hari.`,
            }),
        expires_at: Joi.string()
            .trim()
            .custom(isoTimestampField)
            .optional()
            .messages({
                'string.base': 'Parameter expires_at wajib berupa timestamp ISO 8601 dengan zona waktu.',
                'string.empty': 'Parameter expires_at tidak boleh kosong.',
                'date.isoTzInvalid':
                    'Format expires_at tidak valid (sertakan zona waktu eksplisit Z atau ±HH:MM).',
            }),
    })
        .oxor('expires_in_days', 'expires_at')
        .unknown(false)
        .messages({
            'object.oxor': 'Gunakan salah satu antara expires_in_days atau expires_at, bukan keduanya.',
            'object.unknown': 'Field "{#label}" tidak diizinkan.',
        });
}

const createServiceCredentialSchema = createCreateServiceCredentialSchema(365);

const revokeServiceCredentialSchema = Joi.object({
    reason: Joi.string()
        .trim()
        .min(1)
        .max(500)
        .custom(noNul)
        .allow(null)
        .optional()
        .messages({
            'string.base': 'Alasan pencabutan harus berupa teks.',
            'string.empty': 'Alasan pencabutan tidak boleh kosong.',
            'string.min': 'Alasan pencabutan minimal 1 karakter.',
            'string.max': 'Alasan pencabutan maksimal 500 karakter.',
            'string.nulChar': 'Alasan pencabutan mengandung karakter yang tidak diizinkan.',
        }),
})
    .unknown(false)
    .messages({
        'object.unknown': 'Field "{#label}" tidak diizinkan.',
    });

const listServiceCredentialsQuerySchema = Joi.object({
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
    status: Joi.string()
        .trim()
        .uppercase()
        .valid(...SERVICE_CREDENTIAL_STATUSES)
        .optional()
        .messages({
            'any.only': `Parameter status harus salah satu dari ${SERVICE_CREDENTIAL_STATUSES.join(', ')}.`,
        }),
    scope: Joi.string()
        .valid(...ALLOWED_SERVICE_SCOPES)
        .optional()
        .messages({
            'any.only': `Parameter scope harus salah satu dari ${ALLOWED_SERVICE_SCOPES.join(', ')}.`,
        }),
    search: Joi.string()
        .trim()
        .min(1)
        .max(100)
        .custom(noNul)
        .optional()
        .messages({
            'string.base': 'Parameter search wajib berupa teks.',
            'string.empty': 'Parameter search tidak boleh kosong.',
            'string.max': 'Parameter search maksimal 100 karakter.',
            'string.nulChar': 'Parameter search mengandung karakter yang tidak diizinkan.',
        }),
    sort_by: Joi.string()
        .valid(...SERVICE_CREDENTIAL_SORT_FIELDS)
        .default('created_at')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${SERVICE_CREDENTIAL_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: Joi.string()
        .trim()
        .lowercase()
        .valid('asc', 'desc')
        .default('desc')
        .messages({
            'any.only': 'Parameter sort_order harus asc atau desc.',
        }),
})
    .unknown(false)
    .messages({
        'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
    });

module.exports = {
    ALLOWED_SERVICE_SCOPES,
    SERVICE_CREDENTIAL_STATUSES,
    SERVICE_CREDENTIAL_SORT_FIELDS,
    SERVICE_TOKEN_PREFIX,
    SERVICE_TOKEN_REGEX,
    emptyQuerySchema,
    createCreateServiceCredentialSchema,
    createServiceCredentialSchema,
    revokeServiceCredentialSchema,
    listServiceCredentialsQuerySchema,
};
