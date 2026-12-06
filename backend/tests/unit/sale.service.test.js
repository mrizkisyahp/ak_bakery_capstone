const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    createSaleService,
    formatSignedCentsToMoney,
    ENTRY_MODES,
} = require('../../src/services/sale.service');
const AppError = require('../../src/utils/appError');

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const SPG_ID = '00000000-0000-4000-8000-000000000002';
const SESSION_ID = '00000000-0000-4000-8000-000000000003';
const EVENT_ID = '00000000-0000-4000-8000-000000000010';
const PERIOD_ID = '00000000-0000-4000-8000-000000000020';
const ASSIGNMENT_ID = '00000000-0000-4000-8000-000000000025';
const CHANNEL_ID = '00000000-0000-4000-8000-000000000029';
const PRODUCT_A = '00000000-0000-4000-8000-000000000031';
const PRODUCT_B = '00000000-0000-4000-8000-000000000032';
const STOCK_A_ID = '00000000-0000-4000-8000-000000000041';
const STOCK_B_ID = '00000000-0000-4000-8000-000000000042';
const SALE_ID = '00000000-0000-4000-8000-000000000050';
const SALE_ITEM_A_ID = '00000000-0000-4000-8000-000000000051';
const SALE_ITEM_B_ID = '00000000-0000-4000-8000-000000000052';
const PH_A_ID = '00000000-0000-4000-8000-000000000061';
const PH_B_ID = '00000000-0000-4000-8000-000000000062';

