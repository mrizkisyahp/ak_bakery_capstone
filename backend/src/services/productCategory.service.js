const defaultDb = require('../config/db');
const { createAuditService } = require('./audit.service');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const {
    normalizeUuid,
    isValidUuid,
    escapeLikePattern,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');

const CATEGORY_COLUMNS = 'version, id, name, is_active, created_at, updated_at';

const CATEGORY_SORT_COLUMNS = Object.freeze({
    name: 'name',
    created_at: 'created_at',
    updated_at: 'updated_at',
});

function formatCategory(row) {
    return {
        id: row.id,
        name: row.name,
        is_active: row.is_active,
        version: Number(row.version),
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function normalizeRequiredName(rawName, label = 'Nama kategori produk') {
    if (typeof rawName !== 'string') {
        throw new AppError(`${label} wajib berupa teks.`, 400);
    }
    const trimmed = rawName.trim();
    if (trimmed.length === 0) {
        throw new AppError(`${label} wajib diisi.`, 400);
    }
    return trimmed;
}

function buildCategoryAuditSnapshot(row) {
    return {
        name: row.name,
        is_active: row.is_active,
        version: Number(row.version),
    };
}

function mapPgCategoryError(error) {
    if (!error) return error;

    if (error.code === '23505') {
        if (error.constraint === 'uq_product_categories_name_ci') {
            return new AppError('Nama kategori produk sudah digunakan.', 409);
        }
        return new AppError('Data kategori produk bentrok dengan data yang sudah ada.', 409);
    }

    if (error.code === '23503') {
        return new AppError(
            'Kategori produk masih digunakan oleh produk dan tidak dapat dihapus. Nonaktifkan kategori sebagai gantinya.',
            409
        );
    }

    if (error.code === '23514') {
        return new AppError('Data kategori produk tidak memenuhi aturan validasi.', 400);
    }

    return error;
}

function createProductCategoryService({
    db = defaultDb,
    auditService = createAuditService({ db }),
} = {}) {
    async function listCategories({
        page = 1,
        limit = 20,
        isActive,
        search,
        sortBy = 'name',
        sortOrder = 'ASC',
    } = {}) {
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa bilangan bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new AppError('Parameter limit wajib berupa bilangan bulat 1-100.', 400);
        }
        if (isActive !== undefined && typeof isActive !== 'boolean') {
            throw new AppError('Parameter is_active wajib berupa boolean.', 400);
        }

        const normalizedDir = String(sortOrder || 'ASC').toUpperCase();
        const sort = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: CATEGORY_SORT_COLUMNS,
            defaultSortBy: 'name',
            defaultSortOrder: 'ASC',
            tieBreakerSql: normalizedDir === 'ASC' ? 'id ASC' : 'id DESC',
        });

        const conditions = [];
        const params = [];

        if (isActive !== undefined) {
            params.push(isActive);
            conditions.push(`is_active = $${params.length}`);
        }

        if (typeof search === 'string' && search.trim().length > 0) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            conditions.push(`name ILIKE $${params.length} ESCAPE '\\'`);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const countSql = `SELECT count(*)::int AS total FROM public.product_categories ${whereClause}`;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];
        const listSql = `
            SELECT ${CATEGORY_COLUMNS}
            FROM public.product_categories
            ${whereClause}
            ORDER BY ${sort.orderClause}
            LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
        `;

        const { rows } = await db.query(listSql, dataParams);

        return {
            categories: rows.map(formatCategory),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getCategoryById(categoryId) {
        if (!isValidUuid(categoryId)) {
            throw new AppError('Format ID kategori produk harus berupa UUID yang valid.', 400);
        }

        const normalizedCategoryId = normalizeUuid(categoryId);
        const { rows } = await db.query(
            `SELECT ${CATEGORY_COLUMNS}
             FROM public.product_categories
             WHERE id = $1`,
            [normalizedCategoryId]
        );

        const category = rows[0];
        if (!category) {
            throw new AppError('Kategori produk tidak ditemukan.', 404);
        }

        return formatCategory(category);
    }

    async function createCategory({ actorId, actorSessionId, data }) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data kategori produk wajib diisi.', 400);
        }

        const categoryName = normalizeRequiredName(data.name, 'Nama kategori produk');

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

            const isActive = data.is_active !== undefined ? data.is_active : true;
            const { rows: [inserted] } = await client.query(
                `INSERT INTO public.product_categories (name, is_active)
                 VALUES ($1, $2)
                 RETURNING ${CATEGORY_COLUMNS}`,
                [categoryName, isActive]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'PRODUCT_CATEGORY_CREATED',
                entityType: 'PRODUCT_CATEGORY',
                entityId: inserted.id,
                beforeData: null,
                afterData: buildCategoryAuditSnapshot(inserted),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatCategory(inserted);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgCategoryError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function updateCategory({ actorId, actorSessionId, categoryId, data }) {
        if (!isValidUuid(categoryId)) {
            throw new AppError('Format ID kategori produk harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pembaruan kategori produk wajib diisi.', 400);
        }

        const requestedName =
            data.name !== undefined
                ? normalizeRequiredName(data.name, 'Nama kategori produk')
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
                `SELECT ${CATEGORY_COLUMNS}
                 FROM public.product_categories
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedCategoryId]
            );
            const target = rows[0];

            if (!target) {
                throw new AppError('Kategori produk tidak ditemukan.', 404);
            }

            if (data.version === undefined || String(target.version) !== String(data.version)) {
                throw new AppError(
                    'Data kategori produk telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const nextName = requestedName !== undefined ? requestedName : target.name;
            const nextIsActive = data.is_active !== undefined ? data.is_active : target.is_active;

            const { rows: [updated] } = await client.query(
                `UPDATE public.product_categories
                 SET name = $1,
                     is_active = $2,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $3
                 RETURNING ${CATEGORY_COLUMNS}`,
                [nextName, nextIsActive, normalizedCategoryId]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'PRODUCT_CATEGORY_UPDATED',
                entityType: 'PRODUCT_CATEGORY',
                entityId: updated.id,
                beforeData: buildCategoryAuditSnapshot(target),
                afterData: buildCategoryAuditSnapshot(updated),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatCategory(updated);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgCategoryError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function deleteCategory({ actorId, actorSessionId, categoryId }) {
        if (!isValidUuid(categoryId)) {
            throw new AppError('Format ID kategori produk harus berupa UUID yang valid.', 400);
        }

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
                `SELECT ${CATEGORY_COLUMNS}
                 FROM public.product_categories
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedCategoryId]
            );
            const target = rows[0];

            if (!target) {
                throw new AppError('Kategori produk tidak ditemukan.', 404);
            }

            await client.query(
                `DELETE FROM public.product_categories
                 WHERE id = $1`,
                [normalizedCategoryId]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'PRODUCT_CATEGORY_DELETED',
                entityType: 'PRODUCT_CATEGORY',
                entityId: target.id,
                beforeData: buildCategoryAuditSnapshot(target),
                afterData: null,
            });

            await client.query('COMMIT');
            inTransaction = false;

            return { deleted_id: target.id };
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgCategoryError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    return {
        listCategories,
        getCategoryById,
        createCategory,
        updateCategory,
        deleteCategory,
    };
}

module.exports = {
    createProductCategoryService,
};
