const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createFinanceService } = require('../../src/services/finance.service');
const AppError = require('../../src/utils/appError');

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const SESSION_ID = '00000000-0000-4000-8000-000000000002';
const CAT_ID = '00000000-0000-4000-8000-000000000010';
const INACTIVE_CAT_ID = '00000000-0000-4000-8000-000000000011';
const INCOME_ID = '00000000-0000-4000-8000-000000000020';
const EXPENSE_ID = '00000000-0000-4000-8000-000000000030';
const EVENT_ID = '00000000-0000-4000-8000-000000000040';
const PERIOD_ID = '00000000-0000-4000-8000-000000000050';
const BRANCH_ID = '00000000-0000-4000-8000-000000000060';
const PARTNER_ID = '00000000-0000-4000-8000-000000000070';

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

function makePassThroughIdempotency(db) {
    return {
        executeIdempotent: async ({ authorize, execute }) => {
            const client = await db.pool.connect();
            try {
                if (authorize) await authorize(client);
                return await execute(client);
            } finally {
                client.release();
            }
        },
    };
}

describe('finance.service', () => {
    it('createIncome menolak tanggal masa depan WIB, kategori nonaktif, dan memformat 16 digit NUMERIC(18,2)', async () => {
        const mockDb = createMockDb({
            handlers: async (sql, params) => {
                if (/FROM public\.income_categories[\s\S]*FOR SHARE/.test(sql)) {
                    if (params && params[0] === INACTIVE_CAT_ID) {
                        return {
                            rows: [
                                {
                                    id: INACTIVE_CAT_ID,
                                    name: 'Nonaktif',
                                    income_class: 'OTHER_REVENUE',
                                    is_active: false,
                                },
                            ],
                        };
                    }
                    return {
                        rows: [{ id: CAT_ID, name: 'Modal', income_class: 'CAPITAL', is_active: true }],
                    };
                }
                if (/AS today_wib_date/.test(sql)) {
                    return { rows: [{ today_wib_date: '2026-12-06' }] };
                }
                if (/INSERT INTO public\.incomes/.test(sql)) {
                    return { rows: [{ id: INCOME_ID, version: '1' }] };
                }
                if (/FROM public\.incomes i/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: INCOME_ID,
                                category_id: CAT_ID,
                                category_name: 'Modal',
                                income_class: 'CAPITAL',
                                category_is_active: true,
                                transaction_date: '2026-12-06',
                                amount: '9999999999999999.99',
                                payment_method: 'TRANSFER',
                                description: null,
                                status: 'POSTED',
                                version: '1',
                                created_by: OWNER_ID,
                                created_by_username: 'owner1',
                                voided_by: null,
                                voided_by_username: null,
                                voided_at_iso: null,
                                void_reason: null,
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
        });

        const service = createFinanceService({
            db: mockDb,
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: makePassThroughIdempotency(mockDb),
        });

        const created = await service.createIncome({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            idempotencyKey: 'k-1',
            data: {
                category_id: CAT_ID,
                transaction_date: '2026-12-06',
                amount: '9999999999999999.99',
                payment_method: 'TRANSFER',
            },
        });
        assert.equal(created.statusCode, 201);
        assert.equal(created.data.income.amount, '9999999999999999.99');

        await assert.rejects(
            () =>
                service.createIncome({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    idempotencyKey: 'k-future',
                    data: {
                        category_id: CAT_ID,
                        transaction_date: '2026-12-07',
                        amount: '1000.00',
                        payment_method: 'TUNAI',
                    },
                }),
            (err) => err instanceof AppError && err.statusCode === 400 && /hari ini \(WIB\)/.test(err.message)
        );

        await assert.rejects(
            () =>
                service.createIncome({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    idempotencyKey: 'k-inactive-cat',
                    data: {
                        category_id: INACTIVE_CAT_ID,
                        transaction_date: '2026-12-06',
                        amount: '1000.00',
                        payment_method: 'TUNAI',
                    },
                }),
            (err) => err instanceof AppError && err.statusCode === 400 && /tidak aktif/i.test(err.message)
        );
    });

    it('listIncomes & listExpenses mem-parse summary agregat 24 digit numeric(26,2) dengan akurat', async () => {
        const mockDb = createMockDb({
            queryHandler: async (sql) => {
                if (/total_other_revenue/.test(sql)) {
                    return {
                        rows: [
                            {
                                total_transactions: 3,
                                posted_transactions: 2,
                                void_transactions: 1,
                                total_other_revenue: '123456789012345678901234.50',
                                total_capital: '500000.00',
                                total_posted_amount: '123456789012345679401234.50',
                            },
                        ],
                    };
                }
                if (/total_operating_expense/.test(sql)) {
                    return {
                        rows: [
                            {
                                total_transactions: 4,
                                posted_transactions: 3,
                                void_transactions: 1,
                                total_posted_amount: '999999999999999999.99',
                                total_event_expense: '125000.00',
                                total_operating_expense: '500000.00',
                                total_cogs_purchase: '300000.00',
                                total_owner_draw_or_petty_cash: '100000.00',
                                total_unclassified: '999999999999099999.99',
                                unclassified_posted_transactions: 1,
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
        });

        const service = createFinanceService({
            db: mockDb,
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: makePassThroughIdempotency(mockDb),
        });

        const incList = await service.listIncomes({});
        assert.equal(incList.summary.total_other_revenue, '123456789012345678901234.50');
        assert.equal(incList.summary.total_capital, '500000.00');
        assert.equal(incList.summary.void_transactions, 1);

        const expList = await service.listExpenses({});
        assert.equal(expList.summary.total_event_expense, '125000.00');
        assert.equal(expList.summary.total_unclassified, '999999999999099999.99');
        assert.equal(expList.summary.unclassified_posted_transactions, 1);
    });

    it('createExpense & updateExpense mengunci sesuai urutan asiklik global (events -> event_periods -> consignment_branches -> consignment_partners -> expense_categories -> expenses)', async () => {
        const lockOrder = [];
        const mockDb = createMockDb({
            queryHandler: async () => {
                throw new Error('db.query tidak boleh dipanggil sebelum verifyActorInTx');
            },
            handlers: async (sql) => {
                if (/FROM public\.expenses[\s\S]*FOR UPDATE/.test(sql)) {
                    lockOrder.push('expenses');
                    return {
                        rows: [
                            {
                                id: EXPENSE_ID,
                                category_id: CAT_ID,
                                transaction_date: '2026-12-06',
                                amount: '250000.00',
                                payment_method: 'TRANSFER',
                                description: null,
                                period_id: PERIOD_ID,
                                branch_id: null,
                                status: 'POSTED',
                                version: '1',
                                created_by: OWNER_ID,
                                voided_by: null,
                                voided_at_iso: null,
                                void_reason: null,
                            },
                        ],
                    };
                }
                if (/FROM public\.expenses[\s\S]*WHERE id = \$1/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: EXPENSE_ID,
                                category_id: CAT_ID,
                                period_id: PERIOD_ID,
                                branch_id: null,
                                status: 'POSTED',
                                version: '1',
                            },
                        ],
                    };
                }
                if (/FROM public\.events[\s\S]*FOR SHARE/.test(sql)) {
                    lockOrder.push('events');
                    return { rows: [{ id: EVENT_ID, name: 'Expo' }] };
                }
                if (/FROM public\.event_periods[\s\S]*FOR SHARE/.test(sql)) {
                    lockOrder.push('event_periods');
                    return { rows: [{ id: PERIOD_ID, event_id: EVENT_ID }] };
                }
                if (/FROM public\.event_periods/.test(sql)) {
                    return { rows: [{ id: PERIOD_ID, event_id: EVENT_ID }] };
                }
                if (/FROM public\.consignment_branches[\s\S]*FOR SHARE/.test(sql)) {
                    lockOrder.push('consignment_branches');
                    return { rows: [{ id: BRANCH_ID, partner_id: PARTNER_ID, name: 'Cabang A', is_active: true }] };
                }
                if (/FROM public\.consignment_partners[\s\S]*FOR SHARE/.test(sql)) {
                    lockOrder.push('consignment_partners');
                    return { rows: [{ id: PARTNER_ID, name: 'Mitra A', is_active: true }] };
                }
                if (/FROM public\.expense_categories[\s\S]*FOR SHARE/.test(sql)) {
                    lockOrder.push('expense_categories');
                    return { rows: [{ id: CAT_ID, name: 'Sewa', report_treatment: 'OPERATING_EXPENSE', is_active: true }] };
                }
                if (/INSERT INTO public\.expenses/.test(sql)) {
                    return { rows: [{ id: EXPENSE_ID, version: '1' }] };
                }
                if (/AS today_wib_date/.test(sql)) {
                    return { rows: [{ today_wib_date: '2026-12-06' }] };
                }
                if (/FROM public\.expenses e/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: EXPENSE_ID,
                                category_id: CAT_ID,
                                category_name: 'Sewa',
                                category_report_treatment: 'OPERATING_EXPENSE',
                                category_is_active: true,
                                period_id: null,
                                event_id: null,
                                event_name: null,
                                period_location: null,
                                branch_id: BRANCH_ID,
                                branch_name: 'Cabang A',
                                partner_id: PARTNER_ID,
                                partner_name: 'Mitra A',
                                transaction_date: '2026-12-06',
                                amount: '250000.00',
                                payment_method: 'TRANSFER',
                                description: null,
                                status: 'POSTED',
                                version: '2',
                                created_by: OWNER_ID,
                                created_by_username: 'owner1',
                                voided_by: null,
                                voided_by_username: null,
                                voided_at_iso: null,
                                void_reason: null,
                                created_at: new Date(),
                                updated_at: new Date(),
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
        });

        const service = createFinanceService({
            db: mockDb,
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: makePassThroughIdempotency(mockDb),
        });

        const createdEventExp = await service.createExpense({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            idempotencyKey: 'k-exp-event',
            data: {
                category_id: CAT_ID,
                transaction_date: '2026-12-06',
                amount: '250000.00',
                payment_method: 'TRANSFER',
                period_id: PERIOD_ID,
            },
        });
        assert.equal(createdEventExp.statusCode, 201);
        assert.deepEqual(lockOrder, ['events', 'event_periods', 'expense_categories']);

        lockOrder.length = 0;
        const createdBranchExp = await service.createExpense({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            idempotencyKey: 'k-exp-branch',
            data: {
                category_id: CAT_ID,
                transaction_date: '2026-12-06',
                amount: '250000.00',
                payment_method: 'TRANSFER',
                branch_id: BRANCH_ID,
            },
        });
        assert.equal(createdBranchExp.statusCode, 201);
        assert.deepEqual(lockOrder, [
            'consignment_branches',
            'consignment_partners',
            'expense_categories',
        ]);

        lockOrder.length = 0;
        const updated = await service.updateExpense({
            actorId: OWNER_ID,
            actorSessionId: SESSION_ID,
            expenseId: EXPENSE_ID,
            data: {
                version: 1,
                reason: 'Salah kaitkan ke event, seharusnya cabang',
                period_id: null,
                branch_id: BRANCH_ID,
            },
        });

        assert.equal(updated.scope, 'CONSIGNMENT');
        assert.equal(updated.version, 2);
        assert.deepEqual(lockOrder, [
            'events',
            'event_periods',
            'consignment_branches',
            'consignment_partners',
            'expense_categories',
            'expenses',
        ]);
    });

    it('updateIncome, voidIncome, updateExpense, voidExpense menguji kedua sisi version drift guard (preVersion != lockedVersion) & status VOID 409', async () => {
        const buildDriftDb = ({ table, preVersion, lockedVersion, lockedStatus = 'POSTED' }) =>
            createMockDb({
                queryHandler: async () => {
                    throw new Error('db.query tidak boleh dipanggil sebelum verifyActorInTx');
                },
                handlers: async (sql) => {
                    if (sql.includes(`FROM public.${table}`) && /FOR UPDATE/.test(sql)) {
                        return {
                            rows: [
                                {
                                    id: table === 'incomes' ? INCOME_ID : EXPENSE_ID,
                                    category_id: CAT_ID,
                                    transaction_date: '2026-12-06',
                                    amount: '10000.00',
                                    payment_method: 'TUNAI',
                                    description: null,
                                    period_id: null,
                                    branch_id: null,
                                    status: lockedStatus,
                                    version: String(lockedVersion),
                                    created_by: OWNER_ID,
                                    voided_by: null,
                                    voided_at_iso: null,
                                    void_reason: null,
                                },
                            ],
                        };
                    }
                    if (sql.includes(`FROM public.${table}`) && /WHERE id = \$1/.test(sql)) {
                        return {
                            rows: [
                                {
                                    id: table === 'incomes' ? INCOME_ID : EXPENSE_ID,
                                    category_id: CAT_ID,
                                    period_id: null,
                                    branch_id: null,
                                    status: 'POSTED',
                                    version: String(preVersion),
                                },
                            ],
                        };
                    }
                    if (/FOR SHARE/.test(sql)) {
                        return {
                            rows: [
                                {
                                    id: CAT_ID,
                                    name: 'Kat',
                                    income_class: 'OTHER_REVENUE',
                                    report_treatment: null,
                                    is_active: true,
                                },
                            ],
                        };
                    }
                    return { rows: [] };
                },
            });

        for (const table of ['incomes', 'expenses']) {
            for (const cfg of [
                { preVersion: 1, lockedVersion: 2, version: 1, status: 'POSTED', msg: /berubah oleh proses lain/ },
                { preVersion: 1, lockedVersion: 2, version: 2, status: 'POSTED', msg: /berubah oleh proses lain/ },
                { preVersion: 1, lockedVersion: 1, version: 1, status: 'VOID', msg: /sudah berstatus VOID/ },
            ]) {
                const db = buildDriftDb({
                    table,
                    preVersion: cfg.preVersion,
                    lockedVersion: cfg.lockedVersion,
                    lockedStatus: cfg.status,
                });
                const service = createFinanceService({
                    db,
                    auditService: { recordAuditLog: async () => {} },
                    idempotencyService: makePassThroughIdempotency(db),
                });

                if (table === 'incomes') {
                    await assert.rejects(
                        () =>
                            service.updateIncome({
                                actorId: OWNER_ID,
                                actorSessionId: SESSION_ID,
                                incomeId: INCOME_ID,
                                data: { version: cfg.version, reason: 'Koreksi', amount: '20000.00' },
                            }),
                        (err) => err instanceof AppError && err.statusCode === 409 && cfg.msg.test(err.message)
                    );
                    await assert.rejects(
                        () =>
                            service.voidIncome({
                                actorId: OWNER_ID,
                                actorSessionId: SESSION_ID,
                                incomeId: INCOME_ID,
                                data: { version: cfg.version, void_reason: 'Batal' },
                            }),
                        (err) => err instanceof AppError && err.statusCode === 409 && cfg.msg.test(err.message)
                    );
                } else {
                    await assert.rejects(
                        () =>
                            service.updateExpense({
                                actorId: OWNER_ID,
                                actorSessionId: SESSION_ID,
                                expenseId: EXPENSE_ID,
                                data: { version: cfg.version, reason: 'Koreksi', amount: '20000.00' },
                            }),
                        (err) => err instanceof AppError && err.statusCode === 409 && cfg.msg.test(err.message)
                    );
                    await assert.rejects(
                        () =>
                            service.voidExpense({
                                actorId: OWNER_ID,
                                actorSessionId: SESSION_ID,
                                expenseId: EXPENSE_ID,
                                data: { version: cfg.version, void_reason: 'Batal' },
                            }),
                        (err) => err instanceof AppError && err.statusCode === 409 && cfg.msg.test(err.message)
                    );
                }
            }
        }
    });

    it('M1: update/void melakukan verifyActorInTx sebelum menyentuh tabel keuangan dan stale version mendahului 404 period_id', async () => {
        for (const scenario of [
            {
                actorRow: { id: OWNER_ID, role: 'ADMIN', is_active: true, username: 'admin1' },
                expectedStatus: 403,
            },
            {
                actorRow: null,
                expectedStatus: 401,
            },
        ]) {
            let dbQueryCalls = 0;
            let financeHandlerCalls = 0;
            const db = createMockDb({
                actorRow: scenario.actorRow,
                queryHandler: async () => {
                    dbQueryCalls += 1;
                    return { rows: [] };
                },
                handlers: async () => {
                    financeHandlerCalls += 1;
                    return { rows: [] };
                },
            });
            const service = createFinanceService({
                db,
                auditService: { recordAuditLog: async () => {} },
                idempotencyService: makePassThroughIdempotency(db),
            });

            await assert.rejects(
                () =>
                    service.updateIncome({
                        actorId: OWNER_ID,
                        actorSessionId: SESSION_ID,
                        incomeId: INCOME_ID,
                        data: { version: 1, reason: 'Koreksi', amount: '1000.00' },
                    }),
                (err) => err instanceof AppError && err.statusCode === scenario.expectedStatus
            );
            await assert.rejects(
                () =>
                    service.voidIncome({
                        actorId: OWNER_ID,
                        actorSessionId: SESSION_ID,
                        incomeId: INCOME_ID,
                        data: { version: 1, void_reason: 'Batal' },
                    }),
                (err) => err instanceof AppError && err.statusCode === scenario.expectedStatus
            );
            await assert.rejects(
                () =>
                    service.updateExpense({
                        actorId: OWNER_ID,
                        actorSessionId: SESSION_ID,
                        expenseId: EXPENSE_ID,
                        data: { version: 1, reason: 'Koreksi', amount: '1000.00' },
                    }),
                (err) => err instanceof AppError && err.statusCode === scenario.expectedStatus
            );
            await assert.rejects(
                () =>
                    service.voidExpense({
                        actorId: OWNER_ID,
                        actorSessionId: SESSION_ID,
                        expenseId: EXPENSE_ID,
                        data: { version: 1, void_reason: 'Batal' },
                    }),
                (err) => err instanceof AppError && err.statusCode === scenario.expectedStatus
            );

            assert.equal(dbQueryCalls, 0);
            assert.equal(financeHandlerCalls, 0);
        }

        // Stale version (1 vs DB 2) + missing requested period_id -> must throw 409, not 404
        const staleDb = createMockDb({
            queryHandler: async () => {
                throw new Error('db.query tidak boleh dipanggil pada updateExpense');
            },
            handlers: async (sql) => {
                if (/FROM public\.expenses[\s\S]*FOR UPDATE/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: EXPENSE_ID,
                                category_id: CAT_ID,
                                transaction_date: '2026-12-06',
                                amount: '10000.00',
                                payment_method: 'TUNAI',
                                description: null,
                                period_id: null,
                                branch_id: null,
                                status: 'POSTED',
                                version: '2',
                                created_by: OWNER_ID,
                                voided_by: null,
                                voided_at_iso: null,
                                void_reason: null,
                            },
                        ],
                    };
                }
                if (/FROM public\.expenses[\s\S]*WHERE id = \$1/.test(sql)) {
                    return {
                        rows: [
                            {
                                id: EXPENSE_ID,
                                category_id: CAT_ID,
                                period_id: null,
                                branch_id: null,
                                status: 'POSTED',
                                version: '2',
                            },
                        ],
                    };
                }
                if (/FROM public\.event_periods/.test(sql)) {
                    return { rows: [] };
                }
                if (/FROM public\.expense_categories[\s\S]*FOR SHARE/.test(sql)) {
                    return {
                        rows: [{ id: CAT_ID, name: 'Sewa', report_treatment: 'OPERATING_EXPENSE', is_active: true }],
                    };
                }
                return { rows: [] };
            },
        });
        const staleService = createFinanceService({
            db: staleDb,
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: makePassThroughIdempotency(staleDb),
        });
        await assert.rejects(
            () =>
                staleService.updateExpense({
                    actorId: OWNER_ID,
                    actorSessionId: SESSION_ID,
                    expenseId: EXPENSE_ID,
                    data: {
                        version: 1,
                        reason: 'Pindah periode',
                        period_id: '00000000-0000-4000-8000-000000000099',
                    },
                }),
            (err) => err instanceof AppError && err.statusCode === 409 && /berubah oleh proses lain/.test(err.message)
        );
    });

    it('m1: listIncomes & listExpenses memakai output trimmed normalizeWibDate untuk validasi range dan query params', async () => {
        const capturedParams = [];
        const db = createMockDb({
            queryHandler: async (sql, params) => {
                capturedParams.push({ sql, params });
                if (/COUNT\(\*\)::int AS total_transactions/.test(sql)) {
                    return {
                        rows: [
                            {
                                total_transactions: 0,
                                posted_transactions: 0,
                                void_transactions: 0,
                                total_other_revenue: '0.00',
                                total_capital: '0.00',
                                total_posted_amount: '0.00',
                                total_operating_expense: '0.00',
                                total_cogs_purchase: '0.00',
                                total_owner_draw_or_petty_cash: '0.00',
                                total_unclassified: '0.00',
                                unclassified_posted_transactions: 0,
                            },
                        ],
                    };
                }
                return { rows: [] };
            },
        });
        const service = createFinanceService({
            db,
            auditService: { recordAuditLog: async () => {} },
            idempotencyService: makePassThroughIdempotency(db),
        });

        await assert.rejects(
            () => service.listIncomes({ fromDate: ' 2026-12-10 ', toDate: '2026-12-01' }),
            (err) =>
                err instanceof AppError &&
                err.statusCode === 400 &&
                /from_date tidak boleh melebihi to_date/i.test(err.message)
        );
        await assert.rejects(
            () => service.listExpenses({ fromDate: ' 2026-12-10 ', toDate: '2026-12-01' }),
            (err) =>
                err instanceof AppError &&
                err.statusCode === 400 &&
                /from_date tidak boleh melebihi to_date/i.test(err.message)
        );

        await service.listIncomes({ fromDate: ' 2026-12-01 ', toDate: ' 2026-12-05 ' });
        await service.listExpenses({ fromDate: ' 2026-12-01 ', toDate: ' 2026-12-05 ' });
        assert.equal(capturedParams.length, 4);
        for (const call of capturedParams) {
            assert.deepEqual(call.params.slice(0, 2), ['2026-12-01', '2026-12-05']);
        }
    });
});
