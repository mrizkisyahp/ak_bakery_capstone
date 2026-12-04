const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const app = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { hashPassword, verifyPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');
const { startTestServer, pool } = require('../helpers/testServer');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_cp_${Date.now()}`;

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
    userId,
    unconfirmedRaceUsers,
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

    if (userId && unconfirmedRaceUsers) {
        if (dbConfirmed) {
            unconfirmedRaceUsers.delete(userId);
        } else {
            unconfirmedRaceUsers.set(
                userId,
                dbTeardownErr || new Error(`Teardown race (${raceAppName}) tidak terkonfirmasi`)
            );
        }
    }

    if (dbTeardownErr) {
        throw dbTeardownErr;
    }
    if (closeErr) {
        throw closeErr;
    }
}

function extractCookiePair(setCookieHeader, name) {
    assert.ok(setCookieHeader, 'Set-Cookie header wajib ada');
    const prefix = `${name}=`;
    const firstPart = setCookieHeader.split(';', 1)[0];
    assert.ok(firstPart.startsWith(prefix), `Cookie ${name} tidak ditemukan di Set-Cookie: ${setCookieHeader}`);
    const rawToken = firstPart.slice(prefix.length);
    return { rawToken, cookieHeader: `${name}=${rawToken}` };
}

describe('Integration: Auth Slice 2 (POST /api/v1/auth/change-password)', () => {
    let ctx;
    const createdUserIds = [];
    const unconfirmedRaceUsers = new Map();

    async function createTestUser({
        suffix,
        password = 'PasswordAwal123!',
        role = 'SPG',
        isActive = true,
        mustChangePassword = true,
    }) {
        const username = `${TEST_PREFIX}_${suffix}`;
        const email = `${TEST_PREFIX}_${suffix}@example.test`;
        const hashed = await hashPassword(password);

        const { rows: [user] } = await pool.query(
            `INSERT INTO public.users (
         full_name, username, email, password, phone_number, address, role, is_active, must_change_password
       )
       VALUES ($1, $2, $3, $4, '08123456789', 'Jl. Uji No. 2', $5, $6, $7)
       RETURNING id, username, email, role, is_active, must_change_password, version`,
            [`User ${suffix}`, username, email, hashed, role, isActive, mustChangePassword]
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

    before(async () => {
        const customApp = app.createApp({
            onConfigureRoutes: (targetApp, { authMiddleware }) => {
                targetApp.get('/api/v1/test-protected', authMiddleware.requireAuth(), (req, res) => {
                    res.status(200).json({ status: 'success', data: { ok: true } });
                });
            },
        });
        ctx = await startTestServer(customApp);
        ctx.app = customApp;
    });

    beforeEach(() => {
        ctx.app.locals.loginRateLimiter.reset();
        ctx.app.locals.changePasswordRateLimiter.reset();
    });

    after(async () => {
        let unconfirmedError = null;
        try {
            const cleanupIds = createdUserIds.filter((id) => !unconfirmedRaceUsers.has(id));
            if (cleanupIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.audit_logs
           WHERE actor_id = ANY($1::uuid[])
              OR (entity_type = 'USER' AND entity_id = ANY($1::uuid[]))`,
                    [cleanupIds]
                );
                await pool.query('DELETE FROM public.account_tokens WHERE user_id = ANY($1::uuid[])', [cleanupIds]);
                await pool.query('DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])', [cleanupIds]);
                await pool.query('DELETE FROM public.users WHERE id = ANY($1::uuid[])', [cleanupIds]);
            }
            if (unconfirmedRaceUsers.size > 0) {
                const details = [...unconfirmedRaceUsers.entries()]
                    .map(([id, err]) => `${id}: ${err.message}`)
                    .join('; ');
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

    it('happy path: membuka must_change_password, rotasi cookie, cabut semua sesi lain, invalidasi PASSWORD_RESET token, dan tolak password lama', async () => {
        const user = await createTestUser({ suffix: 'happy', mustChangePassword: true });
        const newPassword = 'PasswordBaruKuat456!';

        const resetTokenHash = hashToken(generateToken());
        const { rows: [resetTokenRow] } = await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() + interval '30 minutes')
       RETURNING id`,
            [user.id, user.email, resetTokenHash]
        );

        const login1 = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({ identifier: user.username, password: user.plainPassword }),
        });
        assert.equal(login1.status, 200);
        const device1 = extractCookiePair(login1.headers.get('set-cookie'), process.env.SESSION_COOKIE_NAME);

        const login2 = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({ identifier: user.email, password: user.plainPassword }),
        });
        assert.equal(login2.status, 200);
        const device2 = extractCookiePair(login2.headers.get('set-cookie'), process.env.SESSION_COOKIE_NAME);

        const beforeProtected = await fetch(`${ctx.baseUrl}/api/v1/test-protected`, {
            headers: { Cookie: device1.cookieHeader },
        });
        assert.equal(beforeProtected.status, 403);

        const cpRes = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: device1.cookieHeader,
            },
            body: JSON.stringify({
                current_password: user.plainPassword,
                new_password: newPassword,
            }),
        });
        const cpBody = await cpRes.json();

        assert.equal(cpRes.status, 200);
        assert.equal(cpRes.headers.get('cache-control'), 'no-store');
        assert.equal(cpRes.headers.get('pragma'), 'no-cache');
        assert.equal(cpBody.status, 'success');
        assert.equal(cpBody.data.user.id, user.id);
        assert.equal(cpBody.data.user.must_change_password, false);
        assert.equal(cpBody.data.user.password, undefined);
        assert.equal(cpBody.data.token, undefined);

        const setCookie = cpRes.headers.get('set-cookie');
        assert.match(setCookie, /HttpOnly/i);
        assert.match(setCookie, /Path=\//i);
        assert.match(setCookie, /SameSite=Lax/i);
        assert.match(setCookie, /Max-Age=604800/i);

        const rotated = extractCookiePair(setCookie, process.env.SESSION_COOKIE_NAME);
        assert.notEqual(rotated.rawToken, device1.rawToken);
        assert.notEqual(rotated.rawToken, device2.rawToken);

        const { rows: [dbUser] } = await pool.query(
            'SELECT password, must_change_password, version FROM public.users WHERE id = $1',
            [user.id]
        );
        assert.equal(String(dbUser.version), '2');
        assert.equal(dbUser.must_change_password, false);
        assert.equal(await verifyPassword(dbUser.password, newPassword), true);

        const { rows: sessions } = await pool.query(
            'SELECT token, revoked_at FROM public.user_sessions WHERE user_id = $1',
            [user.id]
        );
        const activeSessions = sessions.filter((s) => s.revoked_at === null);
        const revokedSessions = sessions.filter((s) => s.revoked_at !== null);
        assert.equal(sessions.length, 3);
        assert.equal(revokedSessions.length, 2);
        assert.equal(activeSessions.length, 1);
        assert.equal(activeSessions[0].token, hashToken(rotated.rawToken));

        const { rows: [dbResetToken] } = await pool.query(
            'SELECT used_at FROM public.account_tokens WHERE id = $1',
            [resetTokenRow.id]
        );
        assert.notEqual(dbResetToken.used_at, null);

        const meOld1 = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, {
            headers: { Cookie: device1.cookieHeader },
        });
        assert.equal(meOld1.status, 401);

        const meOld2 = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, {
            headers: { Cookie: device2.cookieHeader },
        });
        assert.equal(meOld2.status, 401);

        const meRotated = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, {
            headers: { Cookie: rotated.cookieHeader },
        });
        assert.equal(meRotated.status, 200);
        const meRotatedBody = await meRotated.json();
        assert.equal(meRotatedBody.data.user.must_change_password, false);

        const afterProtected = await fetch(`${ctx.baseUrl}/api/v1/test-protected`, {
            headers: { Cookie: rotated.cookieHeader },
        });
        assert.equal(afterProtected.status, 200);

        const oldLogin = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({ identifier: user.username, password: user.plainPassword }),
        });
        assert.equal(oldLogin.status, 401);

        const newLogin = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({ identifier: user.username, password: newPassword }),
        });
        assert.equal(newLogin.status, 200);
    });

    it('atribut Secure muncul di Set-Cookie saat COOKIE_SECURE=true pada change-password', async () => {
        const user = await createTestUser({ suffix: 'secure_cookie', mustChangePassword: true });
        const session = await insertActiveSession(user.id);

        const secureConfig = loadAuthConfig({
            ...process.env,
            APP_ENV: 'production',
            COOKIE_SECURE: 'true',
            COOKIE_SAME_SITE: 'lax',
        });
        const secureApp = app.createApp({ authConfig: secureConfig });
        await secureApp.init();
        const secureServer = http.createServer(secureApp);
        await new Promise((resolve) => secureServer.listen(0, '127.0.0.1', resolve));

        try {
            const { port } = secureServer.address();
            const res = await fetch(`http://127.0.0.1:${port}/api/v1/auth/change-password`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: session.cookieHeader,
                },
                body: JSON.stringify({
                    current_password: user.plainPassword,
                    new_password: 'PasswordBaruSecure123!',
                }),
            });
            assert.equal(res.status, 200);
            assert.match(res.headers.get('set-cookie'), /Secure/i);
        } finally {
            await new Promise((resolve) => secureServer.close(resolve));
        }
    });

    it('guard autentikasi dan Origin/CSRF menolak request tidak sah', async () => {
        const user = await createTestUser({ suffix: 'guards' });
        const session = await insertActiveSession(user.id);

        const noCookie = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({
                current_password: user.plainPassword,
                new_password: 'PasswordBaru123!',
            }),
        });
        assert.equal(noCookie.status, 401);

        // Buktikan body parser 10kb benar-benar dilewati saat autentikasi gagal (tanpa cookie -> 401, bukan 400/413)
        const noCookieMalformed = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: '{"broken":',
        });
        assert.equal(noCookieMalformed.status, 401);

        const noCookieOversized = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({ current_password: 'a', new_password: 'x'.repeat(11 * 1024) }),
        });
        assert.equal(noCookieOversized.status, 401);

        const noOrigin = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: session.cookieHeader },
            body: JSON.stringify({
                current_password: user.plainPassword,
                new_password: 'PasswordBaru123!',
            }),
        });
        assert.equal(noOrigin.status, 403);

        const nullOrigin = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: 'null',
                Referer: `${ORIGIN}/change-password`,
                Cookie: session.cookieHeader,
            },
            body: JSON.stringify({
                current_password: user.plainPassword,
                new_password: 'PasswordBaru123!',
            }),
        });
        assert.equal(nullOrigin.status, 403);

        const badOrigin = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: 'https://evil.example',
                Cookie: session.cookieHeader,
            },
            body: JSON.stringify({
                current_password: user.plainPassword,
                new_password: 'PasswordBaru123!',
            }),
        });
        assert.equal(badOrigin.status, 403);

        // Cabut session via logout, lalu coba change-password -> 401
        const logoutRes = await fetch(`${ctx.baseUrl}/api/v1/auth/logout`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: session.cookieHeader },
        });
        assert.equal(logoutRes.status, 200);

        const revokedRes = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: session.cookieHeader,
            },
            body: JSON.stringify({
                current_password: user.plainPassword,
                new_password: 'PasswordBaru123!',
            }),
        });
        assert.equal(revokedRes.status, 401);
    });

    it('menolak current_password salah (400), input invalid (400), payload > 10kb (413), JSON rusak (400), dan charset tidak didukung (415)', async () => {
        const user = await createTestUser({ suffix: 'validation', mustChangePassword: true });
        const session = await insertActiveSession(user.id);

        // current_password salah -> 400 tanpa cookie, version tetap 1, sesi masih aktif
        const wrongCurrent = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: session.cookieHeader,
            },
            body: JSON.stringify({
                current_password: 'SalahPassword123!',
                new_password: 'PasswordBaru123!',
            }),
        });
        assert.equal(wrongCurrent.status, 400);
        assert.equal(wrongCurrent.headers.get('set-cookie'), null);

        const { rows: [dbUserAfterWrong] } = await pool.query(
            'SELECT version, must_change_password FROM public.users WHERE id = $1',
            [user.id]
        );
        assert.equal(String(dbUserAfterWrong.version), '1');
        assert.equal(dbUserAfterWrong.must_change_password, true);

        const stillActiveMe = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, {
            headers: { Cookie: session.cookieHeader },
        });
        assert.equal(stillActiveMe.status, 200);

        // new_password === current_password -> 400 dan pesan error tidak membocorkan nilai password
        const samePass = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: session.cookieHeader,
            },
            body: JSON.stringify({
                current_password: user.plainPassword,
                new_password: user.plainPassword,
            }),
        });
        const samePassText = await samePass.text();
        assert.equal(samePass.status, 400);
        assert.equal(samePassText.includes(user.plainPassword), false);

        // Kasus Joi invalid
        const invalidBodies = [
            {},
            { current_password: user.plainPassword, new_password: 'short' },
            { current_password: user.plainPassword, new_password: '        ' },
            { current_password: user.plainPassword, new_password: 'Valid\u0000Password1' },
            { current_password: 'old\u0000pass', new_password: 'PasswordBaru123!' },
            { current_password: user.plainPassword, new_password: 'PasswordBaru123!', role: 'SUPERADMIN' },
            { current_password: user.plainPassword, new_password: 'PasswordBaru123!', must_change_password: false },
            { current_password: user.plainPassword, new_password: 'PasswordBaru123!', user_id: randomUUID() },
        ];

        for (const payload of invalidBodies) {
            const res = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: session.cookieHeader,
                },
                body: JSON.stringify(payload),
            });
            assert.equal(res.status, 400, `Harus 400 untuk payload: ${JSON.stringify(payload)}`);
        }

        // POST tanpa body
        const emptyPost = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: session.cookieHeader },
        });
        assert.equal(emptyPost.status, 400);

        // JSON rusak
        const badJson = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: session.cookieHeader,
            },
            body: '{"current_password": "abc",',
        });
        assert.equal(badJson.status, 400);

        // Payload > 10kb
        const bigRes = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: session.cookieHeader,
            },
            body: JSON.stringify({
                current_password: user.plainPassword,
                new_password: 'x'.repeat(11 * 1024),
            }),
        });
        assert.equal(bigRes.status, 413);

        // Charset tidak didukung
        const charsetRes = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json; charset=iso-8859-1',
                Origin: ORIGIN,
                Cookie: session.cookieHeader,
            },
            body: JSON.stringify({
                current_password: user.plainPassword,
                new_password: 'PasswordBaru123!',
            }),
        });
        assert.equal(charsetRes.status, 415);

        // Password dengan UTF-16 unpaired surrogate yang menghasilkan byte UTF-8 identik untuk Argon2 -> 400
        const surrogateUser = await createTestUser({
            suffix: 'surrogate_eq',
            password: 'Password1\uD800',
            mustChangePassword: true,
        });
        const surrogateSession = await insertActiveSession(surrogateUser.id);
        const surrogateRes = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: surrogateSession.cookieHeader,
            },
            body: JSON.stringify({
                current_password: 'Password1\uD800',
                new_password: 'Password1\uD801',
            }),
        });
        assert.equal(surrogateRes.status, 400);
        assert.equal(surrogateRes.headers.get('set-cookie'), null);

        const { rows: [dbSurrogateUser] } = await pool.query(
            'SELECT version, must_change_password FROM public.users WHERE id = $1',
            [surrogateUser.id]
        );
        assert.equal(String(dbSurrogateUser.version), '1');
        assert.equal(dbSurrogateUser.must_change_password, true);
    });

    it('rate limiter: 429 + Retry-After untuk user/IP, dan clearAccountBucket hanya reset bucket user setelah commit', async () => {
        const user = await createTestUser({ suffix: 'ratelimit' });
        const session = await insertActiveSession(user.id);

        const rateConfig = loadAuthConfig({
            ...process.env,
            APP_ENV: 'dev',
            COOKIE_SECURE: 'false',
            AUTH_RATE_LIMIT_MAX: '2',
            AUTH_RATE_LIMIT_IP_MAX: '3',
        });
        const rateApp = app.createApp({ authConfig: rateConfig });
        await rateApp.init();
        const rateServer = http.createServer(rateApp);
        await new Promise((resolve) => rateServer.listen(0, '127.0.0.1', resolve));

        try {
            const { port } = rateServer.address();
            const url = `http://127.0.0.1:${port}/api/v1/auth/change-password`;

            // Percobaan 1 (gagal): user=1, ip=1
            const attempt1 = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: session.cookieHeader,
                },
                body: JSON.stringify({
                    current_password: 'SalahPassword1',
                    new_password: 'PasswordBaru123!',
                }),
            });
            assert.equal(attempt1.status, 400);

            // Percobaan 2 (sukses): user=2 -> di-reset jadi 0, ip=2
            const newPassword = 'PasswordBaruRateLimit1!';
            const attempt2 = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: session.cookieHeader,
                },
                body: JSON.stringify({
                    current_password: user.plainPassword,
                    new_password: newPassword,
                }),
            });
            assert.equal(attempt2.status, 200);
            const rotated = extractCookiePair(
                attempt2.headers.get('set-cookie'),
                process.env.SESSION_COOKIE_NAME
            );

            // Percobaan 3 dengan rotated cookie: lolos user bucket karena baru di-reset, lalu ip=3
            const attempt3 = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: rotated.cookieHeader,
                },
                body: JSON.stringify({
                    current_password: 'SalahPassword2',
                    new_password: 'PasswordBaruRateLimit2!',
                }),
            });
            assert.equal(attempt3.status, 400);

            // Percobaan 4: ditolak 429 oleh bucket IP karena clearAccountBucket tidak mereset IP
            const attempt4 = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: rotated.cookieHeader,
                },
                body: JSON.stringify({
                    current_password: newPassword,
                    new_password: 'PasswordBaruRateLimit3!',
                }),
            });
            assert.equal(attempt4.status, 429);
            assert.ok(Number(attempt4.headers.get('retry-after')) >= 1);

            // Uji bucket user tersendiri (limit per user = 2, limit IP tinggi)
            rateApp.locals.changePasswordRateLimiter.reset();
            const rateUserConfig = loadAuthConfig({
                ...process.env,
                APP_ENV: 'dev',
                COOKIE_SECURE: 'false',
                AUTH_RATE_LIMIT_MAX: '2',
                AUTH_RATE_LIMIT_IP_MAX: '10',
            });
            const rateUserApp = app.createApp({ authConfig: rateUserConfig });
            await rateUserApp.init();
            const rateUserServer = http.createServer(rateUserApp);
            await new Promise((resolve) => rateUserServer.listen(0, '127.0.0.1', resolve));

            try {
                const { port: uPort } = rateUserServer.address();
                const uUrl = `http://127.0.0.1:${uPort}/api/v1/auth/change-password`;
                for (let i = 0; i < 2; i += 1) {
                    const r = await fetch(uUrl, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            Origin: ORIGIN,
                            Cookie: rotated.cookieHeader,
                        },
                        body: JSON.stringify({
                            current_password: 'SalahPassword',
                            new_password: 'PasswordBaruLain1!',
                        }),
                    });
                    assert.equal(r.status, 400);
                }
                const blockedUser = await fetch(uUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        Cookie: rotated.cookieHeader,
                    },
                    body: JSON.stringify({
                        current_password: 'SalahPassword',
                        new_password: 'PasswordBaruLain2!',
                    }),
                });
                assert.equal(blockedUser.status, 429);
                assert.ok(Number(blockedUser.headers.get('retry-after')) >= 1);
            } finally {
                await new Promise((resolve) => rateUserServer.close(resolve));
            }
        } finally {
            await new Promise((resolve) => rateServer.close(resolve));
        }
    });

    it('atomisitas DB: kegagalan INSERT user_sessions di tengah TX me-rollback seluruh perubahan tanpa membocorkan stack', async () => {
        const user = await createTestUser({ suffix: 'rollback', mustChangePassword: true });
        const session = await insertActiveSession(user.id);

        const resetTokenHash = hashToken(generateToken());
        const { rows: [resetRow] } = await pool.query(
            `INSERT INTO public.account_tokens (user_id, purpose, target_email, token, expires_at)
       VALUES ($1, 'PASSWORD_RESET', $2, $3, now() + interval '30 minutes')
       RETURNING id`,
            [user.id, user.email, resetTokenHash]
        );

        let rolledBack = false;
        let released = false;
        let clearCalls = 0;

        const failingDb = {
            query: (sql, params) => pool.query(sql, params),
            pool: {
                connect: async () => {
                    const realClient = await pool.connect();
                    return {
                        query: async (sql, params) => {
                            if (typeof sql === 'string' && sql.includes('INSERT INTO public.user_sessions')) {
                                throw new Error('Simulated DB failure on rotated session INSERT');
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
        const originalClear = failApp.locals.changePasswordRateLimiter.clearAccountBucket;
        failApp.locals.changePasswordRateLimiter.clearAccountBucket = (req) => {
            clearCalls += 1;
            return originalClear(req);
        };
        await failApp.init();

        const failServer = http.createServer(failApp);
        await new Promise((resolve) => failServer.listen(0, '127.0.0.1', resolve));

        const prevEnv = process.env.APP_ENV;
        process.env.APP_ENV = 'production';
        try {
            const { port } = failServer.address();
            const res = await fetch(`http://127.0.0.1:${port}/api/v1/auth/change-password`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: session.cookieHeader,
                },
                body: JSON.stringify({
                    current_password: user.plainPassword,
                    new_password: 'PasswordBaruGagal123!',
                }),
            });
            const body = await res.json();

            assert.equal(res.status, 500);
            assert.equal(body.status, 'error');
            assert.equal(body.message, 'Terjadi kesalahan internal pada server');
            assert.equal(body.stack, undefined);
            assert.equal(res.headers.get('set-cookie'), null);
            assert.equal(clearCalls, 0);
            assert.equal(rolledBack, true);
            assert.equal(released, true);

            const { rows: [dbUser] } = await pool.query(
                'SELECT password, must_change_password, version FROM public.users WHERE id = $1',
                [user.id]
            );
            assert.equal(String(dbUser.version), '1');
            assert.equal(dbUser.must_change_password, true);
            assert.equal(await verifyPassword(dbUser.password, user.plainPassword), true);

            const { rows: [dbSession] } = await pool.query(
                'SELECT revoked_at FROM public.user_sessions WHERE id = $1',
                [session.sessionId]
            );
            assert.equal(dbSession.revoked_at, null);

            const { rows: [dbReset] } = await pool.query(
                'SELECT used_at FROM public.account_tokens WHERE id = $1',
                [resetRow.id]
            );
            assert.equal(dbReset.used_at, null);
        } finally {
            process.env.APP_ENV = prevEnv;
            await new Promise((resolve) => failServer.close(resolve));
        }
    });

    it('race 2 koneksi PostgreSQL (FOR UPDATE vs FOR SHARE via pg_blocking_pids): login paralel password lama ditolak 401 dan 0 sesi lama tersisa', async () => {
        const user = await createTestUser({ suffix: 'pg_race_for_update', mustChangePassword: true });
        const session = await insertActiveSession(user.id);
        const newPassword = 'PasswordBaruRace123!';

        let raceServer = null;
        let cpPromise = null;
        let loginPromise = null;
        let cpPid = null;
        let loginPid = null;
        let forShareStarted = false;
        let loginSettledEarly = false;
        let loginEarlyStatus = null;
        const raceAppName = `ak_race_lock_${randomUUID().slice(0, 8)}`;
        unconfirmedRaceUsers.set(user.id, new Error(`Teardown race (${raceAppName}) belum terkonfirmasi`));
        const racePool = createRacePool(raceAppName);
        const raceAbort = new AbortController();

        let markCpLocked;
        const cpLockedPromise = new Promise((resolve) => {
            markCpLocked = resolve;
        });

        let releaseCpTx = () => {};
        const cpGatePromise = new Promise((resolve) => {
            releaseCpTx = resolve;
        });

        const raceDb = {
            query: (sql, params) => racePool.query(sql, params),
            pool: {
                connect: async () => {
                    const realClient = await connectWithTimeout(racePool, 5000, 'koneksi race DB');
                    let backendPid;
                    try {
                        const { rows: [p] } = await waitWithTimeout(
                            realClient.query('SELECT pg_backend_pid() AS pid'),
                            2000,
                            'pg_backend_pid race'
                        );
                        backendPid = p.pid;
                    } catch (err) {
                        realClient.release(err);
                        throw err;
                    }

                    return {
                        query: async (sql, params) => {
                            if (typeof sql === 'string' && sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                cpPid = backendPid;
                                const result = await realClient.query(sql, params);
                                markCpLocked();
                                await cpGatePromise;
                                return result;
                            }
                            if (typeof sql === 'string' && sql.includes('FOR SHARE')) {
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
            cpPromise = fetch(`http://127.0.0.1:${port}/api/v1/auth/change-password`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: session.cookieHeader,
                },
                body: JSON.stringify({
                    current_password: user.plainPassword,
                    new_password: newPassword,
                }),
                signal: raceSignal(raceAbort, 5000),
            });

            await waitWithTimeout(
                Promise.race([
                    cpLockedPromise,
                    cpPromise.then((r) => {
                        throw new Error(`change-password selesai lebih awal dengan status ${r.status}`);
                    }),
                ]),
                5000,
                'change-password mencapai FOR UPDATE'
            );

            loginPromise = fetch(`http://127.0.0.1:${port}/api/v1/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({
                    identifier: user.username,
                    password: user.plainPassword,
                }),
                signal: raceSignal(raceAbort, 5000),
            });
            loginPromise.then((r) => {
                loginSettledEarly = true;
                loginEarlyStatus = r.status;
            }).catch(() => {
                loginSettledEarly = true;
            });

            let blockedByCp = false;
            const deadline = Date.now() + 5000;
            while (Date.now() < deadline) {
                if (loginSettledEarly) {
                    throw new Error(`login selesai lebih awal sebelum terblokir lock (status=${loginEarlyStatus})`);
                }
                if (cpPid !== null && loginPid !== null && forShareStarted) {
                    const remainingMs = Math.max(100, deadline - Date.now());
                    const { rows } = await waitWithTimeout(
                        pool.query(
                            `SELECT pid
               FROM pg_stat_activity
               WHERE pid = $1::int
                 AND $2::int = ANY(pg_blocking_pids(pid))
                 AND query ILIKE '%FOR SHARE%'`,
                            [loginPid, cpPid]
                        ),
                        remainingMs,
                        'polling pg_stat_activity login FOR SHARE'
                    );
                    if (rows.length > 0) {
                        blockedByCp = true;
                        break;
                    }
                }
                await new Promise((r) => setTimeout(r, 15));
            }
            assert.equal(
                blockedByCp,
                true,
                'Koneksi login (loginPid) harus menunggu row lock FOR UPDATE milik change-password (cpPid)'
            );

            releaseCpTx();

            const [cpRes, loginRes] = await waitWithTimeout(
                Promise.all([cpPromise, loginPromise]),
                5000,
                'respons race change-password vs login'
            );
            assert.equal(cpRes.status, 200);
            const rotated = extractCookiePair(cpRes.headers.get('set-cookie'), process.env.SESSION_COOKIE_NAME);

            assert.equal(loginRes.status, 401);
            assert.equal(loginRes.headers.get('set-cookie'), null);

            const { rows: activeSessions } = await pool.query(
                'SELECT token FROM public.user_sessions WHERE user_id = $1 AND revoked_at IS NULL',
                [user.id]
            );
            assert.equal(activeSessions.length, 1);
            assert.equal(activeSessions[0].token, hashToken(rotated.rawToken));
        } finally {
            releaseCpTx();
            await teardownRaceTest({
                requests: [cpPromise, loginPromise],
                abortController: raceAbort,
                racePool,
                raceAppName,
                raceServer,
                userId: user.id,
                unconfirmedRaceUsers,
            });
        }
    });

    it('race change-password vs logout paralel saat Argon2: change-password tertolak 401 dan password tetap tidak berubah', async () => {
        const user = await createTestUser({ suffix: 'race_logout', mustChangePassword: true });
        const session = await insertActiveSession(user.id);

        let raceServer = null;
        let cpPromise = null;
        let logoutPromise = null;
        let pauseOnHash = false;
        const raceAppName = `ak_race_logout_${randomUUID().slice(0, 8)}`;
        unconfirmedRaceUsers.set(user.id, new Error(`Teardown race (${raceAppName}) belum terkonfirmasi`));
        const racePool = createRacePool(raceAppName);
        const raceAbort = new AbortController();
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
            verifyPassword,
            hashPassword: async (plain) => {
                if (pauseOnHash) {
                    markHashStarted();
                    await hashGatePromise;
                }
                return hashPassword(plain);
            },
        };

        try {
            const raceApp = app.createApp({ db: raceDb, passwordUtil: racePasswordUtil });
            await raceApp.init();
            pauseOnHash = true;

            raceServer = http.createServer(raceApp);
            await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));

            const { port } = raceServer.address();
            cpPromise = fetch(`http://127.0.0.1:${port}/api/v1/auth/change-password`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: session.cookieHeader,
                },
                body: JSON.stringify({
                    current_password: user.plainPassword,
                    new_password: 'PasswordBaruSetelahLogout1!',
                }),
                signal: raceSignal(raceAbort, 5000),
            });

            await waitWithTimeout(
                Promise.race([
                    hashStartedPromise,
                    cpPromise.then((r) => {
                        throw new Error(`change-password selesai lebih awal dengan status ${r.status}`);
                    }),
                ]),
                5000,
                'change-password mencapai hashPassword'
            );

            logoutPromise = fetch(`http://127.0.0.1:${port}/api/v1/auth/logout`, {
                method: 'POST',
                headers: { Origin: ORIGIN, Cookie: session.cookieHeader },
                signal: raceSignal(raceAbort, 5000),
            });
            const logoutRes = await waitWithTimeout(logoutPromise, 5000, 'respons logout paralel');
            assert.equal(logoutRes.status, 200);

            releaseHash();

            const cpRes = await waitWithTimeout(cpPromise, 5000, 'respons change-password');
            assert.equal(cpRes.status, 401);
            assert.equal(cpRes.headers.get('set-cookie'), null);

            const { rows: [dbUser] } = await pool.query(
                'SELECT password, must_change_password, version FROM public.users WHERE id = $1',
                [user.id]
            );
            assert.equal(String(dbUser.version), '1');
            assert.equal(dbUser.must_change_password, true);
            assert.equal(await verifyPassword(dbUser.password, user.plainPassword), true);

            const { rows: activeSessions } = await pool.query(
                'SELECT id FROM public.user_sessions WHERE user_id = $1 AND revoked_at IS NULL',
                [user.id]
            );
            assert.equal(activeSessions.length, 0);
        } finally {
            releaseHash();
            await teardownRaceTest({
                requests: [cpPromise, logoutPromise],
                abortController: raceAbort,
                racePool,
                raceAppName,
                raceServer,
                userId: user.id,
                unconfirmedRaceUsers,
            });
        }
    });

    it('session yang kedaluwarsa saat menunggu lock FOR UPDATE ditolak 401 oleh clock_timestamp() tanpa rotasi', async () => {
        const user = await createTestUser({ suffix: 'expiry_while_locked', mustChangePassword: true });
        const rawToken = generateToken();
        const tokenHash = hashToken(rawToken);
        const cookieHeader = `${process.env.SESSION_COOKIE_NAME}=${rawToken}`;

        let txClient = null;
        let committed = false;
        let raceServer = null;
        let cpPromise = null;
        let cpPid = null;
        let forUpdateStarted = false;
        let cpSettledEarly = false;
        let earlyStatus = null;
        const raceAppName = `ak_race_expiry_${randomUUID().slice(0, 8)}`;
        unconfirmedRaceUsers.set(user.id, new Error(`Teardown race (${raceAppName}) belum terkonfirmasi`));
        const racePool = createRacePool(raceAppName);
        const raceAbort = new AbortController();

        const raceDb = {
            query: (sql, params) => racePool.query(sql, params),
            pool: {
                connect: async () => {
                    const realClient = await connectWithTimeout(racePool, 5000, 'koneksi race DB');
                    let backendPid;
                    try {
                        const { rows: [p] } = await waitWithTimeout(
                            realClient.query('SELECT pg_backend_pid() AS pid'),
                            2000,
                            'pg_backend_pid race'
                        );
                        backendPid = p.pid;
                    } catch (err) {
                        realClient.release(err);
                        throw err;
                    }

                    return {
                        query: (sql, params) => {
                            if (typeof sql === 'string' && sql.includes('FROM public.users') && sql.includes('FOR UPDATE')) {
                                cpPid = backendPid;
                                forUpdateStarted = true;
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

            txClient = await connectWithTimeout(racePool, 5000, 'koneksi txClient');
            const { rows: [pidRow] } = await waitWithTimeout(
                txClient.query('SELECT pg_backend_pid() AS pid'),
                2000,
                'pg_backend_pid txClient'
            );
            const txPid = pidRow.pid;

            await waitWithTimeout(
                txClient.query('BEGIN ISOLATION LEVEL READ COMMITTED'),
                2000,
                'BEGIN txClient'
            );

            // Insert session bertempo singkat tepat sebelum txClient mengunci users (hindari konflik FK FOR KEY SHARE)
            const { rows: [shortSession] } = await waitWithTimeout(
                pool.query(
                    `INSERT INTO public.user_sessions (user_id, token, expires_at)
           VALUES ($1, $2, now() + interval '1800 milliseconds')
           RETURNING id, expires_at`,
                    [user.id, tokenHash]
                ),
                2000,
                'insert shortSession'
            );

            await waitWithTimeout(
                txClient.query('SELECT id FROM public.users WHERE id = $1 FOR UPDATE', [user.id]),
                2000,
                'FOR UPDATE txClient'
            );

            const { port } = raceServer.address();
            cpPromise = fetch(`http://127.0.0.1:${port}/api/v1/auth/change-password`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: cookieHeader,
                },
                body: JSON.stringify({
                    current_password: user.plainPassword,
                    new_password: 'PasswordBaruExpiredLock1!',
                }),
                signal: raceSignal(raceAbort, 5000),
            });
            cpPromise.then((r) => {
                cpSettledEarly = true;
                earlyStatus = r.status;
            }).catch(() => {
                cpSettledEarly = true;
            });

            let blockedByTx = false;
            let startedBeforeExpiry = false;
            const lockDeadline = Date.now() + 5000;
            while (Date.now() < lockDeadline) {
                if (cpSettledEarly) {
                    throw new Error(`change-password selesai lebih awal sebelum lock diperoleh (status=${earlyStatus})`);
                }
                if (cpPid !== null && forUpdateStarted) {
                    const remainingMs = Math.max(100, lockDeadline - Date.now());
                    const { rows } = await waitWithTimeout(
                        pool.query(
                            `SELECT pid, (xact_start < $3::timestamptz) AS started_before_expiry
               FROM pg_stat_activity
               WHERE pid = $1::int
                 AND $2::int = ANY(pg_blocking_pids(pid))
                 AND query ILIKE '%FOR UPDATE%'`,
                            [cpPid, txPid, shortSession.expires_at]
                        ),
                        remainingMs,
                        'polling pg_stat_activity lock FOR UPDATE & xact_start'
                    );
                    if (rows.length > 0) {
                        blockedByTx = true;
                        startedBeforeExpiry = rows[0].started_before_expiry === true;
                        break;
                    }
                }
                await new Promise((r) => setTimeout(r, 15));
            }
            assert.equal(blockedByTx, true, 'change-password (cpPid) harus menunggu lock FOR UPDATE milik txClient');
            assert.equal(
                startedBeforeExpiry,
                true,
                'Transaksi change-password (xact_start) wajib dimulai sebelum expires_at agar membuktikan evaluasi clock_timestamp(), bukan now()'
            );

            // Tunggu sampai waktu aktual PostgreSQL melewati expires_at sesi
            let expiredOnDb = false;
            const expiryDeadline = Date.now() + 5000;
            while (Date.now() < expiryDeadline) {
                const remainingMs = Math.max(100, expiryDeadline - Date.now());
                const { rows: [expRow] } = await waitWithTimeout(
                    pool.query(
                        'SELECT (clock_timestamp() > $1::timestamptz) AS expired',
                        [shortSession.expires_at]
                    ),
                    remainingMs,
                    'polling clock_timestamp expiry'
                );
                if (expRow.expired) {
                    expiredOnDb = true;
                    break;
                }
                await new Promise((r) => setTimeout(r, 50));
            }
            assert.equal(expiredOnDb, true, 'Session harus benar-benar melewati expires_at sebelum COMMIT txClient');

            await waitWithTimeout(txClient.query('COMMIT'), 2000, 'COMMIT txClient');
            committed = true;

            const cpRes = await waitWithTimeout(cpPromise, 5000, 'respons change-password setelah expired');
            assert.equal(cpRes.status, 401);
            assert.equal(cpRes.headers.get('set-cookie'), null);

            const { rows: [dbUser] } = await pool.query(
                'SELECT password, must_change_password, version FROM public.users WHERE id = $1',
                [user.id]
            );
            assert.equal(String(dbUser.version), '1');
            assert.equal(dbUser.must_change_password, true);
            assert.equal(await verifyPassword(dbUser.password, user.plainPassword), true);

            const { rows: allSessions } = await pool.query(
                'SELECT id, revoked_at FROM public.user_sessions WHERE user_id = $1',
                [user.id]
            );
            assert.equal(allSessions.length, 1);
            assert.equal(allSessions[0].id, shortSession.id);
        } finally {
            try {
                if (txClient) {
                    let rollbackErr;
                    if (!committed) {
                        try {
                            await waitWithTimeout(txClient.query('ROLLBACK'), 2000, 'ROLLBACK txClient');
                        } catch (err) {
                            rollbackErr = err;
                        }
                    }
                    txClient.release(rollbackErr);
                }
            } finally {
                await teardownRaceTest({
                    requests: [cpPromise],
                    abortController: raceAbort,
                    racePool,
                    raceAppName,
                    raceServer,
                    userId: user.id,
                    unconfirmedRaceUsers,
                });
            }
        }
    });
});
