const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadRedisConfig } = require('../../src/config/redis.config');
const {
    DUAL_RATE_LIMIT_LUA,
    buildRedisKey,
    createUpstashRedisRateLimitStore,
    createRedisRateLimitStore,
} = require('../../src/services/rateLimitStore.service');
const {
    createLoginRateLimiter,
    createPublicChatRateLimiter,
    createPublicFeedbackRateLimiter,
    createDsReadRateLimiter,
} = require('../../src/middlewares/rateLimit.middleware');

describe('redis.config', () => {
    it('memilih memory di dev saat env kosong, auto upstash_rest, atau auto redis', () => {
        assert.equal(loadRedisConfig({}).store, 'memory');

        const upstash = loadRedisConfig({
            APP_ENV: 'production',
            UPSTASH_REDIS_REST_URL: 'https://usable-frog-12345.upstash.io/',
            UPSTASH_REDIS_REST_TOKEN: 'upstash-secret-token',
        });
        assert.equal(upstash.store, 'upstash_rest');
        assert.equal(upstash.upstashRestUrl, 'https://usable-frog-12345.upstash.io');

        const redis = loadRedisConfig({
            NODE_ENV: 'production',
            REDIS_URL: 'rediss://default:strongpass@redis.example.com:6379',
        });
        assert.equal(redis.store, 'redis');
        assert.equal(redis.tls, true);
        assert.equal(redis.password, 'strongpass');
    });

    it('fail-fast menolak memory, HTTP non-TLS, atau token kosong di production', () => {
        assert.throws(
            () => loadRedisConfig({ APP_ENV: 'production' }),
            /memory.*tidak diizinkan/i
        );
        assert.throws(
            () => loadRedisConfig({ APP_ENV: 'production', RATE_LIMIT_STORE: 'memory' }),
            /memory.*tidak diizinkan/i
        );
        assert.throws(
            () =>
                loadRedisConfig({
                    APP_ENV: 'production',
                    UPSTASH_REDIS_REST_URL: 'http://insecure.upstash.io',
                    UPSTASH_REDIS_REST_TOKEN: 'tok',
                }),
            /https/i
        );
        assert.throws(
            () =>
                loadRedisConfig({
                    APP_ENV: 'production',
                    RATE_LIMIT_STORE: 'redis',
                    REDIS_URL: 'redis://default:pass@redis.example.com:6379',
                }),
            /TLS|rediss/i
        );
        assert.throws(
            () =>
                loadRedisConfig({
                    APP_ENV: 'production',
                    REDIS_HOST: 'redis.example.com',
                    REDIS_TLS: 'true',
                }),
            /REDIS_PASSWORD/
        );
        assert.throws(
            () => loadRedisConfig({ RATE_LIMIT_KEY_PREFIX: 'bad prefix!' }),
            /RATE_LIMIT_KEY_PREFIX/
        );
    });
});

