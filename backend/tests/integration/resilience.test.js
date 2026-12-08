const { startTestServer, pool, createTestPool, testDbConfig } = require('../helpers/testServer');
const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID, createHash } = require('node:crypto');

const appModule = require('../../src/app');
const { createApp } = appModule;
const { collectExpressRoutes, countMountedExpressRoutes } = require('../../src/openapi');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { loadAiConfig } = require('../../src/config/ai.config');
const { loadMailConfig } = require('../../src/config/mail.config');
const { loadDsConfig } = require('../../src/config/ds.config');
const { loadRedisConfig } = require('../../src/config/redis.config');
const { hashPassword } = require('../../src/utils/password.util');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_res_${Date.now()}`;

async function closeServerSafe(server) {
    if (!server) return;
    const p = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections?.();
    await p;
}

function createControllableHttpStub() {
    let handler = (req, res) => {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: true }));
    };
    const requests = [];
    const server = http.createServer(async (req, res) => {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        requests.push({
            method: req.method,
            url: req.url,
            headers: req.headers,
            body: Buffer.concat(chunks).toString('utf8'),
        });
        handler(req, res);
    });

    return {
        async start() {
            await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
            const { port } = server.address();
            return `http://127.0.0.1:${port}`;
        },
        setHandler(fn) {
            handler = fn;
        },
        requests,
        async close() {
            await closeServerSafe(server);
        },
    };
}

