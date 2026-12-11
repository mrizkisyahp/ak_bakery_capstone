const { createHash } = require('node:crypto');
const defaultDb = require('../config/db');
const AppError = require('../utils/appError');
const { parseIdempotencyKey } = require('../middlewares/idempotency.middleware');
const { isValidUuid, normalizeUuid } = require('../utils/query.util');
const { defaultLogger, extractSafeErrorCode } = require('../utils/logger.util');

const DEFAULT_STALE_PENDING_MS = 120000;
const DEFAULT_RETENTION_DAYS = 30;
const DEFAULT_PRUNE_LIMIT = 1000;
const MAX_PRUNE_LIMIT = 10000;
const MAX_RETENTION_DAYS = 3650;

function canonicalizeJson(value, seen = new WeakSet()) {
    if (value === null || value === undefined) {
        return null;
    }

    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }

    if (typeof value === 'boolean' || typeof value === 'string') {
        return value;
    }

    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : null;
    }

    if (typeof value === 'bigint') {
        return value.toString();
    }

    if (typeof value !== 'object') {
        return null;
    }

    if (seen.has(value)) {
        throw new AppError('Struktur payload tidak valid untuk idempotency.', 400);
    }
    seen.add(value);

    try {
        if (Array.isArray(value)) {
            return value.map((item) => {
                if (item === undefined || typeof item === 'function' || typeof item === 'symbol') {
                    return null;
                }
                return canonicalizeJson(item, seen);
            });
        }

        const sorted = {};
        for (const key of Object.keys(value).sort()) {
            const entry = value[key];
            if (entry === undefined || typeof entry === 'function' || typeof entry === 'symbol') {
                continue;
            }
            Object.defineProperty(sorted, key, {
                value: canonicalizeJson(entry, seen),
                enumerable: true,
                writable: true,
                configurable: true,
            });
        }
        return sorted;
    } finally {
        seen.delete(value);
    }
}

