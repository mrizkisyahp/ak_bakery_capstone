const defaultDb = require('../config/db');
const { createAuditService } = require('./audit.service');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const { parseNonNegativeMoney } = require('../utils/money.util');
const {
    normalizeUuid,
    isValidUuid,
    escapeLikePattern,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');

const SUPERADMIN_ONLY_PRODUCT_FIELDS = Object.freeze([
    'product_category_id',
    'product_code',
    'name',
    'retail_price',
    'hpp',
    'is_active',
    'can_sell_individually',
]);

const PRODUCT_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{0,31}$/;

const ADMIN_ALLOWED_PRODUCT_FIELDS = Object.freeze([
    'description',
    'composition',
    'is_published',
]);

const PRODUCT_OWNER_COLUMNS = `
    p.version,
    p.id,
    p.product_category_id,
    c.name AS category_name,
    c.is_active AS category_is_active,
    p.product_code,
    p.name,
    p.retail_price,
    p.hpp,
    p.is_active,
    p.can_sell_individually,
    p.description,
    p.composition,
    p.is_published,
    p.created_at,
    p.updated_at
`;

const PRODUCT_CMS_COLUMNS = `
    p.version,
    p.id,
    p.product_category_id,
    c.name AS category_name,
    c.is_active AS category_is_active,
    p.product_code,
    p.name,
    p.retail_price,
    p.is_active,
    p.can_sell_individually,
    p.description,
    p.composition,
    p.is_published,
    p.created_at,
    p.updated_at
`;

const PRODUCT_SORT_COLUMNS = Object.freeze({
    name: 'p.name',
    retail_price: 'p.retail_price',
    created_at: 'p.created_at',
    updated_at: 'p.updated_at',
});

function formatProductForOwner(row) {
    return {
        id: row.id,
        product_category_id: row.product_category_id,
        category_name: row.category_name,
        category_is_active: row.category_is_active,
        product_code: row.product_code ?? null,
        name: row.name,
        retail_price: String(row.retail_price),
        hpp: String(row.hpp),
        is_active: row.is_active,
        can_sell_individually: row.can_sell_individually,
        description: row.description,
        composition: row.composition,
        is_published: row.is_published,
        primary_image_url: row.primary_image_url ?? null,
        version: Number(row.version),
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function formatProductForCms(row) {
    return {
        id: row.id,
        product_category_id: row.product_category_id,
        category_name: row.category_name,
        category_is_active: row.category_is_active,
        product_code: row.product_code ?? null,
        name: row.name,
        retail_price: String(row.retail_price),
        is_active: row.is_active,
        can_sell_individually: row.can_sell_individually,
        description: row.description,
        composition: row.composition,
        is_published: row.is_published,
        primary_image_url: row.primary_image_url ?? null,
        version: Number(row.version),
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function buildOwnerAuditSnapshot(row) {
    return {
        product_category_id: row.product_category_id,
        product_code: row.product_code ?? null,
        name: row.name,
        retail_price: String(row.retail_price),
        hpp: String(row.hpp),
        is_active: row.is_active,
        can_sell_individually: row.can_sell_individually,
        description: row.description,
        composition: row.composition,
        is_published: row.is_published,
        version: Number(row.version),
    };
}

function buildCmsAuditSnapshot(row) {
    return {
        description: row.description,
        composition: row.composition,
        is_published: row.is_published,
        version: Number(row.version),
    };
}

function mapPgProductError(error) {
    if (!error) return error;

    if (error.code === '23505') {
        if (error.constraint === 'uq_products_product_code_ci') {
            return new AppError('Kode produk (product_code) sudah digunakan oleh produk lain.', 409);
        }
        return new AppError('Data produk duplikat.', 409);
    }

    if (error.code === '23503') {
        return new AppError('Referensi kategori produk atau pengguna tidak valid.', 400);
    }

    if (error.code === '23514') {
        return new AppError('Data produk tidak memenuhi aturan validasi.', 400);
    }

    if (error.code === '22023') {
        return new AppError('Actor transaksi tidak valid saat mencatat histori harga produk.', 400);
    }

    return error;
}

function normalizeRequiredProductName(rawName) {
    if (typeof rawName !== 'string') {
        throw new AppError('Nama produk wajib berupa teks.', 400);
    }
    const trimmed = rawName.trim();
    if (trimmed.length === 0) {
        throw new AppError('Nama produk wajib diisi.', 400);
    }
    return trimmed;
}

function normalizeOptionalProductCode(rawCode) {
    if (rawCode === undefined || rawCode === null) {
        return null;
    }
    if (typeof rawCode !== 'string') {
        throw new AppError('Kode produk (product_code) wajib berupa teks atau null.', 400);
    }
    const trimmed = rawCode.trim();
    if (trimmed.length === 0) {
        return null;
    }
    const normalized = trimmed.toUpperCase();
    if (!PRODUCT_CODE_REGEX.test(normalized)) {
        throw new AppError(
            'Kode produk (product_code) harus 1-32 karakter alfanumerik (A-Z, 0-9, -, _) diawali huruf atau angka, contoh P001.',
            400
        );
    }
    return normalized;
}

function assertAuthorizedReadRole(actorRole) {
    if (actorRole !== 'SUPERADMIN' && actorRole !== 'ADMIN') {
        throw new AppError('Anda tidak memiliki izin untuk mengakses resource ini.', 403);
    }
}

function createProductService({
    db = defaultDb,
    auditService = createAuditService({ db }),
} = {}) {
    async function listProducts({
        actorRole,
        page = 1,
        limit = 20,
        productCategoryId,
        isActive,
        canSellIndividually,
        isPublished,
        search,
        sortBy = 'name',
        sortOrder = 'ASC',
    } = {}) {
        assertAuthorizedReadRole(actorRole);

        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa bilangan bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new AppError('Parameter limit wajib berupa bilangan bulat 1-100.', 400);
        }
        if (productCategoryId !== undefined && !isValidUuid(productCategoryId)) {
            throw new AppError('Format product_category_id harus berupa UUID yang valid.', 400);
        }
        for (const [key, val] of [
            ['is_active', isActive],
            ['can_sell_individually', canSellIndividually],
            ['is_published', isPublished],
        ]) {
            if (val !== undefined && typeof val !== 'boolean') {
                throw new AppError(`Parameter ${key} wajib berupa boolean.`, 400);
            }
        }

        const normalizedDir = String(sortOrder || 'ASC').toUpperCase();
        const sort = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: PRODUCT_SORT_COLUMNS,
            defaultSortBy: 'name',
            defaultSortOrder: 'ASC',
            tieBreakerSql: normalizedDir === 'ASC' ? 'p.id ASC' : 'p.id DESC',
        });

        const conditions = [];
        const params = [];

        if (productCategoryId !== undefined) {
            params.push(normalizeUuid(productCategoryId));
            conditions.push(`p.product_category_id = $${params.length}`);
        }

        if (isActive !== undefined) {
            params.push(isActive);
            conditions.push(`p.is_active = $${params.length}`);
        }

        if (canSellIndividually !== undefined) {
            params.push(canSellIndividually);
            conditions.push(`p.can_sell_individually = $${params.length}`);
        }

        if (isPublished !== undefined) {
            params.push(isPublished);
            conditions.push(`p.is_published = $${params.length}`);
        }

        if (typeof search === 'string' && search.trim().length > 0) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            const pIdx = params.length;
            conditions.push(
                `(p.name ILIKE $${pIdx} ESCAPE '\\' OR COALESCE(p.product_code, '') ILIKE $${pIdx} ESCAPE '\\' OR COALESCE(p.description, '') ILIKE $${pIdx} ESCAPE '\\')`
            );
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const countSql = `SELECT count(*)::int AS total FROM public.products p ${whereClause}`;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const isOwner = actorRole === 'SUPERADMIN';
        const selectColumns = isOwner ? PRODUCT_OWNER_COLUMNS : PRODUCT_CMS_COLUMNS;
        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];

        const listSql = `
            SELECT ${selectColumns}, pi_primary.url AS primary_image_url
            FROM public.products p
            INNER JOIN public.product_categories c ON c.id = p.product_category_id
            LEFT JOIN LATERAL (
                SELECT pi.url
                FROM public.product_images pi
                WHERE pi.product_id = p.id
                ORDER BY pi.is_primary DESC, pi.position ASC, pi.id ASC
                LIMIT 1
            ) pi_primary ON true
            ${whereClause}
            ORDER BY ${sort.orderClause}
            LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
        `;

        const { rows } = await db.query(listSql, dataParams);
        const formatter = isOwner ? formatProductForOwner : formatProductForCms;

        return {
            products: rows.map(formatter),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getProductById({ actorRole, productId } = {}) {
        assertAuthorizedReadRole(actorRole);

        if (!isValidUuid(productId)) {
            throw new AppError('Format ID produk harus berupa UUID yang valid.', 400);
        }

        const isOwner = actorRole === 'SUPERADMIN';
        const selectColumns = isOwner ? PRODUCT_OWNER_COLUMNS : PRODUCT_CMS_COLUMNS;
        const normalizedProductId = normalizeUuid(productId);

        const { rows } = await db.query(
            `SELECT ${selectColumns}, pi_primary.url AS primary_image_url
             FROM public.products p
             INNER JOIN public.product_categories c ON c.id = p.product_category_id
             LEFT JOIN LATERAL (
                 SELECT pi.url
                 FROM public.product_images pi
                 WHERE pi.product_id = p.id
                 ORDER BY pi.is_primary DESC, pi.position ASC, pi.id ASC
                 LIMIT 1
             ) pi_primary ON true
             WHERE p.id = $1`,
            [normalizedProductId]
        );

        const product = rows[0];
        if (!product) {
            throw new AppError('Produk tidak ditemukan.', 404);
        }

        return isOwner ? formatProductForOwner(product) : formatProductForCms(product);
    }

    async function createProduct({ actorId, actorSessionId, data }) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data produk wajib diisi.', 400);
        }
        if (!isValidUuid(data.product_category_id)) {
            throw new AppError('Format ID kategori produk harus berupa UUID yang valid.', 400);
        }

        const productName = normalizeRequiredProductName(data.name);
        const productCode = normalizeOptionalProductCode(data.product_code);
        const categoryId = normalizeUuid(data.product_category_id);
        const retailPrice = parseNonNegativeMoney(data.retail_price, 'Harga jual (retail_price)');
        const hpp = parseNonNegativeMoney(data.hpp, 'HPP');
        const isActive = data.is_active !== undefined ? data.is_active : true;
        const canSellIndividually =
            data.can_sell_individually !== undefined ? data.can_sell_individually : true;
        const description = data.description !== undefined ? data.description : null;
        const composition = data.composition !== undefined ? data.composition : null;
        const isPublished = data.is_published !== undefined ? data.is_published : false;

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

            const { rows: catRows } = await client.query(
                `SELECT id, name, is_active
                 FROM public.product_categories
                 WHERE id = $1
                 FOR SHARE`,
                [categoryId]
            );
            const category = catRows[0];

            if (!category) {
                throw new AppError('Kategori produk tidak ditemukan.', 404);
            }

            if (!category.is_active) {
                throw new AppError(
                    'Kategori produk tidak aktif dan tidak dapat digunakan untuk produk baru.',
                    400
                );
            }

            await client.query("SELECT set_config('app.current_actor_id', $1, true)", [actor.id]);

            const { rows: [inserted] } = await client.query(
                `INSERT INTO public.products (
                    product_category_id,
                    product_code,
                    name,
                    retail_price,
                    hpp,
                    is_active,
                    can_sell_individually,
                    description,
                    composition,
                    is_published
                 )
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                 RETURNING
                    version, id, product_category_id, product_code, name, retail_price, hpp,
                    is_active, can_sell_individually, description, composition,
                    is_published, created_at, updated_at`,
                [
                    categoryId,
                    productCode,
                    productName,
                    retailPrice,
                    hpp,
                    isActive,
                    canSellIndividually,
                    description,
                    composition,
                    isPublished,
                ]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'PRODUCT_CREATED',
                entityType: 'PRODUCT',
                entityId: inserted.id,
                beforeData: null,
                afterData: buildOwnerAuditSnapshot(inserted),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatProductForOwner({
                ...inserted,
                category_name: category.name,
                category_is_active: category.is_active,
            });
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgProductError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function updateProduct({ actorId, actorSessionId, productId, data }) {
        if (!isValidUuid(productId)) {
            throw new AppError('Format ID produk harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pembaruan produk wajib diisi.', 400);
        }

        const normalizedProductId = normalizeUuid(productId);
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
                allowedRoles: ['SUPERADMIN', 'ADMIN'],
            });

            if (actor.role === 'ADMIN') {
                const forbiddenField = SUPERADMIN_ONLY_PRODUCT_FIELDS.find((field) =>
                    Object.prototype.hasOwnProperty.call(data, field) && data[field] !== undefined
                );
                if (forbiddenField) {
                    throw new AppError(
                        'Role ADMIN tidak diizinkan mengubah field master produk, harga, atau HPP.',
                        403
                    );
                }

                const { rows: targetRows } = await client.query(
                    `SELECT
                        version, id, product_category_id, product_code, name, retail_price,
                        is_active, can_sell_individually, description, composition,
                        is_published, created_at, updated_at
                     FROM public.products
                     WHERE id = $1
                     FOR UPDATE`,
                    [normalizedProductId]
                );
                const target = targetRows[0];

                if (!target) {
                    throw new AppError('Produk tidak ditemukan.', 404);
                }

                if (data.version === undefined || String(target.version) !== String(data.version)) {
                    throw new AppError(
                        'Data produk telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                        409,
                        'STALE_VERSION'
                    );
                }

                const nextDescription =
                    data.description !== undefined ? data.description : target.description;
                const nextComposition =
                    data.composition !== undefined ? data.composition : target.composition;
                const nextIsPublished =
                    data.is_published !== undefined ? data.is_published : target.is_published;

                const { rows: [updated] } = await client.query(
                    `UPDATE public.products
                     SET description = $1,
                         composition = $2,
                         is_published = $3,
                         version = version + 1,
                         updated_at = now()
                     WHERE id = $4
                     RETURNING
                        version, id, product_category_id, product_code, name, retail_price,
                        is_active, can_sell_individually, description, composition,
                        is_published, created_at, updated_at`,
                    [nextDescription, nextComposition, nextIsPublished, normalizedProductId]
                );

                const { rows: [category] } = await client.query(
                    `SELECT name AS category_name, is_active AS category_is_active
                     FROM public.product_categories
                     WHERE id = $1`,
                    [updated.product_category_id]
                );

                await auditService.recordAuditLog(client, {
                    actorId: actor.id,
                    action: 'PRODUCT_CMS_UPDATED',
                    entityType: 'PRODUCT',
                    entityId: updated.id,
                    beforeData: buildCmsAuditSnapshot(target),
                    afterData: buildCmsAuditSnapshot(updated),
                });

                const { rows: [cmsImg] } = await client.query(
                    `SELECT url
                     FROM public.product_images
                     WHERE product_id = $1
                     ORDER BY is_primary DESC, position ASC, id ASC
                     LIMIT 1`,
                    [updated.id]
                );

                await client.query('COMMIT');
                inTransaction = false;

                return formatProductForCms({
                    ...updated,
                    category_name: category ? category.category_name : null,
                    category_is_active: category ? category.category_is_active : null,
                    primary_image_url: cmsImg ? cmsImg.url : null,
                });
            }

            const { rows: targetRows } = await client.query(
                `SELECT
                    version, id, product_category_id, product_code, name, retail_price, hpp,
                    is_active, can_sell_individually, description, composition,
                    is_published, created_at, updated_at
                 FROM public.products
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedProductId]
            );
            const target = targetRows[0];

            if (!target) {
                throw new AppError('Produk tidak ditemukan.', 404);
            }

            if (data.version === undefined || String(target.version) !== String(data.version)) {
                throw new AppError(
                    'Data produk telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            let nextCategoryId = normalizeUuid(target.product_category_id);
            let categoryInfo;

            if (data.product_category_id !== undefined) {
                if (!isValidUuid(data.product_category_id)) {
                    throw new AppError('Format ID kategori produk harus berupa UUID yang valid.', 400);
                }
                const requestedCategoryId = normalizeUuid(data.product_category_id);

                if (requestedCategoryId !== nextCategoryId) {
                    const { rows: newCatRows } = await client.query(
                        `SELECT id, name, is_active
                         FROM public.product_categories
                         WHERE id = $1
                         FOR SHARE`,
                        [requestedCategoryId]
                    );
                    const newCat = newCatRows[0];

                    if (!newCat) {
                        throw new AppError('Kategori produk tidak ditemukan.', 404);
                    }
                    if (!newCat.is_active) {
                        throw new AppError(
                            'Kategori produk tujuan tidak aktif dan tidak dapat dipilih.',
                            400
                        );
                    }

                    nextCategoryId = requestedCategoryId;
                    categoryInfo = {
                        category_name: newCat.name,
                        category_is_active: newCat.is_active,
                    };
                }
            }

            if (!categoryInfo) {
                const { rows: [existingCat] } = await client.query(
                    `SELECT name AS category_name, is_active AS category_is_active
                     FROM public.product_categories
                     WHERE id = $1`,
                    [nextCategoryId]
                );
                categoryInfo = existingCat || { category_name: null, category_is_active: null };
            }

            const nextProductCode =
                data.product_code !== undefined
                    ? normalizeOptionalProductCode(data.product_code)
                    : target.product_code;
            const nextName =
                data.name !== undefined ? normalizeRequiredProductName(data.name) : target.name;
            const nextRetailPrice =
                data.retail_price !== undefined
                    ? parseNonNegativeMoney(data.retail_price, 'Harga jual (retail_price)')
                    : target.retail_price;
            const nextHpp =
                data.hpp !== undefined ? parseNonNegativeMoney(data.hpp, 'HPP') : target.hpp;
            const nextIsActive = data.is_active !== undefined ? data.is_active : target.is_active;
            const nextCanSellIndividually =
                data.can_sell_individually !== undefined
                    ? data.can_sell_individually
                    : target.can_sell_individually;
            const nextDescription =
                data.description !== undefined ? data.description : target.description;
            const nextComposition =
                data.composition !== undefined ? data.composition : target.composition;
            const nextIsPublished =
                data.is_published !== undefined ? data.is_published : target.is_published;

            await client.query("SELECT set_config('app.current_actor_id', $1, true)", [actor.id]);

            const { rows: [updated] } = await client.query(
                `UPDATE public.products
                 SET product_category_id = $1,
                     product_code = $2,
                     name = $3,
                     retail_price = $4,
                     hpp = $5,
                     is_active = $6,
                     can_sell_individually = $7,
                     description = $8,
                     composition = $9,
                     is_published = $10,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $11
                 RETURNING
                    version, id, product_category_id, product_code, name, retail_price, hpp,
                    is_active, can_sell_individually, description, composition,
                    is_published, created_at, updated_at`,
                [
                    nextCategoryId,
                    nextProductCode,
                    nextName,
                    nextRetailPrice,
                    nextHpp,
                    nextIsActive,
                    nextCanSellIndividually,
                    nextDescription,
                    nextComposition,
                    nextIsPublished,
                    normalizedProductId,
                ]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'PRODUCT_UPDATED',
                entityType: 'PRODUCT',
                entityId: updated.id,
                beforeData: buildOwnerAuditSnapshot(target),
                afterData: buildOwnerAuditSnapshot(updated),
            });

            const { rows: [ownerImg] } = await client.query(
                `SELECT url
                 FROM public.product_images
                 WHERE product_id = $1
                 ORDER BY is_primary DESC, position ASC, id ASC
                 LIMIT 1`,
                [updated.id]
            );

            await client.query('COMMIT');
            inTransaction = false;

            return formatProductForOwner({
                ...updated,
                category_name: categoryInfo.category_name,
                category_is_active: categoryInfo.category_is_active,
                primary_image_url: ownerImg ? ownerImg.url : null,
            });
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgProductError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    return {
        listProducts,
        getProductById,
        createProduct,
        updateProduct,
    };
}

module.exports = {
    SUPERADMIN_ONLY_PRODUCT_FIELDS,
    ADMIN_ALLOWED_PRODUCT_FIELDS,
    createProductService,
};
