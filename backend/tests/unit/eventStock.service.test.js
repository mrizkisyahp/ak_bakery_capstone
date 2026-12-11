const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createEventStockService, deriveDeliveryStatus } = require('../../src/services/eventStock.service');

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const SPG_ID = '00000000-0000-4000-8000-000000000002';
const SESSION_ID = '00000000-0000-4000-8000-000000000003';
const EVENT_ID = '00000000-0000-4000-8000-000000000010';
const PERIOD_ID = '00000000-0000-4000-8000-000000000020';
const PRODUCT_A = '00000000-0000-4000-8000-000000000031';
const PRODUCT_B = '00000000-0000-4000-8000-000000000032';
const DELIVERY_ID = '00000000-0000-4000-8000-000000000040';
const STOCK_A_ID = '00000000-0000-4000-8000-000000000051';
const STOCK_B_ID = '00000000-0000-4000-8000-000000000052';
const ITEM_ID = '00000000-0000-4000-8000-000000000060';

function createMockDb({
    actorRow = { id: OWNER_ID, role: 'SUPERADMIN', is_active: true, username: 'owner' },
    handlers,
    queryHandler = async () => ({ rows: [] }),
}) {
    const client = {
        query: async (sql, params) => {
            if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql)) return { rows: [] };
            if (/FROM public\.users/.test(sql) && params && params[0] === actorRow?.id) {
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

describe('eventStock.service', () => {
    it('deriveDeliveryStatus menghitung agregat status pengiriman dari item', () => {
        assert.equal(deriveDeliveryStatus([]).status, 'EMPTY');
        assert.equal(
            deriveDeliveryStatus([{ status: 'IN_TRANSIT' }, { status: 'IN_TRANSIT' }]).status,
            'IN_TRANSIT'
        );
        assert.equal(
            deriveDeliveryStatus([{ status: 'RECEIVED' }, { status: 'NEEDS_REVIEW' }]).status,
            'NEEDS_REVIEW'
        );
        assert.equal(
            deriveDeliveryStatus([{ status: 'RECEIVED' }, { status: 'IN_TRANSIT' }]).status,
            'PARTIALLY_RECEIVED'
        );
        assert.equal(
            deriveDeliveryStatus([{ status: 'RECEIVED' }, { status: 'CANCELLED' }]).status,
            'PARTIALLY_RECEIVED'
        );
        assert.equal(
            deriveDeliveryStatus([{ status: 'RECEIVED' }, { status: 'RECEIVED' }]).status,
            'RECEIVED'
        );
        assert.equal(
            deriveDeliveryStatus([{ status: 'CANCELLED' }, { status: 'CANCELLED' }]).status,
            'CANCELLED'
        );
    });

    it('createDelivery mengunci products & event_daily_stocks terurut ascending dan menolak can_sell_individually = false', async () => {
        const lockOrder = [];
        let capturedProductOrder;

        const mockDb = createMockDb({
            handlers: async (sql, params) => {
                if (/SELECT id, event_id[\s\S]*FROM public\.event_periods/.test(sql) && !/FOR SHARE/.test(sql)) {
                    return { rows: [{ id: PERIOD_ID, event_id: EVENT_ID }] };
                }
                if (/FROM public\.events/.test(sql) && /FOR SHARE/.test(sql)) {
                    lockOrder.push('events');
                    return { rows: [{ id: EVENT_ID, name: 'Event', is_active: true }] };
                }
                if (/FROM public\.event_periods/.test(sql) && /FOR SHARE/.test(sql)) {
                    lockOrder.push('event_periods');
                    return {
                        rows: [{
                            id: PERIOD_ID,
                            event_id: EVENT_ID,
                            starts_at: new Date('2026-06-01T00:00:00+07:00'),
                            ends_at: new Date('2026-06-05T00:00:00+07:00'),
                            location: 'Hall A',
                            period_start_wib_date: '2026-06-01',
                            period_end_wib_date: '2026-06-04',
                            is_currently_open: true,
                            has_ended: false,
                            not_started_yet: false,
                            today_wib_date: '2026-06-02',
                        }],
                    };
                }
                if (/FROM public\.products/.test(sql) && /FOR SHARE/.test(sql)) {
                    lockOrder.push('products');
                    capturedProductOrder = params[0];
                    return {
                        rows: [
                            { id: PRODUCT_A, name: 'Roti A', is_active: true, can_sell_individually: true },
                            { id: PRODUCT_B, name: 'Komponen B', is_active: true, can_sell_individually: false },
                        ],
                    };
                }
                return { rows: [] };
            },
        });

        const service = createEventStockService({
            db: mockDb,
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: {
                executeIdempotent: async ({ execute }) => {
                    const client = await mockDb.pool.connect();
                    return { replayed: false, ...(await execute(client)) };
                },
            },
            eventAssignmentService: { verifyActiveEventAssignmentInTx: async () => ({}) },
        });

        await assert.rejects(
            () =>
                service.createDelivery({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    idempotencyKey: 'disp-1',
                    data: {
                        period_id: PERIOD_ID,
                        target_date: '2026-06-02',
                        items: [
                            { product_id: PRODUCT_B, quantity: 5 },
                            { product_id: PRODUCT_A, quantity: 10 },
                        ],
                    },
                }),
            (err) => err.statusCode === 400
        );

        assert.deepEqual(lockOrder, ['events', 'event_periods', 'products']);
        assert.deepEqual(capturedProductOrder, [PRODUCT_A, PRODUCT_B]);
    });

    it('confirmDeliveryItem menolak konfirmasi historis oleh SPG (403), mewajibkan reason untuk SUPERADMIN (400), & menjaga received_at NULL jika omitted', async () => {
        const spgActor = { id: SPG_ID, role: 'SPG', is_active: true, username: 'spg1' };
        const makePeriodRow = ({ hasEnded, stockDate, todayWib }) => ({
            id: PERIOD_ID,
            event_id: EVENT_ID,
            starts_at: new Date('2026-06-01T00:00:00+07:00'),
            ends_at: new Date('2026-06-05T00:00:00+07:00'),
            location: 'Hall A',
            period_start_wib_date: '2026-06-01',
            period_end_wib_date: '2026-06-04',
            is_currently_open: !hasEnded,
            has_ended: hasEnded,
            not_started_yet: false,
            today_wib_date: todayWib,
            _stockDate: stockDate,
        });

        const buildHandlers = ({
            actor,
            hasEnded,
            stockDate,
            todayWib,
            mutateDailyStockId,
            onRedundantShareLock,
        }) => {
            const pRow = makePeriodRow({ hasEnded, stockDate, todayWib });
            let capturedUpdateParams;
            return {
                getCapturedUpdateParams: () => capturedUpdateParams,
                handlers: async (sql, params) => {
                    if (/FROM public\.stock_delivery_items sdi[\s\S]*JOIN public\.stock_deliveries/.test(sql)) {
                        return {
                            rows: [{
                                id: ITEM_ID,
                                delivery_id: DELIVERY_ID,
                                daily_stock_id: STOCK_A_ID,
                                period_id: PERIOD_ID,
                                event_id: EVENT_ID,
                            }],
                        };
                    }
                    if (/FROM public\.events/.test(sql) && /FOR SHARE/.test(sql)) {
                        onRedundantShareLock?.('events');
                        return { rows: [{ id: EVENT_ID, name: 'Event', is_active: true }] };
                    }
                    if (/period_start_wib_date[\s\S]*FROM public\.event_periods/.test(sql)) {
                        if (/FOR SHARE/.test(sql)) {
                            onRedundantShareLock?.('event_periods');
                        }
                        return { rows: [pRow] };
                    }
                    if (/FROM public\.event_daily_stocks/.test(sql) && /FOR UPDATE/.test(sql)) {
                        return {
                            rows: [{
                                id: STOCK_A_ID,
                                period_id: PERIOD_ID,
                                stock_date: stockDate,
                                product_id: PRODUCT_A,
                                initial_stock: 20,
                                real_time_stock: 0,
                                version: 1,
                            }],
                        };
                    }
                    if (/FROM public\.stock_deliveries/.test(sql) && /FOR SHARE/.test(sql)) {
                        return { rows: [{ id: DELIVERY_ID }] };
                    }
                    if (/FROM public\.stock_delivery_items/.test(sql) && /FOR UPDATE/.test(sql)) {
                        return {
                            rows: [{
                                id: ITEM_ID,
                                delivery_id: DELIVERY_ID,
                                daily_stock_id: mutateDailyStockId || STOCK_A_ID,
                                quantity: 20,
                                status: 'IN_TRANSIT',
                                version: 1,
                            }],
                        };
                    }
                    if (/UPDATE public\.stock_delivery_items/.test(sql)) {
                        capturedUpdateParams = params;
                        return {
                            rows: [{
                                id: ITEM_ID,
                                delivery_id: DELIVERY_ID,
                                daily_stock_id: STOCK_A_ID,
                                quantity: 20,
                                status: 'RECEIVED',
                                received_on: stockDate,
                                received_at: params[2],
                                confirmed_by: actor.id,
                                confirmed_at: new Date('2026-06-10T10:00:00Z'),
                                confirmation_reason: params[4],
                                version: 2,
                            }],
                        };
                    }
                    if (/FROM public\.stock_delivery_items sdi[\s\S]*WHERE sdi\.id = \$1/.test(sql)) {
                        return {
                            rows: [{
                                id: ITEM_ID,
                                delivery_id: DELIVERY_ID,
                                daily_stock_id: STOCK_A_ID,
                                period_id: PERIOD_ID,
                                stock_date: stockDate,
                                product_id: PRODUCT_A,
                                product_name: 'Roti A',
                                daily_stock_initial_stock: 20,
                                daily_stock_real_time_stock: 20,
                                daily_stock_version: 2,
                                quantity: 20,
                                status: 'RECEIVED',
                                received_on: stockDate,
                                received_at: null,
                                confirmed_by: actor.id,
                                confirmed_by_username: actor.username,
                                confirmed_at: new Date('2026-06-10T10:00:00Z'),
                                confirmation_reason: 'Terlambat input',
                                version: 2,
                                created_at: new Date(),
                                updated_at: new Date(),
                            }],
                        };
                    }
                    return { rows: [] };
                },
            };
        };

        // 1. SPG ditolak 403 untuk historical confirmation (stock_date < today) dan tidak mengambil FOR SHARE ganda
        const redundantLocks = [];
        const spgHist = buildHandlers({
            actor: spgActor,
            hasEnded: false,
            stockDate: '2026-06-02',
            todayWib: '2026-06-03',
            onRedundantShareLock: (tbl) => redundantLocks.push(tbl),
        });
        const spgService = createEventStockService({
            db: createMockDb({ actorRow: spgActor, handlers: spgHist.handlers }),
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: { executeIdempotent: async () => ({}) },
            eventAssignmentService: { verifyActiveEventAssignmentInTx: async () => ({ id: 'assign-1' }) },
        });
        await assert.rejects(
            () =>
                spgService.confirmDeliveryItem({
                    actorId: SPG_ID,
                    actorSessionId: SESSION_ID,
                    itemId: ITEM_ID,
                    data: { version: 1, confirmation_reason: 'Lupa' },
                }),
            (err) => err.statusCode === 403
        );
        assert.deepEqual(redundantLocks, []);

        // 2. SUPERADMIN tanpa confirmation_reason atau whitespace-only ditolak 400
        const ownerActor = { id: OWNER_ID, role: 'SUPERADMIN', is_active: true, username: 'owner' };
        const ownerNoReason = buildHandlers({
            actor: ownerActor,
            hasEnded: true,
            stockDate: '2026-06-02',
            todayWib: '2026-06-10',
        });
        const ownerServiceNoReason = createEventStockService({
            db: createMockDb({ actorRow: ownerActor, handlers: ownerNoReason.handlers }),
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: { executeIdempotent: async () => ({}) },
            eventAssignmentService: { verifyActiveEventAssignmentInTx: async () => ({}) },
        });
        await assert.rejects(
            () =>
                ownerServiceNoReason.confirmDeliveryItem({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    itemId: ITEM_ID,
                    data: { version: 1 },
                }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () =>
                ownerServiceNoReason.confirmDeliveryItem({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    itemId: ITEM_ID,
                    data: { version: 1, confirmation_reason: '   ' },
                }),
            (err) => err.statusCode === 400
        );

        // 3. SUPERADMIN historical tanpa received_at menyimpan received_at = NULL (tidak mengarang waktu)
        const ownerOk = buildHandlers({
            actor: ownerActor,
            hasEnded: true,
            stockDate: '2026-06-02',
            todayWib: '2026-06-10',
        });
        const ownerServiceOk = createEventStockService({
            db: createMockDb({ actorRow: ownerActor, handlers: ownerOk.handlers }),
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: { executeIdempotent: async () => ({}) },
            eventAssignmentService: { verifyActiveEventAssignmentInTx: async () => ({}) },
        });
        const confirmed = await ownerServiceOk.confirmDeliveryItem({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            itemId: ITEM_ID,
            data: { version: 1, confirmation_reason: 'Terlambat input' },
        });
        assert.equal(confirmed.received_on, '2026-06-02');
        assert.equal(confirmed.received_at, null);
        assert.equal(ownerOk.getCapturedUpdateParams()[2], null);

        // 4. TOCTOU daily_stock_id mismatch -> 409
        const toctou = buildHandlers({
            actor: ownerActor,
            hasEnded: false,
            stockDate: '2026-06-02',
            todayWib: '2026-06-02',
            mutateDailyStockId: STOCK_B_ID,
        });
        const toctouService = createEventStockService({
            db: createMockDb({ actorRow: ownerActor, handlers: toctou.handlers }),
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: { executeIdempotent: async () => ({}) },
            eventAssignmentService: { verifyActiveEventAssignmentInTx: async () => ({}) },
        });
        await assert.rejects(
            () =>
                toctouService.confirmDeliveryItem({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    itemId: ITEM_ID,
                    data: { version: 1 },
                }),
            (err) => err.statusCode === 409
        );
    });

    it('rescheduleDeliveryItem mengunci event_periods FOR SHARE dan event_daily_stocks terurut ascending serta menulis 1 operation_key untuk origin + destination', async () => {
        const lockOrder = [];
        let capturedHistoryParams;

        const mockDb = createMockDb({
            handlers: async (sql, params) => {
                if (/old_stock_date[\s\S]*FROM public\.stock_delivery_items sdi/.test(sql)) {
                    return {
                        rows: [{
                            id: ITEM_ID,
                            delivery_id: DELIVERY_ID,
                            daily_stock_id: STOCK_A_ID,
                            period_id: PERIOD_ID,
                            product_id: PRODUCT_A,
                            old_stock_date: '2026-06-02',
                            event_id: EVENT_ID,
                        }],
                    };
                }
                if (/FROM public\.events/.test(sql) && /FOR SHARE/.test(sql)) {
                    lockOrder.push('events');
                    return { rows: [{ id: EVENT_ID, name: 'Event', is_active: true }] };
                }
                if (/FROM public\.event_periods/.test(sql) && /FOR SHARE/.test(sql)) {
                    lockOrder.push('event_periods');
                    return {
                        rows: [{
                            id: PERIOD_ID,
                            event_id: EVENT_ID,
                            period_start_wib_date: '2026-06-01',
                            period_end_wib_date: '2026-06-04',
                        }],
                    };
                }
                if (/FROM public\.event_daily_stocks/.test(sql) && /FOR UPDATE/.test(sql)) {
                    lockOrder.push('event_daily_stocks');
                    assert.deepEqual(params[2], ['2026-06-02', '2026-06-03']);
                    return {
                        rows: [
                            {
                                id: STOCK_A_ID,
                                period_id: PERIOD_ID,
                                stock_date: '2026-06-02',
                                product_id: PRODUCT_A,
                                initial_stock: 15,
                                real_time_stock: 0,
                                version: 1,
                            },
                            {
                                id: STOCK_B_ID,
                                period_id: PERIOD_ID,
                                stock_date: '2026-06-03',
                                product_id: PRODUCT_A,
                                initial_stock: 5,
                                real_time_stock: 0,
                                version: 1,
                            },
                        ],
                    };
                }
                if (/FROM public\.stock_deliveries/.test(sql) && /FOR SHARE/.test(sql)) {
                    lockOrder.push('stock_deliveries');
                    return { rows: [{ id: DELIVERY_ID }] };
                }
                if (/FROM public\.stock_delivery_items/.test(sql) && /FOR UPDATE/.test(sql)) {
                    lockOrder.push('stock_delivery_items');
                    return {
                        rows: [{
                            id: ITEM_ID,
                            delivery_id: DELIVERY_ID,
                            daily_stock_id: STOCK_A_ID,
                            quantity: 10,
                            status: 'IN_TRANSIT',
                            version: 1,
                        }],
                    };
                }
                if (/FROM public\.stock_delivery_items[\s\S]*AND id <> \$3/.test(sql)) {
                    return { rows: [] };
                }
                if (/UPDATE public\.stock_delivery_items/.test(sql)) {
                    return {
                        rows: [{
                            id: ITEM_ID,
                            delivery_id: DELIVERY_ID,
                            daily_stock_id: STOCK_B_ID,
                            quantity: 10,
                            status: 'IN_TRANSIT',
                            version: 2,
                        }],
                    };
                }
                if (/INSERT INTO public\.stock_history/.test(sql)) {
                    capturedHistoryParams = params;
                    return { rows: [] };
                }
                if (/FROM public\.stock_delivery_items sdi[\s\S]*WHERE sdi\.id = \$1/.test(sql)) {
                    return {
                        rows: [{
                            id: ITEM_ID,
                            delivery_id: DELIVERY_ID,
                            daily_stock_id: STOCK_B_ID,
                            period_id: PERIOD_ID,
                            stock_date: '2026-06-03',
                            product_id: PRODUCT_A,
                            product_name: 'Roti A',
                            daily_stock_initial_stock: 15,
                            daily_stock_real_time_stock: 0,
                            daily_stock_version: 2,
                            quantity: 10,
                            status: 'IN_TRANSIT',
                            version: 2,
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                if (/FROM public\.event_daily_stocks ds[\s\S]*WHERE ds\.id = \$1/.test(sql)) {
                    const id = params[0];
                    return {
                        rows: [{
                            id,
                            period_id: PERIOD_ID,
                            event_id: EVENT_ID,
                            event_name: 'Event',
                            period_location: 'Hall A',
                            stock_date: id === STOCK_A_ID ? '2026-06-02' : '2026-06-03',
                            product_id: PRODUCT_A,
                            product_name: 'Roti A',
                            initial_stock: id === STOCK_A_ID ? 5 : 15,
                            real_time_stock: 0,
                            version: 2,
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                return { rows: [] };
            },
        });

        const service = createEventStockService({
            db: mockDb,
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: { executeIdempotent: async () => ({}) },
            eventAssignmentService: { verifyActiveEventAssignmentInTx: async () => ({}) },
        });

        const res = await service.rescheduleDeliveryItem({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            itemId: ITEM_ID,
            data: { version: 1, target_date: '2026-06-03', reason: 'Geser hari ke-3' },
        });

        assert.deepEqual(lockOrder, [
            'events',
            'event_periods',
            'event_daily_stocks',
            'stock_deliveries',
            'stock_delivery_items',
        ]);
        assert.equal(res.origin_daily_stock.initial_stock, 5);
        assert.equal(res.destination_daily_stock.initial_stock, 15);
        assert.equal(capturedHistoryParams[7], `DELIVERY_RESCHEDULE:${ITEM_ID}:v2`);
    });

    it('listDailyStocks & listDeliveries memakai resolveWhitelistedSort object-arg & filter sent_at WIB sargable', async () => {
        const queries = [];
        const mockDb = createMockDb({
            handlers: async () => ({ rows: [] }),
            queryHandler: async (sql, params) => {
                queries.push({ sql, params });
                if (/count\(\)::int AS total/.test(sql)) {
                    return { rows: [{ total: 0 }] };
                }
                return { rows: [] };
            },
        });

        const service = createEventStockService({
            db: mockDb,
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: { executeIdempotent: async () => ({}) },
            eventAssignmentService: { verifyActiveEventAssignmentInTx: async () => ({}) },
        });

        const stocksRes = await service.listDailyStocks({
            page: 1,
            limit: 10,
            sortBy: 'product_name',
            sortOrder: 'ASC',
        });
        assert.deepEqual(stocksRes.daily_stocks, []);
        assert.match(queries[1].sql, /ORDER BY pr\.name ASC, ds\.id ASC/);

        const delivRes = await service.listDeliveries({
            page: 1,
            limit: 10,
            fromDate: '2026-06-01',
            toDate: '2026-06-02',
            sortBy: 'sent_at',
            sortOrder: 'ASC',
        });
        assert.deepEqual(delivRes.deliveries, []);
        assert.match(queries[3].sql, /sd\.sent_at >= \$1::timestamptz/);
        assert.match(queries[3].sql, /sd\.sent_at < \$2::timestamptz/);
        assert.match(queries[3].sql, /ORDER BY sd\.sent_at ASC, sd\.id ASC/);
        assert.equal(queries[3].params[0], '2026-05-31T17:00:00.000Z');
        assert.equal(queries[3].params[1], '2026-06-02T17:00:00.000Z');
    });

    it('listStockHistory mendukung scoping enforcedPeriodId: 200 periode cocok, 403 lintas periode, 400 invalid UUID, 404 tidak ditemukan', async () => {
        const OTHER_PERIOD_ID = '00000000-0000-4000-8000-000000000099';
        let mockDailyStockRow = {
            id: STOCK_A_ID,
            period_id: PERIOD_ID,
            event_id: EVENT_ID,
            event_name: 'Expo A',
            period_location: 'Booth A',
            stock_date: '2026-06-02',
            product_id: PRODUCT_A,
            product_name: 'Roti A',
            retail_price: '12000.00',
            category_name: 'Roti Manis',
            primary_image_url: 'https://example.com/roti-a.webp',
            initial_stock: 10,
            real_time_stock: 10,
            version: 1,
            created_at: new Date(),
            updated_at: new Date(),
        };

        const mockDb = createMockDb({
            handlers: async () => ({ rows: [] }),
            queryHandler: async (sql) => {
                if (/FROM public\.event_daily_stocks ds[\s\S]*WHERE ds\.id = \$1/.test(sql)) {
                    return { rows: mockDailyStockRow ? [mockDailyStockRow] : [] };
                }
                if (/count\(\)::int AS total/.test(sql)) {
                    return { rows: [{ total: 1 }] };
                }
                if (/FROM public\.stock_history h/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: ITEM_ID,
                                daily_stock_id: STOCK_A_ID,
                                delivery_item_id: null,
                                sale_id: STOCK_A_ID,
                                action: 'DELIVERY_RECEIVE',
                                initial_before: 0,
                                initial_after: 10,
                                available_before: 0,
                                available_after: 10,
                                actor_id: SPG_ID,
                                actor_username: 'spg1',
                                actor_role: 'SPG',
                                reason: null,
                                occurred_at: new Date('2026-06-02T03:00:00Z'),
                                operation_key: 'OP-1',
                                created_at: new Date('2026-06-02T03:00:00Z'),
                            },
                            {
                                id: ITEM_ID,
                                daily_stock_id: STOCK_A_ID,
                                delivery_item_id: null,
                                sale_id: PERIOD_ID,
                                action: 'STOCK_CORRECTION',
                                initial_before: 10,
                                initial_after: 12,
                                available_before: 10,
                                available_after: 12,
                                actor_id: OWNER_ID,
                                actor_username: 'owner_ak',
                                actor_role: 'SUPERADMIN',
                                reason: 'Catatan internal owner',
                                occurred_at: new Date('2026-06-02T04:00:00Z'),
                                operation_key: 'OP-OWNER',
                                created_at: new Date('2026-06-02T04:00:00Z'),
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
        });

        const service = createEventStockService({
            db: mockDb,
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: { executeIdempotent: async () => ({}) },
            eventAssignmentService: { verifyActiveEventAssignmentInTx: async () => ({}) },
        });

        await assert.rejects(
            () => service.listStockHistory({ dailyStockId: STOCK_A_ID, enforcedPeriodId: 'bad-uuid' }),
            (err) => err.statusCode === 400
        );

        await assert.rejects(
            () =>
                service.listStockHistory({
                    dailyStockId: STOCK_A_ID,
                    enforcedPeriodId: OTHER_PERIOD_ID,
                }),
            (err) => err.statusCode === 403
        );

        const okRes = await service.listStockHistory({
            dailyStockId: STOCK_A_ID,
            enforcedPeriodId: PERIOD_ID.toUpperCase(),
            actorRole: 'SPG',
            actorId: SPG_ID,
        });
        assert.equal(okRes.daily_stock.id, STOCK_A_ID);
        assert.equal(okRes.daily_stock.retail_price, '12000.00');
        assert.equal(okRes.daily_stock.category_name, 'Roti Manis');
        assert.equal(okRes.history.length, 2);
        assert.equal(okRes.history[0].action, 'DELIVERY_RECEIVE');
        assert.equal('operation_key' in okRes.history[0], false);
        assert.equal(okRes.history[0].actor_username, 'spg1');
        assert.equal(okRes.history[0].sale_id, STOCK_A_ID);
        assert.equal('operation_key' in okRes.history[1], false);
        assert.equal(okRes.history[1].actor_id, null);
        assert.equal(okRes.history[1].actor_username, null);
        assert.equal(okRes.history[1].reason, null);
        assert.equal(okRes.history[1].sale_id, null);

        mockDailyStockRow = null;
        await assert.rejects(
            () =>
                service.listStockHistory({
                    dailyStockId: STOCK_A_ID,
                    enforcedPeriodId: PERIOD_ID,
                }),
            (err) => err.statusCode === 404
        );
    });

    it('listDeliveries dengan includeItems=false pada delivery 0-item mengembalikan status EMPTY tanpa TypeError', async () => {
        const mockDb = createMockDb({
            queryHandler: async (sql) => {
                if (/SELECT count\(\)::int AS total/i.test(sql)) {
                    return { rows: [{ total: 1 }] };
                }
                if (/FROM public\.stock_deliveries sd/i.test(sql)) {
                    return {
                        rows: [
                            {
                                id: DELIVERY_ID,
                                period_id: PERIOD_ID,
                                event_id: EVENT_ID,
                                event_name: 'Bazaar Smesco',
                                period_location: 'Jakarta',
                                sent_by: OWNER_ID,
                                sent_by_username: 'owner_ak',
                                sent_at: new Date('2026-06-02T02:00:00Z'),
                                dispatch_note: null,
                                version: 1,
                                created_at: new Date('2026-06-02T02:00:00Z'),
                            },
                        ],
                    };
                }
                if (/FROM public\.stock_delivery_items sdi/i.test(sql)) {
                    return { rows: [] };
                }
                return { rows: [] };
            },
        });

        const service = createEventStockService({
            db: mockDb,
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: { executeIdempotent: async () => ({}) },
            eventAssignmentService: { verifyActiveEventAssignmentInTx: async () => ({}) },
        });

        const res = await service.listDeliveries({
            periodId: PERIOD_ID,
            includeItems: false,
        });
        assert.equal(res.deliveries.length, 1);
        assert.equal(res.deliveries[0].status, 'EMPTY');
        assert.deepEqual(res.deliveries[0].item_counts, {
            total: 0,
            in_transit: 0,
            needs_review: 0,
            received: 0,
            cancelled: 0,
        });
        assert.equal('items' in res.deliveries[0], false);
    });
});
