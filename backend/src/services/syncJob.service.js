const defaultDb = require('../config/db');
const { loadAiConfig } = require('../config/ai.config');
const { sanitizeSyncError } = require('./aiSyncClient.service');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const {
    DEFAULT_PAGE,
    DEFAULT_LIMIT,
    MAX_LIMIT,
    normalizeUuid,
    isValidUuid,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');

const SYNC_ENTITY_TYPES = Object.freeze(['FAQ']);
const SYNC_OPERATIONS = Object.freeze(['UPSERT', 'DELETE']);
const SYNC_JOB_STATUSES = Object.freeze(['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED']);

const SYNC_JOB_SORT_MAP = Object.freeze({
    updated_at: 'updated_at',
    created_at: 'created_at',
    next_retry_at: 'next_retry_at',
    attempt_count: 'attempt_count',
});

function toIsoStringOrNull(value) {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function formatSyncJob(row) {
    if (!row) return null;
    return {
        id: row.id,
        entity_type: row.entity_type,
        entity_id: row.entity_id,
        operation: row.operation,
        entity_version: row.entity_version !== null && row.entity_version !== undefined
            ? Number(row.entity_version)
            : null,
        status: row.status,
        attempt_count: Number(row.attempt_count || 0),
        next_retry_at: toIsoStringOrNull(row.next_retry_at),
        locked_until: toIsoStringOrNull(row.locked_until),
        last_error: row.last_error ?? null,
        created_at: toIsoStringOrNull(row.created_at),
        updated_at: toIsoStringOrNull(row.updated_at),
    };
}

function buildSyncJobAuditSnapshot(row) {
    if (!row) return null;
    return {
        id: row.id,
        entity_type: row.entity_type,
        entity_id: row.entity_id,
        operation: row.operation,
        entity_version: row.entity_version !== null && row.entity_version !== undefined
            ? Number(row.entity_version)
            : null,
        status: row.status,
        attempt_count: Number(row.attempt_count || 0),
        next_retry_at: toIsoStringOrNull(row.next_retry_at),
        last_error: row.last_error ?? null,
    };
}

function mapPgSyncJobError(error) {
    if (error instanceof AppError) {
        return error;
    }
    if (error && error.code === '22P02') {
        return new AppError('Format UUID tidak valid.', 400);
    }
    if (error && error.code === '23514') {
        return new AppError('Data sync job melanggar batas integritas.', 400);
    }
    return error;
}

function createSyncJobService({
    db = defaultDb,
    auditService,
    aiSyncClient,
    aiConfig = loadAiConfig(),
} = {}) {
    if (!auditService || typeof auditService.recordAuditLog !== 'function') {
        throw new Error('createSyncJobService membutuhkan auditService.');
    }
    if (!aiSyncClient || typeof aiSyncClient.upsertFaq !== 'function' || typeof aiSyncClient.deleteFaq !== 'function') {
        throw new Error('createSyncJobService membutuhkan aiSyncClient.');
    }

    async function fetchSyncJobById(queryable, jobId) {
        const { rows } = await queryable.query(
            `SELECT id, entity_type, entity_id, operation, entity_version,
                    status, attempt_count, next_retry_at, locked_until,
                    last_error, created_at, updated_at
             FROM public.sync_jobs
             WHERE id = $1`,
            [normalizeUuid(jobId)]
        );
        return rows[0] || null;
    }

    async function fetchSyncJobByEntity(queryable, entityType, entityId) {
        const { rows } = await queryable.query(
            `SELECT id, entity_type, entity_id, operation, entity_version,
                    status, attempt_count, next_retry_at, locked_until,
                    last_error, created_at, updated_at
             FROM public.sync_jobs
             WHERE entity_type = $1
               AND entity_id = $2`,
            [entityType, normalizeUuid(entityId)]
        );
        return rows[0] || null;
    }

    async function enqueueFaqSyncJobInTx(client, { faqId, operation, entityVersion }) {
        if (!isValidUuid(faqId)) {
            throw new AppError('Format ID FAQ tidak valid.', 400);
        }
        if (!SYNC_OPERATIONS.includes(operation)) {
            throw new AppError('Operasi sinkronisasi tidak valid.', 400);
        }
        if (!Number.isInteger(entityVersion) || entityVersion < 1) {
            throw new AppError('entity_version sync job wajib berupa bilangan bulat positif.', 400);
        }

        const { rows: [job] } = await client.query(
            `INSERT INTO public.sync_jobs (
                entity_type, entity_id, operation, entity_version,
                status, attempt_count, next_retry_at, locked_until, last_error,
                created_at, updated_at
             )
             VALUES (
                'FAQ', $1, $2::public.sync_operation, $3,
                'PENDING', 0, statement_timestamp(), NULL, NULL,
                statement_timestamp(), statement_timestamp()
             )
             ON CONFLICT (entity_type, entity_id)
             DO UPDATE SET
                operation = EXCLUDED.operation,
                entity_version = EXCLUDED.entity_version,
                status = 'PENDING',
                attempt_count = 0,
                next_retry_at = CASE
                    WHEN sync_jobs.status = 'PROCESSING'
                         AND sync_jobs.locked_until IS NOT NULL
                         AND sync_jobs.locked_until > statement_timestamp()
                    THEN sync_jobs.locked_until
                    WHEN sync_jobs.status = 'PENDING'
                         AND sync_jobs.attempt_count = 0
                         AND sync_jobs.next_retry_at IS NOT NULL
                         AND sync_jobs.next_retry_at > statement_timestamp()
                    THEN sync_jobs.next_retry_at
                    ELSE statement_timestamp()
                END,
                locked_until = NULL,
                last_error = NULL,
                updated_at = statement_timestamp()
             RETURNING id, entity_type, entity_id, operation, entity_version,
                       status, attempt_count, next_retry_at, locked_until,
                       last_error, created_at, updated_at,
                       (next_retry_at > statement_timestamp()) AS deferred_by_active_lease`,
            [normalizeUuid(faqId), operation, entityVersion]
        );

        return job;
    }

    async function claimSpecificJob({ entityType, entityId, expectedVersion, expectedOperation }) {
        const normalizedEntityId = normalizeUuid(entityId);
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const { rows } = await client.query(
                `SELECT id, entity_type, entity_id, operation, entity_version,
                        status, attempt_count, locked_until,
                        to_char(locked_until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS locked_until_iso,
                        (next_retry_at IS NULL OR next_retry_at <= statement_timestamp()) AS is_due,
                        (locked_until IS NULL OR locked_until <= statement_timestamp()) AS lease_expired
                 FROM public.sync_jobs
                 WHERE entity_type = $1
                   AND entity_id = $2
                 FOR UPDATE SKIP LOCKED`,
                [entityType, normalizedEntityId]
            );
            const row = rows[0];
            if (!row) {
                await client.query('COMMIT');
                inTransaction = false;
                return null;
            }

            if (expectedOperation && row.operation !== expectedOperation) {
                await client.query('COMMIT');
                inTransaction = false;
                return null;
            }

            if (
                expectedVersion !== undefined &&
                expectedVersion !== null &&
                Number(row.entity_version) !== Number(expectedVersion)
            ) {
                await client.query('COMMIT');
                inTransaction = false;
                return null;
            }

            const isClaimable =
                (row.status === 'PENDING' && row.is_due === true) ||
                (row.status === 'PROCESSING' && row.lease_expired === true);

            if (!isClaimable) {
                await client.query('COMMIT');
                inTransaction = false;
                return null;
            }

            const { rows: [claimed] } = await client.query(
                `UPDATE public.sync_jobs
                 SET status = 'PROCESSING',
                     locked_until = statement_timestamp() + ($2::double precision * interval '1 millisecond'),
                     updated_at = statement_timestamp()
                 WHERE id = $1
                 RETURNING id, entity_type, entity_id, operation, entity_version,
                           status, attempt_count, next_retry_at, locked_until,
                           to_char(locked_until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS locked_until_iso,
                           last_error, created_at, updated_at`,
                [row.id, aiConfig.leaseMs]
            );

            await client.query('COMMIT');
            inTransaction = false;
            return claimed;
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw error;
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function claimNextDueJob(excludeIds = []) {
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const { rows } = await client.query(
                `SELECT id
                 FROM public.sync_jobs
                 WHERE entity_type = 'FAQ'
                   AND (
                       (status = 'PENDING' AND (next_retry_at IS NULL OR next_retry_at <= statement_timestamp()))
                       OR (status = 'PROCESSING' AND (locked_until IS NULL OR locked_until <= statement_timestamp()))
                   )
                   AND NOT (id = ANY($1::uuid[]))
                 ORDER BY COALESCE(next_retry_at, locked_until, created_at) ASC, id ASC
                 LIMIT 1
                 FOR UPDATE SKIP LOCKED`,
                [excludeIds]
            );
            const target = rows[0];
            if (!target) {
                await client.query('COMMIT');
                inTransaction = false;
                return null;
            }

            const { rows: [claimed] } = await client.query(
                `UPDATE public.sync_jobs
                 SET status = 'PROCESSING',
                     locked_until = statement_timestamp() + ($2::double precision * interval '1 millisecond'),
                     updated_at = statement_timestamp()
                 WHERE id = $1
                 RETURNING id, entity_type, entity_id, operation, entity_version,
                           status, attempt_count, next_retry_at, locked_until,
                           to_char(locked_until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS locked_until_iso,
                           last_error, created_at, updated_at`,
                [target.id, aiConfig.leaseMs]
            );

            await client.query('COMMIT');
            inTransaction = false;
            return claimed;
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw error;
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }
    }

    async function finalizeClaimedJob(claimedJob, result) {
        const lockedUntilIso =
            claimedJob.locked_until_iso ||
            (claimedJob.locked_until instanceof Date
                ? claimedJob.locked_until.toISOString()
                : claimedJob.locked_until);

        const entityVersionParam =
            claimedJob.entity_version !== null && claimedJob.entity_version !== undefined
                ? Number(claimedJob.entity_version)
                : null;

        if (result.ok) {
            const { rows } = await db.query(
                `UPDATE public.sync_jobs
                 SET status = 'COMPLETED',
                     locked_until = NULL,
                     next_retry_at = NULL,
                     last_error = NULL,
                     updated_at = statement_timestamp()
                 WHERE id = $1
                   AND status = 'PROCESSING'
                   AND operation = $2::public.sync_operation
                   AND entity_version IS NOT DISTINCT FROM $3::bigint
                   AND locked_until = $4::timestamptz
                 RETURNING id, entity_type, entity_id, operation, entity_version,
                           status, attempt_count, next_retry_at, locked_until,
                           last_error, created_at, updated_at`,
                [claimedJob.id, claimedJob.operation, entityVersionParam, lockedUntilIso]
            );
            if (!rows[0]) {
                const latest = await fetchSyncJobById(db, claimedJob.id);
                return { outcome: 'SKIPPED_STALE', sync_job: formatSyncJob(latest) };
            }
            return { outcome: 'COMPLETED', sync_job: formatSyncJob(rows[0]) };
        }

        const nextAttemptCount = Number(claimedJob.attempt_count || 0) + 1;
        const shouldRetry = Boolean(result.retryable) && nextAttemptCount < aiConfig.maxAttempts;
        const errorMessage = sanitizeSyncError(
            result.message || 'SYNC_FAILED',
            [aiConfig.apiKey, aiConfig.cronSecret]
        );

        if (shouldRetry) {
            const delays = aiConfig.retryDelaysSeconds;
            const delayIndex = Math.min(Math.max(nextAttemptCount - 1, 0), delays.length - 1);
            const delaySeconds = delays[delayIndex];

            const { rows } = await db.query(
                `UPDATE public.sync_jobs
                 SET status = 'PENDING',
                     attempt_count = $5,
                     next_retry_at = statement_timestamp() + ($6::double precision * interval '1 second'),
                     locked_until = NULL,
                     last_error = $7,
                     updated_at = statement_timestamp()
                 WHERE id = $1
                   AND status = 'PROCESSING'
                   AND operation = $2::public.sync_operation
                   AND entity_version IS NOT DISTINCT FROM $3::bigint
                   AND locked_until = $4::timestamptz
                 RETURNING id, entity_type, entity_id, operation, entity_version,
                           status, attempt_count, next_retry_at, locked_until,
                           last_error, created_at, updated_at`,
                [
                    claimedJob.id,
                    claimedJob.operation,
                    entityVersionParam,
                    lockedUntilIso,
                    nextAttemptCount,
                    delaySeconds,
                    errorMessage,
                ]
            );
            if (!rows[0]) {
                const latest = await fetchSyncJobById(db, claimedJob.id);
                return { outcome: 'SKIPPED_STALE', sync_job: formatSyncJob(latest) };
            }
            return { outcome: 'PENDING_RETRY', sync_job: formatSyncJob(rows[0]) };
        }

        const { rows } = await db.query(
            `UPDATE public.sync_jobs
             SET status = 'FAILED',
                 attempt_count = $5,
                 next_retry_at = NULL,
                 locked_until = NULL,
                 last_error = $6,
                 updated_at = statement_timestamp()
             WHERE id = $1
               AND status = 'PROCESSING'
               AND operation = $2::public.sync_operation
               AND entity_version IS NOT DISTINCT FROM $3::bigint
               AND locked_until = $4::timestamptz
             RETURNING id, entity_type, entity_id, operation, entity_version,
                       status, attempt_count, next_retry_at, locked_until,
                       last_error, created_at, updated_at`,
            [
                claimedJob.id,
                claimedJob.operation,
                entityVersionParam,
                lockedUntilIso,
                nextAttemptCount,
                errorMessage,
            ]
        );
        if (!rows[0]) {
            const latest = await fetchSyncJobById(db, claimedJob.id);
            return { outcome: 'SKIPPED_STALE', sync_job: formatSyncJob(latest) };
        }
        return { outcome: 'FAILED', sync_job: formatSyncJob(rows[0]) };
    }

    async function releaseActiveLeaseDeferral(claimedJob) {
        const lockedUntilIso =
            claimedJob.locked_until_iso ||
            (claimedJob.locked_until instanceof Date
                ? claimedJob.locked_until.toISOString()
                : claimedJob.locked_until);
        if (!lockedUntilIso) {
            return null;
        }
        const { rows } = await db.query(
            `UPDATE public.sync_jobs
             SET next_retry_at = statement_timestamp(),
                 updated_at = statement_timestamp()
             WHERE id = $1
               AND status = 'PENDING'
               AND attempt_count = 0
               AND next_retry_at = $2::timestamptz
             RETURNING entity_type, entity_id, operation, entity_version`,
            [claimedJob.id, lockedUntilIso]
        );
        return rows[0] || null;
    }

    async function executeSingleClaimedJob(claimedJob) {
        if (claimedJob.operation === 'UPSERT') {
            const { rows: faqRows } = await db.query(
                `SELECT id, question, answer, is_active, version
                 FROM public.faqs
                 WHERE id = $1`,
                [claimedJob.entity_id]
            );
            const faq = faqRows[0];

            if (!faq) {
                return finalizeClaimedJob(claimedJob, {
                    ok: false,
                    retryable: false,
                    code: 'FAQ_NOT_FOUND',
                    message: 'FAQ_NOT_FOUND: Data FAQ tidak ditemukan untuk operasi UPSERT.',
                });
            }

            if (
                !faq.is_active ||
                (claimedJob.entity_version !== null &&
                    claimedJob.entity_version !== undefined &&
                    Number(faq.version) > Number(claimedJob.entity_version))
            ) {
                const latest = await fetchSyncJobById(db, claimedJob.id);
                return { outcome: 'SKIPPED_STALE', sync_job: formatSyncJob(latest) };
            }

            const result = await aiSyncClient.upsertFaq({
                faqId: faq.id,
                question: faq.question,
                answer: faq.answer,
                isActive: faq.is_active,
                version: Number(claimedJob.entity_version ?? faq.version),
            });

            return finalizeClaimedJob(claimedJob, result);
        }

        const result = await aiSyncClient.deleteFaq({
            faqId: claimedJob.entity_id,
        });

        return finalizeClaimedJob(claimedJob, result);
    }

    async function executeClaimedJob(initialClaimedJob, maxFollowUps = 5) {
        let currentClaimed = initialClaimedJob;
        let lastFinalized = null;

        for (let step = 0; step <= maxFollowUps; step += 1) {
            lastFinalized = await executeSingleClaimedJob(currentClaimed);
            if (lastFinalized.outcome !== 'SKIPPED_STALE') {
                return lastFinalized;
            }

            const released = await releaseActiveLeaseDeferral(currentClaimed);
            if (!released || step === maxFollowUps) {
                return lastFinalized;
            }

            const nextClaimed = await claimSpecificJob({
                entityType: released.entity_type,
                entityId: released.entity_id,
                expectedVersion:
                    released.entity_version !== null && released.entity_version !== undefined
                        ? Number(released.entity_version)
                        : undefined,
                expectedOperation: released.operation,
            });
            if (!nextClaimed) {
                return lastFinalized;
            }
            currentClaimed = nextClaimed;
        }

        return lastFinalized;
    }

    async function trySyncNow({
        entityType = 'FAQ',
        entityId,
        expectedVersion,
        expectedOperation,
    } = {}) {
        try {
            const claimed = await claimSpecificJob({
                entityType,
                entityId,
                expectedVersion,
                expectedOperation,
            });
            if (!claimed) {
                const existing = await fetchSyncJobByEntity(db, entityType, entityId);
                return formatSyncJob(existing);
            }
            const finalized = await executeClaimedJob(claimed);
            return finalized.sync_job;
        } catch {
            try {
                const existing = await fetchSyncJobByEntity(db, entityType, entityId);
                return formatSyncJob(existing);
            } catch {
                return null;
            }
        }
    }

    async function processDueJobs({ limit = 10 } = {}) {
        if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
            throw new AppError('Parameter limit wajib berupa angka bulat 1-50.', 400);
        }

        const attemptedIds = [];
        const jobs = [];
        let completed = 0;
        let pendingRetry = 0;
        let failed = 0;
        let skipped = 0;

        for (let i = 0; i < limit; i += 1) {
            const claimed = await claimNextDueJob(attemptedIds);
            if (!claimed) {
                break;
            }
            attemptedIds.push(claimed.id);

            const finalized = await executeClaimedJob(claimed);
            if (finalized.outcome === 'COMPLETED') completed += 1;
            else if (finalized.outcome === 'PENDING_RETRY') pendingRetry += 1;
            else if (finalized.outcome === 'FAILED') failed += 1;
            else skipped += 1;

            if (finalized.sync_job) {
                jobs.push(finalized.sync_job);
            }
        }

        return {
            processed: completed + pendingRetry + failed + skipped,
            completed,
            pending_retry: pendingRetry,
            failed,
            skipped,
            jobs,
        };
    }

    async function processDueJobsAsOwner({ actorId, actorSessionId, limit = 10 } = {}) {
        if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
            throw new AppError('Parameter limit wajib berupa angka bulat 1-50.', 400);
        }

        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });

            await client.query('COMMIT');
            inTransaction = false;
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgSyncJobError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }

        return processDueJobs({ limit });
    }

    async function listSyncJobs({
        page = DEFAULT_PAGE,
        limit = DEFAULT_LIMIT,
        entityType,
        entityId,
        operation,
        status,
        sortBy = 'updated_at',
        sortOrder = 'DESC',
    } = {}) {
        if (!Number.isInteger(page) || page < 1 || page > 10000) {
            throw new AppError('Parameter page wajib berupa angka bulat 1-10000.', 400);
        }
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
            throw new AppError(`Parameter limit wajib berupa angka bulat 1-${MAX_LIMIT}.`, 400);
        }
        if (entityType !== undefined && !SYNC_ENTITY_TYPES.includes(entityType)) {
            throw new AppError(
                `Parameter entity_type harus salah satu dari ${SYNC_ENTITY_TYPES.join(', ')}.`,
                400
            );
        }
        if (entityId !== undefined && !isValidUuid(entityId)) {
            throw new AppError('Parameter entity_id wajib berupa UUID yang valid.', 400);
        }
        if (operation !== undefined && !SYNC_OPERATIONS.includes(operation)) {
            throw new AppError(
                `Parameter operation harus salah satu dari ${SYNC_OPERATIONS.join(', ')}.`,
                400
            );
        }
        if (status !== undefined && !SYNC_JOB_STATUSES.includes(status)) {
            throw new AppError(
                `Parameter status harus salah satu dari ${SYNC_JOB_STATUSES.join(', ')}.`,
                400
            );
        }

        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: SYNC_JOB_SORT_MAP,
            defaultSortBy: 'updated_at',
            defaultSortOrder: 'DESC',
            tieBreakerSql: 'id DESC',
        });

        const conditions = [];
        const params = [];

        if (entityType !== undefined) {
            params.push(entityType);
            conditions.push(`entity_type = $${params.length}`);
        }
        if (entityId !== undefined) {
            params.push(normalizeUuid(entityId));
            conditions.push(`entity_id = $${params.length}`);
        }
        if (operation !== undefined) {
            params.push(operation);
            conditions.push(`operation = $${params.length}::public.sync_operation`);
        }
        if (status !== undefined) {
            params.push(status);
            conditions.push(`status = $${params.length}::public.sync_job_status`);
        }

        const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const { rows: [summaryRow] } = await db.query(
            `SELECT
                COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status = 'PENDING')::int AS pending,
                COUNT(*) FILTER (WHERE status = 'PROCESSING')::int AS processing,
                COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
                COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed
             FROM public.sync_jobs
             ${whereSql}`,
            params
        );

        const total = summaryRow ? Number(summaryRow.total) : 0;
        const offset = (page - 1) * limit;
        const dataParams = [...params, limit, offset];

        const { rows } = await db.query(
            `SELECT id, entity_type, entity_id, operation, entity_version,
                    status, attempt_count, next_retry_at, locked_until,
                    last_error, created_at, updated_at
             FROM public.sync_jobs
             ${whereSql}
             ORDER BY ${orderClause}
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            dataParams
        );

        return {
            sync_jobs: rows.map(formatSyncJob),
            summary: {
                total,
                pending: summaryRow ? Number(summaryRow.pending) : 0,
                processing: summaryRow ? Number(summaryRow.processing) : 0,
                completed: summaryRow ? Number(summaryRow.completed) : 0,
                failed: summaryRow ? Number(summaryRow.failed) : 0,
            },
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getSyncJobById(jobId) {
        if (!isValidUuid(jobId)) {
            throw new AppError('Format ID sync job harus berupa UUID yang valid.', 400);
        }

        const row = await fetchSyncJobById(db, jobId);
        if (!row) {
            throw new AppError('Sync job tidak ditemukan.', 404);
        }
        return formatSyncJob(row);
    }

    async function retrySyncJob({ actorId, actorSessionId, jobId }) {
        if (!isValidUuid(jobId)) {
            throw new AppError('Format ID sync job harus berupa UUID yang valid.', 400);
        }

        const normalizedJobId = normalizeUuid(jobId);
        let client = null;
        let inTransaction = false;
        let rollbackError;
        let resetJob = null;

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
                `SELECT id, entity_type, entity_id, operation, entity_version,
                        status, attempt_count, next_retry_at, locked_until,
                        last_error, created_at, updated_at,
                        (locked_until IS NOT NULL AND locked_until > statement_timestamp()) AS is_lease_active,
                        (status = 'PENDING' AND attempt_count = 0 AND next_retry_at IS NOT NULL AND next_retry_at > statement_timestamp()) AS is_deferred_by_lease
                 FROM public.sync_jobs
                 WHERE id = $1
                 FOR UPDATE`,
                [normalizedJobId]
            );
            const target = rows[0];

            if (!target) {
                throw new AppError('Sync job tidak ditemukan.', 404);
            }
            if (target.status === 'COMPLETED') {
                throw new AppError('Sync job yang sudah COMPLETED tidak perlu dijalankan ulang.', 409);
            }
            if ((target.status === 'PROCESSING' && target.is_lease_active) || target.is_deferred_by_lease) {
                throw new AppError(
                    'Sync job sedang diproses oleh worker lain. Tunggu beberapa saat dan coba lagi.',
                    409
                );
            }

            const { rows: [updated] } = await client.query(
                `UPDATE public.sync_jobs
                 SET status = 'PENDING',
                     attempt_count = 0,
                     next_retry_at = statement_timestamp(),
                     locked_until = NULL,
                     last_error = NULL,
                     updated_at = statement_timestamp()
                 WHERE id = $1
                 RETURNING id, entity_type, entity_id, operation, entity_version,
                           status, attempt_count, next_retry_at, locked_until,
                           last_error, created_at, updated_at`,
                [target.id]
            );
            resetJob = updated;

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'SYNC_JOB_RETRY_REQUESTED',
                entityType: 'SYNC_JOB',
                entityId: updated.id,
                beforeData: buildSyncJobAuditSnapshot(target),
                afterData: buildSyncJobAuditSnapshot(updated),
            });

            await client.query('COMMIT');
            inTransaction = false;
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
            }
            throw mapPgSyncJobError(error);
        } finally {
            if (client) {
                client.release(rollbackError);
            }
        }

        const synced = await trySyncNow({
            entityType: resetJob.entity_type,
            entityId: resetJob.entity_id,
            expectedVersion:
                resetJob.entity_version !== null && resetJob.entity_version !== undefined
                    ? Number(resetJob.entity_version)
                    : undefined,
            expectedOperation: resetJob.operation,
        });

        return synced || formatSyncJob(resetJob);
    }

    return {
        enqueueFaqSyncJobInTx,
        trySyncNow,
        processDueJobs,
        processDueJobsAsOwner,
        listSyncJobs,
        getSyncJobById,
        retrySyncJob,
        formatSyncJob,
    };
}

module.exports = {
    SYNC_ENTITY_TYPES,
    SYNC_OPERATIONS,
    SYNC_JOB_STATUSES,
    createSyncJobService,
    formatSyncJob,
};
