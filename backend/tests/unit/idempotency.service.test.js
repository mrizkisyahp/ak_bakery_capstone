const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    createIdempotencyService,
    canonicalizeJson,
    hashRequestPayload,
} = require('../../src/services/idempotency.service');
const { requireIdempotencyKey } = require('../../src/middlewares/idempotency.middleware');
const AppError = require('../../src/utils/appError');

describe('idempotency.middleware & hashRequestPayload', () => {
    it('hashRequestPayload menghasilkan hash deterministik untuk urutan key object berbeda tetapi tetap sensitif pada nilai dan urutan array', () => {
        const hashA = hashRequestPayload({
            items: [{ qty: 2, product_id: 'a' }, { qty: 1, product_id: 'b' }],
            channel_id: 'c1',
            meta: undefined,
        });
        const hashB = hashRequestPayload({
            channel_id: 'c1',
            items: [{ product_id: 'a', qty: 2 }, { product_id: 'b', qty: 1 }],
        });
        const hashSwappedArray = hashRequestPayload({
            channel_id: 'c1',
            items: [{ product_id: 'b', qty: 1 }, { product_id: 'a', qty: 2 }],
        });

        assert.equal(hashA, hashB);
        assert.notEqual(hashA, hashSwappedArray);

        const protoObj = JSON.parse('{"__proto__":{"isAdmin":true},"a":1}');
        const plainObj = { a: 1 };
        const canonicalProto = canonicalizeJson(protoObj);
        assert.equal(canonicalProto.isAdmin, undefined);
        assert.equal(Object.prototype.isAdmin, undefined);
        assert.equal(Object.prototype.hasOwnProperty.call(canonicalProto, '__proto__'), true);
        assert.notEqual(hashRequestPayload(protoObj), hashRequestPayload(plainObj));
    });

    it('requireIdempotencyKey memvalidasi format header dan menolak spasi atau kontrol', () => {
        const mw = requireIdempotencyKey();

        let missingErr;
        mw({ get: () => undefined }, {}, (err) => { missingErr = err; });
        assert.equal(missingErr.statusCode, 400);

        let spaceErr;
        mw({ get: () => 'key dengan spasi' }, {}, (err) => { spaceErr = err; });
        assert.equal(spaceErr.statusCode, 400);

        const okReq = { get: () => '  pos-sale-001  ' };
        let okErr;
        mw(okReq, {}, (err) => { okErr = err; });
        assert.equal(okErr, undefined);
        assert.equal(okReq.idempotencyKey, 'pos-sale-001');
    });
});

