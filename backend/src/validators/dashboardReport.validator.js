const Joi = require('joi');
const { isValidDateString } = require('../utils/wibDate.util');
const { UUID_REGEX } = require('../utils/query.util');

const DASHBOARD_PERIODS = Object.freeze([
    'all',
    'this_month',
    'last_3_months',
    'year',
    'custom',
]);
const TREND_GRANULARITIES = Object.freeze(['week', 'day', 'month']);
const FINANCE_DRILLDOWN_SECTIONS = Object.freeze(['income', 'expense']);
const FINANCE_CHANNEL_KINDS = Object.freeze(['CONSIGNMENT', 'EVENT', 'ONLINE', 'DIRECT']);
const EXPENSE_SCOPE_TYPES = Object.freeze(['ALL', 'GENERAL', 'EVENT', 'CONSIGNMENT']);
const PRODUCT_DRILLDOWN_CHANNEL_KINDS = Object.freeze([
    'ALL',
    'CONSIGNMENT',
    'EVENT',
    'ONLINE',
    'DIRECT',
]);
const PRODUCT_DRILLDOWN_LIMITS = Object.freeze([5, 10]);
const FEEDBACK_VIEW_MODES = Object.freeze(['event', 'source']);
const FEEDBACK_RATING_FILTERS = Object.freeze(['all', 'low', '5', '4', '3', '2', '1']);

const MIN_DASHBOARD_YEAR = 2020;
const MAX_DASHBOARD_YEAR = 2100;
const MAX_CUSTOM_RANGE_DAYS = 1826;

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

const uuidQueryField = (label) =>
    Joi.string()
        .pattern(UUID_REGEX)
        .lowercase()
        .messages({
            'string.base': `Parameter ${label} tidak valid.`,
            'string.pattern.base': `Parameter ${label} wajib berupa UUID yang valid.`,
        });

const safeTextQueryField = (label, maxLen = 120) =>
    Joi.string()
        .trim()
        .min(1)
        .max(maxLen)
        .custom((value, helpers) => {
            if (value.includes('\0')) {
                return helpers.error('string.nullByte');
            }
            return value;
        })
        .messages({
            'string.base': `Parameter ${label} tidak valid.`,
            'string.empty': `Parameter ${label} tidak boleh kosong.`,
            'string.min': `Parameter ${label} tidak boleh kosong.`,
            'string.max': `Parameter ${label} maksimal ${maxLen} karakter.`,
            'string.nullByte': `Parameter ${label} mengandung karakter tidak valid.`,
        });

