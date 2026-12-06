const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadAiConfig } = require('../../src/config/ai.config');
const { createAiChatClient } = require('../../src/services/aiChatClient.service');

describe('aiChatClient.service & chat aiConfig', () => {
    it('loadAiConfig menerapkan default chat dan memvalidasi invariant stale pending vs timeout', () => {
        const def = loadAiConfig({});
        assert.equal(def.chatTimeoutMs, 15000);
        assert.equal(def.chatCookieName, 'ak_chat_session');
        assert.equal(def.chatSessionTtlDays, 30);
        assert.equal(def.chatSessionTtlMs, 30 * 24 * 60 * 60 * 1000);
        assert.equal(def.chatRetentionDays, 30);
        assert.equal(def.chatRateLimitWindowMs, 60000);
        assert.equal(def.chatRateLimitMax, 10);
        assert.equal(def.chatRateLimitIpMax, 20);
        assert.equal(def.chatReadRateLimitMax, 60);
        assert.equal(def.chatReadRateLimitIpMax, 120);
        assert.equal(def.chatStalePendingMs, 30000);

        const custom = loadAiConfig({
            AI_SERVICE_CHAT_TIMEOUT_MS: '8000',
            CHAT_COOKIE_NAME: 'ak_pub_chat',
            CHAT_SESSION_TTL_DAYS: '14',
            CHAT_RETENTION_DAYS: '30',
            CHAT_STALE_PENDING_MS: '20000',
            CHAT_RATE_LIMIT_MAX: '5',
        });
        assert.equal(custom.chatTimeoutMs, 8000);
        assert.equal(custom.chatCookieName, 'ak_pub_chat');
        assert.equal(custom.chatSessionTtlDays, 14);
        assert.equal(custom.chatStalePendingMs, 20000);
        assert.equal(custom.chatRateLimitMax, 5);

        assert.throws(() => loadAiConfig({ CHAT_COOKIE_NAME: 'bad cookie;' }), /CHAT_COOKIE_NAME/);
        assert.throws(
            () =>
                loadAiConfig({
                    AI_SERVICE_CHAT_TIMEOUT_MS: '20000',
                    CHAT_STALE_PENDING_MS: '15000',
                }),
            /CHAT_STALE_PENDING_MS harus lebih besar/
        );
    });

    it('kompatibel dengan bentuk response FastAPI saat ini maupun v1.3 dan mengekstrak intent/model_name opsional', async () => {
        const calls = [];
        const cfg = loadAiConfig({
            AI_SERVICE_BASE_URL: 'http://127.0.0.1:8000',
            AI_SERVICE_API_KEY: 'super-secret-chat-key',
        });

        let payloadIndex = 0;
        const payloads = [
            { answer: 'Toko buka pukul 08.00 WIB.' },
            {
                success: true,
                answer: 'Ya, kami menerima pesanan snack box.',
                intent: 'faq_order',
                model_name: 'qwen-2.5-7b',
            },
        ];

        const client = createAiChatClient({
            aiConfig: cfg,
            fetchFn: async (url, options) => {
                calls.push({ url, options });
                const body = payloads[payloadIndex++];
                return new Response(JSON.stringify(body), { status: 200 });
            },
        });

        const resMinimal = await client.sendMessage({ message: 'Jam buka?' });
        assert.equal(resMinimal.ok, true);
        assert.equal(resMinimal.answer, 'Toko buka pukul 08.00 WIB.');
        assert.equal(resMinimal.intent, null);
        assert.equal(resMinimal.modelName, null);
        assert.equal(calls[0].url, 'http://127.0.0.1:8000/api/v1/chat');
        assert.equal(calls[0].options.headers['X-API-Key'], 'super-secret-chat-key');
        assert.deepEqual(JSON.parse(calls[0].options.body), { message: 'Jam buka?' });

        const resV13 = await client.sendMessage({ message: 'Snack box?' });
        assert.equal(resV13.ok, true);
        assert.equal(resV13.answer, 'Ya, kami menerima pesanan snack box.');
        assert.equal(resV13.intent, 'faq_order');
        assert.equal(resV13.modelName, 'qwen-2.5-7b');
    });

    it('memetakan seluruh kegagalan HTTP/timeout/jaringan/unconfigured tanpa membocorkan secret API key', async () => {
        const SECRET = 'very-sensitive-api-key-9999';
        const baseCfg = loadAiConfig({
            AI_SERVICE_BASE_URL: 'http://127.0.0.1:8000',
            AI_SERVICE_API_KEY: SECRET,
        });

        const unconfigured = await createAiChatClient({
            aiConfig: loadAiConfig({}),
        }).sendMessage({ message: 'Halo' });
        assert.equal(unconfigured.ok, false);
        assert.equal(unconfigured.errorCode, 'AI_SERVICE_UNCONFIGURED');
        assert.equal(unconfigured.publicStatus, 503);

        for (const [status, expectedCode, expectedPublicStatus] of [
            [401, 'AI_AUTH_ERROR', 502],
            [422, 'AI_VALIDATION_ERROR', 502],
            [429, 'AI_RATE_LIMITED', 503],
            [500, 'AI_UPSTREAM_ERROR', 502],
            [502, 'AI_BAD_GATEWAY', 502],
            [503, 'AI_SERVICE_UNAVAILABLE', 503],
            [504, 'AI_TIMEOUT', 504],
        ]) {
            const client = createAiChatClient({
                aiConfig: baseCfg,
                fetchFn: async () =>
                    new Response(JSON.stringify({ detail: `Leak ${SECRET}` }), { status }),
            });
            const res = await client.sendMessage({ message: 'Halo' });
            assert.equal(res.ok, false);
            assert.equal(res.errorCode, expectedCode);
            assert.equal(res.publicStatus, expectedPublicStatus);
            assert.equal(res.publicMessage.includes(SECRET), false);
            assert.equal(res.errorCode.includes(SECRET), false);
        }

        for (const bad200 of [
            'not-json',
            JSON.stringify(['array']),
            JSON.stringify({ success: false, answer: 'ignored' }),
            JSON.stringify({ success: true, answer: '   ' }),
            JSON.stringify({ success: true, answer: 'bad\u0000text' }),
        ]) {
            const client = createAiChatClient({
                aiConfig: baseCfg,
                fetchFn: async () => new Response(bad200, { status: 200 }),
            });
            const res = await client.sendMessage({ message: 'Halo' });
            assert.equal(res.ok, false);
            assert.equal(res.publicStatus, 502);
        }

        const timeoutClient = createAiChatClient({
            aiConfig: baseCfg,
            fetchFn: async () => {
                const err = new Error('aborted');
                err.name = 'TimeoutError';
                throw err;
            },
        });
        const timeoutRes = await timeoutClient.sendMessage({ message: 'Halo' });
        assert.equal(timeoutRes.ok, false);
        assert.equal(timeoutRes.errorCode, 'AI_TIMEOUT');
        assert.equal(timeoutRes.publicStatus, 504);

        const netClient = createAiChatClient({
            aiConfig: baseCfg,
            fetchFn: async () => {
                throw new Error(`connect ECONNREFUSED ${SECRET}`);
            },
        });
        const netRes = await netClient.sendMessage({ message: 'Halo' });
        assert.equal(netRes.ok, false);
        assert.equal(netRes.errorCode, 'AI_NETWORK_ERROR');
        assert.equal(netRes.publicStatus, 502);
        assert.equal(netRes.publicMessage.includes(SECRET), false);

        for (const nullish of [null, undefined]) {
            const nullClient = createAiChatClient({
                aiConfig: baseCfg,
                fetchFn: async () => nullish,
            });
            const nullRes = await nullClient.sendMessage({ message: 'Halo' });
            assert.equal(nullRes.ok, false);
            assert.equal(nullRes.errorCode, 'AI_INVALID_RESPONSE');
            assert.equal(nullRes.publicStatus, 502);
        }
    });
});