describe('rateLimitStore.service (Upstash REST & Redis)', () => {
    it('Upstash REST melakukan EVAL/DEL dengan key ter-hash (bebas PII) dan menangani fallback vs fail_closed', async () => {
        const calls = [];
        const errors = [];
        const store = createUpstashRedisRateLimitStore({
            restUrl: 'https://upstash.example.test',
            restToken: 'secret-upstash-token-value',
            keyPrefix: 'ak_test:rl',
            failureMode: 'fallback_memory',
            onStoreError: (info) => errors.push(info),
            fetchImpl: async (url, init) => {
                calls.push({ url, init, body: JSON.parse(init.body) });
                const cmd = JSON.parse(init.body)[0];
                if (cmd === 'DEL') {
                    return { ok: true, status: 200, json: async () => ({ result: 1 }) };
                }
                return { ok: true, status: 200, json: async () => ({ result: [1, 0, 0] }) };
            },
        });

        const ok = await store.consume({
            namespace: 'login',
            ipKey: '2001:db8:0:1::/64',
            accountKey: '2001:db8:0:1::/64|owner@example.test',
            maxPerIp: 10,
            maxPerKey: 5,
            windowMs: 60000,
        });
        assert.deepEqual(ok, { allowed: true, blockedBucket: null, retryAfterMs: 0 });
        assert.equal(calls.length, 1);
        assert.equal(calls[0].init.headers.Authorization, 'Bearer secret-upstash-token-value');
        assert.equal(calls[0].init.redirect, 'error');
        assert.equal(calls[0].body[0], 'EVAL');
        assert.equal(calls[0].body[1], DUAL_RATE_LIMIT_LUA);

        const serializedBody = JSON.stringify(calls[0].body);
        assert.equal(serializedBody.includes('owner@example.test'), false);
        assert.equal(serializedBody.includes('2001:db8:0:1::/64'), false);
        assert.equal(
            calls[0].body[4],
            buildRedisKey('ak_test:rl', 'login', 'acc', '2001:db8:0:1::/64|owner@example.test')
        );

        await store.clearAccount('login', '2001:db8:0:1::/64|owner@example.test');
        assert.equal(calls[1].body[0], 'DEL');

        // Fallback memory saat Upstash non-200 + membatalkan response.body
        let bodyCancelled = false;
        const outageStore = createUpstashRedisRateLimitStore({
            restUrl: 'https://upstash.example.test',
            restToken: 'secret-upstash-token-value',
            failureMode: 'fallback_memory',
            onStoreError: (info) => errors.push(info),
            fetchImpl: async () => ({
                ok: false,
                status: 502,
                body: {
                    cancel: async () => {
                        bodyCancelled = true;
                    },
                },
            }),
        });

        const fb1 = await outageStore.consume({
            namespace: 'login',
            ipKey: '198.51.100.1',
            accountKey: 'acc1',
            maxPerIp: 1,
            maxPerKey: 1,
            windowMs: 60000,
        });
        assert.equal(fb1.allowed, true);
        assert.equal(bodyCancelled, true);
        const fb2 = await outageStore.consume({
            namespace: 'login',
            ipKey: '198.51.100.1',
            accountKey: 'acc1',
            maxPerIp: 1,
            maxPerKey: 1,
            windowMs: 60000,
        });
        assert.equal(fb2.allowed, false);
        assert.equal(fb2.blockedBucket, 'ip');

        // Mode fail_closed menolak dengan 503 AppError
        const closedStore = createUpstashRedisRateLimitStore({
            restUrl: 'https://upstash.example.test',
            restToken: 'secret-upstash-token-value',
            failureMode: 'fail_closed',
            onStoreError: () => {},
            fetchImpl: async () => {
                throw new Error('ECONNREFUSED');
            },
        });
        await assert.rejects(
            () =>
                closedStore.consume({
                    namespace: 'login',
                    ipKey: '198.51.100.1',
                    accountKey: 'acc1',
                    maxPerIp: 5,
                    maxPerKey: 5,
                    windowMs: 60000,
                }),
            (err) => err.statusCode === 503 && !err.message.includes('secret-upstash-token-value')
        );
    });

    it('Redis client store melakukan single-flight connect, eval, del, quit, serta fallback/503', async () => {
        let connectCalls = 0;
        let evalCalls = 0;
        let delCalls = 0;
        let quitCalls = 0;
        let failEval = false;

        const fakeClient = {
            status: 'wait',
            on: () => {},
            connect: async () => {
                connectCalls += 1;
                fakeClient.status = 'ready';
            },
            eval: async () => {
                evalCalls += 1;
                if (failEval) {
                    throw new Error('READONLY');
                }
                return evalCalls === 1 ? [1, 0, 0] : [0, 2, 19200];
            },
            del: async () => {
                delCalls += 1;
                return 1;
            },
            quit: async () => {
                quitCalls += 1;
                fakeClient.status = 'end';
            },
            disconnect: () => {},
        };

        const store = createRedisRateLimitStore({
            redisConfig: {
                keyPrefix: 'ak:rl',
                commandTimeoutMs: 1000,
                failureMode: 'fallback_memory',
            },
            client: fakeClient,
            onStoreError: () => {},
        });

        const r1 = await store.consume({
            namespace: 'ds_read',
            ipKey: '203.0.113.5',
            accountKey: 'ds_cred:abc',
            maxPerIp: 5,
            maxPerKey: 1,
            windowMs: 60000,
        });
        const r2 = await store.consume({
            namespace: 'ds_read',
            ipKey: '203.0.113.5',
            accountKey: 'ds_cred:abc',
            maxPerIp: 5,
            maxPerKey: 1,
            windowMs: 60000,
        });
        assert.equal(connectCalls, 1);
        assert.equal(r1.allowed, true);
        assert.deepEqual(r2, { allowed: false, blockedBucket: 'account', retryAfterMs: 19200 });

        await store.clearAccount('ds_read', 'ds_cred:abc');
        assert.equal(delCalls, 1);

        failEval = true;
        const r3 = await store.consume({
            namespace: 'ds_read',
            ipKey: '203.0.113.5',
            accountKey: 'ds_cred:abc',
            maxPerIp: 5,
            maxPerKey: 1,
            windowMs: 60000,
        });
        assert.equal(r3.allowed, true);

        await store.close();
        assert.equal(quitCalls, 1);
    });
});

