const Joi = require('joi');
const { isValidDateString } = require('../utils/wibDate.util');
const { UUID_REGEX, DEFAULT_PAGE } = require('../utils/query.util');

const DS_DEFAULT_LIMIT = 100;
const DS_MAX_LIMIT = 500;
const MAX_DS_DATE_RANGE_DAYS = 731;
const MAX_DS_PAGINATION_WINDOW = 100000;
const DS_CHANNEL_KINDS = Object.freeze(['EVENT', 'CONSIGNMENT', 'ONLINE', 'DIRECT']);
const DS_PAYMENT_METHODS = Object.freeze(['TUNAI', 'QRIS', 'TRANSFER']);
const DS_LINE_TYPES = Object.freeze(['PRODUCT', 'SNACKBOX', 'PACKAGE_COMPONENT']);
const DS_REPORT_TREATMENTS = Object.freeze([
    'OPERATING_EXPENSE',
    'COGS_PURCHASE',
    'OWNER_DRAW_OR_PETTY_CASH',
    'UNCLASSIFIED',
]);

const wibDateField = (label) =>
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

const uuidField = (label) =>
    Joi.string()
        .pattern(UUID_REGEX)
        .lowercase()
        .messages({
            'string.base': `Parameter ${label} tidak valid.`,
            'string.pattern.base': `Parameter ${label} wajib berupa UUID yang valid.`,
        });

const booleanStringField = (label, defaultValue) =>
    Joi.string()
        .trim()
        .lowercase()
        .valid('true', 'false')
        .default(defaultValue)
        .messages({
            'any.only': `Parameter ${label} harus bernilai true atau false.`,
        });

const pageQueryField = () =>
    Joi.number().integer().min(1).max(10000).default(DEFAULT_PAGE).messages({
        'number.base': 'Parameter page wajib berupa angka bulat 1-10000.',
        'number.integer': 'Parameter page wajib berupa angka bulat 1-10000.',
        'number.min': 'Parameter page minimal 1.',
        'number.max': 'Parameter page maksimal 10000.',
    });

const limitQueryField = (defaultLimit = DS_DEFAULT_LIMIT) =>
    Joi.number().integer().min(1).max(DS_MAX_LIMIT).default(defaultLimit).messages({
        'number.base': `Parameter limit wajib berupa angka bulat 1-${DS_MAX_LIMIT}.`,
        'number.integer': `Parameter limit wajib berupa angka bulat 1-${DS_MAX_LIMIT}.`,
        'number.min': 'Parameter limit minimal 1.',
        'number.max': `Parameter limit maksimal ${DS_MAX_LIMIT}.`,
    });

const SCOPE_MESSAGES = {
    'dateRange.invalid': 'Tanggal from_date tidak boleh melebihi to_date.',
    'dateRange.tooWide': `Rentang tanggal dataset DS maksimal ${MAX_DS_DATE_RANGE_DAYS} hari.`,
    'pagination.offsetTooLarge': `Kombinasi page dan limit melebihi batas maksimum ${MAX_DS_PAGINATION_WINDOW} baris. Persempit filter tanggal.`,
    'scope.conflictConsignmentEvent':
        'Filter konsinyasi (partner_id/branch_id) tidak dapat digabung dengan filter event (event_id/period_id).',
    'scope.conflictConsignmentChannel':
        'Filter konsinyasi (partner_id/branch_id) hanya dapat digunakan dengan channel_kind CONSIGNMENT.',
    'scope.conflictEventChannel':
        'Filter event (event_id/period_id) hanya dapat digunakan dengan channel_kind EVENT.',
    'object.unknown': 'Parameter "{#label}" tidak diizinkan.',
};

