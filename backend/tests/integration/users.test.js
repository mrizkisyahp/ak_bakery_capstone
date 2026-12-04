const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const app = require('../../src/app');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');
const { startTestServer, pool } = require('../helpers/testServer');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_users_${Date.now()}`;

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

async function connectWithTimeout(targetPool, timeoutMs, label) {
    let timedOut = false;
    const connectPromise = targetPool.connect().then((client) => {
        if (timedOut) {
            client.release();
        }
        return client;
    });
    return waitWithTimeout(connectPromise, timeoutMs, label).catch((err) => {
        timedOut = true;
        throw err;
    });
}

function createRacePool(applicationName) {
    const racePool = new Pool({
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT || 5432),
        database: process.env.DB_DATABASE,
        user: process.env.DB_USERNAME,
        password: process.env.DB_PASSWORD,
        ssl: process.env.DB_SSL === 'true',
        connectionTimeoutMillis: 5000,
        query_timeout: 5000,
        statement_timeout: 5000,
        idle_in_transaction_session_timeout: 5000,
        application_name: applicationName,
    });
    racePool.on('error', () => {});
    return racePool;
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
    usernames = [],
    unconfirmedRaceUsers,
    unconfirmedRaceUsernames,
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

    if (unconfirmedRaceUsernames && usernames.length > 0) {
        for (const uname of usernames) {
            const key = uname.toLowerCase();
            if (dbConfirmed) {
                unconfirmedRaceUsernames.delete(key);
            } else {
                unconfirmedRaceUsernames.set(
                    key,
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

describe('Integration: Auth Slice 3 (RBAC requireRole, /api/v1/users, /api/v1/users/me)', () => {
    let ctx;
    const createdUserIds = [];
    const createdUsernames = new Set();
    const unconfirmedRaceUsers = new Map();
    const unconfirmedRaceUsernames = new Map();

    async function createTestUser({
        suffix,
        password = 'PasswordAwal123!',
        role = 'SPG',
        isActive = true,
        mustChangePassword = false,
        fullName,
        username,
        email,
    }) {
        const finalUsername = username || `${TEST_PREFIX}_${suffix}`;
        const finalEmail = (email || `${TEST_PREFIX}_${suffix}@example.test`).toLowerCase();
        const hashed = await hashPassword(password);

        const { rows: [user] } = await pool.query(
            `INSERT INTO public.users (
         full_name, username, email, password, phone_number, address, role, is_active, must_change_password
       )
       VALUES ($1, $2, $3, $4, '08123456789', 'Jl. Toko No. 3', $5, $6, $7)
       RETURNING id, full_name, username, email, role, is_active, must_change_password, version`,
            [fullName || `User ${suffix}`, finalUsername, finalEmail, hashed, role, isActive, mustChangePassword]
        );

        createdUserIds.push(user.id);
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
        const cleanupUsernames = [...createdUsernames].filter(
            (uname) => !unconfirmedRaceUsernames.has(uname)
        );

        const allIds = new Set(cleanupIds);
        if (cleanupUsernames.length > 0) {
            const { rows } = await pool.query(
                'SELECT id FROM public.users WHERE lower(username) = ANY($1::text[])',
                [cleanupUsernames]
            );
            for (const row of rows) {
                if (!unconfirmedRaceUsers.has(row.id)) {
                    allIds.add(row.id);
                }
            }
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
            if (unconfirmedRaceUsers.size > 0 || unconfirmedRaceUsernames.size > 0) {
                const details = [
                    ...[...unconfirmedRaceUsers.entries()].map(([id, err]) => `${id}: ${err.message}`),
                    ...[...unconfirmedRaceUsernames.entries()].map(([u, err]) => `${u}: ${err.message}`),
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

    it('RBAC, autentikasi, CSRF, no-store, must_change_password, dan bukti parser dilewati saat unauthorized', async () => {
        const owner = await createTestUser({ suffix: 'rbac_owner', role: 'SUPERADMIN' });
        const admin = await createTestUser({ suffix: 'rbac_admin', role: 'ADMIN' });
        const spg = await createTestUser({ suffix: 'rbac_spg', role: 'SPG' });
        const pendingOwner = await createTestUser({
            suffix: 'rbac_pending',
            role: 'SUPERADMIN',
            mustChangePassword: true,
        });

        const adminSession = await insertActiveSession(admin.id);
        const spgSession = await insertActiveSession(spg.id);
        const pendingSession = await insertActiveSession(pendingOwner.id);
        const ownerSession = await insertActiveSession(owner.id);

        // Tanpa sesi -> 401 (termasuk JSON rusak dan > 10kb, bukti requireAuth sebelum parser)
        for (const reqOpts of [
            { path: '/api/v1/users', method: 'GET' },
            { path: '/api/v1/users/me', method: 'GET' },
            {
                path: '/api/v1/users',
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: '{"broken":',
            },
            {
                path: `/api/v1/users/${spg.id}`,
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({ full_name: 'x'.repeat(11 * 1024) }),
            },
            {
                path: '/api/v1/users/me',
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: '{"broken":',
            },
        ]) {
            const res = await fetch(`${ctx.baseUrl}${reqOpts.path}`, reqOpts);
            assert.equal(res.status, 401, `Harus 401 untuk ${reqOpts.method} ${reqOpts.path}`);
            assert.equal(res.headers.get('cache-control'), 'no-store');
        }

        // ADMIN & SPG -> 403 pada route khusus SUPERADMIN (termasuk JSON rusak & >10kb, bukti requireRole sebelum parser)
        for (const actorCookie of [adminSession.cookieHeader, spgSession.cookieHeader]) {
            const listRes = await fetch(`${ctx.baseUrl}/api/v1/users`, {
                headers: { Cookie: actorCookie },
            });
            assert.equal(listRes.status, 403);

            const detailRes = await fetch(`${ctx.baseUrl}/api/v1/users/${owner.id}`, {
                headers: { Cookie: actorCookie },
            });
            assert.equal(detailRes.status, 403);

            const createMalformed = await fetch(`${ctx.baseUrl}/api/v1/users`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: actorCookie },
                body: '{"broken":',
            });
            assert.equal(createMalformed.status, 403);

            const patchOversized = await fetch(`${ctx.baseUrl}/api/v1/users/${owner.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: actorCookie },
                body: JSON.stringify({ full_name: 'x'.repeat(11 * 1024) }),
            });
            assert.equal(patchOversized.status, 403);
        }

        // must_change_password=true -> boleh GET /users/me, ditolak 403 pada PATCH /users/me & semua route admin
        const pendingMe = await fetch(`${ctx.baseUrl}/api/v1/users/me`, {
            headers: { Cookie: pendingSession.cookieHeader },
        });
        assert.equal(pendingMe.status, 200);
        assert.equal(pendingMe.headers.get('cache-control'), 'no-store');

        const pendingSelfPatch = await fetch(`${ctx.baseUrl}/api/v1/users/me`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: pendingSession.cookieHeader,
            },
            body: JSON.stringify({ full_name: 'Baru' }),
        });
        assert.equal(pendingSelfPatch.status, 403);

        const pendingList = await fetch(`${ctx.baseUrl}/api/v1/users`, {
            headers: { Cookie: pendingSession.cookieHeader },
        });
        assert.equal(pendingList.status, 403);

        // Origin / CSRF guard pada mutasi POST & PATCH
        for (const headers of [
            { 'Content-Type': 'application/json', Cookie: ownerSession.cookieHeader },
            { 'Content-Type': 'application/json', Origin: 'null', Referer: `${ORIGIN}/users`, Cookie: ownerSession.cookieHeader },
            { 'Content-Type': 'application/json', Origin: 'https://evil.example', Cookie: ownerSession.cookieHeader },
        ]) {
            const csrfPost = await fetch(`${ctx.baseUrl}/api/v1/users`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ full_name: 'X' }),
            });
            assert.equal(csrfPost.status, 403);

            const csrfPatch = await fetch(`${ctx.baseUrl}/api/v1/users/me`, {
                method: 'PATCH',
                headers,
                body: JSON.stringify({ full_name: 'X' }),
            });
            assert.equal(csrfPatch.status, 403);
        }
    });

    it('POST /api/v1/users: SUPERADMIN membuat akun baru, bisa login, konflik 409, dan tolak input/parser invalid', async () => {
        const owner = await createTestUser({ suffix: 'create_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);

        const targetUsername = `${TEST_PREFIX}_new_spg`;
        const uniqueDupEmailUsername = `${TEST_PREFIX}_unique_u`;
        const targetEmail = `${TEST_PREFIX}_new_spg@example.test`;
        const tempPassword = 'TempPassword123!';

        // Daftarkan kandidat username sebelum POST agar cleanup tetap membersihkan akun walau assertion gagal
        createdUsernames.add(targetUsername.toLowerCase());
        createdUsernames.add(uniqueDupEmailUsername.toLowerCase());

        const createRes = await fetch(`${ctx.baseUrl}/api/v1/users`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                full_name: 'Rina SPG',
                username: targetUsername,
                email: targetEmail.toUpperCase(),
                phone_number: '081299988877',
                address: 'Jl. Kenanga No. 10',
                role: 'SPG',
                temporary_password: tempPassword,
            }),
        });
        const createBody = await createRes.json();

        assert.equal(createRes.status, 201);
        assert.equal(createRes.headers.get('cache-control'), 'no-store');
        assert.equal(createBody.status, 'success');
        createdUserIds.push(createBody.data.user.id);

        assert.equal(createBody.data.user.username, targetUsername);
        assert.equal(createBody.data.user.email, targetEmail);
        assert.equal(createBody.data.user.role, 'SPG');
        assert.equal(createBody.data.user.is_active, true);
        assert.equal(createBody.data.user.must_change_password, true);
        assert.equal(createBody.data.user.version, 1);
        assert.equal(createBody.data.user.password, undefined);
        assert.equal(createBody.data.user.temporary_password, undefined);

        // Akun baru bisa login dengan temporary_password
        const loginNew = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({ identifier: targetUsername, password: tempPassword }),
        });
        assert.equal(loginNew.status, 200);

        // Konflik username case-insensitive -> 409
        const dupUsername = await fetch(`${ctx.baseUrl}/api/v1/users`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                full_name: 'Duplikat',
                username: targetUsername.toUpperCase(),
                email: `${TEST_PREFIX}_other@example.test`,
                phone_number: '081200011122',
                address: 'Jl. Lain',
                role: 'ADMIN',
                temporary_password: tempPassword,
            }),
        });
        assert.equal(dupUsername.status, 409);

        // Konflik email case-insensitive -> 409
        const dupEmail = await fetch(`${ctx.baseUrl}/api/v1/users`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                full_name: 'Duplikat Email',
                username: uniqueDupEmailUsername,
                email: targetEmail.toUpperCase(),
                phone_number: '081200011122',
                address: 'Jl. Lain',
                role: 'ADMIN',
                temporary_password: tempPassword,
            }),
        });
        assert.equal(dupEmail.status, 409);

        // Username mengandung @ -> 400
        const atInUsername = await fetch(`${ctx.baseUrl}/api/v1/users`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                full_name: 'Bad Username',
                username: 'bad@user',
                email: `${TEST_PREFIX}_bad@example.test`,
                phone_number: '081200011122',
                address: 'Jl. Lain',
                role: 'SPG',
                temporary_password: tempPassword,
            }),
        });
        assert.equal(atInUsername.status, 400);

        // Payload > 10kb -> 413, JSON rusak -> 400, charset -> 415
        const tooBig = await fetch(`${ctx.baseUrl}/api/v1/users`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ address: 'a'.repeat(11 * 1024) }),
        });
        assert.equal(tooBig.status, 413);

        const badJson = await fetch(`${ctx.baseUrl}/api/v1/users`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: '{"full_name":',
        });
        assert.equal(badJson.status, 400);

        const badCharset = await fetch(`${ctx.baseUrl}/api/v1/users`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json; charset=iso-8859-1',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({}),
        });
        assert.equal(badCharset.status, 415);
    });

    it('GET /api/v1/users & GET /api/v1/users/:id: pagination, filter, escape ILIKE %/_, UUID 400/404, dan tanpa password', async () => {
        const owner = await createTestUser({ suffix: 'list_owner', role: 'SUPERADMIN' });
        const spgLiteral = await createTestUser({
            suffix: 'list_spg_pct',
            role: 'SPG',
            isActive: false,
            fullName: 'Promo 50%_Off',
        });
        const spgOther = await createTestUser({
            suffix: 'list_spg_plain',
            role: 'SPG',
            isActive: false,
            fullName: 'Promo Biasa',
        });
        const ownerSession = await insertActiveSession(owner.id);

        // Pencarian dengan karakter %_ tidak boleh cocok ke user lain
        const searchRes = await fetch(
            `${ctx.baseUrl}/api/v1/users?role=SPG&is_active=false&search=${encodeURIComponent('50%_Off')}&page=1&limit=10`,
            { headers: { Cookie: ownerSession.cookieHeader } }
        );
        const searchBody = await searchRes.json();

        assert.equal(searchRes.status, 200);
        assert.equal(searchBody.data.pagination.total, 1);
        assert.equal(searchBody.data.users.length, 1);
        assert.equal(searchBody.data.users[0].id, spgLiteral.id);
        assert.equal(searchBody.data.users[0].password, undefined);
        assert.notEqual(searchBody.data.users[0].id, spgOther.id);

        // Detail user
        const detailRes = await fetch(`${ctx.baseUrl}/api/v1/users/${spgLiteral.id}`, {
            headers: { Cookie: ownerSession.cookieHeader },
        });
        const detailBody = await detailRes.json();
        assert.equal(detailRes.status, 200);
        assert.equal(detailBody.data.user.id, spgLiteral.id);
        assert.equal(detailBody.data.user.password, undefined);

        // Invalid UUID -> 400; missing UUID -> 404
        const badIdRes = await fetch(`${ctx.baseUrl}/api/v1/users/bukan-uuid`, {
            headers: { Cookie: ownerSession.cookieHeader },
        });
        assert.equal(badIdRes.status, 400);

        const missingRes = await fetch(`${ctx.baseUrl}/api/v1/users/${randomUUID()}`, {
            headers: { Cookie: ownerSession.cookieHeader },
        });
        assert.equal(missingRes.status, 404);
    });

    it('PATCH /api/v1/users/:id: cabut sesi saat ubah role/nonaktif, invalidasi reset token saat ubah email, cegah last SUPERADMIN, dan version conflict', async () => {
        const owner = await createTestUser({ suffix: 'patch_owner1', role: 'SUPERADMIN' });
        const target = await createTestUser({ suffix: 'patch_target', role: 'SPG', isActive: true });
        const ownerSession = await insertActiveSession(owner.id);
        const targetSession = await insertActiveSession(target.id);

        const resetHash = hashToken(generateToken());
        const { rows: [resetTokenRow] } = await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() + interval '30 minutes')
       RETURNING id`,
            [target.id, target.email, resetHash]
        );

        // 1. Ubah role SPG -> ADMIN + ubah email -> version=2, sesi target dicabut, token reset ter-used
        const roleEmailRes = await fetch(`${ctx.baseUrl}/api/v1/users/${target.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({
                role: 'ADMIN',
                email: `${TEST_PREFIX}_target_updated@example.test`,
                version: 1,
            }),
        });
        const roleEmailBody = await roleEmailRes.json();
        assert.equal(roleEmailRes.status, 200);
        assert.equal(roleEmailBody.data.user.role, 'ADMIN');
        assert.equal(roleEmailBody.data.user.version, 2);

        const targetMeAfterRole = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, {
            headers: { Cookie: targetSession.cookieHeader },
        });
        assert.equal(targetMeAfterRole.status, 401);

        const { rows: [tokenAfterEmail] } = await pool.query(
            'SELECT used_at FROM public.account_tokens WHERE id = $1',
            [resetTokenRow.id]
        );
        assert.notEqual(tokenAfterEmail.used_at, null);

        // 2. Version conflict -> 409
        const conflictRes = await fetch(`${ctx.baseUrl}/api/v1/users/${target.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ full_name: 'Konflik', version: 1 }),
        });
        assert.equal(conflictRes.status, 409);

        // 3. Nonaktifkan target saat login baru aktif -> sesi baru ikut dicabut
        const targetSession2 = await insertActiveSession(target.id);
        const deactivateRes = await fetch(`${ctx.baseUrl}/api/v1/users/${target.id}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ is_active: false }),
        });
        assert.equal(deactivateRes.status, 200);

        const targetMeAfterDeactivate = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, {
            headers: { Cookie: targetSession2.cookieHeader },
        });
        assert.equal(targetMeAfterDeactivate.status, 401);

        // 4. Pastikan hanya ada 1 SUPERADMIN aktif lalu coba turunkan/nonaktifkan -> 409 & tetap aktif
        const { rows: [superadminCountRow] } = await pool.query(
            "SELECT count(*)::int AS total FROM public.users WHERE role = 'SUPERADMIN' AND is_active = true"
        );
        assert.equal(superadminCountRow.total, 1);

        for (const badBody of [{ role: 'ADMIN' }, { is_active: false }]) {
            const lastRes = await fetch(`${ctx.baseUrl}/api/v1/users/${owner.id}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify(badBody),
            });
            assert.equal(lastRes.status, 409);
        }

        const ownerStillActive = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, {
            headers: { Cookie: ownerSession.cookieHeader },
        });
        assert.equal(ownerStillActive.status, 200);

        // 5. Tambah SUPERADMIN kedua -> owner1 bisa menurunkan dirinya sendiri lewat UUID kapital & cookie ikut di-clear
        const owner2 = await createTestUser({ suffix: 'patch_owner2', role: 'SUPERADMIN' });
        const selfDemote = await fetch(`${ctx.baseUrl}/api/v1/users/${owner.id.toUpperCase()}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: ownerSession.cookieHeader,
            },
            body: JSON.stringify({ role: 'ADMIN' }),
        });
        assert.equal(selfDemote.status, 200);
        assert.match(selfDemote.headers.get('set-cookie'), /Max-Age=0|Expires=/i);

        const ownerAfterDemote = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, {
            headers: { Cookie: ownerSession.cookieHeader },
        });
        assert.equal(ownerAfterDemote.status, 401);

        assert.ok(owner2.id);
    });

    it('GET & PATCH /api/v1/users/me: self profile update, invalidasi reset token, konflik, dan tolak field istimewa', async () => {
        const spg = await createTestUser({ suffix: 'self_spg', role: 'SPG' });
        const other = await createTestUser({ suffix: 'self_other', role: 'ADMIN' });
        const spgSession = await insertActiveSession(spg.id);

        const resetHash = hashToken(generateToken());
        const { rows: [resetTokenRow] } = await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() + interval '30 minutes')
       RETURNING id`,
            [spg.id, spg.email, resetHash]
        );

        const getMe = await fetch(`${ctx.baseUrl}/api/v1/users/me`, {
            headers: { Cookie: spgSession.cookieHeader },
        });
        const getMeBody = await getMe.json();
        assert.equal(getMe.status, 200);
        assert.equal(getMeBody.data.user.password, undefined);

        // Tolak pengubahan role/is_active/username/password/must_change_password
        for (const forbidden of [
            { role: 'SUPERADMIN' },
            { is_active: false },
            { username: 'hacked_user' },
            { password: 'NewPassword123!' },
            { must_change_password: true },
        ]) {
            const badSelf = await fetch(`${ctx.baseUrl}/api/v1/users/me`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: spgSession.cookieHeader,
                },
                body: JSON.stringify(forbidden),
            });
            assert.equal(badSelf.status, 400);
        }

        // Duplicate email -> 409
        const dupEmail = await fetch(`${ctx.baseUrl}/api/v1/users/me`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spgSession.cookieHeader,
            },
            body: JSON.stringify({ email: other.email.toUpperCase() }),
        });
        assert.equal(dupEmail.status, 409);

        // Sukses update self profile + invalidasi PASSWORD_RESET token
        const newEmail = `${TEST_PREFIX}_self_new@example.test`;
        const okPatch = await fetch(`${ctx.baseUrl}/api/v1/users/me`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spgSession.cookieHeader,
            },
            body: JSON.stringify({
                full_name: 'Nama Self Baru',
                email: newEmail.toUpperCase(),
                phone_number: '081111222333',
                address: 'Jl. Self Baru No. 8',
                version: 1,
            }),
        });
        const okBody = await okPatch.json();
        assert.equal(okPatch.status, 200);
        assert.equal(okBody.data.user.full_name, 'Nama Self Baru');
        assert.equal(okBody.data.user.email, newEmail);
        assert.equal(okBody.data.user.version, 2);

        const { rows: [tokenRow] } = await pool.query(
            'SELECT used_at FROM public.account_tokens WHERE id = $1',
            [resetTokenRow.id]
        );
        assert.notEqual(tokenRow.used_at, null);

        // Version conflict -> 409
        const versionConflict = await fetch(`${ctx.baseUrl}/api/v1/users/me`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: spgSession.cookieHeader,
            },
            body: JSON.stringify({ full_name: 'Stale', version: 1 }),
        });
        assert.equal(versionConflict.status, 409);
    });

    it('atomisitas DB: kegagalan di tengah transaksi PATCH /users/:id me-rollback user, sesi, dan reset token tanpa stack leak', async () => {
        const owner = await createTestUser({ suffix: 'atom_owner', role: 'SUPERADMIN' });
        const target = await createTestUser({ suffix: 'atom_target', role: 'SPG', isActive: true });
        const ownerSession = await insertActiveSession(owner.id);
        const targetSession = await insertActiveSession(target.id);

        const resetHash = hashToken(generateToken());
        const { rows: [resetRow] } = await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() + interval '30 minutes')
       RETURNING id`,
            [target.id, target.email, resetHash]
        );

        let rolledBack = false;
        let released = false;

        const failingDb = {
            query: (sql, params) => pool.query(sql, params),
            pool: {
                connect: async () => {
                    const realClient = await pool.connect();
                    return {
                        query: async (sql, params) => {
                            if (typeof sql === 'string' && sql.includes('UPDATE public.user_sessions')) {
                                throw new Error('Simulated session revocation DB error');
                            }
                            if (sql === 'ROLLBACK') {
                                rolledBack = true;
                            }
                            return realClient.query(sql, params);
                        },
                        release: (err) => {
                            released = true;
                            return realClient.release(err);
                        },
                    };
                },
            },
        };

        const failApp = app.createApp({ db: failingDb });
        await failApp.init();
        const failServer = http.createServer(failApp);
        await new Promise((resolve) => failServer.listen(0, '127.0.0.1', resolve));

        const prevEnv = process.env.APP_ENV;
        process.env.APP_ENV = 'production';
        try {
            const { port } = failServer.address();
            const res = await fetch(`http://127.0.0.1:${port}/api/v1/users/${target.id}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    role: 'ADMIN',
                    email: `${TEST_PREFIX}_rolledback@example.test`,
                }),
            });
            const body = await res.json();

            assert.equal(res.status, 500);
            assert.equal(body.status, 'error');
            assert.equal(body.message, 'Terjadi kesalahan internal pada server');
            assert.equal(body.stack, undefined);
            assert.equal(rolledBack, true);
            assert.equal(released, true);

            const { rows: [dbTarget] } = await pool.query(
                'SELECT role, email, version FROM public.users WHERE id = $1',
                [target.id]
            );
            assert.equal(dbTarget.role, 'SPG');
            assert.equal(dbTarget.email, target.email);
            assert.equal(String(dbTarget.version), '1');

            const { rows: [dbSess] } = await pool.query(
                'SELECT revoked_at FROM public.user_sessions WHERE id = $1',
                [targetSession.sessionId]
            );
            assert.equal(dbSess.revoked_at, null);

            const { rows: [dbTok] } = await pool.query(
                'SELECT used_at FROM public.account_tokens WHERE id = $1',
                [resetRow.id]
            );
            assert.equal(dbTok.used_at, null);
        } finally {
            process.env.APP_ENV = prevEnv;
            await closeServer(failServer);
        }
    });

    it('race 2 koneksi PostgreSQL (quorum >= 1 SUPERADMIN aktif via advisory lock + pg_blocking_pids): hanya 1 sukses, 1 ditolak 409', async () => {
        const ownerA = await createTestUser({ suffix: 'quorum_a', role: 'SUPERADMIN' });
        const ownerB = await createTestUser({ suffix: 'quorum_b', role: 'SUPERADMIN' });
        const sessionA = await insertActiveSession(ownerA.id);
        const sessionB = await insertActiveSession(ownerB.id);

        const { rows: [preCount] } = await pool.query(
            "SELECT count(*)::int AS total FROM public.users WHERE role = 'SUPERADMIN' AND is_active = true"
        );
        assert.equal(preCount.total, 2, 'Test quorum membutuhkan tepat 2 SUPERADMIN aktif di DB uji');

        const raceAppName = `ak_users_quorum_${randomUUID().slice(0, 8)}`;
        unconfirmedRaceUsers.set(ownerA.id, new Error(`Teardown race (${raceAppName}) belum terkonfirmasi`));
        unconfirmedRaceUsers.set(ownerB.id, new Error(`Teardown race (${raceAppName}) belum terkonfirmasi`));
        const racePool = createRacePool(raceAppName);
        const raceAbort = new AbortController();

        let raceServer = null;
        let patch1Promise = null;
        let patch2Promise = null;
        let patch1Pid = null;
        let patch2Pid = null;
        let lockCount = 0;
        let patch2SettledEarly = false;
        let patch2EarlyStatus = null;

        let markPatch1Locked;
        const patch1LockedPromise = new Promise((resolve) => {
            markPatch1Locked = resolve;
        });

        let releasePatch1 = () => {};
        const patch1GatePromise = new Promise((resolve) => {
            releasePatch1 = resolve;
        });

        const raceDb = {
            query: (sql, params) => racePool.query(sql, params),
            pool: {
                connect: async () => {
                    const realClient = await connectWithTimeout(racePool, 5000, 'koneksi race quorum DB');
                    let backendPid;
                    try {
                        const { rows: [p] } = await waitWithTimeout(
                            realClient.query('SELECT pg_backend_pid() AS pid'),
                            2000,
                            'pg_backend_pid race quorum'
                        );
                        backendPid = p.pid;
                    } catch (err) {
                        realClient.release(err);
                        throw err;
                    }

                    return {
                        query: async (sql, params) => {
                            if (typeof sql === 'string' && sql.includes('pg_advisory_xact_lock')) {
                                lockCount += 1;
                                if (lockCount === 1) {
                                    patch1Pid = backendPid;
                                    const result = await realClient.query(sql, params);
                                    markPatch1Locked();
                                    await patch1GatePromise;
                                    return result;
                                }
                                patch2Pid = backendPid;
                            }
                            return realClient.query(sql, params);
                        },
                        release: (err) => realClient.release(err),
                    };
                },
            },
        };

        try {
            const raceApp = app.createApp({ db: raceDb });
            await raceApp.init();
            raceServer = http.createServer(raceApp);
            await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));

            const { port } = raceServer.address();
            patch1Promise = fetch(`http://127.0.0.1:${port}/api/v1/users/${ownerA.id}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: sessionA.cookieHeader,
                },
                body: JSON.stringify({ role: 'ADMIN' }),
                signal: raceSignal(raceAbort, 5000),
            });

            await waitWithTimeout(
                Promise.race([
                    patch1LockedPromise,
                    patch1Promise.then((r) => {
                        throw new Error(`patch1 selesai lebih awal dengan status ${r.status}`);
                    }),
                ]),
                5000,
                'patch1 memegang pg_advisory_xact_lock'
            );

            patch2Promise = fetch(`http://127.0.0.1:${port}/api/v1/users/${ownerB.id}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: sessionB.cookieHeader,
                },
                body: JSON.stringify({ is_active: false }),
                signal: raceSignal(raceAbort, 5000),
            });
            patch2Promise.then((r) => {
                patch2SettledEarly = true;
                patch2EarlyStatus = r.status;
            }).catch(() => {
                patch2SettledEarly = true;
            });

            let blockedByPatch1 = false;
            const lockDeadline = Date.now() + 5000;
            while (Date.now() < lockDeadline) {
                if (patch2SettledEarly) {
                    throw new Error(`patch2 selesai lebih awal sebelum terblokir advisory lock (status=${patch2EarlyStatus})`);
                }
                if (patch1Pid !== null && patch2Pid !== null) {
                    const remainingMs = Math.max(100, lockDeadline - Date.now());
                    const { rows } = await waitWithTimeout(
                        pool.query(
                            `SELECT pid
               FROM pg_stat_activity
               WHERE pid = $1::int
                 AND $2::int = ANY(pg_blocking_pids(pid))
                 AND wait_event_type = 'Lock'`,
                            [patch2Pid, patch1Pid]
                        ),
                        remainingMs,
                        'polling pg_stat_activity advisory lock'
                    );
                    if (rows.length > 0) {
                        blockedByPatch1 = true;
                        break;
                    }
                }
                await new Promise((r) => setTimeout(r, 15));
            }
            assert.equal(blockedByPatch1, true, 'patch2Pid harus menunggu pg_advisory_xact_lock milik patch1Pid');

            releasePatch1();

            const [res1, res2] = await waitWithTimeout(
                Promise.all([patch1Promise, patch2Promise]),
                5000,
                'respons race quorum SUPERADMIN'
            );
            assert.deepEqual([res1.status, res2.status].sort((a, b) => a - b), [200, 409]);

            const { rows: [postCount] } = await pool.query(
                "SELECT count(*)::int AS total FROM public.users WHERE role = 'SUPERADMIN' AND is_active = true"
            );
            assert.equal(postCount.total, 1, 'Tepat satu SUPERADMIN aktif harus tersisa di DB');
        } finally {
            releasePatch1();
            await teardownRaceTest({
                requests: [patch1Promise, patch2Promise],
                abortController: raceAbort,
                racePool,
                raceAppName,
                raceServer,
                userIds: [ownerA.id, ownerB.id],
                unconfirmedRaceUsers,
            });
        }
    });

    it('race 2 koneksi PostgreSQL (PATCH /users/:id nonaktifkan FOR UPDATE vs login FOR SHARE via pg_blocking_pids): login ditolak 401 dan 0 sesi baru', async () => {
        const owner = await createTestUser({ suffix: 'deactivate_owner', role: 'SUPERADMIN' });
        const target = await createTestUser({ suffix: 'deactivate_target', role: 'SPG', isActive: true });
        const ownerSession = await insertActiveSession(owner.id);

        const raceAppName = `ak_users_deact_${randomUUID().slice(0, 8)}`;
        unconfirmedRaceUsers.set(owner.id, new Error(`Teardown race (${raceAppName}) belum terkonfirmasi`));
        unconfirmedRaceUsers.set(target.id, new Error(`Teardown race (${raceAppName}) belum terkonfirmasi`));
        const racePool = createRacePool(raceAppName);
        const raceAbort = new AbortController();

        let raceServer = null;
        let patchPromise = null;
        let loginPromise = null;
        let patchPid = null;
        let loginPid = null;
        let forShareStarted = false;
        let loginSettledEarly = false;
        let loginEarlyStatus = null;

        let markPatchLocked;
        const patchLockedPromise = new Promise((resolve) => {
            markPatchLocked = resolve;
        });

        let releasePatch = () => {};
        const patchGatePromise = new Promise((resolve) => {
            releasePatch = resolve;
        });

        const raceDb = {
            query: (sql, params) => racePool.query(sql, params),
            pool: {
                connect: async () => {
                    const realClient = await connectWithTimeout(racePool, 5000, 'koneksi race deactivate DB');
                    let backendPid;
                    try {
                        const { rows: [p] } = await waitWithTimeout(
                            realClient.query('SELECT pg_backend_pid() AS pid'),
                            2000,
                            'pg_backend_pid race deactivate'
                        );
                        backendPid = p.pid;
                    } catch (err) {
                        realClient.release(err);
                        throw err;
                    }

                    return {
                        query: async (sql, params) => {
                            if (typeof sql === 'string' && sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                patchPid = backendPid;
                                const result = await realClient.query(sql, params);
                                markPatchLocked();
                                await patchGatePromise;
                                return result;
                            }
                            if (typeof sql === 'string' && sql.includes('FOR SHARE') && typeof params?.[0] === 'string' && params[0] === target.id) {
                                loginPid = backendPid;
                                forShareStarted = true;
                            }
                            return realClient.query(sql, params);
                        },
                        release: (err) => realClient.release(err),
                    };
                },
            },
        };

        try {
            const raceApp = app.createApp({ db: raceDb });
            await raceApp.init();
            raceServer = http.createServer(raceApp);
            await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));

            const { port } = raceServer.address();
            patchPromise = fetch(`http://127.0.0.1:${port}/api/v1/users/${target.id}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({ is_active: false }),
                signal: raceSignal(raceAbort, 5000),
            });

            await waitWithTimeout(
                Promise.race([
                    patchLockedPromise,
                    patchPromise.then((r) => {
                        throw new Error(`PATCH selesai lebih awal dengan status ${r.status}`);
                    }),
                ]),
                5000,
                'PATCH mencapai FOR UPDATE target'
            );

            loginPromise = fetch(`http://127.0.0.1:${port}/api/v1/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({ identifier: target.username, password: target.plainPassword }),
                signal: raceSignal(raceAbort, 5000),
            });
            loginPromise.then((r) => {
                loginSettledEarly = true;
                loginEarlyStatus = r.status;
            }).catch(() => {
                loginSettledEarly = true;
            });

            let blockedByPatch = false;
            const lockDeadline = Date.now() + 5000;
            while (Date.now() < lockDeadline) {
                if (loginSettledEarly) {
                    throw new Error(`login selesai lebih awal sebelum terblokir lock (status=${loginEarlyStatus})`);
                }
                if (patchPid !== null && loginPid !== null && forShareStarted) {
                    const remainingMs = Math.max(100, lockDeadline - Date.now());
                    const { rows } = await waitWithTimeout(
                        pool.query(
                            `SELECT pid
               FROM pg_stat_activity
               WHERE pid = $1::int
                 AND $2::int = ANY(pg_blocking_pids(pid))
                 AND query ILIKE '%FOR SHARE%'`,
                            [loginPid, patchPid]
                        ),
                        remainingMs,
                        'polling pg_stat_activity login FOR SHARE'
                    );
                    if (rows.length > 0) {
                        blockedByPatch = true;
                        break;
                    }
                }
                await new Promise((r) => setTimeout(r, 15));
            }
            assert.equal(blockedByPatch, true, 'loginPid harus menunggu FOR UPDATE milik PATCH');

            releasePatch();

            const [patchRes, loginRes] = await waitWithTimeout(
                Promise.all([patchPromise, loginPromise]),
                5000,
                'respons race PATCH vs login'
            );
            assert.equal(patchRes.status, 200);
            assert.equal(loginRes.status, 401);
            assert.equal(loginRes.headers.get('set-cookie'), null);

            const { rows: [sessionCount] } = await pool.query(
                'SELECT count(*)::int AS total FROM public.user_sessions WHERE user_id = $1',
                [target.id]
            );
            assert.equal(sessionCount.total, 0);
        } finally {
            releasePatch();
            await teardownRaceTest({
                requests: [patchPromise, loginPromise],
                abortController: raceAbort,
                racePool,
                raceAppName,
                raceServer,
                userIds: [owner.id, target.id],
                unconfirmedRaceUsers,
            });
        }
    });

    it('race POST /api/v1/users vs logout actor paralel saat Argon2: createUser tertolak 401 dan 0 user baru tersimpan', async () => {
        const owner = await createTestUser({ suffix: 'race_create_owner', role: 'SUPERADMIN' });
        const ownerSession = await insertActiveSession(owner.id);

        const raceAppName = `ak_users_create_${randomUUID().slice(0, 8)}`;
        unconfirmedRaceUsers.set(owner.id, new Error(`Teardown race (${raceAppName}) belum terkonfirmasi`));
        const racePool = createRacePool(raceAppName);
        const raceAbort = new AbortController();

        let raceServer = null;
        let createPromise = null;
        let logoutPromise = null;
        let pauseOnHash = false;

        let markHashStarted;
        const hashStartedPromise = new Promise((resolve) => {
            markHashStarted = resolve;
        });
        let releaseHash = () => {};
        const hashGatePromise = new Promise((resolve) => {
            releaseHash = resolve;
        });

        const raceDb = {
            query: (sql, params) => racePool.query(sql, params),
            pool: racePool,
        };

        const racePasswordUtil = {
            verifyPassword: () => Promise.resolve(false),
            hashPassword: async (plain) => {
                if (pauseOnHash) {
                    markHashStarted();
                    await hashGatePromise;
                }
                return hashPassword(plain);
            },
        };

        const abortedUsername = `${TEST_PREFIX}_never_created`;
        createdUsernames.add(abortedUsername.toLowerCase());
        unconfirmedRaceUsernames.set(
            abortedUsername.toLowerCase(),
            new Error(`Teardown race (${raceAppName}) belum terkonfirmasi`)
        );

        try {
            const raceApp = app.createApp({ db: raceDb, passwordUtil: racePasswordUtil });
            await raceApp.init();
            pauseOnHash = true;

            raceServer = http.createServer(raceApp);
            await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));

            const { port } = raceServer.address();
            createPromise = fetch(`http://127.0.0.1:${port}/api/v1/users`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: ownerSession.cookieHeader,
                },
                body: JSON.stringify({
                    full_name: 'Never Created',
                    username: abortedUsername,
                    email: `${abortedUsername}@example.test`,
                    phone_number: '081234567890',
                    address: 'Jl. Batal',
                    role: 'SPG',
                    temporary_password: 'TempPassword123!',
                }),
                signal: raceSignal(raceAbort, 5000),
            });

            await waitWithTimeout(
                Promise.race([
                    hashStartedPromise,
                    createPromise.then((r) => {
                        throw new Error(`POST /users selesai lebih awal dengan status ${r.status}`);
                    }),
                ]),
                5000,
                'POST /users mencapai hashPassword'
            );

            logoutPromise = fetch(`http://127.0.0.1:${port}/api/v1/auth/logout`, {
                method: 'POST',
                headers: { Origin: ORIGIN, Cookie: ownerSession.cookieHeader },
                signal: raceSignal(raceAbort, 5000),
            });
            const logoutRes = await waitWithTimeout(logoutPromise, 5000, 'respons logout actor');
            assert.equal(logoutRes.status, 200);

            releaseHash();

            const createRes = await waitWithTimeout(createPromise, 5000, 'respons POST /users');
            assert.equal(createRes.status, 401);

            const { rows: [countRow] } = await pool.query(
                'SELECT count(*)::int AS total FROM public.users WHERE username = $1',
                [abortedUsername]
            );
            assert.equal(countRow.total, 0);
        } finally {
            releaseHash();
            await teardownRaceTest({
                requests: [createPromise, logoutPromise],
                abortController: raceAbort,
                racePool,
                raceAppName,
                raceServer,
                userIds: [owner.id],
                usernames: [abortedUsername.toLowerCase()],
                unconfirmedRaceUsers,
                unconfirmedRaceUsernames,
            });
        }
    });
});
