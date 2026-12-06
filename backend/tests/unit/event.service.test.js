const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    createEventService,
    defaultCheckPeriodExternalDependencies,
} = require('../../src/services/event.service');

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const SESSION_ID = '00000000-0000-4000-8000-000000000002';
const EVENT_ID = '00000000-0000-4000-8000-000000000010';
const PERIOD_ID = '00000000-0000-4000-8000-000000000020';

function createMockTxPool({
    actorRow = { id: OWNER_ID, role: 'SUPERADMIN', is_active: true },
    handlers,
    queryHandler = async () => ({ rows: [] }),
}) {
    const released = [];
    const client = {
        query: async (sql, params) => {
            if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
            if (/FROM public\.users/.test(sql)) {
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
        release: (err) => released.push(err || null),
    };

    return {
        released,
        db: {
            query: queryHandler,
            pool: { connect: async () => client },
        },
    };
}

describe('event.service', () => {
    it('createPeriod mengonversi date-only ends_at menjadi 00:00 WIB hari berikutnya dan menolak event nonaktif (400)', async () => {
        const inactiveMock = createMockTxPool({
            handlers: async (sql) => {
                if (/FROM public\.events/.test(sql)) {
                    return { rows: [{ id: EVENT_ID, name: 'Event Lama', is_active: false }] };
                }
                return { rows: [] };
            },
        });
        const inactiveService = createEventService({
            db: inactiveMock.db,
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                inactiveService.createPeriod({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    data: {
                        event_id: EVENT_ID,
                        starts_at: '2026-06-01',
                        ends_at: '2026-06-03',
                        location: 'Mall A',
                    },
                }),
            (err) => err.statusCode === 400
        );

        let capturedParams;
        const auditCalls = [];
        const activeMock = createMockTxPool({
            handlers: async (sql, params) => {
                if (/FROM public\.events/.test(sql)) {
                    return { rows: [{ id: EVENT_ID, name: 'Event Bazaar', is_active: true }] };
                }
                if (/INSERT INTO public\.event_periods/.test(sql)) {
                    capturedParams = params;
                    return {
                        rows: [{
                            id: PERIOD_ID,
                            event_id: params[0],
                            starts_at: new Date(params[1]),
                            ends_at: new Date(params[2]),
                            location: params[3],
                            version: '1',
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                return { rows: [] };
            },
        });
        const service = createEventService({
            db: activeMock.db,
            auditService: { recordAuditLog: async (_c, e) => auditCalls.push(e) },
        });

        const period = await service.createPeriod({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            data: {
                event_id: EVENT_ID,
                starts_at: '2026-06-01',
                ends_at: '2026-06-03',
                location: 'Mall A',
            },
        });
        // 2026-06-01 00:00 WIB = 2026-05-31T17:00:00.000Z; 2026-06-04 00:00 WIB = 2026-06-03T17:00:00.000Z
        assert.equal(capturedParams[1], '2026-05-31T17:00:00.000Z');
        assert.equal(capturedParams[2], '2026-06-03T17:00:00.000Z');
        assert.equal(period.event_name, 'Event Bazaar');
        assert.equal(auditCalls[0].action, 'EVENT_PERIOD_CREATED');
    });

    it('updatePeriod Range Mutation Guard menolak 409 jika ada assignment aktif atau dependensi eksternal di luar rentang baru', async () => {
        const existingPeriod = {
            id: PERIOD_ID,
            event_id: EVENT_ID,
            starts_at: new Date('2026-05-31T17:00:00.000Z'),
            ends_at: new Date('2026-06-05T17:00:00.000Z'),
            location: 'Lobby A',
            version: '1',
            created_at: new Date(),
            updated_at: new Date(),
        };

        const assignConflictMock = createMockTxPool({
            handlers: async (sql) => {
                if (/FROM public\.event_periods[\s\S]*FOR UPDATE/.test(sql)) {
                    return { rows: [existingPeriod] };
                }
                if (/FROM public\.events/.test(sql)) {
                    return { rows: [{ id: EVENT_ID, name: 'Event', is_active: true }] };
                }
                if (/FROM public\.event_assignments/.test(sql)) {
                    return { rows: [{ id: '00000000-0000-4000-8000-000000000099' }] };
                }
                return { rows: [] };
            },
        });
        const assignConflictService = createEventService({
            db: assignConflictMock.db,
            auditService: { recordAuditLog: async () => {} },
        });
        await assert.rejects(
            () =>
                assignConflictService.updatePeriod({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    periodId: PERIOD_ID,
                    data: { ends_at: '2026-06-02', version: 1 },
                }),
            (err) => err.statusCode === 409
        );

        const extConflictMock = createMockTxPool({
            handlers: async (sql) => {
                if (/FROM public\.event_periods[\s\S]*FOR UPDATE/.test(sql)) {
                    return { rows: [existingPeriod] };
                }
                if (/FROM public\.events/.test(sql)) {
                    return { rows: [{ id: EVENT_ID, name: 'Event', is_active: true }] };
                }
                if (/FROM public\.event_assignments/.test(sql)) {
                    return { rows: [] };
                }
                return { rows: [] };
            },
        });
        const extConflictService = createEventService({
            db: extConflictMock.db,
            auditService: { recordAuditLog: async () => {} },
            checkPeriodExternalDependencies: async () => ({
                ok: false,
                reason: 'Terdapat alokasi stok harian event di luar rentang periode baru.',
            }),
        });
        await assert.rejects(
            () =>
                extConflictService.updatePeriod({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    periodId: PERIOD_ID,
                    data: { ends_at: '2026-06-02', version: 1 },
                }),
            (err) => err.statusCode === 409 && /stok harian/.test(err.message)
        );
    });

    it('defaultCheckPeriodExternalDependencies mengecek event_daily_stocks, stock_deliveries/items, dan sales', async () => {
        const range = {
            periodId: PERIOD_ID,
            startsAt: new Date('2026-05-31T17:00:00.000Z'),
            endsAt: new Date('2026-06-03T17:00:00.000Z'),
        };

        const noneRes = await defaultCheckPeriodExternalDependencies(
            {
                query: async () => ({
                    rows: [{
                        has_daily_stocks: false,
                        has_deliveries: false,
                        has_delivery_items: false,
                        has_sales: false,
                    }],
                }),
            },
            range
        );
        assert.deepEqual(noneRes, { ok: true });

        const stockHit = await defaultCheckPeriodExternalDependencies(
            {
                query: async (sql) => {
                    if (/to_regclass/.test(sql)) {
                        return {
                            rows: [{
                                has_daily_stocks: true,
                                has_deliveries: true,
                                has_delivery_items: true,
                                has_sales: true,
                            }],
                        };
                    }
                    if (/FROM public\.event_daily_stocks/.test(sql)) {
                        return { rows: [{ has_out_of_range: true }] };
                    }
                    return { rows: [{ has_out_of_range: false }] };
                },
            },
            range
        );
        assert.equal(stockHit.ok, false);

        const deliveryHit = await defaultCheckPeriodExternalDependencies(
            {
                query: async (sql) => {
                    if (/to_regclass/.test(sql)) {
                        return {
                            rows: [{
                                has_daily_stocks: true,
                                has_deliveries: true,
                                has_delivery_items: true,
                                has_sales: true,
                            }],
                        };
                    }
                    if (/FROM public\.stock_deliveries/.test(sql)) {
                        return { rows: [{ has_out_of_range: true }] };
                    }
                    return { rows: [{ has_out_of_range: false }] };
                },
            },
            range
        );
        assert.equal(deliveryHit.ok, false);

        const salesHit = await defaultCheckPeriodExternalDependencies(
            {
                query: async (sql) => {
                    if (/to_regclass/.test(sql)) {
                        return {
                            rows: [{
                                has_daily_stocks: true,
                                has_deliveries: true,
                                has_delivery_items: true,
                                has_sales: true,
                            }],
                        };
                    }
                    if (/FROM public\.sales/.test(sql)) {
                        return { rows: [{ has_out_of_range: true }] };
                    }
                    return { rows: [{ has_out_of_range: false }] };
                },
            },
            range
        );
        assert.equal(salesHit.ok, false);
    });
});