function getInclusiveDateRangeDays(fromDate, toDate) {
    const [fy, fm, fd] = fromDate.split('-').map(Number);
    const [ty, tm, td] = toDate.split('-').map(Number);
    return Math.floor((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000) + 1;
}

function validateScopeFilters(value, helpers) {
    if (value.from_date && value.to_date) {
        if (value.from_date > value.to_date) {
            return helpers.error('dateRange.invalid');
        }
        if (getInclusiveDateRangeDays(value.from_date, value.to_date) > MAX_DS_DATE_RANGE_DAYS) {
            return helpers.error('dateRange.tooWide');
        }
    }
    if (Number(value.page || DEFAULT_PAGE) * Number(value.limit || DS_DEFAULT_LIMIT) > MAX_DS_PAGINATION_WINDOW) {
        return helpers.error('pagination.offsetTooLarge');
    }
    const hasConsignmentScope = Boolean(value.branch_id || value.partner_id);
    const hasEventScope = Boolean(value.period_id || value.event_id);
    if (hasConsignmentScope && hasEventScope) {
        return helpers.error('scope.conflictConsignmentEvent');
    }
    if (hasConsignmentScope && value.channel_kind && value.channel_kind !== 'CONSIGNMENT') {
        return helpers.error('scope.conflictConsignmentChannel');
    }
    if (hasEventScope && value.channel_kind && value.channel_kind !== 'EVENT') {
        return helpers.error('scope.conflictEventChannel');
    }
    return value;
}

const dsSalesItemsQuerySchema = Joi.object({
    from_date: wibDateField('from_date').optional(),
    to_date: wibDateField('to_date').optional(),
    channel_id: uuidField('channel_id').optional(),
    channel_kind: Joi.string()
        .valid(...DS_CHANNEL_KINDS)
        .optional()
        .messages({
            'any.only': `Parameter channel_kind harus salah satu dari ${DS_CHANNEL_KINDS.join(', ')}.`,
        }),
    partner_id: uuidField('partner_id').optional(),
    branch_id: uuidField('branch_id').optional(),
    event_id: uuidField('event_id').optional(),
    period_id: uuidField('period_id').optional(),
    product_id: uuidField('product_id').optional(),
    snackbox_id: uuidField('snackbox_id').optional(),
    payment_method: Joi.string()
        .valid(...DS_PAYMENT_METHODS)
        .optional()
        .messages({
            'any.only': `Parameter payment_method harus salah satu dari ${DS_PAYMENT_METHODS.join(', ')}.`,
        }),
    line_type: Joi.string()
        .valid(...DS_LINE_TYPES)
        .optional()
        .messages({
            'any.only': `Parameter line_type harus salah satu dari ${DS_LINE_TYPES.join(', ')}.`,
        }),
    include_void: booleanStringField('include_void', 'false'),
    page: pageQueryField(),
    limit: limitQueryField(),
})
    .custom(validateScopeFilters)
    .unknown(false)
    .messages(SCOPE_MESSAGES);

const dsDailyStocksQuerySchema = Joi.object({
    from_date: wibDateField('from_date').optional(),
    to_date: wibDateField('to_date').optional(),
    event_id: uuidField('event_id').optional(),
    period_id: uuidField('period_id').optional(),
    product_id: uuidField('product_id').optional(),
    category_id: uuidField('category_id').optional(),
    page: pageQueryField(),
    limit: limitQueryField(),
})
    .custom((value, helpers) => {
        if (value.from_date && value.to_date) {
            if (value.from_date > value.to_date) {
                return helpers.error('dateRange.invalid');
            }
            if (getInclusiveDateRangeDays(value.from_date, value.to_date) > MAX_DS_DATE_RANGE_DAYS) {
                return helpers.error('dateRange.tooWide');
            }
        }
        if (Number(value.page || DEFAULT_PAGE) * Number(value.limit || DS_DEFAULT_LIMIT) > MAX_DS_PAGINATION_WINDOW) {
            return helpers.error('pagination.offsetTooLarge');
        }
        return value;
    })
    .unknown(false)
    .messages({
        'dateRange.invalid': 'Tanggal from_date tidak boleh melebihi to_date.',
        'dateRange.tooWide': `Rentang tanggal dataset DS maksimal ${MAX_DS_DATE_RANGE_DAYS} hari.`,
        'pagination.offsetTooLarge': `Kombinasi page dan limit melebihi batas maksimum ${MAX_DS_PAGINATION_WINDOW} baris. Persempit filter tanggal.`,
        'object.unknown': 'Parameter "{#label}" tidak diizinkan.',
    });

const dsExpensesQuerySchema = Joi.object({
    from_date: wibDateField('from_date').optional(),
    to_date: wibDateField('to_date').optional(),
    category_id: uuidField('category_id').optional(),
    report_treatment: Joi.string()
        .valid(...DS_REPORT_TREATMENTS)
        .optional()
        .messages({
            'any.only': `Parameter report_treatment harus salah satu dari ${DS_REPORT_TREATMENTS.join(', ')}.`,
        }),
    payment_method: Joi.string()
        .valid(...DS_PAYMENT_METHODS)
        .optional()
        .messages({
            'any.only': `Parameter payment_method harus salah satu dari ${DS_PAYMENT_METHODS.join(', ')}.`,
        }),
    event_id: uuidField('event_id').optional(),
    period_id: uuidField('period_id').optional(),
    partner_id: uuidField('partner_id').optional(),
    branch_id: uuidField('branch_id').optional(),
    include_void: booleanStringField('include_void', 'false'),
    page: pageQueryField(),
    limit: limitQueryField(),
})
    .custom(validateScopeFilters)
    .unknown(false)
    .messages(SCOPE_MESSAGES);

const dsCatalogQuerySchema = Joi.object({
    include_inactive: booleanStringField('include_inactive', 'true'),
})
    .unknown(false)
    .messages({
        'object.unknown': 'Parameter "{#label}" tidak diizinkan.',
    });

const FORECAST_CHANNEL_KINDS = Object.freeze(['CONSIGNMENT']);

const demandForecastBodySchema = Joi.object({
    horizon_days: Joi.number().integer().min(1).max(90).default(14).optional().messages({
        'number.base': 'Parameter horizon_days harus berupa bilangan bulat 1-90.',
        'number.integer': 'Parameter horizon_days harus berupa bilangan bulat 1-90.',
        'number.min': 'Parameter horizon_days minimal 1 hari.',
        'number.max': 'Parameter horizon_days maksimal 90 hari.',
    }),
    as_of_date: wibDateField('as_of_date').optional(),
    product_ids: Joi.array()
        .items(uuidField('product_ids item'))
        .unique()
        .min(1)
        .max(100)
        .optional()
        .messages({
            'array.base': 'Parameter product_ids harus berupa array UUID.',
            'array.unique': 'Parameter product_ids tidak boleh mengandung duplikasi.',
            'array.min': 'Parameter product_ids minimal berisi 1 UUID.',
            'array.max': 'Parameter product_ids maksimal berisi 100 UUID.',
        }),
    channel_kind: Joi.string()
        .valid(...FORECAST_CHANNEL_KINDS)
        .optional()
        .messages({
            'any.only': 'Model forecasting saat ini hanya mendukung channel_kind CONSIGNMENT.',
        }),
    partner_id: uuidField('partner_id').optional(),
    force_refresh: Joi.boolean().strict().default(false).optional().messages({
        'boolean.base': 'Parameter force_refresh harus berupa boolean.',
    }),
})
    .unknown(false)
    .messages({
        'object.unknown': 'Parameter "{#label}" tidak diizinkan.',
    });

module.exports = {
    DS_DEFAULT_LIMIT,
    DS_MAX_LIMIT,
    MAX_DS_DATE_RANGE_DAYS,
    MAX_DS_PAGINATION_WINDOW,
    DS_CHANNEL_KINDS,
    DS_PAYMENT_METHODS,
    DS_LINE_TYPES,
    DS_REPORT_TREATMENTS,
    dsSalesItemsQuerySchema,
    dsDailyStocksQuerySchema,
    dsExpensesQuerySchema,
    dsCatalogQuerySchema,
    demandForecastBodySchema,
};