function hashRequestPayload(payload) {
    const canonical = canonicalizeJson(payload === undefined ? null : payload);
    return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

function createIdempotencyService({
    db = defaultDb,
    stalePendingMs = DEFAULT_STALE_PENDING_MS,
    retentionDays = DEFAULT_RETENTION_DAYS,
    onCleanupError = (cleanupErr, meta) => {
        const safeCode = extractSafeErrorCode(cleanupErr);
        defaultLogger.error('idempotency.cleanup_error', {
            action: meta?.action || null,
            phase: meta?.phase || null,
            error_name: cleanupErr?.name || 'Error',
            ...(safeCode ? { error_code: safeCode } : {}),
        });
    },
} = {}) {
    const normalizedStalePendingMs =
        Number.isInteger(stalePendingMs) && stalePendingMs > 0
            ? stalePendingMs
            : DEFAULT_STALE_PENDING_MS;
    const defaultRetentionDays =
        Number.isInteger(retentionDays) && retentionDays >= 1 && retentionDays <= MAX_RETENTION_DAYS
            ? retentionDays
            : DEFAULT_RETENTION_DAYS;
    async function executeIdempotent({
        actorScope,
        action,
        key,
        payload = null,
        authorize,
        execute,
        loadReplayResponse,
    } = {}) {
        if (typeof actorScope !== 'string' || actorScope.trim().length === 0) {
            throw new AppError('Actor scope idempotency wajib diisi.', 400);
        }

        if (typeof action !== 'string' || action.trim().length === 0) {
            throw new AppError('Action idempotency wajib diisi.', 400);
        }

        if (typeof execute !== 'function' || typeof loadReplayResponse !== 'function') {
            throw new Error('execute dan loadReplayResponse wajib berupa fungsi.');
        }

        const normalizedScope = actorScope.trim();
        const normalizedAction = action.trim();
        const normalizedKey = parseIdempotencyKey(key);
        const requestHash = hashRequestPayload(payload);

        if (typeof authorize === 'function') {
            await authorize();
        }

        const { rows: claimRows } = await db.query(
            `INSERT INTO public.idempotency_records (
         actor_scope,
         action,
         key,
         request_hash,
         state
       )
       VALUES ($1, $2, $3, $4, 'PENDING')
       ON CONFLICT (actor_scope, action, key) DO NOTHING
       RETURNING id, actor_scope, action, key, request_hash, state`,
            [normalizedScope, normalizedAction, normalizedKey, requestHash]
        );

        const claim = claimRows[0];

        if (!claim) {
            const { rows: existingRows } = await db.query(
                `SELECT id, actor_scope, action, key, request_hash, resource_id, response_status, resource_version, state,
           (state = 'PENDING' AND created_at < statement_timestamp() - ($4::bigint * interval '1 millisecond')) AS is_stale
         FROM public.idempotency_records
         WHERE actor_scope = $1
           AND action = $2
           AND key = $3`,
                [normalizedScope, normalizedAction, normalizedKey, normalizedStalePendingMs]
            );

            const existing = existingRows[0];
            if (!existing) {
                throw new AppError('Konflik status idempotency. Silakan coba lagi.', 409);
            }

            if (existing.request_hash !== requestHash) {
                throw new AppError('Idempotency-Key sudah digunakan dengan payload berbeda.', 409, 'IDEMPOTENCY_CONFLICT');
            }

            if (existing.state === 'PENDING') {
                if (existing.is_stale === true) {
                    let recoverClient = null;
                    let recoverInTx = false;
                    let recoverRollbackError;
                    try {
                        recoverClient = await db.pool.connect();
                        await recoverClient.query('BEGIN ISOLATION LEVEL READ COMMITTED');
                        recoverInTx = true;

                        const { rows: lockedRows } = await recoverClient.query(
                            `SELECT id, request_hash, resource_id, response_status, resource_version, state,
                               (state = 'PENDING' AND created_at < statement_timestamp() - ($2::bigint * interval '1 millisecond')) AS is_stale
                             FROM public.idempotency_records
                             WHERE id = $1
                             FOR UPDATE`,
                            [existing.id, normalizedStalePendingMs]
                        );
                        const locked = lockedRows[0];

                        if (!locked) {
                            await recoverClient.query('COMMIT');
                            recoverInTx = false;
                            throw new AppError('Konflik status idempotency. Silakan coba lagi.', 409);
                        }

                        if (locked.request_hash !== requestHash) {
                            await recoverClient.query('COMMIT');
                            recoverInTx = false;
                            throw new AppError('Idempotency-Key sudah digunakan dengan payload berbeda.', 409, 'IDEMPOTENCY_CONFLICT');
                        }

                        if (locked.state === 'PENDING' && locked.is_stale === true) {
                            await recoverClient.query(
                                `UPDATE public.idempotency_records
                                 SET state = 'FAILED',
                                     response_status = 500,
                                     completed_at = now()
                                 WHERE id = $1
                                   AND state = 'PENDING'`,
                                [locked.id]
                            );
                            await recoverClient.query('COMMIT');
                            recoverInTx = false;
                            throw new AppError(
                                'Permintaan sebelumnya dengan Idempotency-Key ini terhenti dan ditandai gagal. Gunakan Idempotency-Key baru.',
                                409
                            );
                        }

                        await recoverClient.query('COMMIT');
                        recoverInTx = false;

                        if (locked.state === 'PENDING') {
                            throw new AppError('Permintaan dengan Idempotency-Key ini sedang diproses.', 409);
                        }
                        if (locked.state === 'FAILED') {
                            throw new AppError(
                                'Permintaan sebelumnya dengan Idempotency-Key ini gagal diproses. Gunakan Idempotency-Key baru.',
                                409
                            );
                        }

                        if (typeof authorize === 'function') {
                            await authorize();
                        }

                        const lockedVersion =
                            locked.resource_version !== null && locked.resource_version !== undefined
                                ? Number(locked.resource_version)
                                : null;
                        const replayData = await loadReplayResponse({
                            resourceId: locked.resource_id,
                            responseStatus: locked.response_status,
                            resourceVersion: lockedVersion,
                        });

                        return {
                            replayed: true,
                            statusCode: locked.response_status,
                            resourceId: locked.resource_id,
                            resourceVersion: lockedVersion,
                            data: replayData,
                        };
                    } catch (recoverErr) {
                        if (recoverInTx && recoverClient) {
                            await recoverClient.query('ROLLBACK').catch((failure) => {
                                recoverRollbackError = failure;
                            });
                            recoverInTx = false;
                        }
                        throw recoverErr;
                    } finally {
                        if (recoverClient) {
                            recoverClient.release(recoverRollbackError);
                            recoverClient = null;
                        }
                    }
                }

                throw new AppError('Permintaan dengan Idempotency-Key ini sedang diproses.', 409);
            }

            if (existing.state === 'FAILED') {
                throw new AppError(
                    'Permintaan sebelumnya dengan Idempotency-Key ini gagal diproses. Gunakan Idempotency-Key baru.',
                    409
                );
            }

            if (typeof authorize === 'function') {
                await authorize();
            }

            const existingVersion =
                existing.resource_version !== null && existing.resource_version !== undefined
                    ? Number(existing.resource_version)
                    : null;

            const data = await loadReplayResponse({
                resourceId: existing.resource_id,
                responseStatus: existing.response_status,
                resourceVersion: existingVersion,
            });

            return {
                replayed: true,
                statusCode: existing.response_status,
                resourceId: existing.resource_id,
                resourceVersion: existingVersion,
                data,
            };
        }

        let client = null;
        let inTransaction = false;
        let rollbackError;
        let executeStarted = false;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const { rows: lockedClaimRows } = await client.query(
                `SELECT id, state
         FROM public.idempotency_records
         WHERE id = $1
           AND state = 'PENDING'
         FOR UPDATE`,
                [claim.id]
            );

            if (!lockedClaimRows[0]) {
                await client.query('ROLLBACK');
                inTransaction = false;
                throw new AppError('Status idempotency berubah saat transaksi dimulai.', 409);
            }

            if (typeof authorize === 'function') {
                await authorize(client);
            }

            executeStarted = true;
            const result = await execute(client);
            const statusCode = result?.statusCode ?? 200;
            const rawResourceId = result?.resourceId ?? null;
            const rawResourceVersion = result?.resourceVersion ?? null;

            if (!Number.isInteger(statusCode) || statusCode < 100 || statusCode > 599) {
                throw new Error('Status kode hasil executeIdempotent tidak valid.');
            }

            let normalizedResourceId = null;
            if (rawResourceId !== null && rawResourceId !== undefined) {
                if (!isValidUuid(rawResourceId)) {
                    throw new Error('resourceId hasil executeIdempotent harus berupa UUID yang valid.');
                }
                normalizedResourceId = normalizeUuid(rawResourceId);
            }

            let normalizedResourceVersion = null;
            if (rawResourceVersion !== null && rawResourceVersion !== undefined) {
                const parsedVersion = Number(rawResourceVersion);
                if (!Number.isInteger(parsedVersion) || parsedVersion < 1) {
                    throw new Error('resourceVersion hasil executeIdempotent harus berupa bilangan bulat >= 1.');
                }
                normalizedResourceVersion = parsedVersion;
            }

            await client.query(
                `UPDATE public.idempotency_records
         SET state = 'SUCCEEDED',
             resource_id = $1,
             response_status = $2,
             resource_version = $3,
             completed_at = now()
         WHERE id = $4
           AND state = 'PENDING'`,
                [normalizedResourceId, statusCode, normalizedResourceVersion, claim.id]
            );

            await client.query('COMMIT');
            inTransaction = false;

            return {
                replayed: false,
                statusCode,
                resourceId: normalizedResourceId,
                resourceVersion: normalizedResourceVersion,
                data: result?.data ?? null,
            };
        } catch (error) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((failure) => {
                    rollbackError = failure;
                });
                inTransaction = false;
            }

            if (client) {
                client.release(rollbackError);
                client = null;
            }

            if (!executeStarted || error?.statusCode === 401 || error?.statusCode === 403) {
                try {
                    await db.query(
                        `DELETE FROM public.idempotency_records
             WHERE id = $1
               AND state = 'PENDING'`,
                        [claim.id]
                    );
                } catch (cleanupErr) {
                    onCleanupError(cleanupErr, { action: normalizedAction, phase: 'delete_pending' });
                }
            } else {
                const failStatus =
                    Number.isInteger(error?.statusCode) && error.statusCode >= 100 && error.statusCode <= 599
                        ? error.statusCode
                        : 500;
                try {
                    await db.query(
                        `UPDATE public.idempotency_records
             SET state = 'FAILED',
                 response_status = $1,
                 completed_at = now()
             WHERE id = $2
               AND state = 'PENDING'`,
                        [failStatus, claim.id]
                    );
                } catch (cleanupErr) {
                    onCleanupError(cleanupErr, { action: normalizedAction, phase: 'mark_failed' });
                }
            }

            throw error;
        } finally {
            if (client) {
                client.release(rollbackError);
                client = null;
            }
        }
    }

    async function pruneExpiredRecords({
        retentionDays: rawRetentionDays = defaultRetentionDays,
        limit: rawLimit = DEFAULT_PRUNE_LIMIT,
    } = {}) {
        const days = rawRetentionDays === undefined ? defaultRetentionDays : Number(rawRetentionDays);
        if (!Number.isInteger(days) || days < 1 || days > MAX_RETENTION_DAYS) {
            throw new AppError(`retention_days wajib bilangan bulat antara 1 dan ${MAX_RETENTION_DAYS}.`, 400);
        }

        const batchLimit = rawLimit === undefined ? DEFAULT_PRUNE_LIMIT : Number(rawLimit);
        if (!Number.isInteger(batchLimit) || batchLimit < 1 || batchLimit > MAX_PRUNE_LIMIT) {
            throw new AppError(`limit wajib bilangan bulat antara 1 dan ${MAX_PRUNE_LIMIT}.`, 400);
        }

        const result = await db.query(
            `WITH victims AS (
         SELECT id
         FROM public.idempotency_records
         WHERE state IN ('SUCCEEDED', 'FAILED')
           AND completed_at < statement_timestamp() - ($1::int * interval '1 day')
         ORDER BY completed_at ASC
         LIMIT $2
       )
       DELETE FROM public.idempotency_records ir
       USING victims v
       WHERE ir.id = v.id`,
            [days, batchLimit]
        );

        return {
            deleted_count: result?.rowCount || 0,
            retention_days: days,
            limit: batchLimit,
        };
    }

    return {
        executeIdempotent,
        pruneExpiredRecords,
    };
}

module.exports = {
    createIdempotencyService,
    canonicalizeJson,
    hashRequestPayload,
};