describe('Slice 22 Integration: Upstream Degradation & DB Timeout Resilience', () => {
    let ownerId;
    let ownerUsername;
    let ownerEmail;
    const ownerPassword = 'ResilienceOwner!123';
    const createdFaqIds = [];
    const createdChatTokenHashes = [];

    before(async () => {
        await appModule.init();
        const passwordHash = await hashPassword(ownerPassword);
        ownerId = randomUUID();
        ownerUsername = `${TEST_PREFIX}_owner`;
        ownerEmail = `${TEST_PREFIX}_owner@example.invalid`;

        await pool.query(
            `INSERT INTO public.users (
                id, full_name, username, email, password, phone_number, address, role, is_active, must_change_password
             ) VALUES ($1, 'Resilience Owner', $2, $3, $4, '081200009999', 'Jl. Uji Ketahanan', 'SUPERADMIN', true, false)`,
            [ownerId, ownerUsername, ownerEmail, passwordHash]
        );
    });

    after(async () => {
        if (createdFaqIds.length > 0) {
            await pool.query(
                `DELETE FROM public.sync_jobs WHERE entity_type = 'FAQ' AND entity_id = ANY($1::uuid[])`,
                [createdFaqIds]
            );
            await pool.query(`DELETE FROM public.faqs WHERE id = ANY($1::uuid[])`, [createdFaqIds]);
        }

        if (createdChatTokenHashes.length > 0) {
            await pool.query(
                `DELETE FROM public.chat_requests WHERE session_id IN (SELECT id FROM public.chat_sessions WHERE token_hash = ANY($1::text[]))`,
                [createdChatTokenHashes]
            );
            await pool.query(
                `DELETE FROM public.chat_messages WHERE session_id IN (SELECT id FROM public.chat_sessions WHERE token_hash = ANY($1::text[]))`,
                [createdChatTokenHashes]
            );
            await pool.query(`DELETE FROM public.chat_sessions WHERE token_hash = ANY($1::text[])`, [
                createdChatTokenHashes,
            ]);
        }

        if (ownerId) {
            await pool.query(`DELETE FROM public.account_tokens WHERE user_id = $1`, [ownerId]);
            await pool.query(`DELETE FROM public.user_sessions WHERE user_id = $1`, [ownerId]);
            await pool.query(`DELETE FROM public.audit_logs WHERE actor_id = $1 OR entity_id = $2`, [
                ownerId,
                ownerId,
            ]);
            await pool.query(`DELETE FROM public.users WHERE id = $1`, [ownerId]);
        }
        await pool.end();
    });

    async function loginOwner(baseUrl) {
        const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
            body: JSON.stringify({ identifier: ownerUsername, password: ownerPassword }),
        });
        assert.equal(res.status, 200);
        const setCookie = res.headers.getSetCookie();
        assert.ok(setCookie.length >= 1);
        return setCookie[0].split(';')[0];
    }

    it('1. PostgreSQL statement_timeout (57014 -> 504) & lock_timeout (55P03 -> 503) terpetakan aman tanpa bocor SQL', async () => {
        const fastStmtPool = createTestPool({
            applicationName: 'res_stmt_timeout',
            statementTimeout: 120,
            queryTimeout: 5000,
        });
        const holderPool = createTestPool({
            applicationName: 'res_lock_holder',
            statementTimeout: 5000,
        });

        const customApp = createApp({
            db: {
                pool: fastStmtPool,
                query: (text, params) => fastStmtPool.query(text, params),
            },
            onConfigureRoutes: (app) => {
                app.get('/api/v1/_test-stmt-timeout', async (req, res, next) => {
                    try {
                        await fastStmtPool.query('SELECT pg_sleep(1)');
                        res.json({ ok: true });
                    } catch (err) {
                        next(err);
                    }
                });
                app.get('/api/v1/_test-lock-timeout', async (req, res, next) => {
                    const client = await pool.connect();
                    try {
                        await client.query('BEGIN');
                        await client.query("SET LOCAL lock_timeout = '80ms'");
                        await client.query(`SELECT id FROM public.users WHERE id = $1 FOR UPDATE`, [ownerId]);
                        await client.query('COMMIT');
                        res.json({ ok: true });
                    } catch (err) {
                        await client.query('ROLLBACK').catch(() => {});
                        next(err);
                    } finally {
                        client.release();
                    }
                });
            },
        });

        let srv = null;
        let holderClient = null;
        try {
            assert.equal(collectExpressRoutes().length, countMountedExpressRoutes(appModule));
            srv = await startTestServer(customApp);
            holderClient = await holderPool.connect();

            const stmtRes = await fetch(`${srv.baseUrl}/api/v1/_test-stmt-timeout`);
            const stmtBody = await stmtRes.json();
            assert.equal(stmtRes.status, 504);
            assert.equal(stmtBody.status, 'error');
            assert.match(stmtBody.message, /melewati batas waktu/i);
            assert.equal(stmtBody.stack, undefined);

            await holderClient.query('BEGIN');
            await holderClient.query(`SELECT id FROM public.users WHERE id = $1 FOR UPDATE`, [ownerId]);

            const lockRes = await fetch(`${srv.baseUrl}/api/v1/_test-lock-timeout`);
            const lockBody = await lockRes.json();
            assert.equal(lockRes.status, 503);
            assert.equal(lockBody.status, 'error');
            assert.match(lockBody.message, /permintaan lain/i);
            assert.equal(lockBody.stack, undefined);
        } finally {
            if (holderClient) {
                await holderClient.query('ROLLBACK').catch(() => {});
                holderClient.release();
            }
            await customApp.shutdown?.();
            if (srv) {
                await srv.close();
            }
            await fastStmtPool.end();
            await holderPool.end();
        }
    });

    it('2. AI-Service FAQ Sync lambat (timeout) & down (503) tetap commit FAQ + outbox PENDING dengan last_error tersanitasi', async () => {
        const aiStub = createControllableHttpStub();
        const aiUrl = await aiStub.start();
        const secretKey = 'res_ai_secret_top_001';
        const cronSecret = 'res_cron_secret_at_least_32_characters_long';

        const aiConfig = {
            ...loadAiConfig(),
            baseUrl: aiUrl,
            apiKey: secretKey,
            syncTimeoutMs: 120,
            chatTimeoutMs: 120,
            leaseMs: 1500,
            chatStalePendingMs: 2000,
            cronSecret,
        };

        // Hanging upstream initially
        aiStub.setHandler(() => {
            // Never responds -> AbortSignal.timeout fires at 120ms
        });

        const customApp = createApp({ aiConfig });
        const srv = await startTestServer(customApp);
        try {
            const cookie = await loginOwner(srv.baseUrl);
            const faqRes = await fetch(`${srv.baseUrl}/api/v1/faqs`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: cookie,
                },
                body: JSON.stringify({
                    question: 'Apakah roti bertahan 3 hari?',
                    answer: 'Roti bertahan 2-3 hari pada suhu ruang bersih.',
                    is_active: true,
                }),
            });
            const faqBody = await faqRes.json();
            assert.equal(faqRes.status, 201);
            const faqId = faqBody.data.faq.id;
            createdFaqIds.push(faqId);

            // Hybrid try-now ran synchronously on slow stub -> verify TIMEOUT failure before switching to 503
            const { rows: [jobBefore] } = await pool.query(
                `SELECT status, attempt_count, last_error FROM public.sync_jobs WHERE entity_type = 'FAQ' AND entity_id = $1`,
                [faqId]
            );
            assert.ok(jobBefore);
            assert.equal(jobBefore.status, 'PENDING');
            assert.equal(jobBefore.attempt_count, 1);
            assert.ok(jobBefore.last_error);
            assert.match(jobBefore.last_error, /TIMEOUT/);
            assert.equal(jobBefore.last_error.includes(secretKey), false);

            // Switch stub to 503, force next_retry_at due, and run internal cron
            aiStub.setHandler((req, res) => {
                res.statusCode = 503;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ detail: `Qdrant down x-api-key=${secretKey}` }));
            });

            await pool.query(
                `UPDATE public.sync_jobs SET next_retry_at = now() - interval '1 second', locked_until = NULL WHERE entity_type = 'FAQ' AND entity_id = $1`,
                [faqId]
            );
            const cronRes = await fetch(`${srv.baseUrl}/api/v1/internal/sync-jobs/process`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Cron-Secret': cronSecret,
                },
                body: JSON.stringify({ limit: 5 }),
            });
            assert.equal(cronRes.status, 200);

            const { rows: [jobAfter] } = await pool.query(
                `SELECT status, attempt_count, last_error FROM public.sync_jobs WHERE entity_type = 'FAQ' AND entity_id = $1`,
                [faqId]
            );
            assert.equal(jobAfter.status, 'PENDING');
            assert.ok(jobAfter.attempt_count > jobBefore.attempt_count);
            assert.ok(jobAfter.last_error);
            assert.match(jobAfter.last_error, /HTTP_503/);
            assert.equal(jobAfter.last_error.includes(secretKey), false);
        } finally {
            await customApp.shutdown?.();
            await srv.close();
            await aiStub.close();
        }
    });

    it('3. Chatbot publik saat AI-Service lambat (504) & error (502) tetap menjaga pesan USER dan bebas bocor URL/key', async () => {
        const aiStub = createControllableHttpStub();
        const aiUrl = await aiStub.start();
        const secretKey = 'res_chat_api_secret_999';

        const aiConfig = {
            ...loadAiConfig(),
            baseUrl: aiUrl,
            apiKey: secretKey,
            syncTimeoutMs: 120,
            chatTimeoutMs: 120,
            leaseMs: 1500,
            chatStalePendingMs: 2000,
        };

        const customApp = createApp({ aiConfig });
        const srv = await startTestServer(customApp);
        try {
            // Case A: Slow/hanging AI -> 504
            aiStub.setHandler(() => {});
            const timeoutRes = await fetch(`${srv.baseUrl}/api/v1/public/chat/messages`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    'User-Agent': 'resilience-test-chat',
                },
                body: JSON.stringify({
                    message: 'Halo, kapan roti dipanggang?',
                    request_key: `req_to_${Date.now()}`,
                }),
            });
            const timeoutBody = await timeoutRes.json();
            assert.equal(timeoutRes.status, 504);
            assert.equal(JSON.stringify(timeoutBody).includes(secretKey), false);
            assert.equal(JSON.stringify(timeoutBody).includes(aiUrl), false);

            const chatCookie = timeoutRes.headers.getSetCookie()[0].split(';')[0];
            const rawChatToken = chatCookie.split('=').slice(1).join('=');
            createdChatTokenHashes.push(createHash('sha256').update(rawChatToken).digest('hex'));

            // Case B: Upstream 500 -> 502 with same session cookie
            aiStub.setHandler((req, res) => {
                res.statusCode = 500;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ detail: `Internal crash at ${aiUrl} key=${secretKey}` }));
            });
            const failRes = await fetch(`${srv.baseUrl}/api/v1/public/chat/messages`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: ORIGIN,
                    Cookie: chatCookie,
                    'User-Agent': 'resilience-test-chat',
                },
                body: JSON.stringify({
                    message: 'Bisa kirim ke Depok?',
                    request_key: `req_500_${Date.now()}`,
                }),
            });
            const failBody = await failRes.json();
            assert.equal(failRes.status, 502);
            assert.equal(JSON.stringify(failBody).includes(secretKey), false);
            assert.equal(JSON.stringify(failBody).includes(aiUrl), false);

            // Both USER messages must still be persisted & readable
            const histRes = await fetch(`${srv.baseUrl}/api/v1/public/chat/messages`, {
                headers: { Cookie: chatCookie },
            });
            const histBody = await histRes.json();
            assert.equal(histRes.status, 200);
            assert.equal(histBody.data.messages.length, 2);
            assert.ok(histBody.data.messages.every((m) => m.role === 'USER'));
        } finally {
            await customApp.shutdown?.();
            await srv.close();
            await aiStub.close();
        }
    });

    it('4. Proxy Forecast DS saat upstream lambat (504), error 500 (502), dan payload > 2 MB (502) aman tanpa kebocoran', async () => {
        const dsStub = createControllableHttpStub();
        const dsUrl = await dsStub.start();
        const dsSecret = 'res_ds_secret_key_888';

        const dsConfig = {
            ...loadDsConfig(),
            baseUrl: dsUrl,
            apiKey: dsSecret,
            forecastTimeoutMs: 120,
        };

        const customApp = createApp({ dsConfig });
        const srv = await startTestServer(customApp);
        const resCatId = randomUUID();
        const resProdId = randomUUID();
        try {
            const cSeed = await pool.connect();
            try {
                await cSeed.query('BEGIN');
                await cSeed.query(`SELECT set_config('app.current_actor_id', $1, true)`, [ownerId]);
                await cSeed.query(
                    `INSERT INTO public.product_categories (id, name, is_active) VALUES ($1, $2, true)`,
                    [resCatId, `${TEST_PREFIX}_Forecast_Cat`]
                );
                await cSeed.query(
                    `INSERT INTO public.products (
                        id, product_category_id, product_code, name, retail_price, hpp, is_active, can_sell_individually, is_published
                     ) VALUES ($1, $2, 'P015', $3, 15000.00, 6000.00, true, true, true)`,
                    [resProdId, resCatId, `${TEST_PREFIX}_Forecast_Prod`]
                );
                await cSeed.query('COMMIT');
            } catch (err) {
                await cSeed.query('ROLLBACK').catch(() => {});
                throw err;
            } finally {
                cSeed.release();
            }

            const cookie = await loginOwner(srv.baseUrl);
            const headers = {
                'Content-Type': 'application/json',
                Origin: ORIGIN,
                Cookie: cookie,
            };

            // A: Timeout -> 504
            dsStub.setHandler(() => {});
            const r1 = await fetch(`${srv.baseUrl}/api/v1/forecasts/demand`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ as_of_date: '2026-12-08', product_ids: [resProdId] }),
            });
            const b1 = await r1.json();
            assert.equal(r1.status, 504);
            assert.equal(JSON.stringify(b1).includes(dsSecret), false);
            assert.equal(JSON.stringify(b1).includes(dsUrl), false);

            // B: Upstream 500 -> 502
            dsStub.setHandler((req, res) => {
                res.statusCode = 500;
                res.end(`Exception on ${dsUrl} api_key=${dsSecret}`);
            });
            const r2 = await fetch(`${srv.baseUrl}/api/v1/forecasts/demand`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ as_of_date: '2026-12-08', product_ids: [resProdId] }),
            });
            const b2 = await r2.json();
            assert.equal(r2.status, 502);
            assert.equal(JSON.stringify(b2).includes(dsSecret), false);
            assert.equal(JSON.stringify(b2).includes(dsUrl), false);

            // C: Oversized streaming > 2MB -> 502
            dsStub.setHandler((req, res) => {
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/json');
                const chunk = Buffer.alloc(1024 * 600, 'a');
                for (let i = 0; i < 4; i += 1) {
                    res.write(chunk);
                }
                res.end();
            });
            const r3 = await fetch(`${srv.baseUrl}/api/v1/forecasts/demand`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ as_of_date: '2026-12-08', product_ids: [resProdId] }),
            });
            assert.equal(r3.status, 502);
        } finally {
            await pool.query(`DELETE FROM public.product_price_histories WHERE product_id = $1`, [resProdId]).catch(() => {});
            await pool.query(`DELETE FROM public.products WHERE id = $1`, [resProdId]).catch(() => {});
            await pool.query(`DELETE FROM public.product_categories WHERE id = $1`, [resCatId]).catch(() => {});
            await customApp.shutdown?.();
            await srv.close();
            await dsStub.close();
        }
    });

    it('5. Brevo Mail gagal/timeout saat forgot-password mengompensasi token reset dan menjaga HTTP 200 anti-enumerasi', async () => {
        const brevoStub = createControllableHttpStub();
        const brevoUrl = await brevoStub.start();
        const brevoKey = 'xkeysib-resilience-secret-0001';

        brevoStub.setHandler((req, res) => {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ message: `Brevo failure api-key=${brevoKey}` }));
        });

        const mailConfig = {
            ...loadMailConfig(),
            provider: 'brevo',
            brevoApiBaseUrl: brevoUrl,
            brevoApiKey: brevoKey,
            fromAddress: 'noreply@example.invalid',
            fromName: 'AK Test',
            timeoutMs: 150,
            frontendBaseUrl: 'http://localhost:3000',
            passwordResetPath: '/reset-password',
        };

        const customApp = createApp({ mailConfig });
        const srv = await startTestServer(customApp);
        try {
            const fpRes = await fetch(`${srv.baseUrl}/api/v1/auth/forgot-password`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                body: JSON.stringify({ email: ownerEmail }),
            });
            assert.equal(fpRes.status, 200);

            await customApp.locals.flushPendingMailTasks();

            const { rows: tokens } = await pool.query(
                `SELECT used_at FROM public.account_tokens WHERE user_id = $1 AND purpose = 'PASSWORD_RESET'`,
                [ownerId]
            );
            assert.ok(tokens.length >= 1);
            assert.ok(tokens.every((t) => t.used_at !== null), 'Token harus dikompensasi saat mail gagal');

            const { rows: auditRows } = await pool.query(
                `SELECT action, before_data, after_data, reason FROM public.audit_logs WHERE entity_id = $1 AND action = 'USER_PASSWORD_RESET_DELIVERY_FAILED'`,
                [ownerId]
            );
            assert.ok(auditRows.length >= 1);
            assert.equal(JSON.stringify(auditRows).includes(brevoKey), false);
        } finally {
            await customApp.shutdown?.();
            await srv.close();
            await brevoStub.close();
        }
    });

    it('6. Upstash Redis lambat/down: fallback_memory tetap menjaga 429, sedangkan fail_closed mengembalikan 503', async () => {
        const upstashStub = createControllableHttpStub();
        const upstashToken = 'upstash_res_token_secret_123';

        try {
            const upstashUrl = await upstashStub.start();
            upstashStub.setHandler(() => {}); // Hang forever -> trigger redis command timeout (80ms)

            const authCfg = {
                ...loadAuthConfig(),
                rateLimitMax: 2,
                rateLimitIpMax: 10,
            };

            const baseRedisCfg = {
                ...loadRedisConfig(),
                store: 'upstash_rest',
                upstashRestUrl: upstashUrl,
                upstashRestToken: upstashToken,
                commandTimeoutMs: 80,
                keyPrefix: 'res_test_rl',
            };

            // Mode A: fallback_memory
            const origWarn = console.warn;
            const warnLogs = [];
            console.warn = (...args) => {
                warnLogs.push(args.map((a) => String(a)).join(' '));
            };
            const fallbackApp = createApp({
                authConfig: authCfg,
                redisConfig: { ...baseRedisCfg, failureMode: 'fallback_memory' },
            });
            let srvA = null;
            try {
                srvA = await startTestServer(fallbackApp);
                const payload = JSON.stringify({ identifier: 'nobody_res_test', password: 'WrongPassword1!' });
                const headers = { 'Content-Type': 'application/json', Origin: ORIGIN };

                const r1 = await fetch(`${srvA.baseUrl}/api/v1/auth/login`, { method: 'POST', headers, body: payload });
                const r2 = await fetch(`${srvA.baseUrl}/api/v1/auth/login`, { method: 'POST', headers, body: payload });
                const r3 = await fetch(`${srvA.baseUrl}/api/v1/auth/login`, { method: 'POST', headers, body: payload });

                assert.equal(r1.status, 401);
                assert.equal(r2.status, 401);
                assert.equal(r3.status, 429);
                for (const msg of warnLogs) {
                    assert.equal(msg.includes(upstashToken), false);
                    assert.equal(msg.includes(upstashUrl), false);
                }
            } finally {
                console.warn = origWarn;
                await fallbackApp.shutdown?.();
                if (srvA) {
                    await srvA.close();
                }
            }

            // Mode B: fail_closed -> 503
            const failClosedApp = createApp({
                authConfig: authCfg,
                redisConfig: { ...baseRedisCfg, failureMode: 'fail_closed' },
            });
            let srvB = null;
            try {
                srvB = await startTestServer(failClosedApp);
                const rClosed = await fetch(`${srvB.baseUrl}/api/v1/auth/login`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
                    body: JSON.stringify({ identifier: 'nobody_res_test', password: 'WrongPassword1!' }),
                });
                const bodyClosed = await rClosed.json();
                assert.equal(rClosed.status, 503);
                assert.equal(JSON.stringify(bodyClosed).includes(upstashToken), false);
                assert.equal(JSON.stringify(bodyClosed).includes(upstashUrl), false);
            } finally {
                await failClosedApp.shutdown?.();
                if (srvB) {
                    await srvB.close();
                }
            }
        } finally {
            await upstashStub.close();
        }
    });
});
