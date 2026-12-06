const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { signedCentsToMoney } = require('../../src/utils/money.util');
const {
    createReportService,
    calculatePercent,
    determineExpenseScope,
} = require('../../src/services/report.service');

describe('report.service & money signed helper (unit)', () => {
    it('signedCentsToMoney dan calculatePercent menjaga presisi BigInt dan tanpa -0.00', () => {
        assert.equal(signedCentsToMoney(0n), '0.00');
        assert.equal(signedCentsToMoney(12345n), '123.45');
        assert.equal(signedCentsToMoney(-12345n), '-123.45');
        assert.equal(signedCentsToMoney(-99999999999999999999n), '-999999999999999999.99');
        assert.throws(() => signedCentsToMoney(100), (err) => err.statusCode === 400);

        assert.equal(calculatePercent(100n, 0n), null);
        assert.equal(calculatePercent(100n, -50n), null);
        assert.equal(calculatePercent(0n, 1000n), 0);
        assert.equal(Object.is(calculatePercent(-1n, 1000000n), -0), false);
        assert.equal(calculatePercent(1n, 3n), 33.33);
        assert.equal(calculatePercent(2n, 3n), 66.67);
        assert.equal(calculatePercent(-1n, 4n), -25);
    });

    it('determineExpenseScope memetakan scope global vs event/consignment vs non-relasi secara tepat', () => {
        assert.equal(determineExpenseScope({}).hasScopeFilter, false);
        assert.equal(determineExpenseScope({}).include, true);

        const byPeriod = determineExpenseScope({ periodId: 'uuid-p' });
        assert.equal(byPeriod.include, true);
        assert.deepEqual(byPeriod.conditions, ['e.period_id = $1']);
        assert.deepEqual(byPeriod.params, ['uuid-p']);

        const byPeriodAndEvent = determineExpenseScope({ periodId: 'uuid-p', eventId: 'uuid-e' });
        assert.equal(byPeriodAndEvent.include, true);
        assert.deepEqual(byPeriodAndEvent.conditions, ['e.period_id = $1', 'ep.event_id = $2']);
        assert.deepEqual(byPeriodAndEvent.params, ['uuid-p', 'uuid-e']);

        const byBranchAndPartner = determineExpenseScope({
            branchId: 'uuid-b',
            partnerId: 'uuid-pt',
        });
        assert.equal(byBranchAndPartner.include, true);
        assert.deepEqual(byBranchAndPartner.conditions, ['e.branch_id = $1', 'b.partner_id = $2']);
        assert.deepEqual(byBranchAndPartner.params, ['uuid-b', 'uuid-pt']);

        const byChannelAndPeriod = determineExpenseScope({
            channelId: 'uuid-c',
            periodId: 'uuid-p',
        });
        assert.equal(byChannelAndPeriod.include, false);

        const byChannelAndBranch = determineExpenseScope({
            channelId: 'uuid-c',
            branchId: 'uuid-b',
        });
        assert.equal(byChannelAndBranch.include, false);

        const byChannelOnly = determineExpenseScope({ channelId: 'uuid-c' });
        assert.equal(byChannelOnly.include, false);

        const byOnlineKind = determineExpenseScope({ channelKind: 'ONLINE' });
        assert.equal(byOnlineKind.include, false);
    });

    it('getFinancialSummary menjalankan REPEATABLE READ READ ONLY, memisah 3 blok D1 secara eksak, dan rollback jika error', async () => {
        const executedSql = [];
        const db = {
            pool: {
                connect: async () => ({
                    query: async (sql) => {
                        executedSql.push(sql.trim());
                        if (/^BEGIN|^COMMIT|^ROLLBACK/.test(sql.trim())) return { rows: [] };
                        if (/COUNT\(\*\) FILTER[\s\S]*total_revenue/.test(sql) && !/GROUP BY fs\./.test(sql)) {
                            return {
                                rows: [
                                    {
                                        posted_transactions: 2,
                                        void_transactions: 1,
                                        total_revenue: '100000000000000.33',
                                        total_hpp: '40000000000000.11',
                                    },
                                ],
                            };
                        }
                        if (/GROUP BY fs\.channel_id/.test(sql)) {
                            return { rows: [] };
                        }
                        if (/GROUP BY fs\.payment_method/.test(sql)) {
                            return {
                                rows: [
                                    {
                                        payment_method: 'TUNAI',
                                        posted_transactions: 2,
                                        void_transactions: 1,
                                        total_revenue: '100000000000000.33',
                                        total_hpp: '40000000000000.11',
                                    },
                                ],
                            };
                        }
                        if (/FROM public\.incomes[\s\S]*GROUP BY ic\.id/.test(sql)) {
                            return {
                                rows: [
                                    {
                                        category_id: 'cat-inc-1',
                                        category_name: 'Pendapatan Bunga',
                                        income_class: 'OTHER_REVENUE',
                                        posted_transactions: 1,
                                        total_amount: '500.00',
                                    },
                                    {
                                        category_id: 'cat-inc-2',
                                        category_name: 'Setoran Modal',
                                        income_class: 'CAPITAL',
                                        posted_transactions: 1,
                                        total_amount: '2000.00',
                                    },
                                ],
                            };
                        }
                        if (/FROM public\.incomes[\s\S]*GROUP BY i\.payment_method/.test(sql)) {
                            return {
                                rows: [
                                    {
                                        payment_method: 'TUNAI',
                                        other_revenue: '500.00',
                                        capital_inflow: '2000.00',
                                    },
                                ],
                            };
                        }
                        if (/FROM public\.expenses[\s\S]*GROUP BY ec\.id/.test(sql)) {
                            return {
                                rows: [
                                    {
                                        category_id: 'cat-exp-1',
                                        category_name: 'Sewa Stand',
                                        report_treatment: 'OPERATING_EXPENSE',
                                        posted_transactions: 1,
                                        total_amount: '1500.00',
                                    },
                                    {
                                        category_id: 'cat-exp-2',
                                        category_name: 'Belanja Tepung',
                                        report_treatment: 'COGS_PURCHASE',
                                        posted_transactions: 1,
                                        total_amount: '5000.00',
                                    },
                                    {
                                        category_id: 'cat-exp-3',
                                        category_name: 'Prive',
                                        report_treatment: 'OWNER_DRAW_OR_PETTY_CASH',
                                        posted_transactions: 1,
                                        total_amount: '1000.00',
                                    },
                                    {
                                        category_id: 'cat-exp-4',
                                        category_name: 'Belum Diklasifikasi',
                                        report_treatment: null,
                                        posted_transactions: 2,
                                        total_amount: '250.00',
                                    },
                                ],
                            };
                        }
                        if (/FROM public\.expenses[\s\S]*GROUP BY e\.payment_method/.test(sql)) {
                            return {
                                rows: [
                                    {
                                        payment_method: 'TUNAI',
                                        expense_transactions: 5,
                                        total_cash_out: '7750.00',
                                    },
                                ],
                            };
                        }
                        return { rows: [] };
                    },
                    release: () => {},
                }),
            },
        };

        const service = createReportService({ db });
        const summary = await service.getFinancialSummary({});

        assert.equal(executedSql[0], 'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        assert.equal(executedSql[executedSql.length - 1], 'COMMIT');

        assert.equal(summary.scope_mode, 'GLOBAL');
        assert.equal(summary.sales_gross_profit.total_revenue, '100000000000000.33');
        assert.equal(summary.sales_gross_profit.total_hpp, '40000000000000.11');
        assert.equal(summary.sales_gross_profit.gross_profit, '60000000000000.22');

        assert.equal(summary.operating_profit_estimate.other_revenue, '500.00');
        assert.equal(summary.operating_profit_estimate.operating_expense, '1500.00');
        assert.equal(
            summary.operating_profit_estimate.estimated_operating_profit,
            '59999999999000.22'
        );
        assert.equal(summary.operating_profit_estimate.excluded_capital_inflow, '2000.00');
        assert.equal(summary.operating_profit_estimate.excluded_cogs_purchase, '5000.00');
        assert.equal(summary.operating_profit_estimate.excluded_owner_draw_or_petty_cash, '1000.00');
        assert.equal(summary.operating_profit_estimate.unclassified_expense_amount, '250.00');
        assert.equal(summary.operating_profit_estimate.unclassified_expense_transactions, 2);
        assert.equal(summary.operating_profit_estimate.has_unclassified_expenses, true);
        assert.equal(summary.warnings.length, 1);

        assert.equal(summary.cash_flow.cash_in.total_cash_in, '100000000002500.33');
        assert.equal(summary.cash_flow.cash_out.total_cash_out, '7750.00');
        assert.equal(summary.cash_flow.net_cash_flow, '99999999994750.33');

        // Rollback saat query gagal + meneruskan rollbackError
        let rolledBack = false;
        let releasedWith = null;
        const rollbackErr = new Error('rollback failed');
        const failDb = {
            pool: {
                connect: async () => ({
                    query: async (sql) => {
                        if (/^BEGIN/.test(sql)) return { rows: [] };
                        if (/^ROLLBACK/.test(sql)) {
                            rolledBack = true;
                            throw rollbackErr;
                        }
                        throw new Error('query boom');
                    },
                    release: (err) => {
                        releasedWith = err;
                    },
                }),
            },
        };
        await assert.rejects(
            () => createReportService({ db: failDb }).getSalesBreakdown({}),
            /query boom/
        );
        assert.equal(rolledBack, true);
        assert.equal(releasedWith, rollbackErr);
    });
});