function createMockDb({
    actorRow = { id: SPG_ID, role: 'SPG', is_active: true, username: 'spg1' },
    handlers = async () => ({ rows: [] }),
    queryHandler = async () => ({ rows: [] }),
} = {}) {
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

describe('sale.service', () => {
    it('formatSignedCentsToMoney memformat nilai positif, nol, dan negatif secara akurat', () => {
        assert.equal(formatSignedCentsToMoney(0n), '0.00');
        assert.equal(formatSignedCentsToMoney(150500n), '1505.00');
        assert.equal(formatSignedCentsToMoney(-2550n), '-25.50');
        assert.throws(() => formatSignedCentsToMoney(100), (err) => err instanceof AppError && err.statusCode === 400);
    });

    it('createPosSale (SPG) mengunci sesuai hierarki asiklik, meneruskan mikrodetik EXACT, mengeksklusi PII di audit, dan menyembunyikan HPP/margin', async () => {
        const lockOrder = [];
        let capturedProductOrder;
        let capturedOccurredAt;
        let capturedAudit;
        let capturedStockUpdates = [];

        const mockDb = createMockDb({
            actorRow: { id: SPG_ID, role: 'SPG', is_active: true, username: 'spg1' },
            queryHandler: async (sql) => {
                if (/FROM public\.users u\s+JOIN public\.user_sessions s/.test(sql)) {
                    return {
                        rows: [{
                            id: SPG_ID,
                            role: 'SPG',
                            is_active: true,
                            username: 'spg1',
                            revoked_at: null,
                            is_unexpired: true,
                        }],
                    };
                }
                return { rows: [] };
            },
            handlers: async (sql, params) => {
                if (/server_now_iso[\s\S]*FROM public\.event_periods p/.test(sql)) {
                    lockOrder.push('time_check');
                    return {
                        rows: [{
                            server_now_iso: '2026-12-06T07:30:00.123456Z',
                            today_wib_date: '2026-12-06',
                            period_still_open: true,
                            assignment_still_active: true,
                        }],
                    };
                }
                if (/FROM public\.sales_channels/.test(sql) && /FOR SHARE/.test(sql)) {
                    lockOrder.push('sales_channels');
                    return {
                        rows: [{
                            id: CHANNEL_ID,
                            name: 'Event Booth',
                            channel_kind: 'EVENT',
                            is_active: true,
                        }],
                    };
                }
                if (/FROM public\.products/.test(sql) && /FOR SHARE/.test(sql)) {
                    lockOrder.push('products');
                    capturedProductOrder = params[0];
                    return {
                        rows: [
                            { id: PRODUCT_A, name: 'Roti A', is_active: true, can_sell_individually: true },
                            { id: PRODUCT_B, name: 'Roti B', is_active: true, can_sell_individually: true },
                        ],
                    };
                }
                if (/FROM public\.event_daily_stocks/.test(sql) && /FOR UPDATE/.test(sql)) {
                    lockOrder.push('event_daily_stocks');
                    return {
                        rows: [
                            { id: STOCK_A_ID, period_id: PERIOD_ID, stock_date: '2026-12-06', product_id: PRODUCT_A, initial_stock: 10, real_time_stock: 5, version: 1 },
                            { id: STOCK_B_ID, period_id: PERIOD_ID, stock_date: '2026-12-06', product_id: PRODUCT_B, initial_stock: 8, real_time_stock: 4, version: 1 },
                        ],
                    };
                }
                if (/INSERT INTO public\.sales/.test(sql)) {
                    return {
                        rows: [{
                            id: SALE_ID,
                            entry_mode: ENTRY_MODES.POS,
                            channel_id: CHANNEL_ID,
                            period_id: PERIOD_ID,
                            transaction_date: '2026-12-06',
                            transaction_at: '2026-12-06T07:30:00.123456Z',
                            timing_basis: 'EXACT',
                            payment_method: 'QRIS',
                            total_amount: '35000.00',
                            status: 'POSTED',
                            version: 1,
                            created_by: SPG_ID,
                            created_at: new Date('2026-12-06T07:30:00.123Z'),
                        }],
                    };
                }
                if (/INSERT INTO public\.sale_items/.test(sql)) {
                    return { rows: [{ id: params[1] === PRODUCT_A ? SALE_ITEM_A_ID : SALE_ITEM_B_ID }] };
                }
                if (/UPDATE public\.event_daily_stocks/.test(sql)) {
                    capturedStockUpdates.push({ availableAfter: params[0], stockId: params[1] });
                    return { rows: [] };
                }
                if (/FROM public\.sales s/.test(sql)) {
                    return {
                        rows: [{
                            id: SALE_ID,
                            entry_mode: 'POS',
                            channel_id: CHANNEL_ID,
                            channel_name: 'Event Booth',
                            channel_kind: 'EVENT',
                            period_id: PERIOD_ID,
                            event_id: EVENT_ID,
                            event_name: 'Expo',
                            period_location: 'Hall A',
                            transaction_date: '2026-12-06',
                            transaction_at: new Date('2026-12-06T07:30:00.123Z'),
                            timing_basis: 'EXACT',
                            payment_method: 'QRIS',
                            customer_name: 'Siti',
                            customer_whatsapp: '+628123456789',
                            total_amount: '35000.00',
                            status: 'POSTED',
                            version: 1,
                            created_by: SPG_ID,
                            created_by_username: 'spg1',
                            created_at: new Date('2026-12-06T07:30:00.123Z'),
                            updated_at: new Date('2026-12-06T07:30:00.123Z'),
                            today_wib_date: '2026-12-06',
                        }],
                    };
                }
                if (/FROM public\.sale_items si/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: SALE_ITEM_A_ID,
                                sale_id: SALE_ID,
                                product_id: PRODUCT_A,
                                product_name: 'Roti A',
                                quantity: 2,
                                unit_price: '10000.00',
                                unit_hpp: '6000.00',
                                subtotal: '20000.00',
                                hpp_total: '12000.00',
                                product_price_history_id: PH_A_ID,
                                hpp_basis: 'HISTORY_EXACT',
                            },
                            {
                                id: SALE_ITEM_B_ID,
                                sale_id: SALE_ID,
                                product_id: PRODUCT_B,
                                product_name: 'Roti B',
                                quantity: 1,
                                unit_price: '15000.00',
                                unit_hpp: '9000.00',
                                subtotal: '15000.00',
                                hpp_total: '9000.00',
                                product_price_history_id: PH_B_ID,
                                hpp_basis: 'HISTORY_EXACT',
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
        });

        const service = createSaleService({
            db: mockDb,
            auditService: {
                recordAuditLog: async (client, payload) => {
                    capturedAudit = payload;
                },
            },
            idempotencyService: {
                executeIdempotent: async ({ authorize, execute }) => {
                    await authorize();
                    const client = await mockDb.pool.connect();
                    await authorize(client);
                    return { replayed: false, ...(await execute(client)) };
                },
            },
            eventAssignmentService: {
                getActiveAssignmentForSpg: async () => ({ id: ASSIGNMENT_ID, period_id: PERIOD_ID }),
                verifyActiveEventAssignmentInTx: async () => {
                    lockOrder.push('event_assignment_tx');
                    return { id: ASSIGNMENT_ID, period_id: PERIOD_ID };
                },
            },
            priceHistoryService: {
                resolveProductsPriceBatch: async (client, { occurredAt }) => {
                    capturedOccurredAt = occurredAt;
                    return new Map([
                        [PRODUCT_A, { price_history_id: PH_A_ID, product_id: PRODUCT_A, retail_price: '10000.00', hpp: '6000.00', hpp_basis: 'HISTORY_EXACT' }],
                        [PRODUCT_B, { price_history_id: PH_B_ID, product_id: PRODUCT_B, retail_price: '15000.00', hpp: '9000.00', hpp_basis: 'HISTORY_EXACT' }],
                    ]);
                },
            },
        });

        const res = await service.createPosSale({
            actorId: SPG_ID,
            actorSessionId: SESSION_ID,
            idempotencyKey: 'pos-spg-1',
            data: {
                payment_method: 'QRIS',
                customer_name: 'Siti',
                customer_whatsapp: '+628123456789',
                items: [
                    { product_id: PRODUCT_B, quantity: 1 },
                    { product_id: PRODUCT_A, quantity: 2 },
                ],
            },
        });

        assert.equal(res.statusCode, 201);
        assert.deepEqual(lockOrder, [
            'event_assignment_tx',
            'time_check',
            'sales_channels',
            'products',
            'event_daily_stocks',
        ]);
        assert.deepEqual(capturedProductOrder, [PRODUCT_A, PRODUCT_B]);
        assert.equal(capturedOccurredAt, '2026-12-06T07:30:00.123456Z');
        assert.deepEqual(capturedStockUpdates, [
            { availableAfter: 3, stockId: STOCK_A_ID },
            { availableAfter: 3, stockId: STOCK_B_ID },
        ]);

        // Audit logs MUST exclude PII & keep microsecond transaction_at precision
        assert.equal(capturedAudit.action, 'SALE_POS_CREATE');
        assert.equal(capturedAudit.afterData.transaction_at, '2026-12-06T07:30:00.123456Z');
        assert.equal(capturedAudit.afterData.customer_name, undefined);
        assert.equal(capturedAudit.afterData.customer_whatsapp, undefined);
        assert.equal(capturedAudit.afterData.has_customer_name, true);
        assert.equal(capturedAudit.afterData.has_customer_whatsapp, true);

        // SPG DTO MUST exclude HPP / margin / history keys
        const sale = res.data.sale;
        assert.equal(sale.total_amount, '35000.00');
        assert.equal('total_hpp' in sale, false);
        assert.equal('gross_margin' in sale, false);
        for (const item of sale.items) {
            assert.equal('unit_hpp' in item, false);
            assert.equal('hpp_total' in item, false);
            assert.equal('product_price_history_id' in item, false);
            assert.equal('hpp_basis' in item, false);
        }
    });

    it('createPosSale (SUPERADMIN) menyertakan HPP & margin dan mewajibkan period_id serta periode aktif', async () => {
        const makeService = ({ endsBeforeNow = false, spgConflict = false } = {}) => {
            const mockDb = createMockDb({
                actorRow: { id: OWNER_ID, role: 'SUPERADMIN', is_active: true, username: 'owner' },
                queryHandler: async (sql) => {
                    if (/FROM public\.users u\s+JOIN public\.user_sessions s/.test(sql)) {
                        return {
                            rows: [{
                                id: OWNER_ID,
                                role: 'SUPERADMIN',
                                is_active: true,
                                username: 'owner',
                                revoked_at: null,
                                is_unexpired: true,
                            }],
                        };
                    }
                    return { rows: [] };
                },
                handlers: async (sql) => {
                    if (/SELECT id, event_id\s+FROM public\.event_periods/.test(sql)) {
                        return { rows: [{ id: PERIOD_ID, event_id: EVENT_ID }] };
                    }
                    if (/FROM public\.events/.test(sql)) {
                        return { rows: [{ id: EVENT_ID, name: 'Expo', is_active: true }] };
                    }
                    if (/FROM public\.event_periods[\s\S]*FOR SHARE/.test(sql)) {
                        return {
                            rows: [{
                                id: PERIOD_ID,
                                event_id: EVENT_ID,
                                server_now_iso: '2026-12-06T07:30:00.000001Z',
                                today_wib_date: '2026-12-06',
                                period_still_open: !endsBeforeNow,
                                not_started_yet: false,
                                has_ended: endsBeforeNow,
                            }],
                        };
                    }
                    if (/FROM public\.sales_channels/.test(sql)) {
                        return { rows: [{ id: CHANNEL_ID, name: 'Event Booth', channel_kind: 'EVENT', is_active: true }] };
                    }
                    if (/FROM public\.products/.test(sql)) {
                        return { rows: [{ id: PRODUCT_A, name: 'Roti A', is_active: true, can_sell_individually: true }] };
                    }
                    if (/FROM public\.event_daily_stocks/.test(sql)) {
                        return {
                            rows: [{ id: STOCK_A_ID, period_id: PERIOD_ID, stock_date: '2026-12-06', product_id: PRODUCT_A, initial_stock: 5, real_time_stock: spgConflict ? 1 : 5, version: 1 }],
                        };
                    }
                    if (/INSERT INTO public\.sales/.test(sql)) {
                        return {
                            rows: [{
                                id: SALE_ID,
                                entry_mode: 'POS',
                                channel_id: CHANNEL_ID,
                                period_id: PERIOD_ID,
                                transaction_date: '2026-12-06',
                                transaction_at: '2026-12-06T07:30:00.000001Z',
                                timing_basis: 'EXACT',
                                payment_method: 'TUNAI',
                                total_amount: '20000.00',
                                status: 'POSTED',
                                version: 1,
                                created_by: OWNER_ID,
                            }],
                        };
                    }
                    if (/INSERT INTO public\.sale_items/.test(sql)) {
                        return { rows: [{ id: SALE_ITEM_A_ID }] };
                    }
                    if (/FROM public\.sales s/.test(sql)) {
                        return {
                            rows: [{
                                id: SALE_ID,
                                entry_mode: 'POS',
                                channel_id: CHANNEL_ID,
                                channel_name: 'Event Booth',
                                channel_kind: 'EVENT',
                                period_id: PERIOD_ID,
                                event_id: EVENT_ID,
                                event_name: 'Expo',
                                period_location: 'Hall A',
                                transaction_date: '2026-12-06',
                                transaction_at: new Date('2026-12-06T07:30:00.000Z'),
                                timing_basis: 'EXACT',
                                payment_method: 'TUNAI',
                                customer_name: null,
                                customer_whatsapp: null,
                                total_amount: '20000.00',
                                status: 'POSTED',
                                version: 1,
                                created_by: OWNER_ID,
                                created_by_username: 'owner',
                                created_at: new Date(),
                                updated_at: new Date(),
                                today_wib_date: '2026-12-06',
                            }],
                        };
                    }
                    if (/FROM public\.sale_items si/.test(sql)) {
                        return {
                            rows: [{
                                id: SALE_ITEM_A_ID,
                                sale_id: SALE_ID,
                                product_id: PRODUCT_A,
                                product_name: 'Roti A',
                                quantity: 2,
                                unit_price: '10000.00',
                                unit_hpp: '12000.00',
                                subtotal: '20000.00',
                                hpp_total: '24000.00',
                                product_price_history_id: PH_A_ID,
                                hpp_basis: 'HISTORY_EXACT',
                            }],
                        };
                    }
                    return { rows: [] };
                },
            });

            return createSaleService({
                db: mockDb,
                auditService: { recordAuditLog: async () => {} },
                idempotencyService: {
                    executeIdempotent: async ({ authorize, execute }) => {
                        await authorize();
                        const client = await mockDb.pool.connect();
                        return { replayed: false, ...(await execute(client)) };
                    },
                },
                eventAssignmentService: {
                    getActiveAssignmentForSpg: async () => null,
                    verifyActiveEventAssignmentInTx: async () => null,
                },
                priceHistoryService: {
                    resolveProductsPriceBatch: async () =>
                        new Map([[PRODUCT_A, { price_history_id: PH_A_ID, product_id: PRODUCT_A, retail_price: '10000.00', hpp: '12000.00', hpp_basis: 'HISTORY_EXACT' }]]),
                },
            });
        };

        const ownerService = makeService();
        await assert.rejects(
            () =>
                ownerService.createPosSale({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    idempotencyKey: 'o-1',
                    data: { payment_method: 'TUNAI', items: [{ product_id: PRODUCT_A, quantity: 1 }] },
                }),
            (err) => err.statusCode === 400
        );

        const endedService = makeService({ endsBeforeNow: true });
        await assert.rejects(
            () =>
                endedService.createPosSale({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    idempotencyKey: 'o-2',
                    data: { period_id: PERIOD_ID, payment_method: 'TUNAI', items: [{ product_id: PRODUCT_A, quantity: 1 }] },
                }),
            (err) => err.statusCode === 400
        );

        const lowStockService = makeService({ spgConflict: true });
        await assert.rejects(
            () =>
                lowStockService.createPosSale({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    idempotencyKey: 'o-3',
                    data: { period_id: PERIOD_ID, payment_method: 'TUNAI', items: [{ product_id: PRODUCT_A, quantity: 2 }] },
                }),
            (err) => err.statusCode === 409
        );

        const okRes = await ownerService.createPosSale({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            idempotencyKey: 'o-4',
            data: { period_id: PERIOD_ID, payment_method: 'TUNAI', items: [{ product_id: PRODUCT_A, quantity: 2 }] },
        });
        assert.equal(okRes.data.sale.total_hpp, '24000.00');
        assert.equal(okRes.data.sale.gross_margin, '-4000.00');
        assert.equal(okRes.data.sale.items[0].unit_hpp, '12000.00');
        assert.equal(okRes.data.sale.items[0].product_price_history_id, PH_A_ID);

        // Service-level quantity & items length guards
        await assert.rejects(
            () =>
                ownerService.createPosSale({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    idempotencyKey: 'o-qty-bool',
                    data: { period_id: PERIOD_ID, payment_method: 'TUNAI', items: [{ product_id: PRODUCT_A, quantity: true }] },
                }),
            (err) => err.statusCode === 400
        );
        await assert.rejects(
            () =>
                ownerService.createPosSale({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    idempotencyKey: 'o-qty-max',
                    data: { period_id: PERIOD_ID, payment_method: 'TUNAI', items: [{ product_id: PRODUCT_A, quantity: 100001 }] },
                }),
            (err) => err.statusCode === 400
        );
        const tooManyItems = Array.from({ length: 101 }, (_, idx) => ({
            product_id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
            quantity: 1,
        }));
        await assert.rejects(
            () =>
                ownerService.createPosSale({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    idempotencyKey: 'o-items-max',
                    data: { period_id: PERIOD_ID, payment_method: 'TUNAI', items: tooManyItems },
                }),
            (err) => err.statusCode === 400
        );
    });

    it('createPosSale (SUPERADMIN) memformat total NUMERIC(18, 2) 14-16 digit integer secara akurat tanpa gagal MAX_MONEY_INTEGER_DIGITS = 13', async () => {
        const mockDb = createMockDb({
            actorRow: { id: OWNER_ID, role: 'SUPERADMIN', is_active: true, username: 'owner' },
            queryHandler: async (sql) => {
                if (/FROM public\.users u\s+JOIN public\.user_sessions s/.test(sql)) {
                    return {
                        rows: [{
                            id: OWNER_ID,
                            role: 'SUPERADMIN',
                            is_active: true,
                            username: 'owner',
                            revoked_at: null,
                            is_unexpired: true,
                        }],
                    };
                }
                return { rows: [] };
            },
            handlers: async (sql) => {
                if (/SELECT id, event_id\s+FROM public\.event_periods/.test(sql)) {
                    return { rows: [{ id: PERIOD_ID, event_id: EVENT_ID }] };
                }
                if (/FROM public\.events/.test(sql)) {
                    return { rows: [{ id: EVENT_ID, name: 'Expo', is_active: true }] };
                }
                if (/FROM public\.event_periods[\s\S]*FOR SHARE/.test(sql)) {
                    return {
                        rows: [{
                            id: PERIOD_ID,
                            event_id: EVENT_ID,
                            server_now_iso: '2026-12-06T07:30:00.000001Z',
                            today_wib_date: '2026-12-06',
                            period_still_open: true,
                            not_started_yet: false,
                            has_ended: false,
                        }],
                    };
                }
                if (/FROM public\.sales_channels/.test(sql)) {
                    return { rows: [{ id: CHANNEL_ID, name: 'Event Booth', channel_kind: 'EVENT', is_active: true }] };
                }
                if (/FROM public\.products/.test(sql)) {
                    return { rows: [{ id: PRODUCT_A, name: 'Paket Emas', is_active: true, can_sell_individually: true }] };
                }
                if (/FROM public\.event_daily_stocks/.test(sql)) {
                    return {
                        rows: [{ id: STOCK_A_ID, period_id: PERIOD_ID, stock_date: '2026-12-06', product_id: PRODUCT_A, initial_stock: 100000, real_time_stock: 100000, version: 1 }],
                    };
                }
                if (/INSERT INTO public\.sales/.test(sql)) {
                    return {
                        rows: [{
                            id: SALE_ID,
                            entry_mode: 'POS',
                            channel_id: CHANNEL_ID,
                            period_id: PERIOD_ID,
                            transaction_date: '2026-12-06',
                            transaction_at: '2026-12-06T07:30:00.000001Z',
                            timing_basis: 'EXACT',
                            payment_method: 'TRANSFER',
                            total_amount: '10000000000000.00',
                            status: 'POSTED',
                            version: 1,
                            created_by: OWNER_ID,
                        }],
                    };
                }
                if (/INSERT INTO public\.sale_items/.test(sql)) {
                    return { rows: [{ id: SALE_ITEM_A_ID }] };
                }
                if (/FROM public\.sales s/.test(sql)) {
                    return {
                        rows: [{
                            id: SALE_ID,
                            entry_mode: 'POS',
                            channel_id: CHANNEL_ID,
                            channel_name: 'Event Booth',
                            channel_kind: 'EVENT',
                            period_id: PERIOD_ID,
                            event_id: EVENT_ID,
                            event_name: 'Expo',
                            period_location: 'Hall A',
                            transaction_date: '2026-12-06',
                            transaction_at: new Date('2026-12-06T07:30:00.000Z'),
                            timing_basis: 'EXACT',
                            payment_method: 'TRANSFER',
                            customer_name: null,
                            customer_whatsapp: null,
                            total_amount: '10000000000000.00',
                            status: 'POSTED',
                            version: 1,
                            created_by: OWNER_ID,
                            created_by_username: 'owner',
                            created_at: new Date(),
                            updated_at: new Date(),
                            today_wib_date: '2026-12-06',
                        }],
                    };
                }
                if (/FROM public\.sale_items si/.test(sql)) {
                    return {
                        rows: [{
                            id: SALE_ITEM_A_ID,
                            sale_id: SALE_ID,
                            product_id: PRODUCT_A,
                            product_name: 'Paket Emas',
                            quantity: 100000,
                            unit_price: '100000000.00',
                            unit_hpp: '50000000.00',
                            subtotal: '10000000000000.00',
                            hpp_total: '5000000000000.00',
                            product_price_history_id: PH_A_ID,
                            hpp_basis: 'HISTORY_EXACT',
                        }],
                    };
                }
                return { rows: [] };
            },
        });

        const service = createSaleService({
            db: mockDb,
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: {
                executeIdempotent: async ({ authorize, execute }) => {
                    await authorize();
                    const client = await mockDb.pool.connect();
                    return { replayed: false, ...(await execute(client)) };
                },
            },
            eventAssignmentService: {
                getActiveAssignmentForSpg: async () => null,
                verifyActiveEventAssignmentInTx: async () => null,
            },
            priceHistoryService: {
                resolveProductsPriceBatch: async () =>
                    new Map([[PRODUCT_A, { price_history_id: PH_A_ID, product_id: PRODUCT_A, retail_price: '100000000.00', hpp: '50000000.00', hpp_basis: 'HISTORY_EXACT' }]]),
            },
        });

        const largeRes = await service.createPosSale({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            idempotencyKey: 'o-large-18-2',
            data: { period_id: PERIOD_ID, payment_method: 'TRANSFER', items: [{ product_id: PRODUCT_A, quantity: 100000 }] },
        });
        assert.equal(largeRes.statusCode, 201);
        assert.equal(largeRes.data.sale.total_amount, '10000000000000.00');
        assert.equal(largeRes.data.sale.total_hpp, '5000000000000.00');
        assert.equal(largeRes.data.sale.gross_margin, '5000000000000.00');
    });

    it('listMyPosSales & getMyPosSaleById menegakkan scope D6, sort whitelist object-arg, & nol HPP', async () => {
        let capturedOrderSql = '';
        let capturedWhereSql = '';

        const mockDb = createMockDb({
            queryHandler: async (sql, params) => {
                if (/count\(\*\)::int AS total_transactions/.test(sql)) {
                    capturedWhereSql = sql;
                    return {
                        rows: [{
                            total_transactions: 1,
                            posted_transactions: 1,
                            total_revenue: '20000.00',
                        }],
                    };
                }
                if (/FROM public\.sales s[\s\S]*ORDER BY/.test(sql)) {
                    capturedOrderSql = sql;
                    return {
                        rows: [{
                            id: SALE_ID,
                            entry_mode: 'POS',
                            channel_id: CHANNEL_ID,
                            channel_name: 'Event Booth',
                            channel_kind: 'EVENT',
                            period_id: PERIOD_ID,
                            event_id: EVENT_ID,
                            event_name: 'Expo',
                            period_location: 'Hall A',
                            transaction_date: '2026-12-06',
                            transaction_at: new Date('2026-12-06T07:30:00Z'),
                            timing_basis: 'EXACT',
                            payment_method: 'TUNAI',
                            customer_name: null,
                            customer_whatsapp: null,
                            total_amount: '20000.00',
                            status: 'POSTED',
                            version: 1,
                            created_by: SPG_ID,
                            created_by_username: 'spg1',
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                if (/FROM public\.sales s[\s\S]*WHERE s\.id = \$1/.test(sql)) {
                    if (params[0] !== SALE_ID) {
                        return { rows: [] };
                    }
                    return {
                        rows: [{
                            id: SALE_ID,
                            entry_mode: 'POS',
                            channel_id: CHANNEL_ID,
                            channel_name: 'Event Booth',
                            channel_kind: 'EVENT',
                            period_id: PERIOD_ID,
                            event_id: EVENT_ID,
                            event_name: 'Expo',
                            period_location: 'Hall A',
                            transaction_date: '2026-12-06',
                            transaction_at: new Date('2026-12-06T07:30:00Z'),
                            timing_basis: 'EXACT',
                            payment_method: 'TUNAI',
                            customer_name: null,
                            customer_whatsapp: null,
                            total_amount: '20000.00',
                            status: 'POSTED',
                            version: 1,
                            created_by: SPG_ID,
                            created_by_username: 'spg1',
                            created_at: new Date(),
                            updated_at: new Date(),
                            today_wib_date: '2026-12-06',
                        }],
                    };
                }
                if (/FROM public\.sale_items si/.test(sql)) {
                    return {
                        rows: [{
                            id: SALE_ITEM_A_ID,
                            sale_id: SALE_ID,
                            product_id: PRODUCT_A,
                            product_name: 'Roti A',
                            quantity: 2,
                            unit_price: '10000.00',
                            unit_hpp: '6000.00',
                            subtotal: '20000.00',
                            hpp_total: '12000.00',
                            product_price_history_id: PH_A_ID,
                            hpp_basis: 'HISTORY_EXACT',
                        }],
                    };
                }
                return { rows: [] };
            },
        });

        const service = createSaleService({
            db: mockDb,
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: { executeIdempotent: async () => ({}) },
            eventAssignmentService: {
                getActiveAssignmentForSpg: async () => ({}),
                verifyActiveEventAssignmentInTx: async () => ({}),
            },
            priceHistoryService: { resolveProductsPriceBatch: async () => new Map() },
        });

        const listRes = await service.listMyPosSales({
            actorId: SPG_ID,
            activePeriodId: PERIOD_ID,
            page: 1,
            limit: 20,
            sortBy: 'total_amount',
            sortOrder: 'ASC',
        });

        assert.match(capturedWhereSql, /s\.entry_mode = 'POS'/);
        assert.match(capturedWhereSql, /s\.created_by = \$1/);
        assert.match(capturedWhereSql, /s\.period_id = \$2/);
        assert.match(capturedWhereSql, /statement_timestamp\(\) AT TIME ZONE 'Asia\/Jakarta'/);
        assert.match(capturedOrderSql, /ORDER BY s\.total_amount ASC, s\.id DESC/);
        assert.equal(listRes.summary.total_revenue, '20000.00');
        assert.equal('total_hpp' in listRes.summary, false);
        assert.equal('total_hpp' in listRes.sales[0], false);
        assert.equal('unit_hpp' in listRes.sales[0].items[0], false);

        const detail = await service.getMyPosSaleById({
            actorId: SPG_ID,
            activePeriodId: PERIOD_ID,
            saleId: SALE_ID,
        });
        assert.equal(detail.id, SALE_ID);
        assert.equal('total_hpp' in detail, false);

        await assert.rejects(
            () => service.getMyPosSaleById({ actorId: OWNER_ID, activePeriodId: PERIOD_ID, saleId: SALE_ID }),
            (err) => err.statusCode === 403
        );
        await assert.rejects(
            () => service.getMyPosSaleById({ actorId: SPG_ID, activePeriodId: PERIOD_ID, saleId: OWNER_ID }),
            (err) => err.statusCode === 404
        );
        await assert.rejects(
            () => service.listMyPosSales({ actorId: SPG_ID, activePeriodId: PERIOD_ID, sortBy: 'unit_hpp' }),
            (err) => err.statusCode === 400
        );
    });
});
