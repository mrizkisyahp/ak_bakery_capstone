const Joi = require('joi');
const { isValidDateString, parseInstant } = require('../utils/wibDate.util');
const { UUID_REGEX, DEFAULT_PAGE, DEFAULT_LIMIT, MAX_LIMIT } = require('../utils/query.util');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;
const DATE_STRING_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const PUBLIC_EVENT_STATUSES = Object.freeze([
    'all',
    'active',
    'ongoing',
    'upcoming',
    'completed',
]);
const SPG_ASSIGNMENT_STATUSES = Object.freeze([
    'active',
    'ongoing',
    'upcoming',
    'completed',
    'all',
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

const nullableHttpUrlField = (label, maxLen = 2048) =>
    Joi.any()
        .custom((value, helpers) => {
            if (value === null) return null;
            if (typeof value !== 'string') {
                return helpers.error('httpUrl.type');
            }
            const trimmed = value.trim();
            if (trimmed.length === 0) return null;
            if (trimmed.length > maxLen) {
                return helpers.error('httpUrl.max');
            }
            if (!NO_NUL_BYTE_REGEX.test(trimmed)) {
                return helpers.error('httpUrl.nul');
            }
            let parsed;
            try {
                parsed = new URL(trimmed);
            } catch {
                return helpers.error('httpUrl.invalid');
            }
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                return helpers.error('httpUrl.invalid');
            }
            return trimmed;
        })
        .messages({
            'httpUrl.type': `${label} wajib berupa teks URL atau null.`,
            'httpUrl.max': `${label} maksimal ${maxLen} karakter.`,
            'httpUrl.nul': `${label} mengandung karakter yang tidak diizinkan.`,
            'httpUrl.invalid': `${label} harus berupa URL http:// atau https:// yang valid.`,
        });

const eventBoundaryField = (label) =>
    Joi.any()
        .custom((value, helpers) => {
            if (typeof value !== 'string') {
                return helpers.error('eventBoundary.type');
            }
            const trimmed = value.trim();
            if (!trimmed) {
                return helpers.error('eventBoundary.empty');
            }
            if (DATE_STRING_REGEX.test(trimmed)) {
                if (!isValidDateString(trimmed)) {
                    return helpers.error('eventBoundary.invalid');
                }
                return trimmed;
            }
            try {
                parseInstant(trimmed);
                return trimmed;
            } catch {
                return helpers.error('eventBoundary.invalid');
            }
        })
        .messages({
            'eventBoundary.type': `${label} wajib berupa teks YYYY-MM-DD atau ISO timestamp berzona waktu.`,
            'eventBoundary.empty': `${label} wajib diisi.`,
            'eventBoundary.invalid': `Format ${label} harus YYYY-MM-DD atau ISO timestamp kalender valid dengan zona waktu.`,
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

const createEventSchema = Joi.object({
    name: nameField('Nama event', 150).required(),
    description: nullableTextField('Deskripsi event', 2000).optional().default(null),
    image_url: nullableHttpUrlField('URL gambar event', 2048).optional().default(null),
    is_active: strictBoolField('Status is_active').optional().default(true),
    is_published: strictBoolField('Status is_published').optional().default(false),
})
    .unknown(false)
    .required();

const updateEventSchema = Joi.object({
    name: nameField('Nama event', 150).optional(),
    description: nullableTextField('Deskripsi event', 2000).optional(),
    image_url: nullableHttpUrlField('URL gambar event', 2048).optional(),
    is_active: strictBoolField('Status is_active').optional(),
    is_published: strictBoolField('Status is_published').optional(),
    version: versionField.required(),
})
    .or('name', 'description', 'image_url', 'is_active', 'is_published')
    .unknown(false)
    .required()
    .messages({
        'object.missing':
            'Minimal satu field (name, description, image_url, is_active, atau is_published) wajib diisi.',
    });

const listEventsQuerySchema = Joi.object({
    ...paginationQueryFields,
    is_active: boolQueryField('is_active').optional(),
    is_published: boolQueryField('is_published').optional(),
    search: searchQueryField,
    sort_by: Joi.string()
        .valid('name', 'created_at', 'updated_at')
        .default('created_at')
        .messages({
            'any.only': 'Parameter sort_by harus salah satu dari name, created_at, atau updated_at.',
        }),
    sort_order: sortOrderQueryField('desc'),
}).unknown(false);

const listPublicEventsQuerySchema = Joi.object({
    ...paginationQueryFields,
    status: Joi.string()
        .valid(...PUBLIC_EVENT_STATUSES)
        .default('all')
        .messages({
            'any.only': `Parameter status harus salah satu dari ${PUBLIC_EVENT_STATUSES.join(', ')}.`,
        }),
}).unknown(false);

const createEventPeriodSchema = Joi.object({
    event_id: uuidField('ID event').required(),
    starts_at: eventBoundaryField('Waktu mulai periode (starts_at)').required(),
    ends_at: eventBoundaryField('Waktu selesai periode (ends_at)').required(),
    location: nameField('Lokasi periode event', 255).required(),
})
    .unknown(false)
    .required();

const updateEventPeriodSchema = Joi.object({
    starts_at: eventBoundaryField('Waktu mulai periode (starts_at)').optional(),
    ends_at: eventBoundaryField('Waktu selesai periode (ends_at)').optional(),
    location: nameField('Lokasi periode event', 255).optional(),
    version: versionField.required(),
})
    .or('starts_at', 'ends_at', 'location')
    .unknown(false)
    .required()
    .messages({
        'object.missing': 'Minimal satu field (starts_at, ends_at, atau location) wajib diisi.',
    });

const listEventPeriodsQuerySchema = Joi.object({
    ...paginationQueryFields,
    event_id: uuidField('event_id').optional(),
    active_only: boolQueryField('active_only').optional(),
    search: searchQueryField,
    sort_by: Joi.string()
        .valid('starts_at', 'ends_at', 'created_at', 'updated_at')
        .default('starts_at')
        .messages({
            'any.only':
                'Parameter sort_by harus salah satu dari starts_at, ends_at, created_at, atau updated_at.',
        }),
    sort_order: sortOrderQueryField('desc'),
}).unknown(false);

const createEventAssignmentSchema = Joi.object({
    period_id: uuidField('ID periode event').required(),
    user_id: uuidField('ID user SPG').required(),
    starts_at: eventBoundaryField('Waktu mulai penugasan (starts_at)').optional(),
    ends_at: eventBoundaryField('Waktu selesai penugasan (ends_at)').optional(),
})
    .unknown(false)
    .required();

const updateEventAssignmentSchema = Joi.object({
    starts_at: eventBoundaryField('Waktu mulai penugasan (starts_at)').optional(),
    ends_at: eventBoundaryField('Waktu selesai penugasan (ends_at)').optional(),
    version: versionField.required(),
})
    .or('starts_at', 'ends_at')
    .unknown(false)
    .required()
    .messages({
        'object.missing': 'Minimal satu field (starts_at atau ends_at) wajib diisi.',
    });

const revokeEventAssignmentSchema = Joi.object({
    version: versionField.required(),
})
    .unknown(false)
    .required();

const listEventAssignmentsQuerySchema = Joi.object({
    ...paginationQueryFields,
    period_id: uuidField('period_id').optional(),
    user_id: uuidField('user_id').optional(),
    include_revoked: boolQueryField('include_revoked').default('false'),
    active_only: boolQueryField('active_only').optional(),
    include_summary: boolQueryField('include_summary').default('false'),
    sort_by: Joi.string()
        .valid('starts_at', 'ends_at', 'created_at')
        .default('starts_at')
        .messages({
            'any.only':
                'Parameter sort_by harus salah satu dari starts_at, ends_at, atau created_at.',
        }),
    sort_order: sortOrderQueryField('desc'),
}).unknown(false);

const deleteReasonField = Joi.string()
    .trim()
    .min(5)
    .max(500)
    .pattern(NO_NUL_BYTE_REGEX)
    .messages({
        'string.base': 'Alasan penghapusan wajib berupa teks.',
        'string.empty': 'Alasan penghapusan wajib diisi.',
        'string.min': 'Alasan penghapusan minimal 5 karakter.',
        'string.max': 'Alasan penghapusan maksimal 500 karakter.',
        'string.pattern.base': 'Alasan penghapusan mengandung karakter yang tidak diizinkan.',
        'any.required': 'Alasan penghapusan wajib diisi.',
    });

const deleteEventSchema = Joi.object({
    reason: deleteReasonField.required(),
})
    .unknown(false)
    .required();

const deleteEventPeriodSchema = Joi.object({
    reason: deleteReasonField.required(),
    cascade: Joi.boolean()
        .strict()
        .valid(true)
        .required()
        .messages({
            'boolean.base': 'Konfirmasi cascade wajib berupa boolean true.',
            'any.only': 'Penghapusan periode event wajib menyertakan cascade: true.',
            'any.required': 'Penghapusan periode event wajib menyertakan cascade: true.',
        }),
})
    .unknown(false)
    .required();

const listSpgAssignmentsQuerySchema = Joi.object({
    ...paginationQueryFields,
    status: Joi.string()
        .valid(...SPG_ASSIGNMENT_STATUSES)
        .default('active')
        .messages({
            'any.only': `Parameter status harus salah satu dari ${SPG_ASSIGNMENT_STATUSES.join(', ')}.`,
        }),
    sort_order: sortOrderQueryField('asc'),
}).unknown(false);

module.exports = {
    PUBLIC_EVENT_STATUSES,
    SPG_ASSIGNMENT_STATUSES,
    createEventSchema,
    updateEventSchema,
    deleteEventSchema,
    listEventsQuerySchema,
    listPublicEventsQuerySchema,
    createEventPeriodSchema,
    updateEventPeriodSchema,
    deleteEventPeriodSchema,
    listEventPeriodsQuerySchema,
    createEventAssignmentSchema,
    updateEventAssignmentSchema,
    revokeEventAssignmentSchema,
    listEventAssignmentsQuerySchema,
    listSpgAssignmentsQuerySchema,
};