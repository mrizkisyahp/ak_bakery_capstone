const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadAiConfig } = require('../../src/config/ai.config');
const { createSyncJobService } = require('../../src/services/syncJob.service');
const { createFaqService } = require('../../src/services/faq.service');
const AppError = require('../../src/utils/appError');

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const SESSION_ID = '00000000-0000-4000-8000-000000000002';
const FAQ_ID = '00000000-0000-4000-8000-000000000010';
const JOB_ID = '00000000-0000-4000-8000-000000000020';

function createMockDb({
    actorRow = { id: OWNER_ID, role: 'SUPERADMIN', is_active: true, username: 'owner1' },
    handlers = async () => ({ rows: [] }),
    queryHandler = async () => ({ rows: [] }),
} = {}) {
    const client = {
        query: async (sql, params) => {
            if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
            if (/FROM public\.users/.test(sql) && (!actorRow || (params && params[0] === actorRow.id))) {
                return { rows: actorRow ? [actorRow] : [] };
            }
            if (/FROM public\.user_sessions/.test(sql) && /FOR SHARE/.test(sql)) {
                return { rows: [{ id: SESSION_ID, revoked_at: null }] };
            }
            if (/is_unexpired/.test(sql)) {
                return { rows: [{ is_unexpired: true }] };
            }
            return handlers(sql, params);
        },
        release: () => {},
    };

    return {
        query: queryHandler,
        pool: { connect: async () => client },
    };
}