function getInclusiveDateRangeDays(fromDate, toDate) {
    const [fy, fm, fd] = fromDate.split('-').map(Number);
    const [ty, tm, td] = toDate.split('-').map(Number);
    return Math.floor((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000) + 1;
}

const basePeriodFields = {
    period: Joi.string()
        .valid(...DASHBOARD_PERIODS)
        .default('this_month')
        .messages({
            'any.only': `Parameter period harus salah satu dari ${DASHBOARD_PERIODS.join(', ')}.`,
        }),
    year: Joi.number()
        .integer()
        .min(MIN_DASHBOARD_YEAR)
        .max(MAX_DASHBOARD_YEAR)
        .optional()
        .messages({
            'number.base': `Parameter year wajib berupa tahun bulat ${MIN_DASHBOARD_YEAR}-${MAX_DASHBOARD_YEAR}.`,
            'number.integer': `Parameter year wajib berupa tahun bulat ${MIN_DASHBOARD_YEAR}-${MAX_DASHBOARD_YEAR}.`,
            'number.min': `Parameter year minimal ${MIN_DASHBOARD_YEAR}.`,
            'number.max': `Parameter year maksimal ${MAX_DASHBOARD_YEAR}.`,
        }),
    from_date: wibDateQueryField('from_date').optional(),
    to_date: wibDateQueryField('to_date').optional(),
};

const BASE_PERIOD_MESSAGES = {
    'period.yearRequired': 'Parameter year wajib diisi saat period bernilai year.',
    'period.customDatesRequired': 'Parameter from_date dan to_date wajib diisi saat period bernilai custom.',
    'period.dateRangeInvalid': 'Tanggal mulai tidak boleh melebihi tanggal akhir.',
    'period.dateRangeTooWide': `Rentang tanggal custom maksimal ${MAX_CUSTOM_RANGE_DAYS} hari.`,
    'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
};

function validatePeriodParams(value, helpers) {
    if (value.period === 'year') {
        if (value.year === undefined || value.year === null) {
            return helpers.error('period.yearRequired');
        }
    }
    if (value.period === 'custom') {
        if (!value.from_date || !value.to_date) {
            return helpers.error('period.customDatesRequired');
        }
        if (value.from_date > value.to_date) {
            return helpers.error('period.dateRangeInvalid');
        }
        if (getInclusiveDateRangeDays(value.from_date, value.to_date) > MAX_CUSTOM_RANGE_DAYS) {
            return helpers.error('period.dateRangeTooWide');
        }
    }
    return value;
}

const dashboardOverviewQuerySchema = Joi.object({
    ...basePeriodFields,
    trend_granularity: Joi.string()
        .valid(...TREND_GRANULARITIES)
        .default('week')
        .messages({
            'any.only': `Parameter trend_granularity harus salah satu dari ${TREND_GRANULARITIES.join(', ')}.`,
        }),
})
    .custom(validatePeriodParams)
    .unknown(false)
    .messages(BASE_PERIOD_MESSAGES);

const dashboardFinanceDrilldownQuerySchema = Joi.object({
    ...basePeriodFields,
    section: Joi.string()
        .valid(...FINANCE_DRILLDOWN_SECTIONS)
        .required()
        .messages({
            'any.required': 'Parameter section wajib diisi (income atau expense).',
            'any.only': `Parameter section harus salah satu dari ${FINANCE_DRILLDOWN_SECTIONS.join(', ')}.`,
        }),
    channel_kind: Joi.string()
        .valid(...FINANCE_CHANNEL_KINDS)
        .default('CONSIGNMENT')
        .messages({
            'any.only': `Parameter channel_kind harus salah satu dari ${FINANCE_CHANNEL_KINDS.join(', ')}.`,
        }),
    category_id: uuidQueryField('category_id').optional(),
    scope_type: Joi.string()
        .valid(...EXPENSE_SCOPE_TYPES)
        .default('ALL')
        .messages({
            'any.only': `Parameter scope_type harus salah satu dari ${EXPENSE_SCOPE_TYPES.join(', ')}.`,
        }),
})
    .custom(validatePeriodParams)
    .unknown(false)
    .messages(BASE_PERIOD_MESSAGES);

const dashboardProductsDrilldownQuerySchema = Joi.object({
    ...basePeriodFields,
    channel_kind: Joi.string()
        .valid(...PRODUCT_DRILLDOWN_CHANNEL_KINDS)
        .default('CONSIGNMENT')
        .messages({
            'any.only': `Parameter channel_kind harus salah satu dari ${PRODUCT_DRILLDOWN_CHANNEL_KINDS.join(', ')}.`,
        }),
    branch_id: uuidQueryField('branch_id').optional(),
    period_id: uuidQueryField('period_id').optional(),
    channel_name: safeTextQueryField('channel_name', 120).optional(),
    category_id: uuidQueryField('category_id').optional(),
    limit: Joi.number()
        .integer()
        .valid(...PRODUCT_DRILLDOWN_LIMITS)
        .default(10)
        .messages({
            'number.base': 'Parameter limit harus 5 atau 10.',
            'number.integer': 'Parameter limit harus 5 atau 10.',
            'any.only': 'Parameter limit harus 5 atau 10.',
        }),
})
    .custom(validatePeriodParams)
    .unknown(false)
    .messages(BASE_PERIOD_MESSAGES);

const dashboardPriceHistoryQuerySchema = Joi.object({
    ...basePeriodFields,
})
    .custom(validatePeriodParams)
    .unknown(false)
    .messages(BASE_PERIOD_MESSAGES);

const dashboardFeedbackDrilldownQuerySchema = Joi.object({
    ...basePeriodFields,
    view_mode: Joi.string()
        .valid(...FEEDBACK_VIEW_MODES)
        .default('event')
        .messages({
            'any.only': `Parameter view_mode harus salah satu dari ${FEEDBACK_VIEW_MODES.join(', ')}.`,
        }),
    rating_filter: Joi.string()
        .valid(...FEEDBACK_RATING_FILTERS)
        .default('all')
        .messages({
            'any.only': `Parameter rating_filter harus salah satu dari ${FEEDBACK_RATING_FILTERS.join(', ')}.`,
        }),
    source_label: safeTextQueryField('source_label', 120).optional(),
    period_id: uuidQueryField('period_id').optional(),
    limit: Joi.number()
        .integer()
        .min(5)
        .max(10)
        .default(10)
        .messages({
            'number.base': 'Parameter limit wajib berupa angka bulat 5-10.',
            'number.integer': 'Parameter limit wajib berupa angka bulat 5-10.',
            'number.min': 'Parameter limit minimal 5.',
            'number.max': 'Parameter limit maksimal 10.',
        }),
})
    .custom(validatePeriodParams)
    .unknown(false)
    .messages(BASE_PERIOD_MESSAGES);

module.exports = {
    DASHBOARD_PERIODS,
    TREND_GRANULARITIES,
    FINANCE_DRILLDOWN_SECTIONS,
    FINANCE_CHANNEL_KINDS,
    EXPENSE_SCOPE_TYPES,
    PRODUCT_DRILLDOWN_CHANNEL_KINDS,
    PRODUCT_DRILLDOWN_LIMITS,
    FEEDBACK_VIEW_MODES,
    FEEDBACK_RATING_FILTERS,
    MIN_DASHBOARD_YEAR,
    MAX_DASHBOARD_YEAR,
    MAX_CUSTOM_RANGE_DAYS,
    dashboardOverviewQuerySchema,
    dashboardFinanceDrilldownQuerySchema,
    dashboardProductsDrilldownQuerySchema,
    dashboardPriceHistoryQuerySchema,
    dashboardFeedbackDrilldownQuerySchema,
};
