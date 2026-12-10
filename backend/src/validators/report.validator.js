const Joi = require('joi');
const { isValidDateString } = require('../utils/wibDate.util');
const { UUID_REGEX, DEFAULT_PAGE, MAX_LIMIT } = require('../utils/query.util');

const MAX_REPORT_DATE_RANGE_DAYS = 366;

const REPORT_CHANNEL_KINDS = Object.freeze(['EVENT', 'CONSIGNMENT', 'ONLINE', 'DIRECT']);
const REPORT_PAYMENT_METHODS = Object.freeze(['TUNAI', 'QRIS', 'TRANSFER']);
const PRODUCT_SALES_SORT_FIELDS = Object.freeze([
    'total_units_sold',
    'standalone_units_sold',
    'package_component_units_sold',
    'standalone_revenue',
    'product_name',
]);
const STOCK_UTILIZATION_SORT_FIELDS = Object.freeze([
    'stock_date',
    'allocated_stock',
    'received_stock',
    'sold_quantity',
    'remaining_stock',
    'sales_revenue',
    'product_name',
]);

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

const pageQueryField = () =>
    Joi.number().integer().min(1).max(10000).default(DEFAULT_PAGE).messages({
        'number.base': 'Parameter page wajib berupa angka bulat 1-10000.',
        'number.integer': 'Parameter page wajib berupa angka bulat 1-10000.',
        'number.min': 'Parameter page minimal 1.',
        'number.max': 'Parameter page maksimal 10000.',
    });

const limitQueryField = (defaultLimit = 50) =>
    Joi.number().integer().min(1).max(MAX_LIMIT).default(defaultLimit).messages({
        'number.base': `Parameter limit wajib berupa angka bulat 1-${MAX_LIMIT}.`,
        'number.integer': `Parameter limit wajib berupa angka bulat 1-${MAX_LIMIT}.`,
        'number.min': 'Parameter limit minimal 1.',
        'number.max': `Parameter limit maksimal ${MAX_LIMIT}.`,
    });

const baseScopeFields = {
    from_date: wibDateQueryField('from_date').optional(),
    to_date: wibDateQueryField('to_date').optional(),
    channel_id: uuidQueryField('channel_id').optional(),
    channel_kind: Joi.string()
        .valid(...REPORT_CHANNEL_KINDS)
        .optional()
        .messages({
            'any.only': `Parameter channel_kind harus salah satu dari ${REPORT_CHANNEL_KINDS.join(', ')}.`,
        }),
    partner_id: uuidQueryField('partner_id').optional(),
    branch_id: uuidQueryField('branch_id').optional(),
    event_id: uuidQueryField('event_id').optional(),
    period_id: uuidQueryField('period_id').optional(),
};

const SCOPE_MESSAGES = {
    'dateRange.invalid': 'Tanggal from_date tidak boleh melebihi to_date.',
    'dateRange.tooWide': `Rentang tanggal laporan maksimal ${MAX_REPORT_DATE_RANGE_DAYS} hari.`,
    'scope.conflictConsignmentEvent':
        'Filter konsinyasi (partner_id/branch_id) tidak dapat digabung dengan filter event (event_id/period_id).',
    'scope.conflictConsignmentChannel':
        'Filter konsinyasi (partner_id/branch_id) hanya dapat digunakan dengan channel_kind CONSIGNMENT.',
    'scope.conflictEventChannel':
        'Filter event (event_id/period_id) hanya dapat digunakan dengan channel_kind EVENT.',
    'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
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
        if (getInclusiveDateRangeDays(value.from_date, value.to_date) > MAX_REPORT_DATE_RANGE_DAYS) {
            return helpers.error('dateRange.tooWide');
        }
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

const paymentMethodField = Joi.string()
    .valid(...REPORT_PAYMENT_METHODS)
    .optional()
    .messages({
        'any.only': `Parameter payment_method harus salah satu dari ${REPORT_PAYMENT_METHODS.join(', ')}.`,
    });

const financialSummaryQuerySchema = Joi.object({
    ...baseScopeFields,
})
    .custom(validateScopeFilters)
    .unknown(false)
    .messages(SCOPE_MESSAGES);

const salesBreakdownQuerySchema = Joi.object({
    ...baseScopeFields,
    payment_method: paymentMethodField,
})
    .custom(validateScopeFilters)
    .unknown(false)
    .messages(SCOPE_MESSAGES);

const productSalesQuerySchema = Joi.object({
    ...baseScopeFields,
    payment_method: paymentMethodField,
    product_id: uuidQueryField('product_id').optional(),
    category_id: uuidQueryField('category_id').optional(),
    snackbox_id: uuidQueryField('snackbox_id').optional(),
    page: pageQueryField(),
    limit: limitQueryField(50),
    sort_by: Joi.string()
        .valid(...PRODUCT_SALES_SORT_FIELDS)
        .default('total_units_sold')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${PRODUCT_SALES_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: Joi.string().trim().lowercase().valid('asc', 'desc').default('desc').messages({
        'any.only': 'Parameter sort_order harus asc atau desc.',
    }),
})
    .custom(validateScopeFilters)
    .unknown(false)
    .messages(SCOPE_MESSAGES);

const eventStockUtilizationQuerySchema = Joi.object({
    from_date: wibDateQueryField('from_date').optional(),
    to_date: wibDateQueryField('to_date').optional(),
    event_id: uuidQueryField('event_id').optional(),
    period_id: uuidQueryField('period_id').optional(),
    product_id: uuidQueryField('product_id').optional(),
    category_id: uuidQueryField('category_id').optional(),
    page: pageQueryField(),
    limit: limitQueryField(50),
    sort_by: Joi.string()
        .valid(...STOCK_UTILIZATION_SORT_FIELDS)
        .default('stock_date')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${STOCK_UTILIZATION_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: Joi.string().trim().lowercase().valid('asc', 'desc').default('desc').messages({
        'any.only': 'Parameter sort_order harus asc atau desc.',
    }),
})
    .custom((value, helpers) => {
        if (value.from_date && value.to_date) {
            if (value.from_date > value.to_date) {
                return helpers.error('dateRange.invalid');
            }
            if (getInclusiveDateRangeDays(value.from_date, value.to_date) > MAX_REPORT_DATE_RANGE_DAYS) {
                return helpers.error('dateRange.tooWide');
            }
        }
        return value;
    })
    .unknown(false)
    .messages({
        'dateRange.invalid': 'Tanggal from_date tidak boleh melebihi to_date.',
        'dateRange.tooWide': `Rentang tanggal laporan maksimal ${MAX_REPORT_DATE_RANGE_DAYS} hari.`,
        'object.unknown': 'Parameter query "{#label}" tidak diizinkan.',
    });

module.exports = {
    MAX_REPORT_DATE_RANGE_DAYS,
    REPORT_CHANNEL_KINDS,
    REPORT_PAYMENT_METHODS,
    PRODUCT_SALES_SORT_FIELDS,
    STOCK_UTILIZATION_SORT_FIELDS,
    financialSummaryQuerySchema,
    salesBreakdownQuerySchema,
    productSalesQuerySchema,
    eventStockUtilizationQuerySchema,
};
