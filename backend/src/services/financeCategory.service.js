const defaultDb = require('../config/db');
const AppError = require('../utils/appError');
const { createAuditService } = require('./audit.service');
const { verifyActorInTx } = require('../utils/actorTx.util');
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
    EXPENSE_REPORT_TREATMENTS,
    EXPENSE_REPORT_TREATMENT_FILTERS,
} = require('../validators/finance.validator');

const NO_NUL_BYTE_REGEX = /^[^\u0000]+$/;

const INCOME_CATEGORY_COLUMNS = `
    version,
    id,
    name,
    income_class,
    is_active,
    created_at,
    updated_at
`;

const EXPENSE_CATEGORY_COLUMNS = `
    version,
    id,
    name,
    is_active,
    report_treatment,
    created_at,
    updated_at
`;

const INCOME_CATEGORY_SORT_MAP = Object.freeze({
    name: 'lower(name)',
    income_class: 'income_class',
    created_at: 'created_at',
    updated_at: 'updated_at',
});

const EXPENSE_CATEGORY_SORT_MAP = Object.freeze({
    name: 'lower(name)',
    report_treatment: 'report_treatment',
    created_at: 'created_at',
    updated_at: 'updated_at',
});

const hasOwn = (obj, key) =>
    Boolean(obj) && Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined;

function normalizeRequiredName(value, label) {
    if (typeof value !== 'string') {
        throw new AppError(`${label} wajib berupa teks.`, 400);
    }
    const trimmed = value.trim();
    if (!trimmed) {
        throw new AppError(`${label} wajib diisi.`, 400);
    }
    if (trimmed.length > 150) {
        throw new AppError(`${label} maksimal 150 karakter.`, 400);
    }
    if (!NO_NUL_BYTE_REGEX.test(trimmed)) {
        throw new AppError(`${label} mengandung karakter yang tidak diizinkan.`, 400);
    }
    return trimmed;
}

