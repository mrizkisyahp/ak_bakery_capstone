const Joi = require('joi');
const { isValidDateString } = require('../utils/wibDate.util');
const { UUID_REGEX, MAX_LIMIT, DEFAULT_PAGE, DEFAULT_LIMIT } = require('../utils/query.util');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;

const uuidQueryField = (label) =>
    Joi.string()
        .pattern(UUID_REGEX)
        .lowercase()
        .messages({
            'string.base': `Parameter ${label} tidak valid.`,
            'string.pattern.base': `Format ${label} harus berupa UUID yang valid.`,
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

const listAuditLogsQuerySchema = Joi.object({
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
    entity_type: Joi.string().trim().min(1).max(100).pattern(NO_NUL_BYTE_REGEX).optional().messages({
        'string.empty': 'Parameter entity_type tidak boleh kosong.',
        'string.max': 'Parameter entity_type maksimal 100 karakter.',
        'string.pattern.base': 'Parameter entity_type mengandung karakter yang tidak diizinkan.',
    }),
    entity_id: uuidQueryField('entity_id').optional(),
    actor_id: uuidQueryField('actor_id').optional(),
    operation_id: uuidQueryField('operation_id').optional(),
    action: Joi.string().trim().min(1).max(100).pattern(NO_NUL_BYTE_REGEX).optional().messages({
        'string.empty': 'Parameter action tidak boleh kosong.',
        'string.max': 'Parameter action maksimal 100 karakter.',
        'string.pattern.base': 'Parameter action mengandung karakter yang tidak diizinkan.',
    }),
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
    listAuditLogsQuerySchema,
};
