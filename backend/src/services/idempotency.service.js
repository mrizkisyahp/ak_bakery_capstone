const { createHash } = require('node:crypto');
const defaultDb = require('../config/db');
const AppError = require('../utils/appError');
const { parseIdempotencyKey } = require('../middlewares/idempotency.middleware');
const { isValidUuid, normalizeUuid } = require('../utils/query.util');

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
    onCleanupError = (cleanupErr, meta) => {
        console.error('[IDEMPOTENCY_CLEANUP_ERROR]', meta?.action, cleanupErr?.message || cleanupErr);
    },
} = {}) {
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
                `SELECT id, actor_scope, action, key, request_hash, resource_id, response_status, resource_version, state
         FROM public.idempotency_records
         WHERE actor_scope = $1
           AND action = $2
           AND key = $3`,
                [normalizedScope, normalizedAction, normalizedKey]
            );

            const existing = existingRows[0];
            if (!existing) {
                throw new AppError('Konflik status idempotency. Silakan coba lagi.', 409);
            }

            if (existing.request_hash !== requestHash) {
                throw new AppError('Idempotency-Key sudah digunakan dengan payload berbeda.', 409);
            }

            if (existing.state === 'PENDING') {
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

    return {
        executeIdempotent,
    };
}

module.exports = {
    createIdempotencyService,
    canonicalizeJson,
    hashRequestPayload,
};
