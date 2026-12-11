const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');

const { startTestServer, pool } = require('../helpers/testServer');

const app = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { hashPassword, verifyPassword } = require('../../src/utils/password.util');
const { hashToken } = require('../../src/utils/token.util');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_auth_${Date.now()}`;

function extractCookiePair(setCookieHeader, name) {
    assert.ok(setCookieHeader, 'Set-Cookie header wajib ada');
    const prefix = `${name}=`;
    const firstPart = setCookieHeader.split(';', 1)[0];
    assert.ok(firstPart.startsWith(prefix), `Cookie ${name} tidak ditemukan di Set-Cookie: ${setCookieHeader}`);
    const rawToken = firstPart.slice(prefix.length);
    return { rawToken, cookieHeader: `${name}=${rawToken}` };
}

describe('Integration: Auth Slice 1 (login, me, logout, security)', () => {
    let ctx;
    const createdUserIds = [];

    async function createTestUser({
        suffix,
        password = 'PasswordKuat123!',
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
       VALUES ($1, $2, $3, $4, '08123456789', 'Jl. Uji No. 1', $5, $6, $7)
       RETURNING id, username, email, role, is_active, must_change_password, version`,
            [`User ${suffix}`, username, email, hashed, role, isActive, mustChangePassword]
        );

        createdUserIds.push(user.id);
        return { ...user, plainPassword: password };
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
    });

    after(async () => {
        try {
            if (createdUserIds.length > 0) {
                await pool.query(
                    `DELETE FROM public.audit_logs
           WHERE actor_id = ANY($1::uuid[])
              OR (entity_type = 'USER' AND entity_id = ANY($1::uuid[]))`,
                    [createdUserIds]
                );
                await pool.query('DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])', [createdUserIds]);
                await pool.query('DELETE FROM public.users WHERE id = ANY($1::uuid[])', [createdUserIds]);
            }
        } finally {
            try {
                if (ctx) await ctx.close();
            } finally {
                await pool.end();
            }
        }
    });

    it('login via username & email case-insensitive sukses, cookie HttpOnly/SameSite/Path/Max-Age valid, DB simpan hash', async () => {
        const user = await createTestUser({ suffix: 'valid', mustChangePassword: true });

        const res = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({
                identifier: `  ${user.username.toUpperCase()}  `,
                password: user.plainPassword,
            }),
        });
        const body = await res.json();

        assert.equal(res.status, 200);
        assert.equal(res.headers.get('cache-control'), 'no-store');
        assert.equal(body.status, 'success');
        assert.equal(body.data.user.id, user.id);
        assert.equal(body.data.user.password, undefined);
        assert.equal(body.data.token, undefined);

        const setCookie = res.headers.get('set-cookie');
        assert.match(setCookie, /HttpOnly/i);
        assert.match(setCookie, /Path=\//i);
        assert.match(setCookie, /SameSite=Lax/i);
        assert.match(setCookie, /Max-Age=604800/i);

        const { rawToken, cookieHeader } = extractCookiePair(setCookie, process.env.SESSION_COOKIE_NAME);
        const { rows: [sessionRow] } = await pool.query(
            'SELECT token, expires_at, created_at, revoked_at FROM public.user_sessions WHERE user_id = $1',
            [user.id]
        );

        assert.equal(sessionRow.token, hashToken(rawToken));
        assert.notEqual(sessionRow.token, rawToken);
        assert.equal(sessionRow.revoked_at, null);
        const ttlDiffMs = new Date(sessionRow.expires_at) - new Date(sessionRow.created_at);
        assert.ok(Math.abs(ttlDiffMs - 7 * 24 * 60 * 60 * 1000) < 5000);

        // Login kedua via email case-insensitive -> 2 sesi terpisah
        const res2 = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({
                identifier: user.email.toUpperCase(),
                password: user.plainPassword,
            }),
        });
        assert.equal(res2.status, 200);
        const { cookieHeader: cookie2 } = extractCookiePair(
            res2.headers.get('set-cookie'),
            process.env.SESSION_COOKIE_NAME
        );

        // Logout sesi 1 tidak mencabut sesi 2
        const logoutRes = await fetch(`${ctx.baseUrl}/api/v1/auth/logout`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: cookieHeader },
        });
        assert.equal(logoutRes.status, 200);
        assert.match(logoutRes.headers.get('set-cookie'), /Max-Age=0|Expires=/i);

        const me1 = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, { headers: { Cookie: cookieHeader } });
        assert.equal(me1.status, 401);

        const me2 = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, { headers: { Cookie: cookie2 } });
        assert.equal(me2.status, 200);
    });

    it('atribut Secure muncul di Set-Cookie saat COOKIE_SECURE=true', async () => {
        const user = await createTestUser({ suffix: 'secure_cookie' });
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
            const res = await fetch(`http://127.0.0.1:${port}/api/v1/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({ identifier: user.username, password: user.plainPassword }),
            });
            assert.equal(res.status, 200);
            assert.match(res.headers.get('set-cookie'), /Secure/i);
        } finally {
            await new Promise((resolve) => secureServer.close(resolve));
        }
    });

    it('menolak input kosong, field asing, dan batas panjang identifier/password dengan 400', async () => {
        const cases = [
            {},
            { identifier: '   ', password: 'abc' },
            { identifier: 'abc', password: 'abc', role: 'SUPERADMIN' },
            { identifier: 'a'.repeat(255), password: 'abc' },
            { identifier: 'abc', password: 'p'.repeat(129) },
            { identifier: 'abc\u0000', password: 'abc' },
            { identifier: 'abc', password: 'abc\u0000' },
        ];

        for (const payload of cases) {
            const res = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify(payload),
            });
            assert.equal(res.status, 400);
        }
    });

    it('user tidak ada dan password salah mengembalikan 401 dengan pesan identik', async () => {
        const user = await createTestUser({ suffix: 'wrongpw' });

        const r1 = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({ identifier: 'tidak_pernah_ada_xyz', password: 'PasswordKuat123!' }),
        });
        const b1 = await r1.json();

        const r2 = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({ identifier: user.username, password: 'SalahBanget!' }),
        });
        const b2 = await r2.json();

        assert.equal(r1.status, 401);
        assert.equal(r2.status, 401);
        assert.equal(b1.message, b2.message);
    });

    it('akun nonaktif ditolak 403 saat password benar, 401 saat password salah, dan sesi lama ditolak di /me', async () => {
        const activeUser = await createTestUser({ suffix: 'will_disable', isActive: true });
        const loginRes = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({ identifier: activeUser.username, password: activeUser.plainPassword }),
        });
        const { cookieHeader } = extractCookiePair(
            loginRes.headers.get('set-cookie'),
            process.env.SESSION_COOKIE_NAME
        );

        await pool.query('UPDATE public.users SET is_active = false WHERE id = $1', [activeUser.id]);

        const meRes = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, { headers: { Cookie: cookieHeader } });
        assert.equal(meRes.status, 401);

        const disabledRightPw = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({ identifier: activeUser.username, password: activeUser.plainPassword }),
        });
        assert.equal(disabledRightPw.status, 403);

        const disabledWrongPw = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({ identifier: activeUser.username, password: 'Salah!' }),
        });
        assert.equal(disabledWrongPw.status, 401);
    });

    it('must_change_password=true bisa akses /me dan /logout, tetapi ditolak 403 pada route bisnis default', async () => {
        const user = await createTestUser({ suffix: 'must_change', mustChangePassword: true });
        const loginRes = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({ identifier: user.username, password: user.plainPassword }),
        });
        const { cookieHeader } = extractCookiePair(
            loginRes.headers.get('set-cookie'),
            process.env.SESSION_COOKIE_NAME
        );

        const protectedRes = await fetch(`${ctx.baseUrl}/api/v1/test-protected`, {
            headers: { Cookie: cookieHeader },
        });
        assert.equal(protectedRes.status, 403);

        const meRes = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, {
            headers: { Cookie: cookieHeader },
        });
        assert.equal(meRes.status, 200);
    });

    it('/me menolak sesi kosong, token rusak, expired, dan menjaga throttling last_seen_at 5 menit', async () => {
        const user = await createTestUser({ suffix: 'me_checks' });
        const loginRes = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({ identifier: user.username, password: user.plainPassword }),
        });
        const { rawToken, cookieHeader } = extractCookiePair(
            loginRes.headers.get('set-cookie'),
            process.env.SESSION_COOKIE_NAME
        );

        assert.equal((await fetch(`${ctx.baseUrl}/api/v1/auth/me`)).status, 401);
        assert.equal(
            (await fetch(`${ctx.baseUrl}/api/v1/auth/me`, {
                headers: { Cookie: `${process.env.SESSION_COOKIE_NAME}=bukan_hex` },
            })).status,
            401
        );

        // Panggilan /me pertama mengisi last_seen_at
        assert.equal(
            (await fetch(`${ctx.baseUrl}/api/v1/auth/me`, { headers: { Cookie: cookieHeader } })).status,
            200
        );
        const { rows: [afterFirst] } = await pool.query(
            'SELECT last_seen_at FROM public.user_sessions WHERE token = $1',
            [hashToken(rawToken)]
        );
        assert.ok(afterFirst.last_seen_at);

        // Panggilan /me kedua segera setelahnya tidak mengubah last_seen_at (< 5 menit)
        assert.equal(
            (await fetch(`${ctx.baseUrl}/api/v1/auth/me`, { headers: { Cookie: cookieHeader } })).status,
            200
        );
        const { rows: [afterSecond] } = await pool.query(
            'SELECT last_seen_at FROM public.user_sessions WHERE token = $1',
            [hashToken(rawToken)]
        );
        assert.equal(
            new Date(afterSecond.last_seen_at).getTime(),
            new Date(afterFirst.last_seen_at).getTime()
        );

        // Paksa expired di DB -> 401
        await pool.query(
            `UPDATE public.user_sessions
       SET created_at = now() - interval '8 days', expires_at = now() - interval '1 hour'
       WHERE token = $1`,
            [hashToken(rawToken)]
        );
        assert.equal(
            (await fetch(`${ctx.baseUrl}/api/v1/auth/me`, { headers: { Cookie: cookieHeader } })).status,
            401
        );
    });

    it('menolak mutasi POST tanpa Origin, Origin null, Origin salah, dan Referer salah dengan 403', async () => {
        const payloads = [
            {},
            { Origin: 'null' },
            { Origin: 'https://evil.example' },
            { Referer: 'https://evil.example/form' },
        ];

        for (const headers of payloads) {
            const res = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...headers },
                body: JSON.stringify({ identifier: 'abc', password: 'abc' }),
            });
            assert.equal(res.status, 403);
        }
    });

    it('rate limiter 429 menyertakan Retry-After dan tidak memanggil Argon2 pada request yang diblokir', async () => {
        const user = await createTestUser({ suffix: 'ratelimit' });
        let verifyCalls = 0;

        const spyApp = app.createApp({
            authConfig: loadAuthConfig({
                ...process.env,
                AUTH_RATE_LIMIT_MAX: '2',
                AUTH_RATE_LIMIT_IP_MAX: '3',
            }),
            passwordUtil: {
                hashPassword,
                verifyPassword: async (hash, plain) => {
                    verifyCalls += 1;
                    return verifyPassword(hash, plain);
                },
            },
        });
        await spyApp.init();
        const spyServer = http.createServer(spyApp);
        await new Promise((resolve) => spyServer.listen(0, '127.0.0.1', resolve));

        try {
            const { port } = spyServer.address();
            const url = `http://127.0.0.1:${port}/api/v1/auth/login`;

            for (let i = 0; i < 2; i += 1) {
                const res = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                    body: JSON.stringify({ identifier: user.username, password: 'Salah!' }),
                });
                assert.equal(res.status, 401);
            }
            assert.equal(verifyCalls, 2);

            // Percobaan ke-3 untuk identifier sama -> 429 dan Argon2 TIDAK dipanggil
            const blockedAccount = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({ identifier: user.username, password: 'Salah!' }),
            });
            assert.equal(blockedAccount.status, 429);
            assert.ok(Number(blockedAccount.headers.get('retry-after')) >= 1);
            assert.equal(verifyCalls, 2);

            // Percobaan dengan identifier berbeda menghabiskan kuota IP (ke-3 yang lolos -> total ke-4)
            const diffUser = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({ identifier: `lain_${randomUUID()}`, password: 'Salah!' }),
            });
            assert.equal(diffUser.status, 401);
            assert.equal(verifyCalls, 3);

            const blockedIp = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({ identifier: `lain2_${randomUUID()}`, password: 'Salah!' }),
            });
            assert.equal(blockedIp.status, 429);
            assert.ok(Number(blockedIp.headers.get('retry-after')) >= 1);
            assert.equal(verifyCalls, 3);
        } finally {
            await new Promise((resolve) => spyServer.close(resolve));
        }
    });

    it('menolak payload > 10kb (413), JSON rusak (400), charset tak didukung (415), POST tanpa body (400), dan Origin ditolak sebelum parse 10kb, semua dengan status fail dan no-store', async () => {
        const preflight = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'OPTIONS',
            headers: {
                Origin: ORIGIN,
                'Access-Control-Request-Method': 'POST',
            },
        });
        assert.equal(preflight.headers.get('cache-control'), 'no-store');

        const tooLarge = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({ identifier: 'abc', password: 'x'.repeat(11 * 1024) }),
        });
        assert.equal(tooLarge.status, 413);
        assert.equal(tooLarge.headers.get('cache-control'), 'no-store');
        assert.equal((await tooLarge.json()).status, 'fail');

        const badJson = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: '{"identifier": "abc",',
        });
        assert.equal(badJson.status, 400);
        assert.equal(badJson.headers.get('cache-control'), 'no-store');
        assert.equal((await badJson.json()).status, 'fail');

        const badCharset = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=iso-8859-1', Origin: ORIGIN },
            body: '{"identifier":"abc","password":"abc"}',
        });
        assert.equal(badCharset.status, 415);
        assert.equal(badCharset.headers.get('cache-control'), 'no-store');
        assert.equal((await badCharset.json()).status, 'fail');

        const badGzip = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Encoding': 'gzip',
                Origin: ORIGIN,
            },
            body: Buffer.from('bukan-gzip-valid'),
        });
        assert.equal(badGzip.status, 400);
        assert.equal(badGzip.headers.get('cache-control'), 'no-store');
        const badGzipBody = await badGzip.json();
        assert.equal(badGzipBody.status, 'fail');
        assert.equal(badGzipBody.message, 'Request tidak valid.');

        const badOriginLargeBody = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
            body: JSON.stringify({ identifier: 'abc', password: 'x'.repeat(11 * 1024) }),
        });
        assert.equal(badOriginLargeBody.status, 403);
        assert.equal(badOriginLargeBody.headers.get('cache-control'), 'no-store');

        const missingCt = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { Origin: ORIGIN },
        });
        assert.equal(missingCt.status, 415);

        const noBody = await fetch(`${ctx.baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
        });
        assert.equal(noBody.status, 400);
    });

    it('route login mereset bucket akun setelah login sukses (clearAccountBucket)', async () => {
        const user = await createTestUser({ suffix: 'clear_bucket' });
        const bucketApp = app.createApp({
            authConfig: loadAuthConfig({
                ...process.env,
                AUTH_RATE_LIMIT_MAX: '2',
                AUTH_RATE_LIMIT_IP_MAX: '10',
            }),
        });
        await bucketApp.init();
        const bucketServer = http.createServer(bucketApp);
        await new Promise((resolve) => bucketServer.listen(0, '127.0.0.1', resolve));

        try {
            const { port } = bucketServer.address();
            const url = `http://127.0.0.1:${port}/api/v1/auth/login`;

            const fail1 = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({ identifier: user.username, password: 'Salah!' }),
            });
            assert.equal(fail1.status, 401);

            const ok = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({ identifier: user.username, password: user.plainPassword }),
            });
            assert.equal(ok.status, 200);

            // Bucket akun sudah ter-reset saat login sukses -> 2 percobaan gagal lagi baru 401, ke-3 baru 429
            const afterFail1 = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({ identifier: user.username, password: 'Salah!' }),
            });
            assert.equal(afterFail1.status, 401);

            const afterFail2 = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({ identifier: user.username, password: 'Salah!' }),
            });
            assert.equal(afterFail2.status, 401);

            const afterFail3 = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({ identifier: user.username, password: 'Salah!' }),
            });
            assert.equal(afterFail3.status, 429);
        } finally {
            await new Promise((resolve) => bucketServer.close(resolve));
        }
    });

    it('database menolak username yang mengandung @ melalui ck_users_username_no_at', async () => {
        const hashed = await hashPassword('PasswordKuat123!');
        const client = await pool.connect();

        try {
            await client.query('BEGIN');
            await assert.rejects(
                () => client.query(
                    `INSERT INTO public.users (
               full_name, username, email, password, phone_number, address, role
             )
             VALUES ('Bad User', $1, $2, $3, '08123456789', 'Jl. Uji', 'SPG')`,
                    [`${TEST_PREFIX}_bad@name`, `${TEST_PREFIX}_bad_at@example.test`, hashed]
                ),
                (err) => err.code === '23514' && err.constraint === 'ck_users_username_no_at'
            );
        } finally {
            await client.query('ROLLBACK').catch(() => {});
            client.release();
        }
    });

    it('route login tidak membocorkan detail 5xx saat production dan gagal DB saat INSERT tidak reset bucket atau set cookie', async () => {
        const user = await createTestUser({ suffix: 'insert_fail' });
        const prevEnv = process.env.APP_ENV;
        let clearCalls = 0;
        let rolledBack = false;
        let released = false;

        const failingDb = {
            query: (sql, params) => pool.query(sql, params),
            pool: {
                connect: async () => {
                    const realClient = await pool.connect();
                    return {
                        query: async (sql, params) => {
                            if (sql.includes('INSERT INTO public.user_sessions')) {
                                throw new Error('secret internal pg failure detail');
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

        const prodConfig = loadAuthConfig({
            ...process.env,
            APP_ENV: 'production',
            COOKIE_SECURE: 'true',
        });
        const failApp = app.createApp({ authConfig: prodConfig, db: failingDb });
        const origClear = failApp.locals.loginRateLimiter.clearAccountBucket;
        failApp.locals.loginRateLimiter.clearAccountBucket = (req) => {
            clearCalls += 1;
            return origClear(req);
        };
        await failApp.init();
        const failServer = http.createServer(failApp);
        await new Promise((resolve) => failServer.listen(0, '127.0.0.1', resolve));

        try {
            process.env.APP_ENV = 'production';
            const { port } = failServer.address();
            const res = await fetch(`http://127.0.0.1:${port}/api/v1/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({ identifier: user.username, password: user.plainPassword }),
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
        } finally {
            process.env.APP_ENV = prevEnv;
            await new Promise((resolve) => failServer.close(resolve));
        }
    });

    it('race 2 koneksi PostgreSQL (terbukti lewat pg_blocking_pids): perubahan version bersamaan menggagalkan login (401)', async () => {
        const user = await createTestUser({ suffix: 'pg_race' });
        let clearCalls = 0;
        let txClient = null;
        let raceServer = null;
        let committed = false;
        let loginPid = null;
        let forShareStarted = false;

        const raceDb = {
            query: (sql, params) => pool.query(sql, params),
            pool: {
                connect: async () => {
                    const realClient = await pool.connect();
                    try {
                        const { rows: [p] } = await realClient.query('SELECT pg_backend_pid() AS pid');
                        loginPid = p.pid;
                    } catch (err) {
                        realClient.release(err);
                        throw err;
                    }
                    return {
                        query: (sql, params) => {
                            if (typeof sql === 'string' && sql.includes('FOR SHARE')) {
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
            const originalClear = raceApp.locals.loginRateLimiter.clearAccountBucket;
            raceApp.locals.loginRateLimiter.clearAccountBucket = (req) => {
                clearCalls += 1;
                return originalClear(req);
            };

            await raceApp.init();
            raceServer = http.createServer(raceApp);
            await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));

            txClient = await pool.connect();
            const { rows: [pidRow] } = await txClient.query('SELECT pg_backend_pid() AS pid');
            const txPid = pidRow.pid;

            await txClient.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            await txClient.query('SELECT id FROM public.users WHERE id = $1 FOR UPDATE', [user.id]);
            await txClient.query('UPDATE public.users SET version = version + 1 WHERE id = $1', [user.id]);

            const { port } = raceServer.address();
            const loginPromise = fetch(`http://127.0.0.1:${port}/api/v1/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({ identifier: user.username, password: user.plainPassword }),
            });

            // Tunggu hingga koneksi login spesifik (loginPid) benar-benar diblokir txPid saat FOR SHARE
            let blockedByTx = false;
            const deadline = Date.now() + 5000;
            while (Date.now() < deadline) {
                if (loginPid !== null && forShareStarted) {
                    const { rows } = await pool.query(
                        `SELECT pid
                         FROM pg_stat_activity
                         WHERE pid = $1::int
                           AND $2::int = ANY(pg_blocking_pids(pid))
                           AND query ILIKE '%FOR SHARE%'`,
                        [loginPid, txPid]
                    );
                    if (rows.length > 0) {
                        blockedByTx = true;
                        break;
                    }
                }
                await new Promise((r) => setTimeout(r, 15));
            }
            assert.equal(
                blockedByTx,
                true,
                'Koneksi login (loginPid) harus menunggu row lock FOR UPDATE di PostgreSQL saat FOR SHARE'
            );

            await txClient.query('COMMIT');
            committed = true;

            const res = await loginPromise;
            assert.equal(res.status, 401);
            assert.equal(res.headers.get('set-cookie'), null);
            assert.equal(clearCalls, 0);

            const { rows: [countRow] } = await pool.query(
                'SELECT count(*)::int AS total FROM public.user_sessions WHERE user_id = $1',
                [user.id]
            );
            assert.equal(countRow.total, 0);
        } finally {
            try {
                if (txClient) {
                    if (!committed) {
                        await txClient.query('ROLLBACK').catch(() => {});
                    }
                    txClient.release();
                }
            } finally {
                if (raceServer) {
                    await new Promise((resolve) => raceServer.close(resolve));
                }
            }
        }
    });
});