const Joi = require('joi');
const { UUID_REGEX, DEFAULT_PAGE, DEFAULT_LIMIT, MAX_LIMIT } = require('../utils/query.util');
const {
    moneyToCents,
    centsToMoney,
    MAX_TOTAL_MONEY_INTEGER_DIGITS,
} = require('../utils/money.util');
const { isValidDateString } = require('../utils/wibDate.util');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;

const INCOME_CLASSES = Object.freeze(['OTHER_REVENUE', 'CAPITAL']);
const EXPENSE_REPORT_TREATMENTS = Object.freeze([
    'OPERATING_EXPENSE',
    'COGS_PURCHASE',
    'OWNER_DRAW_OR_PETTY_CASH',
]);
const EXPENSE_REPORT_TREATMENT_FILTERS = Object.freeze([
    ...EXPENSE_REPORT_TREATMENTS,
    'UNCLASSIFIED',
]);
const EXPENSE_SCOPES = Object.freeze(['GENERAL', 'EVENT', 'CONSIGNMENT']);
const PAYMENT_METHODS = Object.freeze(['TUNAI', 'QRIS', 'TRANSFER']);
const FINANCIAL_STATUSES = Object.freeze(['POSTED', 'VOID']);

const INCOME_CATEGORY_SORT_FIELDS = Object.freeze([
    'name',
    'income_class',
    'created_at',
    'updated_at',
]);
const EXPENSE_CATEGORY_SORT_FIELDS = Object.freeze([
    'name',
    'report_treatment',
    'created_at',
    'updated_at',
]);
const FINANCE_TX_SORT_FIELDS = Object.freeze([
    'transaction_date',
    'amount',
    'created_at',
    'updated_at',
]);

const hasOwn = (obj, key) =>
    Boolean(obj) && Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined;

const uuidField = (label) =>
    Joi.string()
        .pattern(UUID_REGEX)
        .lowercase()
        .messages({
            'string.base': `${label} wajib berupa UUID.`,
            'string.pattern.base': `Format ${label} harus berupa UUID yang valid.`,
            'any.required': `${label} wajib diisi.`,
        });

