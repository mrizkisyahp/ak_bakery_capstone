const defaultDb = require('../config/db');
const AppError = require('../utils/appError');
const {
    isValidDateString,
    normalizeInstantForSql,
    getWibDayStart,
    getNextWibMidnight,
} = require('../utils/wibDate.util');
const { normalizeUuid, isValidUuid, buildPaginationMeta } = require('../utils/query.util');

const HPP_BASIS = Object.freeze({
    HISTORY_EXACT: 'HISTORY_EXACT',
    HISTORY_DATE: 'HISTORY_DATE',
    INITIAL_FALLBACK: 'INITIAL_FALLBACK',
});

function formatPriceHistoryRow(row) {
    return {
        id: row.id,
        product_id: row.product_id,
        retail_price: String(row.retail_price),
        hpp: String(row.hpp),
        effective_at: row.effective_at,
        changed_by: row.changed_by,
        changed_by_username: row.changed_by_username,
        created_at: row.created_at,
    };
}

function formatResolvedPrice(row, basis) {
    return {
        price_history_id: row.price_history_id || row.id,
        product_id: row.product_id || row.requested_product_id,
        retail_price: String(row.retail_price),
        hpp: String(row.hpp),
        effective_at: row.effective_at,
        hpp_basis: basis,
    };
}

function resolveLookupCutoff({ timingBasis, occurredAt, businessDate }) {
    if (timingBasis === 'EXACT') {
        const cutoff = normalizeInstantForSql(
            occurredAt,
            'Format occurredAt tidak valid (sertakan zona waktu eksplisit Z atau ±HH:MM).'
        );
        return {
            operator: '<=',
            cutoff,
            matchedBasis: HPP_BASIS.HISTORY_EXACT,
        };
    }

    if (timingBasis === 'DATE_ONLY') {
        if (!isValidDateString(businessDate)) {
            throw new AppError('Format businessDate harus YYYY-MM-DD yang valid.', 400);
        }
        return {
            operator: '<',
            cutoff: getNextWibMidnight(businessDate),
            matchedBasis: HPP_BASIS.HISTORY_DATE,
        };
    }

    throw new AppError('Parameter timingBasis harus EXACT atau DATE_ONLY.', 400);
}

