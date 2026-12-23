const defaultDb = require('../config/db');
const AppError = require('../utils/appError');
const { createAuditService } = require('./audit.service');
const { createIdempotencyService } = require('./idempotency.service');
const { verifyActorInTx } = require('../utils/actorTx.util');
const {
    moneyToCents,
    centsToMoney,
    MAX_TOTAL_MONEY_INTEGER_DIGITS,
    MAX_AGGREGATE_MONEY_INTEGER_DIGITS,
} = require('../utils/money.util');
const { isValidDateString } = require('../utils/wibDate.util');
const {
    DEFAULT_PAGE,
    DEFAULT_LIMIT,
    MAX_LIMIT,
    normalizeUuid,
    isValidUuid,
    escapeLikePattern,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');
const {
    INCOME_CLASSES,
    EXPENSE_REPORT_TREATMENT_FILTERS,
    EXPENSE_SCOPES,
    PAYMENT_METHODS,
    FINANCIAL_STATUSES,
} = require('../validators/finance.validator');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;

const INCOME_SORT_MAP = Object.freeze({
    transaction_date: 'i.transaction_date',
    amount: 'i.amount',
    created_at: 'i.created_at',
    updated_at: 'i.updated_at',
});

const EXPENSE_SORT_MAP = Object.freeze({
    transaction_date: 'e.transaction_date',
    amount: 'e.amount',
    created_at: 'e.created_at',
    updated_at: 'e.updated_at',
});

const hasOwn = (obj, key) =>
    Boolean(obj) && Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined;

function validatePositiveAmount(value, fieldLabel = 'Nominal') {
    const cents = moneyToCents(value, fieldLabel, {
        maxIntegerDigits: MAX_TOTAL_MONEY_INTEGER_DIGITS,
    });
    if (cents <= 0n) {
        throw new AppError(`${fieldLabel} harus lebih besar dari 0.`, 400);
    }
    return {
        cents,
        formatted: centsToMoney(cents),
    };
}

function normalizeWibDate(value, fieldLabel = 'tanggal transaksi (transaction_date)') {
    if (typeof value !== 'string' || !isValidDateString(value.trim())) {
        throw new AppError(`Format ${fieldLabel} harus YYYY-MM-DD yang valid.`, 400);
    }
    return value.trim();
}

function normalizeNullableText(value, fieldLabel, maxLen = 1000) {
    if (value === undefined || value === null) {
        return null;
    }
    if (typeof value !== 'string') {
        throw new AppError(`${fieldLabel} wajib berupa teks atau null.`, 400);
    }
    const trimmed = value.trim();
    if (!trimmed) {
        return null;
    }
    if (trimmed.length > maxLen) {
        throw new AppError(`${fieldLabel} maksimal ${maxLen} karakter.`, 400);
    }
    if (!NO_NUL_BYTE_REGEX.test(trimmed)) {
        throw new AppError(`${fieldLabel} mengandung karakter yang tidak diizinkan.`, 400);
    }
    return trimmed;
}

function normalizeRequiredReason(value, fieldLabel, maxLen = 500) {
    if (typeof value !== 'string') {
        throw new AppError(`${fieldLabel} wajib berupa teks.`, 400);
    }
    const trimmed = value.trim();
    if (!trimmed) {
        throw new AppError(`${fieldLabel} wajib diisi dan tidak boleh kosong.`, 400);
    }
    if (trimmed.length > maxLen) {
        throw new AppError(`${fieldLabel} maksimal ${maxLen} karakter.`, 400);
    }
    if (!NO_NUL_BYTE_REGEX.test(trimmed)) {
        throw new AppError(`${fieldLabel} mengandung karakter yang tidak diizinkan.`, 400);
    }
    return trimmed;
}

function validateVersion(version) {
    if (
        typeof version !== 'number' ||
        !Number.isInteger(version) ||
        version < 1 ||
        !Number.isSafeInteger(version)
    ) {
        throw new AppError('Version wajib berupa angka bulat >= 1.', 400);
    }
    return version;
}

function validatePaymentMethod(value) {
    if (!PAYMENT_METHODS.includes(value)) {
        throw new AppError(
            `Metode pembayaran harus salah satu dari ${PAYMENT_METHODS.join(', ')}.`,
            400
        );
    }
    return value;
}

function normalizeOptionalUuid(value, label) {
    if (value === undefined || value === null) {
        return null;
    }
    if (!isValidUuid(value)) {
        throw new AppError(`Format ${label} harus berupa UUID yang valid atau null.`, 400);
    }
    return normalizeUuid(value);
}

function parseAggregateMoney(rawValue, label = 'Total ringkasan') {
    const cents = moneyToCents(String(rawValue ?? '0.00'), label, {
        maxIntegerDigits: MAX_AGGREGATE_MONEY_INTEGER_DIGITS,
    });
    return centsToMoney(cents);
}

function mapPgFinanceError(error) {
    if (!error) return error;

    if (error.code === '23503') {
        return new AppError('Referensi data terkait tidak ditemukan.', 404);
    }

    if (error.code === '23514' || error.code === '22P02' || error.code === '22003') {
        return new AppError('Data keuangan tidak memenuhi aturan validasi.', 400);
    }

    return error;
}

function formatIncome(row) {
    const voidedAt =
        row.voided_at_iso !== undefined
            ? row.voided_at_iso
            : row.voided_at instanceof Date
              ? row.voided_at.toISOString()
              : row.voided_at ?? null;

    return {
        id: row.id,
        category_id: row.category_id,
        category_name: row.category_name,
        income_class: row.income_class,
        category_is_active: row.category_is_active,
        transaction_date: row.transaction_date,
        amount: String(row.amount),
        payment_method: row.payment_method,
        description: row.description ?? null,
        status: row.status,
        version: Number(row.version),
        created_by: row.created_by,
        created_by_username: row.created_by_username ?? null,
        voided_by: row.voided_by ?? null,
        voided_by_username: row.voided_by_username ?? null,
        voided_at: voidedAt,
        void_reason: row.void_reason ?? null,
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function formatExpense(row) {
    const voidedAt =
        row.voided_at_iso !== undefined
            ? row.voided_at_iso
            : row.voided_at instanceof Date
              ? row.voided_at.toISOString()
              : row.voided_at ?? null;

    const scope = row.period_id ? 'EVENT' : row.branch_id ? 'CONSIGNMENT' : 'GENERAL';

    return {
        id: row.id,
        category_id: row.category_id,
        category_name: row.category_name,
        category_report_treatment: row.category_report_treatment ?? null,
        category_is_active: row.category_is_active,
        scope,
        period_id: row.period_id ?? null,
        event_id: row.event_id ?? null,
        event_name: row.event_name ?? null,
        period_location: row.period_location ?? null,
        branch_id: row.branch_id ?? null,
        branch_name: row.branch_name ?? null,
        partner_id: row.partner_id ?? null,
        partner_name: row.partner_name ?? null,
        transaction_date: row.transaction_date,
        amount: String(row.amount),
        payment_method: row.payment_method,
        description: row.description ?? null,
        status: row.status,
        version: Number(row.version),
        created_by: row.created_by,
        created_by_username: row.created_by_username ?? null,
        voided_by: row.voided_by ?? null,
        voided_by_username: row.voided_by_username ?? null,
        voided_at: voidedAt,
        void_reason: row.void_reason ?? null,
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function buildIncomeAuditSnapshot(row) {
    const voidedAt =
        row.voided_at_iso !== undefined
            ? row.voided_at_iso
            : row.voided_at instanceof Date
              ? row.voided_at.toISOString()
              : row.voided_at ?? null;

    return {
        category_id: row.category_id,
        income_class: row.income_class,
        transaction_date: row.transaction_date,
        amount: String(row.amount),
        payment_method: row.payment_method,
        description: row.description ?? null,
        status: row.status,
        version: Number(row.version),
        voided_by: row.voided_by ?? null,
        voided_at: voidedAt,
        void_reason: row.void_reason ?? null,
    };
}

function buildExpenseAuditSnapshot(row) {
    const voidedAt =
        row.voided_at_iso !== undefined
            ? row.voided_at_iso
            : row.voided_at instanceof Date
              ? row.voided_at.toISOString()
              : row.voided_at ?? null;

    return {
        category_id: row.category_id,
        report_treatment: row.category_report_treatment ?? null,
        scope: row.period_id ? 'EVENT' : row.branch_id ? 'CONSIGNMENT' : 'GENERAL',
        period_id: row.period_id ?? null,
        branch_id: row.branch_id ?? null,
        transaction_date: row.transaction_date,
        amount: String(row.amount),
        payment_method: row.payment_method,
        description: row.description ?? null,
        status: row.status,
        version: Number(row.version),
        voided_by: row.voided_by ?? null,
        voided_at: voidedAt,
        void_reason: row.void_reason ?? null,
    };
}

const INCOME_SELECT_SQL = `
    SELECT i.id,
           i.category_id,
           ic.name AS category_name,
           ic.income_class,
           ic.is_active AS category_is_active,
           to_char(i.transaction_date, 'YYYY-MM-DD') AS transaction_date,
           i.amount,
           i.payment_method,
           i.description,
           i.status,
           i.version,
           i.created_by,
           cb.username AS created_by_username,
           i.voided_by,
           vb.username AS voided_by_username,
           to_char(i.voided_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS voided_at_iso,
           i.void_reason,
           i.created_at,
           i.updated_at
    FROM public.incomes i
    JOIN public.income_categories ic ON ic.id = i.category_id
    JOIN public.users cb ON cb.id = i.created_by
    LEFT JOIN public.users vb ON vb.id = i.voided_by
`;

const EXPENSE_SELECT_SQL = `
    SELECT e.id,
           e.category_id,
           ec.name AS category_name,
           ec.report_treatment AS category_report_treatment,
           ec.is_active AS category_is_active,
           e.period_id,
           ep.event_id,
           ev.name AS event_name,
           ep.location AS period_location,
           e.branch_id,
           b.name AS branch_name,
           p.id AS partner_id,
           p.name AS partner_name,
           to_char(e.transaction_date, 'YYYY-MM-DD') AS transaction_date,
           e.amount,
           e.payment_method,
           e.description,
           e.status,
           e.version,
           e.created_by,
           cb.username AS created_by_username,
           e.voided_by,
           vb.username AS voided_by_username,
           to_char(e.voided_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS voided_at_iso,
           e.void_reason,
           e.created_at,
           e.updated_at
    FROM public.expenses e
    JOIN public.expense_categories ec ON ec.id = e.category_id
    JOIN public.users cb ON cb.id = e.created_by
    LEFT JOIN public.users vb ON vb.id = e.voided_by
    LEFT JOIN public.event_periods ep ON ep.id = e.period_id
    LEFT JOIN public.events ev ON ev.id = ep.event_id
    LEFT JOIN public.consignment_branches b ON b.id = e.branch_id
    LEFT JOIN public.consignment_partners p ON p.id = b.partner_id
`;

function createFinanceService({
    db = defaultDb,
    auditService = createAuditService({ db }),
    idempotencyService = createIdempotencyService({ db }),
} = {}) {
    if (!idempotencyService || typeof idempotencyService.executeIdempotent !== 'function') {
        throw new Error('idempotencyService dengan executeIdempotent wajib disediakan.');
    }

    async function fetchIncomeRecord(queryable, incomeId) {
        const { rows } = await queryable.query(
            `${INCOME_SELECT_SQL}
             WHERE i.id = $1`,
            [normalizeUuid(incomeId)]
        );
        return rows[0] || null;
    }

    async function fetchExpenseRecord(queryable, expenseId) {
        const { rows } = await queryable.query(
            `${EXPENSE_SELECT_SQL}
             WHERE e.id = $1`,
            [normalizeUuid(expenseId)]
        );
        return rows[0] || null;
    }

    async function authorizeSuperadminForFinance({ txClient, actorId, actorSessionId }) {
        if (txClient) {
            return verifyActorInTx(txClient, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });
        }

        if (!isValidUuid(actorId) || !isValidUuid(actorSessionId)) {
            throw new AppError('Sesi tidak valid.', 401);
        }

        const { rows } = await db.query(
            `SELECT u.id, u.role, u.is_active, u.username, s.revoked_at,
                    (s.expires_at > clock_timestamp()) AS is_unexpired
             FROM public.users u
             JOIN public.user_sessions s ON s.user_id = u.id
             WHERE u.id = $1
               AND s.id = $2`,
            [normalizeUuid(actorId), normalizeUuid(actorSessionId)]
        );
        const row = rows[0];
        if (!row || !row.is_active || row.revoked_at !== null || !row.is_unexpired) {
            throw new AppError('Sesi tidak valid atau telah berakhir.', 401);
        }
        if (row.role !== 'SUPERADMIN') {
            throw new AppError('Anda tidak memiliki izin untuk mengakses resource ini.', 403);
        }

        return {
            id: row.id,
            role: row.role,
            username: row.username,
        };
    }

    async function assertNotFutureTransactionDateInTx(client, transactionDate) {
        const { rows: [dateCheck] } = await client.query(
            `SELECT to_char((statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS today_wib_date`
        );
        if (!dateCheck || transactionDate > dateCheck.today_wib_date) {
            throw new AppError(
                'Tanggal transaksi (transaction_date) tidak boleh melebihi hari ini (WIB).',
                400
            );
        }
    }

    async function createIncome({ actorId, actorSessionId, idempotencyKey, data }) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pemasukan wajib diisi.', 400);
        }
        if (!isValidUuid(data.category_id)) {
            throw new AppError('Format ID kategori pemasukan (category_id) harus berupa UUID yang valid.', 400);
        }

        const normalizedCategoryId = normalizeUuid(data.category_id);
        const transactionDate = normalizeWibDate(data.transaction_date);
        const { formatted: normalizedAmount } = validatePositiveAmount(
            data.amount,
            'Nominal pemasukan (amount)'
        );
        const paymentMethod = validatePaymentMethod(data.payment_method);
        const description = normalizeNullableText(data.description, 'Keterangan pemasukan', 1000);

        const canonicalPayload = {
            category_id: normalizedCategoryId,
            transaction_date: transactionDate,
            amount: normalizedAmount,
            payment_method: paymentMethod,
            description,
        };

        let verifiedActor = null;

        try {
            return await idempotencyService.executeIdempotent({
                actorScope: `user:${normalizeUuid(actorId)}`,
                action: 'INCOME_CREATE',
                key: idempotencyKey,
                payload: canonicalPayload,
                authorize: async (txClient) => {
                    verifiedActor = await authorizeSuperadminForFinance({
                        txClient,
                        actorId,
                        actorSessionId,
                    });
                },
                execute: async (client) => {
                    try {
                        const actor =
                            verifiedActor ||
                            (await verifyActorInTx(client, {
                                actorId,
                                actorSessionId,
                                allowedRoles: ['SUPERADMIN'],
                            }));

                        const { rows: catRows } = await client.query(
                            `SELECT id, name, income_class, is_active
                             FROM public.income_categories
                             WHERE id = $1
                             FOR SHARE`,
                            [normalizedCategoryId]
                        );
                        const category = catRows[0];
                        if (!category) {
                            throw new AppError('Kategori pemasukan tidak ditemukan.', 404);
                        }
                        if (!category.is_active) {
                            throw new AppError('Kategori pemasukan tidak aktif.', 400);
                        }

                        await assertNotFutureTransactionDateInTx(client, transactionDate);

                        const { rows: [inserted] } = await client.query(
                            `INSERT INTO public.incomes (
                                category_id, transaction_date, amount, payment_method, description, status, created_by
                             )
                             VALUES ($1, $2::date, $3::numeric(18,2), $4, $5, 'POSTED', $6)
                             RETURNING id, version`,
                            [
                                normalizedCategoryId,
                                transactionDate,
                                normalizedAmount,
                                paymentMethod,
                                description,
                                actor.id,
                            ]
                        );

                        const fullRow = await fetchIncomeRecord(client, inserted.id);
                        if (!fullRow) {
                            throw new AppError('Gagal memuat data pemasukan yang baru disimpan.', 500);
                        }

                        await auditService.recordAuditLog(client, {
                            actorId: actor.id,
                            action: 'INCOME_CREATED',
                            entityType: 'INCOME',
                            entityId: inserted.id,
                            beforeData: null,
                            afterData: buildIncomeAuditSnapshot(fullRow),
                        });

                        return {
                            statusCode: 201,
                            data: { income: formatIncome(fullRow) },
                            resourceType: 'INCOME',
                            resourceId: inserted.id,
                            resourceVersion: Number(inserted.version),
                        };
                    } catch (error) {
                        throw mapPgFinanceError(error);
                    }
                },
                loadReplayResponse: async ({ resourceId }) => {
                    if (!verifiedActor) {
                        throw new AppError('Autentikasi diperlukan.', 401);
                    }
                    const fullRow = await fetchIncomeRecord(db, resourceId);
                    if (!fullRow) {
                        throw new AppError('Data pemasukan tidak ditemukan.', 404);
                    }
                    return { income: formatIncome(fullRow) };
                },
            });
        } catch (error) {
            throw mapPgFinanceError(error);
        }
    }

    async function listIncomes({
        page = DEFAULT_PAGE,
        limit = DEFAULT_LIMIT,
        categoryId,
        incomeClass,
        paymentMethod,
        status,
        fromDate,
        toDate,
        search,
        sortBy = 'transaction_date',
        sortOrder = 'DESC',
    } = {}) {
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa angka bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
            throw new AppError(`Parameter limit wajib berupa angka bulat 1-${MAX_LIMIT}.`, 400);
        }
        if (categoryId !== undefined && !isValidUuid(categoryId)) {
            throw new AppError('Parameter category_id wajib berupa UUID yang valid.', 400);
        }
        if (incomeClass !== undefined && !INCOME_CLASSES.includes(incomeClass)) {
            throw new AppError(
                `Parameter income_class harus salah satu dari ${INCOME_CLASSES.join(', ')}.`,
                400
            );
        }
        if (paymentMethod !== undefined && !PAYMENT_METHODS.includes(paymentMethod)) {
            throw new AppError(
                `Parameter payment_method harus salah satu dari ${PAYMENT_METHODS.join(', ')}.`,
                400
            );
        }
        if (status !== undefined && !FINANCIAL_STATUSES.includes(status)) {
            throw new AppError(
                `Parameter status harus salah satu dari ${FINANCIAL_STATUSES.join(', ')}.`,
                400
            );
        }
        const normalizedFromDate =
            fromDate !== undefined ? normalizeWibDate(fromDate, 'from_date') : undefined;
        const normalizedToDate =
            toDate !== undefined ? normalizeWibDate(toDate, 'to_date') : undefined;
        if (
            normalizedFromDate !== undefined &&
            normalizedToDate !== undefined &&
            normalizedFromDate > normalizedToDate
        ) {
            throw new AppError('Tanggal from_date tidak boleh melebihi to_date.', 400);
        }

        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: INCOME_SORT_MAP,
            defaultSortBy: 'transaction_date',
            defaultSortOrder: 'DESC',
            tieBreakerSql: 'i.created_at DESC, i.id DESC',
        });

        const conditions = [];
        const params = [];

        if (categoryId !== undefined) {
            params.push(normalizeUuid(categoryId));
            conditions.push(`i.category_id = $${params.length}`);
        }
        if (incomeClass !== undefined) {
            params.push(incomeClass);
            conditions.push(`ic.income_class = $${params.length}`);
        }
        if (paymentMethod !== undefined) {
            params.push(paymentMethod);
            conditions.push(`i.payment_method = $${params.length}`);
        }
        if (status !== undefined) {
            params.push(status);
            conditions.push(`i.status = $${params.length}`);
        }
        if (normalizedFromDate !== undefined) {
            params.push(normalizedFromDate);
            conditions.push(`i.transaction_date >= $${params.length}::date`);
        }
        if (normalizedToDate !== undefined) {
            params.push(normalizedToDate);
            conditions.push(`i.transaction_date <= $${params.length}::date`);
        }
        if (typeof search === 'string' && search.trim()) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            conditions.push(`(i.description ILIKE $${params.length} ESCAPE '\\' OR ic.name ILIKE $${params.length} ESCAPE '\\')`);
        }

        const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const { rows: [summaryRow] } = await db.query(
            `SELECT
                COUNT(*)::int AS total_transactions,
                COUNT(*) FILTER (WHERE i.status = 'POSTED')::int AS posted_transactions,
                COUNT(*) FILTER (WHERE i.status = 'VOID')::int AS void_transactions,
                COALESCE(SUM(i.amount) FILTER (WHERE i.status = 'POSTED' AND ic.income_class = 'OTHER_REVENUE'), 0)::numeric(26, 2) AS total_other_revenue,
                COALESCE(SUM(i.amount) FILTER (WHERE i.status = 'POSTED' AND ic.income_class = 'CAPITAL'), 0)::numeric(26, 2) AS total_capital,
                COALESCE(SUM(i.amount) FILTER (WHERE i.status = 'POSTED'), 0)::numeric(26, 2) AS total_posted_amount
             FROM public.incomes i
             JOIN public.income_categories ic ON ic.id = i.category_id
             ${whereSql}`,
            params
        );

        const total = summaryRow ? Number(summaryRow.total_transactions) : 0;
        const totalOtherRevenue = parseAggregateMoney(
            summaryRow?.total_other_revenue,
            'Total pendapatan lainnya'
        );
        const totalCapital = parseAggregateMoney(
            summaryRow?.total_capital,
            'Total tambahan modal'
        );
        const totalPostedAmount = parseAggregateMoney(
            summaryRow?.total_posted_amount,
            'Total pemasukan non-penjualan'
        );

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];
        const { rows } = await db.query(
            `${INCOME_SELECT_SQL}
             ${whereSql}
             ORDER BY ${orderClause}
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            dataParams
        );

        return {
            incomes: rows.map(formatIncome),
            summary: {
                total_transactions: total,
                posted_transactions: summaryRow ? Number(summaryRow.posted_transactions) : 0,
                void_transactions: summaryRow ? Number(summaryRow.void_transactions) : 0,
                total_other_revenue: totalOtherRevenue,
                total_capital: totalCapital,
                total_posted_amount: totalPostedAmount,
            },
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getIncomeById(incomeId) {
        if (!isValidUuid(incomeId)) {
            throw new AppError('Format ID pemasukan harus berupa UUID yang valid.', 400);
        }

        const row = await fetchIncomeRecord(db, incomeId);
        if (!row) {
            throw new AppError('Data pemasukan tidak ditemukan.', 404);
        }

        return formatIncome(row);
    }

    async function updateIncome({ actorId, actorSessionId, incomeId, data }) {
        if (!isValidUuid(incomeId)) {
            throw new AppError('Format ID pemasukan harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data koreksi pemasukan wajib diisi.', 400);
        }

        const expectedVersion = validateVersion(data.version);
        const reason = normalizeRequiredReason(data.reason, 'Alasan koreksi (reason)');

        const hasCategoryId = hasOwn(data, 'category_id');
        const hasTransactionDate = hasOwn(data, 'transaction_date');
        const hasAmount = hasOwn(data, 'amount');
        const hasPaymentMethod = hasOwn(data, 'payment_method');
        const hasDescription = hasOwn(data, 'description');

        if (!hasCategoryId && !hasTransactionDate && !hasAmount && !hasPaymentMethod && !hasDescription) {
            throw new AppError('Minimal satu field pemasukan yang ingin dikoreksi wajib diisi.', 400);
        }

        let requestedCategoryId;
        if (hasCategoryId) {
            if (!isValidUuid(data.category_id)) {
                throw new AppError('Format ID kategori pemasukan (category_id) harus berupa UUID yang valid.', 400);
            }
            requestedCategoryId = normalizeUuid(data.category_id);
        }

        const requestedTransactionDate = hasTransactionDate
            ? normalizeWibDate(data.transaction_date)
            : undefined;
        const requestedAmount = hasAmount
            ? validatePositiveAmount(data.amount, 'Nominal pemasukan (amount)')
            : undefined;
        const requestedPaymentMethod = hasPaymentMethod
            ? validatePaymentMethod(data.payment_method)
            : undefined;
        const requestedDescription = hasDescription
            ? normalizeNullableText(data.description, 'Keterangan pemasukan', 1000)
            : undefined;

        const normalizedIncomeId = normalizeUuid(incomeId);
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows: preRows } = await client.query(
                `SELECT id, category_id, status, version
                 FROM public.incomes
                 WHERE id = $1`,
                [normalizedIncomeId]
            );
            const pre = preRows[0];
            if (!pre) {
                throw new AppError('Data pemasukan tidak ditemukan.', 404);
            }
            if (pre.status === 'VOID') {
                throw new AppError('Pemasukan yang sudah berstatus VOID tidak dapat dikoreksi.', 409);
            }

            const categoryIdsToLock = Array.from(
                new Set([pre.category_id, requestedCategoryId].filter(Boolean))
            ).sort();

            const categoryMap = new Map();
            if (categoryIdsToLock.length > 0) {
                const { rows: lockedCategories } = await client.query(
                    `SELECT id, name, income_class, is_active
                     FROM public.income_categories
                     WHERE id = ANY($1::uuid[])
                     ORDER BY id ASC
                     FOR SHARE`,
                    [categoryIdsToLock]
                );
                for (const row of lockedCategories) {
                    categoryMap.set(row.id, row);
                }
            }

            const { rows: lockedRows } = await client.query(
                `SELECT id, category_id, to_char(transaction_date, 'YYYY-MM-DD') AS transaction_date,
                        amount, payment_method, description, status, version,
                        created_by, voided_by, voided_at,
                        to_char(voided_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS voided_at_iso,
                        void_reason
                 FROM public.incomes
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedIncomeId]
            );
            const locked = lockedRows[0];
            if (!locked) {
                throw new AppError('Data pemasukan tidak ditemukan.', 404);
            }
            if (locked.status === 'VOID') {
                throw new AppError('Pemasukan yang sudah berstatus VOID tidak dapat dikoreksi.', 409);
            }
            if (
                Number(locked.version) !== expectedVersion ||
                Number(locked.version) !== Number(pre.version)
            ) {
                throw new AppError(
                    'Data pemasukan telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const existingCategory = categoryMap.get(locked.category_id);
            const nextCategoryId =
                requestedCategoryId !== undefined ? requestedCategoryId : locked.category_id;
            const nextTransactionDate =
                requestedTransactionDate !== undefined
                    ? requestedTransactionDate
                    : locked.transaction_date;
            const lockedAmount = validatePositiveAmount(locked.amount, 'Nominal pemasukan');
            const nextAmount = requestedAmount !== undefined ? requestedAmount : lockedAmount;
            const nextPaymentMethod =
                requestedPaymentMethod !== undefined ? requestedPaymentMethod : locked.payment_method;
            const nextDescription = hasDescription
                ? requestedDescription
                : locked.description ?? null;

            if (nextCategoryId !== locked.category_id) {
                const targetCategory = categoryMap.get(nextCategoryId);
                if (!targetCategory) {
                    throw new AppError('Kategori pemasukan tidak ditemukan.', 404);
                }
                if (!targetCategory.is_active) {
                    throw new AppError('Kategori pemasukan tidak aktif.', 400);
                }
            }

            if (
                nextCategoryId === locked.category_id &&
                nextTransactionDate === locked.transaction_date &&
                nextAmount.cents === lockedAmount.cents &&
                nextPaymentMethod === locked.payment_method &&
                nextDescription === (locked.description ?? null)
            ) {
                throw new AppError('Tidak ada perubahan data pemasukan yang disimpan.', 400);
            }

            await assertNotFutureTransactionDateInTx(client, nextTransactionDate);

            const beforeData = buildIncomeAuditSnapshot({
                ...locked,
                income_class: existingCategory ? existingCategory.income_class : null,
            });

            await client.query(
                `UPDATE public.incomes
                 SET category_id = $1,
                     transaction_date = $2::date,
                     amount = $3::numeric(18,2),
                     payment_method = $4,
                     description = $5,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $6`,
                [
                    nextCategoryId,
                    nextTransactionDate,
                    nextAmount.formatted,
                    nextPaymentMethod,
                    nextDescription,
                    locked.id,
                ]
            );

            const fullAfter = await fetchIncomeRecord(client, locked.id);
            if (!fullAfter) {
                throw new AppError('Gagal memuat data pemasukan setelah koreksi.', 500);
            }

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'INCOME_UPDATED',
                entityType: 'INCOME',
                entityId: locked.id,
                reason,
                beforeData,
                afterData: buildIncomeAuditSnapshot(fullAfter),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatIncome(fullAfter);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFinanceError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function voidIncome({ actorId, actorSessionId, incomeId, data }) {
        if (!isValidUuid(incomeId)) {
            throw new AppError('Format ID pemasukan harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data VOID pemasukan wajib diisi.', 400);
        }

        const expectedVersion = validateVersion(data.version);
        const voidReason = normalizeRequiredReason(data.void_reason, 'Alasan VOID (void_reason)');
        const normalizedIncomeId = normalizeUuid(incomeId);

        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows: preRows } = await client.query(
                `SELECT id, category_id, status, version
                 FROM public.incomes
                 WHERE id = $1`,
                [normalizedIncomeId]
            );
            const pre = preRows[0];
            if (!pre) {
                throw new AppError('Data pemasukan tidak ditemukan.', 404);
            }
            if (pre.status === 'VOID') {
                throw new AppError('Pemasukan sudah berstatus VOID dan tidak dapat di-VOID ulang.', 409);
            }

            const { rows: catRows } = await client.query(
                `SELECT id, income_class
                 FROM public.income_categories
                 WHERE id = $1
                 FOR SHARE`,
                [pre.category_id]
            );
            const category = catRows[0];

            const { rows: lockedRows } = await client.query(
                `SELECT id, category_id, to_char(transaction_date, 'YYYY-MM-DD') AS transaction_date,
                        amount, payment_method, description, status, version,
                        created_by, voided_by, voided_at,
                        to_char(voided_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS voided_at_iso,
                        void_reason
                 FROM public.incomes
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedIncomeId]
            );
            const locked = lockedRows[0];
            if (!locked) {
                throw new AppError('Data pemasukan tidak ditemukan.', 404);
            }
            if (locked.status === 'VOID') {
                throw new AppError('Pemasukan sudah berstatus VOID dan tidak dapat di-VOID ulang.', 409);
            }
            if (
                Number(locked.version) !== expectedVersion ||
                Number(locked.version) !== Number(pre.version)
            ) {
                throw new AppError(
                    'Data pemasukan telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const beforeData = buildIncomeAuditSnapshot({
                ...locked,
                income_class: category ? category.income_class : null,
            });

            await client.query(
                `UPDATE public.incomes
                 SET status = 'VOID',
                     voided_by = $1,
                     voided_at = statement_timestamp(),
                     void_reason = $2,
                     version = version + 1,
                     updated_at = statement_timestamp()
                 WHERE id = $3`,
                [actor.id, voidReason, locked.id]
            );

            const fullAfter = await fetchIncomeRecord(client, locked.id);
            if (!fullAfter) {
                throw new AppError('Gagal memuat data pemasukan setelah VOID.', 500);
            }

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'INCOME_VOIDED',
                entityType: 'INCOME',
                entityId: locked.id,
                reason: voidReason,
                beforeData,
                afterData: buildIncomeAuditSnapshot(fullAfter),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatIncome(fullAfter);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFinanceError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function createExpense({ actorId, actorSessionId, idempotencyKey, data }) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pengeluaran wajib diisi.', 400);
        }
        if (!isValidUuid(data.category_id)) {
            throw new AppError('Format ID kategori pengeluaran (category_id) harus berupa UUID yang valid.', 400);
        }

        const normalizedCategoryId = normalizeUuid(data.category_id);
        const transactionDate = normalizeWibDate(data.transaction_date);
        const { formatted: normalizedAmount } = validatePositiveAmount(
            data.amount,
            'Nominal pengeluaran (amount)'
        );
        const paymentMethod = validatePaymentMethod(data.payment_method);
        const description = normalizeNullableText(data.description, 'Keterangan pengeluaran', 1000);
        const periodId = normalizeOptionalUuid(data.period_id, 'ID periode event (period_id)');
        const branchId = normalizeOptionalUuid(data.branch_id, 'ID cabang konsinyasi (branch_id)');

        if (periodId && branchId) {
            throw new AppError(
                'Pengeluaran hanya dapat dikaitkan ke satu periode event atau satu cabang konsinyasi, tidak keduanya.',
                400
            );
        }

        const canonicalPayload = {
            category_id: normalizedCategoryId,
            transaction_date: transactionDate,
            amount: normalizedAmount,
            payment_method: paymentMethod,
            description,
            period_id: periodId,
            branch_id: branchId,
        };

        let verifiedActor = null;

        try {
            return await idempotencyService.executeIdempotent({
                actorScope: `user:${normalizeUuid(actorId)}`,
                action: 'EXPENSE_CREATE',
                key: idempotencyKey,
                payload: canonicalPayload,
                authorize: async (txClient) => {
                    verifiedActor = await authorizeSuperadminForFinance({
                        txClient,
                        actorId,
                        actorSessionId,
                    });
                },
                execute: async (client) => {
                    try {
                        const actor =
                            verifiedActor ||
                            (await verifyActorInTx(client, {
                                actorId,
                                actorSessionId,
                                allowedRoles: ['SUPERADMIN'],
                            }));

                        // Global acyclic lock hierarchy:
                        // events -> event_periods -> consignment_branches -> consignment_partners -> expense_categories
                        if (periodId) {
                            const { rows: [prePeriod] } = await client.query(
                                `SELECT id, event_id
                                 FROM public.event_periods
                                 WHERE id = $1`,
                                [periodId]
                            );
                            if (!prePeriod) {
                                throw new AppError('Periode event tidak ditemukan.', 404);
                            }

                            const { rows: eventRows } = await client.query(
                                `SELECT id, name
                                 FROM public.events
                                 WHERE id = $1
                                 FOR SHARE`,
                                [prePeriod.event_id]
                            );
                            if (!eventRows[0]) {
                                throw new AppError('Event tidak ditemukan.', 404);
                            }

                            const { rows: periodRows } = await client.query(
                                `SELECT id, event_id
                                 FROM public.event_periods
                                 WHERE id = $1
                                 FOR SHARE`,
                                [periodId]
                            );
                            if (!periodRows[0]) {
                                throw new AppError('Periode event tidak ditemukan.', 404);
                            }
                        }

                        if (branchId) {
                            const { rows: branchRows } = await client.query(
                                `SELECT id, partner_id, name, is_active
                                 FROM public.consignment_branches
                                 WHERE id = $1
                                 FOR SHARE`,
                                [branchId]
                            );
                            const branch = branchRows[0];
                            if (!branch) {
                                throw new AppError('Cabang konsinyasi tidak ditemukan.', 404);
                            }
                            if (!branch.is_active) {
                                throw new AppError('Cabang konsinyasi tidak aktif.', 400);
                            }

                            const { rows: partnerRows } = await client.query(
                                `SELECT id, name, is_active
                                 FROM public.consignment_partners
                                 WHERE id = $1
                                 FOR SHARE`,
                                [branch.partner_id]
                            );
                            const partner = partnerRows[0];
                            if (!partner) {
                                throw new AppError('Mitra konsinyasi tidak ditemukan.', 404);
                            }
                            if (!partner.is_active) {
                                throw new AppError('Mitra konsinyasi tidak aktif.', 400);
                            }
                        }

                        const { rows: catRows } = await client.query(
                            `SELECT id, name, report_treatment, is_active
                             FROM public.expense_categories
                             WHERE id = $1
                             FOR SHARE`,
                            [normalizedCategoryId]
                        );
                        const category = catRows[0];
                        if (!category) {
                            throw new AppError('Kategori pengeluaran tidak ditemukan.', 404);
                        }
                        if (!category.is_active) {
                            throw new AppError('Kategori pengeluaran tidak aktif.', 400);
                        }

                        await assertNotFutureTransactionDateInTx(client, transactionDate);

                        const { rows: [inserted] } = await client.query(
                            `INSERT INTO public.expenses (
                                category_id, transaction_date, amount, payment_method,
                                description, period_id, branch_id, status, created_by
                             )
                             VALUES ($1, $2::date, $3::numeric(18,2), $4, $5, $6, $7, 'POSTED', $8)
                             RETURNING id, version`,
                            [
                                normalizedCategoryId,
                                transactionDate,
                                normalizedAmount,
                                paymentMethod,
                                description,
                                periodId,
                                branchId,
                                actor.id,
                            ]
                        );

                        const fullRow = await fetchExpenseRecord(client, inserted.id);
                        if (!fullRow) {
                            throw new AppError('Gagal memuat data pengeluaran yang baru disimpan.', 500);
                        }

                        await auditService.recordAuditLog(client, {
                            actorId: actor.id,
                            action: 'EXPENSE_CREATED',
                            entityType: 'EXPENSE',
                            entityId: inserted.id,
                            beforeData: null,
                            afterData: buildExpenseAuditSnapshot(fullRow),
                        });

                        return {
                            statusCode: 201,
                            data: { expense: formatExpense(fullRow) },
                            resourceType: 'EXPENSE',
                            resourceId: inserted.id,
                            resourceVersion: Number(inserted.version),
                        };
                    } catch (error) {
                        throw mapPgFinanceError(error);
                    }
                },
                loadReplayResponse: async ({ resourceId }) => {
                    if (!verifiedActor) {
                        throw new AppError('Autentikasi diperlukan.', 401);
                    }
                    const fullRow = await fetchExpenseRecord(db, resourceId);
                    if (!fullRow) {
                        throw new AppError('Data pengeluaran tidak ditemukan.', 404);
                    }
                    return { expense: formatExpense(fullRow) };
                },
            });
        } catch (error) {
            throw mapPgFinanceError(error);
        }
    }

    async function listExpenses({
        page = DEFAULT_PAGE,
        limit = DEFAULT_LIMIT,
        categoryId,
        reportTreatment,
        scope,
        periodId,
        eventId,
        branchId,
        partnerId,
        paymentMethod,
        status,
        fromDate,
        toDate,
        search,
        sortBy = 'transaction_date',
        sortOrder = 'DESC',
    } = {}) {
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa angka bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
            throw new AppError(`Parameter limit wajib berupa angka bulat 1-${MAX_LIMIT}.`, 400);
        }
        if (categoryId !== undefined && !isValidUuid(categoryId)) {
            throw new AppError('Parameter category_id wajib berupa UUID yang valid.', 400);
        }
        if (
            reportTreatment !== undefined &&
            !EXPENSE_REPORT_TREATMENT_FILTERS.includes(reportTreatment)
        ) {
            throw new AppError(
                `Parameter report_treatment harus salah satu dari ${EXPENSE_REPORT_TREATMENT_FILTERS.join(', ')}.`,
                400
            );
        }
        if (scope !== undefined && !EXPENSE_SCOPES.includes(scope)) {
            throw new AppError(
                `Parameter scope harus salah satu dari ${EXPENSE_SCOPES.join(', ')}.`,
                400
            );
        }
        if (periodId !== undefined && !isValidUuid(periodId)) {
            throw new AppError('Parameter period_id wajib berupa UUID yang valid.', 400);
        }
        if (eventId !== undefined && !isValidUuid(eventId)) {
            throw new AppError('Parameter event_id wajib berupa UUID yang valid.', 400);
        }
        if (branchId !== undefined && !isValidUuid(branchId)) {
            throw new AppError('Parameter branch_id wajib berupa UUID yang valid.', 400);
        }
        if (partnerId !== undefined && !isValidUuid(partnerId)) {
            throw new AppError('Parameter partner_id wajib berupa UUID yang valid.', 400);
        }
        if (paymentMethod !== undefined && !PAYMENT_METHODS.includes(paymentMethod)) {
            throw new AppError(
                `Parameter payment_method harus salah satu dari ${PAYMENT_METHODS.join(', ')}.`,
                400
            );
        }
        if (status !== undefined && !FINANCIAL_STATUSES.includes(status)) {
            throw new AppError(
                `Parameter status harus salah satu dari ${FINANCIAL_STATUSES.join(', ')}.`,
                400
            );
        }
        const normalizedFromDate =
            fromDate !== undefined ? normalizeWibDate(fromDate, 'from_date') : undefined;
        const normalizedToDate =
            toDate !== undefined ? normalizeWibDate(toDate, 'to_date') : undefined;
        if (
            normalizedFromDate !== undefined &&
            normalizedToDate !== undefined &&
            normalizedFromDate > normalizedToDate
        ) {
            throw new AppError('Tanggal from_date tidak boleh melebihi to_date.', 400);
        }

        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: EXPENSE_SORT_MAP,
            defaultSortBy: 'transaction_date',
            defaultSortOrder: 'DESC',
            tieBreakerSql: 'e.created_at DESC, e.id DESC',
        });

        const conditions = [];
        const params = [];

        if (categoryId !== undefined) {
            params.push(normalizeUuid(categoryId));
            conditions.push(`e.category_id = $${params.length}`);
        }
        if (reportTreatment === 'UNCLASSIFIED') {
            conditions.push('ec.report_treatment IS NULL');
        } else if (reportTreatment !== undefined) {
            params.push(reportTreatment);
            conditions.push(`ec.report_treatment = $${params.length}`);
        }
        if (scope === 'GENERAL') {
            conditions.push('e.period_id IS NULL AND e.branch_id IS NULL');
        } else if (scope === 'EVENT') {
            conditions.push('e.period_id IS NOT NULL');
        } else if (scope === 'CONSIGNMENT') {
            conditions.push('e.branch_id IS NOT NULL');
        }
        if (periodId !== undefined) {
            params.push(normalizeUuid(periodId));
            conditions.push(`e.period_id = $${params.length}`);
        }
        if (eventId !== undefined) {
            params.push(normalizeUuid(eventId));
            conditions.push(`ep.event_id = $${params.length}`);
        }
        if (branchId !== undefined) {
            params.push(normalizeUuid(branchId));
            conditions.push(`e.branch_id = $${params.length}`);
        }
        if (partnerId !== undefined) {
            params.push(normalizeUuid(partnerId));
            conditions.push(`b.partner_id = $${params.length}`);
        }
        if (paymentMethod !== undefined) {
            params.push(paymentMethod);
            conditions.push(`e.payment_method = $${params.length}`);
        }
        if (status !== undefined) {
            params.push(status);
            conditions.push(`e.status = $${params.length}`);
        }
        if (normalizedFromDate !== undefined) {
            params.push(normalizedFromDate);
            conditions.push(`e.transaction_date >= $${params.length}::date`);
        }
        if (normalizedToDate !== undefined) {
            params.push(normalizedToDate);
            conditions.push(`e.transaction_date <= $${params.length}::date`);
        }
        if (typeof search === 'string' && search.trim()) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            conditions.push(
                `(e.description ILIKE $${params.length} ESCAPE '\\' OR ec.name ILIKE $${params.length} ESCAPE '\\')`
            );
        }

        const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const { rows: [summaryRow] } = await db.query(
            `SELECT
                COUNT(*)::int AS total_transactions,
                COUNT(*) FILTER (WHERE e.status = 'POSTED')::int AS posted_transactions,
                COUNT(*) FILTER (WHERE e.status = 'VOID')::int AS void_transactions,
                COALESCE(SUM(e.amount) FILTER (WHERE e.status = 'POSTED'), 0)::numeric(26, 2) AS total_posted_amount,
                COALESCE(SUM(e.amount) FILTER (WHERE e.status = 'POSTED' AND e.period_id IS NOT NULL), 0)::numeric(26, 2) AS total_event_expense,
                COALESCE(SUM(e.amount) FILTER (WHERE e.status = 'POSTED' AND ec.report_treatment = 'OPERATING_EXPENSE'), 0)::numeric(26, 2) AS total_operating_expense,
                COALESCE(SUM(e.amount) FILTER (WHERE e.status = 'POSTED' AND ec.report_treatment = 'COGS_PURCHASE'), 0)::numeric(26, 2) AS total_cogs_purchase,
                COALESCE(SUM(e.amount) FILTER (WHERE e.status = 'POSTED' AND ec.report_treatment = 'OWNER_DRAW_OR_PETTY_CASH'), 0)::numeric(26, 2) AS total_owner_draw_or_petty_cash,
                COALESCE(SUM(e.amount) FILTER (WHERE e.status = 'POSTED' AND ec.report_treatment IS NULL), 0)::numeric(26, 2) AS total_unclassified,
                COUNT(*) FILTER (WHERE e.status = 'POSTED' AND ec.report_treatment IS NULL)::int AS unclassified_posted_transactions
             FROM public.expenses e
             JOIN public.expense_categories ec ON ec.id = e.category_id
             LEFT JOIN public.event_periods ep ON ep.id = e.period_id
             LEFT JOIN public.consignment_branches b ON b.id = e.branch_id
             ${whereSql}`,
            params
        );

        const total = summaryRow ? Number(summaryRow.total_transactions) : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];
        const { rows } = await db.query(
            `${EXPENSE_SELECT_SQL}
             ${whereSql}
             ORDER BY ${orderClause}
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            dataParams
        );

        return {
            expenses: rows.map(formatExpense),
            summary: {
                total_transactions: total,
                posted_transactions: summaryRow ? Number(summaryRow.posted_transactions) : 0,
                void_transactions: summaryRow ? Number(summaryRow.void_transactions) : 0,
                total_posted_amount: parseAggregateMoney(
                    summaryRow?.total_posted_amount,
                    'Total pengeluaran'
                ),
                total_event_expense: parseAggregateMoney(
                    summaryRow?.total_event_expense,
                    'Total biaya event'
                ),
                total_operating_expense: parseAggregateMoney(
                    summaryRow?.total_operating_expense,
                    'Total beban operasional'
                ),
                total_cogs_purchase: parseAggregateMoney(
                    summaryRow?.total_cogs_purchase,
                    'Total pembelian bahan/HPP'
                ),
                total_owner_draw_or_petty_cash: parseAggregateMoney(
                    summaryRow?.total_owner_draw_or_petty_cash,
                    'Total prive/kas kecil'
                ),
                total_unclassified: parseAggregateMoney(
                    summaryRow?.total_unclassified,
                    'Total pengeluaran belum diklasifikasikan'
                ),
                unclassified_posted_transactions: summaryRow
                    ? Number(summaryRow.unclassified_posted_transactions)
                    : 0,
            },
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getExpenseById(expenseId) {
        if (!isValidUuid(expenseId)) {
            throw new AppError('Format ID pengeluaran harus berupa UUID yang valid.', 400);
        }

        const row = await fetchExpenseRecord(db, expenseId);
        if (!row) {
            throw new AppError('Data pengeluaran tidak ditemukan.', 404);
        }

        return formatExpense(row);
    }

    async function updateExpense({ actorId, actorSessionId, expenseId, data }) {
        if (!isValidUuid(expenseId)) {
            throw new AppError('Format ID pengeluaran harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data koreksi pengeluaran wajib diisi.', 400);
        }

        const expectedVersion = validateVersion(data.version);
        const reason = normalizeRequiredReason(data.reason, 'Alasan koreksi (reason)');

        const hasCategoryId = hasOwn(data, 'category_id');
        const hasTransactionDate = hasOwn(data, 'transaction_date');
        const hasAmount = hasOwn(data, 'amount');
        const hasPaymentMethod = hasOwn(data, 'payment_method');
        const hasDescription = hasOwn(data, 'description');
        const hasPeriodId = hasOwn(data, 'period_id');
        const hasBranchId = hasOwn(data, 'branch_id');

        if (
            !hasCategoryId &&
            !hasTransactionDate &&
            !hasAmount &&
            !hasPaymentMethod &&
            !hasDescription &&
            !hasPeriodId &&
            !hasBranchId
        ) {
            throw new AppError(
                'Minimal satu field pengeluaran yang ingin dikoreksi wajib diisi.',
                400
            );
        }

        let requestedCategoryId;
        if (hasCategoryId) {
            if (!isValidUuid(data.category_id)) {
                throw new AppError(
                    'Format ID kategori pengeluaran (category_id) harus berupa UUID yang valid.',
                    400
                );
            }
            requestedCategoryId = normalizeUuid(data.category_id);
        }

        const requestedTransactionDate = hasTransactionDate
            ? normalizeWibDate(data.transaction_date)
            : undefined;
        const requestedAmount = hasAmount
            ? validatePositiveAmount(data.amount, 'Nominal pengeluaran (amount)')
            : undefined;
        const requestedPaymentMethod = hasPaymentMethod
            ? validatePaymentMethod(data.payment_method)
            : undefined;
        const requestedDescription = hasDescription
            ? normalizeNullableText(data.description, 'Keterangan pengeluaran', 1000)
            : undefined;
        const requestedPeriodId = hasPeriodId
            ? normalizeOptionalUuid(data.period_id, 'ID periode event (period_id)')
            : undefined;
        const requestedBranchId = hasBranchId
            ? normalizeOptionalUuid(data.branch_id, 'ID cabang konsinyasi (branch_id)')
            : undefined;

        if (requestedPeriodId && requestedBranchId) {
            throw new AppError(
                'Pengeluaran hanya dapat dikaitkan ke satu periode event atau satu cabang konsinyasi, tidak keduanya.',
                400
            );
        }

        const normalizedExpenseId = normalizeUuid(expenseId);
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows: preRows } = await client.query(
                `SELECT id, category_id, period_id, branch_id, status, version
                 FROM public.expenses
                 WHERE id = $1`,
                [normalizedExpenseId]
            );
            const pre = preRows[0];
            if (!pre) {
                throw new AppError('Data pengeluaran tidak ditemukan.', 404);
            }
            if (pre.status === 'VOID') {
                throw new AppError('Pengeluaran yang sudah berstatus VOID tidak dapat dikoreksi.', 409);
            }

            const periodIdsToLock = Array.from(
                new Set([pre.period_id, requestedPeriodId].filter(Boolean))
            ).sort();
            const branchIdsToLock = Array.from(
                new Set([pre.branch_id, requestedBranchId].filter(Boolean))
            ).sort();
            const categoryIdsToLock = Array.from(
                new Set([pre.category_id, requestedCategoryId].filter(Boolean))
            ).sort();

            let eventIdsToLock = [];
            if (periodIdsToLock.length > 0) {
                const { rows: prePeriods } = await client.query(
                    `SELECT id, event_id
                     FROM public.event_periods
                     WHERE id = ANY($1::uuid[])`,
                    [periodIdsToLock]
                );
                eventIdsToLock = Array.from(
                    new Set(prePeriods.map((row) => row.event_id).filter(Boolean))
                ).sort();
            }

            // Strict global acyclic lock order:
            // events -> event_periods -> consignment_branches -> consignment_partners -> expense_categories -> expenses
            const eventMap = new Map();
            if (eventIdsToLock.length > 0) {
                const { rows: lockedEvents } = await client.query(
                    `SELECT id, name
                     FROM public.events
                     WHERE id = ANY($1::uuid[])
                     ORDER BY id ASC
                     FOR SHARE`,
                    [eventIdsToLock]
                );
                for (const row of lockedEvents) {
                    eventMap.set(row.id, row);
                }
            }

            const periodMap = new Map();
            if (periodIdsToLock.length > 0) {
                const { rows: lockedPeriods } = await client.query(
                    `SELECT id, event_id
                     FROM public.event_periods
                     WHERE id = ANY($1::uuid[])
                     ORDER BY id ASC
                     FOR SHARE`,
                    [periodIdsToLock]
                );
                for (const row of lockedPeriods) {
                    periodMap.set(row.id, row);
                }
            }

            const branchMap = new Map();
            const partnerMap = new Map();
            if (branchIdsToLock.length > 0) {
                const { rows: lockedBranches } = await client.query(
                    `SELECT id, partner_id, name, is_active
                     FROM public.consignment_branches
                     WHERE id = ANY($1::uuid[])
                     ORDER BY id ASC
                     FOR SHARE`,
                    [branchIdsToLock]
                );
                const partnerIdsToLock = [];
                for (const row of lockedBranches) {
                    branchMap.set(row.id, row);
                    if (row.partner_id) {
                        partnerIdsToLock.push(row.partner_id);
                    }
                }
                const uniquePartnerIds = Array.from(new Set(partnerIdsToLock)).sort();
                if (uniquePartnerIds.length > 0) {
                    const { rows: lockedPartners } = await client.query(
                        `SELECT id, name, is_active
                         FROM public.consignment_partners
                         WHERE id = ANY($1::uuid[])
                         ORDER BY id ASC
                         FOR SHARE`,
                        [uniquePartnerIds]
                    );
                    for (const row of lockedPartners) {
                        partnerMap.set(row.id, row);
                    }
                }
            }

            const categoryMap = new Map();
            if (categoryIdsToLock.length > 0) {
                const { rows: lockedCategories } = await client.query(
                    `SELECT id, name, report_treatment, is_active
                     FROM public.expense_categories
                     WHERE id = ANY($1::uuid[])
                     ORDER BY id ASC
                     FOR SHARE`,
                    [categoryIdsToLock]
                );
                for (const row of lockedCategories) {
                    categoryMap.set(row.id, row);
                }
            }

            const { rows: lockedRows } = await client.query(
                `SELECT id, category_id, to_char(transaction_date, 'YYYY-MM-DD') AS transaction_date,
                        amount, payment_method, description, period_id, branch_id,
                        status, version, created_by, voided_by, voided_at,
                        to_char(voided_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS voided_at_iso,
                        void_reason
                 FROM public.expenses
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedExpenseId]
            );
            const locked = lockedRows[0];
            if (!locked) {
                throw new AppError('Data pengeluaran tidak ditemukan.', 404);
            }
            if (locked.status === 'VOID') {
                throw new AppError('Pengeluaran yang sudah berstatus VOID tidak dapat dikoreksi.', 409);
            }
            if (
                Number(locked.version) !== expectedVersion ||
                Number(locked.version) !== Number(pre.version)
            ) {
                throw new AppError(
                    'Data pengeluaran telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const existingCategory = categoryMap.get(locked.category_id);
            const nextCategoryId =
                requestedCategoryId !== undefined ? requestedCategoryId : locked.category_id;
            const nextTransactionDate =
                requestedTransactionDate !== undefined
                    ? requestedTransactionDate
                    : locked.transaction_date;
            const lockedAmount = validatePositiveAmount(locked.amount, 'Nominal pengeluaran');
            const nextAmount = requestedAmount !== undefined ? requestedAmount : lockedAmount;
            const nextPaymentMethod =
                requestedPaymentMethod !== undefined ? requestedPaymentMethod : locked.payment_method;
            const nextDescription = hasDescription
                ? requestedDescription
                : locked.description ?? null;
            const nextPeriodId = hasPeriodId ? requestedPeriodId : locked.period_id ?? null;
            const nextBranchId = hasBranchId ? requestedBranchId : locked.branch_id ?? null;

            if (nextPeriodId && nextBranchId) {
                throw new AppError(
                    'Pengeluaran hanya dapat dikaitkan ke satu periode event atau satu cabang konsinyasi, tidak keduanya.',
                    400
                );
            }

            if (nextCategoryId !== locked.category_id) {
                const targetCategory = categoryMap.get(nextCategoryId);
                if (!targetCategory) {
                    throw new AppError('Kategori pengeluaran tidak ditemukan.', 404);
                }
                if (!targetCategory.is_active) {
                    throw new AppError('Kategori pengeluaran tidak aktif.', 400);
                }
            }

            if (nextPeriodId !== (locked.period_id ?? null) && nextPeriodId !== null) {
                const targetPeriod = periodMap.get(nextPeriodId);
                if (!targetPeriod) {
                    throw new AppError('Periode event tidak ditemukan.', 404);
                }
                if (!eventMap.get(targetPeriod.event_id)) {
                    throw new AppError('Event tidak ditemukan.', 404);
                }
            }

            if (nextBranchId !== (locked.branch_id ?? null) && nextBranchId !== null) {
                const targetBranch = branchMap.get(nextBranchId);
                if (!targetBranch) {
                    throw new AppError('Cabang konsinyasi tidak ditemukan.', 404);
                }
                if (!targetBranch.is_active) {
                    throw new AppError('Cabang konsinyasi tidak aktif.', 400);
                }
                const targetPartner = partnerMap.get(targetBranch.partner_id);
                if (!targetPartner) {
                    throw new AppError('Mitra konsinyasi tidak ditemukan.', 404);
                }
                if (!targetPartner.is_active) {
                    throw new AppError('Mitra konsinyasi tidak aktif.', 400);
                }
            }

            if (
                nextCategoryId === locked.category_id &&
                nextTransactionDate === locked.transaction_date &&
                nextAmount.cents === lockedAmount.cents &&
                nextPaymentMethod === locked.payment_method &&
                nextDescription === (locked.description ?? null) &&
                nextPeriodId === (locked.period_id ?? null) &&
                nextBranchId === (locked.branch_id ?? null)
            ) {
                throw new AppError('Tidak ada perubahan data pengeluaran yang disimpan.', 400);
            }

            await assertNotFutureTransactionDateInTx(client, nextTransactionDate);

            const beforeData = buildExpenseAuditSnapshot({
                ...locked,
                category_report_treatment: existingCategory
                    ? existingCategory.report_treatment ?? null
                    : null,
            });

            await client.query(
                `UPDATE public.expenses
                 SET category_id = $1,
                     transaction_date = $2::date,
                     amount = $3::numeric(18,2),
                     payment_method = $4,
                     description = $5,
                     period_id = $6,
                     branch_id = $7,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $8`,
                [
                    nextCategoryId,
                    nextTransactionDate,
                    nextAmount.formatted,
                    nextPaymentMethod,
                    nextDescription,
                    nextPeriodId,
                    nextBranchId,
                    locked.id,
                ]
            );

            const fullAfter = await fetchExpenseRecord(client, locked.id);
            if (!fullAfter) {
                throw new AppError('Gagal memuat data pengeluaran setelah koreksi.', 500);
            }

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'EXPENSE_UPDATED',
                entityType: 'EXPENSE',
                entityId: locked.id,
                reason,
                beforeData,
                afterData: buildExpenseAuditSnapshot(fullAfter),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatExpense(fullAfter);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFinanceError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function voidExpense({ actorId, actorSessionId, expenseId, data }) {
        if (!isValidUuid(expenseId)) {
            throw new AppError('Format ID pengeluaran harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data VOID pengeluaran wajib diisi.', 400);
        }

        const expectedVersion = validateVersion(data.version);
        const voidReason = normalizeRequiredReason(data.void_reason, 'Alasan VOID (void_reason)');
        const normalizedExpenseId = normalizeUuid(expenseId);

        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows: preRows } = await client.query(
                `SELECT id, category_id, period_id, branch_id, status, version
                 FROM public.expenses
                 WHERE id = $1`,
                [normalizedExpenseId]
            );
            const pre = preRows[0];
            if (!pre) {
                throw new AppError('Data pengeluaran tidak ditemukan.', 404);
            }
            if (pre.status === 'VOID') {
                throw new AppError('Pengeluaran sudah berstatus VOID dan tidak dapat di-VOID ulang.', 409);
            }

            let preEventId = null;
            if (pre.period_id) {
                const { rows: [prePeriod] } = await client.query(
                    `SELECT id, event_id
                     FROM public.event_periods
                     WHERE id = $1`,
                    [pre.period_id]
                );
                if (prePeriod) {
                    preEventId = prePeriod.event_id;
                }
            }

            if (preEventId) {
                await client.query(
                    `SELECT id
                     FROM public.events
                     WHERE id = $1
                     FOR SHARE`,
                    [preEventId]
                );
            }
            if (pre.period_id) {
                await client.query(
                    `SELECT id
                     FROM public.event_periods
                     WHERE id = $1
                     FOR SHARE`,
                    [pre.period_id]
                );
            }
            if (pre.branch_id) {
                const { rows: [lockedBranch] } = await client.query(
                    `SELECT id, partner_id
                     FROM public.consignment_branches
                     WHERE id = $1
                     FOR SHARE`,
                    [pre.branch_id]
                );
                if (lockedBranch && lockedBranch.partner_id) {
                    await client.query(
                        `SELECT id
                         FROM public.consignment_partners
                         WHERE id = $1
                         FOR SHARE`,
                        [lockedBranch.partner_id]
                    );
                }
            }

            const { rows: catRows } = await client.query(
                `SELECT id, report_treatment
                 FROM public.expense_categories
                 WHERE id = $1
                 FOR SHARE`,
                [pre.category_id]
            );
            const category = catRows[0];

            const { rows: lockedRows } = await client.query(
                `SELECT id, category_id, to_char(transaction_date, 'YYYY-MM-DD') AS transaction_date,
                        amount, payment_method, description, period_id, branch_id,
                        status, version, created_by, voided_by, voided_at,
                        to_char(voided_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS voided_at_iso,
                        void_reason
                 FROM public.expenses
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedExpenseId]
            );
            const locked = lockedRows[0];
            if (!locked) {
                throw new AppError('Data pengeluaran tidak ditemukan.', 404);
            }
            if (locked.status === 'VOID') {
                throw new AppError('Pengeluaran sudah berstatus VOID dan tidak dapat di-VOID ulang.', 409);
            }
            if (
                Number(locked.version) !== expectedVersion ||
                Number(locked.version) !== Number(pre.version)
            ) {
                throw new AppError(
                    'Data pengeluaran telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const beforeData = buildExpenseAuditSnapshot({
                ...locked,
                category_report_treatment: category ? category.report_treatment ?? null : null,
            });

            await client.query(
                `UPDATE public.expenses
                 SET status = 'VOID',
                     voided_by = $1,
                     voided_at = statement_timestamp(),
                     void_reason = $2,
                     version = version + 1,
                     updated_at = statement_timestamp()
                 WHERE id = $3`,
                [actor.id, voidReason, locked.id]
            );

            const fullAfter = await fetchExpenseRecord(client, locked.id);
            if (!fullAfter) {
                throw new AppError('Gagal memuat data pengeluaran setelah VOID.', 500);
            }

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'EXPENSE_VOIDED',
                entityType: 'EXPENSE',
                entityId: locked.id,
                reason: voidReason,
                beforeData,
                afterData: buildExpenseAuditSnapshot(fullAfter),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatExpense(fullAfter);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFinanceError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    return {
        createIncome,
        listIncomes,
        getIncomeById,
        updateIncome,
        voidIncome,
        createExpense,
        listExpenses,
        getExpenseById,
        updateExpense,
        voidExpense,
    };
}

module.exports = {
    createFinanceService,
};
