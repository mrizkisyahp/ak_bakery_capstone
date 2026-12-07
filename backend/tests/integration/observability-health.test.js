const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');

const appModule = require('../../src/app');
const { createApp } = appModule;
const { startTestServer, pool, testDbConfig } = require('../helpers/testServer');
const { createLogger } = require('../../src/utils/logger.util');
const { loadRedisConfig } = require('../../src/config/redis.config');
const { hashPassword } = require('../../src/utils/password.util');
const { recordRequestOperationId } = require('../../src/utils/requestContext.util');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_obs_${Date.now()}`;

async function closeServerSafe(server) {
    if (!server) return;
    const p = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections?.();
    await p;
}

function createCaptureLogger() {
    const records = [];
    const logger = createLogger({
        level: 'debug',
        writeStdout: (line) => records.push(JSON.parse(line)),
        writeStderr: (line) => records.push(JSON.parse(line)),
    });
    return { logger, records };
}

describe('Slice 23 Integration: Structured Logging, Health Probes & Draining', () => {
    let ownerId;
    let ownerUsername;
    const ownerPassword = 'ObsOwner!123';
    const createdCategoryIds = [];

    before(async () => {
        await appModule.init();
        const passwordHash = await hashPassword(ownerPassword);
        ownerId = randomUUID();
        ownerUsername = `${TEST_PREFIX}_owner`;

        await pool.query(
            `INSERT INTO public.users (
                id, full_name, username, email, password, phone_number, address, role, is_active, must_change_password
             ) VALUES ($1, 'Observability Owner', $2, $3, $4, '081200008888', 'Jl. Observability', 'SUPERADMIN', true, false)`,
            [ownerId, ownerUsername, `${TEST_PREFIX}_owner@example.invalid`, passwordHash]
        );
    });

    after(async () => {
        if (createdCategoryIds.length > 0) {
            await pool.query(
                `DELETE FROM public.audit_logs WHERE entity_type = 'PRODUCT_CATEGORY' AND entity_id = ANY($1::uuid[])`,
                [createdCategoryIds]
            );
            await pool.query(`DELETE FROM public.product_categories WHERE id = ANY($1::uuid[])`, [
                createdCategoryIds,
            ]);
        }

        if (ownerId) {
            await pool.query(`DELETE FROM public.user_sessions WHERE user_id = $1`, [ownerId]);
            await pool.query(`DELETE FROM public.audit_logs WHERE actor_id = $1 OR entity_id = $2`, [
                ownerId,
                ownerId,
            ]);
            await pool.query(`DELETE FROM public.users WHERE id = $1`, [ownerId]);
        }
        await pool.end();
    });

    it('GET /health, /health/live, /health/ready membalas 200 dengan no-store dan X-Request-Id terverifikasi', async () => {
        const ctx = await startTestServer();
        try {
            for (const endpoint of ['/api/v1/health', '/api/v1/health/live', '/api/v1/health/ready']) {
                const res = await fetch(`${ctx.baseUrl}${endpoint}`);
                assert.equal(res.status, 200, `${endpoint} wajib 200`);
                assert.equal(res.headers.get('cache-control'), 'no-store');
                assert.ok(res.headers.get('x-request-id'));
            }

            const readyJson = await (await fetch(`${ctx.baseUrl}/api/v1/health/ready`)).json();
            assert.equal(readyJson.data.status, 'ready');
            assert.equal(readyJson.data.checks.database.status, 'ok');

            // Echo valid client X-Request-Id & replace invalid X-Request-Id
            const validId = 'fe-trace-12345678';
            const echoRes = await fetch(`${ctx.baseUrl}/api/v1/health/live`, {
                headers: { 'X-Request-Id': validId },
            });
            assert.equal(echoRes.headers.get('x-request-id'), validId);

            const badRes = await fetch(`${ctx.baseUrl}/api/v1/health/live`, {
                headers: { 'X-Request-Id': 'bad id !' },
            });
            const generatedId = badRes.headers.get('x-request-id');
            assert.ok(generatedId && generatedId !== 'bad id !');
        } finally {
            await ctx.close();
        }
    });

    it('Log JSON HTTP berkorelasi request_id -> operation_id audit_logs, bebas PII/secret & bebas public_code', async () => {
        const { logger, records } = createCaptureLogger();
        const customApp = createApp({ logger });
        const srv = await startTestServer(customApp);

        try {
            const clientReqId = `obs-req-${Date.now()}`;
            const loginRes = await fetch(`${srv.baseUrl}/api/v1/auth/login`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    'X-Request-Id': `${clientReqId}-login`,
                },
                body: JSON.stringify({ identifier: ownerUsername, password: ownerPassword }),
            });
            assert.equal(loginRes.status, 200);
            const cookie = loginRes.headers.getSetCookie()[0].split(';')[0];

            const catName = `${TEST_PREFIX}_Kategori`;
            const createRes = await fetch(`${srv.baseUrl}/api/v1/product-categories`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: cookie,
                    'X-Request-Id': clientReqId,
                },
                body: JSON.stringify({ name: catName }),
            });
            assert.equal(createRes.status, 201);
            const createdJson = await createRes.json();
            const catId = createdJson.data.category.id;
            createdCategoryIds.push(catId);

            const { rows: [auditRow] } = await pool.query(
                `SELECT operation_id FROM public.audit_logs WHERE entity_type = 'PRODUCT_CATEGORY' AND entity_id = $1`,
                [catId]
            );
            assert.ok(auditRow?.operation_id);

            const createLog = records.find(
                (r) => r.event === 'http.request' && r.request_id === clientReqId
            );
            assert.ok(createLog);
            assert.equal(createLog.method, 'POST');
            assert.equal(createLog.status_code, 201);
            assert.equal(createLog.actor_role, 'SUPERADMIN');
            assert.equal(createLog.actor_id, ownerId.toLowerCase());
            assert.equal(createLog.operation_id, auditRow.operation_id);

            const secretQrCode = 'SECRETQR99887766554433221100';
            const fbRes = await fetch(`${srv.baseUrl}/api/v1/public/feedback-links/${secretQrCode}`);
            assert.equal(fbRes.status, 404);
            const fbReqId = fbRes.headers.get('x-request-id');
            const fbLog = records.find((r) => r.event === 'http.request' && r.request_id === fbReqId);
            assert.ok(fbLog);
            assert.equal(fbLog.path, '/api/v1/public/feedback-links/:code');

            // [M-1] & [M-2] 404 fallback + double slash + query string tidak membocorkan public_code atau token QS
            const extraSecret = 'SECRET_QR_404_LEAK';
            const qsSecret = 'MY_SECRET_QS_TOKEN';
            const missRes = await fetch(
                `${srv.baseUrl}/api/v1/public/feedback-links/${extraSecret}/extra?token=${qsSecret}`
            );
            assert.equal(missRes.status, 404);
            const missBodyText = await missRes.text();
            assert.equal(missBodyText.includes(extraSecret), false);
            assert.equal(missBodyText.includes(qsSecret), false);

            const doubleSlashSecret = 'SECRET_QR_DOUBLE_SLASH';
            const doubleSlashRes = await fetch(
                `${srv.baseUrl}/api/v1/public//feedback-links/${doubleSlashSecret}`
            );
            assert.equal(doubleSlashRes.status, 404);

            // AUD-M03: %2d bypass dan 404 token reset tidak bocor ke respons 404 atau log JSON
            const pct2dSecret = 'SECRET_QR_PCT2D';
            const pct2dRes = await fetch(
                `${srv.baseUrl}/api/v1/public/feedback%2dlinks/${pct2dSecret}`
            );
            assert.equal(pct2dRes.status, 404);
            assert.equal((await pct2dRes.text()).includes(pct2dSecret), false);

            const resetSecret404 = 'rawResetToken1234567890abcdef';
            const reset404Res = await fetch(
                `${srv.baseUrl}/api/v1/auth/reset-password/${resetSecret404}`
            );
            assert.equal(reset404Res.status, 404);
            assert.equal((await reset404Res.text()).includes(resetSecret404), false);

            const allSerialized = JSON.stringify(records);
            assert.equal(allSerialized.includes(ownerPassword), false);
            assert.equal(allSerialized.includes(secretQrCode), false);
            assert.equal(allSerialized.includes(extraSecret), false);
            assert.equal(allSerialized.includes(qsSecret), false);
            assert.equal(allSerialized.includes(doubleSlashSecret), false);
            assert.equal(allSerialized.includes(pct2dSecret), false);
            assert.equal(allSerialized.includes(resetSecret404), false);
            assert.equal(allSerialized.includes(cookie), false);
            assert.equal(allSerialized.includes('example.invalid'), false);
        } finally {
            await customApp.shutdown?.();
            await srv.close();
        }
    });

    it('Readiness probe membalas 503 draining saat shutdown, 503 saat DB down, & degraded/503 saat Upstash gagal', async () => {
        // 1. Draining & DB outage checks
        const { logger, records } = createCaptureLogger();
        let dbFail = false;
        let handlerReached;
        const handlerReady = new Promise((resolve) => {
            handlerReached = resolve;
        });
        const abortOpId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

        const customApp = createApp({
            logger,
            db: {
                pool,
                query: (text, params) => {
                    if (dbFail) {
                        const err = new Error('password authentication failed for secret://pw@db');
                        err.code = 'ECONNREFUSED';
                        return Promise.reject(err);
                    }
                    return pool.query(text, params);
                },
            },
            onConfigureRoutes: (app) => {
                app.get('/api/v1/_obs-boom', () => {
                    throw new Error('Unhandled SQL postgres://u:s3cr3t@dummy-host.example/db crash');
                });
                app.get('/api/v1/_obs-abort', (req, res) => {
                    recordRequestOperationId(abortOpId);
                    handlerReached();
                    const timer = setTimeout(() => {
                        if (!res.writableEnded) res.end('ok');
                    }, 5000);
                    timer.unref?.();
                    req.on('close', () => clearTimeout(timer));
                });
            },
        });

        const srv = await startTestServer(customApp);
        try {
            dbFail = true;
            const dbErrRes = await fetch(`${srv.baseUrl}/api/v1/health/ready`);
            assert.equal(dbErrRes.status, 503);
            const dbErrJson = await dbErrRes.json();
            assert.equal(dbErrJson.data.status, 'not_ready');
            assert.equal(JSON.stringify(dbErrJson).includes('secret://'), false);

            dbFail = false;
            customApp.setShuttingDown(true);
            const drainRes = await fetch(`${srv.baseUrl}/api/v1/health/ready`);
            assert.equal(drainRes.status, 503);
            assert.equal((await drainRes.json()).data.status, 'draining');

            const boomRes = await fetch(`${srv.baseUrl}/api/v1/_obs-boom`);
            assert.equal(boomRes.status, 500);
            const boomLog = records.find((r) => r.event === 'http.error' && r.status_code === 500);
            assert.ok(boomLog);
            assert.equal(JSON.stringify(records).includes('s3cr3t'), false);

            // [M-3] Client abort mid-request masih merekam operation_id ke http.request log
            const abortReqId = 'req-http-abort-probe1';
            const ac = new AbortController();
            const pendingFetch = fetch(`${srv.baseUrl}/api/v1/_obs-abort`, {
                headers: { 'X-Request-Id': abortReqId },
                signal: ac.signal,
            }).catch(() => {});
            await handlerReady;
            ac.abort();
            await pendingFetch;

            let abortLog = null;
            for (let i = 0; i < 20; i += 1) {
                abortLog = records.find((r) => r.event === 'http.request' && r.request_id === abortReqId);
                if (abortLog) break;
                await new Promise((r) => setTimeout(r, 15));
            }
            assert.ok(abortLog);
            assert.equal(abortLog.aborted, true);
            assert.equal(abortLog.operation_id, abortOpId);
        } finally {
            await customApp.shutdown?.();
            await srv.close();
        }

        // 2. Ephemeral Upstash HTTP outage -> fallback_memory (200 degraded) vs fail_closed (503 not_ready)
        const upstashStub = http.createServer((req, res) => {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'upstash error' }));
        });
        await new Promise((resolve) => upstashStub.listen(0, '127.0.0.1', resolve));
        const upstashUrl = `http://127.0.0.1:${upstashStub.address().port}`;

        try {
            for (const [failureMode, expectedCode, expectedStatus] of [
                ['fallback_memory', 200, 'degraded'],
                ['fail_closed', 503, 'not_ready'],
            ]) {
                const redisCfg = loadRedisConfig({
                    RATE_LIMIT_STORE: 'upstash_rest',
                    UPSTASH_REDIS_REST_URL: upstashUrl,
                    UPSTASH_REDIS_REST_TOKEN: 'stub-token',
                    RATE_LIMIT_FAILURE_MODE: failureMode,
                    REDIS_COMMAND_TIMEOUT_MS: '500',
                });
                const upstashApp = createApp({ redisConfig: redisCfg });
                const upstashSrv = await startTestServer(upstashApp);
                try {
                    const r = await fetch(`${upstashSrv.baseUrl}/api/v1/health/ready`);
                    assert.equal(r.status, expectedCode);
                    const body = await r.json();
                    assert.equal(body.data.status, expectedStatus);
                } finally {
                    await upstashApp.shutdown?.();
                    await upstashSrv.close();
                }
            }
        } finally {
            await closeServerSafe(upstashStub);
        }

        assert.ok(testDbConfig.database);
    });

    it('AUD-M01: memulihkan idempotency PENDING stale dan melayani POST /api/v1/internal/idempotency/prune', async () => {
        const cronSecret = '0123456789abcdef0123456789abcdef';
        const customApp = createApp({
            aiConfig: {
                ...require('../../src/config/ai.config').loadAiConfig(),
                cronSecret,
            },
        });
        const srv = await startTestServer(customApp);
        const oldKey = `${TEST_PREFIX}_prune_old`;
        const freshKey = `${TEST_PREFIX}_prune_fresh`;
        const staleKey = `${TEST_PREFIX}_stale_pending`;

        try {
            const { createIdempotencyService, hashRequestPayload } = require('../../src/services/idempotency.service');
            const idemSvc = createIdempotencyService({
                db: { query: (...args) => pool.query(...args), pool },
                stalePendingMs: 60000,
            });
            const payload = { probe: true };
            const hash = hashRequestPayload(payload);

            // Seed old SUCCEEDED (40d old -> pruned), recent SUCCEEDED (1d old -> kept), and stale PENDING (5m old -> recovered)
            await pool.query(
                `INSERT INTO public.idempotency_records
                    (actor_scope, action, key, request_hash, response_status, state, completed_at, created_at)
                 VALUES
                    ($1, 'OBS_TEST', $2, $5, 200, 'SUCCEEDED', now() - interval '40 days', now() - interval '40 days'),
                    ($1, 'OBS_TEST', $3, $5, 200, 'SUCCEEDED', now() - interval '1 day', now() - interval '1 day'),
                    ($1, 'OBS_TEST', $4, $5, NULL, 'PENDING', NULL, now() - interval '5 minutes')`,
                [TEST_PREFIX, oldKey, freshKey, staleKey, hash]
            );

            await assert.rejects(
                () =>
                    idemSvc.executeIdempotent({
                        actorScope: TEST_PREFIX,
                        action: 'OBS_TEST',
                        key: staleKey,
                        payload,
                        execute: async () => ({ statusCode: 200, data: {} }),
                        loadReplayResponse: async () => ({}),
                    }),
                (err) => err.statusCode === 409 && /terhenti dan ditandai gagal/.test(err.message)
            );

            const { rows: [staleRow] } = await pool.query(
                `SELECT state, response_status FROM public.idempotency_records WHERE actor_scope = $1 AND key = $2`,
                [TEST_PREFIX, staleKey]
            );
            assert.equal(staleRow.state, 'FAILED');
            assert.equal(staleRow.response_status, 500);

            const badSecretRes = await fetch(`${srv.baseUrl}/api/v1/internal/idempotency/prune`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Cron-Secret': 'wrong' },
                body: JSON.stringify({}),
            });
            assert.equal(badSecretRes.status, 401);

            const pruneRes = await fetch(`${srv.baseUrl}/api/v1/internal/idempotency/prune`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Cron-Secret': cronSecret },
                body: JSON.stringify({ retention_days: 30, limit: 100 }),
            });
            assert.equal(pruneRes.status, 200);
            const pruneJson = await pruneRes.json();
            assert.equal(pruneJson.data.deleted_count >= 1, true);

            const { rows: remaining } = await pool.query(
                `SELECT key FROM public.idempotency_records WHERE actor_scope = $1 ORDER BY key`,
                [TEST_PREFIX]
            );
            assert.deepEqual(
                remaining.map((r) => r.key),
                [freshKey, staleKey].sort()
            );
        } finally {
            await pool.query(`DELETE FROM public.idempotency_records WHERE actor_scope = $1`, [TEST_PREFIX]);
            await customApp.shutdown?.();
            await srv.close();
        }
    });
});
