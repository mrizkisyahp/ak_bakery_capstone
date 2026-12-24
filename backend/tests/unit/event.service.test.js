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
                    return {
                        rows: [
                            { id: EVENT_ID, name: 'Event Bazaar', is_active: true, is_published: false },
                        ],
                    };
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
        assert.equal(period.event_is_published, false);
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

    it('is_published event lifecycle: createEvent default false, updateEvent ADMIN CMS vs 403 master field, listEvents & listPublicEvents SQL filter', async () => {
        const calls = [];
        const createMock = createMockTxPool({
            handlers: async (sql, params) => {
                calls.push({ sql, params });
                if (/INSERT INTO public\.events/.test(sql)) {
                    return {
                        rows: [
                            {
                                version: '1',
                                id: EVENT_ID,
                                name: params[0],
                                description: params[1],
                                image_url: params[2],
                                is_active: params[3],
                                is_published: params[4],
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
        });
        const ownerService = createEventService({
            db: createMock.db,
            auditService: { recordAuditLog: async () => {} },
        });

        const defEv = await ownerService.createEvent({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            data: { name: 'Expo Default Draft' },
        });
        assert.equal(defEv.is_published, false);
        assert.equal(calls[0].params[4], false);

        const pubEv = await ownerService.createEvent({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            data: { name: 'Expo Langsung Publish', is_published: true },
        });
        assert.equal(pubEv.is_published, true);
        assert.equal(calls[1].params[4], true);

        // Defense-in-depth ADMIN guard
        const adminRow = { id: OWNER_ID, role: 'ADMIN', is_active: true };
        const adminMock = createMockTxPool({
            actorRow: adminRow,
            handlers: async (sql, params) => {
                if (/FROM public\.events[\s\S]*FOR UPDATE/.test(sql)) {
                    return {
                        rows: [
                            {
                                version: '1',
                                id: EVENT_ID,
                                name: 'Expo Existing',
                                description: null,
                                image_url: null,
                                is_active: true,
                                is_published: false,
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                if (/UPDATE public\.events/.test(sql)) {
                    return {
                        rows: [
                            {
                                version: '2',
                                id: EVENT_ID,
                                name: params[0],
                                description: params[1],
                                image_url: params[2],
                                is_active: params[3],
                                is_published: params[4],
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
        });
        const adminService = createEventService({
            db: adminMock.db,
            auditService: { recordAuditLog: async () => {} },
        });

        const adminUpdated = await adminService.updateEvent({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            eventId: EVENT_ID,
            data: {
                version: 1,
                is_published: true,
                description: 'Desk Baru',
                image_url: 'https://cdn.example.com/ev.jpg',
            },
        });
        assert.equal(adminUpdated.is_published, true);
        assert.equal(adminUpdated.description, 'Desk Baru');
        assert.equal(adminUpdated.image_url, 'https://cdn.example.com/ev.jpg');

        for (const badPayload of [
            { version: 1, name: 'Ubah Nama' },
            { version: 1, is_active: false },
        ]) {
            await assert.rejects(
                () =>
                    adminService.updateEvent({
                        actorId: OWNER_ID,
                        actorSessionId: SESSION_ID,
                        eventId: EVENT_ID,
                        data: badPayload,
                    }),
                (err) => err.statusCode === 403
            );
        }

        const listQueries = [];
        const listService = createEventService({
            db: {
                query: async (sql, params) => {
                    listQueries.push({ sql, params });
                    if (/count\(\)::int AS total/.test(sql)) {
                        return { rows: [{ total: 0 }] };
                    }
                    return { rows: [] };
                },
                pool: { connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} }) },
            },
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () => listService.listEvents({ isPublished: 'true' }),
            (err) => err.statusCode === 400
        );

        await listService.listEvents({ isActive: true, isPublished: false });
        assert.match(listQueries[1].sql, /is_active = \$1 AND is_published = \$2/);
        assert.deepEqual(listQueries[1].params.slice(0, 2), [true, false]);

        await listService.listPublicEvents({ status: 'all' });
        assert.match(listQueries[2].sql, /WHERE e\.is_active = true\s+AND e\.is_published = true/);

        const periodUpdateMock = createMockTxPool({
            handlers: async (sql, params) => {
                if (/FROM public\.event_periods[\s\S]*FOR UPDATE/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: PERIOD_ID,
                                event_id: EVENT_ID,
                                starts_at: new Date('2026-05-31T17:00:00.000Z'),
                                ends_at: new Date('2026-06-05T17:00:00.000Z'),
                                location: 'Lobby Lama',
                                version: '1',
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                if (/FROM public\.events/.test(sql)) {
                    return {
                        rows: [
                            { id: EVENT_ID, name: 'Event Bazaar', is_active: true, is_published: true },
                        ],
                    };
                }
                if (/UPDATE public\.event_periods/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: PERIOD_ID,
                                event_id: EVENT_ID,
                                starts_at: new Date(params[0]),
                                ends_at: new Date(params[1]),
                                location: params[2],
                                version: '2',
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
        });
        const periodUpdateService = createEventService({
            db: periodUpdateMock.db,
            auditService: { recordAuditLog: async () => {} },
        });
        const updatedPeriod = await periodUpdateService.updatePeriod({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            periodId: PERIOD_ID,
            data: { location: 'Lobby Baru', version: 1 },
        });
        assert.equal(updatedPeriod.event_is_published, true);
        assert.equal(updatedPeriod.location, 'Lobby Baru');
    });

    it('getPeriodDeleteImpact menghitung rincian tabel, dampak finansial, dan daftar peringatan', async () => {
        const service = createEventService({
            db: {
                query: async (sql) => {
                    if (/FROM public\.event_periods p/.test(sql)) {
                        return {
                            rows: [
                                {
                                    id: PERIOD_ID,
                                    event_id: EVENT_ID,
                                    event_name: 'SMESCO',
                                    location: 'Jakarta',
                                    starts_at: new Date('2026-10-27T17:00:00.000Z'),
                                    ends_at: new Date('2026-10-28T17:00:00.000Z'),
                                    version: '1',
                                },
                            ],
                        };
                    }
                    if (/posted_sales_revenue/.test(sql)) {
                        return {
                            rows: [
                                {
                                    sales_posted_count: 5,
                                    sales_void_count: 1,
                                    posted_sales_revenue: '750000.00',
                                    sale_items_count: 12,
                                    sale_item_components_count: 2,
                                    expenses_posted_count: 2,
                                    expenses_void_count: 0,
                                    posted_expenses_amount: '200000.00',
                                    event_assignments_count: 1,
                                    event_daily_stocks_count: 6,
                                    stock_deliveries_count: 2,
                                    stock_delivery_items_count: 6,
                                    stock_history_count: 14,
                                    feedback_links_count: 1,
                                    feedbacks_count: 3,
                                },
                            ],
                        };
                    }
                    return { rows: [] };
                },
            },
            auditService: { recordAuditLog: async () => {} },
        });

        const impact = await service.getPeriodDeleteImpact(PERIOD_ID);
        assert.equal(impact.period.event_name, 'SMESCO');
        assert.equal(impact.counts.sales_posted, 5);
        assert.equal(impact.counts.feedbacks, 3);
        assert.equal(impact.financial_impact.lost_sales_revenue, 750000);
        assert.equal(impact.financial_impact.lost_expenses_amount, 200000);
        assert.equal(impact.financial_impact.net_cashflow_delta, -550000);
        assert.ok(impact.warnings.length >= 4);
    });

    it('deletePeriod menjalankan cascade delete 11 tabel anak + event_periods dalam 1 transaksi dan mencatat audit log', async () => {
        const executedDeletes = [];
        const auditCalls = [];
        const mock = createMockTxPool({
            handlers: async (sql) => {
                if (/FROM public\.event_periods[\s\S]*FOR UPDATE/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: PERIOD_ID,
                                event_id: EVENT_ID,
                                starts_at: new Date('2026-10-27T17:00:00.000Z'),
                                ends_at: new Date('2026-10-28T17:00:00.000Z'),
                                location: 'Lobby Depok',
                                version: '1',
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                if (/FROM public\.events/.test(sql)) {
                    return { rows: [{ id: EVENT_ID, name: 'Bazar Test' }] };
                }
                if (/posted_sales_revenue/.test(sql)) {
                    return {
                        rows: [
                            {
                                sales_posted_count: 1,
                                sales_void_count: 0,
                                posted_sales_revenue: '50000.00',
                                sale_items_count: 2,
                                sale_item_components_count: 0,
                                expenses_posted_count: 0,
                                expenses_void_count: 0,
                                posted_expenses_amount: '0.00',
                                event_assignments_count: 1,
                                event_daily_stocks_count: 2,
                                stock_deliveries_count: 1,
                                stock_delivery_items_count: 2,
                                stock_history_count: 3,
                                feedback_links_count: 1,
                                feedbacks_count: 0,
                            },
                        ],
                    };
                }
                const delMatch = /DELETE FROM public\.(\w+)/.exec(sql);
                if (delMatch) {
                    executedDeletes.push(delMatch[1]);
                    return { rows: [], rowCount: 1 };
                }
                return { rows: [] };
            },
        });

        const service = createEventService({
            db: mock.db,
            auditService: {
                recordAuditLog: async (_client, entry) => {
                    auditCalls.push(entry);
                },
            },
        });

        await assert.rejects(
            () =>
                service.deletePeriod({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    periodId: PERIOD_ID,
                    reason: 'Salah input jadwal',
                    cascade: false,
                }),
            (err) => err.statusCode === 400
        );

        const result = await service.deletePeriod({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            periodId: PERIOD_ID,
            reason: 'Jadwal bazar dibatalkan',
            cascade: true,
        });

        assert.equal(result.deleted_period_id, PERIOD_ID);
        assert.equal(result.financial_impact.lost_sales_revenue, 50000);
        assert.deepEqual(executedDeletes, [
            'stock_history',
            'sale_item_components',
            'sale_items',
            'sales',
            'expenses',
            'stock_delivery_items',
            'stock_deliveries',
            'event_daily_stocks',
            'event_assignments',
            'feedbacks',
            'feedback_links',
            'event_periods',
        ]);
        assert.equal(auditCalls.length, 1);
        assert.equal(auditCalls[0].action, 'EVENT_PERIOD_DELETED');
        assert.equal(auditCalls[0].reason, 'Jadwal bazar dibatalkan');
    });

    it('deleteEvent menolak 409 jika memiliki transaksi keuangan, dan menghapus bersih jika tanpa transaksi keuangan', async () => {
        const blockedMock = createMockTxPool({
            handlers: async (sql) => {
                if (/FROM public\.events[\s\S]*FOR UPDATE/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: EVENT_ID,
                                name: 'SMESCO',
                                description: null,
                                image_url: null,
                                is_active: true,
                                is_published: true,
                                version: '1',
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                if (/FROM public\.event_periods[\s\S]*FOR UPDATE/.test(sql)) {
                    return { rows: [{ id: PERIOD_ID }] };
                }
                if (/sales_count/.test(sql)) {
                    return { rows: [{ sales_count: 3, expenses_count: 0 }] };
                }
                return { rows: [] };
            },
        });
        const blockedService = createEventService({
            db: blockedMock.db,
            auditService: { recordAuditLog: async () => {} },
        });

        await assert.rejects(
            () =>
                blockedService.deleteEvent({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    eventId: EVENT_ID,
                    reason: 'Coba hapus event bertransaksi',
                }),
            (err) => err.statusCode === 409 && err.errorCode === 'EVENT_HAS_FINANCIAL_RECORDS'
        );

        const executedDeletes = [];
        const auditCalls = [];
        const cleanMock = createMockTxPool({
            handlers: async (sql) => {
                if (/FROM public\.events[\s\S]*FOR UPDATE/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: EVENT_ID,
                                name: 'Bazar Salah Input',
                                description: null,
                                image_url: null,
                                is_active: true,
                                is_published: false,
                                version: '1',
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                if (/FROM public\.event_periods[\s\S]*FOR UPDATE/.test(sql)) {
                    return { rows: [{ id: PERIOD_ID }] };
                }
                if (/sales_count/.test(sql)) {
                    return { rows: [{ sales_count: 0, expenses_count: 0 }] };
                }
                const delMatch = /DELETE FROM public\.(\w+)/.exec(sql);
                if (delMatch) {
                    executedDeletes.push(delMatch[1]);
                    return { rows: [], rowCount: 1 };
                }
                return { rows: [] };
            },
        });
        const cleanService = createEventService({
            db: cleanMock.db,
            auditService: {
                recordAuditLog: async (_client, entry) => {
                    auditCalls.push(entry);
                },
            },
        });

        const deleted = await cleanService.deleteEvent({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            eventId: EVENT_ID,
            reason: 'Event batal sebelum dibuka',
        });

        assert.equal(deleted.deleted_event_id, EVENT_ID);
        assert.equal(deleted.deleted_periods_count, 1);
        assert.deepEqual(executedDeletes, [
            'stock_history',
            'stock_delivery_items',
            'stock_deliveries',
            'event_daily_stocks',
            'event_assignments',
            'feedbacks',
            'feedback_links',
            'event_periods',
            'events',
        ]);
        assert.equal(auditCalls.length, 1);
        assert.equal(auditCalls[0].action, 'EVENT_DELETED');
        assert.equal(auditCalls[0].reason, 'Event batal sebelum dibuka');
    });
});