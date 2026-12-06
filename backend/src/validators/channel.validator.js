const Joi = require('joi');
const { UUID_REGEX, DEFAULT_PAGE, DEFAULT_LIMIT, MAX_LIMIT } = require('../utils/query.util');

const CHANNEL_KINDS = Object.freeze(['EVENT', 'CONSIGNMENT', 'ONLINE', 'DIRECT']);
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

const nullableTextField = (label, maxLen = 500) =>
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

const channelKindField = Joi.string()
    .valid(...CHANNEL_KINDS)
    .messages({
        'string.base': 'Jenis kanal (channel_kind) wajib berupa teks.',
        'any.only': `Jenis kanal (channel_kind) harus salah satu dari ${CHANNEL_KINDS.join(', ')}.`,
        'any.required': 'Jenis kanal (channel_kind) wajib diisi.',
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

const sortOrderQueryField = Joi.string()
    .trim()
    .lowercase()
    .valid('asc', 'desc')
    .default('asc')
    .messages({
        'any.only': 'Parameter sort_order harus bernilai "asc" atau "desc".',
    });

const createSalesChannelSchema = Joi.object({
    name: nameField('Nama kanal penjualan').required(),
    channel_kind: channelKindField.required(),
    is_active: strictBoolField('Status is_active').optional().default(true),
})
    .unknown(false)
    .required();

const updateSalesChannelSchema = Joi.object({
    name: nameField('Nama kanal penjualan').optional(),
    channel_kind: channelKindField.optional(),
    is_active: strictBoolField('Status is_active').optional(),
    version: versionField.required(),
})
    .or('name', 'channel_kind', 'is_active')
    .unknown(false)
    .required()
    .messages({
        'object.missing': 'Minimal satu field (name, channel_kind, atau is_active) wajib diisi.',
    });

const listSalesChannelsQuerySchema = Joi.object({
    ...paginationQueryFields,
    is_active: boolQueryField('is_active').optional(),
    channel_kind: channelKindField.optional(),
    search: searchQueryField,
    sort_by: Joi.string()
        .valid('name', 'channel_kind', 'created_at', 'updated_at')
        .default('name')
        .messages({
            'any.only':
                'Parameter sort_by harus salah satu dari name, channel_kind, created_at, atau updated_at.',
        }),
    sort_order: sortOrderQueryField,
}).unknown(false);

const createConsignmentPartnerSchema = Joi.object({
    name: nameField('Nama mitra konsinyasi').required(),
    is_active: strictBoolField('Status is_active').optional().default(true),
})
    .unknown(false)
    .required();

const updateConsignmentPartnerSchema = Joi.object({
    name: nameField('Nama mitra konsinyasi').optional(),
    is_active: strictBoolField('Status is_active').optional(),
    version: versionField.required(),
})
    .or('name', 'is_active')
    .unknown(false)
    .required()
    .messages({
        'object.missing': 'Minimal satu field (name atau is_active) wajib diisi.',
    });

const listConsignmentPartnersQuerySchema = Joi.object({
    ...paginationQueryFields,
    is_active: boolQueryField('is_active').optional(),
    search: searchQueryField,
    sort_by: Joi.string()
        .valid('name', 'created_at', 'updated_at')
        .default('name')
        .messages({
            'any.only': 'Parameter sort_by harus salah satu dari name, created_at, atau updated_at.',
        }),
    sort_order: sortOrderQueryField,
}).unknown(false);

const createConsignmentBranchSchema = Joi.object({
    partner_id: uuidField('ID mitra konsinyasi').required(),
    name: nameField('Nama cabang konsinyasi').required(),
    address: nullableTextField('Alamat cabang', 500).optional().default(null),
    city: nullableTextField('Kota cabang', 100).optional().default(null),
    branch_code: nullableTextField('Kode cabang', 50).optional().default(null),
    is_active: strictBoolField('Status is_active').optional().default(true),
})
    .unknown(false)
    .required();

const updateConsignmentBranchSchema = Joi.object({
    partner_id: uuidField('ID mitra konsinyasi').optional(),
    name: nameField('Nama cabang konsinyasi').optional(),
    address: nullableTextField('Alamat cabang', 500).optional(),
    city: nullableTextField('Kota cabang', 100).optional(),
    branch_code: nullableTextField('Kode cabang', 50).optional(),
    is_active: strictBoolField('Status is_active').optional(),
    version: versionField.required(),
})
    .or('partner_id', 'name', 'address', 'city', 'branch_code', 'is_active')
    .unknown(false)
    .required()
    .messages({
        'object.missing':
            'Minimal satu field (partner_id, name, address, city, branch_code, atau is_active) wajib diisi.',
    });

const listConsignmentBranchesQuerySchema = Joi.object({
    ...paginationQueryFields,
    partner_id: uuidField('partner_id').optional(),
    is_active: boolQueryField('is_active').optional(),
    search: searchQueryField,
    sort_by: Joi.string()
        .valid('name', 'created_at', 'updated_at')
        .default('name')
        .messages({
            'any.only': 'Parameter sort_by harus salah satu dari name, created_at, atau updated_at.',
        }),
    sort_order: sortOrderQueryField,
}).unknown(false);

module.exports = {
    CHANNEL_KINDS,
    createSalesChannelSchema,
    updateSalesChannelSchema,
    listSalesChannelsQuerySchema,
    createConsignmentPartnerSchema,
    updateConsignmentPartnerSchema,
    listConsignmentPartnersQuerySchema,
    createConsignmentBranchSchema,
    updateConsignmentBranchSchema,
    listConsignmentBranchesQuerySchema,
};