describe('idempotency.service', () => {
    const CLAIM_ID = '00000000-0000-4000-8000-000000000101';
    const RESOURCE_ID = '00000000-0000-4000-8000-000000000202';

    it('executeIdempotent menyimpan SUCCEEDED dalam TX yang sama pada eksekusi pertama', async () => {
        const sqlLog = [];
        let released = false;

        const service = createIdempotencyService({
            db: {
                query: async (sql) => {
                    sqlLog.push(`db:${sql.split('\n')[0]}`);
                    return {
                        rows: [{ id: CLAIM_ID, state: 'PENDING' }],
                    };
                },
                pool: {
                    connect: async () => ({
                        query: async (sql, params) => {
                            sqlLog.push(`tx:${sql.trim().split(/\s+/).slice(0, 3).join(' ')}`);
                            if (sql.includes('FOR UPDATE')) {
                                return { rows: [{ id: CLAIM_ID, state: 'PENDING' }] };
                            }
                            if (sql.includes("SET state = 'SUCCEEDED'")) {
                                assert.equal(params[0], RESOURCE_ID);
                                assert.equal(params[1], 201);
                                assert.equal(params[2], 1);
                            }
                            return { rows: [] };
                        },
                        release: () => {
                            released = true;
                        },
                    }),
                },
            },
        });

        const res = await service.executeIdempotent({
            actorScope: 'user:1',
            action: 'CREATE_SALE',
            key: 'idem-1',
            payload: { qty: 2 },
            execute: async () => ({
                statusCode: 201,
                resourceId: RESOURCE_ID.toUpperCase(),
                resourceVersion: 1,
                data: { id: RESOURCE_ID },
            }),
            loadReplayResponse: async () => {
                throw new Error('should not replay');
            },
        });

        assert.equal(res.replayed, false);
        assert.equal(res.statusCode, 201);
        assert.equal(res.resourceId, RESOURCE_ID);
        assert.equal(released, true);
        assert.equal(sqlLog.at(-1), 'tx:COMMIT');
    });

    it('executeIdempotent mereplay SUCCEEDED hanya setelah re-otorisasi ulang dan menolak mismatch/PENDING/FAILED dengan 409', async () => {
        const payload = { amount: 10000 };
        const hash = hashRequestPayload(payload);

        // 1. Replay sukses saat authorize lolos
        let replayAuthCount = 0;
        const replayService = createIdempotencyService({
            db: {
                query: async (sql) => {
                    if (sql.includes('INSERT INTO public.idempotency_records')) {
                        return { rows: [] };
                    }
                    return {
                        rows: [{
                            id: CLAIM_ID,
                            request_hash: hash,
                            resource_id: RESOURCE_ID,
                            response_status: 201,
                            resource_version: '3',
                            state: 'SUCCEEDED',
                        }],
                    };
                },
                pool: { connect: async () => { throw new Error('unused'); } },
            },
        });

        const replayed = await replayService.executeIdempotent({
            actorScope: 'user:1',
            action: 'CREATE_SALE',
            key: 'idem-ok',
            payload,
            authorize: async () => {
                replayAuthCount += 1;
            },
            execute: async () => {
                throw new Error('must not re-execute');
            },
            loadReplayResponse: async ({ resourceId }) => ({ id: resourceId, fresh: true }),
        });

        assert.equal(replayAuthCount, 2);
        assert.equal(replayed.replayed, true);
        assert.equal(replayed.statusCode, 201);
        assert.equal(replayed.resourceVersion, 3);
        assert.deepEqual(replayed.data, { id: RESOURCE_ID, fresh: true });

        // 2. Replay ditolak jika role/izin berubah saat re-otorisasi
        let checkNum = 0;
        await assert.rejects(
            () => replayService.executeIdempotent({
                actorScope: 'user:1',
                action: 'CREATE_SALE',
                key: 'idem-ok',
                payload,
                authorize: async () => {
                    checkNum += 1;
                    if (checkNum === 2) {
                        throw new AppError('Izin dicabut.', 403);
                    }
                },
                execute: async () => ({}),
                loadReplayResponse: async () => ({}),
            }),
            (err) => err.statusCode === 403
        );

        // 3. Payload mismatch, PENDING, FAILED -> 409
        for (const row of [
            { request_hash: 'different', state: 'SUCCEEDED' },
            { request_hash: hash, state: 'PENDING' },
            { request_hash: hash, state: 'FAILED' },
        ]) {
            const conflictService = createIdempotencyService({
                db: {
                    query: async (sql) => (sql.includes('INSERT') ? { rows: [] } : { rows: [row] }),
                    pool: { connect: async () => { throw new Error('unused'); } },
                },
            });

            await assert.rejects(
                () => conflictService.executeIdempotent({
                    actorScope: 'user:1',
                    action: 'CREATE_SALE',
                    key: 'idem-conflict',
                    payload,
                    execute: async () => ({}),
                    loadReplayResponse: async () => ({}),
                }),
                (err) => err.statusCode === 409
            );
        }
    });

    it('executeIdempotent menandai FAILED saat eksekusi gagal dan menghapus claim PENDING saat authorize dalam TX gagal 401/403', async () => {
        const dbActions = [];

        const failService = createIdempotencyService({
            db: {
                query: async (sql, params) => {
                    if (sql.includes('INSERT INTO public.idempotency_records')) {
                        return { rows: [{ id: CLAIM_ID, state: 'PENDING' }] };
                    }
                    dbActions.push({ sql, params });
                    return { rows: [] };
                },
                pool: {
                    connect: async () => ({
                        query: async (sql) => {
                            if (sql.includes('FOR UPDATE')) {
                                return { rows: [{ id: CLAIM_ID, state: 'PENDING' }] };
                            }
                            return { rows: [] };
                        },
                        release: () => {},
                    }),
                },
            },
        });

        await assert.rejects(
            () => failService.executeIdempotent({
                actorScope: 'user:1',
                action: 'CREATE_SALE',
                key: 'idem-fail',
                payload: { a: 1 },
                execute: async () => {
                    throw new AppError('Stok tidak cukup.', 409);
                },
                loadReplayResponse: async () => ({}),
            }),
            (err) => err.statusCode === 409
        );
        assert.match(dbActions[0].sql, /SET state = 'FAILED'/);
        assert.equal(dbActions[0].params[0], 409);

        dbActions.length = 0;
        let authCount = 0;
        await assert.rejects(
            () => failService.executeIdempotent({
                actorScope: 'user:1',
                action: 'CREATE_SALE',
                key: 'idem-auth-revoked',
                payload: { a: 1 },
                authorize: async () => {
                    authCount += 1;
                    if (authCount === 2) {
                        throw new AppError('Sesi berakhir.', 401);
                    }
                },
                execute: async () => ({}),
                loadReplayResponse: async () => ({}),
            }),
            (err) => err.statusCode === 401
        );
        assert.match(dbActions[0].sql, /DELETE FROM public\.idempotency_records/);
    });

    it('executeIdempotent melepas client SEBELUM cleanup db.query dan menghapus PENDING jika pool.connect() gagal', async () => {
        const sequence = [];
        const cleanupErrors = [];

        const releaseOrderService = createIdempotencyService({
            db: {
                query: async (sql) => {
                    if (sql.includes('INSERT INTO public.idempotency_records')) {
                        return { rows: [{ id: CLAIM_ID, state: 'PENDING' }] };
                    }
                    sequence.push('cleanup');
                    return { rows: [] };
                },
                pool: {
                    connect: async () => ({
                        query: async (sql) => {
                            if (sql.includes('FOR UPDATE')) {
                                return { rows: [{ id: CLAIM_ID, state: 'PENDING' }] };
                            }
                            if (sql === 'ROLLBACK') {
                                sequence.push('rollback');
                            }
                            return { rows: [] };
                        },
                        release: () => {
                            sequence.push('release');
                        },
                    }),
                },
            },
        });

        await assert.rejects(
            () => releaseOrderService.executeIdempotent({
                actorScope: 'user:1',
                action: 'TEST_ORDER',
                key: 'idem-order',
                payload: { x: 1 },
                execute: async () => {
                    throw new AppError('Gagal bisnis.', 409);
                },
                loadReplayResponse: async () => ({}),
            }),
            (err) => err.statusCode === 409
        );
        assert.deepEqual(sequence, ['rollback', 'release', 'cleanup']);

        // Simulasi pool.connect() gagal + cleanup gagal -> tidak meninggalkan PENDING & error cleanup diteruskan ke onCleanupError
        const connectActions = [];
        const connectFailService = createIdempotencyService({
            db: {
                query: async (sql) => {
                    if (sql.includes('INSERT INTO public.idempotency_records')) {
                        return { rows: [{ id: CLAIM_ID, state: 'PENDING' }] };
                    }
                    connectActions.push(sql);
                    throw new Error('Cleanup timeout');
                },
                pool: {
                    connect: async () => {
                        throw new Error('Pool exhausted');
                    },
                },
            },
            onCleanupError: (err, meta) => {
                cleanupErrors.push({ message: err.message, meta });
            },
        });

        await assert.rejects(
            () => connectFailService.executeIdempotent({
                actorScope: 'user:1',
                action: 'TEST_CONNECT_FAIL',
                key: 'idem-conn-fail',
                payload: { x: 1 },
                execute: async () => ({}),
                loadReplayResponse: async () => ({}),
            }),
            /Pool exhausted/
        );
        assert.equal(connectActions.length, 1);
        assert.match(connectActions[0], /DELETE FROM public\.idempotency_records/);
        assert.deepEqual(cleanupErrors, [
            { message: 'Cleanup timeout', meta: { action: 'TEST_CONNECT_FAIL', phase: 'delete_pending' } },
        ]);
    });

    it('AUD-M01: memulihkan baris PENDING stale secara atomik menjadi FAILED dan mendukung pruneExpiredRecords', async () => {
        const payload = { amount: 15000 };
        const hash = hashRequestPayload(payload);
        const queries = [];
        let released = false;

        const staleService = createIdempotencyService({
            stalePendingMs: 60000,
            db: {
                query: async (sql, params) => {
                    queries.push({ where: 'db', sql, params });
                    if (sql.includes('INSERT INTO public.idempotency_records')) {
                        return { rows: [] };
                    }
                    if (sql.includes('is_stale')) {
                        return {
                            rows: [
                                {
                                    id: CLAIM_ID,
                                    request_hash: hash,
                                    state: 'PENDING',
                                    is_stale: true,
                                },
                            ],
                        };
                    }
                    if (sql.includes('WITH victims AS')) {
                        return { rowCount: 4 };
                    }
                    return { rows: [] };
                },
                pool: {
                    connect: async () => ({
                        query: async (sql, params) => {
                            queries.push({ where: 'tx', sql, params });
                            if (sql.includes('FOR UPDATE')) {
                                return {
                                    rows: [
                                        {
                                            id: CLAIM_ID,
                                            request_hash: hash,
                                            state: 'PENDING',
                                            is_stale: true,
                                        },
                                    ],
                                };
                            }
                            return { rows: [] };
                        },
                        release: () => {
                            released = true;
                        },
                    }),
                },
            },
        });

        await assert.rejects(
            () =>
                staleService.executeIdempotent({
                    actorScope: 'user:1',
                    action: 'CREATE_SALE',
                    key: 'stale-pending-1',
                    payload,
                    execute: async () => {
                        throw new Error('should not execute');
                    },
                    loadReplayResponse: async () => ({}),
                }),
            (err) => err.statusCode === 409 && /terhenti dan ditandai gagal/.test(err.message)
        );

        assert.equal(released, true);
        assert.ok(queries.some((q) => q.where === 'tx' && /SET state = 'FAILED'/.test(q.sql)));
        assert.ok(queries.some((q) => q.where === 'tx' && q.sql === 'COMMIT'));

        const pruneRes = await staleService.pruneExpiredRecords({ retentionDays: 45, limit: 500 });
        assert.deepEqual(pruneRes, {
            deleted_count: 4,
            retention_days: 45,
            limit: 500,
        });

        await assert.rejects(
            () => staleService.pruneExpiredRecords({ retentionDays: 0 }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () => staleService.pruneExpiredRecords({ limit: 50000 }),
            (err) => err.statusCode === 400
        );
    });
});
