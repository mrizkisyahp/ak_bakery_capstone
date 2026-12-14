const { randomBytes } = require('node:crypto');
const defaultDb = require('../config/db');
const AppError = require('../utils/appError');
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
    PUBLIC_CODE_REGEX,
    MODERATABLE_FEEDBACK_STATUSES,
} = require('../validators/feedback.validator');

const MAX_PUBLIC_CODE_GENERATION_ATTEMPTS = 5;

const FEEDBACK_LINK_COLUMNS =
    'id, period_id, public_code, revoked_at, created_by, created_at';

const FEEDBACK_COLUMNS =
    'version, id, feedback_link_id, period_id, customer_name, organization, rating, review, source_text, publication_status, moderated_by, moderated_at, deleted_at, submitted_at';

const FEEDBACK_COLUMNS_ALIASED =
    'f.version, f.id, f.feedback_link_id, f.period_id, f.customer_name, f.organization, f.rating, f.review, f.source_text, f.publication_status, f.moderated_by, f.moderated_at, f.deleted_at, f.submitted_at';

const FEEDBACK_LINK_SORT_MAP = Object.freeze({
    created_at: 'fl.created_at',
    revoked_at: 'fl.revoked_at',
});

const ADMIN_FEEDBACK_SORT_MAP = Object.freeze({
    submitted_at: 'f.submitted_at',
    rating: 'f.rating',
    publication_status: 'f.publication_status',
    moderated_at: 'f.moderated_at',
});

const PUBLIC_FEEDBACK_SORT_MAP = Object.freeze({
    submitted_at: 'f.submitted_at',
    rating: 'f.rating',
});

function generateDefaultPublicCode() {
    return randomBytes(24).toString('base64url');
}

function buildEventSourceText({ eventName, location }) {
    const safeName = typeof eventName === 'string' ? eventName.trim() : '';
    const safeLocation = typeof location === 'string' ? location.trim() : '';
    if (!safeLocation) {
        return `Event: ${safeName}`;
    }
    return `Event: ${safeName} (${safeLocation})`;
}

