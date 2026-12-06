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

const EVENT_COLUMNS =
    'version, id, name, description, image_url, is_active, created_at, updated_at';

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

function formatEvent(row) {
    return {
        id: row.id,
        name: row.name,
        description: row.description ?? null,
        image_url: row.image_url ?? null,
        is_active: row.is_active,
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
        const isActive = data.is_active !== undefined ? data.is_active : true;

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
                `INSERT INTO public.events (name, description, image_url, is_active)
                 VALUES ($1, $2, $3, $4)
                 RETURNING ${EVENT_COLUMNS}`,
                [eventName, eventDescription, eventImageUrl, isActive]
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

            if (data.version === undefined || String(target.version) !== String(data.version)) {
                throw new AppError(
                    'Data event telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409
                );
            }

            const nextName = requestedName !== undefined ? requestedName : target.name;
            const nextDescription = hasDescField ? requestedDescription : target.description;
            const nextImageUrl = hasImageUrlField ? requestedImageUrl : target.image_url;
            const nextIsActive = data.is_active !== undefined ? data.is_active : target.is_active;

            const { rows: [updated] } = await client.query(
                `UPDATE public.events
                 SET name = $1,
                     description = $2,
                     image_url = $3,
                     is_active = $4,
                     version = version + 1,
                     updated_at = now()
                 WHERE id = $5
                 RETURNING ${EVENT_COLUMNS}`,
                [nextName, nextDescription, nextImageUrl, nextIsActive, normalizedEventId]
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
                   e.is_active AS event_is_active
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
                    e.is_active AS event_is_active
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
                `SELECT id, name, is_active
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
                    409
                );
            }

            const { rows: [parentEvent] } = await client.query(
                `SELECT id, name, is_active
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

    return {
        listEvents,
        getEventById,
        createEvent,
        updateEvent,
        listPeriods,
        getPeriodById,
        createPeriod,
        updatePeriod,
    };
}

module.exports = {
    createEventService,
    defaultCheckPeriodExternalDependencies,
};