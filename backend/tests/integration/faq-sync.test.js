const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const appModule = require('../../src/app');
const { loadAuthConfig } = require('../../src/config/auth.config');
const { loadAiConfig } = require('../../src/config/ai.config');
const { createAiSyncClient } = require('../../src/services/aiSyncClient.service');
const { hashPassword } = require('../../src/utils/password.util');
const { generateToken, hashToken } = require('../../src/utils/token.util');
const { startTestServer, pool } = require('../helpers/testServer');

const ORIGIN = 'http://localhost:3000';
const TEST_PREFIX = `test_faq_${Date.now()}`;
const AI_SECRET = 'integration-test-ai-api-key-secret';
const CRON_SECRET = 'integration-test-cron-secret-xyz';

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
        throw new Error(
            `Terminasi backend PostgreSQL belum terkonfirmasi untuk PID: ${unconfirmed.join(', ')}`
        );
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
        throw new Error(
            `Masih ada ${remainingRow.remaining} backend race (${applicationName}) aktif di PostgreSQL`
        );
    }
}

async function waitForBlockedBackend(applicationName, timeoutMs = 4000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const { rows: [row] } = await pool.query(
            `SELECT count(*)::int AS blocked
             FROM pg_stat_activity
             WHERE application_name = $1
               AND pid <> pg_backend_pid()
               AND cardinality(pg_blocking_pids(pid)) > 0`,
            [applicationName]
        );
        if (row && row.blocked > 0) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`Timeout menunggu blokade lock PostgreSQL untuk ${applicationName}.`);
}