function createPriceHistoryService({ db = defaultDb } = {}) {
    async function listProductPriceHistories({
        actorRole,
        productId,
        page = 1,
        limit = 20,
        fromDate,
        toDate,
        sortOrder = 'DESC',
    } = {}) {
        if (actorRole !== 'SUPERADMIN') {
            throw new AppError('Anda tidak memiliki izin untuk mengakses resource ini.', 403);
        }
        if (!isValidUuid(productId)) {
            throw new AppError('Format ID produk harus berupa UUID yang valid.', 400);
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

        const normalizedProductId = normalizeUuid(productId);

        const { rows: prodRows } = await db.query(
            'SELECT id FROM public.products WHERE id = $1',
            [normalizedProductId]
        );
        if (!prodRows[0]) {
            throw new AppError('Produk tidak ditemukan.', 404);
        }

        const conditions = ['pph.product_id = $1'];
        const params = [normalizedProductId];

        if (fromDate !== undefined) {
            params.push(getWibDayStart(fromDate));
            conditions.push(`pph.effective_at >= $${params.length}`);
        }

        if (toDate !== undefined) {
            params.push(getNextWibMidnight(toDate));
            conditions.push(`pph.effective_at < $${params.length}`);
        }

        const whereClause = `WHERE ${conditions.join(' AND ')}`;
        const countSql = `SELECT count(*)::int AS total FROM public.product_price_histories pph ${whereClause}`;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];
        const listSql = `
            SELECT
                pph.id,
                pph.product_id,
                pph.retail_price,
                pph.hpp,
                pph.effective_at,
                pph.changed_by,
                u.username AS changed_by_username,
                pph.created_at
            FROM public.product_price_histories pph
            INNER JOIN public.users u ON u.id = pph.changed_by
            ${whereClause}
            ORDER BY pph.effective_at ${dir}, pph.id ${dir}
            LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
        `;

        const { rows } = await db.query(listSql, dataParams);

        return {
            product_id: normalizedProductId,
            price_histories: rows.map(formatPriceHistoryRow),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function resolveProductPriceAt(
        queryable,
        { productId, timingBasis, occurredAt, businessDate } = {}
    ) {
        if (!queryable || typeof queryable.query !== 'function') {
            throw new Error('Koneksi query database wajib tersedia untuk lookup histori harga.');
        }
        if (!isValidUuid(productId)) {
            throw new AppError('Format ID produk harus berupa UUID yang valid.', 400);
        }

        const normalizedProductId = normalizeUuid(productId);
        const { operator, cutoff, matchedBasis } = resolveLookupCutoff({
            timingBasis,
            occurredAt,
            businessDate,
        });

        const { rows: matchedRows } = await queryable.query(
            `SELECT id, product_id, retail_price, hpp, effective_at
             FROM public.product_price_histories
             WHERE product_id = $1
               AND effective_at ${operator} $2::timestamptz
             ORDER BY effective_at DESC, id DESC
             LIMIT 1`,
            [normalizedProductId, cutoff]
        );

        if (matchedRows[0]) {
            return formatResolvedPrice(matchedRows[0], matchedBasis);
        }

        const { rows: fallbackRows } = await queryable.query(
            `SELECT id, product_id, retail_price, hpp, effective_at
             FROM public.product_price_histories
             WHERE product_id = $1
             ORDER BY effective_at ASC, id ASC
             LIMIT 1`,
            [normalizedProductId]
        );

        if (fallbackRows[0]) {
            return formatResolvedPrice(fallbackRows[0], HPP_BASIS.INITIAL_FALLBACK);
        }

        throw new AppError('Histori harga produk tidak ditemukan.', 404);
    }

    async function resolveProductsPriceBatch(
        queryable,
        { productIds, timingBasis, occurredAt, businessDate } = {}
    ) {
        if (!queryable || typeof queryable.query !== 'function') {
            throw new Error('Koneksi query database wajib tersedia untuk lookup histori harga.');
        }
        if (!Array.isArray(productIds)) {
            throw new AppError('Daftar ID produk wajib berupa array.', 400);
        }

        const { operator, cutoff, matchedBasis } = resolveLookupCutoff({
            timingBasis,
            occurredAt,
            businessDate,
        });

        const uniqueIds = [];
        const seen = new Set();
        for (const rawId of productIds) {
            if (!isValidUuid(rawId)) {
                throw new AppError('Format ID produk harus berupa UUID yang valid.', 400);
            }
            const normalized = normalizeUuid(rawId);
            if (!seen.has(normalized)) {
                seen.add(normalized);
                uniqueIds.push(normalized);
            }
        }

        if (uniqueIds.length === 0) {
            return new Map();
        }

        const { rows } = await queryable.query(
            `WITH input_ids AS (
                SELECT DISTINCT unnest($1::uuid[]) AS product_id
             ),
             matched AS (
                SELECT DISTINCT ON (pph.product_id)
                    pph.product_id,
                    pph.id AS price_history_id,
                    pph.retail_price,
                    pph.hpp,
                    pph.effective_at
                FROM public.product_price_histories pph
                INNER JOIN input_ids i ON i.product_id = pph.product_id
                WHERE pph.effective_at ${operator} $2::timestamptz
                ORDER BY pph.product_id, pph.effective_at DESC, pph.id DESC
             ),
             earliest AS (
                SELECT DISTINCT ON (pph.product_id)
                    pph.product_id,
                    pph.id AS price_history_id,
                    pph.retail_price,
                    pph.hpp,
                    pph.effective_at
                FROM public.product_price_histories pph
                INNER JOIN input_ids i ON i.product_id = pph.product_id
                ORDER BY pph.product_id, pph.effective_at ASC, pph.id ASC
             )
             SELECT
                i.product_id AS requested_product_id,
                COALESCE(m.price_history_id, e.price_history_id) AS price_history_id,
                COALESCE(m.retail_price, e.retail_price) AS retail_price,
                COALESCE(m.hpp, e.hpp) AS hpp,
                COALESCE(m.effective_at, e.effective_at) AS effective_at,
                CASE
                    WHEN m.price_history_id IS NOT NULL THEN $3::text
                    WHEN e.price_history_id IS NOT NULL THEN $4::text
                    ELSE NULL
                END AS hpp_basis
             FROM input_ids i
             LEFT JOIN matched m ON m.product_id = i.product_id
             LEFT JOIN earliest e ON e.product_id = i.product_id`,
            [uniqueIds, cutoff, matchedBasis, HPP_BASIS.INITIAL_FALLBACK]
        );

        const resolvedMap = new Map();
        for (const row of rows) {
            if (!row.price_history_id || !row.hpp_basis) {
                throw new AppError('Histori harga produk tidak ditemukan.', 404);
            }
            resolvedMap.set(
                row.requested_product_id,
                formatResolvedPrice(row, row.hpp_basis)
            );
        }

        if (resolvedMap.size !== uniqueIds.length) {
            throw new AppError('Histori harga produk tidak ditemukan.', 404);
        }

        return resolvedMap;
    }

    return {
        listProductPriceHistories,
        resolveProductPriceAt,
        resolveProductsPriceBatch,
    };
}

module.exports = {
    HPP_BASIS,
    createPriceHistoryService,
};