const nullableUuidField = (label) =>
    Joi.any()
        .custom((value, helpers) => {
            if (value === null) return null;
            if (typeof value !== 'string' || !UUID_REGEX.test(value)) {
                return helpers.error('uuid.invalid');
            }
            return value.toLowerCase();
        })
        .messages({
            'uuid.invalid': `Format ${label} harus berupa UUID yang valid atau null.`,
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

const nullableTextField = (label, maxLen = 1000) =>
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

const nullableReportTreatmentField = Joi.any()
    .custom((value, helpers) => {
        if (value === null) return null;
        if (typeof value !== 'string' || !EXPENSE_REPORT_TREATMENTS.includes(value)) {
            return helpers.error('reportTreatment.invalid');
        }
        return value;
    })
    .messages({
        'reportTreatment.invalid': `report_treatment harus salah satu dari ${EXPENSE_REPORT_TREATMENTS.join(', ')}, atau null.`,
    });

const positiveAmountField = (label = 'Nominal (amount)') =>
    Joi.any().custom((value, helpers) => {
        try {
            const cents = moneyToCents(value, label, {
                maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
            });
            if (cents <= 0n) {
                return helpers.message(`${label} harus lebih besar dari 0.`);
            }
            return centsToMoney(cents);
        } catch (err) {
            return helpers.message(err.message);
        }
    });

const wibDateField = (label) =>
    Joi.string()
        .trim()
        .custom((value, helpers) => {
            if (!isValidDateString(value)) {
                return helpers.error('date.wib');
            }
            return value;
        })
        .messages({
            'string.base': `Format ${label} harus YYYY-MM-DD yang valid.`,
            'string.empty': `Format ${label} harus YYYY-MM-DD yang valid.`,
            'date.wib': `Format ${label} harus YYYY-MM-DD yang valid.`,
            'any.required': `${label} wajib diisi.`,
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

const requiredReasonField = (label, maxLen = 500) =>
    Joi.string()
        .trim()
        .min(1)
        .max(maxLen)
        .pattern(NO_NUL_BYTE_REGEX)
        .required()
        .messages({
            'string.base': `${label} wajib berupa teks.`,
            'string.empty': `${label} wajib diisi dan tidak boleh kosong.`,
            'string.min': `${label} wajib diisi dan tidak boleh kosong.`,
            'string.max': `${label} maksimal ${maxLen} karakter.`,
            'string.pattern.base': `${label} mengandung karakter yang tidak diizinkan.`,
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

const sortOrderQueryField = (defaultOrder = 'asc') =>
    Joi.string()
        .trim()
        .lowercase()
        .valid('asc', 'desc')
        .default(defaultOrder)
        .messages({
            'any.only': 'Parameter sort_order harus bernilai "asc" atau "desc".',
        });

const incomeClassField = Joi.string()
    .valid(...INCOME_CLASSES)
    .messages({
        'string.base': 'Klasifikasi pemasukan (income_class) wajib berupa teks.',
        'any.only': `Klasifikasi pemasukan (income_class) harus salah satu dari ${INCOME_CLASSES.join(', ')}.`,
        'any.required': 'Klasifikasi pemasukan (income_class) wajib diisi.',
    });

const paymentMethodField = Joi.string()
    .valid(...PAYMENT_METHODS)
    .messages({
        'string.base': 'Metode pembayaran wajib berupa teks.',
        'any.only': `Metode pembayaran harus salah satu dari ${PAYMENT_METHODS.join(', ')}.`,
        'any.required': 'Metode pembayaran wajib diisi.',
    });

const emptyQuerySchema = Joi.object({}).unknown(false);

const createIncomeCategorySchema = Joi.object({
    name: nameField('Nama kategori pemasukan', 150).required(),
    income_class: incomeClassField.required(),
    is_active: strictBoolField('Status is_active').optional().default(true),
})
    .unknown(false)
    .required();

const updateIncomeCategorySchema = Joi.object({
    version: versionField,
    name: nameField('Nama kategori pemasukan', 150).optional(),
    income_class: incomeClassField.optional(),
    is_active: strictBoolField('Status is_active').optional(),
})
    .unknown(false)
    .required()
    .custom((value, helpers) => {
        if (!value || typeof value !== 'object') return value;
        const mutableFields = ['name', 'income_class', 'is_active'];
        if (!mutableFields.some((f) => hasOwn(value, f))) {
            return helpers.message(
                'Minimal satu field (name, income_class, atau is_active) wajib diisi.'
            );
        }
        return value;
    });

const listIncomeCategoriesQuerySchema = Joi.object({
    ...paginationQueryFields,
    is_active: boolQueryField('is_active').optional(),
    income_class: incomeClassField.optional(),
    search: searchQueryField,
    sort_by: Joi.string()
        .valid(...INCOME_CATEGORY_SORT_FIELDS)
        .default('name')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${INCOME_CATEGORY_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: sortOrderQueryField('asc'),
}).unknown(false);

const createExpenseCategorySchema = Joi.object({
    name: nameField('Nama kategori pengeluaran', 150).required(),
    report_treatment: nullableReportTreatmentField.optional().default(null),
    is_active: strictBoolField('Status is_active').optional().default(true),
})
    .unknown(false)
    .required();

const updateExpenseCategorySchema = Joi.object({
    version: versionField,
    name: nameField('Nama kategori pengeluaran', 150).optional(),
    report_treatment: nullableReportTreatmentField.optional(),
    is_active: strictBoolField('Status is_active').optional(),
})
    .unknown(false)
    .required()
    .custom((value, helpers) => {
        if (!value || typeof value !== 'object') return value;
        const mutableFields = ['name', 'report_treatment', 'is_active'];
        if (!mutableFields.some((f) => hasOwn(value, f))) {
            return helpers.message(
                'Minimal satu field (name, report_treatment, atau is_active) wajib diisi.'
            );
        }
        return value;
    });

const listExpenseCategoriesQuerySchema = Joi.object({
    ...paginationQueryFields,
    is_active: boolQueryField('is_active').optional(),
    report_treatment: Joi.string()
        .valid(...EXPENSE_REPORT_TREATMENT_FILTERS)
        .optional()
        .messages({
            'any.only': `Parameter report_treatment harus salah satu dari ${EXPENSE_REPORT_TREATMENT_FILTERS.join(', ')}.`,
        }),
    search: searchQueryField,
    sort_by: Joi.string()
        .valid(...EXPENSE_CATEGORY_SORT_FIELDS)
        .default('name')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${EXPENSE_CATEGORY_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: sortOrderQueryField('asc'),
}).unknown(false);

const createIncomeSchema = Joi.object({
    category_id: uuidField('ID kategori pemasukan (category_id)').required(),
    transaction_date: wibDateField('tanggal transaksi (transaction_date)').required(),
    amount: positiveAmountField('Nominal pemasukan (amount)').required(),
    payment_method: paymentMethodField.required(),
    description: nullableTextField('Keterangan pemasukan', 1000).optional().default(null),
})
    .unknown(false)
    .required();

const updateIncomeSchema = Joi.object({
    version: versionField,
    reason: requiredReasonField('Alasan koreksi (reason)', 500),
    category_id: uuidField('ID kategori pemasukan (category_id)').optional(),
    transaction_date: wibDateField('tanggal transaksi (transaction_date)').optional(),
    amount: positiveAmountField('Nominal pemasukan (amount)').optional(),
    payment_method: paymentMethodField.optional(),
    description: nullableTextField('Keterangan pemasukan', 1000).optional(),
})
    .unknown(false)
    .required()
    .custom((value, helpers) => {
        if (!value || typeof value !== 'object') return value;
        const mutableFields = [
            'category_id',
            'transaction_date',
            'amount',
            'payment_method',
            'description',
        ];
        if (!mutableFields.some((f) => hasOwn(value, f))) {
            return helpers.message(
                'Minimal satu field pemasukan yang ingin dikoreksi wajib diisi.'
            );
        }
        return value;
    });

const voidIncomeSchema = Joi.object({
    version: versionField,
    void_reason: requiredReasonField('Alasan VOID (void_reason)', 500),
})
    .unknown(false)
    .required();

const listIncomesQuerySchema = Joi.object({
    ...paginationQueryFields,
    category_id: uuidField('Parameter category_id').optional(),
    income_class: incomeClassField.optional(),
    payment_method: paymentMethodField.optional(),
    status: Joi.string()
        .valid(...FINANCIAL_STATUSES)
        .optional()
        .messages({
            'any.only': `Parameter status harus salah satu dari ${FINANCIAL_STATUSES.join(', ')}.`,
        }),
    from_date: wibDateField('from_date').optional(),
    to_date: wibDateField('to_date').optional(),
    search: searchQueryField,
    sort_by: Joi.string()
        .valid(...FINANCE_TX_SORT_FIELDS)
        .default('transaction_date')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${FINANCE_TX_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: sortOrderQueryField('desc'),
})
    .unknown(false)
    .custom((value, helpers) => {
        if (
            value &&
            typeof value.from_date === 'string' &&
            typeof value.to_date === 'string' &&
            value.from_date > value.to_date
        ) {
            return helpers.message('Tanggal from_date tidak boleh melebihi to_date.');
        }
        return value;
    });

const createExpenseSchema = Joi.object({
    category_id: uuidField('ID kategori pengeluaran (category_id)').required(),
    transaction_date: wibDateField('tanggal transaksi (transaction_date)').required(),
    amount: positiveAmountField('Nominal pengeluaran (amount)').required(),
    payment_method: paymentMethodField.required(),
    description: nullableTextField('Keterangan pengeluaran', 1000).optional().default(null),
    period_id: nullableUuidField('ID periode event (period_id)').optional().default(null),
    branch_id: nullableUuidField('ID cabang konsinyasi (branch_id)').optional().default(null),
})
    .unknown(false)
    .required()
    .custom((value, helpers) => {
        if (!value || typeof value !== 'object') return value;
        if (
            typeof value.period_id === 'string' &&
            typeof value.branch_id === 'string'
        ) {
            return helpers.message(
                'Pengeluaran hanya dapat dikaitkan ke satu periode event atau satu cabang konsinyasi, tidak keduanya.'
            );
        }
        return value;
    });

const updateExpenseSchema = Joi.object({
    version: versionField,
    reason: requiredReasonField('Alasan koreksi (reason)', 500),
    category_id: uuidField('ID kategori pengeluaran (category_id)').optional(),
    transaction_date: wibDateField('tanggal transaksi (transaction_date)').optional(),
    amount: positiveAmountField('Nominal pengeluaran (amount)').optional(),
    payment_method: paymentMethodField.optional(),
    description: nullableTextField('Keterangan pengeluaran', 1000).optional(),
    period_id: nullableUuidField('ID periode event (period_id)').optional(),
    branch_id: nullableUuidField('ID cabang konsinyasi (branch_id)').optional(),
})
    .unknown(false)
    .required()
    .custom((value, helpers) => {
        if (!value || typeof value !== 'object') return value;
        const mutableFields = [
            'category_id',
            'transaction_date',
            'amount',
            'payment_method',
            'description',
            'period_id',
            'branch_id',
        ];
        if (!mutableFields.some((f) => hasOwn(value, f))) {
            return helpers.message(
                'Minimal satu field pengeluaran yang ingin dikoreksi wajib diisi.'
            );
        }
        if (
            typeof value.period_id === 'string' &&
            typeof value.branch_id === 'string'
        ) {
            return helpers.message(
                'Pengeluaran hanya dapat dikaitkan ke satu periode event atau satu cabang konsinyasi, tidak keduanya.'
            );
        }
        return value;
    });

const voidExpenseSchema = Joi.object({
    version: versionField,
    void_reason: requiredReasonField('Alasan VOID (void_reason)', 500),
})
    .unknown(false)
    .required();

const listExpensesQuerySchema = Joi.object({
    ...paginationQueryFields,
    category_id: uuidField('Parameter category_id').optional(),
    report_treatment: Joi.string()
        .valid(...EXPENSE_REPORT_TREATMENT_FILTERS)
        .optional()
        .messages({
            'any.only': `Parameter report_treatment harus salah satu dari ${EXPENSE_REPORT_TREATMENT_FILTERS.join(', ')}.`,
        }),
    scope: Joi.string()
        .valid(...EXPENSE_SCOPES)
        .optional()
        .messages({
            'any.only': `Parameter scope harus salah satu dari ${EXPENSE_SCOPES.join(', ')}.`,
        }),
    period_id: uuidField('Parameter period_id').optional(),
    event_id: uuidField('Parameter event_id').optional(),
    branch_id: uuidField('Parameter branch_id').optional(),
    partner_id: uuidField('Parameter partner_id').optional(),
    payment_method: paymentMethodField.optional(),
    status: Joi.string()
        .valid(...FINANCIAL_STATUSES)
        .optional()
        .messages({
            'any.only': `Parameter status harus salah satu dari ${FINANCIAL_STATUSES.join(', ')}.`,
        }),
    from_date: wibDateField('from_date').optional(),
    to_date: wibDateField('to_date').optional(),
    search: searchQueryField,
    sort_by: Joi.string()
        .valid(...FINANCE_TX_SORT_FIELDS)
        .default('transaction_date')
        .messages({
            'any.only': `Parameter sort_by harus salah satu dari ${FINANCE_TX_SORT_FIELDS.join(', ')}.`,
        }),
    sort_order: sortOrderQueryField('desc'),
})
    .unknown(false)
    .custom((value, helpers) => {
        if (
            value &&
            typeof value.from_date === 'string' &&
            typeof value.to_date === 'string' &&
            value.from_date > value.to_date
        ) {
            return helpers.message('Tanggal from_date tidak boleh melebihi to_date.');
        }
        return value;
    });

module.exports = {
    INCOME_CLASSES,
    EXPENSE_REPORT_TREATMENTS,
    EXPENSE_REPORT_TREATMENT_FILTERS,
    EXPENSE_SCOPES,
    PAYMENT_METHODS,
    FINANCIAL_STATUSES,
    INCOME_CATEGORY_SORT_FIELDS,
    EXPENSE_CATEGORY_SORT_FIELDS,
    FINANCE_TX_SORT_FIELDS,
    emptyQuerySchema,
    createIncomeCategorySchema,
    updateIncomeCategorySchema,
    listIncomeCategoriesQuerySchema,
    createExpenseCategorySchema,
    updateExpenseCategorySchema,
    listExpenseCategoriesQuerySchema,
    createIncomeSchema,
    updateIncomeSchema,
    voidIncomeSchema,
    listIncomesQuerySchema,
    createExpenseSchema,
    updateExpenseSchema,
    voidExpenseSchema,
    listExpensesQuerySchema,
};
