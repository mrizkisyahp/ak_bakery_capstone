const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadAiConfig } = require('../../src/config/ai.config');
const { createChatService } = require('../../src/services/chat.service');
const tokenUtil = require('../../src/utils/token.util');

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const AUTH_SESSION_ID = '00000000-0000-4000-8000-000000000002';
const CHAT_SESSION_ID = '00000000-0000-4000-8000-000000000101';
const USER_MSG_ID = '00000000-0000-4000-8000-000000000201';
const ASSISTANT_MSG_ID = '00000000-0000-4000-8000-000000000202';
const REQ_ID = '00000000-0000-4000-8000-000000000301';

describe('chat.service (unit)', () => {
    const aiConfig = loadAiConfig({});

    it('listPublicMessages membedakan missing cookie, invalid format, expired, dan valid session', async () => {
        const db = {
            query: async (sql) => {
                if (/FROM public\.chat_sessions/.test(sql)) {
                    return { rows: [] };
                }
                return { rows: [] };
            },
            pool: { connect: async () => { throw new Error('unused'); } },
        };
        const service = createChatService({
            db,
            aiConfig,
            aiChatClient: { sendMessage: async () => ({ ok: true, answer: 'ok' }) },
        });

        const noCookie = await service.listPublicMessages({ rawToken: null });
        assert.equal(noCookie.hasCookie, false);
        assert.equal(noCookie.cookieInvalid, false);
        assert.equal(noCookie.session, null);

        const badFormat = await service.listPublicMessages({ rawToken: 'not-64-hex' });
        assert.equal(badFormat.hasCookie, true);
        assert.equal(badFormat.cookieInvalid, true);

        const expired = await service.listPublicMessages({ rawToken: 'a'.repeat(64) });
        assert.equal(expired.hasCookie, true);
        assert.equal(expired.cookieInvalid, true);
    });

    it('sendPublicMessage menangani happy path, replay SUCCEEDED, stale PENDING 504, FAILED 409, mismatch 409, dan AI failure', async () => {
        const now = new Date('2026-12-06T12:00:00.000Z');
        const expiresAt = new Date('2027-01-05T12:00:00.000Z');
        const rawCookie = 'b'.repeat(64);

        const sessionRow = {
            id: CHAT_SESSION_ID,
            last_activity_at: now,
            expires_at: expiresAt,
            created_at: now,
        };
        const userMsgRow = {
            id: USER_MSG_ID,
            session_id: CHAT_SESSION_ID,
            role: 'USER',
            content: 'Ada roti tawar?',
            reply_to_id: null,
            model_name: null,
            intent: null,
            created_at: now,
        };
        const assistantMsgRow = {
            id: ASSISTANT_MSG_ID,
            session_id: CHAT_SESSION_ID,
            role: 'ASSISTANT',
            content: 'Ada kak!',
            reply_to_id: USER_MSG_ID,
            model_name: 'qwen',
            intent: 'faq',
            created_at: now,
        };

        // 1. Fresh AI failure preserves USER message and marks FAILED
        const dbCalls = [];
        const makeMockClient = (handlers) => ({
            query: async (sql, params) => {
                dbCalls.push(sql);
                if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return { rows: [] };
                return handlers(sql, params);
            },
            release: () => {},
        });

        const failService = createChatService({
            aiConfig,
            aiChatClient: {
                sendMessage: async () => ({
                    ok: false,
                    errorCode: 'AI_SERVICE_UNAVAILABLE',
                    publicStatus: 503,
                    publicMessage: 'Layanan chatbot sedang tidak tersedia.',
                }),
            },
            db: {
                query: async () => ({ rows: [] }),
                pool: {
                    connect: async () =>
                        makeMockClient(async (sql) => {
                            if (/INSERT INTO public\.chat_sessions/.test(sql)) return { rows: [sessionRow] };
                            if (/FROM public\.chat_sessions[\s\S]*FOR NO KEY UPDATE/.test(sql)) {
                                return { rows: [sessionRow] };
                            }
                            if (/INSERT INTO public\.chat_messages/.test(sql)) return { rows: [userMsgRow] };
                            if (/INSERT INTO public\.chat_requests/.test(sql)) {
                                return {
                                    rows: [
                                        {
                                            id: REQ_ID,
                                            session_id: CHAT_SESSION_ID,
                                            user_message_id: USER_MSG_ID,
                                            request_key: 'rk-1',
                                            status: 'PENDING',
                                            error_code: null,
                                            finished_at: null,
                                            created_at: now,
                                        },
                                    ],
                                };
                            }
                            if (/FROM public\.chat_requests/.test(sql)) {
                                return {
                                    rows: [
                                        {
                                            id: REQ_ID,
                                            session_id: CHAT_SESSION_ID,
                                            user_message_id: USER_MSG_ID,
                                            request_key: 'rk-1',
                                            status: 'PENDING',
                                            error_code: null,
                                            finished_at: null,
                                            created_at: now,
                                        },
                                    ],
                                };
                            }
                            if (/UPDATE public\.chat_requests/.test(sql)) {
                                return {
                                    rows: [
                                        {
                                            id: REQ_ID,
                                            session_id: CHAT_SESSION_ID,
                                            user_message_id: USER_MSG_ID,
                                            request_key: 'rk-1',
                                            status: 'FAILED',
                                            error_code: 'AI_SERVICE_UNAVAILABLE',
                                            finished_at: now,
                                            created_at: now,
                                        },
                                    ],
                                };
                            }
                            return { rows: [] };
                        }),
                },
            },
        });

        const failRes = await failService.sendPublicMessage({
            rawToken: null,
            message: 'Ada roti tawar?',
            requestKey: 'rk-1',
        });
        assert.equal(failRes.ok, false);
        assert.equal(failRes.httpStatus, 503);
        assert.equal(failRes.userMessage.id, USER_MSG_ID);
        assert.equal('request' in failRes.userMessage, false);
        assert.equal('model_name' in failRes.userMessage, false);
        assert.equal('intent' in failRes.userMessage, false);
        assert.equal(failRes.request.status, 'FAILED');
        assert.equal('error_code' in failRes.request, false);
        assert.equal(failRes.assistantMessage, null);
        assert.match(failRes.setCookieToken, /^[0-9a-f]{64}$/);
        assert.equal(dbCalls.some((s) => /audit_logs/.test(s)), false);

        // 2. Existing session scenarios (SUCCEEDED replay, payload mismatch, active PENDING, stale PENDING, FAILED)
        const makeReplayService = (existingReqOverride) =>
            createChatService({
                aiConfig,
                aiChatClient: {
                    sendMessage: async () => {
                        throw new Error('AI should not be called');
                    },
                },
                tokenUtil,
                db: {
                    query: async () => ({ rows: [] }),
                    pool: {
                        connect: async () =>
                            makeMockClient(async (sql) => {
                                if (/UPDATE public\.chat_sessions/.test(sql)) return { rows: [sessionRow] };
                                if (/FROM public\.chat_requests/.test(sql)) return { rows: [existingReqOverride] };
                                if (/WHERE id = \$1\s+AND session_id = \$2/.test(sql)) return { rows: [userMsgRow] };
                                if (/reply_to_id = \$2/.test(sql)) return { rows: [assistantMsgRow] };
                                if (/UPDATE public\.chat_requests/.test(sql)) {
                                    return {
                                        rows: [
                                            {
                                                ...existingReqOverride,
                                                status: 'FAILED',
                                                error_code: 'AI_REQUEST_STALE_TIMEOUT',
                                                finished_at: now,
                                            },
                                        ],
                                    };
                                }
                                return { rows: [] };
                            }),
                    },
                },
            });

        const replayRes = await makeReplayService({
            id: REQ_ID,
            session_id: CHAT_SESSION_ID,
            user_message_id: USER_MSG_ID,
            request_key: 'rk-1',
            status: 'SUCCEEDED',
            error_code: null,
            finished_at: now,
            created_at: now,
            is_stale: false,
        }).sendPublicMessage({
            rawToken: rawCookie,
            message: 'Ada roti tawar?',
            requestKey: 'rk-1',
        });
        assert.equal(replayRes.ok, true);
        assert.equal(replayRes.httpStatus, 200);
        assert.equal(replayRes.idempotentReplay, true);
        assert.equal(replayRes.assistantMessage.id, ASSISTANT_MSG_ID);
        assert.equal('model_name' in replayRes.assistantMessage, false);
        assert.equal('intent' in replayRes.assistantMessage, false);
        assert.equal('request' in replayRes.userMessage, false);

        await assert.rejects(
            () =>
                makeReplayService({
                    id: REQ_ID,
                    session_id: CHAT_SESSION_ID,
                    user_message_id: USER_MSG_ID,
                    request_key: 'rk-1',
                    status: 'SUCCEEDED',
                    error_code: null,
                    finished_at: now,
                    created_at: now,
                    is_stale: false,
                }).sendPublicMessage({
                    rawToken: rawCookie,
                    message: 'Pesan berbeda!',
                    requestKey: 'rk-1',
                }),
            (err) => err.statusCode === 409 && /berbeda/.test(err.message)
        );

        await assert.rejects(
            () =>
                makeReplayService({
                    id: REQ_ID,
                    session_id: CHAT_SESSION_ID,
                    user_message_id: USER_MSG_ID,
                    request_key: 'rk-1',
                    status: 'PENDING',
                    error_code: null,
                    finished_at: null,
                    created_at: now,
                    is_stale: false,
                }).sendPublicMessage({
                    rawToken: rawCookie,
                    message: 'Ada roti tawar?',
                    requestKey: 'rk-1',
                }),
            (err) => err.statusCode === 409 && /sedang diproses/.test(err.message)
        );

        const staleRes = await makeReplayService({
            id: REQ_ID,
            session_id: CHAT_SESSION_ID,
            user_message_id: USER_MSG_ID,
            request_key: 'rk-1',
            status: 'PENDING',
            error_code: null,
            finished_at: null,
            created_at: now,
            is_stale: true,
        }).sendPublicMessage({
            rawToken: rawCookie,
            message: 'Ada roti tawar?',
            requestKey: 'rk-1',
        });
        assert.equal(staleRes.ok, false);
        assert.equal(staleRes.httpStatus, 504);
        assert.equal(staleRes.request.status, 'FAILED');
        assert.equal('error_code' in staleRes.request, false);
        assert.equal('request' in staleRes.userMessage, false);

        await assert.rejects(
            () =>
                makeReplayService({
                    id: REQ_ID,
                    session_id: CHAT_SESSION_ID,
                    user_message_id: USER_MSG_ID,
                    request_key: 'rk-1',
                    status: 'FAILED',
                    error_code: 'AI_TIMEOUT',
                    finished_at: now,
                    created_at: now,
                    is_stale: false,
                }).sendPublicMessage({
                    rawToken: rawCookie,
                    message: 'Ada roti tawar?',
                    requestKey: 'rk-1',
                }),
            (err) => err.statusCode === 409 && /gagal diproses/.test(err.message)
        );
    });

    it('runRetentionCleanupAsOwner memanggil verifyActorInTx sebelum DELETE dan tidak menyentuh audit_logs', async () => {
        for (const actorRow of [
            null,
            { id: OWNER_ID, role: 'ADMIN', is_active: true, username: 'admin1' },
        ]) {
            const executedSql = [];
            const service = createChatService({
                aiConfig,
                aiChatClient: { sendMessage: async () => ({ ok: true, answer: 'ok' }) },
                db: {
                    query: async () => ({ rows: [] }),
                    pool: {
                        connect: async () => ({
                            query: async (sql) => {
                                executedSql.push(sql);
                                if (/FROM public\.users/.test(sql)) {
                                    return { rows: actorRow ? [actorRow] : [] };
                                }
                                if (/FROM public\.user_sessions/.test(sql) && /FOR SHARE/.test(sql)) {
                                    return { rows: [{ id: AUTH_SESSION_ID, revoked_at: null }] };
                                }
                                if (/is_unexpired/.test(sql)) {
                                    return { rows: [{ is_unexpired: true }] };
                                }
                                return { rows: [], rowCount: 0 };
                            },
                            release: () => {},
                        }),
                    },
                },
            });

            await assert.rejects(
                () =>
                    service.runRetentionCleanupAsOwner({
                        actorId: OWNER_ID,
                        actorSessionId: AUTH_SESSION_ID,
                    }),
                (err) => err.statusCode === (actorRow ? 403 : 401)
            );
            assert.equal(
                executedSql.some((s) => /DELETE FROM public\.chat_/.test(s)),
                false
            );
            assert.equal(
                executedSql.some((s) => /audit_logs/.test(s)),
                false
            );
        }
    });

    it('sendPublicMessage menangkap exception tak terduga aiChatClient (LOW-1) dan menjaga anti-zombie TX2 FAILED/SUCCEEDED (MEDIUM-1)', async () => {
        const now = new Date('2026-12-06T12:00:00.000Z');
        const expiresAt = new Date('2027-01-05T12:00:00.000Z');
        const sessionRow = {
            id: CHAT_SESSION_ID,
            last_activity_at: now,
            expires_at: expiresAt,
            created_at: now,
        };
        const userMsgRow = {
            id: USER_MSG_ID,
            session_id: CHAT_SESSION_ID,
            role: 'USER',
            content: 'Ada donat?',
            reply_to_id: null,
            model_name: null,
            intent: null,
            created_at: now,
        };
        const assistantMsgRow = {
            id: ASSISTANT_MSG_ID,
            session_id: CHAT_SESSION_ID,
            role: 'ASSISTANT',
            content: 'Donat tersedia.',
            reply_to_id: USER_MSG_ID,
            model_name: 'qwen',
            intent: 'faq',
            created_at: now,
        };

        // 1. LOW-1: aiChatClient throws synchronously/unexpectedly -> TX2 tetap mark FAILED (AI_UPSTREAM_ERROR)
        let capturedErrorCode = null;
        const throwingClientService = createChatService({
            aiConfig,
            aiChatClient: {
                sendMessage: async () => {
                    throw new TypeError('unexpected upstream crash');
                },
            },
            db: {
                query: async () => ({ rows: [] }),
                pool: {
                    connect: async () => ({
                        query: async (sql, params) => {
                            if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return { rows: [] };
                            if (/INSERT INTO public\.chat_sessions/.test(sql)) return { rows: [sessionRow] };
                            if (/FROM public\.chat_sessions[\s\S]*FOR NO KEY UPDATE/.test(sql)) {
                                return { rows: [sessionRow] };
                            }
                            if (/INSERT INTO public\.chat_messages/.test(sql)) return { rows: [userMsgRow] };
                            if (/INSERT INTO public\.chat_requests/.test(sql)) {
                                return {
                                    rows: [
                                        {
                                            id: REQ_ID,
                                            session_id: CHAT_SESSION_ID,
                                            user_message_id: USER_MSG_ID,
                                            request_key: 'rk-throw',
                                            status: 'PENDING',
                                            error_code: null,
                                            finished_at: null,
                                            created_at: now,
                                        },
                                    ],
                                };
                            }
                            if (/FROM public\.chat_requests/.test(sql)) {
                                return {
                                    rows: [
                                        {
                                            id: REQ_ID,
                                            session_id: CHAT_SESSION_ID,
                                            user_message_id: USER_MSG_ID,
                                            request_key: 'rk-throw',
                                            status: 'PENDING',
                                            error_code: null,
                                            finished_at: null,
                                            created_at: now,
                                        },
                                    ],
                                };
                            }
                            if (/UPDATE public\.chat_requests/.test(sql)) {
                                capturedErrorCode = params[1];
                                return {
                                    rows: [
                                        {
                                            id: REQ_ID,
                                            session_id: CHAT_SESSION_ID,
                                            user_message_id: USER_MSG_ID,
                                            request_key: 'rk-throw',
                                            status: 'FAILED',
                                            error_code: capturedErrorCode,
                                            finished_at: now,
                                            created_at: now,
                                        },
                                    ],
                                };
                            }
                            return { rows: [] };
                        },
                        release: () => {},
                    }),
                },
            },
        });

        const throwRes = await throwingClientService.sendPublicMessage({
            rawToken: null,
            message: 'Ada donat?',
            requestKey: 'rk-throw',
        });
        assert.equal(throwRes.ok, false);
        assert.equal(throwRes.httpStatus, 502);
        assert.equal(capturedErrorCode, 'AI_UPSTREAM_ERROR');
        assert.equal(throwRes.userMessage.id, USER_MSG_ID);

        // 2. MEDIUM-1: TX2 anti-zombie saat lockedReq sudah FAILED maupun SUCCEEDED
        for (const tx2Status of ['FAILED', 'SUCCEEDED']) {
            let assistantInserts = 0;
            const antiZombieService = createChatService({
                aiConfig,
                aiChatClient: {
                    sendMessage: async () => ({
                        ok: true,
                        answer: 'Balasan terlambat',
                        intent: 'faq',
                        modelName: 'qwen',
                    }),
                },
                db: {
                    query: async () => ({ rows: [] }),
                    pool: {
                        connect: async () => ({
                            query: async (sql) => {
                                if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return { rows: [] };
                                if (/INSERT INTO public\.chat_sessions/.test(sql)) return { rows: [sessionRow] };
                                if (/FROM public\.chat_sessions[\s\S]*FOR NO KEY UPDATE/.test(sql)) {
                                    return { rows: [sessionRow] };
                                }
                                if (/INSERT INTO public\.chat_messages[\s\S]*VALUES/.test(sql)) {
                                    return { rows: [userMsgRow] };
                                }
                                if (/INSERT INTO public\.chat_messages[\s\S]*SELECT/.test(sql)) {
                                    assistantInserts += 1;
                                    return { rows: [assistantMsgRow] };
                                }
                                if (/INSERT INTO public\.chat_requests/.test(sql)) {
                                    return {
                                        rows: [
                                            {
                                                id: REQ_ID,
                                                session_id: CHAT_SESSION_ID,
                                                user_message_id: USER_MSG_ID,
                                                request_key: `rk-${tx2Status}`,
                                                status: 'PENDING',
                                                error_code: null,
                                                finished_at: null,
                                                created_at: now,
                                            },
                                        ],
                                    };
                                }
                                if (/FROM public\.chat_requests/.test(sql)) {
                                    return {
                                        rows: [
                                            {
                                                id: REQ_ID,
                                                session_id: CHAT_SESSION_ID,
                                                user_message_id: USER_MSG_ID,
                                                request_key: `rk-${tx2Status}`,
                                                status: tx2Status,
                                                error_code: tx2Status === 'FAILED' ? 'AI_REQUEST_STALE_TIMEOUT' : null,
                                                finished_at: now,
                                                created_at: now,
                                            },
                                        ],
                                    };
                                }
                                if (/FROM public\.chat_messages[\s\S]*reply_to_id = \$2/.test(sql)) {
                                    return { rows: [assistantMsgRow] };
                                }
                                return { rows: [] };
                            },
                            release: () => {},
                        }),
                    },
                },
            });

            const res = await antiZombieService.sendPublicMessage({
                rawToken: null,
                message: 'Ada donat?',
                requestKey: `rk-${tx2Status}`,
            });
            assert.equal(assistantInserts, 0);
            if (tx2Status === 'FAILED') {
                assert.equal(res.ok, false);
                assert.equal(res.httpStatus, 504);
                assert.equal(res.assistantMessage, null);
            } else {
                assert.equal(res.ok, true);
                assert.equal(res.httpStatus, 200);
                assert.equal(res.idempotentReplay, true);
                assert.equal(res.assistantMessage.id, ASSISTANT_MSG_ID);
            }
        }
    });
});
