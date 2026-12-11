const defaultDb = require('../config/db');
const { createAuditService } = require('./audit.service');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const { parseNonNegativeMoney, moneyToCents, centsToMoney } = require('../utils/money.util');
const { isValidDateString, getWibDayStart, getNextWibMidnight } = require('../utils/wibDate.util');
const {
    normalizeUuid,
    isValidUuid,
    escapeLikePattern,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');

const SUPERADMIN_ONLY_SNACKBOX_FIELDS = Object.freeze([
    'name',
    'packaging_cost',
    'is_active',
    'items',
]);

const ADMIN_ALLOWED_SNACKBOX_FIELDS = Object.freeze([
    'description',
    'is_published',
]);

const SNACKBOX_VERSION_BASIS = Object.freeze({
    HISTORY_DATE: 'HISTORY_DATE',
    INITIAL_FALLBACK: 'INITIAL_FALLBACK',
});

const SNACKBOX_OWNER_COLUMNS = `
    version, id, name, packaging_cost, is_active, is_published, description, created_at, updated_at
`;

const SNACKBOX_CMS_COLUMNS = `
    version, id, name, is_active, is_published, description, created_at, updated_at
`;

const SNACKBOX_SORT_COLUMNS = Object.freeze({
    name: 's.name',
    created_at: 's.created_at',
    updated_at: 's.updated_at',
});

function qualifyColumns(alias, columnsSql) {
    return columnsSql
        .split(',')
        .map((col) => `${alias}.${col.trim()}`)
        .join(', ');
}

function normalizeRequiredSnackboxName(rawName) {
    if (typeof rawName !== 'string') {
        throw new AppError('Nama snackbox wajib berupa teks.', 400);
    }
    const trimmed = rawName.trim();
    if (trimmed.length === 0) {
        throw new AppError('Nama snackbox wajib diisi.', 400);
    }
    return trimmed;
}

function normalizeAndValidateItems(rawItems) {
    if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 50) {
        throw new AppError('Snackbox wajib memiliki 1 hingga 50 produk komponen.', 400);
    }

    const normalized = [];
    const seen = new Set();

    for (const entry of rawItems) {
        if (!entry || typeof entry !== 'object') {
            throw new AppError('Format item komponen snackbox tidak valid.', 400);
        }
        if (!isValidUuid(entry.product_id)) {
            throw new AppError('Format ID produk komponen harus berupa UUID yang valid.', 400);
        }
        if (!Number.isInteger(entry.quantity) || entry.quantity < 1 || entry.quantity > 10000) {
            throw new AppError('Jumlah item komponen (quantity) wajib bilangan bulat 1-10000.', 400);
        }

        const productId = normalizeUuid(entry.product_id);
        if (seen.has(productId)) {
            throw new AppError('Produk komponen tidak boleh duplikat dalam satu snackbox.', 400);
        }
        seen.add(productId);
        normalized.push({
            product_id: productId,
            quantity: entry.quantity,
        });
    }

    normalized.sort((a, b) => a.product_id.localeCompare(b.product_id));
    return normalized;
}

function areCompositionsEqual(currentItems, nextItems) {
    if (currentItems.length !== nextItems.length) {
        return false;
    }

    for (let i = 0; i < currentItems.length; i += 1) {
        if (
            normalizeUuid(currentItems[i].product_id) !== normalizeUuid(nextItems[i].product_id) ||
            Number(currentItems[i].quantity) !== Number(nextItems[i].quantity)
        ) {
            return false;
        }
    }

    return true;
}

function computeSuggestedRetailPrice(items) {
    let totalCents = 0n;
    for (const item of items) {
        totalCents +=
            moneyToCents(item.product_retail_price ?? item.retail_price, 'Harga produk komponen') *
            BigInt(item.quantity);
    }
    return centsToMoney(totalCents);
}

function computeEstimatedHpp(packagingCost, items) {
    let totalCents = moneyToCents(packagingCost, 'Biaya kemasan');
    for (const item of items) {
        totalCents +=
            moneyToCents(item.product_hpp ?? item.hpp, 'HPP produk komponen') *
            BigInt(item.quantity);
    }
    return centsToMoney(totalCents);
}

