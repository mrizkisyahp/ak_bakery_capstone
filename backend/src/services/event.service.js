const defaultDb = require('../config/db');
const { createAuditService } = require('./audit.service');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const { buildHalfOpenEventRange } = require('../utils/wibDate.util');
const {
    normalizeUuid,
    isValidUuid,
    escapeLikePattern,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');

const SUPERADMIN_ONLY_EVENT_FIELDS = Object.freeze(['name', 'is_active']);

const EVENT_COLUMNS =
    'version, id, name, description, image_url, is_active, is_published, created_at, updated_at';

const PERIOD_COLUMNS =
    'version, id, event_id, starts_at, ends_at, location, created_at, updated_at';

const EVENT_SORT_COLUMNS = Object.freeze({
    name: 'name',
    created_at: 'created_at',
    updated_at: 'updated_at',
});

const PERIOD_SORT_COLUMNS = Object.freeze({
    starts_at: 'p.starts_at',
    ends_at: 'p.ends_at',
    created_at: 'p.created_at',
    updated_at: 'p.updated_at',
});

const PUBLIC_EVENT_STATUS_SET = new Set(['all', 'active', 'ongoing', 'upcoming', 'completed']);

function toIsoStringOrNull(value) {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function formatPublicEvent(row, periods, topProducts) {
    return {
        id: row.id,
        name: row.name,
        description: row.description ? row.description : null,
        image_url: row.image_url ? row.image_url : null,
        status: row.status,
        starts_at: toIsoStringOrNull(row.primary_starts_at),
        ends_at: toIsoStringOrNull(row.primary_ends_at),
        location: row.primary_location,
        periods: periods.map((p) => ({
            id: p.id,
            starts_at: toIsoStringOrNull(p.starts_at),
            ends_at: toIsoStringOrNull(p.ends_at),
            location: p.location,
        })),
        top_products: topProducts.map((tp) => ({
            id: tp.product_id,
            name: tp.product_name,
            primary_image_url: tp.primary_image_url || null,
        })),
    };
}

function formatEvent(row) {
    return {
        id: row.id,
        name: row.name,
        description: row.description ?? null,
        image_url: row.image_url ?? null,
        is_active: row.is_active,
        is_published: row.is_published,
        version: Number(row.version),
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function formatPeriod(row) {
    return {
        id: row.id,
        event_id: row.event_id,
        event_name: row.event_name !== undefined ? row.event_name : undefined,
        event_is_active: row.event_is_active !== undefined ? row.event_is_active : undefined,
        event_is_published:
            row.event_is_published !== undefined ? row.event_is_published : undefined,
        starts_at: row.starts_at,
        ends_at: row.ends_at,
        location: row.location,
        version: Number(row.version),
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

function normalizeRequiredText(rawValue, label) {
    if (typeof rawValue !== 'string') {
        throw new AppError(`${label} wajib berupa teks.`, 400);
    }
    const trimmed = rawValue.trim();
    if (trimmed.length === 0) {
        throw new AppError(`${label} wajib diisi.`, 400);
    }
    return trimmed;
}

function normalizeNullableText(rawValue, label) {
    if (rawValue === null || rawValue === undefined) {
        return null;
    }
    if (typeof rawValue !== 'string') {
        throw new AppError(`${label} wajib berupa teks atau null.`, 400);
    }
    const trimmed = rawValue.trim();
    return trimmed.length === 0 ? null : trimmed;
}

function normalizeNullableHttpUrl(rawValue, label, maxLen = 2048) {
    if (rawValue === null || rawValue === undefined) {
        return null;
    }
    if (typeof rawValue !== 'string') {
        throw new AppError(`${label} wajib berupa teks URL atau null.`, 400);
    }
    const trimmed = rawValue.trim();
    if (trimmed.length === 0) {
        return null;
    }
    if (trimmed.length > maxLen) {
        throw new AppError(`${label} maksimal ${maxLen} karakter.`, 400);
    }
    if (trimmed.includes('\u0000')) {
        throw new AppError(`${label} mengandung karakter yang tidak diizinkan.`, 400);
    }
    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw new AppError(`${label} harus berupa URL http:// atau https:// yang valid.`, 400);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new AppError(`${label} harus berupa URL http:// atau https:// yang valid.`, 400);
    }
    return trimmed;
}

function buildEventAuditSnapshot(row) {
    return {
        name: row.name,
        description: row.description ?? null,
        image_url: row.image_url ?? null,
        is_active: row.is_active,
        is_published: row.is_published,
        version: Number(row.version),
    };
}

function buildPeriodAuditSnapshot(row) {
    return {
        event_id: row.event_id,
        starts_at:
            row.starts_at instanceof Date ? row.starts_at.toISOString() : row.starts_at,
        ends_at: row.ends_at instanceof Date ? row.ends_at.toISOString() : row.ends_at,
        location: row.location,
        version: Number(row.version),
    };
}

function mapPgEventError(error) {
    if (!error) return error;

    if (error.code === '23503') {
        return new AppError(
            'Data event masih direferensikan oleh entitas lain dan tidak dapat dihapus.',
            409
        );
    }

    if (error.code === '22P02' || error.code === '23514') {
        return new AppError('Data event atau periode tidak memenuhi aturan validasi.', 400);
    }

    return error;
}

async function defaultCheckPeriodExternalDependencies(client, { periodId, startsAt, endsAt }) {
    const startsIso = startsAt instanceof Date ? startsAt.toISOString() : startsAt;
    const endsIso = endsAt instanceof Date ? endsAt.toISOString() : endsAt;

    const { rows: [regRow] } = await client.query(
        `SELECT
            to_regclass('public.event_daily_stocks') IS NOT NULL AS has_daily_stocks,
            to_regclass('public.stock_deliveries') IS NOT NULL AS has_deliveries,
            to_regclass('public.stock_delivery_items') IS NOT NULL AS has_delivery_items,
            to_regclass('public.sales') IS NOT NULL AS has_sales,
            to_regclass('public.feedbacks') IS NOT NULL AS has_feedbacks`
    );

    if (!regRow) {
        return { ok: true };
    }

    if (regRow.has_daily_stocks) {
        const { rows: [stockRow] } = await client.query(
            `SELECT EXISTS (
                SELECT 1
                FROM public.event_daily_stocks
                WHERE period_id = $1
                  AND (
                    stock_date < ($2::timestamptz AT TIME ZONE 'Asia/Jakarta')::date
                    OR stock_date > (($3::timestamptz - interval '1 microsecond') AT TIME ZONE 'Asia/Jakarta')::date
                  )
             ) AS has_out_of_range`,
            [periodId, startsIso, endsIso]
        );
        if (stockRow && stockRow.has_out_of_range) {
            return {
                ok: false,
                reason: 'Terdapat alokasi stok harian event di luar rentang periode baru.',
            };
        }
    }

    if (regRow.has_deliveries && regRow.has_delivery_items) {
        const { rows: [deliveryRow] } = await client.query(
            `SELECT EXISTS (
                SELECT 1
                FROM public.stock_deliveries d
                JOIN public.stock_delivery_items i ON i.delivery_id = d.id
                WHERE d.period_id = $1
                  AND i.status <> 'CANCELLED'
                  AND i.received_on IS NOT NULL
                  AND (
                    i.received_on < ($2::timestamptz AT TIME ZONE 'Asia/Jakarta')::date
                    OR i.received_on > (($3::timestamptz - interval '1 microsecond') AT TIME ZONE 'Asia/Jakarta')::date
                    OR (
                      i.received_at IS NOT NULL
                      AND (i.received_at < $2::timestamptz OR i.received_at >= $3::timestamptz)
                    )
                  )
             ) AS has_out_of_range`,
            [periodId, startsIso, endsIso]
        );
        if (deliveryRow && deliveryRow.has_out_of_range) {
            return {
                ok: false,
                reason: 'Terdapat penerimaan pengiriman stok di luar rentang periode baru.',
            };
        }
    }

    if (regRow.has_sales) {
        const { rows: [salesRow] } = await client.query(
            `SELECT EXISTS (
                SELECT 1
                FROM public.sales
                WHERE period_id = $1
                  AND (
                    (
                      timing_basis = 'EXACT'
                      AND transaction_at IS NOT NULL
                      AND (transaction_at < $2::timestamptz OR transaction_at >= $3::timestamptz)
                    )
                    OR transaction_date < ($2::timestamptz AT TIME ZONE 'Asia/Jakarta')::date
                    OR transaction_date > (($3::timestamptz - interval '1 microsecond') AT TIME ZONE 'Asia/Jakarta')::date
                  )
             ) AS has_out_of_range`,
            [periodId, startsIso, endsIso]
        );
        if (salesRow && salesRow.has_out_of_range) {
            return {
                ok: false,
                reason: 'Terdapat transaksi penjualan event di luar rentang periode baru.',
            };
        }
    }

    if (regRow.has_feedbacks) {
        const { rows: [feedbackRow] } = await client.query(
            `SELECT EXISTS (
                SELECT 1
                FROM public.feedbacks
                WHERE period_id = $1
                  AND (submitted_at < $2::timestamptz OR submitted_at >= $3::timestamptz)
             ) AS has_out_of_range`,
            [periodId, startsIso, endsIso]
        );
        if (feedbackRow && feedbackRow.has_out_of_range) {
            return {
                ok: false,
                reason: 'Terdapat feedback QR event di luar rentang periode baru.',
            };
        }
    }

    return { ok: true };
}

function createEventService({
    db = defaultDb,
    auditService = createAuditService({ db }),
    checkPeriodExternalDependencies = defaultCheckPeriodExternalDependencies,
} = {}) {
    async function listEvents({
        page = 1,
        limit = 20,
        isActive,
        isPublished,
        search,
        sortBy = 'created_at',
        sortOrder = 'DESC',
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
        if (isPublished !== undefined && typeof isPublished !== 'boolean') {
            throw new AppError('Parameter is_published wajib berupa boolean.', 400);
        }

        const normalizedDir = String(sortOrder || 'DESC').toUpperCase();
        const sort = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: EVENT_SORT_COLUMNS,
            defaultSortBy: 'created_at',
            defaultSortOrder: 'DESC',
            tieBreakerSql: normalizedDir === 'ASC' ? 'id ASC' : 'id DESC',
        });

        const conditions = [];
        const params = [];

        if (isActive !== undefined) {
            params.push(isActive);
            conditions.push(`is_active = $${params.length}`);
        }

        if (isPublished !== undefined) {
            params.push(isPublished);
            conditions.push(`is_published = $${params.length}`);
        }

        if (typeof search === 'string' && search.trim().length > 0) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            conditions.push(
                `(name ILIKE $${params.length} ESCAPE '\\' OR COALESCE(description, '') ILIKE $${params.length} ESCAPE '\\')`
            );
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const countSql = `SELECT count(*)::int AS total FROM public.events ${whereClause}`;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];
        const listSql = `
            SELECT ${EVENT_COLUMNS}
            FROM public.events
            ${whereClause}
            ORDER BY ${sort.orderClause}
            LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
        `;

        const { rows } = await db.query(listSql, dataParams);

        return {
            events: rows.map(formatEvent),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function listPublicEvents({
        page = 1,
        limit = 20,
        status = 'all',
    } = {}) {
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa bilangan bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new AppError('Parameter limit wajib berupa bilangan bulat 1-100.', 400);
        }
        if (typeof status !== 'string' || !PUBLIC_EVENT_STATUS_SET.has(status)) {
            throw new AppError(
                'Parameter status harus salah satu dari all, active, ongoing, upcoming, completed.',
                400
            );
        }

        const classifiedCte = `
            WITH ref_time AS (
                SELECT NOW() AS ts
            ),
            event_classified AS (
                SELECT
                    e.id,
                    e.name,
                    e.description,
                    e.image_url,
                    primary_period.starts_at AS primary_starts_at,
                    primary_period.ends_at AS primary_ends_at,
                    primary_period.location AS primary_location,
                    primary_period.computed_status AS status
                FROM public.events e
                CROSS JOIN ref_time rt
                CROSS JOIN LATERAL (
                    SELECT
                        ep.id,
                        ep.starts_at,
                        ep.ends_at,
                        ep.location,
                        CASE
                            WHEN ep.starts_at <= rt.ts AND ep.ends_at > rt.ts THEN 'ongoing'
                            WHEN ep.starts_at > rt.ts THEN 'upcoming'
                            ELSE 'completed'
                        END AS computed_status,
                        CASE
                            WHEN ep.starts_at <= rt.ts AND ep.ends_at > rt.ts THEN 1
                            WHEN ep.starts_at > rt.ts THEN 2
                            ELSE 3
                        END AS priority_rank
                    FROM public.event_periods ep
                    WHERE ep.event_id = e.id
                    ORDER BY
                        priority_rank ASC,
                        CASE
                            WHEN ep.starts_at > rt.ts OR (ep.starts_at <= rt.ts AND ep.ends_at > rt.ts)
                                THEN ep.starts_at
                        END ASC NULLS LAST,
                        CASE WHEN ep.ends_at <= rt.ts THEN ep.ends_at END DESC NULLS LAST,
                        CASE WHEN ep.ends_at <= rt.ts THEN ep.starts_at END DESC NULLS LAST,
                        ep.id ASC
                    LIMIT 1
                ) primary_period
                WHERE e.is_active = true
                  AND e.is_published = true
            )
        `;

        const filterParams = [];
        let statusWhere = '';
        if (status === 'active') {
            statusWhere = `WHERE status IN ('ongoing', 'upcoming')`;
        } else if (status !== 'all') {
            filterParams.push(status);
            statusWhere = `WHERE status = $1`;
        }

        const { rows: [countRow] } = await db.query(
            `${classifiedCte}
             SELECT count(*)::int AS total
             FROM event_classified
             ${statusWhere}`,
            filterParams
        );
        const total = countRow ? Number(countRow.total) : 0;

        if (total === 0) {
            return {
                events: [],
                pagination: buildPaginationMeta({ page, limit, total: 0 }),
            };
        }

        const offset = (page - 1) * limit;
        const orderClause =
            status === 'completed'
                ? 'primary_ends_at DESC, primary_starts_at DESC, id ASC'
                : `CASE status WHEN 'ongoing' THEN 1 WHEN 'upcoming' THEN 2 ELSE 3 END ASC,
                   CASE WHEN status IN ('ongoing', 'upcoming') THEN primary_starts_at END ASC NULLS LAST,
                   CASE WHEN status = 'completed' THEN primary_ends_at END DESC NULLS LAST,
                   id ASC`;

        const dataParams = [...filterParams, limit, offset];
        const { rows: eventRows } = await db.query(
            `${classifiedCte}
             SELECT id, name, description, image_url, primary_starts_at, primary_ends_at, primary_location, status
             FROM event_classified
             ${statusWhere}
             ORDER BY ${orderClause}
             LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
            dataParams
        );

        if (eventRows.length === 0) {
            return {
                events: [],
                pagination: buildPaginationMeta({ page, limit, total }),
            };
        }

        const eventIds = eventRows.map((row) => row.id);
        const [{ rows: periodRows }, { rows: topProductRows }] = await Promise.all([
            db.query(
                `WITH ranked_periods AS (
                    SELECT id,
                           event_id,
                           starts_at,
                           ends_at,
                           location,
                           ROW_NUMBER() OVER (
                               PARTITION BY event_id
                               ORDER BY starts_at DESC, id ASC
                           ) AS rn
                    FROM public.event_periods
                    WHERE event_id = ANY($1::uuid[])
                 )
                 SELECT id, event_id, starts_at, ends_at, location
                 FROM ranked_periods
                 WHERE rn <= 24
                 ORDER BY starts_at DESC, id ASC`,
                [eventIds]
            ),
            db.query(
                `WITH ranked AS (
                    SELECT
                        ep.event_id,
                        p.id AS product_id,
                        p.name AS product_name,
                        ROW_NUMBER() OVER (
                            PARTITION BY ep.event_id
                            ORDER BY SUM(si.quantity) DESC, p.name ASC, p.id ASC
                        ) AS rn
                    FROM public.event_periods ep
                    INNER JOIN public.sales s
                        ON s.period_id = ep.id
                       AND s.status = 'POSTED'
                    INNER JOIN public.sale_items si
                        ON si.sale_id = s.id
                       AND si.product_id IS NOT NULL
                    INNER JOIN public.products p
                        ON p.id = si.product_id
                       AND p.is_active = true
                       AND p.is_published = true
                    WHERE ep.event_id = ANY($1::uuid[])
                    GROUP BY ep.event_id, p.id, p.name
                 )
                 SELECT
                    r.event_id,
                    r.product_id,
                    r.product_name,
                    img.url AS primary_image_url
                 FROM ranked r
                 LEFT JOIN LATERAL (
                    SELECT pi.url
                    FROM public.product_images pi
                    WHERE pi.product_id = r.product_id
                    ORDER BY pi.is_primary DESC, pi.position ASC, pi.id ASC
                    LIMIT 1
                 ) img ON true
                 WHERE r.rn <= 2
                 ORDER BY r.event_id ASC, r.rn ASC`,
                [eventIds]
            ),
        ]);

        const periodsByEvent = new Map();
        for (const pRow of periodRows) {
            if (!periodsByEvent.has(pRow.event_id)) {
                periodsByEvent.set(pRow.event_id, []);
            }
            periodsByEvent.get(pRow.event_id).push(pRow);
        }

        const topProductsByEvent = new Map();
        for (const tpRow of topProductRows) {
            if (!topProductsByEvent.has(tpRow.event_id)) {
                topProductsByEvent.set(tpRow.event_id, []);
            }
            topProductsByEvent.get(tpRow.event_id).push(tpRow);
        }

        return {
            events: eventRows.map((row) =>
                formatPublicEvent(
                    row,
                    periodsByEvent.get(row.id) || [],
                    topProductsByEvent.get(row.id) || []
                )
            ),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getEventById(eventId) {
        if (!isValidUuid(eventId)) {
            throw new AppError('Format ID event harus berupa UUID yang valid.', 400);
        }

        const normalizedEventId = normalizeUuid(eventId);
        const { rows } = await db.query(
            `SELECT ${EVENT_COLUMNS}
             FROM public.events
             WHERE id = $1`,
            [normalizedEventId]
        );

        const event = rows[0];
        if (!event) {
            throw new AppError('Event tidak ditemukan.', 404);
        }

        return formatEvent(event);
    }

    async function createEvent({ actorId, actorSessionId, data }) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data event wajib diisi.', 400);
        }

        const eventName = normalizeRequiredText(data.name, 'Nama event');
        const eventDescription = normalizeNullableText(data.description, 'Deskripsi event');
        const eventImageUrl = normalizeNullableHttpUrl(data.image_url, 'URL gambar event');
        if (data.is_active !== undefined && typeof data.is_active !== 'boolean') {
            throw new AppError('Status is_active wajib berupa boolean.', 400);
        }
        if (data.is_published !== undefined && typeof data.is_published !== 'boolean') {
            throw new AppError('Status is_published wajib berupa boolean.', 400);
        }
        const isActive = data.is_active !== undefined ? data.is_active : true;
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

            const { rows: [inserted] } = await client.query(
                `INSERT INTO public.events (name, description, image_url, is_active, is_published)
                 VALUES ($1, $2, $3, $4, $5)
                 RETURNING ${EVENT_COLUMNS}`,
                [eventName, eventDescription, eventImageUrl, isActive, isPublished]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'EVENT_CREATED',
                entityType: 'EVENT',
                entityId: inserted.id,
                beforeData: null,
                afterData: buildEventAuditSnapshot(inserted),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatEvent(inserted);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgEventError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function updateEvent({ actorId, actorSessionId, eventId, data }) {
        if (!isValidUuid(eventId)) {
            throw new AppError('Format ID event harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pembaruan event wajib diisi.', 400);
        }

        const requestedName =
            data.name !== undefined ? normalizeRequiredText(data.name, 'Nama event') : undefined;
        const hasDescField =
            Object.prototype.hasOwnProperty.call(data, 'description') &&
            data.description !== undefined;
        const requestedDescription = hasDescField
            ? normalizeNullableText(data.description, 'Deskripsi event')
            : undefined;
        const hasImageUrlField =
            Object.prototype.hasOwnProperty.call(data, 'image_url') &&
            data.image_url !== undefined;
        const requestedImageUrl = hasImageUrlField
            ? normalizeNullableHttpUrl(data.image_url, 'URL gambar event')
            : undefined;
        if (data.is_active !== undefined && typeof data.is_active !== 'boolean') {
            throw new AppError('Status is_active wajib berupa boolean.', 400);
        }
        if (data.is_published !== undefined && typeof data.is_published !== 'boolean') {
            throw new AppError('Status is_published wajib berupa boolean.', 400);
        }

        const normalizedEventId = normalizeUuid(eventId);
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
                const forbiddenField = SUPERADMIN_ONLY_EVENT_FIELDS.find(
                    (field) =>
                        Object.prototype.hasOwnProperty.call(data, field) &&
                        data[field] !== undefined
                );
                if (forbiddenField) {
                    throw new AppError(
                        'Role ADMIN tidak diizinkan mengubah field master atau status operasional event.',
                        403
                    );
                }
            }

            const { rows } = await client.query(
                `SELECT ${EVENT_COLUMNS}
                 FROM public.events
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedEventId]
            );
            const target = rows[0];

            if (!target) {
                throw new AppError('Event tidak ditemukan.', 404);
            }

            if (data.version === undefined || String(target.version) !== String(data.version)) {
                throw new AppError(
                    'Data event telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const nextName = requestedName !== undefined ? requestedName : target.name;
            const nextDescription = hasDescField ? requestedDescription : target.description;
            const nextImageUrl = hasImageUrlField ? requestedImageUrl : target.image_url;
            const nextIsActive = data.is_active !== undefined ? data.is_active : target.is_active;
            const nextIsPublished =
                data.is_published !== undefined ? data.is_published : target.is_published;

            const { rows: [updated] } = await client.query(
                `UPDATE public.events
                 SET name = $1,
                     description = $2,
                     image_url = $3,
                     is_active = $4,
                     is_published = $5,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $6
                 RETURNING ${EVENT_COLUMNS}`,
                [
                    nextName,
                    nextDescription,
                    nextImageUrl,
                    nextIsActive,
                    nextIsPublished,
                    normalizedEventId,
                ]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'EVENT_UPDATED',
                entityType: 'EVENT',
                entityId: updated.id,
                beforeData: buildEventAuditSnapshot(target),
                afterData: buildEventAuditSnapshot(updated),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatEvent(updated);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgEventError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function listPeriods({
        page = 1,
        limit = 20,
        eventId,
        activeOnly,
        search,
        sortBy = 'starts_at',
        sortOrder = 'DESC',
    } = {}) {
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa bilangan bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new AppError('Parameter limit wajib berupa bilangan bulat 1-100.', 400);
        }
        if (eventId !== undefined && !isValidUuid(eventId)) {
            throw new AppError('Format event_id harus berupa UUID yang valid.', 400);
        }
        if (activeOnly !== undefined && typeof activeOnly !== 'boolean') {
            throw new AppError('Parameter active_only wajib berupa boolean.', 400);
        }

        const normalizedDir = String(sortOrder || 'DESC').toUpperCase();
        const sort = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: PERIOD_SORT_COLUMNS,
            defaultSortBy: 'starts_at',
            defaultSortOrder: 'DESC',
            tieBreakerSql: normalizedDir === 'ASC' ? 'p.id ASC' : 'p.id DESC',
        });

        const conditions = [];
        const params = [];

        if (eventId !== undefined) {
            params.push(normalizeUuid(eventId));
            conditions.push(`p.event_id = $${params.length}`);
        }

        if (activeOnly === true) {
            conditions.push(
                'e.is_active = true AND p.starts_at <= statement_timestamp() AND p.ends_at > statement_timestamp()'
            );
        } else if (activeOnly === false) {
            conditions.push(
                '(e.is_active = false OR p.starts_at > statement_timestamp() OR p.ends_at <= statement_timestamp())'
            );
        }

        if (typeof search === 'string' && search.trim().length > 0) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            conditions.push(
                `(p.location ILIKE $${params.length} ESCAPE '\\' OR e.name ILIKE $${params.length} ESCAPE '\\')`
            );
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const countSql = `
            SELECT count(*)::int AS total
            FROM public.event_periods p
            JOIN public.events e ON e.id = p.event_id
            ${whereClause}
        `;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];
        const listSql = `
            SELECT p.version, p.id, p.event_id, p.starts_at, p.ends_at, p.location,
                   p.created_at, p.updated_at,
                   e.name AS event_name,
                   e.is_active AS event_is_active,
                   e.is_published AS event_is_published
            FROM public.event_periods p
            JOIN public.events e ON e.id = p.event_id
            ${whereClause}
            ORDER BY ${sort.orderClause}
            LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
        `;

        const { rows } = await db.query(listSql, dataParams);

        return {
            periods: rows.map(formatPeriod),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getPeriodById(periodId) {
        if (!isValidUuid(periodId)) {
            throw new AppError('Format ID periode event harus berupa UUID yang valid.', 400);
        }

        const normalizedPeriodId = normalizeUuid(periodId);
        const { rows } = await db.query(
            `SELECT p.version, p.id, p.event_id, p.starts_at, p.ends_at, p.location,
                    p.created_at, p.updated_at,
                    e.name AS event_name,
                    e.is_active AS event_is_active,
                    e.is_published AS event_is_published
             FROM public.event_periods p
             JOIN public.events e ON e.id = p.event_id
             WHERE p.id = $1`,
            [normalizedPeriodId]
        );

        const period = rows[0];
        if (!period) {
            throw new AppError('Periode event tidak ditemukan.', 404);
        }

        return formatPeriod(period);
    }

    async function createPeriod({ actorId, actorSessionId, data }) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data periode event wajib diisi.', 400);
        }
        if (!isValidUuid(data.event_id)) {
            throw new AppError('Format ID event harus berupa UUID yang valid.', 400);
        }

        const eventId = normalizeUuid(data.event_id);
        const location = normalizeRequiredText(data.location, 'Lokasi periode event');
        const range = buildHalfOpenEventRange({
            startsAt: data.starts_at,
            endsAt: data.ends_at,
        });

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

            const { rows: eventRows } = await client.query(
                `SELECT id, name, is_active, is_published
                 FROM public.events
                 WHERE id = $1
                 FOR SHARE`,
                [eventId]
            );
            const parentEvent = eventRows[0];

            if (!parentEvent) {
                throw new AppError('Event tidak ditemukan.', 404);
            }
            if (!parentEvent.is_active) {
                throw new AppError('Event tidak aktif.', 400);
            }

            const { rows: [inserted] } = await client.query(
                `INSERT INTO public.event_periods (event_id, starts_at, ends_at, location)
                 VALUES ($1, $2, $3, $4)
                 RETURNING ${PERIOD_COLUMNS}`,
                [eventId, range.startsAt.toISOString(), range.endsAt.toISOString(), location]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'EVENT_PERIOD_CREATED',
                entityType: 'EVENT_PERIOD',
                entityId: inserted.id,
                beforeData: null,
                afterData: buildPeriodAuditSnapshot(inserted),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatPeriod({
                ...inserted,
                event_name: parentEvent.name,
                event_is_active: parentEvent.is_active,
                event_is_published: parentEvent.is_published,
            });
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgEventError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function updatePeriod({ actorId, actorSessionId, periodId, data }) {
        if (!isValidUuid(periodId)) {
            throw new AppError('Format ID periode event harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pembaruan periode event wajib diisi.', 400);
        }

        const requestedLocation =
            data.location !== undefined
                ? normalizeRequiredText(data.location, 'Lokasi periode event')
                : undefined;

        const normalizedPeriodId = normalizeUuid(periodId);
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
                `SELECT ${PERIOD_COLUMNS}
                 FROM public.event_periods
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedPeriodId]
            );
            const target = rows[0];

            if (!target) {
                throw new AppError('Periode event tidak ditemukan.', 404);
            }

            if (data.version === undefined || String(target.version) !== String(data.version)) {
                throw new AppError(
                    'Data periode event telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            const { rows: [parentEvent] } = await client.query(
                `SELECT id, name, is_active, is_published
                 FROM public.events
                 WHERE id = $1`,
                [target.event_id]
            );

            const targetStartsMs = new Date(target.starts_at).getTime();
            const targetEndsMs = new Date(target.ends_at).getTime();

            const nextRange = buildHalfOpenEventRange({
                startsAt: data.starts_at !== undefined ? data.starts_at : target.starts_at,
                endsAt: data.ends_at !== undefined ? data.ends_at : target.ends_at,
            });

            const rangeChanged =
                nextRange.startsAt.getTime() !== targetStartsMs ||
                nextRange.endsAt.getTime() !== targetEndsMs;

            if (rangeChanged) {
                const { rows: conflictingAssignments } = await client.query(
                    `SELECT id
                     FROM public.event_assignments
                     WHERE period_id = $1
                       AND revoked_at IS NULL
                       AND (starts_at < $2 OR ends_at > $3)
                     FOR SHARE`,
                    [
                        normalizedPeriodId,
                        nextRange.startsAt.toISOString(),
                        nextRange.endsAt.toISOString(),
                    ]
                );

                if (conflictingAssignments.length > 0) {
                    throw new AppError(
                        'Rentang periode baru tidak mencakup seluruh penugasan SPG aktif yang terkait.',
                        409
                    );
                }

                const depCheck = await checkPeriodExternalDependencies(client, {
                    periodId: normalizedPeriodId,
                    startsAt: nextRange.startsAt,
                    endsAt: nextRange.endsAt,
                });
                if (!depCheck || depCheck.ok !== true) {
                    throw new AppError(
                        (depCheck && depCheck.reason) ||
                            'Terdapat data operasional event di luar rentang periode baru.',
                        409
                    );
                }
            }

            const nextLocation =
                requestedLocation !== undefined ? requestedLocation : target.location;

            const { rows: [updated] } = await client.query(
                `UPDATE public.event_periods
                 SET starts_at = $1,
                     ends_at = $2,
                     location = $3,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $4
                 RETURNING ${PERIOD_COLUMNS}`,
                [
                    nextRange.startsAt.toISOString(),
                    nextRange.endsAt.toISOString(),
                    nextLocation,
                    normalizedPeriodId,
                ]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'EVENT_PERIOD_UPDATED',
                entityType: 'EVENT_PERIOD',
                entityId: updated.id,
                beforeData: buildPeriodAuditSnapshot(target),
                afterData: buildPeriodAuditSnapshot(updated),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatPeriod({
                ...updated,
                event_name: parentEvent ? parentEvent.name : undefined,
                event_is_active: parentEvent ? parentEvent.is_active : undefined,
                event_is_published: parentEvent ? parentEvent.is_published : undefined,
            });
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgEventError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    function normalizeDeleteReason(rawReason) {
        if (typeof rawReason !== 'string') {
            throw new AppError('Alasan penghapusan wajib berupa teks.', 400);
        }
        const trimmed = rawReason.trim();
        if (trimmed.length < 5) {
            throw new AppError('Alasan penghapusan minimal 5 karakter.', 400);
        }
        if (trimmed.length > 500) {
            throw new AppError('Alasan penghapusan maksimal 500 karakter.', 400);
        }
        if (trimmed.includes('\u0000')) {
            throw new AppError('Alasan penghapusan mengandung karakter yang tidak diizinkan.', 400);
        }
        return trimmed;
    }

    async function computePeriodDeleteImpact(queryable, periodId) {
        const { rows } = await queryable.query(
            `SELECT
                (SELECT COUNT(*)::int FROM public.sales WHERE period_id = $1 AND status = 'POSTED') AS sales_posted_count,
                (SELECT COUNT(*)::int FROM public.sales WHERE period_id = $1 AND status = 'VOID') AS sales_void_count,
                (SELECT COALESCE(SUM(total_amount), 0)::numeric(18,2) FROM public.sales WHERE period_id = $1 AND status = 'POSTED') AS posted_sales_revenue,
                (SELECT COUNT(*)::int FROM public.sale_items si JOIN public.sales s ON s.id = si.sale_id WHERE s.period_id = $1) AS sale_items_count,
                (SELECT COUNT(*)::int FROM public.sale_item_components sic JOIN public.sale_items si ON si.id = sic.sale_item_id JOIN public.sales s ON s.id = si.sale_id WHERE s.period_id = $1) AS sale_item_components_count,
                (SELECT COUNT(*)::int FROM public.expenses WHERE period_id = $1 AND status = 'POSTED') AS expenses_posted_count,
                (SELECT COUNT(*)::int FROM public.expenses WHERE period_id = $1 AND status = 'VOID') AS expenses_void_count,
                (SELECT COALESCE(SUM(amount), 0)::numeric(18,2) FROM public.expenses WHERE period_id = $1 AND status = 'POSTED') AS posted_expenses_amount,
                (SELECT COUNT(*)::int FROM public.event_assignments WHERE period_id = $1) AS event_assignments_count,
                (SELECT COUNT(*)::int FROM public.event_daily_stocks WHERE period_id = $1) AS event_daily_stocks_count,
                (SELECT COUNT(*)::int FROM public.stock_deliveries WHERE period_id = $1) AS stock_deliveries_count,
                (SELECT COUNT(*)::int FROM public.stock_delivery_items sdi JOIN public.stock_deliveries sd ON sd.id = sdi.delivery_id WHERE sd.period_id = $1) AS stock_delivery_items_count,
                (SELECT COUNT(*)::int FROM public.stock_history sh JOIN public.event_daily_stocks eds ON eds.id = sh.daily_stock_id WHERE eds.period_id = $1) AS stock_history_count,
                (SELECT COUNT(*)::int FROM public.feedback_links WHERE period_id = $1) AS feedback_links_count,
                (SELECT COUNT(*)::int FROM public.feedbacks WHERE period_id = $1) AS feedbacks_count`,
            [periodId]
        );
        const r = rows[0] || {};
        const postedSalesRevenue = Number(r.posted_sales_revenue || 0);
        const postedExpensesAmount = Number(r.posted_expenses_amount || 0);
        const counts = {
            sales_posted: Number(r.sales_posted_count || 0),
            sales_void: Number(r.sales_void_count || 0),
            sale_items: Number(r.sale_items_count || 0),
            sale_item_components: Number(r.sale_item_components_count || 0),
            expenses_posted: Number(r.expenses_posted_count || 0),
            expenses_void: Number(r.expenses_void_count || 0),
            event_assignments: Number(r.event_assignments_count || 0),
            event_daily_stocks: Number(r.event_daily_stocks_count || 0),
            stock_deliveries: Number(r.stock_deliveries_count || 0),
            stock_delivery_items: Number(r.stock_delivery_items_count || 0),
            stock_history: Number(r.stock_history_count || 0),
            feedback_links: Number(r.feedback_links_count || 0),
            feedbacks: Number(r.feedbacks_count || 0),
        };
        const financial_impact = {
            lost_sales_revenue: postedSalesRevenue,
            lost_expenses_amount: postedExpensesAmount,
            net_cashflow_delta: postedExpensesAmount - postedSalesRevenue,
        };
        const warnings = [];
        if (counts.sales_posted > 0 || postedSalesRevenue > 0) {
            warnings.push(
                `${counts.sales_posted} transaksi penjualan aktif senilai Rp ${postedSalesRevenue.toLocaleString('id-ID')} akan dihapus permanen dan mengurangi omzet Dashboard.`
            );
        }
        if (counts.expenses_posted > 0 || postedExpensesAmount > 0) {
            warnings.push(
                `${counts.expenses_posted} catatan pengeluaran aktif senilai Rp ${postedExpensesAmount.toLocaleString('id-ID')} akan dihapus permanen.`
            );
        }
        if (counts.feedback_links > 0 || counts.feedbacks > 0) {
            warnings.push(
                `${counts.feedback_links} tautan QR ulasan akan mati permanen dan ${counts.feedbacks} ulasan pelanggan terkait akan terhapus.`
            );
        }
        if (counts.event_assignments > 0) {
            warnings.push(
                `${counts.event_assignments} penugasan SPG pada periode ini akan terhapus permanen.`
            );
        }
        warnings.push('Penghapusan bersifat permanen dan tidak dapat dikembalikan.');
        return { counts, financial_impact, warnings };
    }

    async function getPeriodDeleteImpact(periodId) {
        const normalizedPeriodId = normalizeUuid(periodId);
        if (!isValidUuid(normalizedPeriodId)) {
            throw new AppError('ID periode event tidak valid.', 400);
        }

        const { rows } = await db.query(
            `SELECT p.id, p.event_id, p.starts_at, p.ends_at, p.location, p.version,
                    e.name AS event_name
             FROM public.event_periods p
             INNER JOIN public.events e ON e.id = p.event_id
             WHERE p.id = $1`,
            [normalizedPeriodId]
        );
        const period = rows[0];
        if (!period) {
            throw new AppError('Periode event tidak ditemukan.', 404);
        }

        const impact = await computePeriodDeleteImpact(db, normalizedPeriodId);
        return {
            period: {
                id: period.id,
                event_id: period.event_id,
                event_name: period.event_name,
                location: period.location,
                starts_at: period.starts_at,
                ends_at: period.ends_at,
                version: Number(period.version),
            },
            ...impact,
        };
    }

    async function deletePeriod({ actorId, actorSessionId, periodId, reason, cascade } = {}) {
        const normalizedPeriodId = normalizeUuid(periodId);
        if (!isValidUuid(normalizedPeriodId)) {
            throw new AppError('ID periode event tidak valid.', 400);
        }
        const normalizedReason = normalizeDeleteReason(reason);
        if (cascade !== true) {
            throw new AppError(
                'Penghapusan periode event wajib menyertakan cascade: true.',
                400
            );
        }

        let client;
        let inTransaction = false;
        let rollbackError = null;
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
                `SELECT ${PERIOD_COLUMNS}
                 FROM public.event_periods
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedPeriodId]
            );
            const target = rows[0];
            if (!target) {
                throw new AppError('Periode event tidak ditemukan.', 404);
            }

            const { rows: [parentEvent] } = await client.query(
                `SELECT id, name
                 FROM public.events
                 WHERE id = $1`,
                [target.event_id]
            );

            const impact = await computePeriodDeleteImpact(client, normalizedPeriodId);

            const rStockHistory = await client.query(
                `DELETE FROM public.stock_history
                 WHERE daily_stock_id IN (SELECT id FROM public.event_daily_stocks WHERE period_id = $1)
                    OR sale_id IN (SELECT id FROM public.sales WHERE period_id = $1)
                    OR delivery_item_id IN (
                        SELECT sdi.id
                        FROM public.stock_delivery_items sdi
                        INNER JOIN public.stock_deliveries sd ON sd.id = sdi.delivery_id
                        WHERE sd.period_id = $1
                    )`,
                [normalizedPeriodId]
            );
            const rSaleComponents = await client.query(
                `DELETE FROM public.sale_item_components
                 WHERE sale_item_id IN (
                     SELECT si.id
                     FROM public.sale_items si
                     INNER JOIN public.sales s ON s.id = si.sale_id
                     WHERE s.period_id = $1
                 )`,
                [normalizedPeriodId]
            );
            const rSaleItems = await client.query(
                `DELETE FROM public.sale_items
                 WHERE sale_id IN (SELECT id FROM public.sales WHERE period_id = $1)`,
                [normalizedPeriodId]
            );
            const rSales = await client.query(
                `DELETE FROM public.sales WHERE period_id = $1`,
                [normalizedPeriodId]
            );
            const rExpenses = await client.query(
                `DELETE FROM public.expenses WHERE period_id = $1`,
                [normalizedPeriodId]
            );
            const rDeliveryItems = await client.query(
                `DELETE FROM public.stock_delivery_items
                 WHERE delivery_id IN (SELECT id FROM public.stock_deliveries WHERE period_id = $1)
                    OR daily_stock_id IN (SELECT id FROM public.event_daily_stocks WHERE period_id = $1)`,
                [normalizedPeriodId]
            );
            const rDeliveries = await client.query(
                `DELETE FROM public.stock_deliveries WHERE period_id = $1`,
                [normalizedPeriodId]
            );
            const rDailyStocks = await client.query(
                `DELETE FROM public.event_daily_stocks WHERE period_id = $1`,
                [normalizedPeriodId]
            );
            const rAssignments = await client.query(
                `DELETE FROM public.event_assignments WHERE period_id = $1`,
                [normalizedPeriodId]
            );
            const rFeedbacks = await client.query(
                `DELETE FROM public.feedbacks WHERE period_id = $1`,
                [normalizedPeriodId]
            );
            const rFeedbackLinks = await client.query(
                `DELETE FROM public.feedback_links WHERE period_id = $1`,
                [normalizedPeriodId]
            );
            await client.query(
                `DELETE FROM public.event_periods WHERE id = $1`,
                [normalizedPeriodId]
            );

            const deletedCounts = {
                stock_history: rStockHistory.rowCount || 0,
                sale_item_components: rSaleComponents.rowCount || 0,
                sale_items: rSaleItems.rowCount || 0,
                sales: rSales.rowCount || 0,
                expenses: rExpenses.rowCount || 0,
                stock_delivery_items: rDeliveryItems.rowCount || 0,
                stock_deliveries: rDeliveries.rowCount || 0,
                event_daily_stocks: rDailyStocks.rowCount || 0,
                event_assignments: rAssignments.rowCount || 0,
                feedbacks: rFeedbacks.rowCount || 0,
                feedback_links: rFeedbackLinks.rowCount || 0,
            };

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'EVENT_PERIOD_DELETED',
                entityType: 'EVENT_PERIOD',
                entityId: target.id,
                beforeData: {
                    ...buildPeriodAuditSnapshot(target),
                    event_name: parentEvent ? parentEvent.name : null,
                    deleted_counts: deletedCounts,
                    financial_impact: impact.financial_impact,
                },
                afterData: null,
                reason: normalizedReason,
            });

            await client.query('COMMIT');
            inTransaction = false;

            return {
                deleted_period_id: target.id,
                event_id: target.event_id,
                deleted_counts: deletedCounts,
                financial_impact: impact.financial_impact,
            };
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgEventError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function deleteEvent({ actorId, actorSessionId, eventId, reason } = {}) {
        const normalizedEventId = normalizeUuid(eventId);
        if (!isValidUuid(normalizedEventId)) {
            throw new AppError('ID event tidak valid.', 400);
        }
        const normalizedReason = normalizeDeleteReason(reason);

        let client;
        let inTransaction = false;
        let rollbackError = null;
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
                `SELECT ${EVENT_COLUMNS}
                 FROM public.events
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedEventId]
            );
            const target = rows[0];
            if (!target) {
                throw new AppError('Event tidak ditemukan.', 404);
            }

            const { rows: periodRows } = await client.query(
                `SELECT id
                 FROM public.event_periods
                 WHERE event_id = $1
                 ORDER BY id ASC
                 FOR UPDATE`,
                [normalizedEventId]
            );
            const periodIds = periodRows.map((p) => p.id);

            const deletedCounts = {
                event_periods: 0,
                stock_history: 0,
                stock_delivery_items: 0,
                stock_deliveries: 0,
                event_daily_stocks: 0,
                event_assignments: 0,
                feedbacks: 0,
                feedback_links: 0,
            };

            if (periodIds.length > 0) {
                const { rows: finRows } = await client.query(
                    `SELECT
                        (SELECT COUNT(*)::int FROM public.sales WHERE period_id = ANY($1::uuid[])) AS sales_count,
                        (SELECT COUNT(*)::int FROM public.expenses WHERE period_id = ANY($1::uuid[])) AS expenses_count`,
                    [periodIds]
                );
                const fin = finRows[0] || {};
                if (Number(fin.sales_count || 0) > 0 || Number(fin.expenses_count || 0) > 0) {
                    throw new AppError(
                        'Event ini sudah memiliki riwayat transaksi keuangan sehingga tidak dapat dihapus permanen. Sembunyikan event dari Landing Page untuk menonaktifkannya secara aman.',
                        409,
                        'EVENT_HAS_FINANCIAL_RECORDS'
                    );
                }

                const rStockHistory = await client.query(
                    `DELETE FROM public.stock_history
                     WHERE daily_stock_id IN (SELECT id FROM public.event_daily_stocks WHERE period_id = ANY($1::uuid[]))
                        OR delivery_item_id IN (
                            SELECT sdi.id
                            FROM public.stock_delivery_items sdi
                            INNER JOIN public.stock_deliveries sd ON sd.id = sdi.delivery_id
                            WHERE sd.period_id = ANY($1::uuid[])
                        )`,
                    [periodIds]
                );
                const rDeliveryItems = await client.query(
                    `DELETE FROM public.stock_delivery_items
                     WHERE delivery_id IN (SELECT id FROM public.stock_deliveries WHERE period_id = ANY($1::uuid[]))
                        OR daily_stock_id IN (SELECT id FROM public.event_daily_stocks WHERE period_id = ANY($1::uuid[]))`,
                    [periodIds]
                );
                const rDeliveries = await client.query(
                    `DELETE FROM public.stock_deliveries WHERE period_id = ANY($1::uuid[])`,
                    [periodIds]
                );
                const rDailyStocks = await client.query(
                    `DELETE FROM public.event_daily_stocks WHERE period_id = ANY($1::uuid[])`,
                    [periodIds]
                );
                const rAssignments = await client.query(
                    `DELETE FROM public.event_assignments WHERE period_id = ANY($1::uuid[])`,
                    [periodIds]
                );
                const rFeedbacks = await client.query(
                    `DELETE FROM public.feedbacks WHERE period_id = ANY($1::uuid[])`,
                    [periodIds]
                );
                const rFeedbackLinks = await client.query(
                    `DELETE FROM public.feedback_links WHERE period_id = ANY($1::uuid[])`,
                    [periodIds]
                );
                const rPeriods = await client.query(
                    `DELETE FROM public.event_periods WHERE id = ANY($1::uuid[])`,
                    [periodIds]
                );

                deletedCounts.stock_history = rStockHistory.rowCount || 0;
                deletedCounts.stock_delivery_items = rDeliveryItems.rowCount || 0;
                deletedCounts.stock_deliveries = rDeliveries.rowCount || 0;
                deletedCounts.event_daily_stocks = rDailyStocks.rowCount || 0;
                deletedCounts.event_assignments = rAssignments.rowCount || 0;
                deletedCounts.feedbacks = rFeedbacks.rowCount || 0;
                deletedCounts.feedback_links = rFeedbackLinks.rowCount || 0;
                deletedCounts.event_periods = rPeriods.rowCount || 0;
            }

            await client.query(
                `DELETE FROM public.events WHERE id = $1`,
                [normalizedEventId]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'EVENT_DELETED',
                entityType: 'EVENT',
                entityId: target.id,
                beforeData: {
                    ...buildEventAuditSnapshot(target),
                    deleted_counts: deletedCounts,
                },
                afterData: null,
                reason: normalizedReason,
            });

            await client.query('COMMIT');
            inTransaction = false;

            return {
                deleted_event_id: target.id,
                deleted_periods_count: deletedCounts.event_periods,
                deleted_counts: deletedCounts,
            };
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgEventError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    return {
        listEvents,
        listPublicEvents,
        getEventById,
        createEvent,
        updateEvent,
        deleteEvent,
        listPeriods,
        getPeriodById,
        createPeriod,
        updatePeriod,
        getPeriodDeleteImpact,
        deletePeriod,
    };
}

module.exports = {
    SUPERADMIN_ONLY_EVENT_FIELDS,
    createEventService,
    defaultCheckPeriodExternalDependencies,
};