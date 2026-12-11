const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { startTestServer, pool, createTestPool } = require('../helpers/testServer');

const app = require('../../src/app');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');
const { requireIdempotencyKey } = require('../../src/middlewares/idempotency.middleware');
const AppError = require('../../src/utils/appError');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_audit_idem_${Date.now()}`;

function createDeferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

function waitWithTimeout(promise, timeoutMs, label) {
    let timer;
    const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
            reject(new Error(`Timeout (${timeoutMs}ms) menunggu ${label}`));
        }, timeoutMs);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => {
        clearTimeout(timer);
    });
}

async function closeServer(server) {
    if (!server) return;
    const closePromise = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections?.();
    await waitWithTimeout(closePromise, 5000, 'penutupan HTTP server');
}

function raceSignal(abortController, timeoutMs = 5000) {
    return AbortSignal.any([abortController.signal, AbortSignal.timeout(timeoutMs)]);
}

function createRacePool(applicationName) {
    return createTestPool({ applicationName });
}

async function confirmTerminateRaceBackends(applicationName) {
    const { rows } = await waitWithTimeout(
        pool.query(
            `SELECT pid, pg_terminate_backend(pid, 3000) AS terminated
       FROM pg_stat_activity
       WHERE application_name = $1
         AND pid <> pg_backend_pid()`,
            [applicationName]
        ),
        5000,
        'pg_terminate_backend race'
    );

    const unconfirmed = rows.filter((row) => row.terminated !== true).map((row) => row.pid);
    if (unconfirmed.length > 0) {
        throw new Error(`Terminasi backend PostgreSQL belum terkonfirmasi untuk PID: ${unconfirmed.join(', ')}`);
    }

    const { rows: [remainingRow] } = await waitWithTimeout(
        pool.query(
            `SELECT count(*)::int AS remaining
       FROM pg_stat_activity
       WHERE application_name = $1
         AND pid <> pg_backend_pid()`,
            [applicationName]
        ),
        2000,
        'verifikasi sisa backend race'
    );

    if (remainingRow.remaining > 0) {
        throw new Error(`Masih ada ${remainingRow.remaining} backend race (${applicationName}) aktif di PostgreSQL`);
    }
}

async function teardownRaceTest({
    requests,
    abortController,
    racePool,
    raceAppName,
    raceServer,
    userIds = [],
    actorScopes = [],
    unconfirmedRaceUsers,
    unconfirmedRaceScopes,
}) {
    const activeRequests = requests.filter(Boolean);
    if (activeRequests.length > 0) {
        try {
            await waitWithTimeout(
                Promise.allSettled(activeRequests),
                3000,
                'pembersihan request in-flight'
            );
        } catch {
            abortController.abort();
        }
    }

    let closeErr = null;
    try {
        await closeServer(raceServer);
    } catch (err) {
        closeErr = err;
    }

    let dbConfirmed = !racePool;
    let dbTeardownErr = null;

    if (racePool) {
        const endPromise = racePool.end();
        endPromise.catch(() => {});
        try {
            await waitWithTimeout(endPromise, 3000, 'racePool.end()');
            dbConfirmed = true;
        } catch {
            abortController.abort();
            try {
                await confirmTerminateRaceBackends(raceAppName);
                await waitWithTimeout(endPromise, 3000, 'racePool.end() setelah terminasi');
                if (activeRequests.length > 0) {
                    await waitWithTimeout(
                        Promise.allSettled(activeRequests),
                        2000,
                        'drain request setelah terminasi'
                    ).catch(() => {});
                }
                dbConfirmed = true;
            } catch (err) {
                dbTeardownErr = err;
            }
        }
    }

    if (unconfirmedRaceUsers && userIds.length > 0) {
        for (const uid of userIds) {
            if (dbConfirmed) {
                unconfirmedRaceUsers.delete(uid);
            } else {
                unconfirmedRaceUsers.set(
                    uid,
                    dbTeardownErr || new Error(`Teardown race (${raceAppName}) tidak terkonfirmasi`)
                );
            }
        }
    }

    if (unconfirmedRaceScopes && actorScopes.length > 0) {
        for (const scope of actorScopes) {
            if (dbConfirmed) {
                unconfirmedRaceScopes.delete(scope);
            } else {
                unconfirmedRaceScopes.set(
                    scope,
                    dbTeardownErr || new Error(`Teardown race (${raceAppName}) tidak terkonfirmasi`)
                );
            }
        }
    }

    if (dbTeardownErr) {
        throw dbTeardownErr;
    }
    if (closeErr) {
        throw closeErr;
    }
}

describe('Integration: Slice 5 (audit_logs, idempotency_records, WIB filter & backfill)', () => {
    let ctx;
    const createdUserIds = [];
    const createdUsernames = new Set();
    const createdActorScopes = new Set();
    const unconfirmedRaceUsers = new Map();
    const unconfirmedRaceScopes = new Map();

    async function createTestUser({
        suffix,
        password = 'PasswordAwal123!',
        role = 'SPG',
        isActive = true,
        mustChangePassword = false,
    }) {
        const finalUsername = `${TEST_PREFIX}_${suffix}`;
        const finalEmail = `${TEST_PREFIX}_${suffix}@example.test`.toLowerCase();
        const hashed = await hashPassword(password);

        const { rows: [user] } = await pool.query(
            `INSERT INTO public.users (
         full_name, username, email, password, phone_number, address, role, is_active, must_change_password
       )
       VALUES ($1, $2, $3, $4, '08123456789', 'Jl. Audit No. 5', $5, $6, $7)
       RETURNING id, full_name, username, email, role, is_active, must_change_password, version`,
            [`User ${suffix}`, finalUsername, finalEmail, hashed, role, isActive, mustChangePassword]
        );

        createdUserIds.push(user.id);
        createdActorScopes.add(`user:${user.id}`);
        return { ...user, plainPassword: password };
    }

    async function insertActiveSession(userId, rawToken = generateToken()) {
        const tokenHash = hashToken(rawToken);
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        const { rows: [session] } = await pool.query(
            `INSERT INTO public.user_sessions (user_id, token, expires_at)
       VALUES ($1, $2, $3)
       RETURNING id`,
            [userId, tokenHash, expiresAt]
        );
        return {
            sessionId: session.id,
            rawToken,
            cookieHeader: `${process.env.SESSION_COOKIE_NAME}=${rawToken}`,
        };
    }

    async function cleanupConfirmedFixtures() {
        const cleanupIds = createdUserIds.filter((id) => !unconfirmedRaceUsers.has(id));
        const cleanupUsernames = [...createdUsernames];

        const allIds = new Set(cleanupIds);
        if (cleanupUsernames.length > 0) {
            const { rows } = await pool.query(
                'SELECT id FROM public.users WHERE lower(username) = ANY($1::text[])',
                [cleanupUsernames]
            );
            for (const row of rows) {
                if (!unconfirmedRaceUsers.has(row.id)) {
                    allIds.add(row.id);
                    createdActorScopes.add(`user:${row.id}`);
                }
            }
        }

        const cleanupScopes = [...createdActorScopes].filter(
            (scope) => !unconfirmedRaceScopes.has(scope)
        );
        if (cleanupScopes.length > 0) {
            await pool.query(
                'DELETE FROM public.idempotency_records WHERE actor_scope = ANY($1::text[])',
                [cleanupScopes]
            );
        }

        const idsToDelete = [...allIds];
        if (idsToDelete.length > 0) {
            await pool.query(
                `DELETE FROM public.audit_logs
         WHERE actor_id = ANY($1::uuid[])
            OR (entity_type = 'USER' AND entity_id = ANY($1::uuid[]))`,
                [idsToDelete]
            );
            await pool.query('DELETE FROM public.account_tokens WHERE user_id = ANY($1::uuid[])', [idsToDelete]);
            await pool.query('DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])', [idsToDelete]);
            await pool.query('DELETE FROM public.users WHERE id = ANY($1::uuid[])', [idsToDelete]);
        }

        const remainingIds = createdUserIds.filter((id) => !allIds.has(id));
        createdUserIds.length = 0;
        createdUserIds.push(...remainingIds);

        for (const uname of cleanupUsernames) {
            createdUsernames.delete(uname);
        }

        for (const scope of cleanupScopes) {
            createdActorScopes.delete(scope);
        }
    }

    before(async () => {
        ctx = await startTestServer(app);
    });

    beforeEach(() => {
        app.locals.loginRateLimiter.reset();
        app.locals.changePasswordRateLimiter.reset();
    });

    afterEach(async () => {
        await cleanupConfirmedFixtures();
    });

    after(async () => {
        let unconfirmedError = null;
        try {
            await cleanupConfirmedFixtures();
            if (unconfirmedRaceUsers.size > 0 || unconfirmedRaceScopes.size > 0) {
                const details = [
                    ...[...unconfirmedRaceUsers.entries()].map(([id, err]) => `${id}: ${err.message}`),
                    ...[...unconfirmedRaceScopes.entries()].map(([s, err]) => `${s}: ${err.message}`),
                ].join('; ');
                unconfirmedError = new Error(
                    `Cleanup fixture ditahan karena teardown DB race belum terkonfirmasi (${details})`
                );
            }
        } finally {
            try {
                if (ctx) await ctx.close();
            } finally {
                await pool.end();
            }
        }

        if (unconfirmedError) {
            throw unconfirmedError;
        }
    });

    it('GET /api/v1/audit-logs menegakkan no-store, 401/403 RBAC, must_change_password, dan validasi query', async () => {
        const unauth = await fetch(`${ctx.baseUrl}/api/v1/audit-logs?bad_param=1`, {
            headers: { Origin: ORIGIN },
        });
        assert.equal(unauth.status, 401);
        assert.equal(unauth.headers.get('cache-control'), 'no-store');

        const admin = await createTestUser({ suffix: 'audit_admin', role: 'ADMIN' });
        const adminSession = await insertActiveSession(admin.id);
        const adminRes = await fetch(`${ctx.baseUrl}/api/v1/audit-logs`, {
            headers: { Origin: ORIGIN, Cookie: adminSession.cookieHeader },
        });
        assert.equal(adminRes.status, 403);
        assert.equal(adminRes.headers.get('cache-control'), 'no-store');

        const spg = await createTestUser({ suffix: 'audit_spg', role: 'SPG' });
        const spgSession = await insertActiveSession(spg.id);
        const spgRes = await fetch(`${ctx.baseUrl}/api/v1/audit-logs`, {
            headers: { Origin: ORIGIN, Cookie: spgSession.cookieHeader },
        });
        assert.equal(spgRes.status, 403);

        const mcpOwner = await createTestUser({
            suffix: 'audit_mcp',
            role: 'SUPERADMIN',
            mustChangePassword: true,
        });
        const mcpSession = await insertActiveSession(mcpOwner.id);
        const mcpRes = await fetch(`${ctx.baseUrl}/api/v1/audit-logs`, {
            headers: { Origin: ORIGIN, Cookie: mcpSession.cookieHeader },
        });
        assert.equal(mcpRes.status, 403);

        const owner = await createTestUser({ suffix: 'audit_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);

        for (const qs of [
            'unknown_key=1',
            'from_date=2026-12-05&to_date=2026-12-04',
            'from_date=2026-02-30',
            'entity_id=bukan-uuid',
            'sort_order=random',
        ]) {
            const badRes = await fetch(`${ctx.baseUrl}/api/v1/audit-logs?${qs}`, {
                headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
            });
            assert.equal(badRes.status, 400, `Query ${qs} harus menghasilkan 400`);
        }
    });

    it('Backfill audit mencatat USER_CREATED, USER_UPDATED_BY_OWNER, USER_SELF_PROFILE_UPDATED, dan USER_PASSWORD_CHANGED tanpa data sensitif & memfilter tanggal WIB', async () => {
        const owner = await createTestUser({ suffix: 'bf_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);

        const createdUsername = `${TEST_PREFIX}_bf_spg`.toLowerCase();
        createdUsernames.add(createdUsername);

        // 1. POST /users -> USER_CREATED
        const createRes = await fetch(`${ctx.baseUrl}/api/v1/users`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                full_name: 'Rahasia Nama Lengkap',
                username: createdUsername,
                email: `${createdUsername}@example.test`,
                phone_number: '081999888777',
                address: 'Jl. Rahasia Rumah No. 1',
                role: 'SPG',
                temporary_password: 'TempSecretPass123!',
            }),
        });
        assert.equal(createRes.status, 201);
        const createdBody = await createRes.json();
        const targetId = createdBody.data.user.id;
        createdUserIds.push(targetId);

        // 2. PATCH /users/:id -> USER_UPDATED_BY_OWNER (valid) dan gagal version conflict -> tidak catat audit
        const conflictPatchRes = await fetch(`${ctx.baseUrl}/api/v1/users/${targetId}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ role: 'ADMIN', version: 99 }),
        });
        assert.equal(conflictPatchRes.status, 409);

        const patchRes = await fetch(`${ctx.baseUrl}/api/v1/users/${targetId}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ role: 'ADMIN', full_name: 'Nama Baru Rahasia', version: 1 }),
        });
        assert.equal(patchRes.status, 200);

        // 3. Login + change-password -> USER_PASSWORD_CHANGED
        const loginRes = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({
                identifier: createdUsername,
                password: 'TempSecretPass123!',
            }),
        });
        assert.equal(loginRes.status, 200);
        const targetCookie = loginRes.headers.get('set-cookie').split(';', 1)[0];

        const badCpRes = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: targetCookie,
            },
            body: JSON.stringify({
                current_password: 'PasswordSalah123!',
                new_password: 'NewSecretPassword456!',
            }),
        });
        assert.equal(badCpRes.status, 400);

        const cpRes = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: targetCookie,
            },
            body: JSON.stringify({
                current_password: 'TempSecretPass123!',
                new_password: 'NewSecretPassword456!',
            }),
        });
        assert.equal(cpRes.status, 200);
        const rotatedCookie = cpRes.headers.get('set-cookie').split(';', 1)[0];

        // 4. PATCH /users/me -> USER_SELF_PROFILE_UPDATED
        const selfPatchRes = await fetch(`${ctx.baseUrl}/api/v1/users/me`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: rotatedCookie,
            },
            body: JSON.stringify({ address: 'Jl. Rumah Pribadi Baru 99' }),
        });
        assert.equal(selfPatchRes.status, 200);

        // Baca via API GET /api/v1/audit-logs (ASC)
        const listRes = await fetch(
            `${ctx.baseUrl}/api/v1/audit-logs?entity_type=USER&entity_id=${targetId}&sort_order=asc`,
            {
                headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
            }
        );
        assert.equal(listRes.status, 200);
        const listBody = await listRes.json();
        const logs = listBody.data.audit_logs;

        assert.deepEqual(
            logs.map((l) => l.action),
            [
                'USER_CREATED',
                'USER_UPDATED_BY_OWNER',
                'USER_PASSWORD_CHANGED',
                'USER_SELF_PROFILE_UPDATED',
            ]
        );

        const serializedAll = JSON.stringify(logs);
        assert.equal(serializedAll.includes('TempSecretPass123!'), false);
        assert.equal(serializedAll.includes('NewSecretPassword456!'), false);
        assert.equal(serializedAll.includes('Rahasia Nama Lengkap'), false);
        assert.equal(serializedAll.includes('081999888777'), false);
        assert.equal(serializedAll.includes('Jl. Rumah Pribadi Baru 99'), false);
        assert.equal(serializedAll.includes(`${createdUsername}@example.test`), false);

        for (const row of logs) {
            assert.match(row.operation_id, /^[0-9a-f-]{36}$/);
        }

        // Verifikasi actor_name, actor_username, actor_role (user actor & null system actor)
        assert.equal(logs[0].actor_id, owner.id);
        assert.equal(logs[0].actor_name, owner.full_name);
        assert.equal(logs[0].actor_username, owner.username);
        assert.equal(logs[0].actor_role, 'SUPERADMIN');
        assert.equal(logs[2].actor_id, targetId);
        assert.equal(logs[2].actor_name, 'Nama Baru Rahasia');
        assert.equal(logs[2].actor_username, createdUsername);
        assert.equal(logs[2].actor_role, 'ADMIN');

        await pool.query(
            `INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, operation_id)
             VALUES (NULL, 'SYSTEM_ACTOR_NULL_TEST', 'USER', $1, $2)`,
            [owner.id, randomUUID()]
        );
        const sysAuditRes = await fetch(
            `${ctx.baseUrl}/api/v1/audit-logs?action=SYSTEM_ACTOR_NULL_TEST&entity_type=USER&entity_id=${owner.id}`,
            { headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader } }
        );
        assert.equal(sysAuditRes.status, 200);
        const sysAuditLogs = (await sysAuditRes.json()).data.audit_logs;
        assert.equal(sysAuditLogs.length, 1);
        assert.equal(sysAuditLogs[0].actor_id, null);
        assert.equal(sysAuditLogs[0].actor_name, null);
        assert.equal(sysAuditLogs[0].actor_username, null);
        assert.equal(sysAuditLogs[0].actor_role, null);

        // Uji batas WIB di GET /api/v1/audit-logs (2026-12-03T16:59:59Z = 2026-12-03 WIB vs 17:00:00Z = 2026-12-04 WIB)
        const op1 = randomUUID();
        const op2 = randomUUID();
        await pool.query(
            `INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, operation_id, created_at)
       VALUES
         ($1, 'WIB_TEST', 'USER', $1, $2, '2026-12-03T16:59:59.000Z'::timestamptz),
         ($1, 'WIB_TEST', 'USER', $1, $3, '2026-12-03T17:00:00.000Z'::timestamptz)`,
            [owner.id, op1, op2]
        );

        const wibRes = await fetch(
            `${ctx.baseUrl}/api/v1/audit-logs?action=WIB_TEST&actor_id=${owner.id}&from_date=2026-12-04&to_date=2026-12-04`,
            {
                headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
            }
        );
        assert.equal(wibRes.status, 200);
        const wibBody = await wibRes.json();
        assert.equal(wibBody.data.audit_logs.length, 1);
        assert.equal(wibBody.data.audit_logs[0].operation_id, op2);

        // Uji atomisitas rollback ketika recordAuditLog gagal SETELAH UPDATE public.users
        const failPool = createRacePool(`ak_bakery_audit_fail_${Date.now()}`);
        const failAuditApp = app.createApp({
            db: {
                query: (text, params) => failPool.query(text, params),
                pool: {
                    connect: async () => {
                        const realClient = await failPool.connect();
                        return {
                            query: (sql, params) => {
                                if (typeof sql === 'string' && sql.includes('INSERT INTO public.audit_logs')) {
                                    return Promise.reject(new Error('Simulated audit insert failure'));
                                }
                                return realClient.query(sql, params);
                            },
                            release: (err) => realClient.release(err),
                        };
                    },
                },
            },
        });
        const failServer = http.createServer(failAuditApp);
        await failAuditApp.init();
        await new Promise((resolve) => failServer.listen(0, '127.0.0.1', resolve));
        const { port: failPort } = failServer.address();

        try {
            const { rows: [beforeUser] } = await pool.query(
                'SELECT role, version FROM public.users WHERE id = $1',
                [targetId]
            );
            const { rows: [beforeCount] } = await pool.query(
                "SELECT count(*)::int AS total FROM public.audit_logs WHERE entity_type = 'USER' AND entity_id = $1",
                [targetId]
            );

            const failPatchRes = await fetch(`http://127.0.0.1:${failPort}/api/v1/users/${targetId}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ role: 'SPG' }),
            });
            assert.equal(failPatchRes.status, 500);

            const { rows: [afterUser] } = await pool.query(
                'SELECT role, version FROM public.users WHERE id = $1',
                [targetId]
            );
            const { rows: [afterCount] } = await pool.query(
                "SELECT count(*)::int AS total FROM public.audit_logs WHERE entity_type = 'USER' AND entity_id = $1",
                [targetId]
            );

            assert.equal(afterUser.role, beforeUser.role);
            assert.equal(afterUser.version, beforeUser.version);
            assert.equal(afterCount.total, beforeCount.total);
        } finally {
            await closeServer(failServer);
            await failPool.end();
        }
    });

    it('idempotency_records menjamin replay aman setelah re-otorisasi, tolak mismatch, non-poisoning 403, & rollback FAILED pada PostgreSQL nyata', async () => {
        const owner = await createTestUser({ suffix: 'idem_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);

        let businessWrites = 0;
        let currentStoredResource = null;
        let forceTxForbidden = false;
        const scope = `user:${owner.id}`;
        createdActorScopes.add(scope);

        const idemApp = app.createApp({
            onConfigureRoutes: (targetApp, { authMiddleware, idempotencyService, auditService }) => {
                targetApp.post(
                    '/api/v1/test-idempotent',
                    authMiddleware.requireAuth(),
                    requireIdempotencyKey(),
                    async (req, res, next) => {
                        try {
                            const out = await idempotencyService.executeIdempotent({
                                actorScope: `user:${req.auth.user.id}`,
                                action: 'TEST_MUTATION',
                                key: req.idempotencyKey,
                                payload: req.body,
                                authorize: async (client) => {
                                    if (client && forceTxForbidden) {
                                        throw new AppError('Simulasi izin ditolak di dalam TX.', 403);
                                    }
                                    const runner = client || pool;
                                    const { rows: [u] } = await runner.query(
                                        'SELECT role, is_active FROM public.users WHERE id = $1',
                                        [req.auth.user.id]
                                    );
                                    if (!u || !u.is_active || u.role !== 'SUPERADMIN') {
                                        throw new AppError('Izin tidak berlaku.', 403);
                                    }
                                },
                                execute: async (client) => {
                                    const resourceId = randomUUID();
                                    await auditService.recordAuditLog(client, {
                                        actorId: req.auth.user.id,
                                        action: 'IDEM_DB_WRITE',
                                        entityType: 'SYSTEM',
                                        entityId: resourceId,
                                        afterData: { total: req.body.total },
                                    });
                                    if (req.body.should_fail) {
                                        throw new AppError('Simulasi gagal bisnis.', 422);
                                    }
                                    businessWrites += 1;
                                    currentStoredResource = { id: resourceId, version: 2, total: req.body.total };
                                    return {
                                        statusCode: 201,
                                        resourceId,
                                        resourceVersion: 2,
                                        data: currentStoredResource,
                                    };
                                },
                                loadReplayResponse: async ({ resourceId }) => ({
                                    ...currentStoredResource,
                                    id: resourceId,
                                    refetched: true,
                                }),
                            });

                            return res.status(out.statusCode).json({
                                status: 'success',
                                replayed: out.replayed,
                                data: out.data,
                            });
                        } catch (error) {
                            return next(error);
                        }
                    }
                );
            },
        });

        const idemServer = http.createServer(idemApp);
        await idemApp.init();
        await new Promise((resolve) => idemServer.listen(0, '127.0.0.1', resolve));
        const { port: idemPort } = idemServer.address();
        const idemBaseUrl = `http://127.0.0.1:${idemPort}`;
        try {
            const keyOk = `idem-ok-${randomUUID()}`;
            const firstRes = await fetch(`${idemBaseUrl}/api/v1/test-idempotent`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                    'Idempotency-Key': keyOk,
                },
                body: JSON.stringify({ total: 50000, meta: { b: 2, a: 1 } }),
            });
            assert.equal(firstRes.status, 201);
            const firstBody = await firstRes.json();
            assert.equal(firstBody.replayed, false);
            assert.equal(businessWrites, 1);

            const { rows: [okWriteCount] } = await pool.query(
                "SELECT count(*)::int AS total FROM public.audit_logs WHERE actor_id = $1 AND action = 'IDEM_DB_WRITE'",
                [owner.id]
            );
            assert.equal(okWriteCount.total, 1);

            // Replay dengan key object terbalik urutannya -> tetap cocok hash
            const replayRes = await fetch(`${idemBaseUrl}/api/v1/test-idempotent`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                    'Idempotency-Key': keyOk,
                },
                body: JSON.stringify({ meta: { a: 1, b: 2 }, total: 50000 }),
            });
            assert.equal(replayRes.status, 201);
            const replayBody = await replayRes.json();
            assert.equal(replayBody.replayed, true);
            assert.equal(replayBody.data.refetched, true);
            assert.equal(businessWrites, 1);

            const { rows: [replayWriteCount] } = await pool.query(
                "SELECT count(*)::int AS total FROM public.audit_logs WHERE actor_id = $1 AND action = 'IDEM_DB_WRITE'",
                [owner.id]
            );
            assert.equal(replayWriteCount.total, 1);

            // Reuse key sama dengan payload berbeda -> 409
            const mismatchRes = await fetch(`${idemBaseUrl}/api/v1/test-idempotent`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                    'Idempotency-Key': keyOk,
                },
                body: JSON.stringify({ total: 99000, meta: { a: 1, b: 2 } }),
            });
            assert.equal(mismatchRes.status, 409);

            // Simulasi kegagalan di tengah TX -> DB write di-rollback & status FAILED -> retry berikutnya 409
            const keyFail = `idem-fail-${randomUUID()}`;
            const failRes = await fetch(`${idemBaseUrl}/api/v1/test-idempotent`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                    'Idempotency-Key': keyFail,
                },
                body: JSON.stringify({ total: 10000, should_fail: true }),
            });
            assert.equal(failRes.status, 422);

            const { rows: [afterFailWriteCount] } = await pool.query(
                "SELECT count(*)::int AS total FROM public.audit_logs WHERE actor_id = $1 AND action = 'IDEM_DB_WRITE'",
                [owner.id]
            );
            assert.equal(afterFailWriteCount.total, 1);

            const { rows: [failedRow] } = await pool.query(
                `SELECT state, response_status, completed_at
         FROM public.idempotency_records
         WHERE actor_scope = $1 AND action = 'TEST_MUTATION' AND key = $2`,
                [scope, keyFail]
            );
            assert.equal(failedRow.state, 'FAILED');
            assert.equal(failedRow.response_status, 422);
            assert.ok(failedRow.completed_at !== null);

            const retryAfterFailRes = await fetch(`${idemBaseUrl}/api/v1/test-idempotent`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                    'Idempotency-Key': keyFail,
                },
                body: JSON.stringify({ total: 10000, should_fail: true }),
            });
            assert.equal(retryAfterFailRes.status, 409);

            // Simulasi 403 di dalam TX -> menghapus claim PENDING (tidak meracuni key), retry saat izin pulih sukses 201
            const keyNonPoison = `idem-nonpoison-${randomUUID()}`;
            forceTxForbidden = true;
            const initialForbiddenRes = await fetch(`${idemBaseUrl}/api/v1/test-idempotent`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                    'Idempotency-Key': keyNonPoison,
                },
                body: JSON.stringify({ total: 15000 }),
            });
            assert.equal(initialForbiddenRes.status, 403);
            const { rows: nonPoisonRows } = await pool.query(
                `SELECT state FROM public.idempotency_records
         WHERE actor_scope = $1 AND action = 'TEST_MUTATION' AND key = $2`,
                [scope, keyNonPoison]
            );
            assert.equal(nonPoisonRows.length, 0);

            forceTxForbidden = false;
            const retryAfter403Res = await fetch(`${idemBaseUrl}/api/v1/test-idempotent`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                    'Idempotency-Key': keyNonPoison,
                },
                body: JSON.stringify({ total: 15000 }),
            });
            assert.equal(retryAfter403Res.status, 201);
            const retryAfter403Body = await retryAfter403Res.json();
            assert.equal(retryAfter403Body.replayed, false);

            // Cabut role owner -> replay ditolak 403
            await pool.query("UPDATE public.users SET role = 'ADMIN' WHERE id = $1", [owner.id]);
            const revokedReplayRes = await fetch(`${idemBaseUrl}/api/v1/test-idempotent`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                    'Idempotency-Key': keyOk,
                },
                body: JSON.stringify({ meta: { a: 1, b: 2 }, total: 50000 }),
            });
            assert.equal(revokedReplayRes.status, 403);
        } finally {
            await closeServer(idemServer);
        }
    });

    it('Race concurrency PostgreSQL: request paralel dengan Idempotency-Key sama mengembalikan 409 saat PENDING dan tidak menjalankan mutasi 2x', async () => {
        const owner = await createTestUser({ suffix: 'idem_race', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);
        const scope = `user:${owner.id}`;
        createdActorScopes.add(scope);

        const raceAppName = `ak_bakery_idem_race_${Date.now()}`;
        const racePool = createRacePool(raceAppName);
        const abortController = new AbortController();
        const requests = [];
        let raceServer;

        const firstEnteredExecute = createDeferred();
        const releaseFirstTx = createDeferred();
        let executionCount = 0;

        const raceApp = app.createApp({
            db: {
                query: (text, params) => racePool.query(text, params),
                pool: racePool,
            },
            onConfigureRoutes: (targetApp, { authMiddleware, idempotencyService }) => {
                targetApp.post(
                    '/api/v1/test-race-idempotent',
                    authMiddleware.requireAuth(),
                    requireIdempotencyKey(),
                    async (req, res, next) => {
                        try {
                            const out = await idempotencyService.executeIdempotent({
                                actorScope: `user:${req.auth.user.id}`,
                                action: 'RACE_TEST',
                                key: req.idempotencyKey,
                                payload: req.body,
                                execute: async () => {
                                    executionCount += 1;
                                    firstEnteredExecute.resolve();
                                    await waitWithTimeout(releaseFirstTx.promise, 4000, 'releaseFirstTx');
                                    return {
                                        statusCode: 201,
                                        resourceId: owner.id,
                                        resourceVersion: 1,
                                        data: { count: executionCount },
                                    };
                                },
                                loadReplayResponse: async () => ({ count: executionCount, replayed: true }),
                            });

                            return res.status(out.statusCode).json({
                                status: 'success',
                                replayed: out.replayed,
                                data: out.data,
                            });
                        } catch (error) {
                            return next(error);
                        }
                    }
                );
            },
        });

        try {
            await raceApp.init();
            raceServer = http.createServer(raceApp);
            await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));
            const { port } = raceServer.address();
            const raceBaseUrl = `http://127.0.0.1:${port}`;

            const raceKey = `race-key-${randomUUID()}`;

            unconfirmedRaceUsers.set(owner.id, new Error('Race belum selesai'));
            unconfirmedRaceScopes.set(scope, new Error('Race belum selesai'));

            const req1 = fetch(`${raceBaseUrl}/api/v1/test-race-idempotent`, {
                method: 'POST',
                signal: raceSignal(abortController, 5000),
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                    'Idempotency-Key': raceKey,
                },
                body: JSON.stringify({ amount: 25000 }),
            });
            requests.push(req1);

            await waitWithTimeout(firstEnteredExecute.promise, 4000, 'req1 masuk ke execute');

            const req2 = fetch(`${raceBaseUrl}/api/v1/test-race-idempotent`, {
                method: 'POST',
                signal: raceSignal(abortController, 5000),
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                    'Idempotency-Key': raceKey,
                },
                body: JSON.stringify({ amount: 25000 }),
            });
            requests.push(req2);

            const res2 = await req2;
            assert.equal(res2.status, 409);

            releaseFirstTx.resolve();
            const res1 = await req1;
            assert.equal(res1.status, 201);
            assert.equal(executionCount, 1);

            const { rows: [doneRow] } = await pool.query(
                `SELECT state, response_status, completed_at
         FROM public.idempotency_records
         WHERE actor_scope = $1 AND action = 'RACE_TEST' AND key = $2`,
                [scope, raceKey]
            );
            assert.equal(doneRow.state, 'SUCCEEDED');
            assert.equal(doneRow.response_status, 201);
            assert.ok(doneRow.completed_at !== null);
        } finally {
            releaseFirstTx.resolve();
            await teardownRaceTest({
                requests,
                abortController,
                racePool,
                raceAppName,
                raceServer,
                userIds: [owner.id],
                actorScopes: [scope],
                unconfirmedRaceUsers,
                unconfirmedRaceScopes,
            });
        }
    });
});
