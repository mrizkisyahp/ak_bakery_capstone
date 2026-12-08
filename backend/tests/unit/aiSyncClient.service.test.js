const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadAiConfig } = require('../../src/config/ai.config');
const { createAiSyncClient, sanitizeSyncError } = require('../../src/services/aiSyncClient.service');

const FAQ_ID = '550e8400-e29b-41d4-a716-446655440000';

describe('aiSyncClient.service & ai.config', () => {
    it('loadAiConfig menerapkan default aman dan menolak konfigurasi URL/angka tidak valid', () => {
        const def = loadAiConfig({});
        assert.equal(def.baseUrl, '');
        assert.equal(def.apiKey, '');
        assert.equal(def.syncTimeoutMs, 12000);
        assert.equal(def.maxAttempts, 5);
        assert.equal(def.leaseMs, 30000);
        assert.deepEqual(def.retryDelaysSeconds, [5, 15, 45, 120]);

        const custom = loadAiConfig({
            AI_SERVICE_BASE_URL: 'https://ai.example.test///',
            AI_SERVICE_API_KEY: '  secret-123  ',
            AI_SERVICE_SYNC_TIMEOUT_MS: '8000',
            SYNC_JOB_MAX_ATTEMPTS: '7',
            SYNC_JOB_LEASE_MS: '45000',
            SYNC_JOB_CRON_SECRET: 'cron-xyz',
        });
        assert.equal(custom.baseUrl, 'https://ai.example.test');
        assert.equal(custom.apiKey, 'secret-123');
        assert.equal(custom.syncTimeoutMs, 8000);
        assert.equal(custom.maxAttempts, 7);
        assert.equal(custom.leaseMs, 45000);
        assert.equal(custom.cronSecret, 'cron-xyz');

        assert.throws(() => loadAiConfig({ AI_SERVICE_BASE_URL: 'ftp://ai.local' }), /http atau https/);
        assert.throws(() => loadAiConfig({ AI_SERVICE_BASE_URL: 'https://u:p@ai.local' }), /kredensial/);
        assert.throws(() => loadAiConfig({ AI_SERVICE_BASE_URL: 'https://ai.local?x=1' }), /query/);
        assert.throws(() => loadAiConfig({ AI_SERVICE_BASE_URL: 'https://ai.local#frag' }), /fragment/);
        assert.throws(() => loadAiConfig({ AI_SERVICE_BASE_URL: 'not-a-url' }), /tidak valid/);
        assert.throws(() => loadAiConfig({ AI_SERVICE_SYNC_TIMEOUT_MS: '100' }), /AI_SERVICE_SYNC_TIMEOUT_MS/);
        assert.throws(() => loadAiConfig({ SYNC_JOB_MAX_ATTEMPTS: '0' }), /SYNC_JOB_MAX_ATTEMPTS/);
        assert.throws(
            () =>
                loadAiConfig({
                    AI_SERVICE_SYNC_TIMEOUT_MS: '10000',
                    SYNC_JOB_LEASE_MS: '10000',
                }),
            /SYNC_JOB_LEASE_MS harus lebih besar/
        );
    });

    it('upsertFaq & deleteFaq mengirim X-API-Key, payload UUID/is_active/version, serta memetakan sukses', async () => {
        const calls = [];
        const cfg = loadAiConfig({
            AI_SERVICE_BASE_URL: 'http://127.0.0.1:8000',
            AI_SERVICE_API_KEY: 'super-secret-api-key',
        });

        const client = createAiSyncClient({
            aiConfig: cfg,
            fetchFn: async (url, options) => {
                calls.push({ url, options });
                return {
                    status: 200,
                    text: async () => JSON.stringify({ success: true, faq_id: FAQ_ID }),
                };
            },
        });

        const up = await client.upsertFaq({
            faqId: FAQ_ID.toUpperCase(),
            question: 'Jam buka?',
            answer: '07.00 - 20.00 WIB.',
            isActive: true,
            version: 3,
        });
        assert.equal(up.ok, true);
        assert.equal(calls[0].url, 'http://127.0.0.1:8000/api/v1/faq/sync');
        assert.equal(calls[0].options.method, 'POST');
        assert.equal(calls[0].options.headers['X-API-Key'], 'super-secret-api-key');
        assert.deepEqual(JSON.parse(calls[0].options.body), {
            faq_id: FAQ_ID,
            question: 'Jam buka?',
            answer: '07.00 - 20.00 WIB.',
            is_active: true,
            version: 3,
        });

        const del = await client.deleteFaq({ faqId: FAQ_ID });
        assert.equal(del.ok, true);
        assert.equal(calls[1].url, `http://127.0.0.1:8000/api/v1/faq/${FAQ_ID}`);
        assert.equal(calls[1].options.method, 'DELETE');
        assert.equal(calls[1].options.headers['X-API-Key'], 'super-secret-api-key');
    });

    it('mengklasifikasikan HTTP error, timeout, network, malformed 200, & mensanitasi secret pada error', async () => {
        const cfg = loadAiConfig({
            AI_SERVICE_BASE_URL: 'http://127.0.0.1:8000',
            AI_SERVICE_API_KEY: 'very-sensitive-key-999',
            AI_SERVICE_SYNC_TIMEOUT_MS: '5000',
        });

        for (const [status, expectedRetryable] of [
            [400, false],
            [401, false],
            [422, false],
            [429, true],
            [500, true],
            [502, true],
            [503, true],
            [504, true],
        ]) {
            const client = createAiSyncClient({
                aiConfig: cfg,
                fetchFn: async () => ({
                    status,
                    text: async () =>
                        JSON.stringify({
                            detail: `Error key very-sensitive-key-999 bearer tok123`,
                        }),
                }),
            });
            const res = await client.deleteFaq({ faqId: FAQ_ID });
            assert.equal(res.ok, false);
            assert.equal(res.retryable, expectedRetryable);
            assert.equal(res.statusCode, status);
            assert.equal(res.message.includes('very-sensitive-key-999'), false);
            assert.equal(res.message.includes('tok123'), false);
        }

        // Timeout
        const timeoutClient = createAiSyncClient({
            aiConfig: cfg,
            fetchFn: async () => {
                const err = new Error('timed out');
                err.name = 'TimeoutError';
                throw err;
            },
        });
        const timeoutRes = await timeoutClient.deleteFaq({ faqId: FAQ_ID });
        assert.equal(timeoutRes.ok, false);
        assert.equal(timeoutRes.retryable, true);
        assert.equal(timeoutRes.code, 'TIMEOUT');

        // Network error with secret
        const netClient = createAiSyncClient({
            aiConfig: cfg,
            fetchFn: async () => {
                throw new Error('connect ECONNREFUSED x-api-key=abc123');
            },
        });
        const netRes = await netClient.deleteFaq({ faqId: FAQ_ID });
        assert.equal(netRes.ok, false);
        assert.equal(netRes.retryable, true);
        assert.equal(netRes.code, 'NETWORK_ERROR');
        assert.equal(netRes.message.includes('abc123'), false);

        // Malformed 200 (wrong faq_id or missing faq_id)
        const bad200Client = createAiSyncClient({
            aiConfig: cfg,
            fetchFn: async () => ({
                status: 200,
                text: async () => JSON.stringify({ success: true, faq_id: '00000000-0000-4000-8000-000000000999' }),
            }),
        });
        const bad200Res = await bad200Client.deleteFaq({ faqId: FAQ_ID });
        assert.equal(bad200Res.ok, false);
        assert.equal(bad200Res.retryable, true);
        assert.equal(bad200Res.code, 'UPSTREAM_INVALID_RESPONSE');

        const missingId200Client = createAiSyncClient({
            aiConfig: cfg,
            fetchFn: async () => ({
                status: 200,
                text: async () => JSON.stringify({ success: true }),
            }),
        });
        const missingIdRes = await missingId200Client.deleteFaq({ faqId: FAQ_ID });
        assert.equal(missingIdRes.ok, false);
        assert.equal(missingIdRes.retryable, true);
        assert.equal(missingIdRes.code, 'UPSTREAM_INVALID_RESPONSE');

        // Unconfigured
        const unconfigured = createAiSyncClient({ aiConfig: loadAiConfig({}) });
        const uncRes = await unconfigured.deleteFaq({ faqId: FAQ_ID });
        assert.equal(uncRes.ok, false);
        assert.equal(uncRes.retryable, false);
        assert.equal(uncRes.code, 'AI_SERVICE_UNCONFIGURED');

        // JSON-quoted secret redaction & truncation
        const redactedJson = sanitizeSyncError('{"x-api-key": "raw-quoted-token", "authorization": "Bearer abc.def"}');
        assert.equal(redactedJson.includes('raw-quoted-token'), false);
        assert.equal(redactedJson.includes('abc.def'), false);
        assert.equal(sanitizeSyncError('x'.repeat(600)).length, 500);
    });

    it('AUD-H01: mengirim redirect=error, memetakan TimeoutError saat baca body ke TIMEOUT, & menolak payload > 512 KiB', async () => {
        let capturedInit = null;
        const cfg = loadAiConfig({
            AI_SERVICE_BASE_URL: 'http://127.0.0.1:8000',
            AI_SERVICE_API_KEY: 'sync-secret',
        });

        const captureClient = createAiSyncClient({
            aiConfig: cfg,
            fetchFn: async (_url, init) => {
                capturedInit = init;
                return {
                    status: 200,
                    text: async () => JSON.stringify({ success: true, faq_id: FAQ_ID }),
                };
            },
        });
        const okRes = await captureClient.deleteFaq({ faqId: FAQ_ID });
        assert.equal(okRes.ok, true);
        assert.equal(capturedInit.redirect, 'error');

        const stallClient = createAiSyncClient({
            aiConfig: cfg,
            fetchFn: async () => ({
                status: 200,
                text: async () => {
                    const err = new Error('body stall');
                    err.name = 'TimeoutError';
                    throw err;
                },
            }),
        });
        const stallRes = await stallClient.deleteFaq({ faqId: FAQ_ID });
        assert.equal(stallRes.ok, false);
        assert.equal(stallRes.retryable, true);
        assert.equal(stallRes.code, 'TIMEOUT');

        const hugeClient = createAiSyncClient({
            aiConfig: cfg,
            fetchFn: async () =>
                new Response('x'.repeat(512 * 1024 + 100), { status: 200 }),
        });
        const hugeRes = await hugeClient.deleteFaq({ faqId: FAQ_ID });
        assert.equal(hugeRes.ok, false);
        assert.equal(hugeRes.retryable, true);
        assert.equal(hugeRes.code, 'UPSTREAM_INVALID_RESPONSE');
    });
});