function validateStrictBoolean(value, label = 'Status is_active') {
    if (typeof value !== 'boolean') {
        throw new AppError(`${label} wajib berupa boolean (true/false).`, 400);
    }
    return value;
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

function validateIncomeClass(value) {
    if (!INCOME_CLASSES.includes(value)) {
        throw new AppError(
            `Klasifikasi pemasukan (income_class) harus salah satu dari ${INCOME_CLASSES.join(', ')}.`,
            400
        );
    }
    return value;
}

function validateNullableReportTreatment(value) {
    if (value === null) {
        return null;
    }
    if (typeof value !== 'string' || !EXPENSE_REPORT_TREATMENTS.includes(value)) {
        throw new AppError(
            `report_treatment harus salah satu dari ${EXPENSE_REPORT_TREATMENTS.join(', ')}, atau null.`,
            400
        );
    }
    return value;
}

function formatIncomeCategory(row) {
    return {
        id: row.id,
        name: row.name,
        income_class: row.income_class,
        is_active: row.is_active,
        version: Number(row.version),
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function formatExpenseCategory(row) {
    return {
        id: row.id,
        name: row.name,
        report_treatment: row.report_treatment ?? null,
        is_active: row.is_active,
        version: Number(row.version),
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function buildIncomeCategoryAuditSnapshot(row) {
    return {
        name: row.name,
        income_class: row.income_class,
        is_active: row.is_active,
        version: Number(row.version),
    };
}

function buildExpenseCategoryAuditSnapshot(row) {
    return {
        name: row.name,
        report_treatment: row.report_treatment ?? null,
        is_active: row.is_active,
        version: Number(row.version),
    };
}

function mapPgFinanceCategoryError(error) {
    if (!error) return error;

    if (error.code === '23505') {
        if (error.constraint === 'uq_income_categories_name_ci') {
            return new AppError('Nama kategori pemasukan sudah digunakan.', 409);
        }
        if (error.constraint === 'uq_expense_categories_name_ci') {
            return new AppError('Nama kategori pengeluaran sudah digunakan.', 409);
        }
        return new AppError('Data kategori keuangan sudah ada.', 409);
    }

    if (error.code === '23514' || error.code === '22P02') {
        return new AppError('Data kategori keuangan tidak memenuhi aturan validasi.', 400);
    }

    return error;
}

function createFinanceCategoryService({
    db = defaultDb,
    auditService = createAuditService({ db }),
} = {}) {
    async function listIncomeCategories({
        page = DEFAULT_PAGE,
        limit = DEFAULT_LIMIT,
        isActive,
        incomeClass,
        search,
        sortBy = 'name',
        sortOrder = 'ASC',
    } = {}) {
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa angka bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
            throw new AppError(`Parameter limit wajib berupa angka bulat 1-${MAX_LIMIT}.`, 400);
        }
        if (isActive !== undefined && typeof isActive !== 'boolean') {
            throw new AppError('Parameter is_active wajib berupa boolean.', 400);
        }
        if (incomeClass !== undefined) {
            validateIncomeClass(incomeClass);
        }

        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: INCOME_CATEGORY_SORT_MAP,
            defaultSortBy: 'name',
            defaultSortOrder: 'ASC',
            tieBreakerSql: 'id ASC',
        });

        const conditions = [];
        const params = [];

        if (isActive !== undefined) {
            params.push(isActive);
            conditions.push(`is_active = $${params.length}`);
        }
        if (incomeClass !== undefined) {
            params.push(incomeClass);
            conditions.push(`income_class = $${params.length}`);
        }
        if (typeof search === 'string' && search.trim()) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            conditions.push(`name ILIKE $${params.length} ESCAPE '\\'`);
        }

        const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const countResult = await db.query(
            `SELECT COUNT(*)::int AS total
             FROM public.income_categories
             ${whereSql}`,
            params
        );
        const total = countResult.rows[0] ? countResult.rows[0].total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];
        const { rows } = await db.query(
            `SELECT ${INCOME_CATEGORY_COLUMNS}
             FROM public.income_categories
             ${whereSql}
             ORDER BY ${orderClause}
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            dataParams
        );

        return {
            income_categories: rows.map(formatIncomeCategory),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getIncomeCategoryById(categoryId) {
        if (!isValidUuid(categoryId)) {
            throw new AppError('Format ID kategori pemasukan harus berupa UUID yang valid.', 400);
        }

        const { rows } = await db.query(
            `SELECT ${INCOME_CATEGORY_COLUMNS}
             FROM public.income_categories
             WHERE id = $1`,
            [normalizeUuid(categoryId)]
        );
        const category = rows[0];
        if (!category) {
            throw new AppError('Kategori pemasukan tidak ditemukan.', 404);
        }

        return formatIncomeCategory(category);
    }

    async function createIncomeCategory({ actorId, actorSessionId, data }) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data kategori pemasukan wajib diisi.', 400);
        }

        const name = normalizeRequiredName(data.name, 'Nama kategori pemasukan');
        const incomeClass = validateIncomeClass(data.income_class);
        const isActive = hasOwn(data, 'is_active')
            ? validateStrictBoolean(data.is_active)
            : true;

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

            const { rows: [inserted] } = await client.query(
                `INSERT INTO public.income_categories (name, income_class, is_active)
                 VALUES ($1, $2, $3)
                 RETURNING ${INCOME_CATEGORY_COLUMNS}`,
                [name, incomeClass, isActive]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'INCOME_CATEGORY_CREATED',
                entityType: 'INCOME_CATEGORY',
                entityId: inserted.id,
                beforeData: null,
                afterData: buildIncomeCategoryAuditSnapshot(inserted),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatIncomeCategory(inserted);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFinanceCategoryError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function updateIncomeCategory({ actorId, actorSessionId, categoryId, data }) {
        if (!isValidUuid(categoryId)) {
            throw new AppError('Format ID kategori pemasukan harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pembaruan kategori pemasukan wajib diisi.', 400);
        }

        const expectedVersion = validateVersion(data.version);
        const hasName = hasOwn(data, 'name');
        const hasIncomeClass = hasOwn(data, 'income_class');
        const hasIsActive = hasOwn(data, 'is_active');

        if (!hasName && !hasIncomeClass && !hasIsActive) {
            throw new AppError(
                'Minimal satu field (name, income_class, atau is_active) wajib diisi.',
                400
            );
        }

        const requestedName = hasName
            ? normalizeRequiredName(data.name, 'Nama kategori pemasukan')
            : undefined;
        const requestedIncomeClass = hasIncomeClass
            ? validateIncomeClass(data.income_class)
            : undefined;
        const requestedIsActive = hasIsActive
            ? validateStrictBoolean(data.is_active)
            : undefined;

        const normalizedCategoryId = normalizeUuid(categoryId);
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

            const { rows } = await client.query(
                `SELECT ${INCOME_CATEGORY_COLUMNS}
                 FROM public.income_categories
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedCategoryId]
            );
            const target = rows[0];

            if (!target) {
                throw new AppError('Kategori pemasukan tidak ditemukan.', 404);
            }

            if (Number(target.version) !== expectedVersion) {
                throw new AppError(
                    'Data kategori pemasukan telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            if (
                requestedIncomeClass !== undefined &&
                requestedIncomeClass !== target.income_class
            ) {
                const { rows: [refRow] } = await client.query(
                    `SELECT EXISTS (
                        SELECT 1
                        FROM public.incomes
                        WHERE category_id = $1
                     ) AS is_referenced`,
                    [normalizedCategoryId]
                );

                if (refRow && refRow.is_referenced) {
                    throw new AppError(
                        'Kategori pemasukan sudah digunakan pada transaksi pemasukan sehingga income_class tidak dapat diubah. Buat kategori pemasukan baru sebagai gantinya.',
                        409
                    );
                }
            }

            const nextName = requestedName !== undefined ? requestedName : target.name;
            const nextIncomeClass =
                requestedIncomeClass !== undefined ? requestedIncomeClass : target.income_class;
            const nextIsActive =
                requestedIsActive !== undefined ? requestedIsActive : target.is_active;

            if (
                nextName === target.name &&
                nextIncomeClass === target.income_class &&
                nextIsActive === target.is_active
            ) {
                throw new AppError(
                    'Tidak ada perubahan data kategori pemasukan yang disimpan.',
                    400
                );
            }

            const { rows: [updated] } = await client.query(
                `UPDATE public.income_categories
                 SET name = $1,
                     income_class = $2,
                     is_active = $3,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $4
                 RETURNING ${INCOME_CATEGORY_COLUMNS}`,
                [nextName, nextIncomeClass, nextIsActive, normalizedCategoryId]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'INCOME_CATEGORY_UPDATED',
                entityType: 'INCOME_CATEGORY',
                entityId: updated.id,
                beforeData: buildIncomeCategoryAuditSnapshot(target),
                afterData: buildIncomeCategoryAuditSnapshot(updated),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatIncomeCategory(updated);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFinanceCategoryError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function listExpenseCategories({
        page = DEFAULT_PAGE,
        limit = DEFAULT_LIMIT,
        isActive,
        reportTreatment,
        search,
        sortBy = 'name',
        sortOrder = 'ASC',
    } = {}) {
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa angka bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
            throw new AppError(`Parameter limit wajib berupa angka bulat 1-${MAX_LIMIT}.`, 400);
        }
        if (isActive !== undefined && typeof isActive !== 'boolean') {
            throw new AppError('Parameter is_active wajib berupa boolean.', 400);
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

        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: EXPENSE_CATEGORY_SORT_MAP,
            defaultSortBy: 'name',
            defaultSortOrder: 'ASC',
            tieBreakerSql: 'id ASC',
        });

        const conditions = [];
        const params = [];

        if (isActive !== undefined) {
            params.push(isActive);
            conditions.push(`is_active = $${params.length}`);
        }
        if (reportTreatment === 'UNCLASSIFIED') {
            conditions.push('report_treatment IS NULL');
        } else if (reportTreatment !== undefined) {
            params.push(reportTreatment);
            conditions.push(`report_treatment = $${params.length}`);
        }
        if (typeof search === 'string' && search.trim()) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            conditions.push(`name ILIKE $${params.length} ESCAPE '\\'`);
        }

        const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const countResult = await db.query(
            `SELECT COUNT(*)::int AS total
             FROM public.expense_categories
             ${whereSql}`,
            params
        );
        const total = countResult.rows[0] ? countResult.rows[0].total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];
        const { rows } = await db.query(
            `SELECT ${EXPENSE_CATEGORY_COLUMNS}
             FROM public.expense_categories
             ${whereSql}
             ORDER BY ${orderClause}
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            dataParams
        );

        return {
            expense_categories: rows.map(formatExpenseCategory),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getExpenseCategoryById(categoryId) {
        if (!isValidUuid(categoryId)) {
            throw new AppError('Format ID kategori pengeluaran harus berupa UUID yang valid.', 400);
        }

        const { rows } = await db.query(
            `SELECT ${EXPENSE_CATEGORY_COLUMNS}
             FROM public.expense_categories
             WHERE id = $1`,
            [normalizeUuid(categoryId)]
        );
        const category = rows[0];
        if (!category) {
            throw new AppError('Kategori pengeluaran tidak ditemukan.', 404);
        }

        return formatExpenseCategory(category);
    }

    async function createExpenseCategory({ actorId, actorSessionId, data }) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data kategori pengeluaran wajib diisi.', 400);
        }

        const name = normalizeRequiredName(data.name, 'Nama kategori pengeluaran');
        const reportTreatment = hasOwn(data, 'report_treatment')
            ? validateNullableReportTreatment(data.report_treatment)
            : null;
        const isActive = hasOwn(data, 'is_active')
            ? validateStrictBoolean(data.is_active)
            : true;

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

            const { rows: [inserted] } = await client.query(
                `INSERT INTO public.expense_categories (name, report_treatment, is_active)
                 VALUES ($1, $2, $3)
                 RETURNING ${EXPENSE_CATEGORY_COLUMNS}`,
                [name, reportTreatment, isActive]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'EXPENSE_CATEGORY_CREATED',
                entityType: 'EXPENSE_CATEGORY',
                entityId: inserted.id,
                beforeData: null,
                afterData: buildExpenseCategoryAuditSnapshot(inserted),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatExpenseCategory(inserted);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFinanceCategoryError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function updateExpenseCategory({ actorId, actorSessionId, categoryId, data }) {
        if (!isValidUuid(categoryId)) {
            throw new AppError('Format ID kategori pengeluaran harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pembaruan kategori pengeluaran wajib diisi.', 400);
        }

        const expectedVersion = validateVersion(data.version);
        const hasName = hasOwn(data, 'name');
        const hasReportTreatment = hasOwn(data, 'report_treatment');
        const hasIsActive = hasOwn(data, 'is_active');

        if (!hasName && !hasReportTreatment && !hasIsActive) {
            throw new AppError(
                'Minimal satu field (name, report_treatment, atau is_active) wajib diisi.',
                400
            );
        }

        const requestedName = hasName
            ? normalizeRequiredName(data.name, 'Nama kategori pengeluaran')
            : undefined;
        const requestedReportTreatment = hasReportTreatment
            ? validateNullableReportTreatment(data.report_treatment)
            : undefined;
        const requestedIsActive = hasIsActive
            ? validateStrictBoolean(data.is_active)
            : undefined;

        const normalizedCategoryId = normalizeUuid(categoryId);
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

            const { rows } = await client.query(
                `SELECT ${EXPENSE_CATEGORY_COLUMNS}
                 FROM public.expense_categories
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedCategoryId]
            );
            const target = rows[0];

            if (!target) {
                throw new AppError('Kategori pengeluaran tidak ditemukan.', 404);
            }

            if (Number(target.version) !== expectedVersion) {
                throw new AppError(
                    'Data kategori pengeluaran telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const nextName = requestedName !== undefined ? requestedName : target.name;
            const nextReportTreatment = hasReportTreatment
                ? requestedReportTreatment
                : target.report_treatment ?? null;
            const nextIsActive =
                requestedIsActive !== undefined ? requestedIsActive : target.is_active;

            if (
                nextName === target.name &&
                nextReportTreatment === (target.report_treatment ?? null) &&
                nextIsActive === target.is_active
            ) {
                throw new AppError(
                    'Tidak ada perubahan data kategori pengeluaran yang disimpan.',
                    400
                );
            }

            const { rows: [updated] } = await client.query(
                `UPDATE public.expense_categories
                 SET name = $1,
                     report_treatment = $2,
                     is_active = $3,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $4
                 RETURNING ${EXPENSE_CATEGORY_COLUMNS}`,
                [nextName, nextReportTreatment, nextIsActive, normalizedCategoryId]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'EXPENSE_CATEGORY_UPDATED',
                entityType: 'EXPENSE_CATEGORY',
                entityId: updated.id,
                beforeData: buildExpenseCategoryAuditSnapshot(target),
                afterData: buildExpenseCategoryAuditSnapshot(updated),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatExpenseCategory(updated);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFinanceCategoryError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    return {
        listIncomeCategories,
        getIncomeCategoryById,
        createIncomeCategory,
        updateIncomeCategory,
        listExpenseCategories,
        getExpenseCategoryById,
        createExpenseCategory,
        updateExpenseCategory,
    };
}

module.exports = {
    createFinanceCategoryService,
};