describe('rateLimit.middleware normalisasi IPv6 /64 lintas endpoint', () => {
    function invokeSync(mw, { ip, body = {}, headers = {}, params = {} }) {
        const resHeaders = {};
        let nextErr = null;
        mw(
            { ip, body, headers, params },
            { set: (k, v) => { resHeaders[k.toLowerCase()] = v; } },
            (err) => { nextErr = err || null; }
        );
        return { nextErr, resHeaders };
    }

    it('mengelompokkan alamat IPv6 dalam prefix /64 sama dan menyatukan ::ffff:IPv4 dengan IPv4', () => {
        const limiters = [
            createLoginRateLimiter({ windowMs: 60000, maxPerKey: 10, maxPerIp: 2, onBlocked: () => {} }),
            createPublicChatRateLimiter({ windowMs: 60000, maxPerKey: 10, maxPerIp: 2, onBlocked: () => {} }),
            createPublicFeedbackRateLimiter({ windowMs: 60000, maxPerKey: 10, maxPerIp: 2, onBlocked: () => {} }),
            createDsReadRateLimiter({ windowMs: 60000, maxPerKey: 10, maxPerIp: 2, onBlocked: () => {} }),
        ];

        for (const mw of limiters) {
            assert.equal(invokeSync(mw, { ip: '2001:db8:10:20::1', body: { identifier: 'u1' } }).nextErr, null);
            assert.equal(invokeSync(mw, { ip: '2001:db8:10:20:abcd::99', body: { identifier: 'u2' } }).nextErr, null);
            assert.equal(
                invokeSync(mw, { ip: '2001:db8:10:20:ffff::7', body: { identifier: 'u3' } }).nextErr?.statusCode,
                429
            );
            // Prefix /64 berbeda tetap diizinkan
            assert.equal(invokeSync(mw, { ip: '2001:db8:10:21::1', body: { identifier: 'u4' } }).nextErr, null);

            // IPv4 & IPv4-mapped IPv6 memakai bucket sama
            assert.equal(invokeSync(mw, { ip: '::ffff:198.51.100.88', body: { identifier: 'u5' } }).nextErr, null);
            assert.equal(invokeSync(mw, { ip: '198.51.100.88', body: { identifier: 'u6' } }).nextErr, null);
            assert.equal(invokeSync(mw, { ip: '::ffff:198.51.100.88', body: { identifier: 'u7' } }).nextErr?.statusCode, 429);
        }
    });
});

