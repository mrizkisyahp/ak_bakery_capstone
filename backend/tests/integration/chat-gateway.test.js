const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { startTestServer, pool, createTestPool } = require('../helpers/testServer');

const appModule = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { loadAiConfig } = require('../../src/config/ai.config');
const { createAiChatClient } = require('../../src/services/aiChatClient.service');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_chat_${Date.now()}`;
const AI_SECRET = 'integration-test-chat-ai-key-secret';
const CRON_SECRET = 'integration-test-chat-cron-secret';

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
        `terminasi koneksi PostgreSQL ${applicationName}`
    );
    const unclosed = rows.filter((row) => !row.terminated);
    if (unclosed.length > 0) {
        throw new Error(
            `Masih ada backend PostgreSQL ${applicationName} yang gagal diterminasi: ${unclosed
                .map((r) => r.pid)
                .join(', ')}`
        );
    }
}

function extractSetCookieValue(headers, cookieName) {
    const rawCookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
    const prefix = `${cookieName}=`;
    for (const raw of rawCookies) {
        if (raw.startsWith(prefix)) {
            const semiIdx = raw.indexOf(';');
            const rawVal = semiIdx === -1 ? raw.slice(prefix.length) : raw.slice(prefix.length, semiIdx);
            try {
                return { value: decodeURIComponent(rawVal), raw };
            } catch {
                return { value: rawVal, raw };
            }
        }
    }
    return null;
}

describe('Slice 17 Integration: Public Chatbot Gateway & Retention', () => {
    let baseUrl;
    let closeMainServer;
    let mockAiServer;
    let mockAiBaseUrl;
    let aiBehavior;
    let aiCalls = [];
    let authConfig;
    let aiConfig;
    let auditBeforeCount = 0;

    const createdUserIds = [];
    const createdChatSessionIds = [];
    let ownerCookie;
    let adminCookie;
    let spgCookie;
    let ownerSessionId;
    let ownerId;

    async function trackSessionFromResponse(res) {
        const cookieInfo = extractSetCookieValue(res.headers, aiConfig.chatCookieName);
        if (cookieInfo && /^[0-9a-f]{64}$/.test(cookieInfo.value)) {
            const { rows } = await pool.query(
                `SELECT id FROM public.chat_sessions WHERE token_hash = $1`,
                [hashToken(cookieInfo.value)]
            );
            if (rows[0] && !createdChatSessionIds.includes(rows[0].id)) {
                createdChatSessionIds.push(rows[0].id);
            }
        }
        return cookieInfo;
    }

    async function createUserAndSession(role, suffix) {
        const passwordHash = await hashPassword('Password123!');
        const username = `${TEST_PREFIX}_${suffix}`;
        const email = `${username}@example.test`;
        const { rows: [user] } = await pool.query(
            `INSERT INTO public.users (username, email, password, full_name, phone_number, address, role, is_active, must_change_password)
             VALUES ($1, $2, $3, $4, '08123456789', 'Jl. Testing', $5::public.user_role, true, false)
             RETURNING id, username, role`,
            [username, email, passwordHash, `User ${suffix}`, role]
        );
        createdUserIds.push(user.id);

        const rawToken = generateToken();
        const { rows: [session] } = await pool.query(
            `INSERT INTO public.user_sessions (user_id, token, expires_at)
             VALUES ($1, $2, now() + interval '1 day')
             RETURNING id`,
            [user.id, hashToken(rawToken)]
        );

        return {
            user,
            sessionId: session.id,
            cookie: `${authConfig.sessionCookieName}=${rawToken}`,
        };
    }

    async function createBackdatedChatSession({ messagesSpec, expiresOffsetSql = "interval '30 days'" }) {
        const rawToken = generateToken();
        const tokenHash = hashToken(rawToken);
        const { rows: [session] } = await pool.query(
            `INSERT INTO public.chat_sessions (token_hash, last_activity_at, expires_at, created_at)
             VALUES ($1, now() - interval '35 days', now() + ${expiresOffsetSql}, now() - interval '35 days')
             RETURNING id`,
            [tokenHash]
        );
        createdChatSessionIds.push(session.id);

        const insertedMessages = [];
        for (const item of messagesSpec) {
            const replyToId =
                item.replyToIndex !== undefined ? insertedMessages[item.replyToIndex].id : null;
            const { rows: [msg] } = await pool.query(
                `INSERT INTO public.chat_messages (session_id, role, content, reply_to_id, model_name, intent, created_at)
                 VALUES ($1, $2::public.chat_role, $3, $4, $5, $6, now() - ($7::int * interval '1 day'))
                 RETURNING id, role, content, reply_to_id, created_at`,
                [
                    session.id,
                    item.role,
                    item.content,
                    replyToId,
                    item.modelName ?? null,
                    item.intent ?? null,
                    item.ageDays,
                ]
            );
            insertedMessages.push(msg);

            if (item.requestStatus) {
                await pool.query(
                    `INSERT INTO public.chat_requests (session_id, user_message_id, request_key, status, error_code, finished_at, created_at)
                     VALUES ($1, $2, $3, $4::public.request_status, $5, $6, now() - ($7::int * interval '1 day'))`,
                    [
                        session.id,
                        msg.id,
                        item.requestKey || `rk-${msg.id}`,
                        item.requestStatus,
                        item.requestStatus === 'FAILED' ? item.errorCode || 'AI_TIMEOUT' : null,
                        item.requestStatus === 'PENDING' ? null : new Date(),
                        item.ageDays,
                    ]
                );
            }
        }

        return {
            sessionId: session.id,
            rawToken,
            cookie: `${aiConfig.chatCookieName}=${rawToken}`,
            messages: insertedMessages,
        };
    }

    before(async () => {
        authConfig = loadAuthConfig();

        mockAiServer = http.createServer(async (req, res) => {
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            const rawBody = Buffer.concat(chunks).toString('utf8');
            let parsed = null;
            try {
                parsed = rawBody ? JSON.parse(rawBody) : null;
            } catch {
                parsed = rawBody;
            }

            const callRecord = {
                method: req.method,
                url: req.url,
                apiKey: req.headers['x-api-key'],
                body: parsed,
            };
            aiCalls.push(callRecord);

            const result = await aiBehavior(callRecord);
            res.statusCode = result.status || 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(result.body));
        });

        await new Promise((resolve) => mockAiServer.listen(0, '127.0.0.1', resolve));
        const aiPort = mockAiServer.address().port;
        mockAiBaseUrl = `http://127.0.0.1:${aiPort}`;

        aiConfig = loadAiConfig({
            AI_SERVICE_BASE_URL: mockAiBaseUrl,
            AI_SERVICE_API_KEY: AI_SECRET,
            AI_SERVICE_CHAT_TIMEOUT_MS: '1500',
            CHAT_STALE_PENDING_MS: '5000',
            SYNC_JOB_CRON_SECRET: CRON_SECRET,
            CHAT_RATE_LIMIT_WINDOW_MS: '60000',
            CHAT_RATE_LIMIT_MAX: '50',
            CHAT_RATE_LIMIT_IP_MAX: '100',
            CHAT_READ_RATE_LIMIT_MAX: '100',
            CHAT_READ_RATE_LIMIT_IP_MAX: '200',
        });

        const app = appModule.createApp({
            authConfig,
            aiConfig,
            aiChatClient: createAiChatClient({ aiConfig }),
        });

        const started = await startTestServer(app);
        baseUrl = started.baseUrl;
        closeMainServer = started.close;

        const owner = await createUserAndSession('SUPERADMIN', 'owner');
        const admin = await createUserAndSession('ADMIN', 'admin');
        const spg = await createUserAndSession('SPG', 'spg');
        ownerId = owner.user.id;
        ownerSessionId = owner.sessionId;
        ownerCookie = owner.cookie;
        adminCookie = admin.cookie;
        spgCookie = spg.cookie;

        const { rows: [auditCountRow] } = await pool.query(
            `SELECT COUNT(*)::int AS total FROM public.audit_logs`
        );
        auditBeforeCount = auditCountRow.total;
    });

    afterEach(() => {
        aiCalls = [];
        aiBehavior = async () => ({
            status: 200,
            body: {
                success: true,
                answer: 'Halo! Roti tersedia setiap hari pukul 08.00-20.00 WIB.',
                intent: 'faq_general',
                model_name: 'qwen-test',
            },
        });
    });

    after(async () => {
        try {
            if (createdChatSessionIds.length > 0) {
                await pool.query(`DELETE FROM public.chat_sessions WHERE id = ANY($1::uuid[])`, [
                    createdChatSessionIds,
                ]);
            }
            if (createdUserIds.length > 0) {
                await pool.query(`DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])`, [
                    createdUserIds,
                ]);
                await pool.query(`DELETE FROM public.users WHERE id = ANY($1::uuid[])`, [
                    createdUserIds,
                ]);
            }
        } finally {
            await closeMainServer?.();
            await closeServer(mockAiServer);
        }
    });

    it('happy path publik: menerbitkan cookie HttpOnly anonim, menyimpan USER + ASSISTANT + chat_requests SUCCEEDED, isolasi history & validasi', async () => {
        aiBehavior = async () => ({
            status: 200,
            body: {
                success: true,
                answer: 'Ya, Adiskirani Bakery menerima pesanan snack box mulai 20 pax.',
                intent: 'faq_snackbox',
                model_name: 'qwen-2.5-7b',
            },
        });

        // 1. Visitor baru tanpa cookie -> GET mengembalikan kosong tanpa membuat sesi DB
        const emptyHistoryRes = await fetch(`${baseUrl}/api/v1/public/chat/messages`);
        assert.equal(emptyHistoryRes.status, 200);
        assert.equal(emptyHistoryRes.headers.get('cache-control'), 'no-store');
        const emptyHistoryBody = await emptyHistoryRes.json();
        assert.equal(emptyHistoryBody.data.session, null);
        assert.deepEqual(emptyHistoryBody.data.messages, []);

        // 2. Visitor A mengirim pesan -> 201 + Set-Cookie HttpOnly ak_chat_session
        const postRes = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
            method: 'POST',
            headers: {
                Origin: ORIGIN,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                message: '  Apakah bisa pesan snack box?  ',
                request_key: 'rk-happy-1',
            }),
        });
        assert.equal(postRes.status, 201);
        assert.equal(postRes.headers.get('cache-control'), 'no-store');
        const cookieInfo = await trackSessionFromResponse(postRes);
        assert.ok(cookieInfo, 'Cookie ak_chat_session wajib diterbitkan');
        assert.match(cookieInfo.value, /^[0-9a-f]{64}$/);
        assert.match(cookieInfo.raw, /HttpOnly/i);
        assert.equal(cookieInfo.raw.includes(authConfig.sessionCookieName), false);

        const postBody = await postRes.json();
        assert.equal(postBody.status, 'success');
        assert.equal(postBody.data.idempotent_replay, false);
        assert.equal(postBody.data.user_message.role, 'USER');
        assert.equal(postBody.data.user_message.content, 'Apakah bisa pesan snack box?');
        assert.equal(postBody.data.assistant_message.role, 'ASSISTANT');
        assert.equal(
            postBody.data.assistant_message.reply_to_id,
            postBody.data.user_message.id
        );
        assert.equal('intent' in postBody.data.assistant_message, false);
        assert.equal('model_name' in postBody.data.assistant_message, false);
        assert.equal('request' in postBody.data.user_message, false);
        assert.equal(postBody.data.request.status, 'SUCCEEDED');
        assert.equal('error_code' in postBody.data.request, false);
        assert.equal(postBody.data.session.token_hash, undefined);

        // Verifikasi token_hash di DB bukan raw token, dan model_name/intent tetap tersimpan internal
        const { rows: [dbSession] } = await pool.query(
            `SELECT token_hash FROM public.chat_sessions WHERE id = $1`,
            [postBody.data.session.id]
        );
        assert.equal(dbSession.token_hash, hashToken(cookieInfo.value));
        assert.notEqual(dbSession.token_hash, cookieInfo.value);

        const { rows: [dbAssistantMsg] } = await pool.query(
            `SELECT model_name, intent FROM public.chat_messages WHERE id = $1`,
            [postBody.data.assistant_message.id]
        );
        assert.equal(dbAssistantMsg.intent, 'faq_snackbox');
        assert.equal(dbAssistantMsg.model_name, 'qwen-2.5-7b');

        // 3. Visitor A membaca riwayat miliknya via GET + cookie
        const visitorACookie = `${aiConfig.chatCookieName}=${cookieInfo.value}`;
        const historyARes = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
            headers: { Cookie: visitorACookie },
        });
        assert.equal(historyARes.status, 200);
        const historyABody = await historyARes.json();
        assert.equal(historyABody.data.session.id, postBody.data.session.id);
        assert.equal(historyABody.data.messages.length, 2);
        assert.equal(historyABody.data.messages[0].role, 'USER');
        assert.equal('request' in historyABody.data.messages[0], false);
        assert.equal(historyABody.data.messages[1].role, 'ASSISTANT');
        assert.equal('model_name' in historyABody.data.messages[1], false);
        assert.equal('intent' in historyABody.data.messages[1], false);

        // 4. Header Idempotency-Key fallback + minimal FastAPI { answer } response (tanpa success/intent/model_name)
        aiBehavior = async () => ({
            status: 200,
            body: { answer: 'Harga mulai Rp15.000 per kotak.' },
        });
        const headerKeyRes = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
            method: 'POST',
            headers: {
                Origin: ORIGIN,
                Cookie: visitorACookie,
                'Content-Type': 'application/json',
                'Idempotency-Key': 'rk-happy-header-2',
            },
            body: JSON.stringify({ message: 'Mulai harga berapa?' }),
        });
        assert.equal(headerKeyRes.status, 201);
        const headerKeyBody = await headerKeyRes.json();
        assert.equal(headerKeyBody.data.session.id, postBody.data.session.id);
        assert.equal('intent' in headerKeyBody.data.assistant_message, false);
        assert.equal('model_name' in headerKeyBody.data.assistant_message, false);

        // 5. Isolasi Visitor B (cookie palsu / tidak cocok -> kosong + clear-cookie, tidak bocor history A)
        const forgedRes = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
            headers: { Cookie: `${aiConfig.chatCookieName}=${'f'.repeat(64)}` },
        });
        assert.equal(forgedRes.status, 200);
        const forgedBody = await forgedRes.json();
        assert.equal(forgedBody.data.session, null);
        assert.deepEqual(forgedBody.data.messages, []);
        const clearedCookie = extractSetCookieValue(forgedRes.headers, aiConfig.chatCookieName);
        assert.ok(clearedCookie && clearedCookie.value === '');

        // 6. Origin check (403), Content-Type 415, missing/mismatch request_key (400), >2000 char (400)
        const noOrigin = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: 'Hai', request_key: 'rk-o1' }),
        });
        assert.equal(noOrigin.status, 403);

        const wrongCt = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'text/plain' },
            body: 'Hai',
        });
        assert.equal(wrongCt.status, 415);

        const missingKey = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: 'Hai' }),
        });
        assert.equal(missingKey.status, 400);

        const mismatchKey = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
            method: 'POST',
            headers: {
                Origin: ORIGIN,
                'Content-Type': 'application/json',
                'Idempotency-Key': 'rk-a',
            },
            body: JSON.stringify({ message: 'Hai', request_key: 'rk-b' }),
        });
        assert.equal(mismatchKey.status, 400);

        const tooLong = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: 'a'.repeat(2001), request_key: 'rk-long' }),
        });
        assert.equal(tooLong.status, 400);
    });

    it('kegagalan AI tetap menyimpan pesan USER + chat_requests FAILED tanpa membocorkan secret, dan rate limiter mengembalikan 429', async () => {
        // Simulasikan FastAPI mengembalikan 401 dengan pesan yang meniru kebocoran internal -> backend harus sanitasi!
        aiBehavior = async () => ({
            status: 401,
            body: { detail: `Unauthorized key ${AI_SECRET}` },
        });

        const failRes = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: 'Apakah hari ini buka?', request_key: 'rk-fail-1' }),
        });
        assert.equal(failRes.status, 502);
        const failText = await failRes.text();
        assert.equal(failText.includes(AI_SECRET), false);
        const failBody = JSON.parse(failText);
        assert.equal(failBody.status, 'error');
        assert.equal(failBody.data.user_message.content, 'Apakah hari ini buka?');
        assert.equal(failBody.data.assistant_message, null);
        assert.equal(failBody.data.request.status, 'FAILED');
        assert.equal('error_code' in failBody.data.request, false);
        assert.equal('request' in failBody.data.user_message, false);
        assert.ok(failBody.data.request.finished_at);
        const { rows: [dbFailedReq] } = await pool.query(
            `SELECT error_code FROM public.chat_requests WHERE id = $1`,
            [failBody.data.request.id]
        );
        assert.equal(dbFailedReq.error_code, 'AI_AUTH_ERROR');

        const cookieInfo = await trackSessionFromResponse(failRes);
        assert.ok(cookieInfo && /^[0-9a-f]{64}$/.test(cookieInfo.value));
        const visitorCookie = `${aiConfig.chatCookieName}=${cookieInfo.value}`;

        // Pesan USER tetap muncul di history GET
        const histRes = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
            headers: { Cookie: visitorCookie },
        });
        const histBody = await histRes.json();
        assert.equal(histBody.data.messages.length, 1);
        assert.equal('request' in histBody.data.messages[0], false);

        // Replay request_key yang sama setelah FAILED -> 409
        const retrySameKey = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: visitorCookie, 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: 'Apakah hari ini buka?', request_key: 'rk-fail-1' }),
        });
        assert.equal(retrySameKey.status, 409);

        // Request_key baru pada sesi yang sama -> 201
        aiBehavior = async () => ({ status: 200, body: { success: true, answer: 'Buka kak!' } });
        const retryNewKey = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: visitorCookie, 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: 'Apakah hari ini buka?', request_key: 'rk-fail-2' }),
        });
        assert.equal(retryNewKey.status, 201);

        // Strict rate limiter 429 + Retry-After pada instance app terisolasi
        const strictAiConfig = loadAiConfig({
            AI_SERVICE_BASE_URL: mockAiBaseUrl,
            AI_SERVICE_API_KEY: AI_SECRET,
            CHAT_RATE_LIMIT_MAX: '2',
            CHAT_RATE_LIMIT_IP_MAX: '2',
        });
        const strictApp = appModule.createApp({
            authConfig,
            aiConfig: strictAiConfig,
            aiChatClient: createAiChatClient({ aiConfig: strictAiConfig }),
        });
        const strictServer = await startTestServer(strictApp);
        try {
            const rl1 = await fetch(`${strictServer.baseUrl}/api/v1/public/chat/messages`, {
                method: 'POST',
                headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: 'Pesan 1', request_key: 'rk-rl-1' }),
            });
            await trackSessionFromResponse(rl1);
            assert.equal(rl1.status, 201);
            const c1 = extractSetCookieValue(rl1.headers, strictAiConfig.chatCookieName);

            const rl2 = await fetch(`${strictServer.baseUrl}/api/v1/public/chat/messages`, {
                method: 'POST',
                headers: {
                    Origin: ORIGIN,
                    Cookie: `${strictAiConfig.chatCookieName}=${c1.value}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ message: 'Pesan 2', request_key: 'rk-rl-2' }),
            });
            assert.equal(rl2.status, 201);

            const rl3 = await fetch(`${strictServer.baseUrl}/api/v1/public/chat/messages`, {
                method: 'POST',
                headers: {
                    Origin: ORIGIN,
                    Cookie: `${strictAiConfig.chatCookieName}=${c1.value}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ message: 'Pesan 3', request_key: 'rk-rl-3' }),
            });
            assert.equal(rl3.status, 429);
            assert.ok(Number(rl3.headers.get('retry-after')) >= 1);
        } finally {
            await strictServer.close();
        }
    });

    it('Race Test 1 (PostgreSQL nyata): submit paralel (session_id, request_key) identik menghasilkan tepat 1 pesan & 1 panggilan AI, lalu replay 200', async () => {
        // Seed 1 sesi valid dahulu
        aiBehavior = async () => ({ status: 200, body: { success: true, answer: 'Siap!' } });
        const initRes = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: 'Halo awal', request_key: 'rk-race1-init' }),
        });
        assert.equal(initRes.status, 201);
        const cookieInfo = await trackSessionFromResponse(initRes);
        const sessionCookie = `${aiConfig.chatCookieName}=${cookieInfo.value}`;
        const initBody = await initRes.json();
        const sessionId = initBody.data.session.id;

        aiCalls = [];
        const aiEntered = createDeferred();
        const aiRelease = createDeferred();
        const pendingDeferredReleases = [aiRelease];
        const abortController = new AbortController();

        aiBehavior = async () => {
            aiEntered.resolve();
            await aiRelease.promise;
            return {
                status: 200,
                body: { success: true, answer: 'Balasan race 1', intent: 'faq', model_name: 'qwen' },
            };
        };

        try {
            const p1 = fetch(`${baseUrl}/api/v1/public/chat/messages`, {
                method: 'POST',
                signal: raceSignal(abortController),
                headers: { Origin: ORIGIN, Cookie: sessionCookie, 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: 'Tanya paralel?', request_key: 'rk-race1-dup' }),
            });
            p1.catch(() => {});

            await waitWithTimeout(aiEntered.promise, 4000, 'AI call #1 masuk');

            // Kirim request ke-2 dengan session & request_key sama persis saat #1 in-flight
            const res2 = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
                method: 'POST',
                signal: raceSignal(abortController),
                headers: { Origin: ORIGIN, Cookie: sessionCookie, 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: 'Tanya paralel?', request_key: 'rk-race1-dup' }),
            });
            assert.equal(res2.status, 409);

            aiRelease.resolve();
            const res1 = await waitWithTimeout(p1, 4000, 'respons POST #1 selesai');
            assert.equal(res1.status, 201);
            assert.equal(aiCalls.length, 1);

            // Replay #3 dengan payload sama -> 200 idempotent_replay, tanpa memanggil AI lagi
            const res3 = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
                method: 'POST',
                headers: { Origin: ORIGIN, Cookie: sessionCookie, 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: 'Tanya paralel?', request_key: 'rk-race1-dup' }),
            });
            assert.equal(res3.status, 200);
            const body3 = await res3.json();
            assert.equal(body3.data.idempotent_replay, true);
            assert.equal(body3.data.assistant_message.content, 'Balasan race 1');
            assert.equal(aiCalls.length, 1);

            // Replay dengan pesan berbeda -> 409
            const res4 = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
                method: 'POST',
                headers: { Origin: ORIGIN, Cookie: sessionCookie, 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: 'Pesan lain?', request_key: 'rk-race1-dup' }),
            });
            assert.equal(res4.status, 409);

            const { rows: [counts] } = await pool.query(
                `SELECT COUNT(*) FILTER (WHERE role = 'USER')::int AS user_cnt,
                        COUNT(*) FILTER (WHERE role = 'ASSISTANT')::int AS assistant_cnt
                 FROM public.chat_messages
                 WHERE session_id = $1`,
                [sessionId]
            );
            assert.equal(counts.user_cnt, 2);
            assert.equal(counts.assistant_cnt, 2);
        } finally {
            for (const d of pendingDeferredReleases) d.resolve();
            abortController.abort();
        }
    });

    it('evaluasi owner (SUPERADMIN-only tanpa token_hash) + RBAC pre-validasi ADMIN/SPG/401 & verifikasi retensi 30 hari + zero audit copy', async () => {
        // Buat 2 sesi terbackdate + 1 sesi aktif
        const expiredAllOld = await createBackdatedChatSession({
            messagesSpec: [
                { role: 'USER', content: 'Pesan 35 hari lalu', ageDays: 35, requestStatus: 'SUCCEEDED', requestKey: 'rk-old-1' },
                { role: 'ASSISTANT', content: 'Balasan 35 hari lalu', ageDays: 35, replyToIndex: 0 },
            ],
        });

        const boundaryMixed = await createBackdatedChatSession({
            messagesSpec: [
                { role: 'USER', content: 'Pesan 31 hari lalu', ageDays: 31, requestStatus: 'FAILED', errorCode: 'AI_TIMEOUT', requestKey: 'rk-mix-1' },
                { role: 'ASSISTANT', content: 'Balasan 29 hari lalu', ageDays: 29, replyToIndex: 0 },
            ],
        });

        const activeRecent = await createBackdatedChatSession({
            messagesSpec: [
                { role: 'USER', content: 'Pesan 5 hari lalu', ageDays: 5, requestStatus: 'SUCCEEDED', requestKey: 'rk-act-1' },
                { role: 'ASSISTANT', content: 'Balasan 5 hari lalu', ageDays: 5, replyToIndex: 0 },
            ],
        });

        // Unauthenticated -> 401
        assert.equal((await fetch(`${baseUrl}/api/v1/chat-sessions`)).status, 401);
        assert.equal((await fetch(`${baseUrl}/api/v1/chat-requests`)).status, 401);

        // ADMIN & SPG -> 403 pre-validasi bahkan dengan UUID/query invalid
        for (const staffCookie of [adminCookie, spgCookie]) {
            const s1 = await fetch(`${baseUrl}/api/v1/chat-sessions?sort_by=invalid`, {
                headers: { Cookie: staffCookie },
            });
            assert.equal(s1.status, 403);

            const s2 = await fetch(`${baseUrl}/api/v1/chat-sessions/not-uuid`, {
                headers: { Cookie: staffCookie },
            });
            assert.equal(s2.status, 403);

            const s3 = await fetch(`${baseUrl}/api/v1/chat-sessions/not-uuid/messages`, {
                headers: { Cookie: staffCookie },
            });
            assert.equal(s3.status, 403);

            const s4 = await fetch(`${baseUrl}/api/v1/chat-requests?status=BAD`, {
                headers: { Cookie: staffCookie },
            });
            assert.equal(s4.status, 403);

            const s5 = await fetch(`${baseUrl}/api/v1/chat-sessions/retention/cleanup`, {
                method: 'POST',
                headers: { Origin: ORIGIN, Cookie: staffCookie, 'Content-Type': 'application/json' },
                body: JSON.stringify({}),
            });
            assert.equal(s5.status, 403);
        }

        // SUPERADMIN list/detail/messages/requests -> 200 dan ZERO token_hash
        const listSessRes = await fetch(`${baseUrl}/api/v1/chat-sessions?has_failed_request=true`, {
            headers: { Cookie: ownerCookie },
        });
        assert.equal(listSessRes.status, 200);
        const listSessText = await listSessRes.text();
        assert.equal(listSessText.includes('token_hash'), false);
        const listSessBody = JSON.parse(listSessText);
        assert.ok(listSessBody.data.sessions.some((s) => s.id === boundaryMixed.sessionId));

        const detailRes = await fetch(`${baseUrl}/api/v1/chat-sessions/${boundaryMixed.sessionId}`, {
            headers: { Cookie: ownerCookie },
        });
        assert.equal(detailRes.status, 200);
        const detailBody = await detailRes.json();
        assert.equal(detailBody.data.session.failed_request_count, 1);
        assert.equal(detailBody.data.session.token_hash, undefined);

        const msgsRes = await fetch(
            `${baseUrl}/api/v1/chat-sessions/${boundaryMixed.sessionId}/messages?role=USER`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(msgsRes.status, 200);
        const msgsBody = await msgsRes.json();
        assert.equal(msgsBody.data.messages.length, 1);
        assert.equal(msgsBody.data.messages[0].request.error_code, 'AI_TIMEOUT');

        const reqsRes = await fetch(
            `${baseUrl}/api/v1/chat-requests?session_id=${boundaryMixed.sessionId}&status=FAILED`,
            { headers: { Cookie: ownerCookie } }
        );
        assert.equal(reqsRes.status, 200);
        const reqsBody = await reqsRes.json();
        assert.equal(reqsBody.data.requests.length, 1);
        assert.equal(reqsBody.data.requests[0].request_key, 'rk-mix-1');

        // Internal cron secret checks (503 unconfigured / 401 salah / 415 non-JSON / 200 valid)
        const noCronApp = appModule.createApp({
            authConfig,
            aiConfig: loadAiConfig({ AI_SERVICE_BASE_URL: mockAiBaseUrl, AI_SERVICE_API_KEY: AI_SECRET }),
            aiChatClient: createAiChatClient({ aiConfig }),
        });
        const noCronServer = await startTestServer(noCronApp);
        try {
            const unconf = await fetch(`${noCronServer.baseUrl}/api/v1/internal/chat/retention/cleanup`, {
                method: 'POST',
                headers: { 'X-Cron-Secret': CRON_SECRET, 'Content-Type': 'application/json' },
                body: JSON.stringify({}),
            });
            assert.equal(unconf.status, 503);
            const unconfBody = await unconf.json();
            assert.match(unconfBody.message, /retensi chat/i);
            assert.equal(unconfBody.message.includes('sync_jobs'), false);
        } finally {
            await noCronServer.close();
        }

        const badCron = await fetch(`${baseUrl}/api/v1/internal/chat/retention/cleanup`, {
            method: 'POST',
            headers: { 'X-Cron-Secret': 'wrong-secret', 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
        });
        assert.equal(badCron.status, 401);

        const wrongCtCron = await fetch(`${baseUrl}/api/v1/internal/chat/retention/cleanup`, {
            method: 'POST',
            headers: { 'X-Cron-Secret': CRON_SECRET, 'Content-Type': 'text/plain' },
            body: 'hi',
        });
        assert.equal(wrongCtCron.status, 415);

        const okCron = await fetch(`${baseUrl}/api/v1/internal/chat/retention/cleanup`, {
            method: 'POST',
            headers: { 'X-Cron-Secret': CRON_SECRET },
        });
        assert.equal(okCron.status, 200);
        const cronBody = await okCron.json();
        assert.ok(cronBody.data.deleted_messages_count >= 3);
        assert.ok(cronBody.data.deleted_sessions_count >= 1);

        // Sesi 35 hari habis -> terhapus total
        const { rows: oldCheck } = await pool.query(
            `SELECT id FROM public.chat_sessions WHERE id = $1`,
            [expiredAllOld.sessionId]
        );
        assert.equal(oldCheck.length, 0);

        // Sesi boundary -> USER 31 hari terhapus (cascade chat_requests), ASSISTANT 29 hari bertahan dengan reply_to_id = NULL, sesi bertahan
        const { rows: mixMsgs } = await pool.query(
            `SELECT id, role, reply_to_id FROM public.chat_messages WHERE session_id = $1`,
            [boundaryMixed.sessionId]
        );
        assert.equal(mixMsgs.length, 1);
        assert.equal(mixMsgs[0].role, 'ASSISTANT');
        assert.equal(mixMsgs[0].reply_to_id, null);

        // Sesi aktif 5 hari -> tetap utuh 2 pesan
        const { rows: actMsgs } = await pool.query(
            `SELECT id FROM public.chat_messages WHERE session_id = $1`,
            [activeRecent.sessionId]
        );
        assert.equal(actMsgs.length, 2);

        // Owner trigger cleanup & verifyActorInTx saat sesi owner dicabut -> 401
        const ownerCleanup = await fetch(`${baseUrl}/api/v1/chat-sessions/retention/cleanup`, {
            method: 'POST',
            headers: { Origin: ORIGIN, Cookie: ownerCookie, 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
        });
        assert.equal(ownerCleanup.status, 200);

        await pool.query(
            `UPDATE public.user_sessions SET revoked_at = now() WHERE id = $1`,
            [ownerSessionId]
        );
        try {
            const revokedOwnerCleanup = await fetch(`${baseUrl}/api/v1/chat-sessions/retention/cleanup`, {
                method: 'POST',
                headers: { Origin: ORIGIN, Cookie: ownerCookie, 'Content-Type': 'application/json' },
                body: JSON.stringify({}),
            });
            assert.equal(revokedOwnerCleanup.status, 401);
        } finally {
            await pool.query(
                `UPDATE public.user_sessions SET revoked_at = NULL WHERE id = $1`,
                [ownerSessionId]
            );
        }

        // Pastikan ZERO copy isi chat ke audit_logs di sepanjang semua skenario
        const { rows: [auditAfterRow] } = await pool.query(
            `SELECT COUNT(*)::int AS total FROM public.audit_logs`
        );
        assert.equal(auditAfterRow.total, auditBeforeCount);
    });

    it('MEDIUM-1 + HIGH-1 (PostgreSQL nyata): stale PENDING anti-zombie AI & overlap TX1 vs TX2 tanpa deadlock 40P01', async () => {
        // Bagian A: Stale PENDING di PG nyata menolak zombie AI reply (0 ASSISTANT message tersisa)
        aiBehavior = async () => ({ status: 200, body: { success: true, answer: 'Sesi stale init' } });
        const initRes = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
            method: 'POST',
            headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: 'Init stale session', request_key: 'rk-stale-init' }),
        });
        assert.equal(initRes.status, 201);
        const initCookie = await trackSessionFromResponse(initRes);
        const staleCookie = `${aiConfig.chatCookieName}=${initCookie.value}`;
        const staleSessionId = (await initRes.json()).data.session.id;

        const staleAiEntered = createDeferred();
        const staleAiRelease = createDeferred();
        const staleAbort = new AbortController();
        aiBehavior = async () => {
            staleAiEntered.resolve();
            await staleAiRelease.promise;
            return { status: 200, body: { success: true, answer: 'Zombie late answer' } };
        };

        try {
            const pHang = fetch(`${baseUrl}/api/v1/public/chat/messages`, {
                method: 'POST',
                signal: raceSignal(staleAbort),
                headers: { Origin: ORIGIN, Cookie: staleCookie, 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: 'Apakah pesanan bisa diambil?', request_key: 'rk-stale-1' }),
            });
            pHang.catch(() => {});

            await waitWithTimeout(staleAiEntered.promise, 4000, 'zombie AI call masuk');

            // Backdate chat_requests.created_at > CHAT_STALE_PENDING_MS (5000ms)
            await pool.query(
                `UPDATE public.chat_requests
                 SET created_at = now() - interval '2 minutes'
                 WHERE session_id = $1
                   AND request_key = 'rk-stale-1'`,
                [staleSessionId]
            );

            // Request #2 mendeteksi stale -> 504 AI_REQUEST_STALE_TIMEOUT
            const staleHit = await fetch(`${baseUrl}/api/v1/public/chat/messages`, {
                method: 'POST',
                headers: { Origin: ORIGIN, Cookie: staleCookie, 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: 'Apakah pesanan bisa diambil?', request_key: 'rk-stale-1' }),
            });
            assert.equal(staleHit.status, 504);
            const staleBody = await staleHit.json();
            assert.equal(staleBody.data.request.status, 'FAILED');
            assert.equal('error_code' in staleBody.data.request, false);
            assert.equal('request' in staleBody.data.user_message, false);
            const { rows: [dbStaleReq] } = await pool.query(
                `SELECT error_code FROM public.chat_requests WHERE id = $1`,
                [staleBody.data.request.id]
            );
            assert.equal(dbStaleReq.error_code, 'AI_REQUEST_STALE_TIMEOUT');

            // Lepaskan zombie AI 200 OK -> TX2 wajib melihat FAILED dan TIDAK menyimpan ASSISTANT
            staleAiRelease.resolve();
            const hangRes = await waitWithTimeout(pHang, 4000, 'pHang selesai pasca zombie release');
            assert.equal(hangRes.status, 504);

            const { rows: zombieAssistants } = await pool.query(
                `SELECT id
                 FROM public.chat_messages
                 WHERE session_id = $1
                   AND reply_to_id = $2`,
                [staleSessionId, staleBody.data.user_message.id]
            );
            assert.equal(zombieAssistants.length, 0);
        } finally {
            staleAiRelease.resolve();
            staleAbort.abort();
        }

        // Bagian B: HIGH-1 — Overlap TX1 retry vs TX2 finalisasi di PostgreSQL nyata tanpa deadlock 40P01
        const appName = `race_tx1_tx2_${Date.now()}`;
        const racePool = createRacePool(appName);
        const tx2LockedReqEntered = createDeferred();
        const tx2Release = createDeferred();
        const pendingDeferredReleases = [tx2Release];
        const abortController = new AbortController();

        const wrappedDb = {
            query: (text, params) => racePool.query(text, params),
            pool: {
                connect: async () => {
                    const client = await racePool.connect();
                    const origQuery = client.query.bind(client);
                    return {
                        release: (err) => client.release(err),
                        query: async (sql, params) => {
                            const result = await origQuery(sql, params);
                            if (
                                typeof sql === 'string' &&
                                /FROM public\.chat_requests[\s\S]*WHERE id = \$1[\s\S]*FOR UPDATE/.test(sql)
                            ) {
                                tx2LockedReqEntered.resolve();
                                await waitWithTimeout(tx2Release.promise, 4000, 'tx2Release barrier');
                            }
                            return result;
                        },
                    };
                },
            },
        };

        aiCalls = [];
        aiBehavior = async () => ({
            status: 200,
            body: { success: true, answer: 'Balasan aman tanpa deadlock', intent: 'faq', model_name: 'qwen' },
        });

        const raceApp = appModule.createApp({
            authConfig,
            aiConfig,
            db: wrappedDb,
            aiChatClient: createAiChatClient({ aiConfig }),
        });
        const raceServer = await startTestServer(raceApp);
        let testError = null;

        try {
            const pFirst = fetch(`${raceServer.baseUrl}/api/v1/public/chat/messages`, {
                method: 'POST',
                signal: raceSignal(abortController),
                headers: { Origin: ORIGIN, Cookie: staleCookie, 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: 'Uji overlap TX1 dan TX2', request_key: 'rk-high1-overlap' }),
            });
            pFirst.catch(() => {});

            await waitWithTimeout(tx2LockedReqEntered.promise, 4000, 'Request #1 masuk TX2 FOR UPDATE chat_requests');

            // Saat Request #1 di tengah TX2 (sudah kunci S & R), Request #2 (retry payload/key identik) masuk TX1
            const pSecond = fetch(`${raceServer.baseUrl}/api/v1/public/chat/messages`, {
                method: 'POST',
                signal: raceSignal(abortController),
                headers: { Origin: ORIGIN, Cookie: staleCookie, 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: 'Uji overlap TX1 dan TX2', request_key: 'rk-high1-overlap' }),
            });
            pSecond.catch(() => {});

            // Tunggu Request #2 TX1 benar-benar mengantre di lock PG pada baris chat_sessions
            const deadline = Date.now() + 3000;
            let blockedObserved = false;
            while (Date.now() < deadline && !blockedObserved) {
                const { rows } = await pool.query(
                    `SELECT pid
                     FROM pg_stat_activity
                     WHERE application_name = $1
                       AND cardinality(pg_blocking_pids(pid)) > 0`,
                    [appName]
                );
                if (rows.length > 0) {
                    blockedObserved = true;
                    break;
                }
                await new Promise((r) => setTimeout(r, 25));
            }
            assert.equal(blockedObserved, true, 'TX1 Request #2 wajib terblokir bersih pada row lock S');

            tx2Release.resolve();
            const [res1, res2] = await waitWithTimeout(
                Promise.all([pFirst, pSecond]),
                4000,
                'Request #1 & #2 selesai'
            );
            assert.equal(res1.status, 201);
            assert.equal(res2.status, 200);
            const b1 = await res1.json();
            const b2 = await res2.json();
            assert.equal(b2.data.idempotent_replay, true);
            assert.equal(b2.data.assistant_message.id, b1.data.assistant_message.id);
            assert.equal(aiCalls.length, 1);
        } catch (err) {
            testError = err;
            throw err;
        } finally {
            for (const d of pendingDeferredReleases) d.resolve();
            abortController.abort();
            try {
                await raceServer.close();
            } catch (e) {
                if (!testError) throw e;
            }
            try {
                await waitWithTimeout(racePool.end(), 5000, 'racePool.end()');
            } catch (e) {
                if (!testError) throw e;
            }
            try {
                await confirmTerminateRaceBackends(appName);
            } catch (e) {
                if (!testError) throw e;
            }
        }
    });

    it('Race Test 2 (PostgreSQL nyata, HIGH-2): retensi cleanup konkuren dengan POST menggunakan cookie sesi yang sama aman tanpa cascade data loss', async () => {
        aiBehavior = async () => ({ status: 200, body: { success: true, answer: 'Balasan race 2 aman' } });

        // Skenario A: pesan lama sesi A terhapus di Step 1, lalu visitor sesi A kirim POST sebelum Step 2a
        const sessionA = await createBackdatedChatSession({
            messagesSpec: [
                { role: 'USER', content: 'Lama A', ageDays: 40, requestStatus: 'SUCCEEDED', requestKey: 'rk-r2a-old' },
            ],
        });
        const oldDisposable = await createBackdatedChatSession({
            messagesSpec: [
                { role: 'USER', content: 'Akan terhapus', ageDays: 40, requestStatus: 'SUCCEEDED', requestKey: 'rk-r2-disp' },
            ],
        });

        const appName = `race_chat_retention_${Date.now()}`;
        const racePool = createRacePool(appName);
        let pauseMode = 'step1';
        const step1Entered = createDeferred();
        const step1Release = createDeferred();
        const step2aEntered = createDeferred();
        const step2aRelease = createDeferred();
        const pendingDeferredReleases = [step1Release, step2aRelease];
        const abortController = new AbortController();

        const wrappedDb = {
            query: (text, params) => racePool.query(text, params),
            pool: {
                connect: async () => {
                    const client = await racePool.connect();
                    const origQuery = client.query.bind(client);
                    return {
                        release: (err) => client.release(err),
                        query: async (sql, params) => {
                            const result = await origQuery(sql, params);
                            if (
                                pauseMode === 'step1' &&
                                typeof sql === 'string' &&
                                /DELETE FROM public\.chat_messages/.test(sql)
                            ) {
                                step1Entered.resolve();
                                await waitWithTimeout(step1Release.promise, 4000, 'step1Release barrier');
                            } else if (
                                pauseMode === 'step2a' &&
                                typeof sql === 'string' &&
                                /FOR UPDATE OF s SKIP LOCKED/.test(sql)
                            ) {
                                step2aEntered.resolve();
                                await waitWithTimeout(step2aRelease.promise, 4000, 'step2aRelease barrier');
                            }
                            return result;
                        },
                    };
                },
            },
        };

        const raceApp = appModule.createApp({
            authConfig,
            aiConfig,
            db: wrappedDb,
            aiChatClient: createAiChatClient({ aiConfig }),
        });
        const raceServer = await startTestServer(raceApp);
        let testError = null;

        try {
            // --- Skenario A ---
            const pCleanupA = fetch(`${raceServer.baseUrl}/api/v1/internal/chat/retention/cleanup`, {
                method: 'POST',
                signal: raceSignal(abortController),
                headers: { 'X-Cron-Secret': CRON_SECRET, 'Content-Type': 'application/json' },
                body: JSON.stringify({}),
            });
            pCleanupA.catch(() => {});

            await waitWithTimeout(step1Entered.promise, 4000, 'cleanup A masuk Step 1 DELETE chat_messages');

            const postARes = await fetch(`${raceServer.baseUrl}/api/v1/public/chat/messages`, {
                method: 'POST',
                signal: raceSignal(abortController),
                headers: {
                    Origin: ORIGIN,
                    Cookie: sessionA.cookie,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ message: 'Pesan baru sesi A saat cleanup', request_key: 'rk-r2a-new' }),
            });
            assert.equal(postARes.status, 201);
            const postABody = await postARes.json();
            assert.equal(postABody.data.session.id, sessionA.sessionId);

            step1Release.resolve();
            const cleanupARes = await waitWithTimeout(pCleanupA, 4000, 'cleanup A selesai');
            assert.equal(cleanupARes.status, 200);

            const { rows: dispRows } = await pool.query(
                `SELECT id FROM public.chat_sessions WHERE id = $1`,
                [oldDisposable.sessionId]
            );
            assert.equal(dispRows.length, 0);

            // Sesi A tidak ikut ter-cascade dan pesan barunya utuh (2 row: USER + ASSISTANT)
            const { rows: msgsA } = await pool.query(
                `SELECT id, role FROM public.chat_messages WHERE session_id = $1`,
                [sessionA.sessionId]
            );
            assert.equal(msgsA.length, 2);

            // --- Skenario B (buat sessionB setelah cleanupA selesai agar belum ikut terhapus) ---
            const sessionB = await createBackdatedChatSession({
                messagesSpec: [
                    { role: 'USER', content: 'Lama B', ageDays: 40, requestStatus: 'SUCCEEDED', requestKey: 'rk-r2b-old' },
                ],
            });
            pauseMode = 'step2a';
            const pCleanupB = fetch(`${raceServer.baseUrl}/api/v1/internal/chat/retention/cleanup`, {
                method: 'POST',
                signal: raceSignal(abortController),
                headers: { 'X-Cron-Secret': CRON_SECRET, 'Content-Type': 'application/json' },
                body: JSON.stringify({}),
            });
            pCleanupB.catch(() => {});

            await waitWithTimeout(step2aEntered.promise, 4000, 'cleanup B mengunci sesi kosong di Step 2a');

            const pPostB = fetch(`${raceServer.baseUrl}/api/v1/public/chat/messages`, {
                method: 'POST',
                signal: raceSignal(abortController),
                headers: {
                    Origin: ORIGIN,
                    Cookie: sessionB.cookie,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ message: 'Pesan baru saat sesi B dikunci Step 2a', request_key: 'rk-r2b-new' }),
            });
            pPostB.catch(() => {});

            const deadlineB = Date.now() + 3000;
            let blockedB = false;
            while (Date.now() < deadlineB && !blockedB) {
                const { rows } = await pool.query(
                    `SELECT pid
                     FROM pg_stat_activity
                     WHERE application_name = $1
                       AND cardinality(pg_blocking_pids(pid)) > 0`,
                    [appName]
                );
                if (rows.length > 0) {
                    blockedB = true;
                    break;
                }
                await new Promise((r) => setTimeout(r, 25));
            }
            assert.equal(blockedB, true, 'POST sesi B wajib menunggu lock FOR UPDATE Step 2a');

            step2aRelease.resolve();
            const [cleanupBRes, postBRes] = await waitWithTimeout(
                Promise.all([pCleanupB, pPostB]),
                4000,
                'cleanup B dan POST B selesai'
            );
            assert.equal(cleanupBRes.status, 200);
            assert.equal(postBRes.status, 201);
            await trackSessionFromResponse(postBRes);
            const postBBody = await postBRes.json();
            assert.notEqual(postBBody.data.session.id, sessionB.sessionId);

            // Sesi lama B terhapus bersih, sesi baru hasil auto-reissue utuh 2 pesan
            const { rows: oldBRows } = await pool.query(
                `SELECT id FROM public.chat_sessions WHERE id = $1`,
                [sessionB.sessionId]
            );
            assert.equal(oldBRows.length, 0);

            const { rows: newBMsgs } = await pool.query(
                `SELECT id FROM public.chat_messages WHERE session_id = $1`,
                [postBBody.data.session.id]
            );
            assert.equal(newBMsgs.length, 2);
        } catch (err) {
            testError = err;
            throw err;
        } finally {
            for (const d of pendingDeferredReleases) d.resolve();
            abortController.abort();
            try {
                await raceServer.close();
            } catch (e) {
                if (!testError) throw e;
            }
            try {
                await waitWithTimeout(racePool.end(), 5000, 'racePool.end()');
            } catch (e) {
                if (!testError) throw e;
            }
            try {
                await confirmTerminateRaceBackends(appName);
            } catch (e) {
                if (!testError) throw e;
            }
        }
    });
});