function computeIsSellable(snackbox, items) {
    return Boolean(
        snackbox.is_active === true &&
        items.length > 0 &&
        items.every((item) => item.product_is_active === true)
    );
}

function formatSnackboxItemForOwner(row) {
    return {
        product_id: row.product_id,
        product_name: row.product_name,
        quantity: Number(row.quantity),
        retail_price: String(row.product_retail_price),
        hpp: String(row.product_hpp),
        product_is_active: row.product_is_active,
        can_sell_individually: row.can_sell_individually,
    };
}

function formatSnackboxItemForCms(row) {
    return {
        product_id: row.product_id,
        product_name: row.product_name,
        quantity: Number(row.quantity),
        retail_price: String(row.product_retail_price),
        product_is_active: row.product_is_active,
        can_sell_individually: row.can_sell_individually,
    };
}

function formatSnackboxForOwner(row, itemRows) {
    const items = itemRows.map(formatSnackboxItemForOwner);
    return {
        id: row.id,
        name: row.name,
        packaging_cost: String(row.packaging_cost),
        is_active: row.is_active,
        is_published: row.is_published,
        description: row.description,
        is_sellable: computeIsSellable(row, items),
        suggested_retail_price: computeSuggestedRetailPrice(items),
        estimated_hpp: computeEstimatedHpp(row.packaging_cost, items),
        primary_image_url: row.primary_image_url ?? null,
        version: Number(row.version),
        items,
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function formatSnackboxForCms(row, itemRows) {
    const items = itemRows.map(formatSnackboxItemForCms);
    return {
        id: row.id,
        name: row.name,
        is_active: row.is_active,
        is_published: row.is_published,
        description: row.description,
        is_sellable: computeIsSellable(row, items),
        suggested_retail_price: computeSuggestedRetailPrice(items),
        primary_image_url: row.primary_image_url ?? null,
        version: Number(row.version),
        items,
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function buildOwnerAuditSnapshot(row, items) {
    return {
        name: row.name,
        packaging_cost: String(row.packaging_cost),
        is_active: row.is_active,
        is_published: row.is_published,
        description: row.description,
        version: Number(row.version),
        items: items.map((item) => ({
            product_id: normalizeUuid(item.product_id),
            quantity: Number(item.quantity),
        })),
    };
}

function buildCmsAuditSnapshot(row) {
    return {
        description: row.description,
        is_published: row.is_published,
        version: Number(row.version),
    };
}

function mapPgSnackboxError(error) {
    if (!error) return error;

    if (error.code === '23503') {
        return new AppError('Referensi produk komponen atau pengguna tidak valid.', 400);
    }

    if (error.code === '23505') {
        return new AppError('Data snackbox atau versi bentrok dengan data yang sudah ada.', 409);
    }

    if (error.code === '23514') {
        return new AppError('Data snackbox tidak memenuhi aturan validasi.', 400);
    }

    return error;
}

function assertAuthorizedReadRole(actorRole) {
    if (actorRole !== 'SUPERADMIN' && actorRole !== 'ADMIN') {
        throw new AppError('Anda tidak memiliki izin untuk mengakses resource ini.', 403);
    }
}

async function loadItemsBySnackboxIds(queryable, snackboxIds, { includeHpp }) {
    const grouped = new Map();
    if (snackboxIds.length === 0) {
        return grouped;
    }

    const hppCol = includeHpp ? 'p.hpp AS product_hpp,' : '';
    const { rows } = await queryable.query(
        `SELECT
            si.snackbox_id,
            si.product_id,
            si.quantity,
            p.name AS product_name,
            p.retail_price AS product_retail_price,
            ${hppCol}
            p.is_active AS product_is_active,
            p.can_sell_individually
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

async function lockAndVerifyComponents(client, normalizedItems) {
    const requestedProductIds = normalizedItems.map((i) => i.product_id);
    const { rows: productRows } = await client.query(
        `SELECT id, name, retail_price, hpp, is_active, can_sell_individually
         FROM public.products
         WHERE id = ANY($1::uuid[])
         ORDER BY id ASC
         FOR SHARE`,
        [requestedProductIds]
    );

    const byId = new Map();
    for (const row of productRows) {
        byId.set(normalizeUuid(row.id), row);
    }

    if (byId.size !== requestedProductIds.length) {
        throw new AppError('Satu atau lebih produk komponen tidak ditemukan.', 404);
    }

    for (const item of normalizedItems) {
        const product = byId.get(item.product_id);
        if (!product || product.is_active !== true) {
            throw new AppError('Semua produk komponen snackbox harus aktif.', 400);
        }
    }

    return byId;
}

async function insertSnackboxVersionWithItems(client, { snackboxId, packagingCost, actorId, items }) {
    const { rows: [timeRow] } = await client.query(
        `SELECT
            CASE
                WHEN max(effective_at) IS NOT NULL AND now() <= max(effective_at)
                    THEN GREATEST(clock_timestamp(), max(effective_at) + interval '1 microsecond')
                ELSE now()
            END AS next_effective_at
         FROM public.snackbox_versions
         WHERE snackbox_id = $1`,
        [snackboxId]
    );

    const { rows: [versionRow] } = await client.query(
        `INSERT INTO public.snackbox_versions (
            snackbox_id,
            packaging_cost,
            effective_at,
            changed_by
         )
         VALUES ($1, $2, $3, $4)
         RETURNING id, snackbox_id, packaging_cost, effective_at, changed_by, created_at`,
        [snackboxId, packagingCost, timeRow.next_effective_at, actorId]
    );

    const productIds = items.map((i) => normalizeUuid(i.product_id));
    const quantities = items.map((i) => Number(i.quantity));

    await client.query(
        `INSERT INTO public.snackbox_version_items (snackbox_version_id, product_id, quantity)
         SELECT $1, u.product_id, u.quantity
         FROM unnest($2::uuid[], $3::int[]) AS u(product_id, quantity)`,
        [versionRow.id, productIds, quantities]
    );

    return versionRow;
}

function createSnackboxService({
    db = defaultDb,
    auditService = createAuditService({ db }),
} = {}) {
    async function listSnackboxes({
        actorRole,
        page = 1,
        limit = 20,
        isActive,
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
        for (const [key, val] of [
            ['is_active', isActive],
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
            allowedColumns: SNACKBOX_SORT_COLUMNS,
            defaultSortBy: 'name',
            defaultSortOrder: 'ASC',
            tieBreakerSql: normalizedDir === 'ASC' ? 's.id ASC' : 's.id DESC',
        });

        const conditions = [];
        const params = [];

        if (isActive !== undefined) {
            params.push(isActive);
            conditions.push(`s.is_active = $${params.length}`);
        }
        if (isPublished !== undefined) {
            params.push(isPublished);
            conditions.push(`s.is_published = $${params.length}`);
        }
        if (typeof search === 'string' && search.trim().length > 0) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            const pIdx = params.length;
            conditions.push(
                `(s.name ILIKE $${pIdx} ESCAPE '\\' OR COALESCE(s.description, '') ILIKE $${pIdx} ESCAPE '\\')`
            );
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const countSql = `SELECT count(*)::int AS total FROM public.snackboxes s ${whereClause}`;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const isOwner = actorRole === 'SUPERADMIN';
        const selectColumns = qualifyColumns(
            's',
            isOwner ? SNACKBOX_OWNER_COLUMNS : SNACKBOX_CMS_COLUMNS
        );
        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];

        const listSql = `
            SELECT ${selectColumns}, si_primary.url AS primary_image_url
            FROM public.snackboxes s
            LEFT JOIN LATERAL (
                SELECT si.url
                FROM public.snackbox_images si
                WHERE si.snackbox_id = s.id
                ORDER BY si.is_primary DESC, si.position ASC, si.id ASC
                LIMIT 1
            ) si_primary ON true
            ${whereClause}
            ORDER BY ${sort.orderClause}
            LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
        `;

        const { rows } = await db.query(listSql, dataParams);
        const snackboxIds = rows.map((r) => r.id);
        const itemsMap = await loadItemsBySnackboxIds(db, snackboxIds, { includeHpp: isOwner });
        const formatter = isOwner ? formatSnackboxForOwner : formatSnackboxForCms;

        return {
            snackboxes: rows.map((row) => formatter(row, itemsMap.get(row.id) || [])),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getSnackboxById({ actorRole, snackboxId } = {}) {
        assertAuthorizedReadRole(actorRole);

        if (!isValidUuid(snackboxId)) {
            throw new AppError('Format ID snackbox harus berupa UUID yang valid.', 400);
        }

        const isOwner = actorRole === 'SUPERADMIN';
        const selectColumns = qualifyColumns(
            's',
            isOwner ? SNACKBOX_OWNER_COLUMNS : SNACKBOX_CMS_COLUMNS
        );
        const normalizedId = normalizeUuid(snackboxId);

        const { rows } = await db.query(
            `SELECT ${selectColumns}, si_primary.url AS primary_image_url
             FROM public.snackboxes s
             LEFT JOIN LATERAL (
                 SELECT si.url
                 FROM public.snackbox_images si
                 WHERE si.snackbox_id = s.id
                 ORDER BY si.is_primary DESC, si.position ASC, si.id ASC
                 LIMIT 1
             ) si_primary ON true
             WHERE s.id = $1`,
            [normalizedId]
        );
        const snackbox = rows[0];

        if (!snackbox) {
            throw new AppError('Snackbox tidak ditemukan.', 404);
        }

        const itemsMap = await loadItemsBySnackboxIds(db, [normalizedId], { includeHpp: isOwner });
        const formatter = isOwner ? formatSnackboxForOwner : formatSnackboxForCms;
        return formatter(snackbox, itemsMap.get(normalizedId) || []);
    }

    async function createSnackbox({ actorId, actorSessionId, data }) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data snackbox wajib diisi.', 400);
        }

        const snackboxName = normalizeRequiredSnackboxName(data.name);
        const packagingCost = parseNonNegativeMoney(
            data.packaging_cost,
            'Biaya kemasan (packaging_cost)'
        );
        const isActive = data.is_active !== undefined ? data.is_active : true;
        const isPublished = data.is_published !== undefined ? data.is_published : false;
        const description = data.description !== undefined ? data.description : null;
        const normalizedItems = normalizeAndValidateItems(data.items);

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

            await lockAndVerifyComponents(client, normalizedItems);

            const { rows: [inserted] } = await client.query(
                `INSERT INTO public.snackboxes (
                    name, packaging_cost, is_active, is_published, description
                 )
                 VALUES ($1, $2, $3, $4, $5)
                 RETURNING ${SNACKBOX_OWNER_COLUMNS}`,
                [snackboxName, packagingCost, isActive, isPublished, description]
            );

            await client.query(
                `INSERT INTO public.snackbox_items (snackbox_id, product_id, quantity)
                 SELECT $1, u.product_id, u.quantity
                 FROM unnest($2::uuid[], $3::int[]) AS u(product_id, quantity)`,
                [
                    inserted.id,
                    normalizedItems.map((i) => i.product_id),
                    normalizedItems.map((i) => i.quantity),
                ]
            );

            await insertSnackboxVersionWithItems(client, {
                snackboxId: inserted.id,
                packagingCost,
                actorId: actor.id,
                items: normalizedItems,
            });

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'SNACKBOX_CREATED',
                entityType: 'SNACKBOX',
                entityId: inserted.id,
                beforeData: null,
                afterData: buildOwnerAuditSnapshot(inserted, normalizedItems),
            });

            const itemsMap = await loadItemsBySnackboxIds(client, [inserted.id], { includeHpp: true });

            await client.query('COMMIT');
            inTransaction = false;

            return formatSnackboxForOwner(inserted, itemsMap.get(inserted.id) || []);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgSnackboxError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function updateSnackbox({ actorId, actorSessionId, snackboxId, data }) {
        if (!isValidUuid(snackboxId)) {
            throw new AppError('Format ID snackbox harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pembaruan snackbox wajib diisi.', 400);
        }

        const normalizedSnackboxId = normalizeUuid(snackboxId);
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
                const forbiddenField = SUPERADMIN_ONLY_SNACKBOX_FIELDS.find(
                    (field) =>
                        Object.prototype.hasOwnProperty.call(data, field) &&
                        data[field] !== undefined
                );
                if (forbiddenField) {
                    throw new AppError(
                        'Role ADMIN tidak diizinkan mengubah field master snackbox, biaya kemasan, atau komposisi item.',
                        403
                    );
                }

                const { rows: targetRows } = await client.query(
                    `SELECT ${SNACKBOX_CMS_COLUMNS}
                     FROM public.snackboxes
                     WHERE id = $1
                     FOR UPDATE`,
                    [normalizedSnackboxId]
                );
                const target = targetRows[0];

                if (!target) {
                    throw new AppError('Snackbox tidak ditemukan.', 404);
                }

                if (data.version === undefined || String(target.version) !== String(data.version)) {
                    throw new AppError(
                        'Data snackbox telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                        409,
                        'STALE_VERSION'
                    );
                }

                const nextDescription =
                    data.description !== undefined ? data.description : target.description;
                const nextIsPublished =
                    data.is_published !== undefined ? data.is_published : target.is_published;

                const { rows: [updated] } = await client.query(
                    `UPDATE public.snackboxes
                     SET description = $1,
                         is_published = $2,
                         version = version + 1,
                         updated_at = now()
                     WHERE id = $3
                     RETURNING ${SNACKBOX_CMS_COLUMNS}`,
                    [nextDescription, nextIsPublished, normalizedSnackboxId]
                );

                await auditService.recordAuditLog(client, {
                    actorId: actor.id,
                    action: 'SNACKBOX_CMS_UPDATED',
                    entityType: 'SNACKBOX',
                    entityId: updated.id,
                    beforeData: buildCmsAuditSnapshot(target),
                    afterData: buildCmsAuditSnapshot(updated),
                });

                const itemsMap = await loadItemsBySnackboxIds(client, [updated.id], {
                    includeHpp: false,
                });
                const { rows: [cmsImg] } = await client.query(
                    `SELECT url
                     FROM public.snackbox_images
                     WHERE snackbox_id = $1
                     ORDER BY is_primary DESC, position ASC, id ASC
                     LIMIT 1`,
                    [updated.id]
                );

                await client.query('COMMIT');
                inTransaction = false;

                return formatSnackboxForCms(
                    { ...updated, primary_image_url: cmsImg ? cmsImg.url : null },
                    itemsMap.get(updated.id) || []
                );
            }

            const { rows: targetRows } = await client.query(
                `SELECT ${SNACKBOX_OWNER_COLUMNS}
                 FROM public.snackboxes
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedSnackboxId]
            );
            const target = targetRows[0];

            if (!target) {
                throw new AppError('Snackbox tidak ditemukan.', 404);
            }

            if (data.version === undefined || String(target.version) !== String(data.version)) {
                throw new AppError(
                    'Data snackbox telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const { rows: currentItemRows } = await client.query(
                `SELECT product_id, quantity
                 FROM public.snackbox_items
                 WHERE snackbox_id = $1
                 ORDER BY product_id ASC`,
                [normalizedSnackboxId]
            );
            const currentItems = currentItemRows.map((row) => ({
                product_id: normalizeUuid(row.product_id),
                quantity: Number(row.quantity),
            }));

            let effectiveItems = currentItems;
            let compositionChanged = false;

            if (data.items !== undefined) {
                const requestedItems = normalizeAndValidateItems(data.items);
                await lockAndVerifyComponents(client, requestedItems);
                compositionChanged = !areCompositionsEqual(currentItems, requestedItems);
                if (compositionChanged) {
                    effectiveItems = requestedItems;
                }
            }

            const nextName =
                data.name !== undefined ? normalizeRequiredSnackboxName(data.name) : target.name;
            const nextPackagingCost =
                data.packaging_cost !== undefined
                    ? parseNonNegativeMoney(data.packaging_cost, 'Biaya kemasan (packaging_cost)')
                    : String(target.packaging_cost);
            const nextIsActive = data.is_active !== undefined ? data.is_active : target.is_active;
            const nextIsPublished =
                data.is_published !== undefined ? data.is_published : target.is_published;
            const nextDescription =
                data.description !== undefined ? data.description : target.description;

            const packagingCostChanged = nextPackagingCost !== String(target.packaging_cost);

            const { rows: [updated] } = await client.query(
                `UPDATE public.snackboxes
                 SET name = $1,
                     packaging_cost = $2,
                     is_active = $3,
                     is_published = $4,
                     description = $5,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $6
                 RETURNING ${SNACKBOX_OWNER_COLUMNS}`,
                [
                    nextName,
                    nextPackagingCost,
                    nextIsActive,
                    nextIsPublished,
                    nextDescription,
                    normalizedSnackboxId,
                ]
            );

            if (compositionChanged) {
                await client.query('DELETE FROM public.snackbox_items WHERE snackbox_id = $1', [
                    normalizedSnackboxId,
                ]);
                await client.query(
                    `INSERT INTO public.snackbox_items (snackbox_id, product_id, quantity)
                     SELECT $1, u.product_id, u.quantity
                     FROM unnest($2::uuid[], $3::int[]) AS u(product_id, quantity)`,
                    [
                        normalizedSnackboxId,
                        effectiveItems.map((i) => i.product_id),
                        effectiveItems.map((i) => i.quantity),
                    ]
                );
            }

            if (packagingCostChanged || compositionChanged) {
                await insertSnackboxVersionWithItems(client, {
                    snackboxId: normalizedSnackboxId,
                    packagingCost: nextPackagingCost,
                    actorId: actor.id,
                    items: effectiveItems,
                });
            }

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'SNACKBOX_UPDATED',
                entityType: 'SNACKBOX',
                entityId: updated.id,
                beforeData: buildOwnerAuditSnapshot(target, currentItems),
                afterData: buildOwnerAuditSnapshot(updated, effectiveItems),
            });

            const itemsMap = await loadItemsBySnackboxIds(client, [updated.id], { includeHpp: true });
            const { rows: [ownerImg] } = await client.query(
                `SELECT url
                 FROM public.snackbox_images
                 WHERE snackbox_id = $1
                 ORDER BY is_primary DESC, position ASC, id ASC
                 LIMIT 1`,
                [updated.id]
            );

            await client.query('COMMIT');
            inTransaction = false;

            return formatSnackboxForOwner(
                { ...updated, primary_image_url: ownerImg ? ownerImg.url : null },
                itemsMap.get(updated.id) || []
            );
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgSnackboxError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function listSnackboxVersions({
        actorRole,
        snackboxId,
        page = 1,
        limit = 20,
        fromDate,
        toDate,
        sortOrder = 'DESC',
    } = {}) {
        if (actorRole !== 'SUPERADMIN') {
            throw new AppError('Anda tidak memiliki izin untuk mengakses resource ini.', 403);
        }
        if (!isValidUuid(snackboxId)) {
            throw new AppError('Format ID snackbox harus berupa UUID yang valid.', 400);
        }
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa bilangan bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new AppError('Parameter limit wajib berupa bilangan bulat 1-100.', 400);
        }

        const dir = String(sortOrder || 'DESC').toUpperCase();
        if (dir !== 'ASC' && dir !== 'DESC') {
            throw new AppError('Arah pengurutan harus ASC atau DESC.', 400);
        }

        if (fromDate !== undefined && !isValidDateString(fromDate)) {
            throw new AppError('Format from_date harus YYYY-MM-DD yang valid.', 400);
        }
        if (toDate !== undefined && !isValidDateString(toDate)) {
            throw new AppError('Format to_date harus YYYY-MM-DD yang valid.', 400);
        }
        if (fromDate !== undefined && toDate !== undefined && fromDate > toDate) {
            throw new AppError('Tanggal from_date tidak boleh melebihi to_date.', 400);
        }

        const normalizedSnackboxId = normalizeUuid(snackboxId);
        const { rows: sbRows } = await db.query(
            'SELECT id FROM public.snackboxes WHERE id = $1',
            [normalizedSnackboxId]
        );
        if (!sbRows[0]) {
            throw new AppError('Snackbox tidak ditemukan.', 404);
        }

        const conditions = ['sv.snackbox_id = $1'];
        const params = [normalizedSnackboxId];

        if (fromDate !== undefined) {
            params.push(getWibDayStart(fromDate));
            conditions.push(`sv.effective_at >= $${params.length}`);
        }
        if (toDate !== undefined) {
            params.push(getNextWibMidnight(toDate));
            conditions.push(`sv.effective_at < $${params.length}`);
        }

        const whereClause = `WHERE ${conditions.join(' AND ')}`;
        const countSql = `SELECT count(*)::int AS total FROM public.snackbox_versions sv ${whereClause}`;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];

        const { rows: versionRows } = await db.query(
            `SELECT
                sv.id,
                sv.snackbox_id,
                sv.packaging_cost,
                sv.effective_at,
                sv.changed_by,
                u.username AS changed_by_username,
                sv.created_at
             FROM public.snackbox_versions sv
             INNER JOIN public.users u ON u.id = sv.changed_by
             ${whereClause}
             ORDER BY sv.effective_at ${dir}, sv.id ${dir}
             LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
            dataParams
        );

        const versionIds = versionRows.map((v) => v.id);
        const itemsByVersion = new Map();

        if (versionIds.length > 0) {
            const { rows: versionItemRows } = await db.query(
                `SELECT
                    svi.snackbox_version_id,
                    svi.product_id,
                    svi.quantity,
                    p.name AS product_name,
                    p.is_active AS product_is_active
                 FROM public.snackbox_version_items svi
                 INNER JOIN public.products p ON p.id = svi.product_id
                 WHERE svi.snackbox_version_id = ANY($1::uuid[])
                 ORDER BY p.name ASC, svi.product_id ASC`,
                [versionIds]
            );

            for (const itemRow of versionItemRows) {
                if (!itemsByVersion.has(itemRow.snackbox_version_id)) {
                    itemsByVersion.set(itemRow.snackbox_version_id, []);
                }
                itemsByVersion.get(itemRow.snackbox_version_id).push({
                    product_id: itemRow.product_id,
                    product_name: itemRow.product_name,
                    quantity: Number(itemRow.quantity),
                    product_is_active: itemRow.product_is_active,
                });
            }
        }

        return {
            snackbox_id: normalizedSnackboxId,
            versions: versionRows.map((v) => ({
                id: v.id,
                snackbox_id: v.snackbox_id,
                packaging_cost: String(v.packaging_cost),
                effective_at: v.effective_at,
                changed_by: v.changed_by,
                changed_by_username: v.changed_by_username,
                items: itemsByVersion.get(v.id) || [],
                created_at: v.created_at,
            })),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function resolveSnackboxVersionForDate(queryable, { snackboxId, businessDate } = {}) {
        if (!queryable || typeof queryable.query !== 'function') {
            throw new Error('Koneksi query database wajib tersedia untuk lookup versi snackbox.');
        }
        if (!isValidUuid(snackboxId)) {
            throw new AppError('Format ID snackbox harus berupa UUID yang valid.', 400);
        }
        if (!isValidDateString(businessDate)) {
            throw new AppError('Format businessDate harus YYYY-MM-DD yang valid.', 400);
        }

        const normalizedSnackboxId = normalizeUuid(snackboxId);
        const cutoff = getNextWibMidnight(businessDate);

        let selectedVersion = null;
        let versionBasis = SNACKBOX_VERSION_BASIS.HISTORY_DATE;

        const { rows: matchedRows } = await queryable.query(
            `SELECT id, snackbox_id, packaging_cost, effective_at
             FROM public.snackbox_versions
             WHERE snackbox_id = $1
               AND effective_at < $2::timestamptz
             ORDER BY effective_at DESC, id DESC
             LIMIT 1`,
            [normalizedSnackboxId, cutoff]
        );

        if (matchedRows[0]) {
            selectedVersion = matchedRows[0];
        } else {
            const { rows: fallbackRows } = await queryable.query(
                `SELECT id, snackbox_id, packaging_cost, effective_at
                 FROM public.snackbox_versions
                 WHERE snackbox_id = $1
                 ORDER BY effective_at ASC, id ASC
                 LIMIT 1`,
                [normalizedSnackboxId]
            );
            if (fallbackRows[0]) {
                selectedVersion = fallbackRows[0];
                versionBasis = SNACKBOX_VERSION_BASIS.INITIAL_FALLBACK;
            }
        }

        if (!selectedVersion) {
            throw new AppError('Versi snackbox tidak ditemukan.', 404);
        }

        const { rows: itemRows } = await queryable.query(
            `SELECT
                svi.product_id,
                svi.quantity,
                p.name AS product_name,
                p.is_active AS product_is_active,
                p.retail_price AS product_retail_price
             FROM public.snackbox_version_items svi
             INNER JOIN public.products p ON p.id = svi.product_id
             WHERE svi.snackbox_version_id = $1
             ORDER BY svi.product_id ASC`,
            [selectedVersion.id]
        );

        return {
            snackbox_version_id: selectedVersion.id,
            snackbox_id: selectedVersion.snackbox_id,
            packaging_cost: String(selectedVersion.packaging_cost),
            effective_at: selectedVersion.effective_at,
            version_basis: versionBasis,
            items: itemRows.map((row) => ({
                product_id: row.product_id,
                product_name: row.product_name,
                quantity: Number(row.quantity),
                product_is_active: row.product_is_active,
                retail_price: String(row.product_retail_price),
            })),
        };
    }

    async function assertSnackboxSellable(queryable, { snackboxId } = {}) {
        if (!queryable || typeof queryable.query !== 'function') {
            throw new Error('Koneksi query database wajib tersedia untuk validasi snackbox.');
        }
        if (!isValidUuid(snackboxId)) {
            throw new AppError('Format ID snackbox harus berupa UUID yang valid.', 400);
        }

        const normalizedSnackboxId = normalizeUuid(snackboxId);
        const { rows: sbRows } = await queryable.query(
            `SELECT id, name, is_active, is_published, version
             FROM public.snackboxes
             WHERE id = $1`,
            [normalizedSnackboxId]
        );
        const snackbox = sbRows[0];

        if (!snackbox) {
            throw new AppError('Snackbox tidak ditemukan.', 404);
        }
        if (snackbox.is_active !== true) {
            throw new AppError('Snackbox tidak aktif dan tidak dapat dijual.', 400);
        }

        const { rows: itemRows } = await queryable.query(
            `SELECT
                si.product_id,
                si.quantity,
                p.name AS product_name,
                p.is_active AS product_is_active
             FROM public.snackbox_items si
             INNER JOIN public.products p ON p.id = si.product_id
             WHERE si.snackbox_id = $1
             ORDER BY si.product_id ASC`,
            [normalizedSnackboxId]
        );

        if (itemRows.length === 0) {
            throw new AppError('Snackbox tidak memiliki komponen produk dan tidak dapat dijual.', 400);
        }

        const inactiveItem = itemRows.find((item) => item.product_is_active !== true);
        if (inactiveItem) {
            throw new AppError(
                'Snackbox memiliki komponen produk yang tidak aktif dan tidak dapat dijual.',
                400
            );
        }

        return {
            snackbox: {
                id: snackbox.id,
                name: snackbox.name,
                is_active: snackbox.is_active,
                is_published: snackbox.is_published,
                version: Number(snackbox.version),
            },
            items: itemRows.map((row) => ({
                product_id: row.product_id,
                product_name: row.product_name,
                quantity: Number(row.quantity),
                product_is_active: row.product_is_active,
            })),
        };
    }

    return {
        listSnackboxes,
        getSnackboxById,
        createSnackbox,
        updateSnackbox,
        listSnackboxVersions,
        resolveSnackboxVersionForDate,
        assertSnackboxSellable,
    };
}

module.exports = {
    SUPERADMIN_ONLY_SNACKBOX_FIELDS,
    ADMIN_ALLOWED_SNACKBOX_FIELDS,
    SNACKBOX_VERSION_BASIS,
    computeSuggestedRetailPrice,
    computeEstimatedHpp,
    createSnackboxService,
};