describe('faq.service & syncJob.service', () => {
    it('faqService memanggil verifyActorInTx sebelum menyentuh tabel faqs/sync_jobs pada create/update/delete', async () => {
        for (const scenario of [
            { actorRow: { id: OWNER_ID, role: 'ADMIN', is_active: true, username: 'admin' }, status: 403 },
            { actorRow: null, status: 401 },
        ]) {
            let dbQueryCalls = 0;
            let handlerCalls = 0;
            const db = createMockDb({
                actorRow: scenario.actorRow,
                queryHandler: async () => {
                    dbQueryCalls += 1;
                    return { rows: [] };
                },
                handlers: async () => {
                    handlerCalls += 1;
                    return { rows: [] };
                },
            });
            const syncJobService = createSyncJobService({
                db,
                auditService: { recordAuditLog: async () => {} },
                aiSyncClient: {
                    upsertFaq: async () => ({ ok: true }),
                    deleteFaq: async () => ({ ok: true }),
                },
            });
            const faqService = createFaqService({
                db,
                auditService: { recordAuditLog: async () => {} },
                syncJobService,
            });

            await assert.rejects(
                () =>
                    faqService.createFaq({
                        actorId: OWNER_ID,
                        actorSessionId: SESSION_ID,
                        data: { question: 'Q?', answer: 'A!' },
                    }),
                (err) => err instanceof AppError && err.statusCode === scenario.status
            );
            await assert.rejects(
                () =>
                    faqService.updateFaq({
                        actorId: OWNER_ID,
                        actorSessionId: SESSION_ID,
                        faqId: FAQ_ID,
                        data: { version: 1, question: 'Q2?' },
                    }),
                (err) => err instanceof AppError && err.statusCode === scenario.status
            );
            await assert.rejects(
                () =>
                    faqService.deleteFaq({
                        actorId: OWNER_ID,
                        actorSessionId: SESSION_ID,
                        faqId: FAQ_ID,
                    }),
                (err) => err instanceof AppError && err.statusCode === scenario.status
            );
            await assert.rejects(
                () =>
                    syncJobService.retrySyncJob({
                        actorId: OWNER_ID,
                        actorSessionId: SESSION_ID,
                        jobId: JOB_ID,
                    }),
                (err) => err instanceof AppError && err.statusCode === scenario.status
            );
            await assert.rejects(
                () =>
                    syncJobService.processDueJobsAsOwner({
                        actorId: OWNER_ID,
                        actorSessionId: SESSION_ID,
                        limit: 5,
                    }),
                (err) => err instanceof AppError && err.statusCode === scenario.status
            );

            assert.equal(dbQueryCalls, 0);
            assert.equal(handlerCalls, 0);
        }
    });

    it('faqService meng-enqueue UPSERT/DELETE sesuai is_active dan menjaga version +1 saat delete', async () => {
        const enqueued = [];
        const db = createMockDb({
            handlers: async (sql) => {
                if (/INSERT INTO public\.faqs/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: FAQ_ID,
                                question: 'Jam buka?',
                                answer: '07.00',
                                is_active: true,
                                version: '1',
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                if (/FROM public\.faqs[\s\S]*FOR UPDATE/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: FAQ_ID,
                                question: 'Jam buka?',
                                answer: '07.00',
                                is_active: true,
                                version: '2',
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                if (/UPDATE public\.faqs/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: FAQ_ID,
                                question: 'Jam buka?',
                                answer: '07.00',
                                is_active: false,
                                version: '3',
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
        });

        const faqService = createFaqService({
            db,
            auditService: { recordAuditLog: async () => {} },
            syncJobService: {
                enqueueFaqSyncJobInTx: async (client, payload) => {
                    enqueued.push(payload);
                    return {
                        id: JOB_ID,
                        entity_type: 'FAQ',
                        entity_id: payload.faqId,
                        operation: payload.operation,
                        entity_version: payload.entityVersion,
                        status: 'PENDING',
                        attempt_count: 0,
                    };
                },
                trySyncNow: async ({ expectedOperation, expectedVersion }) => ({
                    id: JOB_ID,
                    entity_type: 'FAQ',
                    entity_id: FAQ_ID,
                    operation: expectedOperation,
                    entity_version: expectedVersion,
                    status: 'COMPLETED',
                    attempt_count: 0,
                }),
            },
        });

        await faqService.createFaq({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            data: { question: 'Jam buka?', answer: '07.00' },
        });
        assert.deepEqual(enqueued[0], { faqId: FAQ_ID, operation: 'UPSERT', entityVersion: 1 });

        await faqService.updateFaq({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            faqId: FAQ_ID,
            data: { version: 2, is_active: false },
        });
        assert.deepEqual(enqueued[1], { faqId: FAQ_ID, operation: 'DELETE', entityVersion: 3 });

        // Delete with stale version -> 409
        await assert.rejects(
            () =>
                faqService.deleteFaq({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    faqId: FAQ_ID,
                    expectedVersion: 1,
                }),
            (err) => err instanceof AppError && err.statusCode === 409
        );

        const deleted = await faqService.deleteFaq({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            faqId: FAQ_ID,
            expectedVersion: 2,
        });
        assert.equal(deleted.deleted_faq_id, FAQ_ID);
        assert.deepEqual(enqueued[2], { faqId: FAQ_ID, operation: 'DELETE', entityVersion: 3 });
    });

    it('syncJobService menerapkan jadwal backoff 5/15/45/120 detik lalu FAILED di percobaan ke-5 & non-retryable langsung FAILED', async () => {
        const aiConfig = loadAiConfig({ SYNC_JOB_MAX_ATTEMPTS: '5' });
        const observedDelayUpdates = [];

        for (const attempt of [0, 1, 2, 3, 4]) {
            const db = createMockDb({
                handlers: async (sql) => {
                    if (/FOR UPDATE SKIP LOCKED/.test(sql)) {
                        return {
                            rows: [
                                {
                                    id: JOB_ID,
                                    entity_type: 'FAQ',
                                    entity_id: FAQ_ID,
                                    operation: 'DELETE',
                                    entity_version: '1',
                                    status: 'PENDING',
                                    attempt_count: attempt,
                                    locked_until: null,
                                    locked_until_iso: null,
                                    is_due: true,
                                    lease_expired: true,
                                },
                            ],
                        };
                    }
                    if (/UPDATE public\.sync_jobs[\s\S]*SET status = 'PROCESSING'/.test(sql)) {
                        return {
                            rows: [
                                {
                                    id: JOB_ID,
                                    entity_type: 'FAQ',
                                    entity_id: FAQ_ID,
                                    operation: 'DELETE',
                                    entity_version: '1',
                                    status: 'PROCESSING',
                                    attempt_count: attempt,
                                    locked_until: new Date(),
                                    locked_until_iso: '2026-12-06T12:00:00.123456Z',
                                },
                            ],
                        };
                    }
                    return { rows: [] };
                },
                queryHandler: async (sql, params) => {
                    if (/UPDATE public\.sync_jobs/.test(sql)) {
                        observedDelayUpdates.push({ sql, params });
                        return {
                            rows: [
                                {
                                    id: JOB_ID,
                                    entity_type: 'FAQ',
                                    entity_id: FAQ_ID,
                                    operation: 'DELETE',
                                    entity_version: '1',
                                    status: /SET status = 'FAILED'/.test(sql) ? 'FAILED' : 'PENDING',
                                    attempt_count: attempt + 1,
                                    last_error: 'HTTP_503',
                                },
                            ],
                        };
                    }
                    return { rows: [] };
                },
            });

            const syncJobService = createSyncJobService({
                db,
                aiConfig,
                auditService: { recordAuditLog: async () => {} },
                aiSyncClient: {
                    upsertFaq: async () => ({ ok: true }),
                    deleteFaq: async () => ({ ok: false, retryable: true, code: 'HTTP_503', message: 'HTTP_503' }),
                },
            });

            const res = await syncJobService.trySyncNow({
                entityType: 'FAQ',
                entityId: FAQ_ID,
                expectedVersion: 1,
                expectedOperation: 'DELETE',
            });
            assert.equal(res.attempt_count, attempt + 1);
            assert.equal(res.status, attempt < 4 ? 'PENDING' : 'FAILED');
        }

        // Attempts 0..3 scheduled delays [5, 15, 45, 120]
        assert.deepEqual(
            observedDelayUpdates.slice(0, 4).map((u) => u.params[5]),
            [5, 15, 45, 120]
        );
        assert.match(observedDelayUpdates[4].sql, /SET status = 'FAILED'/);

        // Non-retryable -> immediate FAILED on attempt 1
        const nonRetryDb = createMockDb({
            handlers: async (sql) => {
                if (/FOR UPDATE SKIP LOCKED/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: JOB_ID,
                                entity_type: 'FAQ',
                                entity_id: FAQ_ID,
                                operation: 'DELETE',
                                entity_version: '1',
                                status: 'PENDING',
                                attempt_count: 0,
                                locked_until_iso: null,
                                is_due: true,
                                lease_expired: true,
                            },
                        ],
                    };
                }
                if (/SET status = 'PROCESSING'/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: JOB_ID,
                                entity_type: 'FAQ',
                                entity_id: FAQ_ID,
                                operation: 'DELETE',
                                entity_version: '1',
                                status: 'PROCESSING',
                                attempt_count: 0,
                                locked_until_iso: '2026-12-06T12:00:00.123456Z',
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
            queryHandler: async (sql) => {
                if (/SET status = 'FAILED'/.test(sql)) {
                    return {
                        rows: [{ id: JOB_ID, entity_type: 'FAQ', entity_id: FAQ_ID, operation: 'DELETE', entity_version: '1', status: 'FAILED', attempt_count: 1 }],
                    };
                }
                return { rows: [] };
            },
        });
        const nonRetryService = createSyncJobService({
            db: nonRetryDb,
            aiConfig,
            auditService: { recordAuditLog: async () => {} },
            aiSyncClient: {
                upsertFaq: async () => ({ ok: true }),
                deleteFaq: async () => ({ ok: false, retryable: false, code: 'HTTP_401', message: 'HTTP_401' }),
            },
        });
        const nonRetryOut = await nonRetryService.trySyncNow({
            entityType: 'FAQ',
            entityId: FAQ_ID,
            expectedVersion: 1,
            expectedOperation: 'DELETE',
        });
        assert.equal(nonRetryOut.status, 'FAILED');
        assert.equal(nonRetryOut.attempt_count, 1);
    });

    it('syncJobService guard anti-stale memakai locked_until_iso mikrodetik dan menolak UPSERT jika faq.version lebih baru', async () => {
        let upsertCalled = 0;
        let finalUpdateParams = null;

        const staleFaqDb = createMockDb({
            handlers: async (sql) => {
                if (/FOR UPDATE SKIP LOCKED/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: JOB_ID,
                                entity_type: 'FAQ',
                                entity_id: FAQ_ID,
                                operation: 'UPSERT',
                                entity_version: '1',
                                status: 'PENDING',
                                attempt_count: 0,
                                is_due: true,
                                lease_expired: true,
                            },
                        ],
                    };
                }
                if (/SET status = 'PROCESSING'/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: JOB_ID,
                                entity_type: 'FAQ',
                                entity_id: FAQ_ID,
                                operation: 'UPSERT',
                                entity_version: '1',
                                status: 'PROCESSING',
                                attempt_count: 0,
                                locked_until_iso: '2026-12-06T12:00:00.654321Z',
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
            queryHandler: async (sql, params) => {
                if (/FROM public\.faqs/.test(sql)) {
                    // DB already moved to v2 while v1 was claimed
                    return { rows: [{ id: FAQ_ID, question: 'Q', answer: 'A', is_active: true, version: '2' }] };
                }
                if (/FROM public\.sync_jobs/.test(sql)) {
                    return { rows: [{ id: JOB_ID, entity_type: 'FAQ', entity_id: FAQ_ID, operation: 'UPSERT', entity_version: '2', status: 'PENDING', attempt_count: 0 }] };
                }
                if (/SET next_retry_at = statement_timestamp\(\)/.test(sql)) {
                    return { rows: [] };
                }
                finalUpdateParams = params;
                return { rows: [] };
            },
        });

        const staleSvc = createSyncJobService({
            db: staleFaqDb,
            auditService: { recordAuditLog: async () => {} },
            aiSyncClient: {
                upsertFaq: async () => {
                    upsertCalled += 1;
                    return { ok: true };
                },
                deleteFaq: async () => ({ ok: true }),
            },
        });

        const out = await staleSvc.trySyncNow({
            entityType: 'FAQ',
            entityId: FAQ_ID,
            expectedVersion: 1,
            expectedOperation: 'UPSERT',
        });
        assert.equal(upsertCalled, 0);
        assert.equal(finalUpdateParams, null);
        assert.equal(out.entity_version, 2);

        // Microsecond locked_until_iso passed on finalization
        const microDb = createMockDb({
            handlers: async (sql) => {
                if (/FOR UPDATE SKIP LOCKED/.test(sql)) {
                    return {
                        rows: [{ id: JOB_ID, entity_type: 'FAQ', entity_id: FAQ_ID, operation: 'DELETE', entity_version: '3', status: 'PENDING', attempt_count: 0, is_due: true, lease_expired: true }],
                    };
                }
                if (/SET status = 'PROCESSING'/.test(sql)) {
                    return {
                        rows: [{ id: JOB_ID, entity_type: 'FAQ', entity_id: FAQ_ID, operation: 'DELETE', entity_version: '3', status: 'PROCESSING', attempt_count: 0, locked_until_iso: '2026-12-06T12:00:00.654321Z' }],
                    };
                }
                return { rows: [] };
            },
            queryHandler: async (sql, params) => {
                if (/SET next_retry_at = statement_timestamp\(\)/.test(sql)) {
                    return { rows: [] };
                }
                if (/UPDATE public\.sync_jobs/.test(sql)) {
                    finalUpdateParams = params;
                    return { rows: [] }; // 0 rows matched -> SKIPPED_STALE
                }
                return { rows: [{ id: JOB_ID, entity_type: 'FAQ', entity_id: FAQ_ID, operation: 'UPSERT', entity_version: '4', status: 'COMPLETED', attempt_count: 0 }] };
            },
        });
        const microSvc = createSyncJobService({
            db: microDb,
            auditService: { recordAuditLog: async () => {} },
            aiSyncClient: {
                upsertFaq: async () => ({ ok: true }),
                deleteFaq: async () => ({ ok: true }),
            },
        });
        const res = await microSvc.trySyncNow({
            entityType: 'FAQ',
            entityId: FAQ_ID,
            expectedVersion: 3,
            expectedOperation: 'DELETE',
        });
        assert.equal(finalUpdateParams[3], '2026-12-06T12:00:00.654321Z');
        assert.equal(res.entity_version, 4);

        // retrySyncJob rejects COMPLETED -> 409, active PROCESSING -> 409, & deferred PENDING -> 409
        for (const row of [
            { id: JOB_ID, status: 'COMPLETED', is_lease_active: false, is_deferred_by_lease: false },
            { id: JOB_ID, status: 'PROCESSING', is_lease_active: true, is_deferred_by_lease: false },
            { id: JOB_ID, status: 'PENDING', is_lease_active: false, is_deferred_by_lease: true },
        ]) {
            const retryDb = createMockDb({
                handlers: async (sql) => (/FOR UPDATE/.test(sql) ? { rows: [row] } : { rows: [] }),
            });
            const retrySvc = createSyncJobService({
                db: retryDb,
                auditService: { recordAuditLog: async () => {} },
                aiSyncClient: {
                    upsertFaq: async () => ({ ok: true }),
                    deleteFaq: async () => ({ ok: true }),
                },
            });
            await assert.rejects(
                () =>
                    retrySvc.retrySyncJob({
                        actorId: OWNER_ID,
                        actorSessionId: SESSION_ID,
                        jobId: JOB_ID,
                    }),
                (err) => err instanceof AppError && err.statusCode === 409
            );
        }
    });

    it('H-1: faqService melewati trySyncNow bila enqueueFaqSyncJobInTx menandai deferred_by_active_lease', async () => {
        let trySyncNowCalls = 0;
        const db = createMockDb({
            handlers: async (sql) => {
                if (/FROM public\.faqs[\s\S]*FOR UPDATE/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: FAQ_ID,
                                question: 'Q',
                                answer: 'A',
                                is_active: true,
                                version: '1',
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
        });
        const faqSvc = createFaqService({
            db,
            auditService: { recordAuditLog: async () => {} },
            syncJobService: {
                enqueueFaqSyncJobInTx: async () => ({
                    id: JOB_ID,
                    entity_type: 'FAQ',
                    entity_id: FAQ_ID,
                    operation: 'DELETE',
                    entity_version: 2,
                    status: 'PENDING',
                    attempt_count: 0,
                    next_retry_at: new Date('2026-12-06T12:01:00.000Z'),
                    deferred_by_active_lease: true,
                }),
                trySyncNow: async () => {
                    trySyncNowCalls += 1;
                    return null;
                },
            },
        });

        const delOut = await faqSvc.deleteFaq({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            faqId: FAQ_ID,
            expectedVersion: 1,
        });
        assert.equal(trySyncNowCalls, 0);
        assert.equal(delOut.sync_job.status, 'PENDING');
        assert.equal(delOut.sync_job.operation, 'DELETE');
    });
});
