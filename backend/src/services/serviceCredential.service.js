const { randomBytes, createHash } = require('node:crypto');
const defaultDb = require('../config/db');
const { loadDsConfig } = require('../config/ds.config');
const AppError = require('../utils/appError');
const { verifyActorInTx } = require('../utils/actorTx.util');
const { normalizeInstantForSql } = require('../utils/wibDate.util');
const {
    normalizeUuid,
    isValidUuid,
    escapeLikePattern,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');
const {
    ALLOWED_SERVICE_SCOPES,
    SERVICE_CREDENTIAL_STATUSES,
    SERVICE_TOKEN_PREFIX,
    SERVICE_TOKEN_REGEX,
} = require('../validators/serviceCredential.validator');

const MAX_TOKEN_COLLISION_ATTEMPTS = 3;

const CREDENTIAL_SORT_COLUMNS = Object.freeze({
    created_at: 'sc.created_at',
    expires_at: 'sc.expires_at',
    last_used_at: 'sc.last_used_at',
    label: 'lower(sc.label)',
});

function defaultGenerateServiceToken() {
    return `${SERVICE_TOKEN_PREFIX}${randomBytes(32).toString('hex')}`;
}

function hashServiceToken(rawToken) {
    if (typeof rawToken !== 'string' || !SERVICE_TOKEN_REGEX.test(rawToken)) {
        throw new TypeError('Format token kredensial layanan tidak valid.');
    }
    return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function toPublicCredentialDto(row) {
    if (!row) return null;
    return {
        id: row.id,
        label: row.label,
        scope: row.scope,
        status: row.status,
        created_by: row.created_by,
        created_by_username: row.created_by_username ?? null,
        expires_at: row.expires_at,
        revoked_at: row.revoked_at ?? null,
        last_used_at: row.last_used_at ?? null,
        created_at: row.created_at,
    };
}

function toAuditSnapshot(row) {
    if (!row) return null;
    return {
        id: row.id,
        label: row.label,
        scope: row.scope,
        created_by: row.created_by,
        expires_at: row.expires_at,
        revoked_at: row.revoked_at ?? null,
        created_at: row.created_at,
    };
}

function isTokenHashUniqueViolation(err) {
    if (!err || err.code !== '23505') return false;
    const constraint = String(err.constraint || '').toLowerCase();
    const detail = String(err.detail || '').toLowerCase();
    return constraint.includes('token_hash') || detail.includes('token_hash');
}

function createServiceCredentialService({
    db = defaultDb,
    auditService,
    dsConfig = loadDsConfig(),
    generateServiceToken = defaultGenerateServiceToken,
} = {}) {
    if (!auditService || typeof auditService.recordAuditLog !== 'function') {
        throw new Error('auditService wajib disediakan untuk serviceCredentialService.');
    }

    async function runInTransaction(fn, { isolation = 'READ COMMITTED', readOnly = false } = {}) {
        const pool = db.pool || db;
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await pool.connect();
            const beginSql = readOnly
                ? `BEGIN TRANSACTION ISOLATION LEVEL ${isolation} READ ONLY`
                : `BEGIN TRANSACTION ISOLATION LEVEL ${isolation}`;
            await client.query(beginSql);
            inTransaction = true;

            const result = await fn(client);

            await client.query('COMMIT');
            inTransaction = false;
            return result;
        } catch (err) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((rbErr) => {
                    rollbackError = rbErr;
                });
                inTransaction = false;
            }
            throw err;
        } finally {
            if (client) {
                client.release(rollbackError);
                client = null;
            }
        }
    }

    async function createCredential({ actorId, actorSessionId, data = {} } = {}) {
        if (typeof data?.label !== 'string' || /[\u0000\r\n]/.test(data.label)) {
            throw new AppError('Label kredensial wajib diisi dan bebas karakter kontrol.', 400);
        }
        const label = data.label.trim();
        if (!label || label.length > 120) {
            throw new AppError('Label kredensial harus 1-120 karakter.', 400);
        }

        const scope = data.scope === undefined ? 'DS_READ' : data.scope;
        if (!ALLOWED_SERVICE_SCOPES.includes(scope)) {
            throw new AppError('Scope kredensial tidak diizinkan.', 400);
        }

        const hasExpiresInDays = data.expires_in_days !== undefined && data.expires_in_days !== null;
        const hasExpiresAt = data.expires_at !== undefined && data.expires_at !== null;
        if (hasExpiresInDays && hasExpiresAt) {
            throw new AppError(
                'Gunakan salah satu antara expires_in_days atau expires_at, bukan keduanya.',
                400
            );
        }

        let explicitExpiresAtIso = null;
        let ttlDays = dsConfig.credentialDefaultTtlDays;

        if (hasExpiresAt) {
            explicitExpiresAtIso = normalizeInstantForSql(
                data.expires_at,
                'Format expires_at tidak valid (sertakan zona waktu eksplisit Z atau ±HH:MM).'
            );
        } else if (hasExpiresInDays) {
            if (
                !Number.isInteger(data.expires_in_days) ||
                data.expires_in_days < 1 ||
                data.expires_in_days > dsConfig.credentialMaxTtlDays
            ) {
                throw new AppError(
                    `Parameter expires_in_days harus bilangan bulat 1-${dsConfig.credentialMaxTtlDays}.`,
                    400
                );
            }
            ttlDays = data.expires_in_days;
        }

        return runInTransaction(async (client) => {
            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });

            let dbNowIsoForExplicit = null;
            if (explicitExpiresAtIso) {
                const {
                    rows: [expiryCheck],
                } = await client.query(
                    `WITH now_ts AS MATERIALIZED (
                         SELECT clock_timestamp() AS db_now
                     )
                     SELECT to_char(now_ts.db_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS db_now_iso,
                            ($1::timestamptz > now_ts.db_now) AS is_future,
                            ($1::timestamptz <= now_ts.db_now + make_interval(days => $2::int)) AS within_max_ttl
                     FROM now_ts`,
                    [explicitExpiresAtIso, dsConfig.credentialMaxTtlDays]
                );

                if (!expiryCheck || !expiryCheck.is_future || !expiryCheck.within_max_ttl) {
                    throw new AppError(
                        `Tanggal kedaluwarsa harus di masa depan dan maksimal ${dsConfig.credentialMaxTtlDays} hari ke depan.`,
                        400
                    );
                }
                dbNowIsoForExplicit = expiryCheck.db_now_iso;
            }

            let created = null;
            let rawToken = null;

            for (let attempt = 1; attempt <= MAX_TOKEN_COLLISION_ATTEMPTS; attempt += 1) {
                const candidateToken = generateServiceToken();
                if (typeof candidateToken !== 'string' || !SERVICE_TOKEN_REGEX.test(candidateToken)) {
                    throw new Error('Generator token layanan menghasilkan format tidak valid.');
                }
                const tokenHash = hashServiceToken(candidateToken);

                await client.query('SAVEPOINT sp_service_cred_insert');
                try {
                    const insertRes = explicitExpiresAtIso
                        ? await client.query(
                              `INSERT INTO public.service_credentials (
                                   label,
                                   token_hash,
                                   scope,
                                   created_by,
                                   expires_at,
                                   created_at
                               )
                               VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz)
                               RETURNING id, label, scope, created_by, expires_at, revoked_at, last_used_at, created_at`,
                              [label, tokenHash, scope, actor.id, explicitExpiresAtIso, dbNowIsoForExplicit]
                          )
                        : await client.query(
                              `WITH now_ts AS MATERIALIZED (
                                   SELECT clock_timestamp() AS db_now
                               )
                               INSERT INTO public.service_credentials (
                                   label,
                                   token_hash,
                                   scope,
                                   created_by,
                                   expires_at,
                                   created_at
                               )
                               SELECT $1,
                                      $2,
                                      $3,
                                      $4,
                                      now_ts.db_now + make_interval(days => $5::int),
                                      now_ts.db_now
                               FROM now_ts
                               RETURNING id, label, scope, created_by, expires_at, revoked_at, last_used_at, created_at`,
                              [label, tokenHash, scope, actor.id, ttlDays]
                          );

                    created = insertRes.rows[0];
                    rawToken = candidateToken;
                    await client.query('RELEASE SAVEPOINT sp_service_cred_insert');
                    break;
                } catch (err) {
                    await client.query('ROLLBACK TO SAVEPOINT sp_service_cred_insert');
                    if (isTokenHashUniqueViolation(err)) {
                        if (attempt === MAX_TOKEN_COLLISION_ATTEMPTS) {
                            throw new AppError(
                                'Gagal membuat token kredensial unik. Silakan coba lagi.',
                                500
                            );
                        }
                        continue;
                    }
                    throw err;
                }
            }

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'SERVICE_CREDENTIAL_CREATED',
                entityType: 'SERVICE_CREDENTIAL',
                entityId: created.id,
                beforeData: null,
                afterData: toAuditSnapshot(created),
                reason: null,
            });

            return {
                service_credential: toPublicCredentialDto({
                    ...created,
                    created_by_username: actor.username,
                    status: 'ACTIVE',
                }),
                token: rawToken,
            };
        });
    }

    async function listCredentials({
        page = 1,
        limit = 20,
        status,
        scope,
        search,
        sortBy = 'created_at',
        sortOrder = 'DESC',
    } = {}) {
        if (status !== undefined && !SERVICE_CREDENTIAL_STATUSES.includes(status)) {
            throw new AppError('Parameter status tidak valid.', 400);
        }
        if (scope !== undefined && !ALLOWED_SERVICE_SCOPES.includes(scope)) {
            throw new AppError('Parameter scope tidak valid.', 400);
        }

        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: CREDENTIAL_SORT_COLUMNS,
            defaultSortBy: 'created_at',
            defaultSortOrder: 'DESC',
            tieBreakerSql: 'sc.id DESC',
        });

        const conditions = [];
        const params = [];

        if (scope) {
            params.push(scope);
            conditions.push(`sc.scope = $${params.length}`);
        }
        if (status === 'REVOKED') {
            conditions.push('sc.revoked_at IS NOT NULL');
        } else if (status === 'EXPIRED') {
            conditions.push('sc.revoked_at IS NULL AND sc.expires_at <= now_ts.db_now');
        } else if (status === 'ACTIVE') {
            conditions.push('sc.revoked_at IS NULL AND sc.expires_at > now_ts.db_now');
        }
        if (typeof search === 'string' && search.trim()) {
            params.push(`%${escapeLikePattern(search.trim())}%`);
            conditions.push(`sc.label ILIKE $${params.length} ESCAPE '\\'`);
        }

        const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const offset = (page - 1) * limit;

        return runInTransaction(
            async (client) => {
                const {
                    rows: [countRow],
                } = await client.query(
                    `WITH now_ts AS MATERIALIZED (
                         SELECT transaction_timestamp() AS db_now
                     )
                     SELECT COUNT(*)::int AS total
                     FROM public.service_credentials sc
                     CROSS JOIN now_ts
                     ${whereSql}`,
                    params
                );

                const total = countRow?.total || 0;
                const pagedParams = [...params, limit, offset];

                const { rows } = await client.query(
                    `WITH now_ts AS MATERIALIZED (
                         SELECT transaction_timestamp() AS db_now
                     )
                     SELECT sc.id,
                            sc.label,
                            sc.scope,
                            sc.created_by,
                            u.username AS created_by_username,
                            sc.expires_at,
                            sc.revoked_at,
                            sc.last_used_at,
                            sc.created_at,
                            CASE
                                WHEN sc.revoked_at IS NOT NULL THEN 'REVOKED'
                                WHEN sc.expires_at <= now_ts.db_now THEN 'EXPIRED'
                                ELSE 'ACTIVE'
                            END AS status
                     FROM public.service_credentials sc
                     JOIN public.users u ON u.id = sc.created_by
                     CROSS JOIN now_ts
                     ${whereSql}
                     ORDER BY ${orderClause}
                     LIMIT $${pagedParams.length - 1}
                     OFFSET $${pagedParams.length}`,
                    pagedParams
                );

                return {
                    items: rows.map(toPublicCredentialDto),
                    pagination: buildPaginationMeta({ page, limit, total }),
                };
            },
            { isolation: 'REPEATABLE READ', readOnly: true }
        );
    }

    async function getCredentialById(credentialId) {
        if (!isValidUuid(credentialId)) {
            throw new AppError('ID kredensial layanan tidak valid.', 400);
        }
        const normalizedId = normalizeUuid(credentialId);

        const { rows } = await db.query(
            `WITH now_ts AS MATERIALIZED (
                 SELECT clock_timestamp() AS db_now
             )
             SELECT sc.id,
                    sc.label,
                    sc.scope,
                    sc.created_by,
                    u.username AS created_by_username,
                    sc.expires_at,
                    sc.revoked_at,
                    sc.last_used_at,
                    sc.created_at,
                    CASE
                        WHEN sc.revoked_at IS NOT NULL THEN 'REVOKED'
                        WHEN sc.expires_at <= now_ts.db_now THEN 'EXPIRED'
                        ELSE 'ACTIVE'
                    END AS status
             FROM public.service_credentials sc
             JOIN public.users u ON u.id = sc.created_by
             CROSS JOIN now_ts
             WHERE sc.id = $1`,
            [normalizedId]
        );

        if (!rows[0]) {
            throw new AppError('Kredensial layanan tidak ditemukan.', 404);
        }

        return toPublicCredentialDto(rows[0]);
    }

    async function revokeCredential({ actorId, actorSessionId, credentialId, reason = null } = {}) {
        if (!isValidUuid(credentialId)) {
            throw new AppError('ID kredensial layanan tidak valid.', 400);
        }
        const normalizedId = normalizeUuid(credentialId);

        let cleanReason = null;
        if (reason !== undefined && reason !== null) {
            if (typeof reason !== 'string' || reason.includes('\u0000')) {
                throw new AppError('Alasan pencabutan tidak valid.', 400);
            }
            const trimmed = reason.trim();
            if (!trimmed || trimmed.length > 500) {
                throw new AppError('Alasan pencabutan harus 1-500 karakter.', 400);
            }
            cleanReason = trimmed;
        }

        return runInTransaction(async (client) => {
            const actor = await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });

            const { rows } = await client.query(
                `SELECT sc.id,
                        sc.label,
                        sc.scope,
                        sc.created_by,
                        u.username AS created_by_username,
                        sc.expires_at,
                        sc.revoked_at,
                        sc.last_used_at,
                        sc.created_at
                 FROM public.service_credentials sc
                 JOIN public.users u ON u.id = sc.created_by
                 WHERE sc.id = $1
                 FOR UPDATE OF sc`,
                [normalizedId]
            );

            const existing = rows[0];
            if (!existing) {
                throw new AppError('Kredensial layanan tidak ditemukan.', 404);
            }

            if (existing.revoked_at !== null) {
                throw new AppError('Kredensial layanan sudah dicabut sebelumnya.', 409);
            }

            const {
                rows: [updated],
            } = await client.query(
                `UPDATE public.service_credentials
                 SET revoked_at = clock_timestamp()
                 WHERE id = $1
                 RETURNING id, label, scope, created_by, expires_at, revoked_at, last_used_at, created_at`,
                [normalizedId]
            );

            await auditService.recordAuditLog(client, {
                actorId: actor.id,
                action: 'SERVICE_CREDENTIAL_REVOKED',
                entityType: 'SERVICE_CREDENTIAL',
                entityId: updated.id,
                beforeData: toAuditSnapshot(existing),
                afterData: toAuditSnapshot(updated),
                reason: cleanReason,
            });

            return toPublicCredentialDto({
                ...updated,
                created_by_username: existing.created_by_username,
                status: 'REVOKED',
            });
        });
    }

    async function authenticateServiceToken(rawToken, { requiredScope = 'DS_READ' } = {}) {
        if (!ALLOWED_SERVICE_SCOPES.includes(requiredScope)) {
            throw new Error(`Scope kredensial layanan tidak valid: "${requiredScope}".`);
        }
        if (typeof rawToken !== 'string' || !SERVICE_TOKEN_REGEX.test(rawToken)) {
            throw new AppError('Kredensial layanan tidak valid, dicabut, atau telah kedaluwarsa.', 401);
        }

        const tokenHash = hashServiceToken(rawToken);

        const { rows } = await db.query(
            `SELECT
                 sc.id,
                 sc.label,
                 sc.scope,
                 sc.expires_at,
                 sc.last_used_at,
                 now_ts.db_now AS db_now,
                 (sc.last_used_at IS NULL OR sc.last_used_at < now_ts.db_now - interval '5 minutes') AS should_touch
             FROM public.service_credentials sc
             CROSS JOIN (SELECT clock_timestamp() AS db_now) now_ts
             WHERE sc.token_hash = $1
               AND sc.scope = $2
               AND sc.revoked_at IS NULL
               AND sc.expires_at > now_ts.db_now
             FOR KEY SHARE OF sc`,
            [tokenHash, requiredScope]
        );

        const authenticated = rows[0];
        if (!authenticated) {
            throw new AppError('Kredensial layanan tidak valid, dicabut, atau telah kedaluwarsa.', 401);
        }

        let effectiveLastUsedAt = authenticated.last_used_at;
        if (authenticated.should_touch === true) {
            const { rows: updatedRows } = await db.query(
                `UPDATE public.service_credentials
                 SET last_used_at = $2::timestamptz
                 WHERE id = $1
                   AND revoked_at IS NULL
                   AND (last_used_at IS NULL OR last_used_at < $2::timestamptz - interval '5 minutes')
                 RETURNING last_used_at`,
                [authenticated.id, authenticated.db_now]
            );
            if (updatedRows[0]?.last_used_at) {
                effectiveLastUsedAt = updatedRows[0].last_used_at;
            }
        }

        return {
            credentialId: authenticated.id,
            label: authenticated.label,
            scope: authenticated.scope,
            expiresAt: authenticated.expires_at,
            lastUsedAt: effectiveLastUsedAt,
        };
    }

    return {
        createCredential,
        listCredentials,
        getCredentialById,
        revokeCredential,
        authenticateServiceToken,
    };
}

module.exports = {
    MAX_TOKEN_COLLISION_ATTEMPTS,
    CREDENTIAL_SORT_COLUMNS,
    defaultGenerateServiceToken,
    hashServiceToken,
    toPublicCredentialDto,
    toAuditSnapshot,
    createServiceCredentialService,
};