describe('FAQ Knowledge Base & Outbound Sync Integration + Race Tests (Slice 16)', () => {
    let closeServerFn;
    let baseUrl;
    let dummyHash;
    let mockAiHandler;
    let aiRequests = [];

    const authConfig = loadAuthConfig();
    const aiConfig = loadAiConfig({
        ...process.env,
        AI_SERVICE_BASE_URL: 'http://ai-mock.local:8000',
        AI_SERVICE_API_KEY: AI_SECRET,
        AI_SERVICE_SYNC_TIMEOUT_MS: '5000',
        SYNC_JOB_MAX_ATTEMPTS: '5',
        SYNC_JOB_LEASE_MS: '30000',
        SYNC_JOB_CRON_SECRET: CRON_SECRET,
    });

    const aiSyncClient = createAiSyncClient({
        aiConfig,
        fetchFn: async (url, options) => {
            const parsedBody = options.body ? JSON.parse(options.body) : null;
            aiRequests.push({
                url,
                method: options.method,
                headers: options.headers,
                body: parsedBody,
            });
            if (typeof mockAiHandler === 'function') {
                return mockAiHandler({ url, options, body: parsedBody });
            }
            const faqId = parsedBody ? parsedBody.faq_id : url.split('/').pop();
            return {
                status: 200,
                text: async () => JSON.stringify({ success: true, faq_id: faqId }),
            };
        },
    });

    const createdUserIds = [];
    const createdFaqIds = [];
    const unconfirmedRaceUsers = new Map();
    const unconfirmedRaceFaqs = new Set();

    before(async () => {
        dummyHash = await hashPassword('PasswordKuat123!');
        const testApp = appModule.createApp({
            aiConfig,
            aiSyncClient,
        });
        const started = await startTestServer(testApp);
        baseUrl = started.baseUrl;
        closeServerFn = started.close;
    });

    async function cleanupFixtures() {
        const userIds = createdUserIds.filter((id) => !unconfirmedRaceUsers.has(id));
        const faqIds = createdFaqIds.filter((id) => !unconfirmedRaceFaqs.has(id));

        if (userIds.length > 0) {
            await pool.query('DELETE FROM public.audit_logs WHERE actor_id = ANY($1::uuid[])', [
                userIds,
            ]);
        }

        if (faqIds.length > 0) {
            await pool.query(
                `DELETE FROM public.sync_jobs
                 WHERE entity_type = 'FAQ'
                   AND entity_id = ANY($1::uuid[])`,
                [faqIds]
            );
            await pool.query('DELETE FROM public.faqs WHERE id = ANY($1::uuid[])', [faqIds]);
        }

        if (userIds.length > 0) {
            await pool.query('DELETE FROM public.user_sessions WHERE user_id = ANY($1::uuid[])', [
                userIds,
            ]);
            await pool.query('DELETE FROM public.users WHERE id = ANY($1::uuid[])', [userIds]);
        }

        createdUserIds.length = 0;
        createdUserIds.push(...unconfirmedRaceUsers.keys());
        createdFaqIds.length = 0;
        createdFaqIds.push(...unconfirmedRaceFaqs);
    }

    afterEach(async () => {
        mockAiHandler = null;
        aiRequests = [];
        await cleanupFixtures();
    });

    after(async () => {
        try {
            await cleanupFixtures();
        } finally {
            if (closeServerFn) {
                await closeServerFn();
            }
        }
    });

    async function createActor(role = 'SUPERADMIN', suffix = randomUUID().slice(0, 8)) {
        const username = `${TEST_PREFIX}_${role.toLowerCase()}_${suffix}`;
        const email = `${username}@example.test`;
        const { rows: [user] } = await pool.query(
            `INSERT INTO public.users (
                full_name, username, email, password, phone_number, address, role, must_change_password
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, false)
             RETURNING id, username, role`,
            [
                `Actor ${suffix}`,
                username,
                email,
                dummyHash,
                '08123456789',
                'Depok',
                role,
            ]
        );
        createdUserIds.push(user.id);

        const rawToken = generateToken();
        const { rows: [session] } = await pool.query(
            `INSERT INTO public.user_sessions (user_id, token, expires_at)
             VALUES ($1, $2, now() + interval '1 hour')
             RETURNING id`,
            [user.id, hashToken(rawToken)]
        );

        return {
            id: user.id,
            username: user.username,
            role: user.role,
            sessionId: session.id,
            cookie: `${authConfig.sessionCookieName}=${rawToken}`,
        };
    }

    async function api(path, { method = 'GET', cookie, body, headers = {}, targetBaseUrl = baseUrl, signal } = {}) {
        const reqHeaders = {
            Origin: ORIGIN,
            ...headers,
        };
        if (cookie) reqHeaders.Cookie = cookie;
        if (body !== undefined) reqHeaders['Content-Type'] = 'application/json';

        const response = await fetch(`${targetBaseUrl}${path}`, {
            method,
            headers: reqHeaders,
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal,
        });

        const text = await response.text();
        let json = null;
        try {
            json = text ? JSON.parse(text) : null;
        } catch {
            json = null;
        }
        return { status: response.status, headers: response.headers, body: json };
    }

    it('RBAC pre-validation 403 ADMIN/SPG seluruh endpoint, 401/CSRF/no-store, 415/400 process, & internal cron secret 503/401/200', async () => {
        const admin = await createActor('ADMIN');
        const spg = await createActor('SPG');
        const dummyId = randomUUID();

        for (const actor of [admin, spg]) {
            const getFaqs = await api('/api/v1/faqs', { cookie: actor.cookie });
            assert.equal(getFaqs.status, 403);
            assert.equal(getFaqs.headers.get('cache-control'), 'no-store');

            const getFaqDetail = await api(`/api/v1/faqs/${dummyId}`, { cookie: actor.cookie });
            assert.equal(getFaqDetail.status, 403);

            const badPostFaq = await api('/api/v1/faqs', {
                method: 'POST',
                cookie: actor.cookie,
                body: { invalid: true },
            });
            assert.equal(badPostFaq.status, 403);

            const badPatchFaq = await api(`/api/v1/faqs/${dummyId}`, {
                method: 'PATCH',
                cookie: actor.cookie,
                body: { invalid: true },
            });
            assert.equal(badPatchFaq.status, 403);

            const delFaq = await api(`/api/v1/faqs/${dummyId}`, {
                method: 'DELETE',
                cookie: actor.cookie,
            });
            assert.equal(delFaq.status, 403);

            const getJobs = await api('/api/v1/sync-jobs', { cookie: actor.cookie });
            assert.equal(getJobs.status, 403);

            const getJobDetail = await api(`/api/v1/sync-jobs/${dummyId}`, { cookie: actor.cookie });
            assert.equal(getJobDetail.status, 403);

            const processJobs = await api('/api/v1/sync-jobs/process', {
                method: 'POST',
                cookie: actor.cookie,
                body: { limit: 999 },
            });
            assert.equal(processJobs.status, 403);

            const retryJob = await api(`/api/v1/sync-jobs/${dummyId}/retry`, {
                method: 'POST',
                cookie: actor.cookie,
            });
            assert.equal(retryJob.status, 403);
        }

        const unauth = await api('/api/v1/faqs');
        assert.equal(unauth.status, 401);

        const owner = await createActor('SUPERADMIN');
        const badPostNoBody = await fetch(`${baseUrl}/api/v1/faqs`, {
            method: 'POST',
            headers: {
                Origin: ORIGIN,
                Cookie: owner.cookie,
            },
        });
        assert.equal(badPostNoBody.status, 400);

        const nonJsonOwnerProcess = await fetch(`${baseUrl}/api/v1/sync-jobs/process`, {
            method: 'POST',
            headers: {
                Origin: ORIGIN,
                Cookie: owner.cookie,
                'Content-Type': 'text/plain',
            },
            body: 'limit=5',
        });
        assert.equal(nonJsonOwnerProcess.status, 415);

        const nonJsonCronProcess = await fetch(`${baseUrl}/api/v1/internal/sync-jobs/process`, {
            method: 'POST',
            headers: {
                'X-Cron-Secret': CRON_SECRET,
                'Content-Type': 'text/plain',
            },
            body: 'limit=5',
        });
        assert.equal(nonJsonCronProcess.status, 415);

        const badOrigin = await api('/api/v1/faqs', {
            method: 'POST',
            cookie: admin.cookie,
            headers: { Origin: 'https://evil.example' },
            body: { question: 'Q', answer: 'A' },
        });
        assert.equal(badOrigin.status, 403);

        // Internal cron auth checks on configured app
        const missingSecret = await api('/api/v1/internal/sync-jobs/process', {
            method: 'POST',
            headers: { Origin: '' },
        });
        assert.equal(missingSecret.status, 401);

        const wrongSecret = await api('/api/v1/internal/sync-jobs/process', {
            method: 'POST',
            headers: { 'X-Cron-Secret': 'wrong-secret' },
        });
        assert.equal(wrongSecret.status, 401);

        const validSecret = await api('/api/v1/internal/sync-jobs/process', {
            method: 'POST',
            headers: { 'X-Cron-Secret': CRON_SECRET },
        });
        assert.equal(validSecret.status, 200);
        assert.equal(validSecret.body.data.processed, 0);

        // Unconfigured cron secret -> fail-closed 503
        const unconfiguredApp = appModule.createApp({
            aiConfig: loadAiConfig({ ...process.env, SYNC_JOB_CRON_SECRET: '' }),
            aiSyncClient,
        });
        const unconfServer = await startTestServer(unconfiguredApp);
        try {
            const res503 = await api('/api/v1/internal/sync-jobs/process', {
                targetBaseUrl: unconfServer.baseUrl,
                method: 'POST',
                headers: { 'X-Cron-Secret': CRON_SECRET },
            });
            assert.equal(res503.status, 503);
        } finally {
            await unconfServer.close();
        }
    });

    it('FAQ CRUD & hybrid sync lifecycle: create (UPSERT v1) -> update (UPSERT v2) -> deactivate (DELETE v3) -> reactivate (UPSERT v4) -> hard delete (DELETE v5)', async () => {
        const owner = await createActor('SUPERADMIN');

        // 1. Create active FAQ
        const createRes = await api('/api/v1/faqs', {
            method: 'POST',
            cookie: owner.cookie,
            body: {
                question: `${TEST_PREFIX} Apakah bisa pesan snack box dadakan?`,
                answer: 'Minimal pemesanan H-2 sebelum acara.',
            },
        });
        assert.equal(createRes.status, 201);
        const faq1 = createRes.body.data.faq;
        createdFaqIds.push(faq1.id);
        assert.equal(faq1.version, 1);
        assert.equal(faq1.is_active, true);
        assert.equal(faq1.sync_job.operation, 'UPSERT');
        assert.equal(faq1.sync_job.entity_version, 1);
        assert.equal(faq1.sync_job.status, 'COMPLETED');
        assert.equal(aiRequests.length, 1);
        assert.equal(aiRequests[0].method, 'POST');
        assert.equal(aiRequests[0].headers['X-API-Key'], AI_SECRET);
        assert.deepEqual(aiRequests[0].body, {
            faq_id: faq1.id,
            question: `${TEST_PREFIX} Apakah bisa pesan snack box dadakan?`,
            answer: 'Minimal pemesanan H-2 sebelum acara.',
            is_active: true,
            version: 1,
        });

        // 2. Update FAQ -> version 2, UPSERT v2
        const updateRes = await api(`/api/v1/faqs/${faq1.id}`, {
            method: 'PATCH',
            cookie: owner.cookie,
            body: {
                version: 1,
                answer: 'Minimal pemesanan H-1 untuk paket standar.',
            },
        });
        assert.equal(updateRes.status, 200);
        const faq2 = updateRes.body.data.faq;
        assert.equal(faq2.version, 2);
        assert.equal(faq2.sync_job.operation, 'UPSERT');
        assert.equal(faq2.sync_job.entity_version, 2);
        assert.equal(faq2.sync_job.status, 'COMPLETED');
        assert.equal(aiRequests.length, 2);
        assert.equal(aiRequests[1].body.version, 2);

        // Stale version conflict -> 409, no-op -> 400
        assert.equal(
            (await api(`/api/v1/faqs/${faq1.id}`, {
                method: 'PATCH',
                cookie: owner.cookie,
                body: { version: 1, answer: 'Stale' },
            })).status,
            409
        );
        assert.equal(
            (await api(`/api/v1/faqs/${faq1.id}`, {
                method: 'PATCH',
                cookie: owner.cookie,
                body: { version: 2, answer: 'Minimal pemesanan H-1 untuk paket standar.' },
            })).status,
            400
        );

        // 3. Deactivate -> row stays in PG (is_active=false, version=3), DELETE sent to Qdrant
        const deactRes = await api(`/api/v1/faqs/${faq1.id}`, {
            method: 'PATCH',
            cookie: owner.cookie,
            body: { version: 2, is_active: false },
        });
        assert.equal(deactRes.status, 200);
        assert.equal(deactRes.body.data.faq.is_active, false);
        assert.equal(deactRes.body.data.faq.version, 3);
        assert.equal(deactRes.body.data.faq.sync_job.operation, 'DELETE');
        assert.equal(deactRes.body.data.faq.sync_job.entity_version, 3);
        assert.equal(deactRes.body.data.faq.sync_job.status, 'COMPLETED');
        assert.equal(aiRequests[2].method, 'DELETE');
        assert.ok(aiRequests[2].url.endsWith(`/api/v1/faq/${faq1.id}`));

        // 4. Reactivate -> version=4, UPSERT v4
        const reactRes = await api(`/api/v1/faqs/${faq1.id}`, {
            method: 'PATCH',
            cookie: owner.cookie,
            body: { version: 3, is_active: true },
        });
        assert.equal(reactRes.status, 200);
        assert.equal(reactRes.body.data.faq.is_active, true);
        assert.equal(reactRes.body.data.faq.version, 4);
        assert.equal(reactRes.body.data.faq.sync_job.operation, 'UPSERT');
        assert.equal(reactRes.body.data.faq.sync_job.entity_version, 4);
        assert.equal(reactRes.body.data.faq.sync_job.status, 'COMPLETED');

        // GET list & detail
        const listRes = await api(`/api/v1/faqs?search=${encodeURIComponent(TEST_PREFIX)}&sync_status=COMPLETED`, {
            cookie: owner.cookie,
        });
        assert.equal(listRes.status, 200);
        assert.equal(listRes.body.data.faqs.length, 1);
        assert.equal(listRes.body.data.faqs[0].sync_job.status, 'COMPLETED');

        const detailRes = await api(`/api/v1/faqs/${faq1.id}`, { cookie: owner.cookie });
        assert.equal(detailRes.status, 200);
        assert.equal(detailRes.body.data.faq.version, 4);
        assert.equal((await api(`/api/v1/faqs/${faq1.id}?extra=1`, { cookie: owner.cookie })).status, 400);

        // 5. Hard Delete with stale version -> 409, then valid version -> 200 (PG row removed, sync_job preserved as DELETE v5 COMPLETED)
        assert.equal(
            (await api(`/api/v1/faqs/${faq1.id}?version=2`, {
                method: 'DELETE',
                cookie: owner.cookie,
            })).status,
            409
        );

        const delRes = await api(`/api/v1/faqs/${faq1.id}?version=4`, {
            method: 'DELETE',
            cookie: owner.cookie,
        });
        assert.equal(delRes.status, 200);
        assert.equal(delRes.body.data.deleted_faq_id, faq1.id);
        assert.equal(delRes.body.data.sync_job.operation, 'DELETE');
        assert.equal(delRes.body.data.sync_job.entity_version, 5);
        assert.equal(delRes.body.data.sync_job.status, 'COMPLETED');

        const { rows: faqRows } = await pool.query('SELECT id FROM public.faqs WHERE id = $1', [faq1.id]);
        assert.equal(faqRows.length, 0);

        const { rows: auditRows } = await pool.query(
            `SELECT action FROM public.audit_logs WHERE entity_id = $1 ORDER BY created_at ASC`,
            [faq1.id]
        );
        assert.deepEqual(
            auditRows.map((r) => r.action),
            ['FAQ_CREATED', 'FAQ_UPDATED', 'FAQ_UPDATED', 'FAQ_UPDATED', 'FAQ_DELETED']
        );
    });

    it('Hybrid sync retry policy, sanitasi secret di last_error, non-retryable 422, lease recovery, & manual retry', async () => {
        const owner = await createActor('SUPERADMIN');

        // 1) Upstream 503 with secret leaked in detail -> POST /faqs STILL 201, job PENDING attempt=1, secret scrubbed
        mockAiHandler = async () => ({
            status: 503,
            text: async () =>
                JSON.stringify({
                    detail: `Upstream down with ${AI_SECRET} and X-Cron-Secret=${CRON_SECRET}`,
                }),
        });

        const createRes = await api('/api/v1/faqs', {
            method: 'POST',
            cookie: owner.cookie,
            body: {
                question: `${TEST_PREFIX} Apakah roti halal?`,
                answer: 'Seluruh produk Adiskirani Bakery halal.',
            },
        });
        assert.equal(createRes.status, 201);
        const faq = createRes.body.data.faq;
        createdFaqIds.push(faq.id);
        const jobId = faq.sync_job.id;
        assert.equal(faq.sync_job.status, 'PENDING');
        assert.equal(faq.sync_job.attempt_count, 1);
        assert.ok(faq.sync_job.next_retry_at);
        assert.equal(faq.sync_job.last_error.includes(AI_SECRET), false);
        assert.equal(faq.sync_job.last_error.includes(CRON_SECRET), false);

        // 2) Simulate 4 cron retries until maxAttempts (5) -> FAILED
        for (let expectedAttempt = 2; expectedAttempt <= 5; expectedAttempt += 1) {
            await pool.query(
                `UPDATE public.sync_jobs SET next_retry_at = now() - interval '1 second' WHERE id = $1`,
                [jobId]
            );
            const tick = await api('/api/v1/internal/sync-jobs/process', {
                method: 'POST',
                headers: { 'X-Cron-Secret': CRON_SECRET },
                body: { limit: 10 },
            });
            assert.equal(tick.status, 200);
            assert.equal(tick.body.data.processed, 1);
            assert.equal(tick.body.data.jobs[0].attempt_count, expectedAttempt);
            assert.equal(
                tick.body.data.jobs[0].status,
                expectedAttempt < 5 ? 'PENDING' : 'FAILED'
            );
        }

        // 3) Manual retry when AI recovers -> COMPLETED, then retry COMPLETED -> 409
        mockAiHandler = null;
        const retryRes = await api(`/api/v1/sync-jobs/${jobId}/retry`, {
            method: 'POST',
            cookie: owner.cookie,
        });
        assert.equal(retryRes.status, 200);
        assert.equal(retryRes.body.data.sync_job.status, 'COMPLETED');
        assert.equal(retryRes.body.data.sync_job.last_error, null);

        const retryCompleted = await api(`/api/v1/sync-jobs/${jobId}/retry`, {
            method: 'POST',
            cookie: owner.cookie,
        });
        assert.equal(retryCompleted.status, 409);

        // 4) Non-retryable 422 -> immediate FAILED on attempt 1
        mockAiHandler = async () => ({
            status: 422,
            text: async () => JSON.stringify({ detail: 'Schema mismatch' }),
        });
        const badFaqRes = await api('/api/v1/faqs', {
            method: 'POST',
            cookie: owner.cookie,
            body: {
                question: `${TEST_PREFIX} Non retryable?`,
                answer: 'Jawaban test.',
            },
        });
        assert.equal(badFaqRes.status, 201);
        const badFaq = badFaqRes.body.data.faq;
        createdFaqIds.push(badFaq.id);
        assert.equal(badFaq.sync_job.status, 'FAILED');
        assert.equal(badFaq.sync_job.attempt_count, 1);
        assert.equal(badFaq.sync_job.next_retry_at, null);

        // 5) Lease recovery: expired PROCESSING reclaimed; active PROCESSING rejected 409 on manual retry
        mockAiHandler = null;
        await pool.query(
            `UPDATE public.sync_jobs
             SET status = 'PROCESSING',
                 locked_until = now() + interval '60 seconds'
             WHERE id = $1`,
            [badFaq.sync_job.id]
        );
        const activeRetry = await api(`/api/v1/sync-jobs/${badFaq.sync_job.id}/retry`, {
            method: 'POST',
            cookie: owner.cookie,
        });
        assert.equal(activeRetry.status, 409);

        await pool.query(
            `UPDATE public.sync_jobs
             SET status = 'PROCESSING',
                 locked_until = now() - interval '5 seconds'
             WHERE id = $1`,
            [badFaq.sync_job.id]
        );
        const recoverTick = await api('/api/v1/sync-jobs/process', {
            method: 'POST',
            cookie: owner.cookie,
        });
        assert.equal(recoverTick.status, 200);
        assert.equal(recoverTick.body.data.completed, 1);

        // GET /sync-jobs summary & detail
        const jobList = await api(`/api/v1/sync-jobs?entity_id=${badFaq.id}`, {
            cookie: owner.cookie,
        });
        assert.equal(jobList.status, 200);
        assert.equal(jobList.body.data.summary.completed, 1);

        const jobDetail = await api(`/api/v1/sync-jobs/${badFaq.sync_job.id}`, {
            cookie: owner.cookie,
        });
        assert.equal(jobDetail.status, 200);
        assert.equal(jobDetail.body.data.sync_job.status, 'COMPLETED');
    });

    it('Race tests PostgreSQL & anti-stale: serialize v1 vs DELETE (H-1), zombie v1 vs v2 PENDING/COMPLETED (H-2), cron SKIP LOCKED, parallel PATCH [200,409], DELETE vs PATCH [200,404]', async () => {
        const owner = await createActor('SUPERADMIN', 'race');
        const raceAppName = `ak_faq_race_${randomUUID().slice(0, 8)}`;
        const racePool = createRacePool(raceAppName);

        let pauseConfig = null;
        let raceAiHandler = null;
        const raceAiLog = [];

        const raceAiClient = createAiSyncClient({
            aiConfig,
            fetchFn: async (url, options) => {
                const parsedBody = options.body ? JSON.parse(options.body) : null;
                raceAiLog.push({ url, method: options.method, body: parsedBody });
                if (typeof raceAiHandler === 'function') {
                    return raceAiHandler({ url, options, body: parsedBody });
                }
                const faqId = parsedBody ? parsedBody.faq_id : url.split('/').pop();
                return {
                    status: 200,
                    text: async () => JSON.stringify({ success: true, faq_id: faqId }),
                };
            },
        });

        const wrappedDb = {
            query: (text, params) => racePool.query(text, params),
            pool: {
                connect: async () => {
                    const inner = await racePool.connect();
                    return {
                        query: async (sql, params) => {
                            if (pauseConfig && pauseConfig.match(sql, params)) {
                                pauseConfig.matchCount += 1;
                                const myCount = pauseConfig.matchCount;
                                if (myCount === (pauseConfig.onCount || 1)) {
                                    pauseConfig.onEnter.resolve();
                                    await waitWithTimeout(
                                        pauseConfig.onRelease.promise,
                                        4500,
                                        `race barrier (${pauseConfig.label})`
                                    );
                                }
                            }
                            return inner.query(sql, params);
                        },
                        release: (err) => inner.release(err),
                    };
                },
            },
        };

        const raceApp = appModule.createApp({
            db: wrappedDb,
            aiConfig,
            aiSyncClient: raceAiClient,
        });
        await raceApp.init();
        const raceServer = http.createServer(raceApp);
        await new Promise((resolve) => raceServer.listen(0, '127.0.0.1', resolve));
        const raceBaseUrl = `http://127.0.0.1:${raceServer.address().port}`;

        const abortController = new AbortController();
        const pendingDeferredReleases = [];
        const raceMeta = { faqIds: [] };
        let testError = null;

        try {
            // 1A) H-1 Serialization: slow v1 UPSERT vs consecutive PATCH v2 -> DELETE v3 (no parallel HTTP while v1 is in-flight; drained strictly sequentially to v3)
            {
                const v1Enter = createDeferred();
                const v1Release = createDeferred();
                pendingDeferredReleases.push(v1Release);
                let createdFaqId = null;
                const aiEvents = [];

                raceAiHandler = async ({ options, body }) => {
                    if (options.method === 'POST' && body && body.version === 1) {
                        createdFaqId = body.faq_id;
                        aiEvents.push('POST:v1:start');
                        v1Enter.resolve();
                        await waitWithTimeout(v1Release.promise, 4500, 'slow v1 HTTP release');
                        aiEvents.push('POST:v1:end');
                        return {
                            status: 200,
                            text: async () => JSON.stringify({ success: true, faq_id: body.faq_id }),
                        };
                    }
                    if (options.method === 'DELETE') {
                        aiEvents.push('DELETE:start');
                        const faqId = body ? body.faq_id : createdFaqId;
                        aiEvents.push('DELETE:end');
                        return {
                            status: 200,
                            text: async () => JSON.stringify({ success: true, faq_id: faqId }),
                        };
                    }
                    return {
                        status: 200,
                        text: async () => JSON.stringify({ success: true, faq_id: body.faq_id }),
                    };
                };

                const pCreate = api('/api/v1/faqs', {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    body: {
                        question: `${TEST_PREFIX}_SerializeDelete Q1`,
                        answer: 'Jawaban v1',
                    },
                    signal: raceSignal(abortController),
                });
                pCreate.catch(() => {});
                await waitWithTimeout(v1Enter.promise, 4000, 'v1 entered slow HTTP');
                createdFaqIds.push(createdFaqId);
                raceMeta.faqIds.push(createdFaqId);

                const patchRes = await api(`/api/v1/faqs/${createdFaqId}`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'PATCH',
                    cookie: owner.cookie,
                    body: {
                        version: 1,
                        answer: 'Jawaban v2 tertunda',
                    },
                    signal: raceSignal(abortController),
                });
                assert.equal(patchRes.status, 200);
                assert.equal(patchRes.body.data.faq.version, 2);
                assert.equal(patchRes.body.data.faq.sync_job.operation, 'UPSERT');
                assert.equal(patchRes.body.data.faq.sync_job.entity_version, 2);
                assert.equal(patchRes.body.data.faq.sync_job.status, 'PENDING');
                assert.ok(patchRes.body.data.faq.sync_job.next_retry_at);
                assert.deepEqual(aiEvents, ['POST:v1:start']);

                const delRes = await api(`/api/v1/faqs/${createdFaqId}?version=2`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'DELETE',
                    cookie: owner.cookie,
                    signal: raceSignal(abortController),
                });
                assert.equal(delRes.status, 200);
                assert.equal(delRes.body.data.sync_job.operation, 'DELETE');
                assert.equal(delRes.body.data.sync_job.entity_version, 3);
                assert.equal(delRes.body.data.sync_job.status, 'PENDING');
                assert.equal(
                    delRes.body.data.sync_job.next_retry_at,
                    patchRes.body.data.faq.sync_job.next_retry_at
                );

                // Must NOT have sent v2 UPSERT or v3 DELETE while v1 UPSERT was still in-flight!
                assert.deepEqual(aiEvents, ['POST:v1:start']);

                v1Release.resolve();
                const rCreate = await pCreate;
                raceAiHandler = null;
                assert.equal(rCreate.status, 201);
                assert.deepEqual(aiEvents, [
                    'POST:v1:start',
                    'POST:v1:end',
                    'DELETE:start',
                    'DELETE:end',
                ]);

                const { rows: [jobRow] } = await pool.query(
                    `SELECT entity_version, status, operation FROM public.sync_jobs WHERE entity_type = 'FAQ' AND entity_id = $1`,
                    [createdFaqId]
                );
                assert.equal(Number(jobRow.entity_version), 3);
                assert.equal(jobRow.status, 'COMPLETED');
                assert.equal(jobRow.operation, 'DELETE');
            }

            // 1B-i) H-2 Non-overwrite anti-stale: zombie v1 200 OK must NOT overwrite v2 PENDING (503)
            {
                const z1Enter = createDeferred();
                const z1Release = createDeferred();
                pendingDeferredReleases.push(z1Release);
                let createdFaqId = null;

                raceAiHandler = async ({ body }) => {
                    if (body && body.version === 1) {
                        createdFaqId = body.faq_id;
                        z1Enter.resolve();
                        await waitWithTimeout(z1Release.promise, 4500, 'zombie v1 200 release');
                        return {
                            status: 200,
                            text: async () => JSON.stringify({ success: true, faq_id: body.faq_id }),
                        };
                    }
                    return {
                        status: 503,
                        text: async () => JSON.stringify({ detail: 'v2 upstream down' }),
                    };
                };

                const pCreate = api('/api/v1/faqs', {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    body: {
                        question: `${TEST_PREFIX}_Zombie200 Q1`,
                        answer: 'Jawaban v1',
                    },
                    signal: raceSignal(abortController),
                });
                pCreate.catch(() => {});
                await waitWithTimeout(z1Enter.promise, 4000, 'zombie v1 entered HTTP');
                createdFaqIds.push(createdFaqId);
                raceMeta.faqIds.push(createdFaqId);

                // Expire active lease to simulate slow zombie beyond lease window
                await pool.query(
                    `UPDATE public.sync_jobs SET locked_until = now() - interval '1 second' WHERE entity_type = 'FAQ' AND entity_id = $1`,
                    [createdFaqId]
                );

                const rUpdate = await api(`/api/v1/faqs/${createdFaqId}`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'PATCH',
                    cookie: owner.cookie,
                    body: {
                        version: 1,
                        answer: 'Jawaban v2 gagal sync 503',
                    },
                    signal: raceSignal(abortController),
                });
                assert.equal(rUpdate.status, 200);
                assert.equal(rUpdate.body.data.faq.sync_job.status, 'PENDING');
                assert.equal(rUpdate.body.data.faq.sync_job.attempt_count, 1);

                // Zombie v1 returns 200 OK AFTER v2 ended PENDING -> guard MUST prevent COMPLETED overwrite
                z1Release.resolve();
                const rCreate = await pCreate;
                raceAiHandler = null;
                assert.equal(rCreate.status, 201);

                const { rows: [jobRow] } = await pool.query(
                    `SELECT entity_version, status, attempt_count, last_error FROM public.sync_jobs WHERE entity_type = 'FAQ' AND entity_id = $1`,
                    [createdFaqId]
                );
                assert.equal(Number(jobRow.entity_version), 2);
                assert.equal(jobRow.status, 'PENDING');
                assert.equal(Number(jobRow.attempt_count), 1);
                assert.match(jobRow.last_error, /HTTP_503/);
            }

            // 1B-ii) H-2 Non-overwrite anti-stale: zombie v1 422 must NOT overwrite v2 COMPLETED
            {
                const z2Enter = createDeferred();
                const z2Release = createDeferred();
                pendingDeferredReleases.push(z2Release);
                let createdFaqId = null;

                raceAiHandler = async ({ body }) => {
                    if (body && body.version === 1) {
                        createdFaqId = body.faq_id;
                        z2Enter.resolve();
                        await waitWithTimeout(z2Release.promise, 4500, 'zombie v1 422 release');
                        return {
                            status: 422,
                            text: async () => JSON.stringify({ detail: 'Zombie v1 validation error' }),
                        };
                    }
                    return {
                        status: 200,
                        text: async () => JSON.stringify({ success: true, faq_id: body.faq_id }),
                    };
                };

                const pCreate = api('/api/v1/faqs', {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    body: {
                        question: `${TEST_PREFIX}_Zombie422 Q1`,
                        answer: 'Jawaban v1',
                    },
                    signal: raceSignal(abortController),
                });
                pCreate.catch(() => {});
                await waitWithTimeout(z2Enter.promise, 4000, 'zombie v1 422 entered HTTP');
                createdFaqIds.push(createdFaqId);
                raceMeta.faqIds.push(createdFaqId);

                await pool.query(
                    `UPDATE public.sync_jobs SET locked_until = now() - interval '1 second' WHERE entity_type = 'FAQ' AND entity_id = $1`,
                    [createdFaqId]
                );

                const rUpdate = await api(`/api/v1/faqs/${createdFaqId}`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'PATCH',
                    cookie: owner.cookie,
                    body: {
                        version: 1,
                        answer: 'Jawaban v2 sukses',
                    },
                    signal: raceSignal(abortController),
                });
                assert.equal(rUpdate.status, 200);
                assert.equal(rUpdate.body.data.faq.sync_job.status, 'COMPLETED');

                // Zombie v1 fails 422 AFTER v2 ended COMPLETED -> guard MUST prevent FAILED/last_error overwrite
                z2Release.resolve();
                const rCreate = await pCreate;
                raceAiHandler = null;
                assert.equal(rCreate.status, 201);

                const { rows: [jobRow] } = await pool.query(
                    `SELECT entity_version, status, attempt_count, last_error FROM public.sync_jobs WHERE entity_type = 'FAQ' AND entity_id = $1`,
                    [createdFaqId]
                );
                assert.equal(Number(jobRow.entity_version), 2);
                assert.equal(jobRow.status, 'COMPLETED');
                assert.equal(Number(jobRow.attempt_count), 0);
                assert.equal(jobRow.last_error, null);
            }

            // 2) Concurrent cron workers (FOR UPDATE SKIP LOCKED): only 1 processes the job
            {
                raceAiHandler = async () => ({ status: 503, text: async () => 'temp down' });
                const initRes = await api('/api/v1/faqs', {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    body: {
                        question: `${TEST_PREFIX}_SkipLocked`,
                        answer: 'Jawaban test skip locked.',
                    },
                });
                assert.equal(initRes.status, 201);
                const faqId = initRes.body.data.faq.id;
                createdFaqIds.push(faqId);
                raceMeta.faqIds.push(faqId);

                await pool.query(
                    `UPDATE public.sync_jobs SET next_retry_at = now() - interval '2 seconds' WHERE entity_type = 'FAQ' AND entity_id = $1`,
                    [faqId]
                );

                raceAiHandler = null;
                raceAiLog.length = 0;

                const onEnter = createDeferred();
                const onRelease = createDeferred();
                pauseConfig = {
                    label: 'cron_skip_locked',
                    matchCount: 0,
                    match: (sql) => /UPDATE public\.sync_jobs[\s\S]*SET status = 'PROCESSING'/.test(sql),
                    onEnter,
                    onRelease,
                };

                const pCron1 = api('/api/v1/internal/sync-jobs/process', {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    headers: { 'X-Cron-Secret': CRON_SECRET },
                    body: { limit: 5 },
                    signal: raceSignal(abortController),
                });
                pCron1.catch(() => {});
                await waitWithTimeout(onEnter.promise, 4000, 'cron 1 holding SKIP LOCKED');

                const pCron2 = api('/api/v1/internal/sync-jobs/process', {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    headers: { 'X-Cron-Secret': CRON_SECRET },
                    body: { limit: 5 },
                    signal: raceSignal(abortController),
                });
                const rCron2 = await pCron2;
                assert.equal(rCron2.status, 200);
                assert.equal(rCron2.body.data.processed, 0);

                onRelease.resolve();
                const rCron1 = await pCron1;
                pauseConfig = null;
                assert.equal(rCron1.status, 200);
                assert.equal(rCron1.body.data.processed, 1);
                assert.equal(rCron1.body.data.completed, 1);
                assert.equal(raceAiLog.length, 1);
            }

            // 3) Parallel PATCH /faqs/:id with same version -> pg_blocking_pids [200, 409]
            {
                const initRes = await api('/api/v1/faqs', {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    body: {
                        question: `${TEST_PREFIX}_ParallelPatch`,
                        answer: 'Jawaban awal.',
                    },
                });
                assert.equal(initRes.status, 201);
                const faqId = initRes.body.data.faq.id;
                createdFaqIds.push(faqId);
                raceMeta.faqIds.push(faqId);

                const onEnter = createDeferred();
                const onRelease = createDeferred();
                pauseConfig = {
                    label: 'parallel_patch_faq',
                    matchCount: 0,
                    match: (sql) => /UPDATE public\.faqs/.test(sql),
                    onEnter,
                    onRelease,
                };

                const p1 = api(`/api/v1/faqs/${faqId}`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'PATCH',
                    cookie: owner.cookie,
                    body: { version: 1, answer: 'Jawaban A' },
                    signal: raceSignal(abortController),
                });
                p1.catch(() => {});
                await waitWithTimeout(onEnter.promise, 4000, 'PATCH 1 locked faq FOR UPDATE');

                const p2 = api(`/api/v1/faqs/${faqId}`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'PATCH',
                    cookie: owner.cookie,
                    body: { version: 1, answer: 'Jawaban B' },
                    signal: raceSignal(abortController),
                });
                p2.catch(() => {});
                await waitForBlockedBackend(raceAppName);
                onRelease.resolve();

                const [r1, r2] = await Promise.all([p1, p2]);
                pauseConfig = null;
                assert.equal(r1.status, 200);
                assert.equal(r2.status, 409);
            }

            // 4) Parallel DELETE vs PATCH on same FAQ -> pg_blocking_pids [200, 404] & sync_jobs ends as DELETE
            {
                const initRes = await api('/api/v1/faqs', {
                    targetBaseUrl: raceBaseUrl,
                    method: 'POST',
                    cookie: owner.cookie,
                    body: {
                        question: `${TEST_PREFIX}_DeleteVsPatch`,
                        answer: 'Jawaban hapus.',
                    },
                });
                assert.equal(initRes.status, 201);
                const faqId = initRes.body.data.faq.id;
                createdFaqIds.push(faqId);
                raceMeta.faqIds.push(faqId);

                const onEnter = createDeferred();
                const onRelease = createDeferred();
                pauseConfig = {
                    label: 'delete_vs_patch_faq',
                    matchCount: 0,
                    match: (sql) => /DELETE FROM public\.faqs/.test(sql),
                    onEnter,
                    onRelease,
                };

                const pDel = api(`/api/v1/faqs/${faqId}?version=1`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'DELETE',
                    cookie: owner.cookie,
                    signal: raceSignal(abortController),
                });
                pDel.catch(() => {});
                await waitWithTimeout(onEnter.promise, 4000, 'DELETE locked faq FOR UPDATE');

                const pPatch = api(`/api/v1/faqs/${faqId}`, {
                    targetBaseUrl: raceBaseUrl,
                    method: 'PATCH',
                    cookie: owner.cookie,
                    body: { version: 1, answer: 'Seharusnya 404' },
                    signal: raceSignal(abortController),
                });
                pPatch.catch(() => {});
                await waitForBlockedBackend(raceAppName);
                onRelease.resolve();

                const [rDel, rPatch] = await Promise.all([pDel, pPatch]);
                pauseConfig = null;
                assert.equal(rDel.status, 200);
                assert.equal(rPatch.status, 404);

                const { rows: [jobRow] } = await pool.query(
                    `SELECT operation, entity_version, status FROM public.sync_jobs WHERE entity_type = 'FAQ' AND entity_id = $1`,
                    [faqId]
                );
                assert.equal(jobRow.operation, 'DELETE');
                assert.equal(Number(jobRow.entity_version), 2);
                assert.equal(jobRow.status, 'COMPLETED');
            }
        } catch (err) {
            testError = err;
            throw err;
        } finally {
            raceAiHandler = null;
            for (const deferred of pendingDeferredReleases) {
                deferred.resolve();
            }
            const activePause = pauseConfig;
            pauseConfig = null;
            if (activePause && activePause.onRelease) {
                activePause.onRelease.resolve();
            }
            abortController.abort();

            let cleanupError = null;
            try {
                await closeServer(raceServer);
            } catch (err) {
                cleanupError = cleanupError || err;
            }
            try {
                await waitWithTimeout(racePool.end(), 5000, 'penutupan racePool');
            } catch (err) {
                cleanupError = cleanupError || err;
            }
            try {
                await confirmTerminateRaceBackends(raceAppName);
            } catch (err) {
                unconfirmedRaceUsers.set(owner.id, raceAppName);
                for (const id of raceMeta.faqIds) unconfirmedRaceFaqs.add(id);
                cleanupError = cleanupError || err;
            }
            if (cleanupError && !testError) {
                throw cleanupError;
            }
        }
    });
});
