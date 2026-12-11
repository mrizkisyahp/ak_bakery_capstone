const defaultDb = require('../config/db');
const { computeSuggestedRetailPrice } = require('./snackbox.service');
const AppError = require('../utils/appError');
const {
    normalizeUuid,
    isValidUuid,
    escapeLikePattern,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');

const PUBLIC_PRODUCT_SORT_COLUMNS = Object.freeze({
    name: 'p.name',
    retail_price: 'p.retail_price',
});

const PUBLIC_SNACKBOX_SORT_COLUMNS = Object.freeze({
    name: 's.name',
    created_at: 's.created_at',
});

const PUBLIC_SNACKBOX_ITEM_SORT_COLUMNS = Object.freeze({
    name: 'p.name',
});

const PUBLIC_PRODUCT_WHERE = `
    p.is_active = true
    AND p.is_published = true
    AND p.can_sell_individually = true
`;

const PUBLIC_SNACKBOX_ITEM_WHERE = `
    p.is_active = true
    AND p.is_published = true
    AND (
        p.can_sell_individually = false
        OR EXISTS (
            SELECT 1
            FROM public.snackbox_items si
            INNER JOIN public.snackboxes s ON s.id = si.snackbox_id
            WHERE si.product_id = p.id
              AND s.is_active = true
              AND s.is_published = true
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.snackbox_items si2
                  INNER JOIN public.products p2 ON p2.id = si2.product_id
                  WHERE si2.snackbox_id = s.id
                    AND p2.is_active = false
              )
        )
    )
`;

const PUBLIC_SNACKBOX_WHERE = `
    s.is_active = true
    AND s.is_published = true
    AND EXISTS (
        SELECT 1
        FROM public.snackbox_items si
        WHERE si.snackbox_id = s.id
    )
    AND NOT EXISTS (
        SELECT 1
        FROM public.snackbox_items si
        INNER JOIN public.products p ON p.id = si.product_id
        WHERE si.snackbox_id = s.id
          AND p.is_active = false
    )
`;

function formatPublicImage(row) {
    return {
        id: row.id,
        url: row.url,
        position: Number(row.position),
        is_primary: row.is_primary,
    };
}

function formatPublicProduct(row, images) {
    const primary = images.find((img) => img.is_primary) || images[0] || null;
    return {
        id: row.id,
        category_id: row.category_id,
        category_name: row.category_name,
        name: row.name,
        retail_price: String(row.retail_price),
        description: row.description,
        composition: row.composition,
        primary_image_url: primary ? primary.url : null,
        images,
    };
}

function formatPublicSnackboxItem(row, images) {
    const primary = images.find((img) => img.is_primary) || images[0] || null;
    return {
        id: row.id,
        category_id: row.category_id,
        category_name: row.category_name,
        name: row.name,
        description: row.description,
        composition: row.composition,
        primary_image_url: primary ? primary.url : null,
        images,
    };
}

function formatPublicSnackbox(row, items, images) {
    const primary = images.find((img) => img.is_primary) || images[0] || null;
    return {
        id: row.id,
        name: row.name,
        description: row.description,
        suggested_retail_price: computeSuggestedRetailPrice(items),
        primary_image_url: primary ? primary.url : null,
        images,
        items: items.map((item) => ({
            product_id: item.product_id,
            product_name: item.product_name,
            quantity: Number(item.quantity),
        })),
    };
}

async function loadPublicImagesMap(db, { imageTable, fkColumn, parentIds }) {
    const grouped = new Map();
    if (parentIds.length === 0) {
        return grouped;
    }

    const { rows } = await db.query(
        `SELECT id, ${fkColumn} AS parent_id, url, position, is_primary
         FROM ${imageTable}
         WHERE ${fkColumn} = ANY($1::uuid[])
         ORDER BY is_primary DESC, position ASC, id ASC`,
        [parentIds]
    );

    for (const row of rows) {
        if (!grouped.has(row.parent_id)) {
            grouped.set(row.parent_id, []);
        }
        grouped.get(row.parent_id).push(formatPublicImage(row));
    }

    return grouped;
}

async function loadPublicSnackboxItemsMap(db, snackboxIds) {
    const grouped = new Map();
    if (snackboxIds.length === 0) {
        return grouped;
    }

    const { rows } = await db.query(
        `SELECT
            si.snackbox_id,
            si.product_id,
            si.quantity,
            p.name AS product_name,
            p.retail_price AS product_retail_price
         FROM public.snackbox_items si
         INNER JOIN public.products p ON p.id = si.product_id
         WHERE si.snackbox_id = ANY($1::uuid[])
         ORDER BY p.name ASC, si.product_id ASC`,
        [snackboxIds]
    );

    for (const row of rows) {
        if (!grouped.has(row.snackbox_id)) {
            grouped.set(row.snackbox_id, []);
        }
        grouped.get(row.snackbox_id).push(row);
    }

    return grouped;
}

const BEST_SELLERS_CACHE_TTL_MS = 30000;
const BEST_SELLERS_CACHE_MAX_ENTRIES = 16;

function createPublicCatalogService({ db = defaultDb, disableCache = false } = {}) {
    const bestSellersCache = new Map();

    async function listPublicCategories() {
        const { rows } = await db.query(
            `SELECT
                c.id,
                c.name,
                count(p.id) FILTER (
                    WHERE p.is_active = true
                      AND p.is_published = true
                      AND p.can_sell_individually = true
                )::int AS published_product_count
             FROM public.product_categories c
             LEFT JOIN public.products p ON p.product_category_id = c.id
             WHERE c.is_active = true
             GROUP BY c.id, c.name
             ORDER BY c.name ASC, c.id ASC
             LIMIT 200`
        );

        return {
            categories: rows.map((row) => ({
                id: row.id,
                name: row.name,
                published_product_count: Number(row.published_product_count),
            })),
        };
    }

    async function listPublicProducts({
        page = 1,
        limit = 20,
        categoryId,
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
        if (categoryId !== undefined && !isValidUuid(categoryId)) {
            throw new AppError('Format category_id harus berupa UUID yang valid.', 400);
        }

        const normalizedDir = String(sortOrder || 'ASC').toUpperCase();
        const sort = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: PUBLIC_PRODUCT_SORT_COLUMNS,
            defaultSortBy: 'name',
            defaultSortOrder: 'ASC',
            tieBreakerSql: normalizedDir === 'ASC' ? 'p.id ASC' : 'p.id DESC',
        });

        const conditions = [PUBLIC_PRODUCT_WHERE];
        const params = [];

        if (categoryId !== undefined) {
            params.push(normalizeUuid(categoryId));
            conditions.push(`p.product_category_id = $${params.length}`);
        }

        if (typeof search === 'string' && search.trim().length > 0) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            const pIdx = params.length;
            conditions.push(
                `(p.name ILIKE $${pIdx} ESCAPE '\\' OR COALESCE(p.description, '') ILIKE $${pIdx} ESCAPE '\\')`
            );
        }

        const whereClause = `WHERE ${conditions.join(' AND ')}`;
        const countSql = `SELECT count(*)::int AS total FROM public.products p ${whereClause}`;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];

        const { rows } = await db.query(
            `SELECT
                p.id,
                p.product_category_id AS category_id,
                c.name AS category_name,
                p.name,
                p.retail_price,
                p.description,
                p.composition
             FROM public.products p
             INNER JOIN public.product_categories c ON c.id = p.product_category_id
             ${whereClause}
             ORDER BY ${sort.orderClause}
             LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
            dataParams
        );

        const productIds = rows.map((r) => r.id);
        const imagesMap = await loadPublicImagesMap(db, {
            imageTable: 'public.product_images',
            fkColumn: 'product_id',
            parentIds: productIds,
        });

        return {
            products: rows.map((row) => formatPublicProduct(row, imagesMap.get(row.id) || [])),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getPublicProductById(productId) {
        if (!isValidUuid(productId)) {
            throw new AppError('Format ID produk harus berupa UUID yang valid.', 400);
        }

        const normalizedId = normalizeUuid(productId);
        const { rows } = await db.query(
            `SELECT
                p.id,
                p.product_category_id AS category_id,
                c.name AS category_name,
                p.name,
                p.retail_price,
                p.description,
                p.composition
             FROM public.products p
             INNER JOIN public.product_categories c ON c.id = p.product_category_id
             WHERE p.id = $1
               AND ${PUBLIC_PRODUCT_WHERE}`,
            [normalizedId]
        );
        const product = rows[0];

        if (!product) {
            throw new AppError('Produk tidak ditemukan.', 404);
        }

        const imagesMap = await loadPublicImagesMap(db, {
            imageTable: 'public.product_images',
            fkColumn: 'product_id',
            parentIds: [normalizedId],
        });

        return formatPublicProduct(product, imagesMap.get(normalizedId) || []);
    }

    async function listPublicSnackboxes({
        page = 1,
        limit = 20,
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

        const normalizedDir = String(sortOrder || 'ASC').toUpperCase();
        const sort = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: PUBLIC_SNACKBOX_SORT_COLUMNS,
            defaultSortBy: 'name',
            defaultSortOrder: 'ASC',
            tieBreakerSql: normalizedDir === 'ASC' ? 's.id ASC' : 's.id DESC',
        });

        const conditions = [PUBLIC_SNACKBOX_WHERE];
        const params = [];

        if (typeof search === 'string' && search.trim().length > 0) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            const pIdx = params.length;
            conditions.push(
                `(s.name ILIKE $${pIdx} ESCAPE '\\' OR COALESCE(s.description, '') ILIKE $${pIdx} ESCAPE '\\')`
            );
        }

        const whereClause = `WHERE ${conditions.join(' AND ')}`;
        const countSql = `SELECT count(*)::int AS total FROM public.snackboxes s ${whereClause}`;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];

        const { rows } = await db.query(
            `SELECT s.id, s.name, s.description
             FROM public.snackboxes s
             ${whereClause}
             ORDER BY ${sort.orderClause}
             LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
            dataParams
        );

        const snackboxIds = rows.map((r) => r.id);
        const [itemsMap, imagesMap] = await Promise.all([
            loadPublicSnackboxItemsMap(db, snackboxIds),
            loadPublicImagesMap(db, {
                imageTable: 'public.snackbox_images',
                fkColumn: 'snackbox_id',
                parentIds: snackboxIds,
            }),
        ]);

        return {
            snackboxes: rows.map((row) =>
                formatPublicSnackbox(row, itemsMap.get(row.id) || [], imagesMap.get(row.id) || [])
            ),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getPublicSnackboxById(snackboxId) {
        if (!isValidUuid(snackboxId)) {
            throw new AppError('Format ID snackbox harus berupa UUID yang valid.', 400);
        }

        const normalizedId = normalizeUuid(snackboxId);
        const { rows } = await db.query(
            `SELECT s.id, s.name, s.description
             FROM public.snackboxes s
             WHERE s.id = $1
               AND ${PUBLIC_SNACKBOX_WHERE}`,
            [normalizedId]
        );
        const snackbox = rows[0];

        if (!snackbox) {
            throw new AppError('Snackbox tidak ditemukan.', 404);
        }

        const [itemsMap, imagesMap] = await Promise.all([
            loadPublicSnackboxItemsMap(db, [normalizedId]),
            loadPublicImagesMap(db, {
                imageTable: 'public.snackbox_images',
                fkColumn: 'snackbox_id',
                parentIds: [normalizedId],
            }),
        ]);

        return formatPublicSnackbox(
            snackbox,
            itemsMap.get(normalizedId) || [],
            imagesMap.get(normalizedId) || []
        );
    }

    async function listPublicBestSellers({ limit = 4, windowDays = 90 } = {}) {
        if (!Number.isInteger(limit) || limit < 1 || limit > 10) {
            throw new AppError('Parameter limit wajib berupa bilangan bulat 1-10.', 400);
        }
        if (!Number.isInteger(windowDays) || windowDays < 7 || windowDays > 365) {
            throw new AppError('Parameter window_days wajib berupa bilangan bulat 7-365.', 400);
        }

        const isTestRuntime =
            String(process.env.NODE_ENV || '').trim().toLowerCase() === 'test' ||
            process.env.AK_TEST_DB_MODE === '1' ||
            process.env.NODE_TEST_CONTEXT !== undefined ||
            process.argv.includes('--test');
        const shouldUseCache = !disableCache && !isTestRuntime;
        const cacheKey = `${limit}:${windowDays}`;
        if (shouldUseCache) {
            const cached = bestSellersCache.get(cacheKey);
            if (cached && cached.expiresAt > Date.now()) {
                return structuredClone(cached.value);
            }
        }

        const { rows } = await db.query(
            `WITH latest_sale AS (
                SELECT MAX(transaction_date) AS max_date
                FROM public.sales
                WHERE status = 'POSTED'
             ),
             recent_sales AS (
                SELECT s.id
                FROM public.sales s
                CROSS JOIN latest_sale ls
                WHERE s.status = 'POSTED'
                  AND ls.max_date IS NOT NULL
                  AND s.transaction_date >= (ls.max_date - ($2::int - 1))
             )
             SELECT
                p.id,
                p.product_category_id AS category_id,
                c.name AS category_name,
                p.name,
                p.retail_price,
                p.description,
                p.composition
             FROM recent_sales rs
             INNER JOIN public.sale_items si
                 ON si.sale_id = rs.id
                AND si.product_id IS NOT NULL
             INNER JOIN public.products p
                 ON p.id = si.product_id
             INNER JOIN public.product_categories c
                 ON c.id = p.product_category_id
             WHERE ${PUBLIC_PRODUCT_WHERE}
             GROUP BY
                p.id,
                p.product_category_id,
                c.name,
                p.name,
                p.retail_price,
                p.description,
                p.composition
             ORDER BY SUM(si.quantity) DESC, p.name ASC, p.id ASC
             LIMIT $1`,
            [limit, windowDays]
        );

        const productIds = rows.map((r) => r.id);
        const imagesMap = await loadPublicImagesMap(db, {
            imageTable: 'public.product_images',
            fkColumn: 'product_id',
            parentIds: productIds,
        });

        const result = {
            products: rows.map((row) => formatPublicProduct(row, imagesMap.get(row.id) || [])),
        };

        if (shouldUseCache) {
            if (bestSellersCache.size >= BEST_SELLERS_CACHE_MAX_ENTRIES) {
                const oldestKey = bestSellersCache.keys().next().value;
                if (oldestKey !== undefined) {
                    bestSellersCache.delete(oldestKey);
                }
            }
            bestSellersCache.set(cacheKey, {
                expiresAt: Date.now() + BEST_SELLERS_CACHE_TTL_MS,
                value: structuredClone(result),
            });
        }

        return result;
    }

    async function listPublicSnackboxItems({
        page = 1,
        limit = 20,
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

        const normalizedDir = String(sortOrder || 'ASC').toUpperCase();
        const sort = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: PUBLIC_SNACKBOX_ITEM_SORT_COLUMNS,
            defaultSortBy: 'name',
            defaultSortOrder: 'ASC',
            tieBreakerSql: normalizedDir === 'ASC' ? 'p.id ASC' : 'p.id DESC',
        });

        const conditions = [PUBLIC_SNACKBOX_ITEM_WHERE];
        const params = [];

        if (typeof search === 'string' && search.trim().length > 0) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            const pIdx = params.length;
            conditions.push(
                `(p.name ILIKE $${pIdx} ESCAPE '\\' OR COALESCE(p.description, '') ILIKE $${pIdx} ESCAPE '\\')`
            );
        }

        const whereClause = `WHERE ${conditions.join(' AND ')}`;
        const countSql = `SELECT count(*)::int AS total FROM public.products p ${whereClause}`;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];

        const { rows } = await db.query(
            `SELECT
                p.id,
                p.product_category_id AS category_id,
                c.name AS category_name,
                p.name,
                p.description,
                p.composition
             FROM public.products p
             INNER JOIN public.product_categories c ON c.id = p.product_category_id
             ${whereClause}
             ORDER BY ${sort.orderClause}
             LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
            dataParams
        );

        const productIds = rows.map((r) => r.id);
        const imagesMap = await loadPublicImagesMap(db, {
            imageTable: 'public.product_images',
            fkColumn: 'product_id',
            parentIds: productIds,
        });

        return {
            items: rows.map((row) => formatPublicSnackboxItem(row, imagesMap.get(row.id) || [])),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    return {
        listPublicCategories,
        listPublicProducts,
        getPublicProductById,
        listPublicBestSellers,
        listPublicSnackboxes,
        getPublicSnackboxById,
        listPublicSnackboxItems,
    };
}

module.exports = {
    createPublicCatalogService,
};
