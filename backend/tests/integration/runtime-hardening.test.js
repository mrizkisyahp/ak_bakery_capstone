const { startTestServer, pool, testDbConfig } = require('../helpers/testServer');
const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');

const appModule = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { loadDsConfig } = require('../../src/config/ds.config');
const { loadRedisConfig } = require('../../src/config/redis.config');
const { createRateLimitStore, DUAL_RATE_LIMIT_LUA } = require('../../src/services/rateLimitStore.service');
const { verifyTestDatabaseConnection } = require('../../src/config/testDb.config');
const { createGracefulShutdown } = require('../../src/utils/gracefulShutdown.util');
const { hashPassword } = require('../../src/utils/password.util');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_rt_${Date.now()}`;

async function closeServerSafe(server) {
    if (!server) return;
    const closePromise = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections?.();
    await closePromise;
}

function createFakeUpstashHttpServer() {
    const kv = new Map();
    let mode = 'normal';
    const commandLog = [];

    const server = http.createServer(async (req, res) => {
        const chunks = [];
        for await (const chunk of req) {
            chunks.push(chunk);
        }

        if (mode === 'outage') {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: 'simulated outage' }));
            return;
        }

        const command = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        commandLog.push(command[0]);

        if (command[0] === 'DEL') {
            if (mode === 'fail_del') {
                res.statusCode = 500;
                res.end(JSON.stringify({ error: 'simulated del failure' }));
                return;
            }
            const deleted = kv.delete(command[1]) ? 1 : 0;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ result: deleted }));
            return;
        }

        if (command[0] === 'EVAL' && command[1] === DUAL_RATE_LIMIT_LUA) {
            const ipKey = command[3];
            const accKey = command[4];
            const maxIp = Number(command[5]);
            const maxAcc = Number(command[6]);
            const windowMs = Number(command[7]);
            const now = Date.now();

            const readActive = (key) => {
                const entry = kv.get(key);
                if (!entry || entry.expiresAt <= now) {
                    kv.delete(key);
                    return null;
                }
                return entry;
            };

            const ipEntry = readActive(ipKey);
            if (ipEntry && ipEntry.count >= maxIp) {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ result: [0, 1, Math.max(1, ipEntry.expiresAt - now)] }));
                return;
            }

            const accEntry = readActive(accKey);
            if (accEntry && accEntry.count >= maxAcc) {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ result: [0, 2, Math.max(1, accEntry.expiresAt - now)] }));
                return;
            }

            const incrKey = (key, existing) => {
                if (existing) {
                    existing.count += 1;
                } else {
                    kv.set(key, { count: 1, expiresAt: now + windowMs });
                }
            };
            incrKey(ipKey, ipEntry);
            incrKey(accKey, accEntry);

            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ result: [1, 0, 0] }));
            return;
        }

        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'unsupported command' }));
    });

    return {
        server,
        commandLog,
        setMode: (nextMode) => {
            mode = nextMode;
        },
        reset: () => {
            kv.clear();
            commandLog.length = 0;
            mode = 'normal';
        },
    };
}

describe('Integration: Slice 21 Runtime Hardening, Non-Superuser Test DB, Helmet, IPv6/Upstash & Shutdown', () => {
    let ctx;
    const createdUserIds = [];

    async function createUserFixture({ suffix, password = 'StrongPass123!', role = 'SPG' }) {
        const username = `${TEST_PREFIX}_${suffix}_${randomUUID().slice(0, 8)}`;
        const email = `${username}@example.test`;
        const hashed = await hashPassword(password);
        const { rows: [user] } = await pool.query(
            `INSERT INTO public.users (
                full_name, username, email, password, phone_number, address, role, is_active, must_change_password
            )
            VALUES ($1, $2, $3, $4, '08123456789', 'Jl. Uji Runtime', $5, true, false)
            RETURNING id, username, email, role`,
            [`User ${suffix}`, username, email, hashed, role]
        );
        createdUserIds.push(user.id);
        return { ...user, plainPassword: password };
    }

    before(async () => {
        ctx = await startTestServer();
    });

    afterEach(async () => {
        if (createdUserIds.length > 0) {
            await pool.query(
                `DELETE FROM public.audit_logs
                 WHERE actor_id = ANY($1::uuid[])
                    OR (entity_type = 'USER' AND entity_id = ANY($1::uuid[]))`,
                [createdUserIds]
            );
            await pool.query('DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])', [createdUserIds]);
            await pool.query('DELETE FROM public.users WHERE id = ANY($1::uuid[])', [createdUserIds]);
            createdUserIds.length = 0;
        }
    });

    after(async () => {
        if (ctx) await ctx.close();
        await pool.end();
    });

    it('1. memverifikasi database uji terisolasi dan berjalan memakai role PostgreSQL non-superuser', async () => {
        assert.equal(ctx.dbInfo.database, testDbConfig.database);
        assert.equal(ctx.dbInfo.username, testDbConfig.user);
        assert.equal(ctx.dbInfo.isSuperuser, false);

        const verified = await verifyTestDatabaseConnection(pool, testDbConfig);
        assert.equal(verified.isSuperuser, false);
        assert.equal(verified.database, testDbConfig.database);
    });

    it('2. memasang security headers helmet secara penuh dan HSTS aktif pada config production', async () => {
        const devRes = await fetch(`${ctx.baseUrl}/api/v1/health`);
        assert.equal(devRes.status, 200);
        assert.equal(devRes.headers.get('x-powered-by'), null);
        assert.match(devRes.headers.get('content-security-policy') || '', /default-src 'none'/);
        assert.equal(devRes.headers.get('x-frame-options'), 'DENY');
        assert.equal(devRes.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(devRes.headers.get('referrer-policy'), 'no-referrer');
        assert.equal(devRes.headers.get('cross-origin-opener-policy'), 'same-origin');
        assert.equal(devRes.headers.get('cross-origin-resource-policy'), 'same-origin');
        assert.equal(devRes.headers.get('x-permitted-cross-domain-policies'), 'none');
        assert.equal(devRes.headers.get('strict-transport-security'), null);

        const prodApp = appModule.createApp({
            authConfig: loadAuthConfig({
                ...process.env,
                APP_ENV: 'production',
                COOKIE_SECURE: 'true',
                COOKIE_SAME_SITE: 'lax',
            }),
            rateLimitStore: createRateLimitStore({ redisConfig: { store: 'memory' } }),
        });
        await prodApp.init();
        const prodServer = http.createServer(prodApp);
        await new Promise((resolve) => prodServer.listen(0, '127.0.0.1', resolve));
        try {
            const { port } = prodServer.address();
            const prodRes = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
            assert.equal(prodRes.status, 200);
            assert.equal(
                prodRes.headers.get('strict-transport-security'),
                'max-age=31536000; includeSubDomains'
            );
            assert.equal(prodRes.headers.get('x-powered-by'), null);
        } finally {
            await closeServerSafe(prodServer);
        }
    });

    it('3. menormalisasi IPv6 /64 dan IPv4-mapped IPv6 pada trafik HTTP proxy (trustProxy: 1)', async () => {
        const proxyApp = appModule.createApp({
            authConfig: loadAuthConfig({
                ...process.env,
                TRUST_PROXY: '1',
                AUTH_RATE_LIMIT_WINDOW_MS: '60000',
                AUTH_RATE_LIMIT_MAX: '20',
                AUTH_RATE_LIMIT_IP_MAX: '2',
            }),
            rateLimitStore: createRateLimitStore({ redisConfig: { store: 'memory' } }),
        });
        await proxyApp.init();
        const proxyServer = http.createServer(proxyApp);
        await new Promise((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));

        try {
            const { port } = proxyServer.address();
            const login = (forwardedIp, identifier) =>
                fetch(`http://127.0.0.1:${port}/api/v1/auth/login`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        'X-Forwarded-For': forwardedIp,
                    },
                    body: JSON.stringify({ identifier, password: 'WrongPassword1!' }),
                });

            assert.equal((await login('2001:db8:abcd:1::1', 'a1')).status, 401);
            assert.equal((await login('2001:db8:abcd:1:9999::2', 'a2')).status, 401);

            const blockedSubnet = await login('2001:db8:abcd:1:ffff::3', 'a3');
            assert.equal(blockedSubnet.status, 429);
            assert.ok(Number(blockedSubnet.headers.get('retry-after')) >= 1);

            // Subnet /64 berbeda tetap diizinkan
            assert.equal((await login('2001:db8:abcd:2::1', 'a4')).status, 401);

            // IPv4-mapped IPv6 & IPv4 berbagi bucket yang sama
            assert.equal((await login('::ffff:198.51.100.77', 'b1')).status, 401);
            assert.equal((await login('198.51.100.77', 'b2')).status, 401);
            assert.equal((await login('::ffff:198.51.100.77', 'b3')).status, 429);
        } finally {
            await closeServerSafe(proxyServer);
        }
    });

    it('4. berbagi state rate limit lintas dua instance app via Upstash REST serta resilient pada outage & kegagalan DEL', async () => {
        const user = await createUserFixture({ suffix: 'upstash_user' });
        const fakeUpstash = createFakeUpstashHttpServer();
        await new Promise((resolve) => fakeUpstash.server.listen(0, '127.0.0.1', resolve));
        const upstashPort = fakeUpstash.server.address().port;
        const upstashUrl = `http://127.0.0.1:${upstashPort}`;
        const upstashToken = 'super-secret-upstash-token-test';

        const sharedAuthCfg = loadAuthConfig({
            ...process.env,
            TRUST_PROXY: '1',
            AUTH_RATE_LIMIT_WINDOW_MS: '60000',
            AUTH_RATE_LIMIT_MAX: '2',
            AUTH_RATE_LIMIT_IP_MAX: '10',
        });

        const makeUpstashApp = (failureMode) => {
            const redisConfig = loadRedisConfig({
                RATE_LIMIT_STORE: 'upstash_rest',
                UPSTASH_REDIS_REST_URL: upstashUrl,
                UPSTASH_REDIS_REST_TOKEN: upstashToken,
                RATE_LIMIT_KEY_PREFIX: `ak_int:${TEST_PREFIX}`,
                RATE_LIMIT_FAILURE_MODE: failureMode,
            });
            const rateLimitStore = createRateLimitStore({
                redisConfig,
                onStoreError: () => {},
            });
            return appModule.createApp({
                authConfig: sharedAuthCfg,
                redisConfig,
                rateLimitStore,
            });
        };

        const appA = makeUpstashApp('fallback_memory');
        const appB = makeUpstashApp('fallback_memory');
        const appClosed = makeUpstashApp('fail_closed');
        await Promise.all([appA.init(), appB.init(), appClosed.init()]);

        const serverA = http.createServer(appA);
        const serverB = http.createServer(appB);
        const serverClosed = http.createServer(appClosed);
        await Promise.all([
            new Promise((r) => serverA.listen(0, '127.0.0.1', r)),
            new Promise((r) => serverB.listen(0, '127.0.0.1', r)),
            new Promise((r) => serverClosed.listen(0, '127.0.0.1', r)),
        ]);

        const urlA = `http://127.0.0.1:${serverA.address().port}`;
        const urlB = `http://127.0.0.1:${serverB.address().port}`;
        const urlClosed = `http://127.0.0.1:${serverClosed.address().port}`;

        try {
            const postLogin = (baseUrl, ip, identifier, password) =>
                fetch(`${baseUrl}/api/v1/auth/login`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        'X-Forwarded-For': ip,
                    },
                    body: JSON.stringify({ identifier, password }),
                });

            // Hit 1 ke Instance A, Hit 2 ke Instance B -> Hit 3 dari Instance A diblokir 429 karena shared Upstash
            assert.equal((await postLogin(urlA, '203.0.113.10', user.username, 'Wrong1!')).status, 401);
            assert.equal((await postLogin(urlB, '203.0.113.10', user.username, 'Wrong2!')).status, 401);
            const blockedShared = await postLogin(urlA, '203.0.113.10', user.username, 'Wrong3!');
            assert.equal(blockedShared.status, 429);
            assert.ok(fakeUpstash.commandLog.includes('EVAL'));

            // 1x gagal lalu login sah me-reset bucket akun via DEL sehingga masih punya kuota penuh 2 percobaan lagi
            assert.equal((await postLogin(urlA, '203.0.113.20', user.username, 'WrongOnce!')).status, 401);
            const okLogin = await postLogin(urlB, '203.0.113.20', user.username, user.plainPassword);
            assert.equal(okLogin.status, 200);
            assert.ok(fakeUpstash.commandLog.includes('DEL'));
            assert.equal((await postLogin(urlA, '203.0.113.20', user.username, 'WrongAfterReset1!')).status, 401);
            assert.equal((await postLogin(urlB, '203.0.113.20', user.username, 'WrongAfterReset2!')).status, 401);
            assert.equal((await postLogin(urlA, '203.0.113.20', user.username, 'WrongAfterReset3!')).status, 429);

            // Jika DEL gagal (Upstash 500) setelah commit login, respons login tetap 200 OK
            fakeUpstash.setMode('fail_del');
            const resilientLogin = await postLogin(urlB, '203.0.113.21', user.username, user.plainPassword);
            assert.equal(resilientLogin.status, 200);
            assert.ok(resilientLogin.headers.get('set-cookie'));

            // Simulasi outage total Upstash: fallback_memory tetap berjalan, fail_closed menolak 503 tanpa bocor token
            fakeUpstash.setMode('outage');
            assert.equal((await postLogin(urlA, '203.0.113.30', user.username, 'WrongOutage!')).status, 401);

            const closedRes = await postLogin(urlClosed, '203.0.113.31', user.username, user.plainPassword);
            const closedBody = await closedRes.json();
            assert.equal(closedRes.status, 503);
            assert.equal(JSON.stringify(closedBody).includes(upstashToken), false);
            assert.equal(JSON.stringify(closedBody).includes(upstashUrl), false);
        } finally {
            await Promise.all([
                closeServerSafe(serverA),
                closeServerSafe(serverB),
                closeServerSafe(serverClosed),
                closeServerSafe(fakeUpstash.server),
                appA.shutdown(),
                appB.shutdown(),
                appClosed.shutdown(),
            ]);
        }
    });

    it('5. graceful shutdown menyelesaikan request in-flight sebelum flush task, tutup store, dan tutup pool DB', async () => {
        let releaseInFlight;
        const inFlightEntered = new Promise((resolve) => {
            releaseInFlight = resolve;
        });

        let unblockHandler;
        const handlerBarrier = new Promise((resolve) => {
            unblockHandler = resolve;
        });

        const slowServer = http.createServer(async (req, res) => {
            if (req.url === '/slow-op') {
                releaseInFlight();
                await handlerBarrier;
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ status: 'success', completed: true }));
                return;
            }
            res.statusCode = 404;
            res.end();
        });
        await new Promise((resolve) => slowServer.listen(0, '127.0.0.1', resolve));

        const order = [];
        const exitCodes = [];
        let dbEnded = false;

        try {
            const shutdown = createGracefulShutdown({
                server: {
                    get listening() {
                        return slowServer.listening;
                    },
                    close: (cb) =>
                        slowServer.close((err) => {
                            order.push('http.closed');
                            cb(err);
                        }),
                    closeIdleConnections: () => slowServer.closeIdleConnections?.(),
                },
                flushPendingTasks: async () => {
                    await new Promise((r) => setTimeout(r, 20));
                    order.push('mail.flushed');
                },
                closeRateLimitStore: async () => {
                    order.push('store.closed');
                },
                closeDatabase: async () => {
                    dbEnded = true;
                    order.push('db.closed');
                },
                timeoutMs: 5000,
                exit: (code) => {
                    exitCodes.push(code);
                    order.push('process.exit');
                },
            });

            const { port } = slowServer.address();
            const requestPromise = fetch(`http://127.0.0.1:${port}/slow-op`).then((r) => r.json());
            await inFlightEntered;

            const shutdownPromise = shutdown({ signal: 'SIGTERM', exitCode: 0 });
            await new Promise((r) => setTimeout(r, 25));
            assert.equal(dbEnded, false);

            unblockHandler();
            const payload = await requestPromise;
            await shutdownPromise;

            assert.equal(payload.completed, true);
            assert.deepEqual(exitCodes, [0]);
            assert.deepEqual(order, [
                'http.closed',
                'mail.flushed',
                'store.closed',
                'db.closed',
                'process.exit',
            ]);
        } finally {
            await closeServerSafe(slowServer);
        }
    });

    it('8. AUD-M05: PROXY_SHARED_SECRET + TRUST_PROXY=2 memblokir akses langsung tanpa secret & memisahkan bucket IP end-user di balik Vercel Edge IP', async () => {
        const proxySecret = '0123456789abcdef0123456789abcdef';
        const vercelEdgeIp = '76.76.21.21';
        const twoHopApp = appModule.createApp({
            authConfig: loadAuthConfig({
                ...process.env,
                TRUST_PROXY: '2',
                PROXY_SHARED_SECRET: proxySecret,
                AUTH_RATE_LIMIT_WINDOW_MS: '60000',
                AUTH_RATE_LIMIT_MAX: '20',
                AUTH_RATE_LIMIT_IP_MAX: '2',
            }),
            rateLimitStore: createRateLimitStore({ redisConfig: { store: 'memory' } }),
        });
        await twoHopApp.init();
        const twoHopServer = http.createServer(twoHopApp);
        await new Promise((resolve) => twoHopServer.listen(0, '127.0.0.1', resolve));

        try {
            const { port } = twoHopServer.address();
            const base = `http://127.0.0.1:${port}`;

            // Health probe tetap terbuka tanpa X-Proxy-Secret
            const readyRes = await fetch(`${base}/api/v1/health/ready`);
            assert.equal(readyRes.status, 200);

            // DS & internal cron paths tetap bypass proxy secret (pakai auth masing-masing)
            const dsNoProxyRes = await fetch(`${base}/api/v1/ds/sales-items`);
            assert.equal(dsNoProxyRes.status, 401);

            const cronNoProxyRes = await fetch(`${base}/api/v1/internal/idempotency/prune`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({}),
            });
            assert.notEqual(cronNoProxyRes.status, 403);

            // Path traversal attempt ke path exempt harus tetap ditolak 403
            const traversalRes = await fetch(`${base}/api/v1/internal/../auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({ identifier: 'x', password: 'y' }),
            });
            assert.equal(traversalRes.status, 403);

            // Akses langsung ke route normal tanpa/salah X-Proxy-Secret -> 403
            const directRes = await fetch(`${base}/api/v1/auth/login`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    'X-Forwarded-For': `203.0.113.10, ${vercelEdgeIp}`,
                },
                body: JSON.stringify({ identifier: 'u1', password: 'WrongPassword1!' }),
            });
            assert.equal(directRes.status, 403);

            const wrongSecretRes = await fetch(`${base}/api/v1/auth/login`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    'X-Proxy-Secret': 'wrong-secret',
                    'X-Forwarded-For': `203.0.113.10, ${vercelEdgeIp}`,
                },
                body: JSON.stringify({ identifier: 'u1', password: 'WrongPassword1!' }),
            });
            assert.equal(wrongSecretRes.status, 403);

            const proxiedLogin = (clientIp, identifier) =>
                fetch(`${base}/api/v1/auth/login`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Origin: ORIGIN,
                        'X-Proxy-Secret': proxySecret,
                        'X-Forwarded-For': `${clientIp}, ${vercelEdgeIp}`,
                    },
                    body: JSON.stringify({ identifier, password: 'WrongPassword1!' }),
                });

            // User A kena 429 pada request ke-3, sementara User B di balik Vercel edge IP sama tetap dilayani (401, bukan 429)
            assert.equal((await proxiedLogin('203.0.113.10', 'ua1')).status, 401);
            assert.equal((await proxiedLogin('203.0.113.10', 'ua2')).status, 401);
            assert.equal((await proxiedLogin('203.0.113.10', 'ua3')).status, 429);
            assert.equal((await proxiedLogin('198.51.100.99', 'ub1')).status, 401);
        } finally {
            await twoHopApp.shutdown?.();
            await closeServerSafe(twoHopServer);
        }
    });

    it('9. REAUD-M01: jalur exempt /api/v1/ds/* di bawah TRUST_PROXY=2 menolak spoofing X-Forwarded-For dan membatasi berdasar hop Render peer IP', async () => {
        const proxySecret = '0123456789abcdef0123456789abcdef';
        const dsApp = appModule.createApp({
            authConfig: loadAuthConfig({
                ...process.env,
                TRUST_PROXY: '2',
                PROXY_SHARED_SECRET: proxySecret,
            }),
            dsConfig: loadDsConfig({
                ...process.env,
                DS_RATE_LIMIT_WINDOW_MS: '60000',
                DS_RATE_LIMIT_MAX: '50',
                DS_RATE_LIMIT_IP_MAX: '2',
            }),
            rateLimitStore: createRateLimitStore({ redisConfig: { store: 'memory' } }),
        });
        await dsApp.init();
        const dsServer = http.createServer(dsApp);
        await new Promise((resolve) => dsServer.listen(0, '127.0.0.1', resolve));

        try {
            const { port } = dsServer.address();
            const base = `http://127.0.0.1:${port}`;
            const attackerPeerIp = '198.51.100.77';

            const sendDirectDsWithSpoof = (spoofedIp, realPeerIp = attackerPeerIp) =>
                fetch(`${base}/api/v1/ds/sales-items`, {
                    headers: {
                        'X-Forwarded-For': `${spoofedIp}, ${realPeerIp}`,
                    },
                });

            // 2 request pertama dari peer IP sama walau X-Forwarded-For kiri dirotasi -> 401
            assert.equal((await sendDirectDsWithSpoof('203.0.113.1')).status, 401);
            assert.equal((await sendDirectDsWithSpoof('203.0.113.2')).status, 401);
            // Request ke-3 meskipun memalsukan IP baru -> tetap terkena 429 di bucket 198.51.100.77
            assert.equal((await sendDirectDsWithSpoof('203.0.113.3')).status, 429);

            // Peer IP Render lain yang sah tetap dilayani (401, bukan 429)
            assert.equal((await sendDirectDsWithSpoof('203.0.113.4', '198.51.100.88')).status, 401);
        } finally {
            await dsApp.shutdown?.();
            await closeServerSafe(dsServer);
        }
    });
});
