const defaultDb = require('../config/db');
const { createAuditService } = require('./audit.service');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const { buildHalfOpenEventRange, getTodayWib } = require('../utils/wibDate.util');
const {
    normalizeUuid,
    isValidUuid,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');

const ASSIGNMENT_COLUMNS =
    'version, id, period_id, user_id, starts_at, ends_at, revoked_at, assigned_by, created_at';

const ASSIGNMENT_SORT_COLUMNS = Object.freeze({
    starts_at: 'a.starts_at',
    ends_at: 'a.ends_at',
    created_at: 'a.created_at',
});

function formatAssignment(row) {
    return {
        id: row.id,
        period_id: row.period_id,
        user_id: row.user_id,
        starts_at: row.starts_at,
        ends_at: row.ends_at,
        revoked_at: row.revoked_at ?? null,
        assigned_by: row.assigned_by,
        version: Number(row.version),
        created_at: row.created_at,
        ...(row.user_full_name !== undefined
            ? {
                  spg: {
                      id: row.user_id,
                      full_name: row.user_full_name,
                      username: row.user_username,
                      is_active: row.user_is_active,
                  },
              }
            : {}),
        ...(row.assigned_by_username !== undefined
            ? { assigned_by_username: row.assigned_by_username }
            : {}),
        ...(row.event_id !== undefined
            ? {
                  period: {
                      id: row.period_id,
                      event_id: row.event_id,
                      event_name: row.event_name,
                      event_is_active: row.event_is_active,
                      location: row.period_location,
                      starts_at: row.period_starts_at,
                      ends_at: row.period_ends_at,
                  },
              }
            : {}),
    };
}

function formatActiveAssignment(row) {
    return {
        id: row.id,
        period_id: row.period_id,
        user_id: row.user_id,
        starts_at: row.starts_at,
        ends_at: row.ends_at,
        revoked_at: row.revoked_at ?? null,
        assigned_by: row.assigned_by,
        version: Number(row.version),
        created_at: row.created_at,
        period: {
            id: row.period_id,
            event_id: row.event_id,
            event_name: row.event_name,
            event_is_active: row.event_is_active,
            location: row.period_location,
            starts_at: row.period_starts_at,
            ends_at: row.period_ends_at,
        },
    };
}

function formatSpgAssignment(row) {
    return {
        ...formatActiveAssignment(row),
        status: row.assignment_status,
        is_active_now: Boolean(row.is_active_now),
    };
}

function buildAssignmentAuditSnapshot(row) {
    return {
        period_id: row.period_id,
        user_id: row.user_id,
        starts_at:
            row.starts_at instanceof Date ? row.starts_at.toISOString() : row.starts_at,
        ends_at: row.ends_at instanceof Date ? row.ends_at.toISOString() : row.ends_at,
        revoked_at:
            row.revoked_at instanceof Date ? row.revoked_at.toISOString() : row.revoked_at ?? null,
        assigned_by: row.assigned_by,
        version: Number(row.version),
    };
}

function mapPgAssignmentError(error) {
    if (!error) return error;

    if (error.code === '23P01') {
        if (error.constraint === 'excl_event_assignments_no_overlap') {
            return new AppError(
                'SPG sudah memiliki penugasan aktif yang bertumpuk pada rentang waktu tersebut.',
                409
            );
        }
        return new AppError('Rentang waktu penugasan bentrok dengan penugasan aktif lain.', 409);
    }

    if (error.code === '23503') {
        return new AppError(
            'Data penugasan mereferensikan periode atau pengguna yang tidak valid.',
            409
        );
    }

    if (error.code === '22P02' || error.code === '23514') {
        return new AppError('Data penugasan event tidak memenuhi aturan validasi.', 400);
    }

    return error;
}

function assertRangeInsidePeriod(range, period) {
    const periodStartMs = new Date(period.starts_at).getTime();
    const periodEndMs = new Date(period.ends_at).getTime();
    if (range.startsAt.getTime() < periodStartMs || range.endsAt.getTime() > periodEndMs) {
        throw new AppError(
            'Rentang waktu penugasan harus berada di dalam rentang periode event.',
            400
        );
    }
}

function createEventAssignmentService({
    db = defaultDb,
    auditService = createAuditService({ db }),
} = {}) {
    async function loadAssignmentPerformanceSummaries(rows) {
        const periodIds = [...new Set(rows.map((r) => normalizeUuid(r.period_id)))];
        const userIds = [...new Set(rows.map((r) => normalizeUuid(r.user_id)))];
        const todayWib = getTodayWib();

        const salesRes = await db.query(
            `WITH item_totals AS (
                 SELECT si.sale_id, COALESCE(SUM(si.quantity), 0)::int AS item_qty
                 FROM public.sale_items si
                 INNER JOIN public.sales s2 ON s2.id = si.sale_id
                 WHERE s2.period_id = ANY($1::uuid[])
                   AND s2.created_by = ANY($2::uuid[])
                   AND s2.status = 'POSTED'
                 GROUP BY si.sale_id
             )
             SELECT
                 s.period_id,
                 s.created_by AS user_id,
                 COUNT(s.id)::int AS total_transactions,
                 COALESCE(SUM(s.total_amount), 0)::numeric(18,2) AS total_revenue,
                 COALESCE(SUM(COALESCE(it.item_qty, 0)), 0)::int AS total_items_sold
             FROM public.sales s
             LEFT JOIN item_totals it ON it.sale_id = s.id
             WHERE s.period_id = ANY($1::uuid[])
               AND s.created_by = ANY($2::uuid[])
               AND s.status = 'POSTED'
             GROUP BY s.period_id, s.created_by`,
            [periodIds, userIds]
        );

        const stockRes = await db.query(
            `WITH target_dates AS (
                 SELECT
                     eds.period_id,
                     COALESCE(
                         MAX(eds.stock_date) FILTER (WHERE eds.stock_date = $2::date),
                         MAX(eds.stock_date)
                     ) AS target_stock_date
                 FROM public.event_daily_stocks eds
                 WHERE eds.period_id = ANY($1::uuid[])
                 GROUP BY eds.period_id
             )
             SELECT
                 eds.period_id,
                 td.target_stock_date::text AS stock_date,
                 COALESCE(SUM(eds.real_time_stock), 0)::int AS remaining_stock_pcs
             FROM public.event_daily_stocks eds
             INNER JOIN target_dates td
                 ON td.period_id = eds.period_id
                AND eds.stock_date = td.target_stock_date
             GROUP BY eds.period_id, td.target_stock_date`,
            [periodIds, todayWib]
        );

        const salesByPair = new Map();
        for (const sr of salesRes.rows || []) {
            salesByPair.set(`${normalizeUuid(sr.period_id)}:${normalizeUuid(sr.user_id)}`, sr);
        }

        const stockByPeriod = new Map();
        for (const str of stockRes.rows || []) {
            stockByPeriod.set(normalizeUuid(str.period_id), str);
        }

        return { salesByPair, stockByPeriod };
    }

    async function listAssignments({
        page = 1,
        limit = 20,
        periodId,
        userId,
        includeRevoked = false,
        activeOnly,
        includeSummary = false,
        sortBy = 'starts_at',
        sortOrder = 'DESC',
    } = {}) {
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa bilangan bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new AppError('Parameter limit wajib berupa bilangan bulat 1-100.', 400);
        }
        if (periodId !== undefined && !isValidUuid(periodId)) {
            throw new AppError('Format period_id harus berupa UUID yang valid.', 400);
        }
        if (userId !== undefined && !isValidUuid(userId)) {
            throw new AppError('Format user_id harus berupa UUID yang valid.', 400);
        }
        if (typeof includeRevoked !== 'boolean') {
            throw new AppError('Parameter include_revoked wajib berupa boolean.', 400);
        }
        if (activeOnly !== undefined && typeof activeOnly !== 'boolean') {
            throw new AppError('Parameter active_only wajib berupa boolean.', 400);
        }
        if (typeof includeSummary !== 'boolean') {
            throw new AppError('Parameter include_summary wajib berupa boolean.', 400);
        }

        const normalizedDir = String(sortOrder || 'DESC').toUpperCase();
        const sort = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: ASSIGNMENT_SORT_COLUMNS,
            defaultSortBy: 'starts_at',
            defaultSortOrder: 'DESC',
            tieBreakerSql: normalizedDir === 'ASC' ? 'a.id ASC' : 'a.id DESC',
        });

        const conditions = [];
        const params = [];

        if (periodId !== undefined) {
            params.push(normalizeUuid(periodId));
            conditions.push(`a.period_id = $${params.length}`);
        }

        if (userId !== undefined) {
            params.push(normalizeUuid(userId));
            conditions.push(`a.user_id = $${params.length}`);
        }

        if (!includeRevoked) {
            conditions.push('a.revoked_at IS NULL');
        }

        if (activeOnly === true) {
            conditions.push(
                "u.role = 'SPG' AND u.is_active = true AND e.is_active = true AND a.revoked_at IS NULL AND a.starts_at <= statement_timestamp() AND a.ends_at > statement_timestamp() AND p.starts_at <= statement_timestamp() AND p.ends_at > statement_timestamp()"
            );
        } else if (activeOnly === false) {
            conditions.push(
                "(u.role <> 'SPG' OR u.is_active = false OR e.is_active = false OR a.revoked_at IS NOT NULL OR a.starts_at > statement_timestamp() OR a.ends_at <= statement_timestamp() OR p.starts_at > statement_timestamp() OR p.ends_at <= statement_timestamp())"
            );
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const countSql = `
            SELECT count(*)::int AS total
            FROM public.event_assignments a
            JOIN public.event_periods p ON p.id = a.period_id
            JOIN public.events e ON e.id = p.event_id
            JOIN public.users u ON u.id = a.user_id
            ${whereClause}
        `;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];
        const listSql = `
            SELECT a.version, a.id, a.period_id, a.user_id, a.starts_at, a.ends_at,
                   a.revoked_at, a.assigned_by, a.created_at,
                   u.full_name AS user_full_name, u.username AS user_username, u.is_active AS user_is_active,
                   ab.username AS assigned_by_username,
                   p.event_id, p.location AS period_location, p.starts_at AS period_starts_at, p.ends_at AS period_ends_at,
                   e.name AS event_name, e.is_active AS event_is_active
            FROM public.event_assignments a
            JOIN public.event_periods p ON p.id = a.period_id
            JOIN public.events e ON e.id = p.event_id
            JOIN public.users u ON u.id = a.user_id
            JOIN public.users ab ON ab.id = a.assigned_by
            ${whereClause}
            ORDER BY ${sort.orderClause}
            LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
        `;

        const { rows } = await db.query(listSql, dataParams);

        let assignments;
        if (includeSummary && rows.length > 0) {
            const { salesByPair, stockByPeriod } = await loadAssignmentPerformanceSummaries(rows);
            assignments = rows.map((row) => {
                const pairKey = `${normalizeUuid(row.period_id)}:${normalizeUuid(row.user_id)}`;
                const salesRow = salesByPair.get(pairKey);
                const stockRow = stockByPeriod.get(normalizeUuid(row.period_id));
                return {
                    ...formatAssignment(row),
                    performance_summary: {
                        total_revenue: salesRow ? String(salesRow.total_revenue) : '0.00',
                        total_items_sold: salesRow ? Number(salesRow.total_items_sold) : 0,
                        total_transactions: salesRow ? Number(salesRow.total_transactions) : 0,
                        remaining_stock_pcs: stockRow ? Number(stockRow.remaining_stock_pcs) : 0,
                        remaining_stock_date: stockRow ? stockRow.stock_date : null,
                    },
                };
            });
        } else {
            assignments = rows.map(formatAssignment);
        }

        return {
            assignments,
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getAssignmentById(assignmentId) {
        if (!isValidUuid(assignmentId)) {
            throw new AppError('Format ID penugasan event harus berupa UUID yang valid.', 400);
        }

        const normalizedId = normalizeUuid(assignmentId);
        const { rows } = await db.query(
            `SELECT a.version, a.id, a.period_id, a.user_id, a.starts_at, a.ends_at,
                    a.revoked_at, a.assigned_by, a.created_at,
                    u.full_name AS user_full_name, u.username AS user_username, u.is_active AS user_is_active,
                    ab.username AS assigned_by_username,
                    p.event_id, p.location AS period_location, p.starts_at AS period_starts_at, p.ends_at AS period_ends_at,
                    e.name AS event_name, e.is_active AS event_is_active
             FROM public.event_assignments a
             JOIN public.event_periods p ON p.id = a.period_id
             JOIN public.events e ON e.id = p.event_id
             JOIN public.users u ON u.id = a.user_id
             JOIN public.users ab ON ab.id = a.assigned_by
             WHERE a.id = $1`,
            [normalizedId]
        );

        const assignment = rows[0];
        if (!assignment) {
            throw new AppError('Penugasan event tidak ditemukan.', 404);
        }

        return formatAssignment(assignment);
    }

    async function getActiveAssignmentForSpg(userId) {
        if (!isValidUuid(userId)) {
            throw new AppError('Format ID user SPG harus berupa UUID yang valid.', 400);
        }

        const normalizedUserId = normalizeUuid(userId);
        const { rows } = await db.query(
            `SELECT a.version, a.id, a.period_id, a.user_id, a.starts_at, a.ends_at,
                    a.revoked_at, a.assigned_by, a.created_at,
                    p.event_id, p.location AS period_location, p.starts_at AS period_starts_at, p.ends_at AS period_ends_at,
                    e.name AS event_name, e.is_active AS event_is_active
             FROM public.event_assignments a
             JOIN public.event_periods p ON p.id = a.period_id
             JOIN public.events e ON e.id = p.event_id
             JOIN public.users u ON u.id = a.user_id
             WHERE a.user_id = $1
               AND u.role = 'SPG'
               AND u.is_active = true
               AND e.is_active = true
               AND a.revoked_at IS NULL
               AND a.starts_at <= statement_timestamp()
               AND a.ends_at > statement_timestamp()
               AND p.starts_at <= statement_timestamp()
               AND p.ends_at > statement_timestamp()
             ORDER BY a.starts_at ASC, a.id ASC
             LIMIT 2`,
            [normalizedUserId]
        );

        if (rows.length > 1) {
            throw new AppError(
                'Inkonsistensi data: lebih dari satu penugasan aktif ditemukan untuk SPG ini.',
                500
            );
        }

        return rows[0] ? formatActiveAssignment(rows[0]) : null;
    }

    async function listAssignmentsForSpg({
        userId,
        page = 1,
        limit = 20,
        status = 'active',
        sortOrder = 'ASC',
    } = {}) {
        if (!isValidUuid(userId)) {
            throw new AppError('Format ID user SPG harus berupa UUID yang valid.', 400);
        }
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa bilangan bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new AppError('Parameter limit wajib berupa bilangan bulat 1-100.', 400);
        }

        const normalizedStatus = status === undefined ? 'active' : status;
        const allowedStatuses = new Set(['active', 'ongoing', 'upcoming', 'completed', 'all']);
        if (typeof normalizedStatus !== 'string' || !allowedStatuses.has(normalizedStatus)) {
            throw new AppError('Parameter status penugasan SPG tidak valid.', 400);
        }

        const normalizedDir = String(sortOrder || 'ASC').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
        const normalizedUserId = normalizeUuid(userId);

        const conditions = [
            'a.user_id = $1',
            "u.role = 'SPG'",
            'u.is_active = true',
            'a.revoked_at IS NULL',
        ];
        const params = [normalizedUserId];

        if (normalizedStatus === 'active') {
            conditions.push(
                'e.is_active = true AND a.ends_at > statement_timestamp() AND p.ends_at > statement_timestamp()'
            );
        } else if (normalizedStatus === 'ongoing') {
            conditions.push(
                'e.is_active = true AND a.starts_at <= statement_timestamp() AND a.ends_at > statement_timestamp() AND p.starts_at <= statement_timestamp() AND p.ends_at > statement_timestamp()'
            );
        } else if (normalizedStatus === 'upcoming') {
            conditions.push(
                'e.is_active = true AND (a.starts_at > statement_timestamp() OR p.starts_at > statement_timestamp()) AND a.ends_at > statement_timestamp() AND p.ends_at > statement_timestamp()'
            );
        } else if (normalizedStatus === 'completed') {
            conditions.push(
                '(a.ends_at <= statement_timestamp() OR p.ends_at <= statement_timestamp())'
            );
        } else {
            conditions.push(
                '(e.is_active = true OR a.ends_at <= statement_timestamp() OR p.ends_at <= statement_timestamp())'
            );
        }

        const whereClause = `WHERE ${conditions.join(' AND ')}`;
        const countSql = `
            SELECT count(*)::int AS total
            FROM public.event_assignments a
            JOIN public.event_periods p ON p.id = a.period_id
            JOIN public.events e ON e.id = p.event_id
            JOIN public.users u ON u.id = a.user_id
            ${whereClause}
        `;
        const { rows: [countRow] } = await db.query(countSql, params);
        const total = countRow ? countRow.total : 0;

        const offset = (page - 1) * limit;
        const listSql = `
            SELECT a.version, a.id, a.period_id, a.user_id, a.starts_at, a.ends_at,
                   a.revoked_at, a.assigned_by, a.created_at,
                   p.event_id, p.location AS period_location, p.starts_at AS period_starts_at, p.ends_at AS period_ends_at,
                   e.name AS event_name, e.is_active AS event_is_active,
                   (
                       e.is_active = true
                       AND a.revoked_at IS NULL
                       AND a.starts_at <= statement_timestamp()
                       AND a.ends_at > statement_timestamp()
                       AND p.starts_at <= statement_timestamp()
                       AND p.ends_at > statement_timestamp()
                   ) AS is_active_now,
                   CASE
                       WHEN a.ends_at <= statement_timestamp() OR p.ends_at <= statement_timestamp() THEN 'completed'
                       WHEN a.starts_at <= statement_timestamp() AND p.starts_at <= statement_timestamp() THEN 'ongoing'
                       ELSE 'upcoming'
                   END AS assignment_status
            FROM public.event_assignments a
            JOIN public.event_periods p ON p.id = a.period_id
            JOIN public.events e ON e.id = p.event_id
            JOIN public.users u ON u.id = a.user_id
            ${whereClause}
            ORDER BY a.starts_at ${normalizedDir}, a.id ${normalizedDir}
            LIMIT $2 OFFSET $3
        `;

        const { rows } = await db.query(listSql, [...params, limit, offset]);

        return {
            assignments: rows.map(formatSpgAssignment),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function verifyActiveEventAssignmentInTx(client, { userId, periodId } = {}) {
        if (!isValidUuid(userId)) {
            throw new AppError('Format ID user SPG harus berupa UUID yang valid.', 400);
        }
        if (periodId !== undefined && !isValidUuid(periodId)) {
            throw new AppError('Format period_id harus berupa UUID yang valid.', 400);
        }

        const normalizedUserId = normalizeUuid(userId);
        const normalizedPeriodId = periodId !== undefined ? normalizeUuid(periodId) : undefined;

        const { rows: spgRows } = await client.query(
            `SELECT id, role, is_active
             FROM public.users
             WHERE id = $1
             FOR SHARE`,
            [normalizedUserId]
        );
        const spg = spgRows[0];
        if (!spg || spg.role !== 'SPG' || !spg.is_active) {
            throw new AppError('Anda tidak memiliki penugasan event aktif saat ini.', 403);
        }

        const params = [normalizedUserId];
        let periodClause = '';
        if (normalizedPeriodId !== undefined) {
            params.push(normalizedPeriodId);
            periodClause = `AND a.period_id = $${params.length}`;
        }

        const { rows: candidateRows } = await client.query(
            `SELECT a.id, a.period_id, p.event_id
             FROM public.event_assignments a
             JOIN public.event_periods p ON p.id = a.period_id
             JOIN public.events e ON e.id = p.event_id
             WHERE a.user_id = $1
               ${periodClause}
               AND e.is_active = true
               AND a.revoked_at IS NULL
               AND a.starts_at <= statement_timestamp()
               AND a.ends_at > statement_timestamp()
               AND p.starts_at <= statement_timestamp()
               AND p.ends_at > statement_timestamp()
             ORDER BY a.starts_at ASC, a.id ASC
             LIMIT 2`,
            params
        );

        if (candidateRows.length > 1) {
            throw new AppError(
                'Inkonsistensi data: lebih dari satu penugasan aktif ditemukan untuk SPG ini.',
                500
            );
        }

        const candidate = candidateRows[0];
        if (!candidate) {
            throw new AppError('Anda tidak memiliki penugasan event aktif saat ini.', 403);
        }

        const { rows: eventRows } = await client.query(
            `SELECT id, name, is_active
             FROM public.events
             WHERE id = $1
             FOR SHARE`,
            [candidate.event_id]
        );
        const lockedEvent = eventRows[0];
        if (!lockedEvent || !lockedEvent.is_active) {
            throw new AppError('Anda tidak memiliki penugasan event aktif saat ini.', 403);
        }

        const { rows: periodRows } = await client.query(
            `SELECT id, event_id, location, starts_at, ends_at,
                    (starts_at <= statement_timestamp() AND ends_at > statement_timestamp()) AS is_currently_open
             FROM public.event_periods
             WHERE id = $1
             FOR SHARE`,
            [candidate.period_id]
        );
        const lockedPeriod = periodRows[0];
        if (!lockedPeriod || !lockedPeriod.is_currently_open) {
            throw new AppError('Anda tidak memiliki penugasan event aktif saat ini.', 403);
        }

        const { rows: assignmentRows } = await client.query(
            `SELECT version, id, period_id, user_id, starts_at, ends_at,
                    revoked_at, assigned_by, created_at,
                    (revoked_at IS NULL AND starts_at <= statement_timestamp() AND ends_at > statement_timestamp()) AS is_currently_active
             FROM public.event_assignments
             WHERE id = $1
             FOR SHARE`,
            [candidate.id]
        );
        const lockedAssignment = assignmentRows[0];
        if (
            !lockedAssignment ||
            !lockedAssignment.is_currently_active ||
            lockedAssignment.period_id !== lockedPeriod.id
        ) {
            throw new AppError('Anda tidak memiliki penugasan event aktif saat ini.', 403);
        }

        return formatActiveAssignment({
            ...lockedAssignment,
            event_id: lockedEvent.id,
            event_name: lockedEvent.name,
            event_is_active: lockedEvent.is_active,
            period_location: lockedPeriod.location,
            period_starts_at: lockedPeriod.starts_at,
            period_ends_at: lockedPeriod.ends_at,
        });
    }

    async function createAssignment({ actorId, actorSessionId, data }) {
        if (!data || typeof data !== 'object') {
            throw new AppError('Data penugasan event wajib diisi.', 400);
        }
        if (!isValidUuid(data.period_id)) {
            throw new AppError('Format ID periode event harus berupa UUID yang valid.', 400);
        }
        if (!isValidUuid(data.user_id)) {
            throw new AppError('Format ID user SPG harus berupa UUID yang valid.', 400);
        }

        const periodId = normalizeUuid(data.period_id);
        const targetUserId = normalizeUuid(data.user_id);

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

            const { rows: spgRows } = await client.query(
                `SELECT id, role, is_active, full_name, username
                 FROM public.users
                 WHERE id = $1
                 FOR SHARE`,
                [targetUserId]
            );
            const spgUser = spgRows[0];

            if (!spgUser) {
                throw new AppError('Pengguna SPG tidak ditemukan.', 404);
            }
            if (spgUser.role !== 'SPG') {
                throw new AppError(
                    'Penugasan event hanya dapat diberikan kepada pengguna dengan role SPG.',
                    400
                );
            }
            if (!spgUser.is_active) {
                throw new AppError('Akun SPG tidak aktif.', 400);
            }

            const { rows: prePeriodRows } = await client.query(
                `SELECT event_id
                 FROM public.event_periods
                 WHERE id = $1`,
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
            const parentEvent = eventRows[0];
            if (!parentEvent) {
                throw new AppError('Event tidak ditemukan.', 404);
            }
            if (!parentEvent.is_active) {
                throw new AppError('Event tidak aktif.', 400);
            }

            const { rows: periodRows } = await client.query(
                `SELECT id, event_id, starts_at, ends_at, location
                 FROM public.event_periods
                 WHERE id = $1
                 FOR SHARE`,
                [periodId]
            );
            const period = periodRows[0];
            if (!period) {
                throw new AppError('Periode event tidak ditemukan.', 404);
            }

            const startsAtInput =
                data.starts_at !== undefined ? data.starts_at : period.starts_at;
            const endsAtInput = data.ends_at !== undefined ? data.ends_at : period.ends_at;
            const range = buildHalfOpenEventRange({
                startsAt: startsAtInput,
                endsAt: endsAtInput,
            });

            assertRangeInsidePeriod(range, period);

            const { rows: [inserted] } = await client.query(
                `INSERT INTO public.event_assignments (
                    period_id, user_id, starts_at, ends_at, assigned_by
                 )
                 VALUES ($1, $2, $3, $4, $5)
                 RETURNING ${ASSIGNMENT_COLUMNS}`,
                [
                    period.id,
                    spgUser.id,
                    range.startsAt.toISOString(),
                    range.endsAt.toISOString(),
                    actor.id,
                ]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'EVENT_ASSIGNMENT_CREATED',
                entityType: 'EVENT_ASSIGNMENT',
                entityId: inserted.id,
                beforeData: null,
                afterData: buildAssignmentAuditSnapshot(inserted),
            });

            await client.query('COMMIT');
            inTransaction = false;

            return formatAssignment({
                ...inserted,
                user_full_name: spgUser.full_name,
                user_username: spgUser.username,
                user_is_active: spgUser.is_active,
                assigned_by_username: actor.username,
                event_id: parentEvent.id,
                event_name: parentEvent.name,
                event_is_active: parentEvent.is_active,
                period_location: period.location,
                period_starts_at: period.starts_at,
                period_ends_at: period.ends_at,
            });
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgAssignmentError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function updateAssignment({ actorId, actorSessionId, assignmentId, data }) {
        if (!isValidUuid(assignmentId)) {
            throw new AppError('Format ID penugasan event harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pembaruan penugasan event wajib diisi.', 400);
        }

        const normalizedId = normalizeUuid(assignmentId);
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
                `SELECT period_id, user_id
                 FROM public.event_assignments
                 WHERE id = $1`,
                [normalizedId]
            );
            const preAssignment = preRows[0];
            if (!preAssignment) {
                throw new AppError('Penugasan event tidak ditemukan.', 404);
            }

            const { rows: prePeriodRows } = await client.query(
                `SELECT event_id
                 FROM public.event_periods
                 WHERE id = $1`,
                [preAssignment.period_id]
            );
            const prePeriod = prePeriodRows[0];
            if (!prePeriod) {
                throw new AppError('Periode event tidak ditemukan.', 404);
            }

            const { rows: spgRows } = await client.query(
                `SELECT id, role, is_active, full_name, username
                 FROM public.users
                 WHERE id = $1
                 FOR SHARE`,
                [preAssignment.user_id]
            );
            const spgUser = spgRows[0];
            if (!spgUser) {
                throw new AppError('Pengguna SPG tidak ditemukan.', 404);
            }
            if (spgUser.role !== 'SPG') {
                throw new AppError(
                    'Penugasan event hanya dapat diberikan kepada pengguna dengan role SPG.',
                    400
                );
            }
            if (!spgUser.is_active) {
                throw new AppError('Akun SPG tidak aktif.', 400);
            }

            const { rows: eventRows } = await client.query(
                `SELECT id, name, is_active
                 FROM public.events
                 WHERE id = $1
                 FOR SHARE`,
                [prePeriod.event_id]
            );
            const parentEvent = eventRows[0];
            if (!parentEvent) {
                throw new AppError('Event tidak ditemukan.', 404);
            }
            if (!parentEvent.is_active) {
                throw new AppError('Event tidak aktif.', 400);
            }

            const { rows: periodRows } = await client.query(
                `SELECT id, event_id, starts_at, ends_at, location
                 FROM public.event_periods
                 WHERE id = $1
                 FOR SHARE`,
                [preAssignment.period_id]
            );
            const period = periodRows[0];
            if (!period) {
                throw new AppError('Periode event tidak ditemukan.', 404);
            }

            const { rows: targetRows } = await client.query(
                `SELECT ${ASSIGNMENT_COLUMNS}
                 FROM public.event_assignments
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedId]
            );
            const target = targetRows[0];
            if (!target) {
                throw new AppError('Penugasan event tidak ditemukan.', 404);
            }

            if (data.version === undefined || String(target.version) !== String(data.version)) {
                throw new AppError(
                    'Data penugasan event telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            if (target.revoked_at !== null) {
                throw new AppError('Penugasan yang sudah dicabut tidak dapat diubah.', 409);
            }

            const nextRange = buildHalfOpenEventRange({
                startsAt: data.starts_at !== undefined ? data.starts_at : target.starts_at,
                endsAt: data.ends_at !== undefined ? data.ends_at : target.ends_at,
            });
            assertRangeInsidePeriod(nextRange, period);

            const { rows: [updated] } = await client.query(
                `UPDATE public.event_assignments
                 SET starts_at = $1,
                     ends_at = $2,
                     version = version + 1
                 WHERE id = $3
                 RETURNING ${ASSIGNMENT_COLUMNS}`,
                [nextRange.startsAt.toISOString(), nextRange.endsAt.toISOString(), normalizedId]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'EVENT_ASSIGNMENT_UPDATED',
                entityType: 'EVENT_ASSIGNMENT',
                entityId: updated.id,
                beforeData: buildAssignmentAuditSnapshot(target),
                afterData: buildAssignmentAuditSnapshot(updated),
            });

            let assignedByUsername = actor.username;
            if (updated.assigned_by && updated.assigned_by !== actor.id) {
                const { rows: abRows } = await client.query(
                    `SELECT username FROM public.users WHERE id = $1`,
                    [updated.assigned_by]
                );
                assignedByUsername = abRows[0] ? abRows[0].username : undefined;
            }

            await client.query('COMMIT');
            inTransaction = false;

            return formatAssignment({
                ...updated,
                user_full_name: spgUser.full_name,
                user_username: spgUser.username,
                user_is_active: spgUser.is_active,
                assigned_by_username: assignedByUsername,
                event_id: parentEvent.id,
                event_name: parentEvent.name,
                event_is_active: parentEvent.is_active,
                period_location: period.location,
                period_starts_at: period.starts_at,
                period_ends_at: period.ends_at,
            });
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgAssignmentError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function revokeAssignment({ actorId, actorSessionId, assignmentId, data }) {
        if (!isValidUuid(assignmentId)) {
            throw new AppError('Format ID penugasan event harus berupa UUID yang valid.', 400);
        }
        if (!data || typeof data !== 'object') {
            throw new AppError('Data pencabutan penugasan event wajib diisi.', 400);
        }

        const normalizedId = normalizeUuid(assignmentId);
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
                `SELECT period_id
                 FROM public.event_assignments
                 WHERE id = $1`,
                [normalizedId]
            );
            const preAssignment = preRows[0];
            if (!preAssignment) {
                throw new AppError('Penugasan event tidak ditemukan.', 404);
            }

            await client.query(
                `SELECT id
                 FROM public.event_periods
                 WHERE id = $1
                 FOR SHARE`,
                [preAssignment.period_id]
            );

            const { rows: targetRows } = await client.query(
                `SELECT ${ASSIGNMENT_COLUMNS}
                 FROM public.event_assignments
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedId]
            );
            const target = targetRows[0];
            if (!target) {
                throw new AppError('Penugasan event tidak ditemukan.', 404);
            }

            if (data.version === undefined || String(target.version) !== String(data.version)) {
                throw new AppError(
                    'Data penugasan event telah berubah oleh proses lain. Muat ulang dan coba lagi.',
                    409,
                    'STALE_VERSION'
                );
            }

            if (target.revoked_at !== null) {
                throw new AppError('Penugasan event sudah dicabut.', 409);
            }

            const { rows: [updated] } = await client.query(
                `UPDATE public.event_assignments
                 SET revoked_at = clock_timestamp(),
                     version = version + 1
                 WHERE id = $1
                 RETURNING ${ASSIGNMENT_COLUMNS}`,
                [normalizedId]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'EVENT_ASSIGNMENT_REVOKED',
                entityType: 'EVENT_ASSIGNMENT',
                entityId: updated.id,
                beforeData: buildAssignmentAuditSnapshot(target),
                afterData: buildAssignmentAuditSnapshot(updated),
            });

            const { rows: enrichedRows } = await client.query(
                `SELECT a.version, a.id, a.period_id, a.user_id, a.starts_at, a.ends_at,
                        a.revoked_at, a.assigned_by, a.created_at,
                        u.full_name AS user_full_name, u.username AS user_username, u.is_active AS user_is_active,
                        ab.username AS assigned_by_username,
                        p.event_id, p.location AS period_location, p.starts_at AS period_starts_at, p.ends_at AS period_ends_at,
                        e.name AS event_name, e.is_active AS event_is_active
                 FROM public.event_assignments a
                 JOIN public.event_periods p ON p.id = a.period_id
                 JOIN public.events e ON e.id = p.event_id
                 JOIN public.users u ON u.id = a.user_id
                 JOIN public.users ab ON ab.id = a.assigned_by
                 WHERE a.id = $1`,
                [updated.id]
            );

            await client.query('COMMIT');
            inTransaction = false;

            return formatAssignment(enrichedRows[0] || updated);
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgAssignmentError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    return {
        listAssignments,
        getAssignmentById,
        getActiveAssignmentForSpg,
        listAssignmentsForSpg,
        verifyActiveEventAssignmentInTx,
        createAssignment,
        updateAssignment,
        revokeAssignment,
    };
}

module.exports = {
    createEventAssignmentService,
};