function toIsoStringOrNull(value) {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function computeFeedbackLinkStatus({
    isRevoked,
    isEventActive = true,
    notStarted,
    hasEnded,
}) {
    if (isRevoked) {
        return {
            status: 'REVOKED',
            is_accepting_feedback: false,
            message: 'Tautan feedback QR ini telah dicabut.',
        };
    }
    if (hasEnded) {
        return {
            status: 'EXPIRED',
            is_accepting_feedback: false,
            message: 'Periode event telah berakhir. Tautan feedback QR tidak lagi menerima pengiriman.',
        };
    }
    if (!isEventActive) {
        return {
            status: 'INACTIVE',
            is_accepting_feedback: false,
            message: 'Event sedang tidak aktif sehingga tautan feedback QR tidak menerima pengiriman.',
        };
    }
    if (notStarted) {
        return {
            status: 'SCHEDULED',
            is_accepting_feedback: false,
            message: 'Periode event belum dimulai. Silakan kirim feedback saat event berlangsung.',
        };
    }
    return {
        status: 'ACTIVE',
        is_accepting_feedback: true,
        message: 'Tautan feedback QR aktif dan siap menerima ulasan.',
    };
}

function formatFeedbackLinkRow(row) {
    if (!row) return null;
    const statusInfo = computeFeedbackLinkStatus({
        isRevoked: row.revoked_at !== null && row.revoked_at !== undefined,
        isEventActive: row.event_is_active !== false,
        notStarted: Boolean(row.not_started),
        hasEnded: Boolean(row.has_ended),
    });

    return {
        id: row.id,
        period_id: row.period_id,
        event_id: row.event_id,
        event_name: row.event_name,
        event_is_active: row.event_is_active !== false,
        location: row.location,
        starts_at: toIsoStringOrNull(row.starts_at),
        ends_at: toIsoStringOrNull(row.ends_at),
        public_code: row.public_code,
        status: statusInfo.status,
        is_accepting_feedback: statusInfo.is_accepting_feedback,
        revoked_at: toIsoStringOrNull(row.revoked_at),
        created_by: row.created_by,
        created_by_name: row.created_by_name || null,
        created_at: toIsoStringOrNull(row.created_at),
    };
}

function formatPublicFeedbackLinkDto(row) {
    if (!row) return null;
    const statusInfo = computeFeedbackLinkStatus({
        isRevoked: row.revoked_at !== null && row.revoked_at !== undefined,
        isEventActive: row.event_is_active !== false,
        notStarted: Boolean(row.not_started),
        hasEnded: Boolean(row.has_ended),
    });

    return {
        public_code: row.public_code,
        event_name: row.event_name,
        location: row.location,
        starts_at: toIsoStringOrNull(row.starts_at),
        ends_at: toIsoStringOrNull(row.ends_at),
        locked_source_text: buildEventSourceText({
            eventName: row.event_name,
            location: row.location,
        }),
        status: statusInfo.status,
        is_accepting_feedback: statusInfo.is_accepting_feedback,
        message: statusInfo.message,
    };
}

function formatAdminFeedbackRow(row) {
    if (!row) return null;
    return {
        id: row.id,
        version: Number(row.version),
        feedback_link_id: row.feedback_link_id || null,
        period_id: row.period_id || null,
        event_id: row.event_id || null,
        event_name: row.event_name || null,
        location: row.location || null,
        customer_name: row.customer_name,
        organization: row.organization || null,
        rating: Number(row.rating),
        review: row.review,
        source_text: row.source_text,
        is_event_feedback: Boolean(row.feedback_link_id),
        publication_status: row.publication_status,
        moderated_by: row.moderated_by || null,
        moderated_by_name: row.moderated_by_name || null,
        moderated_at: toIsoStringOrNull(row.moderated_at),
        deleted_at: toIsoStringOrNull(row.deleted_at),
        submitted_at: toIsoStringOrNull(row.submitted_at),
    };
}

function formatPublicFeedbackDto(row) {
    if (!row) return null;
    return {
        id: row.id,
        customer_name: row.customer_name,
        organization: row.organization || null,
        rating: Number(row.rating),
        review: row.review,
        source_text: row.source_text,
        is_event_feedback: Boolean(row.feedback_link_id),
        publication_status: row.publication_status,
        submitted_at: toIsoStringOrNull(row.submitted_at),
    };
}

function mapPgFeedbackError(error) {
    if (error instanceof AppError) {
        return error;
    }
    if (error && error.code === '22P02') {
        return new AppError('Format parameter UUID tidak valid.', 400);
    }
    if (error && error.code === '23505') {
        if (error.constraint && error.constraint.includes('period_id')) {
            return new AppError('Periode event ini sudah memiliki tautan feedback QR.', 409);
        }
        return new AppError('Terjadi konflik data tautan feedback. Silakan coba lagi.', 409);
    }
    if (error && error.code === '23503') {
        return new AppError('Referensi periode event atau tautan feedback tidak ditemukan.', 404);
    }
    if (error && error.code === '23514') {
        return new AppError('Data feedback melanggar batasan integritas.', 400);
    }
    return error;
}

function createFeedbackService({
    db = defaultDb,
    auditService,
    generatePublicCode = generateDefaultPublicCode,
} = {}) {
    if (!auditService || typeof auditService.recordAuditLog !== 'function') {
        throw new Error('createFeedbackService membutuhkan auditService.');
    }

    async function listFeedbackLinks({
        page = DEFAULT_PAGE,
        limit = DEFAULT_LIMIT,
        periodId,
        eventId,
        isRevoked,
        search,
        sortBy = 'created_at',
        sortOrder = 'DESC',
    } = {}) {
        const safePage = Math.max(1, Number(page) || DEFAULT_PAGE);
        const safeLimit = Math.min(MAX_LIMIT, Math.max(1, Number(limit) || DEFAULT_LIMIT));
        const offset = (safePage - 1) * safeLimit;
        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: FEEDBACK_LINK_SORT_MAP,
            defaultSortBy: 'created_at',
            defaultSortOrder: 'DESC',
            tieBreakerSql: 'fl.id ASC',
        });

        const conditions = [];
        const params = [];

        if (periodId) {
            if (!isValidUuid(periodId)) {
                throw new AppError('Format period_id harus berupa UUID yang valid.', 400);
            }
            params.push(normalizeUuid(periodId));
            conditions.push(`fl.period_id = $${params.length}`);
        }

        if (eventId) {
            if (!isValidUuid(eventId)) {
                throw new AppError('Format event_id harus berupa UUID yang valid.', 400);
            }
            params.push(normalizeUuid(eventId));
            conditions.push(`ep.event_id = $${params.length}`);
        }

        if (isRevoked === true) {
            conditions.push('fl.revoked_at IS NOT NULL');
        } else if (isRevoked === false) {
            conditions.push('fl.revoked_at IS NULL');
        }

        if (typeof search === 'string' && search.trim()) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            conditions.push(
                `(e.name ILIKE $${params.length} ESCAPE '\\' OR ep.location ILIKE $${params.length} ESCAPE '\\' OR fl.public_code ILIKE $${params.length} ESCAPE '\\')`
            );
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const joins = `
            FROM public.feedback_links fl
            JOIN public.event_periods ep ON ep.id = fl.period_id
            JOIN public.events e ON e.id = ep.event_id
            LEFT JOIN public.users u ON u.id = fl.created_by
        `;

        const countResult = await db.query(
            `SELECT COUNT(*)::int AS total ${joins} ${whereClause}`,
            params
        );
        const total = countResult.rows[0]?.total || 0;

        const dataParams = [...params, safeLimit, offset];
        const { rows } = await db.query(
            `WITH now_ts AS MATERIALIZED (
                SELECT clock_timestamp() AS db_now
             )
             SELECT
                fl.id,
                fl.period_id,
                ep.event_id,
                e.name AS event_name,
                e.is_active AS event_is_active,
                ep.location,
                ep.starts_at,
                ep.ends_at,
                fl.public_code,
                fl.revoked_at,
                fl.created_by,
                u.full_name AS created_by_name,
                fl.created_at,
                (now_ts.db_now < ep.starts_at) AS not_started,
                (now_ts.db_now >= ep.ends_at) AS has_ended
             ${joins}
             CROSS JOIN now_ts
             ${whereClause}
             ORDER BY ${orderClause}
             LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
            dataParams
        );

        return {
            feedback_links: rows.map(formatFeedbackLinkRow),
            pagination: buildPaginationMeta({ page: safePage, limit: safeLimit, total }),
        };
    }

    async function getFeedbackLinkById(rawLinkId) {
        if (!isValidUuid(rawLinkId)) {
            throw new AppError('Format ID tautan feedback harus berupa UUID yang valid.', 400);
        }
        const linkId = normalizeUuid(rawLinkId);

        const { rows } = await db.query(
            `WITH now_ts AS MATERIALIZED (
                SELECT clock_timestamp() AS db_now
             )
             SELECT
                fl.id,
                fl.period_id,
                ep.event_id,
                e.name AS event_name,
                e.is_active AS event_is_active,
                ep.location,
                ep.starts_at,
                ep.ends_at,
                fl.public_code,
                fl.revoked_at,
                fl.created_by,
                u.full_name AS created_by_name,
                fl.created_at,
                (now_ts.db_now < ep.starts_at) AS not_started,
                (now_ts.db_now >= ep.ends_at) AS has_ended
             FROM public.feedback_links fl
             JOIN public.event_periods ep ON ep.id = fl.period_id
             JOIN public.events e ON e.id = ep.event_id
             LEFT JOIN public.users u ON u.id = fl.created_by
             CROSS JOIN now_ts
             WHERE fl.id = $1`,
            [linkId]
        );

        if (!rows[0]) {
            throw new AppError('Tautan feedback tidak ditemukan.', 404);
        }

        return formatFeedbackLinkRow(rows[0]);
    }

    async function createFeedbackLink({ actorId, actorSessionId, data }) {
        if (!isValidUuid(data?.period_id)) {
            throw new AppError('Format period_id harus berupa UUID yang valid.', 400);
        }
        const periodId = normalizeUuid(data.period_id);

        const targetPool = db.pool || db;
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await targetPool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;
            await client.query("SET LOCAL lock_timeout = '5s'");

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN', 'ADMIN'],
            });

            const { rows: prePeriodRows } = await client.query(
                `SELECT event_id FROM public.event_periods WHERE id = $1`,
                [periodId]
            );
            const prePeriod = prePeriodRows[0];
            if (!prePeriod) {
                throw new AppError('Periode event tidak ditemukan.', 404);
            }

            const { rows: eventRows } = await client.query(
                `SELECT id, name, is_active
                 FROM public.events
                 WHERE id = $1
                 FOR SHARE`,
                [prePeriod.event_id]
            );
            const eventRow = eventRows[0];
            if (!eventRow) {
                throw new AppError('Event tidak ditemukan.', 404);
            }
            if (!eventRow.is_active) {
                throw new AppError(
                    'Tidak dapat membuat tautan QR untuk event yang sedang tidak aktif.',
                    400
                );
            }

            const { rows: periodRows } = await client.query(
                `WITH now_ts AS MATERIALIZED (
                    SELECT clock_timestamp() AS db_now
                 )
                 SELECT
                    ep.id,
                    ep.event_id,
                    ep.starts_at,
                    ep.ends_at,
                    ep.location,
                    (now_ts.db_now < ep.starts_at) AS not_started,
                    (now_ts.db_now >= ep.ends_at) AS has_ended
                 FROM public.event_periods ep
                 CROSS JOIN now_ts
                 WHERE ep.id = $1
                 FOR SHARE OF ep`,
                [periodId]
            );
            const periodRow = periodRows[0];
            if (!periodRow) {
                throw new AppError('Periode event tidak ditemukan.', 404);
            }

            if (periodRow.has_ended) {
                throw new AppError(
                    'Tidak dapat membuat tautan QR untuk periode event yang sudah berakhir.',
                    400
                );
            }

            const { rows: existingLinkRows } = await client.query(
                `SELECT id FROM public.feedback_links WHERE period_id = $1 FOR UPDATE`,
                [periodId]
            );
            if (existingLinkRows[0]) {
                throw new AppError('Periode event ini sudah memiliki tautan feedback QR.', 409);
            }

            let insertedLink = null;
            for (let attempt = 1; attempt <= MAX_PUBLIC_CODE_GENERATION_ATTEMPTS; attempt += 1) {
                const candidateCode = String(generatePublicCode() || '').trim();
                if (!PUBLIC_CODE_REGEX.test(candidateCode)) {
                    throw new Error('Generator public_code menghasilkan format tidak valid.');
                }

                await client.query('SAVEPOINT sp_insert_feedback_link');
                try {
                    const { rows: insertedRows } = await client.query(
                        `INSERT INTO public.feedback_links (
                            period_id,
                            public_code,
                            created_by,
                            created_at
                         )
                         VALUES ($1, $2, $3, clock_timestamp())
                         RETURNING ${FEEDBACK_LINK_COLUMNS}`,
                        [periodId, candidateCode, actor.id]
                    );
                    await client.query('RELEASE SAVEPOINT sp_insert_feedback_link');
                    insertedLink = insertedRows[0];
                    break;
                } catch (insertError) {
                    await client
                        .query('ROLLBACK TO SAVEPOINT sp_insert_feedback_link')
                        .catch(() => {});
                    await client
                        .query('RELEASE SAVEPOINT sp_insert_feedback_link')
                        .catch(() => {});

                    const isPublicCodeCollision =
                        insertError &&
                        insertError.code === '23505' &&
                        insertError.constraint &&
                        insertError.constraint.includes('public_code');

                    if (isPublicCodeCollision && attempt < MAX_PUBLIC_CODE_GENERATION_ATTEMPTS) {
                        continue;
                    }
                    throw insertError;
                }
            }

            if (!insertedLink) {
                throw new AppError('Gagal menghasilkan kode tautan QR unik. Silakan coba lagi.', 409);
            }

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'FEEDBACK_LINK_CREATED',
                entityType: 'FEEDBACK_LINK',
                entityId: insertedLink.id,
                beforeData: null,
                afterData: {
                    id: insertedLink.id,
                    period_id: insertedLink.period_id,
                    event_id: eventRow.id,
                    is_revoked: false,
                },
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatFeedbackLinkRow({
                ...insertedLink,
                event_id: eventRow.id,
                event_name: eventRow.name,
                event_is_active: eventRow.is_active,
                location: periodRow.location,
                starts_at: periodRow.starts_at,
                ends_at: periodRow.ends_at,
                not_started: periodRow.not_started,
                has_ended: periodRow.has_ended,
                created_by_name: actor.full_name ?? null,
            });
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFeedbackError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function revokeFeedbackLink({ actorId, actorSessionId, linkId: rawLinkId, reason = null }) {
        if (!isValidUuid(rawLinkId)) {
            throw new AppError('Format ID tautan feedback harus berupa UUID yang valid.', 400);
        }
        const linkId = normalizeUuid(rawLinkId);
        const normalizedReason =
            typeof reason === 'string' && reason.trim() ? reason.trim() : null;

        const targetPool = db.pool || db;
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await targetPool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;
            await client.query("SET LOCAL lock_timeout = '5s'");

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN', 'ADMIN'],
            });

            const { rows: preRows } = await client.query(
                `SELECT fl.id, fl.period_id, ep.event_id
                 FROM public.feedback_links fl
                 JOIN public.event_periods ep ON ep.id = fl.period_id
                 WHERE fl.id = $1`,
                [linkId]
            );
            const preRow = preRows[0];
            if (!preRow) {
                throw new AppError('Tautan feedback tidak ditemukan.', 404);
            }

            const { rows: eventRows } = await client.query(
                `SELECT id, name, is_active FROM public.events WHERE id = $1 FOR SHARE`,
                [preRow.event_id]
            );
            const eventRow = eventRows[0];
            if (!eventRow) {
                throw new AppError('Event tidak ditemukan.', 404);
            }

            const { rows: periodRows } = await client.query(
                `WITH now_ts AS MATERIALIZED (
                    SELECT clock_timestamp() AS db_now
                 )
                 SELECT
                    ep.id,
                    ep.event_id,
                    ep.starts_at,
                    ep.ends_at,
                    ep.location,
                    (now_ts.db_now < ep.starts_at) AS not_started,
                    (now_ts.db_now >= ep.ends_at) AS has_ended
                 FROM public.event_periods ep
                 CROSS JOIN now_ts
                 WHERE ep.id = $1
                 FOR SHARE OF ep`,
                [preRow.period_id]
            );
            const periodRow = periodRows[0];
            if (!periodRow) {
                throw new AppError('Periode event tidak ditemukan.', 404);
            }

            const { rows: linkRows } = await client.query(
                `SELECT ${FEEDBACK_LINK_COLUMNS} FROM public.feedback_links WHERE id = $1 FOR UPDATE`,
                [linkId]
            );
            const existing = linkRows[0];
            if (!existing) {
                throw new AppError('Tautan feedback tidak ditemukan.', 404);
            }

            if (existing.revoked_at !== null) {
                throw new AppError('Tautan feedback QR ini sudah dicabut.', 409);
            }

            const { rows: updatedRows } = await client.query(
                `UPDATE public.feedback_links
                 SET revoked_at = clock_timestamp()
                 WHERE id = $1
                 RETURNING ${FEEDBACK_LINK_COLUMNS}`,
                [linkId]
            );
            const updated = updatedRows[0];

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'FEEDBACK_LINK_REVOKED',
                entityType: 'FEEDBACK_LINK',
                entityId: updated.id,
                beforeData: {
                    id: existing.id,
                    period_id: existing.period_id,
                    event_id: eventRow.id,
                    is_revoked: false,
                },
                afterData: {
                    id: updated.id,
                    period_id: updated.period_id,
                    event_id: eventRow.id,
                    is_revoked: true,
                    revoked_at: toIsoStringOrNull(updated.revoked_at),
                },
                reason: normalizedReason,
            });

            let createdByName =
                updated.created_by === actor.id ? (actor.full_name ?? null) : null;
            if (!createdByName && updated.created_by) {
                const { rows: creatorRows } = await client.query(
                    `SELECT full_name FROM public.users WHERE id = $1`,
                    [updated.created_by]
                );
                createdByName = creatorRows[0]?.full_name ?? null;
            }

            await client.query('COMMIT');
            inTransaction = false;

            return formatFeedbackLinkRow({
                ...updated,
                event_id: eventRow.id,
                event_name: eventRow.name,
                event_is_active: eventRow.is_active,
                location: periodRow.location,
                starts_at: periodRow.starts_at,
                ends_at: periodRow.ends_at,
                not_started: periodRow.not_started,
                has_ended: periodRow.has_ended,
                created_by_name: createdByName,
            });
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFeedbackError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function getPublicFeedbackLinkByCode(rawCode) {
        if (typeof rawCode !== 'string') {
            throw new AppError('Tautan feedback tidak ditemukan.', 404);
        }
        const code = rawCode.trim();
        if (!PUBLIC_CODE_REGEX.test(code)) {
            throw new AppError('Tautan feedback tidak ditemukan.', 404);
        }

        const { rows } = await db.query(
            `WITH now_ts AS MATERIALIZED (
                SELECT clock_timestamp() AS db_now
             )
             SELECT
                fl.public_code,
                fl.revoked_at,
                e.name AS event_name,
                e.is_active AS event_is_active,
                ep.location,
                ep.starts_at,
                ep.ends_at,
                (now_ts.db_now < ep.starts_at) AS not_started,
                (now_ts.db_now >= ep.ends_at) AS has_ended
             FROM public.feedback_links fl
             JOIN public.event_periods ep ON ep.id = fl.period_id
             JOIN public.events e ON e.id = ep.event_id
             CROSS JOIN now_ts
             WHERE fl.public_code = $1`,
            [code]
        );

        if (!rows[0]) {
            throw new AppError('Tautan feedback tidak ditemukan.', 404);
        }

        return formatPublicFeedbackLinkDto(rows[0]);
    }

    async function submitPublicFeedback({
        publicCode = null,
        customerName,
        organization = null,
        rating,
        review,
        sourceText = null,
    }) {
        const normalizedOrganization =
            typeof organization === 'string' && organization.trim() ? organization.trim() : null;
        const targetPool = db.pool || db;
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await targetPool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;
            await client.query("SET LOCAL lock_timeout = '5s'");

            if (typeof publicCode === 'string' && publicCode.trim()) {
                const normalizedCode = publicCode.trim();
                const { rows: preRows } = await client.query(
                    `SELECT fl.id, fl.period_id, ep.event_id
                     FROM public.feedback_links fl
                     JOIN public.event_periods ep ON ep.id = fl.period_id
                     WHERE fl.public_code = $1`,
                    [normalizedCode]
                );
                const preLink = preRows[0];
                if (!preLink) {
                    throw new AppError('Tautan feedback QR tidak ditemukan.', 404);
                }

                const { rows: eventRows } = await client.query(
                    `SELECT id, name, is_active FROM public.events WHERE id = $1 FOR SHARE`,
                    [preLink.event_id]
                );
                const eventRow = eventRows[0];
                if (!eventRow) {
                    throw new AppError('Event untuk tautan feedback QR tidak ditemukan.', 404);
                }

                const { rows: periodRows } = await client.query(
                    `SELECT id, location, starts_at, ends_at
                     FROM public.event_periods
                     WHERE id = $1
                     FOR SHARE`,
                    [preLink.period_id]
                );
                const periodRow = periodRows[0];
                if (!periodRow) {
                    throw new AppError('Periode event untuk tautan feedback QR tidak ditemukan.', 404);
                }

                const { rows: linkRows } = await client.query(
                    `WITH now_ts AS MATERIALIZED (
                        SELECT clock_timestamp() AS db_now
                     )
                     SELECT
                        fl.id,
                        fl.period_id,
                        fl.revoked_at,
                        now_ts.db_now,
                        (fl.revoked_at IS NOT NULL) AS is_revoked,
                        (now_ts.db_now < ep.starts_at) AS not_started,
                        (now_ts.db_now >= ep.ends_at) AS has_ended
                     FROM public.feedback_links fl
                     JOIN public.event_periods ep ON ep.id = fl.period_id
                     CROSS JOIN now_ts
                     WHERE fl.id = $1
                       AND fl.public_code = $2
                     FOR SHARE OF fl`,
                    [preLink.id, normalizedCode]
                );
                const linkRow = linkRows[0];
                if (!linkRow) {
                    throw new AppError('Tautan feedback QR tidak ditemukan.', 404);
                }

                if (linkRow.is_revoked) {
                    throw new AppError('Tautan feedback QR ini telah dicabut.', 410);
                }
                if (linkRow.has_ended) {
                    throw new AppError(
                        'Periode event telah berakhir. Tautan feedback QR tidak lagi menerima pengiriman.',
                        410
                    );
                }
                if (!eventRow.is_active) {
                    throw new AppError(
                        'Event sedang tidak aktif sehingga tautan feedback QR tidak lagi menerima pengiriman.',
                        410
                    );
                }
                if (linkRow.not_started) {
                    throw new AppError(
                        'Periode event belum dimulai. Silakan kirim feedback saat event berlangsung.',
                        400
                    );
                }

                const lockedSourceText = buildEventSourceText({
                    eventName: eventRow.name,
                    location: periodRow.location,
                });

                const { rows: insertedRows } = await client.query(
                    `INSERT INTO public.feedbacks (
                        feedback_link_id,
                        period_id,
                        customer_name,
                        organization,
                        rating,
                        review,
                        source_text,
                        publication_status,
                        submitted_at
                     )
                     VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING', $8)
                     RETURNING ${FEEDBACK_COLUMNS}`,
                    [
                        linkRow.id,
                        linkRow.period_id,
                        customerName,
                        normalizedOrganization,
                        rating,
                        review,
                        lockedSourceText,
                        linkRow.db_now,
                    ]
                );

                await client.query('COMMIT');
                inTransaction = false;
                return formatPublicFeedbackDto(insertedRows[0]);
            }

            const { rows: insertedRows } = await client.query(
                `INSERT INTO public.feedbacks (
                    feedback_link_id,
                    period_id,
                    customer_name,
                    organization,
                    rating,
                    review,
                    source_text,
                    publication_status,
                    submitted_at
                 )
                 VALUES (NULL, NULL, $1, $2, $3, $4, $5, 'PENDING', clock_timestamp())
                 RETURNING ${FEEDBACK_COLUMNS}`,
                [customerName, normalizedOrganization, rating, review, sourceText]
            );

            await client.query('COMMIT');
            inTransaction = false;
            return formatPublicFeedbackDto(insertedRows[0]);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFeedbackError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function listPublicFeedbacks({
        page = DEFAULT_PAGE,
        limit = DEFAULT_LIMIT,
        rating,
        sortBy = 'submitted_at',
        sortOrder = 'DESC',
    } = {}) {
        const safePage = Math.max(1, Number(page) || DEFAULT_PAGE);
        const safeLimit = Math.min(MAX_LIMIT, Math.max(1, Number(limit) || DEFAULT_LIMIT));
        const offset = (safePage - 1) * safeLimit;
        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: PUBLIC_FEEDBACK_SORT_MAP,
            defaultSortBy: 'submitted_at',
            defaultSortOrder: 'DESC',
            tieBreakerSql: 'f.id ASC',
        });

        const conditions = [`f.publication_status = 'PUBLISHED'`, 'f.deleted_at IS NULL'];
        const params = [];

        if (rating !== undefined && rating !== null) {
            params.push(Number(rating));
            conditions.push(`f.rating = $${params.length}`);
        }

        const whereClause = `WHERE ${conditions.join(' AND ')}`;

        const dataParams = [...params, safeLimit, offset];
        const [countResult, summaryResult, { rows }] = await Promise.all([
            db.query(
                `SELECT COUNT(*)::int AS total FROM public.feedbacks f ${whereClause}`,
                params
            ),
            db.query(
                `SELECT
                    COUNT(*)::int AS total_published,
                    ROUND(AVG(rating)::numeric, 2) AS average_rating
                 FROM public.feedbacks
                 WHERE publication_status = 'PUBLISHED'
                   AND deleted_at IS NULL`
            ),
            db.query(
                `SELECT
                    f.id,
                    f.feedback_link_id,
                    f.customer_name,
                    f.organization,
                    f.rating,
                    f.review,
                    f.source_text,
                    f.publication_status,
                    f.submitted_at
                 FROM public.feedbacks f
                 ${whereClause}
                 ORDER BY ${orderClause}
                 LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
                dataParams
            ),
        ]);
        const total = countResult.rows[0]?.total || 0;
        const summaryRow = summaryResult.rows[0];

        return {
            feedbacks: rows.map(formatPublicFeedbackDto),
            pagination: buildPaginationMeta({ page: safePage, limit: safeLimit, total }),
            summary: {
                total_published: summaryRow ? summaryRow.total_published : 0,
                average_rating:
                    summaryRow && summaryRow.average_rating !== null
                        ? Number(summaryRow.average_rating)
                        : null,
            },
        };
    }

    async function listFeedbacks({
        actorRole,
        page = DEFAULT_PAGE,
        limit = DEFAULT_LIMIT,
        publicationStatus,
        periodId,
        eventId,
        rating,
        includeDeleted = false,
        search,
        sortBy = 'submitted_at',
        sortOrder = 'DESC',
    } = {}) {
        if (includeDeleted && actorRole !== 'SUPERADMIN') {
            throw new AppError(
                'Hanya SUPERADMIN yang diizinkan mengakses feedback yang telah dihapus.',
                403
            );
        }

        const safePage = Math.max(1, Number(page) || DEFAULT_PAGE);
        const safeLimit = Math.min(MAX_LIMIT, Math.max(1, Number(limit) || DEFAULT_LIMIT));
        const offset = (safePage - 1) * safeLimit;
        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: ADMIN_FEEDBACK_SORT_MAP,
            defaultSortBy: 'submitted_at',
            defaultSortOrder: 'DESC',
            tieBreakerSql: 'f.id ASC',
        });

        const conditions = [];
        const params = [];

        if (!includeDeleted) {
            conditions.push('f.deleted_at IS NULL');
        }

        if (publicationStatus) {
            params.push(publicationStatus);
            conditions.push(`f.publication_status = $${params.length}`);
        }

        if (periodId) {
            if (!isValidUuid(periodId)) {
                throw new AppError('Format period_id harus berupa UUID yang valid.', 400);
            }
            params.push(normalizeUuid(periodId));
            conditions.push(`f.period_id = $${params.length}`);
        }

        if (eventId) {
            if (!isValidUuid(eventId)) {
                throw new AppError('Format event_id harus berupa UUID yang valid.', 400);
            }
            params.push(normalizeUuid(eventId));
            conditions.push(`ep.event_id = $${params.length}`);
        }

        if (rating !== undefined && rating !== null) {
            params.push(Number(rating));
            conditions.push(`f.rating = $${params.length}`);
        }

        if (typeof search === 'string' && search.trim()) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            conditions.push(
                `(f.customer_name ILIKE $${params.length} ESCAPE '\\' OR f.organization ILIKE $${params.length} ESCAPE '\\' OR f.review ILIKE $${params.length} ESCAPE '\\' OR f.source_text ILIKE $${params.length} ESCAPE '\\')`
            );
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const joins = `
            FROM public.feedbacks f
            LEFT JOIN public.event_periods ep ON ep.id = f.period_id
            LEFT JOIN public.events e ON e.id = ep.event_id
            LEFT JOIN public.users u ON u.id = f.moderated_by
        `;

        const countResult = await db.query(
            `SELECT COUNT(*)::int AS total ${joins} ${whereClause}`,
            params
        );
        const total = countResult.rows[0]?.total || 0;

        const dataParams = [...params, safeLimit, offset];
        const { rows } = await db.query(
            `SELECT
                ${FEEDBACK_COLUMNS_ALIASED},
                ep.event_id,
                ep.location,
                e.name AS event_name,
                u.full_name AS moderated_by_name
             ${joins}
             ${whereClause}
             ORDER BY ${orderClause}
             LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
            dataParams
        );

        return {
            feedbacks: rows.map(formatAdminFeedbackRow),
            pagination: buildPaginationMeta({ page: safePage, limit: safeLimit, total }),
        };
    }

    async function getFeedbackById({ actorRole, feedbackId: rawFeedbackId }) {
        if (!isValidUuid(rawFeedbackId)) {
            throw new AppError('Format ID feedback harus berupa UUID yang valid.', 400);
        }
        const feedbackId = normalizeUuid(rawFeedbackId);

        const { rows } = await db.query(
            `SELECT
                ${FEEDBACK_COLUMNS_ALIASED},
                ep.event_id,
                ep.location,
                e.name AS event_name,
                u.full_name AS moderated_by_name
             FROM public.feedbacks f
             LEFT JOIN public.event_periods ep ON ep.id = f.period_id
             LEFT JOIN public.events e ON e.id = ep.event_id
             LEFT JOIN public.users u ON u.id = f.moderated_by
             WHERE f.id = $1`,
            [feedbackId]
        );
        const row = rows[0];
        if (!row) {
            throw new AppError('Feedback tidak ditemukan.', 404);
        }
        if (row.deleted_at !== null && actorRole !== 'SUPERADMIN') {
            throw new AppError('Feedback tidak ditemukan.', 404);
        }

        return formatAdminFeedbackRow(row);
    }

    async function moderateFeedback({
        actorId,
        actorSessionId,
        feedbackId: rawFeedbackId,
        data,
    }) {
        if (!isValidUuid(rawFeedbackId)) {
            throw new AppError('Format ID feedback harus berupa UUID yang valid.', 400);
        }
        const feedbackId = normalizeUuid(rawFeedbackId);
        const expectedVersion = data?.version;
        const publicationStatus = data?.publication_status;

        if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
            throw new AppError('Version wajib berupa angka bulat positif.', 400);
        }
        if (
            typeof publicationStatus !== 'string' ||
            !MODERATABLE_FEEDBACK_STATUSES.includes(publicationStatus)
        ) {
            throw new AppError(
                `Status publikasi hanya dapat diatur ke ${MODERATABLE_FEEDBACK_STATUSES.join(' atau ')}.`,
                400
            );
        }

        const targetPool = db.pool || db;
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await targetPool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;
            await client.query("SET LOCAL lock_timeout = '5s'");

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN', 'ADMIN'],
            });

            const { rows: existingRows } = await client.query(
                `SELECT ${FEEDBACK_COLUMNS} FROM public.feedbacks WHERE id = $1 FOR UPDATE`,
                [feedbackId]
            );
            const existing = existingRows[0];
            if (!existing) {
                throw new AppError('Feedback tidak ditemukan.', 404);
            }

            if (Number(existing.version) !== expectedVersion) {
                throw new AppError(
                    'Versi data feedback sudah berubah. Muat ulang data terbaru sebelum memoderasi.',
                    409,
                    'STALE_VERSION'
                );
            }

            if (existing.deleted_at !== null) {
                throw new AppError('Feedback yang telah dihapus tidak dapat dimoderasi.', 409);
            }

            if (existing.publication_status === publicationStatus) {
                throw new AppError(
                    'Status publikasi feedback sudah berada pada nilai yang dipilih.',
                    400
                );
            }

            const { rows: updatedRows } = await client.query(
                `UPDATE public.feedbacks
                 SET publication_status = $2,
                     moderated_by = $3,
                     moderated_at = clock_timestamp(),
                     version = version + 1
                 WHERE id = $1
                 RETURNING ${FEEDBACK_COLUMNS}`,
                [feedbackId, publicationStatus, actor.id]
            );
            const updated = updatedRows[0];

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'FEEDBACK_MODERATED',
                entityType: 'FEEDBACK',
                entityId: updated.id,
                beforeData: {
                    id: existing.id,
                    publication_status: existing.publication_status,
                    version: Number(existing.version),
                },
                afterData: {
                    id: updated.id,
                    publication_status: updated.publication_status,
                    moderated_at: toIsoStringOrNull(updated.moderated_at),
                    version: Number(updated.version),
                },
            });

            const { rows: joinedRows } = await client.query(
                `SELECT
                    ${FEEDBACK_COLUMNS_ALIASED},
                    ep.event_id,
                    ep.location,
                    e.name AS event_name,
                    u.full_name AS moderated_by_name
                 FROM public.feedbacks f
                 LEFT JOIN public.event_periods ep ON ep.id = f.period_id
                 LEFT JOIN public.events e ON e.id = ep.event_id
                 LEFT JOIN public.users u ON u.id = f.moderated_by
                 WHERE f.id = $1`,
                [updated.id]
            );

            await client.query('COMMIT');
            inTransaction = false;

            return formatAdminFeedbackRow(joinedRows[0] || updated);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFeedbackError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function softDeleteFeedback({
        actorId,
        actorSessionId,
        feedbackId: rawFeedbackId,
        expectedVersion,
    }) {
        if (!isValidUuid(rawFeedbackId)) {
            throw new AppError('Format ID feedback harus berupa UUID yang valid.', 400);
        }
        const feedbackId = normalizeUuid(rawFeedbackId);
        if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
            throw new AppError('Parameter version wajib berupa angka bulat positif.', 400);
        }
        const safeExpectedVersion = expectedVersion;

        const targetPool = db.pool || db;
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await targetPool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;
            await client.query("SET LOCAL lock_timeout = '5s'");

            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows: existingRows } = await client.query(
                `SELECT ${FEEDBACK_COLUMNS} FROM public.feedbacks WHERE id = $1 FOR UPDATE`,
                [feedbackId]
            );
            const existing = existingRows[0];
            if (!existing) {
                throw new AppError('Feedback tidak ditemukan.', 404);
            }

            if (Number(existing.version) !== safeExpectedVersion) {
                throw new AppError(
                    'Versi data feedback sudah berubah. Muat ulang data terbaru sebelum menghapus.',
                    409,
                    'STALE_VERSION'
                );
            }

            if (existing.deleted_at !== null) {
                throw new AppError('Feedback sudah dihapus sebelumnya.', 409);
            }

            const { rows: updatedRows } = await client.query(
                `UPDATE public.feedbacks
                 SET deleted_at = clock_timestamp(),
                     version = version + 1
                 WHERE id = $1
                 RETURNING ${FEEDBACK_COLUMNS}`,
                [feedbackId]
            );
            const updated = updatedRows[0];

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'FEEDBACK_SOFT_DELETED',
                entityType: 'FEEDBACK',
                entityId: updated.id,
                beforeData: {
                    id: existing.id,
                    publication_status: existing.publication_status,
                    deleted: false,
                    version: Number(existing.version),
                },
                afterData: {
                    id: updated.id,
                    publication_status: updated.publication_status,
                    deleted: true,
                    deleted_at: toIsoStringOrNull(updated.deleted_at),
                    version: Number(updated.version),
                },
            });

            const { rows: joinedRows } = await client.query(
                `SELECT
                    ${FEEDBACK_COLUMNS_ALIASED},
                    ep.event_id,
                    ep.location,
                    e.name AS event_name,
                    u.full_name AS moderated_by_name
                 FROM public.feedbacks f
                 LEFT JOIN public.event_periods ep ON ep.id = f.period_id
                 LEFT JOIN public.events e ON e.id = ep.event_id
                 LEFT JOIN public.users u ON u.id = f.moderated_by
                 WHERE f.id = $1`,
                [updated.id]
            );

            await client.query('COMMIT');
            inTransaction = false;
            return formatAdminFeedbackRow(joinedRows[0] || updated);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgFeedbackError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    return {
        listFeedbackLinks,
        getFeedbackLinkById,
        createFeedbackLink,
        revokeFeedbackLink,
        getPublicFeedbackLinkByCode,
        submitPublicFeedback,
        listPublicFeedbacks,
        listFeedbacks,
        getFeedbackById,
        moderateFeedback,
        softDeleteFeedback,
    };
}

module.exports = {
    generateDefaultPublicCode,
    buildEventSourceText,
    computeFeedbackLinkStatus,
    formatFeedbackLinkRow,
    formatPublicFeedbackLinkDto,
    formatAdminFeedbackRow,
    formatPublicFeedbackDto,
    createFeedbackService,
};
