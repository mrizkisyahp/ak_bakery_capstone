const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    createSaleService,
    formatSignedCentsToMoney,
    derivePackageHppBasis,
    ENTRY_MODES,
    PACKAGE_HPP_BASIS,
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
                    if (/today_wib_date/.test(sql)) {
                    return { rows: [{ today_wib_date: '2026-12-24' }] };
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
                if (/today_wib_date/.test(sql)) {
                    return { rows: [{ today_wib_date: '2026-12-24' }] };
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

    it('derivePackageHppBasis menurunkan keempat basis HPP komponen secara akurat', () => {
        assert.equal(
            derivePackageHppBasis([{ hpp_basis: 'HISTORY_EXACT' }], 'EXACT'),
            PACKAGE_HPP_BASIS.COMPONENTS_HISTORY_EXACT
        );
        assert.equal(
            derivePackageHppBasis([{ hpp_basis: 'HISTORY_DATE' }], 'DATE_ONLY'),
            PACKAGE_HPP_BASIS.COMPONENTS_HISTORY_DATE
        );
        assert.equal(
            derivePackageHppBasis([{ hpp_basis: 'INITIAL_FALLBACK' }], 'DATE_ONLY'),
            PACKAGE_HPP_BASIS.COMPONENTS_INITIAL_FALLBACK
        );
        assert.equal(
            derivePackageHppBasis(
                [{ hpp_basis: 'HISTORY_DATE' }, { hpp_basis: 'INITIAL_FALLBACK' }],
                'DATE_ONLY'
            ),
            PACKAGE_HPP_BASIS.COMPONENTS_MIXED_FALLBACK
        );
    });

    it('createManualSale (CONSIGNMENT + Snackbox OWNER_OVERRIDE + 16-digit BigInt) mengunci secara asiklik & bebas PII di audit', async () => {
        const BRANCH_ID = '00000000-0000-4000-8000-000000000071';
        const PARTNER_ID = '00000000-0000-4000-8000-000000000072';
        const SNACKBOX_ID = '00000000-0000-4000-8000-000000000073';
        const SNACKBOX_VER_ID = '00000000-0000-4000-8000-000000000074';
        const SALE_ITEM_SB_ID = '00000000-0000-4000-8000-000000000075';

        const lockOrder = [];
        let capturedAudit;
        let capturedInsertedSaleParams;
        const insertedComponents = [];

        const mockDb = createMockDb({
            actorRow: { id: OWNER_ID, role: 'SUPERADMIN', is_active: true, username: 'owner' },
            handlers: async (sql, params) => {
                if (/today_wib_date/.test(sql) && /not_future/.test(sql)) {
                    lockOrder.push('time_check');
                    return {
                        rows: [{
                            today_wib_date: '2026-12-06',
                            not_future: true,
                            instant_wib_date: '2026-12-05',
                        }],
                    };
                }
                if (/FROM public\.sales_channels[\s\S]*FOR SHARE/.test(sql)) {
                    lockOrder.push('sales_channels');
                    return {
                        rows: [{
                            id: CHANNEL_ID,
                            name: 'Transmart',
                            channel_kind: 'CONSIGNMENT',
                            is_active: true,
                        }],
                    };
                }
                if (/FROM public\.consignment_branches[\s\S]*FOR SHARE/.test(sql)) {
                    lockOrder.push('consignment_branches');
                    return {
                        rows: [{
                            id: BRANCH_ID,
                            partner_id: PARTNER_ID,
                            name: 'Bintaro',
                            is_active: true,
                        }],
                    };
                }
                if (/FROM public\.consignment_partners[\s\S]*FOR SHARE/.test(sql)) {
                    lockOrder.push('consignment_partners');
                    return { rows: [{ id: PARTNER_ID, name: 'Transmart Group', is_active: true }] };
                }
                if (/FROM public\.snackboxes[\s\S]*FOR SHARE/.test(sql)) {
                    lockOrder.push('snackboxes');
                    return { rows: [{ id: SNACKBOX_ID, name: 'Paket Hemat', is_active: true }] };
                }
                if (/FROM public\.products[\s\S]*FOR SHARE/.test(sql)) {
                    lockOrder.push('products');
                    return {
                        rows: [
                            { id: PRODUCT_A, name: 'Roti A', is_active: true, can_sell_individually: true },
                            { id: PRODUCT_B, name: 'Kue Mini', is_active: true, can_sell_individually: false },
                        ],
                    };
                }
                if (/INSERT INTO public\.sales /.test(sql)) {
                    capturedInsertedSaleParams = params;
                    return {
                        rows: [{
                            id: SALE_ID,
                            entry_mode: 'OWNER_MANUAL',
                            channel_id: CHANNEL_ID,
                            branch_id: BRANCH_ID,
                            period_id: null,
                            transaction_date: '2026-12-05',
                            transaction_at: new Date('2026-12-05T03:15:00.123456Z'),
                            timing_basis: 'EXACT',
                            payment_method: 'TRANSFER',
                            total_amount: params[11],
                            status: 'POSTED',
                            version: 1,
                            created_by: OWNER_ID,
                            created_at: new Date(),
                        }],
                    };
                }
                if (/INSERT INTO public\.sale_items/.test(sql)) {
                    return { rows: [{ id: params[1] ? SALE_ITEM_A_ID : SALE_ITEM_SB_ID }] };
                }
                if (/INSERT INTO public\.sale_item_components/.test(sql)) {
                    insertedComponents.push(params);
                    return { rows: [] };
                }
                if (/FROM public\.sales s[\s\S]*WHERE s\.id = \$1/.test(sql)) {
                    return {
                        rows: [{
                            id: SALE_ID,
                            entry_mode: 'OWNER_MANUAL',
                            entry_reason: null,
                            channel_id: CHANNEL_ID,
                            channel_name: 'Transmart',
                            channel_kind: 'CONSIGNMENT',
                            branch_id: BRANCH_ID,
                            branch_name: 'Bintaro',
                            branch_code: 'TM-01',
                            partner_id: PARTNER_ID,
                            partner_name: 'Transmart Group',
                            period_id: null,
                            event_id: null,
                            event_name: null,
                            period_location: null,
                            transaction_date: '2026-12-05',
                            transaction_at: new Date('2026-12-05T03:15:00.123456Z'),
                            timing_basis: 'EXACT',
                            payment_method: 'TRANSFER',
                            customer_name: 'Ibu Ani',
                            customer_whatsapp: '+62811111222',
                            total_amount: '9000000000002500.00',
                            status: 'POSTED',
                            version: 1,
                            created_by: OWNER_ID,
                            created_by_username: 'owner',
                            voided_by: null,
                            voided_by_username: null,
                            voided_at: null,
                            void_reason: null,
                            created_at: new Date(),
                            updated_at: new Date(),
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
                                snackbox_id: null,
                                snackbox_name: null,
                                quantity: 1000,
                                unit_price: '9000000000000.00',
                                unit_hpp: '5000.00',
                                packaging_cost_per_package: '0.00',
                                subtotal: '9000000000000000.00',
                                hpp_total: '5000000.00',
                                product_price_history_id: PH_A_ID,
                                snackbox_version_id: null,
                                composition_basis: null,
                                hpp_basis: 'HISTORY_EXACT',
                            },
                            {
                                id: SALE_ITEM_SB_ID,
                                sale_id: SALE_ID,
                                product_id: null,
                                product_name: null,
                                snackbox_id: SNACKBOX_ID,
                                snackbox_name: 'Paket Hemat',
                                quantity: 2,
                                unit_price: '1250.00',
                                unit_hpp: '1500.00',
                                packaging_cost_per_package: '500.00',
                                subtotal: '2500.00',
                                hpp_total: '3000.00',
                                product_price_history_id: null,
                                snackbox_version_id: SNACKBOX_VER_ID,
                                composition_basis: 'OWNER_OVERRIDE',
                                hpp_basis: 'COMPONENTS_MIXED_FALLBACK',
                            },
                        ],
                    };
                }
                if (/FROM public\.sale_item_components sic/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: '00000000-0000-4000-8000-000000000091',
                                sale_item_id: SALE_ITEM_SB_ID,
                                product_id: PRODUCT_B,
                                product_name: 'Kue Mini',
                                quantity_per_package: 2,
                                unit_hpp: '500.00',
                                price_history_id: PH_B_ID,
                                hpp_basis: 'INITIAL_FALLBACK',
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
                recordAuditLog: async (_client, entry) => {
                    capturedAudit = entry;
                },
            },
            idempotencyService: {
                executeIdempotent: async ({ authorize, execute }) => {
                    await authorize(await mockDb.pool.connect());
                    const out = await execute(await mockDb.pool.connect());
                    return { ...out, replayed: false };
                },
            },
            eventAssignmentService: {
                getActiveAssignmentForSpg: async () => ({}),
                verifyActiveEventAssignmentInTx: async () => ({}),
            },
            priceHistoryService: {
                resolveProductsPriceBatch: async () =>
                    new Map([
                        [PRODUCT_A, { price_history_id: PH_A_ID, retail_price: '10000.00', hpp: '5000.00', hpp_basis: 'HISTORY_EXACT' }],
                        [PRODUCT_B, { price_history_id: PH_B_ID, retail_price: '1000.00', hpp: '500.00', hpp_basis: 'INITIAL_FALLBACK' }],
                    ]),
            },
            snackboxService: {
                resolveSnackboxVersionForDate: async () => ({
                    snackbox_version_id: SNACKBOX_VER_ID,
                    snackbox_id: SNACKBOX_ID,
                    packaging_cost: '500.00',
                    version_basis: 'HISTORY_DATE',
                    items: [{ product_id: PRODUCT_A, quantity: 1 }],
                }),
            },
        });

        const outcome = await service.createManualSale({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            idempotencyKey: 'manual-consign-1',
            data: {
                entry_mode: 'OWNER_MANUAL',
                channel_id: CHANNEL_ID,
                branch_id: BRANCH_ID,
                transaction_date: '2026-12-05',
                timing_basis: 'EXACT',
                transaction_at: '2026-12-05T10:15:00.123456+07:00',
                payment_method: 'TRANSFER',
                customer_name: 'Ibu Ani',
                customer_whatsapp: '+62811111222',
                items: [
                    { product_id: PRODUCT_A, quantity: 1000, unit_price: '9000000000000.00' },
                    {
                        snackbox_id: SNACKBOX_ID,
                        quantity: 2,
                        unit_price: '1250.00',
                        components: [{ product_id: PRODUCT_B, quantity_per_package: 2 }],
                    },
                ],
            },
        });

        assert.deepEqual(lockOrder, [
            'time_check',
            'sales_channels',
            'consignment_branches',
            'consignment_partners',
            'snackboxes',
            'products',
        ]);
        assert.equal(capturedInsertedSaleParams[11], '9000000000002500.00');
        assert.equal(insertedComponents.length, 1);
        assert.equal(insertedComponents[0][3], '500.00');
        assert.equal(outcome.statusCode, 201);
        assert.equal(outcome.data.sale.total_amount, '9000000000002500.00');
        assert.equal(outcome.data.sale.total_hpp, '5003000.00');
        assert.equal(outcome.data.sale.gross_margin, '8999999994999500.00');
        assert.equal(outcome.data.sale.items[1].components[0].total_units_sold, 4);
        assert.equal('unit_price' in outcome.data.sale.items[1].components[0], false);
        assert.equal(capturedAudit.action, 'SALE_MANUAL_CREATE');
        assert.equal(capturedAudit.afterData.transaction_at, '2026-12-05T10:15:00.123456+07:00');
        assert.equal(capturedAudit.afterData.has_customer_name, true);
        assert.equal(capturedAudit.afterData.has_customer_whatsapp, true);
        assert.equal('customer_name' in capturedAudit.afterData, false);
        assert.equal('customer_whatsapp' in capturedAudit.afterData, false);
    });

    it('createManualSale (OWNER_EVENT_BACKFILL) mengunci events -> event_periods -> sales_channels -> products -> event_daily_stocks, mengizinkan hari ini saat event berlangsung, dan menolak tanggal masa depan', async () => {
        const lockOrder = [];
        let capturedStockUpdate;
        let capturedStockHistory;
        let hasEndedFlag = true;

        const mockDb = createMockDb({
            actorRow: { id: OWNER_ID, role: 'SUPERADMIN', is_active: true, username: 'owner' },
            handlers: async (sql, params) => {
                if (/SELECT id, event_id\s+FROM public\.event_periods/.test(sql)) {
                    return { rows: [{ id: PERIOD_ID, event_id: EVENT_ID }] };
                }
                if (/FROM public\.events[\s\S]*FOR SHARE/.test(sql)) {
                    lockOrder.push('events');
                    return { rows: [{ id: EVENT_ID, name: 'Expo Lama', is_active: false }] };
                }
                if (/FROM public\.event_periods[\s\S]*FOR SHARE/.test(sql)) {
                    lockOrder.push('event_periods');
                    return {
                        rows: [{
                            id: PERIOD_ID,
                            event_id: EVENT_ID,
                            location: 'Mall',
                            starts_at: new Date('2026-12-04T01:00:00Z'),
                            ends_at: new Date('2026-12-07T11:00:00Z'),
                            period_start_wib_date: '2026-12-04',
                            period_end_wib_date: '2026-12-07',
                            not_started_yet: false,
                            has_ended: hasEndedFlag,
                            today_wib_date: '2026-12-06',
                            server_now_iso: '2026-12-06T09:00:00.123456Z',
                        }],
                    };
                }
                if (/FROM public\.sales_channels[\s\S]*FOR SHARE/.test(sql)) {
                    lockOrder.push('sales_channels');
                    return { rows: [{ id: CHANNEL_ID, name: 'Event', channel_kind: 'EVENT', is_active: true }] };
                }
                if (/FROM public\.products[\s\S]*FOR SHARE/.test(sql)) {
                    lockOrder.push('products');
                    return {
                        rows: [{ id: PRODUCT_A, name: 'Roti A', is_active: true, can_sell_individually: true }],
                    };
                }
                if (/FROM public\.event_daily_stocks[\s\S]*FOR UPDATE/.test(sql)) {
                    lockOrder.push('event_daily_stocks');
                    return {
                        rows: [{
                            id: STOCK_A_ID,
                            period_id: PERIOD_ID,
                            stock_date: '2026-12-05',
                            product_id: PRODUCT_A,
                            initial_stock: 10,
                            real_time_stock: 7,
                            version: 2,
                        }],
                    };
                }
                if (/INSERT INTO public\.sales /.test(sql)) {
                    return {
                        rows: [{
                            id: SALE_ID,
                            entry_mode: 'OWNER_EVENT_BACKFILL',
                            channel_id: CHANNEL_ID,
                            branch_id: null,
                            period_id: PERIOD_ID,
                            transaction_date: '2026-12-05',
                            transaction_at: null,
                            timing_basis: 'DATE_ONLY',
                            payment_method: 'TUNAI',
                            total_amount: params[11],
                            status: 'POSTED',
                            version: 1,
                            created_by: OWNER_ID,
                            created_at: new Date(),
                        }],
                    };
                }
                if (/INSERT INTO public\.sale_items/.test(sql)) {
                    return { rows: [{ id: SALE_ITEM_A_ID }] };
                }
                if (/UPDATE public\.event_daily_stocks/.test(sql)) {
                    capturedStockUpdate = params;
                    return { rows: [] };
                }
                if (/INSERT INTO public\.stock_history/.test(sql)) {
                    capturedStockHistory = { sql, params };
                    return { rows: [] };
                }
                if (/FROM public\.sales s[\s\S]*WHERE s\.id = \$1/.test(sql)) {
                    return {
                        rows: [{
                            id: SALE_ID,
                            entry_mode: 'OWNER_EVENT_BACKFILL',
                            entry_reason: 'Nota lupa input',
                            channel_id: CHANNEL_ID,
                            channel_name: 'Event',
                            channel_kind: 'EVENT',
                            branch_id: null,
                            branch_name: null,
                            branch_code: null,
                            partner_id: null,
                            partner_name: null,
                            period_id: PERIOD_ID,
                            event_id: EVENT_ID,
                            event_name: 'Expo Lama',
                            period_location: 'Mall',
                            transaction_date: '2026-12-05',
                            transaction_at: null,
                            timing_basis: 'DATE_ONLY',
                            payment_method: 'TUNAI',
                            customer_name: null,
                            customer_whatsapp: null,
                            total_amount: '30000.00',
                            status: 'POSTED',
                            version: 1,
                            created_by: OWNER_ID,
                            created_by_username: 'owner',
                            voided_by: null,
                            voided_by_username: null,
                            voided_at: null,
                            void_reason: null,
                            created_at: new Date(),
                            updated_at: new Date(),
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
                            snackbox_id: null,
                            snackbox_name: null,
                            quantity: 3,
                            unit_price: '10000.00',
                            unit_hpp: '6000.00',
                            packaging_cost_per_package: '0.00',
                            subtotal: '30000.00',
                            hpp_total: '18000.00',
                            product_price_history_id: PH_A_ID,
                            snackbox_version_id: null,
                            composition_basis: null,
                            hpp_basis: 'HISTORY_DATE',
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
                    await authorize(await mockDb.pool.connect());
                    return execute(await mockDb.pool.connect());
                },
            },
            eventAssignmentService: {
                getActiveAssignmentForSpg: async () => ({}),
                verifyActiveEventAssignmentInTx: async () => ({}),
            },
            priceHistoryService: {
                resolveProductsPriceBatch: async () =>
                    new Map([
                        [PRODUCT_A, { price_history_id: PH_A_ID, retail_price: '10000.00', hpp: '6000.00', hpp_basis: 'HISTORY_DATE' }],
                    ]),
            },
            snackboxService: {
                resolveSnackboxVersionForDate: async () => ({}),
            },
        });

        const res = await service.createManualSale({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            idempotencyKey: 'backfill-1',
            data: {
                entry_mode: 'OWNER_EVENT_BACKFILL',
                entry_reason: 'Nota lupa input',
                channel_id: CHANNEL_ID,
                period_id: PERIOD_ID,
                transaction_date: '2026-12-05',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: PRODUCT_A, quantity: 3 }],
            },
        });

        assert.deepEqual(lockOrder, [
            'events',
            'event_periods',
            'sales_channels',
            'products',
            'event_daily_stocks',
        ]);
        assert.deepEqual(capturedStockUpdate, [4, STOCK_A_ID]);
        assert.match(capturedStockHistory.sql, /SALE_EVENT_BACKFILL/);
        assert.equal(capturedStockHistory.params[7], 'Nota lupa input');
        assert.equal(capturedStockHistory.params[8], '2026-12-06T09:00:00.123456Z');
        assert.equal(capturedStockHistory.params[9], `SALE_EVENT_BACKFILL:${SALE_ID}`);
        assert.equal(res.data.sale.total_amount, '30000.00');
        assert.equal(res.data.sale.gross_margin, '12000.00');

        hasEndedFlag = false;
        const todayRes = await service.createManualSale({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            idempotencyKey: 'backfill-today-ongoing',
            data: {
                entry_mode: 'OWNER_EVENT_BACKFILL',
                entry_reason: 'Owner jaga booth hari ini',
                channel_id: CHANNEL_ID,
                period_id: PERIOD_ID,
                transaction_date: '2026-12-06',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TUNAI',
                items: [{ product_id: PRODUCT_A, quantity: 1 }],
            },
        });
        assert.equal(todayRes.data.sale.id, SALE_ID);
        assert.deepEqual(capturedStockUpdate, [6, STOCK_A_ID]);

        await assert.rejects(
            () =>
                service.createManualSale({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    idempotencyKey: 'backfill-future-date',
                    data: {
                        entry_mode: 'OWNER_EVENT_BACKFILL',
                        entry_reason: 'Coba tanggal masa depan',
                        channel_id: CHANNEL_ID,
                        period_id: PERIOD_ID,
                        transaction_date: '2026-12-07',
                        timing_basis: 'DATE_ONLY',
                        payment_method: 'TUNAI',
                        items: [{ product_id: PRODUCT_A, quantity: 1 }],
                    },
                }),
            (err) => err instanceof AppError && err.statusCode === 400 && /melebihi hari ini/i.test(err.message)
        );
    });

    it('listSales & getSaleById menerapkan resolveWhitelistedSort, summary BigInt, serta validasi 400/404', async () => {
        let capturedOrderSql = '';
        let capturedSummarySql = '';
        let revenueSample = '9000000000002500.00';
        let hppSample = '5003000.00';
        const mockDb = createMockDb({
            queryHandler: async (sql, params) => {
                if (/WITH filtered_sales AS/.test(sql)) {
                    capturedSummarySql = sql;
                    return {
                        rows: [{
                            total_transactions: 2,
                            posted_transactions: 1,
                            void_transactions: 1,
                            total_revenue: revenueSample,
                            total_hpp: hppSample,
                        }],
                    };
                }
                if (/FROM public\.sales s[\s\S]*ORDER BY/.test(sql)) {
                    capturedOrderSql = sql;
                    return { rows: [] };
                }
                if (/FROM public\.sales s[\s\S]*WHERE s\.id = \$1/.test(sql)) {
                    if (params[0] !== SALE_ID) {
                        return { rows: [] };
                    }
                    return {
                        rows: [{
                            id: SALE_ID,
                            entry_mode: 'OWNER_MANUAL',
                            entry_reason: null,
                            channel_id: CHANNEL_ID,
                            channel_name: 'Online WA',
                            channel_kind: 'ONLINE',
                            branch_id: null,
                            branch_name: null,
                            branch_code: null,
                            partner_id: null,
                            partner_name: null,
                            period_id: null,
                            event_id: null,
                            event_name: null,
                            period_location: null,
                            transaction_date: '2026-12-05',
                            transaction_at: null,
                            timing_basis: 'DATE_ONLY',
                            payment_method: 'QRIS',
                            customer_name: null,
                            customer_whatsapp: null,
                            total_amount: '50000.00',
                            status: 'POSTED',
                            version: 1,
                            created_by: OWNER_ID,
                            created_by_username: 'owner',
                            voided_by: null,
                            voided_by_username: null,
                            voided_at: null,
                            void_reason: null,
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                if (/FROM public\.sale_items si/.test(sql)) {
                    return { rows: [] };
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
            snackboxService: { resolveSnackboxVersionForDate: async () => ({}) },
        });

        const listRes = await service.listSales({
            page: 1,
            limit: 10,
            channelKind: 'CONSIGNMENT',
            fromDate: '2026-12-01',
            toDate: '2026-12-06',
            sortBy: 'total_amount',
            sortOrder: 'ASC',
        });

        assert.match(capturedOrderSql, /ORDER BY s\.total_amount ASC, s\.created_at ASC, s\.id ASC/);
        assert.equal(listRes.summary.total_transactions, 2);
        assert.equal(listRes.summary.posted_transactions, 1);
        assert.equal(listRes.summary.void_transactions, 1);
        assert.equal(listRes.summary.total_revenue, '9000000000002500.00');
        assert.equal(listRes.summary.total_hpp, '5003000.00');
        assert.equal(listRes.summary.total_gross_margin, '8999999994999500.00');

        const detail = await service.getSaleById({ saleId: SALE_ID });
        assert.equal(detail.id, SALE_ID);

        await assert.rejects(
            () => service.getSaleById({ saleId: 'not-a-uuid' }),
            (err) => err instanceof AppError && err.statusCode === 400
        );
        await assert.rejects(
            () => service.getSaleById({ saleId: OWNER_ID }),
            (err) => err instanceof AppError && err.statusCode === 404
        );
        await assert.rejects(
            () => service.listSales({ fromDate: '2026-12-06', toDate: '2026-12-01' }),
            (err) => err instanceof AppError && err.statusCode === 400
        );

        assert.match(capturedSummarySql, /::numeric\(26,2\)/);
        revenueSample = '18000000000000000.00';
        hppSample = '10000000.00';
        const wideSummaryRes = await service.listSales({ page: 1, limit: 10 });
        assert.equal(wideSummaryRes.summary.total_revenue, '18000000000000000.00');
        assert.equal(wideSummaryRes.summary.total_gross_margin, '17999999990000000.00');

        const searchQueries = [];
        const searchMockDb = {
            async query(sql, params) {
                searchQueries.push({ sql, params });
                if (sql.includes('WITH filtered_sales')) {
                    return {
                        rows: [{
                            total_transactions: 0,
                            posted_transactions: 0,
                            void_transactions: 0,
                            total_revenue: '0.00',
                            total_hpp: '0.00',
                        }],
                    };
                }
                return { rows: [] };
            },
        };
        const searchService = createSaleService({
            db: searchMockDb,
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: { executeIdempotent: async () => ({}) },
            eventAssignmentService: {
                getActiveAssignmentForSpg: async () => null,
                verifyActiveEventAssignmentInTx: async () => ({}),
            },
            priceHistoryService: { resolveProductsPriceBatch: async () => new Map() },
            snackboxService: { resolveSnackboxVersionForDate: async () => ({}) },
        });
        await searchService.listSales({ page: 1, limit: 20, search: '  100%_roti\\x  ' });
        assert.equal(searchQueries.length, 2);
        assert.match(searchQueries[0].sql, /LEFT JOIN public\.events ev ON ev\.id = ep\.event_id/);
        assert.match(searchQueries[0].sql, /br\.name ILIKE \$1 ESCAPE '\\'/);
        assert.match(searchQueries[0].sql, /ev\.name ILIKE \$1 ESCAPE '\\'/);
        assert.deepEqual(searchQueries[0].params, ['%100\\%\\_roti\\\\x%']);
        assert.deepEqual(searchQueries[1].params, ['%100\\%\\_roti\\\\x%', 20, 0]);
    });

    it('createManualSale (OWNER_EVENT_BACKFILL EXACT) memeriksa batas starts_at/ends_at langsung di SQL FOR SHARE tanpa kehilangan mikrodetik', async () => {
        let capturedPeriodLockParams;
        const sqlQueries = [];

        const mockDb = createMockDb({
            actorRow: { id: OWNER_ID, role: 'SUPERADMIN', is_active: true, username: 'owner' },
            handlers: async (sql, params) => {
                sqlQueries.push(sql);
                if (/SELECT id, event_id\s+FROM public\.event_periods/.test(sql)) {
                    return { rows: [{ id: PERIOD_ID, event_id: EVENT_ID }] };
                }
                if (/FROM public\.events[\s\S]*FOR SHARE/.test(sql)) {
                    return { rows: [{ id: EVENT_ID, name: 'Expo', is_active: true }] };
                }
                if (/FROM public\.event_periods[\s\S]*FOR SHARE/.test(sql)) {
                    capturedPeriodLockParams = params;
                    return {
                        rows: [{
                            id: PERIOD_ID,
                            event_id: EVENT_ID,
                            location: 'Mall',
                            starts_at: new Date('2026-12-05T01:00:00Z'),
                            ends_at: new Date('2026-12-05T11:00:00Z'),
                            period_start_wib_date: '2026-12-05',
                            period_end_wib_date: '2026-12-05',
                            not_started_yet: false,
                            has_ended: true,
                            today_wib_date: '2026-12-06',
                            server_now_iso: '2026-12-06T09:00:00.000000Z',
                            instant_not_future: true,
                            instant_inside_period: false,
                            instant_wib_date: '2026-12-05',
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
                    await authorize(await mockDb.pool.connect());
                    return execute(await mockDb.pool.connect());
                },
            },
            eventAssignmentService: {
                getActiveAssignmentForSpg: async () => ({}),
                verifyActiveEventAssignmentInTx: async () => ({}),
            },
            priceHistoryService: { resolveProductsPriceBatch: async () => new Map() },
            snackboxService: { resolveSnackboxVersionForDate: async () => ({}) },
        });

        await assert.rejects(
            () =>
                service.createManualSale({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    idempotencyKey: 'backfill-exact-sql-boundary',
                    data: {
                        entry_mode: 'OWNER_EVENT_BACKFILL',
                        entry_reason: 'Uji batas sub-milidetik langsung di SQL',
                        channel_id: CHANNEL_ID,
                        period_id: PERIOD_ID,
                        transaction_date: '2026-12-05',
                        timing_basis: 'EXACT',
                        transaction_at: '2026-12-05T18:00:00.000123+07:00',
                        payment_method: 'TUNAI',
                        items: [{ product_id: PRODUCT_A, quantity: 1 }],
                    },
                }),
            (err) => err instanceof AppError && err.statusCode === 400 && /rentang periode/i.test(err.message)
        );

        assert.deepEqual(capturedPeriodLockParams, [
            PERIOD_ID,
            '2026-12-05T18:00:00.000123+07:00',
        ]);
        assert.equal(
            sqlQueries.some((q) => /SELECT[\s\S]*inside_period[\s\S]*FROM/i.test(q) && !/event_periods/i.test(q)),
            false
        );
    });

    it('voidSale (event) mengikuti urutan lock asiklik, mengembalikan real_time_stock + SALE_VOID, mencatat audit tanpa PII, dan menolak double-VOID / stale version / drift', async () => {
        const lockOrder = [];
        const stockHistoryCalls = [];
        let capturedAudit;

        const buildVoidMockDb = ({
            preVersion = 1,
            lockedStatus = 'POSTED',
            lockedVersion = 1,
            periodId = PERIOD_ID,
        } = {}) =>
            createMockDb({
                actorRow: { id: OWNER_ID, role: 'SUPERADMIN', is_active: true, username: 'owner1' },
                handlers: async (sql, params) => {
                    if (/FROM public\.sales s[\s\S]*LEFT JOIN public\.event_periods ep/.test(sql) && !/created_by_username/.test(sql)) {
                        lockOrder.push('pre_sale');
                        return {
                            rows: [{
                                id: SALE_ID,
                                entry_mode: periodId ? 'POS' : 'OWNER_MANUAL',
                                channel_id: CHANNEL_ID,
                                branch_id: null,
                                period_id: periodId,
                                event_id: periodId ? EVENT_ID : null,
                                transaction_date: '2026-12-06',
                                status: lockedStatus,
                                version: preVersion,
                            }],
                        };
                    }
                    if (/SELECT DISTINCT product_id[\s\S]*FROM public\.sale_items/.test(sql)) {
                        return { rows: [{ product_id: PRODUCT_A }, { product_id: PRODUCT_B }] };
                    }
                    if (/FROM public\.events[\s\S]*FOR SHARE/.test(sql)) {
                        lockOrder.push('events');
                        return { rows: [{ id: EVENT_ID }] };
                    }
                    if (/FROM public\.event_periods[\s\S]*FOR SHARE/.test(sql)) {
                        lockOrder.push('event_periods');
                        return { rows: [{ id: PERIOD_ID }] };
                    }
                    if (/FROM public\.event_daily_stocks[\s\S]*FOR UPDATE/.test(sql)) {
                        lockOrder.push('event_daily_stocks');
                        return {
                            rows: [
                                {
                                    id: STOCK_A_ID,
                                    period_id: PERIOD_ID,
                                    stock_date: '2026-12-06',
                                    product_id: PRODUCT_A,
                                    initial_stock: 10,
                                    real_time_stock: 4,
                                    version: 2,
                                },
                                {
                                    id: STOCK_B_ID,
                                    period_id: PERIOD_ID,
                                    stock_date: '2026-12-06',
                                    product_id: PRODUCT_B,
                                    initial_stock: 8,
                                    real_time_stock: 5,
                                    version: 2,
                                },
                            ],
                        };
                    }
                    if (/FROM public\.sales[\s\S]*WHERE id = \$1[\s\S]*FOR UPDATE/.test(sql)) {
                        lockOrder.push('sales_for_update');
                        return {
                            rows: [{
                                id: SALE_ID,
                                entry_mode: periodId ? 'POS' : 'OWNER_MANUAL',
                                entry_reason: null,
                                channel_id: CHANNEL_ID,
                                branch_id: null,
                                period_id: periodId,
                                transaction_date: '2026-12-06',
                                transaction_at: new Date('2026-12-06T07:00:00Z'),
                                transaction_at_iso: '2026-12-06T07:00:00.000000Z',
                                timing_basis: 'EXACT',
                                payment_method: 'TUNAI',
                                customer_name: 'Rahasia Pembeli',
                                customer_whatsapp: '081234567890',
                                total_amount: '40000.00',
                                status: lockedStatus,
                                version: lockedVersion,
                                created_by: SPG_ID,
                                voided_by: null,
                                voided_at: null,
                                voided_at_iso: null,
                                void_reason: null,
                            }],
                        };
                    }
                    if (/FROM public\.sale_items si/.test(sql)) {
                        return {
                            rows: [
                                {
                                    id: SALE_ITEM_B_ID,
                                    sale_id: SALE_ID,
                                    product_id: PRODUCT_B,
                                    product_name: 'Roti B',
                                    snackbox_id: null,
                                    snackbox_name: null,
                                    quantity: 3,
                                    unit_price: '5000.00',
                                    unit_hpp: '2500.00',
                                    packaging_cost_per_package: '0.00',
                                    subtotal: '15000.00',
                                    hpp_total: '7500.00',
                                    product_price_history_id: PH_B_ID,
                                    snackbox_version_id: null,
                                    composition_basis: null,
                                    hpp_basis: 'HISTORY_EXACT',
                                },
                                {
                                    id: SALE_ITEM_A_ID,
                                    sale_id: SALE_ID,
                                    product_id: PRODUCT_A,
                                    product_name: 'Roti A',
                                    snackbox_id: null,
                                    snackbox_name: null,
                                    quantity: 2,
                                    unit_price: '12500.00',
                                    unit_hpp: '6000.00',
                                    packaging_cost_per_package: '0.00',
                                    subtotal: '25000.00',
                                    hpp_total: '12000.00',
                                    product_price_history_id: PH_A_ID,
                                    snackbox_version_id: null,
                                    composition_basis: null,
                                    hpp_basis: 'HISTORY_EXACT',
                                },
                            ],
                        };
                    }
                    if (/UPDATE public\.event_daily_stocks/.test(sql)) {
                        return { rows: [] };
                    }
                    if (/INSERT INTO public\.stock_history/.test(sql)) {
                        stockHistoryCalls.push({ sql, params });
                        return { rows: [] };
                    }
                    if (/UPDATE public\.sales[\s\S]*SET status = 'VOID'/.test(sql)) {
                        return {
                            rows: [{
                                id: SALE_ID,
                                status: 'VOID',
                                version: 2,
                                voided_by: OWNER_ID,
                                voided_at_iso: '2026-12-06T09:10:00.123456Z',
                                void_reason: params[2],
                            }],
                        };
                    }
                    if (/created_by_username[\s\S]*FROM public\.sales s[\s\S]*JOIN public\.sales_channels sc/.test(sql)) {
                        return {
                            rows: [{
                                id: SALE_ID,
                                entry_mode: periodId ? 'POS' : 'OWNER_MANUAL',
                                entry_reason: null,
                                channel_id: CHANNEL_ID,
                                channel_name: 'Event',
                                channel_kind: periodId ? 'EVENT' : 'ONLINE',
                                branch_id: null,
                                branch_name: null,
                                branch_code: null,
                                partner_id: null,
                                partner_name: null,
                                period_id: periodId,
                                event_id: periodId ? EVENT_ID : null,
                                event_name: periodId ? 'Expo' : null,
                                period_location: periodId ? 'Mall' : null,
                                transaction_date: '2026-12-06',
                                transaction_at: new Date('2026-12-06T07:00:00Z'),
                                timing_basis: 'EXACT',
                                payment_method: 'TUNAI',
                                customer_name: 'Rahasia Pembeli',
                                customer_whatsapp: '081234567890',
                                total_amount: '40000.00',
                                status: 'VOID',
                                version: 2,
                                created_by: SPG_ID,
                                created_by_username: 'spg1',
                                voided_by: OWNER_ID,
                                voided_by_username: 'owner1',
                                voided_at: new Date('2026-12-06T09:10:00.123Z'),
                                void_reason: 'Salah input',
                                created_at: new Date(),
                                updated_at: new Date(),
                            }],
                        };
                    }
                    return { rows: [] };
                },
            });

        const service = createSaleService({
            db: buildVoidMockDb(),
            auditService: {
                recordAuditLog: async (_client, payload) => {
                    capturedAudit = payload;
                },
            },
            idempotencyService: { executeIdempotent: async () => ({}) },
            eventAssignmentService: {
                getActiveAssignmentForSpg: async () => ({}),
                verifyActiveEventAssignmentInTx: async () => ({}),
            },
            priceHistoryService: { resolveProductsPriceBatch: async () => new Map() },
            snackboxService: { resolveSnackboxVersionForDate: async () => ({}) },
        });

        const voided = await service.voidSale({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            saleId: SALE_ID,
            data: { version: 1, void_reason: 'Salah input' },
        });

        assert.equal(voided.status, 'VOID');
        assert.equal(voided.version, 2);
        assert.deepEqual(lockOrder, ['pre_sale', 'events', 'event_periods', 'event_daily_stocks', 'sales_for_update']);
        assert.equal(stockHistoryCalls.length, 2);
        assert.equal(stockHistoryCalls[0].params[0], STOCK_A_ID);
        assert.equal(stockHistoryCalls[0].params[4], 4);
        assert.equal(stockHistoryCalls[0].params[5], 6);
        assert.equal(stockHistoryCalls[0].params[7], 'Salah input');
        assert.equal(stockHistoryCalls[0].params[8], `SALE_VOID:${SALE_ID}`);
        assert.equal(stockHistoryCalls[1].params[0], STOCK_B_ID);
        assert.equal(stockHistoryCalls[1].params[4], 5);
        assert.equal(stockHistoryCalls[1].params[5], 8);
        assert.equal(capturedAudit.action, 'SALE_VOID');
        assert.equal(capturedAudit.reason, 'Salah input');
        assert.equal(JSON.stringify(capturedAudit).includes('Rahasia Pembeli'), false);
        assert.equal(JSON.stringify(capturedAudit).includes('081234567890'), false);
        assert.equal(capturedAudit.beforeData.has_customer_name, true);
        assert.equal(capturedAudit.afterData.stock_adjustments.length, 2);

        // Manual non-event VOID: zero stock_history calls
        let manualStockQueries = 0;
        const origConnect = buildVoidMockDb({ periodId: null });
        origConnect.pool.connect = async () => {
            const inner = await buildVoidMockDb({ periodId: null }).pool.connect();
            return {
                query: async (sql, params) => {
                    if (/stock_history|event_daily_stocks/.test(sql)) manualStockQueries += 1;
                    return inner.query(sql, params);
                },
                release: inner.release,
            };
        };
        const manualServiceChecked = createSaleService({
            db: origConnect,
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: { executeIdempotent: async () => ({}) },
            eventAssignmentService: {
                getActiveAssignmentForSpg: async () => ({}),
                verifyActiveEventAssignmentInTx: async () => ({}),
            },
            priceHistoryService: { resolveProductsPriceBatch: async () => new Map() },
            snackboxService: { resolveSnackboxVersionForDate: async () => ({}) },
        });
        await manualServiceChecked.voidSale({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            saleId: SALE_ID,
            data: { version: 1, void_reason: 'Batal manual' },
        });
        assert.equal(manualStockQueries, 0);

        // Double VOID 409, stale version 409, pre-lookup drift 409 (both expected=locked!=pre and stale)
        for (const scenario of [
            { cfg: { lockedStatus: 'VOID', preVersion: 2, lockedVersion: 2 }, version: 2, msg: /sudah berstatus VOID/i },
            { cfg: { preVersion: 2, lockedVersion: 2 }, version: 1, msg: /berubah oleh proses lain/i },
            { cfg: { preVersion: 1, lockedVersion: 2 }, version: 1, msg: /berubah oleh proses lain/i },
            { cfg: { preVersion: 1, lockedVersion: 2 }, version: 2, msg: /berubah oleh proses lain/i },
        ]) {
            const errService = createSaleService({
                db: buildVoidMockDb(scenario.cfg),
                auditService: { recordAuditLog: async () => {} },
                idempotencyService: { executeIdempotent: async () => ({}) },
                eventAssignmentService: {
                    getActiveAssignmentForSpg: async () => ({}),
                    verifyActiveEventAssignmentInTx: async () => ({}),
                },
                priceHistoryService: { resolveProductsPriceBatch: async () => new Map() },
                snackboxService: { resolveSnackboxVersionForDate: async () => ({}) },
            });
            await assert.rejects(
                () =>
                    errService.voidSale({
                        actorId: OWNER_ID,
                        actorSessionId: SESSION_ID,
                        saleId: SALE_ID,
                        data: { version: scenario.version, void_reason: 'Coba lagi' },
                    }),
                (err) => err instanceof AppError && err.statusCode === 409 && scenario.msg.test(err.message)
            );
        }
    });

    it('updateSale mempertahankan snapshot lama pada koreksi qty saja, menolak ubah waktu POS, melakukan re-lookup saat ubah tanggal backfill & rekonsiliasi stok lintas hari', async () => {
        // 1) POS qty-only: preserves old unit_price/unit_hpp/history ID, never calls priceHistoryService
        let priceLookupCalled = false;
        let capturedStockUpdate;
        let capturedStockHistory;
        let capturedSaleItemUpdate;
        let capturedAudit;

        const posMockDb = createMockDb({
            actorRow: { id: OWNER_ID, role: 'SUPERADMIN', is_active: true, username: 'owner1' },
            handlers: async (sql, params) => {
                if (/FROM public\.sales s[\s\S]*JOIN public\.sales_channels sc[\s\S]*WHERE s\.id = \$1/.test(sql) && !/created_by_username/.test(sql)) {
                    return {
                        rows: [{
                            id: SALE_ID,
                            entry_mode: 'POS',
                            entry_reason: null,
                            channel_id: CHANNEL_ID,
                            channel_kind: 'EVENT',
                            branch_id: null,
                            period_id: PERIOD_ID,
                            event_id: EVENT_ID,
                            transaction_date: '2026-12-06',
                            transaction_at_iso: '2026-12-06T07:00:00.123456Z',
                            timing_basis: 'EXACT',
                            status: 'POSTED',
                            version: 1,
                        }],
                    };
                }
                if (/FROM public\.events[\s\S]*FOR SHARE/.test(sql)) {
                    return { rows: [{ id: EVENT_ID }] };
                }
                if (/FROM public\.event_periods[\s\S]*FOR SHARE/.test(sql)) {
                    return {
                        rows: [{
                            id: PERIOD_ID,
                            event_id: EVENT_ID,
                            starts_at: new Date('2026-12-06T01:00:00Z'),
                            ends_at: new Date('2026-12-06T12:00:00Z'),
                            period_start_wib_date: '2026-12-06',
                            period_end_wib_date: '2026-12-06',
                            not_started_yet: false,
                            has_ended: false,
                            today_wib_date: '2026-12-06',
                            instant_not_future: true,
                            instant_inside_period: true,
                            instant_wib_date: '2026-12-06',
                            instant_changed: false,
                        }],
                    };
                }
                if (/FROM public\.sales_channels[\s\S]*FOR SHARE/.test(sql)) {
                    return { rows: [{ id: CHANNEL_ID, name: 'Event', channel_kind: 'EVENT', is_active: true }] };
                }
                if (/FROM public\.products[\s\S]*FOR SHARE/.test(sql)) {
                    return {
                        rows: [{ id: PRODUCT_A, name: 'Roti A', is_active: false, can_sell_individually: true }],
                    };
                }
                if (/FROM public\.event_daily_stocks[\s\S]*FOR UPDATE/.test(sql)) {
                    return {
                        rows: [{
                            id: STOCK_A_ID,
                            period_id: PERIOD_ID,
                            stock_date: '2026-12-06',
                            product_id: PRODUCT_A,
                            initial_stock: 10,
                            real_time_stock: 5,
                            version: 2,
                        }],
                    };
                }
                if (/FROM public\.sales[\s\S]*WHERE id = \$1[\s\S]*FOR UPDATE/.test(sql)) {
                    return {
                        rows: [{
                            id: SALE_ID,
                            entry_mode: 'POS',
                            entry_reason: null,
                            channel_id: CHANNEL_ID,
                            branch_id: null,
                            period_id: PERIOD_ID,
                            transaction_date: '2026-12-06',
                            transaction_at: new Date('2026-12-06T07:00:00.123Z'),
                            transaction_at_iso: '2026-12-06T07:00:00.123456Z',
                            timing_basis: 'EXACT',
                            payment_method: 'TUNAI',
                            customer_name: 'Siti PII',
                            customer_whatsapp: '+628123456789',
                            total_amount: '20000.00',
                            status: 'POSTED',
                            version: 1,
                            created_by: SPG_ID,
                            voided_by: null,
                            voided_at: null,
                            voided_at_iso: null,
                            void_reason: null,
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
                            snackbox_id: null,
                            snackbox_name: null,
                            quantity: 2,
                            unit_price: '10000.00',
                            unit_hpp: '5000.00',
                            packaging_cost_per_package: '0.00',
                            subtotal: '20000.00',
                            hpp_total: '10000.00',
                            product_price_history_id: PH_A_ID,
                            snackbox_version_id: null,
                            composition_basis: null,
                            hpp_basis: 'HISTORY_EXACT',
                        }],
                    };
                }
                if (/UPDATE public\.event_daily_stocks/.test(sql)) {
                    capturedStockUpdate = params;
                    return { rows: [] };
                }
                if (/INSERT INTO public\.stock_history/.test(sql)) {
                    capturedStockHistory = params;
                    return { rows: [] };
                }
                if (/UPDATE public\.sales[\s\S]*SET entry_reason/.test(sql)) {
                    return {
                        rows: [{
                            id: SALE_ID,
                            entry_mode: 'POS',
                            entry_reason: null,
                            channel_id: CHANNEL_ID,
                            branch_id: null,
                            period_id: PERIOD_ID,
                            transaction_date: '2026-12-06',
                            transaction_at_iso: '2026-12-06T07:00:00.123456Z',
                            timing_basis: 'EXACT',
                            payment_method: 'TUNAI',
                            customer_name: 'Siti PII',
                            customer_whatsapp: '+628123456789',
                            total_amount: '40000.00',
                            status: 'POSTED',
                            version: 2,
                            voided_by: null,
                            voided_at: null,
                            void_reason: null,
                        }],
                    };
                }
                if (/UPDATE public\.sale_items/.test(sql)) {
                    capturedSaleItemUpdate = params;
                    return { rows: [] };
                }
                if (/created_by_username[\s\S]*FROM public\.sales s/.test(sql)) {
                    return {
                        rows: [{
                            id: SALE_ID,
                            entry_mode: 'POS',
                            entry_reason: null,
                            channel_id: CHANNEL_ID,
                            channel_name: 'Event',
                            channel_kind: 'EVENT',
                            branch_id: null,
                            branch_name: null,
                            branch_code: null,
                            partner_id: null,
                            partner_name: null,
                            period_id: PERIOD_ID,
                            event_id: EVENT_ID,
                            event_name: 'Expo',
                            period_location: 'Mall',
                            transaction_date: '2026-12-06',
                            transaction_at: new Date('2026-12-06T07:00:00Z'),
                            timing_basis: 'EXACT',
                            payment_method: 'TUNAI',
                            customer_name: 'Siti PII',
                            customer_whatsapp: '+628123456789',
                            total_amount: '40000.00',
                            status: 'POSTED',
                            version: 2,
                            created_by: SPG_ID,
                            created_by_username: 'spg1',
                            voided_by: null,
                            voided_by_username: null,
                            voided_at: null,
                            void_reason: null,
                            created_at: new Date(),
                            updated_at: new Date(),
                        }],
                    };
                }
                return { rows: [] };
            },
        });

        const posService = createSaleService({
            db: posMockDb,
            auditService: {
                recordAuditLog: async (_client, payload) => {
                    capturedAudit = payload;
                },
            },
            idempotencyService: { executeIdempotent: async () => ({}) },
            eventAssignmentService: {
                getActiveAssignmentForSpg: async () => ({}),
                verifyActiveEventAssignmentInTx: async () => ({}),
            },
            priceHistoryService: {
                resolveProductsPriceBatch: async () => {
                    priceLookupCalled = true;
                    return new Map();
                },
            },
            snackboxService: { resolveSnackboxVersionForDate: async () => ({}) },
        });

        const updatedPos = await posService.updateSale({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            saleId: SALE_ID,
            data: {
                version: 1,
                reason: 'Tambah qty POS setelah verifikasi',
                items: [{ id: SALE_ITEM_A_ID, product_id: PRODUCT_A, quantity: 4 }],
            },
        });

        assert.equal(updatedPos.version, 2);
        assert.equal(priceLookupCalled, false);
        assert.equal(capturedSaleItemUpdate[0], SALE_ITEM_A_ID);
        assert.equal(capturedSaleItemUpdate[3], 4);
        assert.equal(capturedSaleItemUpdate[4], '10000.00');
        assert.equal(capturedSaleItemUpdate[5], '5000.00');
        assert.equal(capturedSaleItemUpdate[9], PH_A_ID);
        assert.equal(capturedStockUpdate[0], 3); // availableAfter: 5 + (2 - 4) = 3
        assert.equal(capturedStockHistory[8], `SALE_CORRECTION:${SALE_ID}:v2`);
        assert.equal(JSON.stringify(capturedAudit).includes('Siti PII'), false);
        assert.equal(JSON.stringify(capturedAudit).includes('08123456789'), false);

        // Reject changing POS date
        await assert.rejects(
            () =>
                posService.updateSale({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    saleId: SALE_ID,
                    data: { version: 1, reason: 'Ubah tanggal POS', transaction_date: '2026-12-05' },
                }),
            (err) => err instanceof AppError && err.statusCode === 400 && /POS tidak dapat diubah/i.test(err.message)
        );

        // 2) No-op detection (400)
        await assert.rejects(
            () =>
                posService.updateSale({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    saleId: SALE_ID,
                    data: { version: 1, reason: 'Kirim nilai identik', payment_method: 'TUNAI' },
                }),
            (err) => err instanceof AppError && err.statusCode === 400 && /Tidak ada perubahan/i.test(err.message)
        );
    });

    it('updateSale backfill lintas hari merekonsiliasi stok 2 tanggal, menjaga batas BigInt 18,2, dan menolak koreksi pada penjualan VOID / version konflik', async () => {
        const stockHistoryParams = [];
        const stockUpdates = [];
        let priceLookupParams = null;

        const buildBackfillMockDb = ({
            lockedStatus = 'POSTED',
            preVersion = 1,
            lockedVersion = 1,
        } = {}) =>
            createMockDb({
                actorRow: { id: OWNER_ID, role: 'SUPERADMIN', is_active: true, username: 'owner1' },
                handlers: async (sql, params) => {
                    if (/FROM public\.sales s[\s\S]*JOIN public\.sales_channels sc[\s\S]*WHERE s\.id = \$1/.test(sql) && !/created_by_username/.test(sql)) {
                        return {
                            rows: [{
                                id: SALE_ID,
                                entry_mode: 'OWNER_EVENT_BACKFILL',
                                entry_reason: 'Terlewat hari 1',
                                channel_id: CHANNEL_ID,
                                channel_kind: 'EVENT',
                                branch_id: null,
                                period_id: PERIOD_ID,
                                event_id: EVENT_ID,
                                transaction_date: '2026-12-04',
                                transaction_at_iso: null,
                                timing_basis: 'DATE_ONLY',
                                status: lockedStatus,
                                version: preVersion,
                            }],
                        };
                    }
                    if (/FROM public\.events[\s\S]*FOR SHARE/.test(sql)) {
                        return { rows: [{ id: EVENT_ID }] };
                    }
                    if (/FROM public\.event_periods[\s\S]*FOR SHARE/.test(sql)) {
                        return {
                            rows: [{
                                id: PERIOD_ID,
                                event_id: EVENT_ID,
                                starts_at: new Date('2026-12-04T01:00:00Z'),
                                ends_at: new Date('2026-12-05T12:00:00Z'),
                                period_start_wib_date: '2026-12-04',
                                period_end_wib_date: '2026-12-05',
                                not_started_yet: false,
                                has_ended: true,
                                today_wib_date: '2026-12-06',
                                instant_not_future: null,
                                instant_inside_period: null,
                                instant_wib_date: null,
                                instant_changed: false,
                            }],
                        };
                    }
                    if (/FROM public\.sales_channels[\s\S]*FOR SHARE/.test(sql)) {
                        return { rows: [{ id: CHANNEL_ID, name: 'Event', channel_kind: 'EVENT', is_active: true }] };
                    }
                    if (/FROM public\.products[\s\S]*FOR SHARE/.test(sql)) {
                        return {
                            rows: [{ id: PRODUCT_A, name: 'Roti A', is_active: true, can_sell_individually: true }],
                        };
                    }
                    if (/FROM public\.event_daily_stocks[\s\S]*FOR UPDATE/.test(sql)) {
                        return {
                            rows: [
                                {
                                    id: STOCK_A_ID,
                                    period_id: PERIOD_ID,
                                    stock_date: '2026-12-04',
                                    product_id: PRODUCT_A,
                                    initial_stock: 10,
                                    real_time_stock: 4,
                                    version: 2,
                                },
                                {
                                    id: STOCK_B_ID,
                                    period_id: PERIOD_ID,
                                    stock_date: '2026-12-05',
                                    product_id: PRODUCT_A,
                                    initial_stock: 10,
                                    real_time_stock: 9,
                                    version: 1,
                                },
                            ],
                        };
                    }
                    if (/FROM public\.sales[\s\S]*WHERE id = \$1[\s\S]*FOR UPDATE/.test(sql)) {
                        return {
                            rows: [{
                                id: SALE_ID,
                                entry_mode: 'OWNER_EVENT_BACKFILL',
                                entry_reason: 'Terlewat hari 1',
                                channel_id: CHANNEL_ID,
                                branch_id: null,
                                period_id: PERIOD_ID,
                                transaction_date: '2026-12-04',
                                transaction_at: null,
                                transaction_at_iso: null,
                                timing_basis: 'DATE_ONLY',
                                payment_method: 'TUNAI',
                                customer_name: null,
                                customer_whatsapp: null,
                                total_amount: '20000.00',
                                status: lockedStatus,
                                version: lockedVersion,
                                created_by: OWNER_ID,
                                voided_by: null,
                                voided_at: null,
                                voided_at_iso: null,
                                void_reason: null,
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
                                snackbox_id: null,
                                snackbox_name: null,
                                quantity: 2,
                                unit_price: '10000.00',
                                unit_hpp: '5000.00',
                                packaging_cost_per_package: '0.00',
                                subtotal: '20000.00',
                                hpp_total: '10000.00',
                                product_price_history_id: PH_A_ID,
                                snackbox_version_id: null,
                                composition_basis: null,
                                hpp_basis: 'HISTORY_DATE',
                            }],
                        };
                    }
                    if (/UPDATE public\.event_daily_stocks/.test(sql)) {
                        stockUpdates.push(params);
                        return { rows: [] };
                    }
                    if (/INSERT INTO public\.stock_history/.test(sql)) {
                        stockHistoryParams.push(params);
                        return { rows: [] };
                    }
                    if (/UPDATE public\.sales[\s\S]*SET entry_reason/.test(sql)) {
                        return {
                            rows: [{
                                id: SALE_ID,
                                entry_mode: 'OWNER_EVENT_BACKFILL',
                                entry_reason: 'Terlewat hari 1',
                                channel_id: CHANNEL_ID,
                                branch_id: null,
                                period_id: PERIOD_ID,
                                transaction_date: '2026-12-05',
                                transaction_at_iso: null,
                                timing_basis: 'DATE_ONLY',
                                payment_method: 'TUNAI',
                                customer_name: null,
                                customer_whatsapp: null,
                                total_amount: '30000.00',
                                status: 'POSTED',
                                version: 2,
                                voided_by: null,
                                voided_at: null,
                                void_reason: null,
                            }],
                        };
                    }
                    if (/created_by_username[\s\S]*FROM public\.sales s/.test(sql)) {
                        return {
                            rows: [{
                                id: SALE_ID,
                                entry_mode: 'OWNER_EVENT_BACKFILL',
                                entry_reason: 'Terlewat hari 1',
                                channel_id: CHANNEL_ID,
                                channel_name: 'Event',
                                channel_kind: 'EVENT',
                                branch_id: null,
                                branch_name: null,
                                branch_code: null,
                                partner_id: null,
                                partner_name: null,
                                period_id: PERIOD_ID,
                                event_id: EVENT_ID,
                                event_name: 'Expo',
                                period_location: 'Mall',
                                transaction_date: '2026-12-05',
                                transaction_at: null,
                                timing_basis: 'DATE_ONLY',
                                payment_method: 'TUNAI',
                                customer_name: null,
                                customer_whatsapp: null,
                                total_amount: '30000.00',
                                status: 'POSTED',
                                version: 2,
                                created_by: OWNER_ID,
                                created_by_username: 'owner1',
                                voided_by: null,
                                voided_by_username: null,
                                voided_at: null,
                                void_reason: null,
                                created_at: new Date(),
                                updated_at: new Date(),
                            }],
                        };
                    }
                    return { rows: [] };
                },
            });

        const service = createSaleService({
            db: buildBackfillMockDb(),
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: { executeIdempotent: async () => ({}) },
            eventAssignmentService: {
                getActiveAssignmentForSpg: async () => ({}),
                verifyActiveEventAssignmentInTx: async () => ({}),
            },
            priceHistoryService: {
                resolveProductsPriceBatch: async (_client, opts) => {
                    priceLookupParams = opts;
                    return new Map([
                        [
                            PRODUCT_A,
                            {
                                retail_price: '15000.00',
                                hpp: '7000.00',
                                price_history_id: PH_B_ID,
                                hpp_basis: 'HISTORY_DATE',
                            },
                        ],
                    ]);
                },
            },
            snackboxService: { resolveSnackboxVersionForDate: async () => ({}) },
        });

        const updated = await service.updateSale({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            saleId: SALE_ID,
            data: {
                version: 1,
                reason: 'Pindah tanggal backfill ke hari 2',
                transaction_date: '2026-12-05',
            },
        });

        assert.equal(updated.transaction_date, '2026-12-05');
        assert.equal(priceLookupParams.businessDate, '2026-12-05');
        assert.equal(stockUpdates.length, 2);
        assert.deepEqual(stockUpdates[0], [6, STOCK_A_ID]); // 4 + 2 = 6 restored on 2026-12-04
        assert.deepEqual(stockUpdates[1], [7, STOCK_B_ID]); // 9 - 2 = 7 deducted on 2026-12-05
        assert.equal(stockHistoryParams[0][8], `SALE_CORRECTION:${SALE_ID}:v2`);
        assert.equal(stockHistoryParams[1][8], `SALE_CORRECTION:${SALE_ID}:v2`);

        // Overflow check (15,2 * qty > 18,2)
        const overflowService = createSaleService({
            db: buildBackfillMockDb(),
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: { executeIdempotent: async () => ({}) },
            eventAssignmentService: {
                getActiveAssignmentForSpg: async () => ({}),
                verifyActiveEventAssignmentInTx: async () => ({}),
            },
            priceHistoryService: {
                resolveProductsPriceBatch: async () =>
                    new Map([
                        [
                            PRODUCT_A,
                            {
                                retail_price: '9999999999999.99',
                                hpp: '1.00',
                                price_history_id: PH_B_ID,
                                hpp_basis: 'HISTORY_DATE',
                            },
                        ],
                    ]),
            },
            snackboxService: { resolveSnackboxVersionForDate: async () => ({}) },
        });
        await assert.rejects(
            () =>
                overflowService.updateSale({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    saleId: SALE_ID,
                    data: {
                        version: 1,
                        reason: 'Tes overflow',
                        transaction_date: '2026-12-05',
                        items: [{ id: SALE_ITEM_A_ID, product_id: PRODUCT_A, quantity: 2000 }],
                    },
                }),
            (err) => err instanceof AppError && err.statusCode === 400 && /melebihi batas maksimum/i.test(err.message)
        );

        // Reject VOID sale edit & version drift (including expectedVersion === lockedVersion !== preVersion)
        for (const scenario of [
            { cfg: { lockedStatus: 'VOID', preVersion: 2, lockedVersion: 2 }, version: 2, msg: /sudah berstatus VOID/i },
            { cfg: { preVersion: 1, lockedVersion: 2 }, version: 1, msg: /berubah oleh proses lain/i },
            { cfg: { preVersion: 1, lockedVersion: 2 }, version: 2, msg: /berubah oleh proses lain/i },
        ]) {
            const errService = createSaleService({
                db: buildBackfillMockDb(scenario.cfg),
                auditService: { recordAuditLog: async () => {} },
                idempotencyService: { executeIdempotent: async () => ({}) },
                eventAssignmentService: {
                    getActiveAssignmentForSpg: async () => ({}),
                    verifyActiveEventAssignmentInTx: async () => ({}),
                },
                priceHistoryService: { resolveProductsPriceBatch: async () => new Map() },
                snackboxService: { resolveSnackboxVersionForDate: async () => ({}) },
            });
            await assert.rejects(
                () =>
                    errService.updateSale({
                        actorId: OWNER_ID,
                        actorSessionId: SESSION_ID,
                        saleId: SALE_ID,
                        data: { version: scenario.version, reason: 'Koreksi', payment_method: 'QRIS' },
                    }),
                (err) => err instanceof AppError && err.statusCode === 409 && scenario.msg.test(err.message)
            );
        }
    });

    it('createManualSale mengizinkan override manual unit_price dan unit_hpp, menandai hpp_basis=MANUAL_OVERRIDE, dan mencatat master vs override ke audit_logs', async () => {
        const CHANNEL_DIRECT = '00000000-0000-4000-8000-000000000077';
        const insertedSaleItems = [];
        const insertedSales = [];
        const auditLogs = [];

        const mockClient = {
            query: async (sql, params) => {
                if (/FROM public\.user_sessions/.test(sql) || /FROM public\.users/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: OWNER_ID,
                                username: 'owner1',
                                role: 'SUPERADMIN',
                                is_active: true,
                                session_id: SESSION_ID,
                                user_id: OWNER_ID,
                                revoked_at: null,
                                is_expired: false,
                                is_unexpired: true,
                            },
                        ],
                    };
                }
                if (/today_wib_date/.test(sql)) {
                    return { rows: [{ today_wib_date: '2026-12-24' }] };
                }
                if (/FROM public\.sales_channels/.test(sql)) {
                    return { rows: [{ id: CHANNEL_DIRECT, name: 'WhatsApp / B2B', channel_kind: 'DIRECT', is_active: true }] };
                }
                if (/FROM public\.products/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: PRODUCT_A,
                                name: 'Abon Ayam Sweet Bread',
                                is_active: true,
                                can_sell_individually: true,
                            },
                        ],
                    };
                }
                if (/INSERT INTO public\.sales\b/.test(sql)) {
                    insertedSales.push(params);
                    return {
                        rows: [
                            {
                                id: SALE_ID,
                                entry_mode: 'OWNER_MANUAL',
                                channel_id: CHANNEL_DIRECT,
                                branch_id: null,
                                period_id: null,
                                transaction_date: '2026-12-24',
                                transaction_at: null,
                                timing_basis: 'DATE_ONLY',
                                payment_method: 'TRANSFER',
                                customer_name: 'Riz',
                                customer_whatsapp: null,
                                total_amount: params[11],
                                status: 'POSTED',
                                version: '1',
                                created_by: OWNER_ID,
                                voided_by: null,
                                voided_at: null,
                                void_reason: null,
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                if (/INSERT INTO public\.sale_items\b/.test(sql)) {
                    insertedSaleItems.push(params);
                    return { rows: [{ id: SALE_ITEM_A_ID }] };
                }
                return { rows: [] };
            },
            release: () => {},
        };

        const service = createSaleService({
            db: {
                pool: { connect: async () => mockClient },
                query: mockClient.query,
            },
            auditService: {
                recordAuditLog: async (_client, entry) => {
                    auditLogs.push(entry);
                },
            },
            idempotencyService: {
                executeIdempotent: async ({ authorize, execute }) => {
                    if (authorize) await authorize(mockClient);
                    return {
                        replayed: false,
                        statusCode: 201,
                        responseBody: await execute(mockClient),
                    };
                },
            },
            eventAssignmentService: {
                getActiveAssignmentForSpg: async () => ({}),
                verifyActiveEventAssignmentInTx: async () => ({}),
            },
            priceHistoryService: {
                resolveProductsPriceBatch: async () =>
                    new Map([
                        [
                            PRODUCT_A,
                            {
                                retail_price: '13800.00',
                                hpp: '4000.00',
                                price_history_id: PH_B_ID,
                                hpp_basis: 'HISTORY_DATE',
                            },
                        ],
                    ]),
            },
            snackboxService: { resolveSnackboxVersionForDate: async () => ({}) },
        });

        await service.createManualSale({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            idempotencyKey: 'idem-override-hpp-1',
            data: {
                entry_mode: 'OWNER_MANUAL',
                channel_id: CHANNEL_DIRECT,
                transaction_date: '2026-12-24',
                timing_basis: 'DATE_ONLY',
                payment_method: 'TRANSFER',
                customer_name: 'Riz',
                entry_reason: 'Pesanan khusus topping ekstra',
                items: [{ product_id: PRODUCT_A, quantity: 2, unit_price: 16000, unit_hpp: 5500 }],
            },
        });

        assert.equal(insertedSales.length, 1);
        assert.equal(insertedSaleItems.length, 1);
        // unit_price=16000.00, unit_hpp=5500.00, subtotal=32000.00, hpp_total=11000.00, hpp_basis='MANUAL_OVERRIDE'
        assert.ok(insertedSaleItems[0].includes('16000.00'));
        assert.ok(insertedSaleItems[0].includes('5500.00'));
        assert.ok(insertedSaleItems[0].includes('32000.00'));
        assert.ok(insertedSaleItems[0].includes('11000.00'));
        assert.ok(insertedSaleItems[0].includes('MANUAL_OVERRIDE'));

        assert.equal(auditLogs.length, 1);
        const loggedItem = auditLogs[0].afterData.items[0];
        assert.equal(loggedItem.unit_price, '16000.00');
        assert.equal(loggedItem.unit_hpp, '5500.00');
        assert.equal(loggedItem.master_unit_price, '13800.00');
        assert.equal(loggedItem.master_unit_hpp, '4000.00');
        assert.equal(loggedItem.price_overridden, true);
        assert.equal(loggedItem.hpp_overridden, true);
        assert.equal(loggedItem.hpp_basis, 'MANUAL_OVERRIDE');
    });
});