describe('Audit remediation checks (H-1, M-2, L-5, L-6)', () => {
    it('[H-1] log defaultLogger.warn rate limiter tidak membocorkan URL/token/password mentah dari err.message', async () => {
        const { defaultLogger } = require('../../src/utils/logger.util');
        const warned = [];
        const origWarn = defaultLogger.warn;
        defaultLogger.warn = (event, meta) => warned.push(JSON.stringify({ event, meta }));
        try {
            const secretUrl = 'https://secret-upstash.example.io';
            const secretToken = 'upstash-token-super-secret';
            const store = createUpstashRedisRateLimitStore({
                restUrl: secretUrl,
                restToken: secretToken,
                failureMode: 'fallback_memory',
                fetchImpl: async () => {
                    const e = new Error(`request to ${secretUrl} with Bearer ${secretToken} failed`);
                    e.code = 'ECONNREFUSED';
                    throw e;
                },
            });

            const res = await store.consume({
                namespace: 'login',
                ipKey: '203.0.113.10',
                accountKey: 'acc1',
                maxPerIp: 5,
                maxPerKey: 5,
                windowMs: 60000,
            });
            assert.equal(res.allowed, true);
            assert.equal(warned.length, 1);
            const entry = JSON.parse(warned[0]);
            assert.equal(entry.event, 'ratelimit.store_error');
            assert.equal(entry.meta.store, 'upstash_rest');
            assert.equal(entry.meta.error_name, 'Error');
            assert.equal(entry.meta.error_code, 'ECONNREFUSED');
            assert.equal(warned[0].includes(secretUrl), false);
            assert.equal(warned[0].includes(secretToken), false);
        } finally {
            defaultLogger.warn = origWarn;
        }
    });

    it('[L-5] DUAL_RATE_LIMIT_LUA memulihkan PEXPIRE pada cabang blocked jika PTTL == -1', () => {
        assert.match(DUAL_RATE_LIMIT_LUA, /if pttl == -1 then\s+redis\.call\('PEXPIRE', ipKey, windowMs\)/);
        assert.match(DUAL_RATE_LIMIT_LUA, /if pttl == -1 then\s+redis\.call\('PEXPIRE', accKey, windowMs\)/);
    });

    it('[L-6] & [M-2] redis.config men-decode password REDIS_URL ter-encode dan menegakkan production untuk APP_ENV huruf besar/spasi', () => {
        const decoded = loadRedisConfig({
            APP_ENV: ' PRODUCTION ',
            REDIS_URL: 'rediss://default:p%40ss%2Fword@redis.example.com:6379',
        });
        assert.equal(decoded.isProd, true);
        assert.equal(decoded.password, 'p@ss/word');
        assert.equal(decoded.hasUrlPassword, true);

        assert.throws(
            () => loadRedisConfig({ APP_ENV: ' PRODUCTION ' }),
            /memory.*tidak diizinkan/i
        );
    });

    it('REAUD-L01: Upstash REST menolak payload > 64 KiB dan melakukan fallback_memory / fail_closed 503', async () => {
        const { defaultLogger } = require('../../src/utils/logger.util');
        const origWarn = defaultLogger.warn;
        defaultLogger.warn = () => {};
        try {
            const hugeJsonResponse = () =>
                new Response(
                    JSON.stringify({ result: [1, 0], pad: 'x'.repeat(65 * 1024) }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                );

            const fbStore = createUpstashRedisRateLimitStore({
                restUrl: 'https://upstash.example.io',
                restToken: 'tok-1',
                failureMode: 'fallback_memory',
                fetchImpl: hugeJsonResponse,
            });
            const fbRes = await fbStore.consume({
                namespace: 'login',
                ipKey: '203.0.113.50',
                accountKey: 'acc-huge',
                maxPerIp: 5,
                maxPerKey: 5,
                windowMs: 60000,
            });
            assert.equal(fbRes.allowed, true);

            const fcStore = createUpstashRedisRateLimitStore({
                restUrl: 'https://upstash.example.io',
                restToken: 'tok-1',
                failureMode: 'fail_closed',
                fetchImpl: hugeJsonResponse,
            });
            await assert.rejects(
                () =>
                    fcStore.consume({
                        namespace: 'login',
                        ipKey: '203.0.113.50',
                        accountKey: 'acc-huge',
                        maxPerIp: 5,
                        maxPerKey: 5,
                        windowMs: 60000,
                    }),
                (err) => err.statusCode === 503
            );
        } finally {
            defaultLogger.warn = origWarn;
        }
    });
});
